'use strict';
// OS-001D: Modelos de Mensagens por usuario.
// Persistencia duravel no Supabase (supabase-os001d-modelos-mensagens.sql);
// sem Supabase configurado usa arquivo local (dev/testes). Com Supabase
// configurado e tabela ausente, FALHA FECHADO (nunca arquivo efemero).
// Seguranca: o modelo NUNCA carrega preco, percentual ou link de
// afiliado. Cabecalho/rodape/urgencia/convite sao texto do usuario;
// informacao comercial continua exclusiva do precoMotor. Links so no
// convite (divulgacao), diferenciados do link de afiliado da oferta.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { normalizarUrlSupabase } = require('./supabaseUrl');

const URGENCIA_PADRAO = 'Esta oferta pode acabar a qualquer momento!';
const LIMITES = { nome: 60, cabecalho: 280, rodape: 280, urgencia: 140, conviteTexto: 280 };

function configSupabase(env) {
  const fonte = env || process.env;
  const url = normalizarUrlSupabase(fonte.SUPABASE_URL);
  const chave = String(fonte.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  return url && chave ? { url, chave } : null;
}
function arquivoLocal(opcoes) {
  const op = opcoes || {};
  return op.arquivo || process.env.MODELOS_MENSAGENS_ARQUIVO ||
    path.join(__dirname, '.modelos-mensagens.json');
}
function erroModelo(mensagem, codigo) {
  const e = new Error(mensagem); e.codigo = codigo || 'modelo_invalido'; return e;
}
async function chamarSupabase(opcoes, caminho, metodo, corpo, prefer) {
  const op = opcoes || {};
  const cfg = configSupabase(op.env);
  if (!cfg) return null;
  const buscar = op.fetch || (typeof fetch !== 'undefined' ? fetch : null);
  if (!buscar) throw erroModelo('Modelos indisponiveis (sem rede).', 'modelos_indisponiveis');
  let r;
  try {
    r = await buscar(cfg.url + '/rest/v1/' + caminho, {
      method: metodo || 'GET',
      headers: {
        apikey: cfg.chave, Authorization: 'Bearer ' + cfg.chave,
        'Content-Type': 'application/json',
        Prefer: prefer || 'return=representation,resolution=merge-duplicates'
      },
      body: corpo === undefined ? undefined : JSON.stringify(corpo)
    });
  } catch (e) { throw erroModelo('Modelos inacessiveis; operacao bloqueada.', 'modelos_indisponiveis'); }
  const texto = r && r.text ? await r.text() : '';
  let dados = null;
  try { dados = texto ? JSON.parse(texto) : null; } catch (e) {}
  if (!r || !r.ok) {
    throw erroModelo('Modelos recusaram a operacao (HTTP ' + (r && r.status) +
      '); verifique a migracao supabase-os001d-modelos-mensagens.sql neste ambiente.',
      'modelos_indisponiveis');
  }
  return dados;
}
function lerLocal(opcoes) {
  try {
    const d = JSON.parse(fs.readFileSync(arquivoLocal(opcoes), 'utf8'));
    return { modelos: Array.isArray(d.modelos) ? d.modelos : [] };
  } catch (e) { return { modelos: [] }; }
}
function gravarLocal(opcoes, dados) {
  fs.writeFileSync(arquivoLocal(opcoes), JSON.stringify(dados), { mode: 0o600 });
}

function textoLimpo(valor, limite) {
  return String(valor == null ? '' : valor).replace(/\r\n/g, '\n').trim().slice(0, limite);
}
// Texto do modelo nao pode afirmar preco/desconto nem carregar link:
// isso falsificaria a informacao comercial protegida pelo motor.
// Destinos de divulgacao autorizados no convite (grupos/redes sociais).
// Marketplace, encurtador e link de afiliado NUNCA entram no convite.
const HOSTS_CONVITE_AUTORIZADOS = [
  'chat.whatsapp.com', 'whatsapp.com', 'instagram.com', 'facebook.com',
  'youtube.com', 'youtu.be', 'tiktok.com', 'threads.net', 'x.com',
  'twitter.com', 'kwai.com'
];
function hostConviteAutorizado(hostname) {
  const host = String(hostname || '').toLowerCase();
  return HOSTS_CONVITE_AUTORIZADOS.some((h) => host === h || host.endsWith('.' + h));
}
// Texto do modelo nao pode afirmar condicao comercial nenhuma (preco,
// desconto, cupom, Pix, parcelas, frete): isso e exclusivo do motor,
// com prova da plataforma. Tambem nao carrega link em formato nenhum.
const PADROES_COMERCIAIS = [
  /R\$\s*[\d.,]+/i,                       // R$ 10,00
  /\b\d+(?:[.,]\d+)?\s*(?:reais|conto)s?\b/i,
  /\b\d{1,3}\s*%/i,                       // qualquer percentual
  /\b(?:desconto|off|promocao|promoção|metade do preco|metade do preço)\b/i,
  /\bde\s+\d+(?:[.,]\d+)?\s+por\s+\d/i,
  /\bcupom\b/i,
  /\b(?:no\s+)?pix\b/i,
  /\b\d{1,2}\s*x\b[^\n]{0,20}\b(?:sem juros|parcel)/i,
  /\b(?:sem juros|parcelado|parcelas|boleto|frete\s+gratis|frete\s+grátis)\b/i
];
const PADRAO_LINK_TEXTO =
  /(?:https?:\/\/|www\.|\b[a-z0-9-]+\.(?:com|com\.br|net|org|io|me|la|ee|app|link|site|online|store|shop)\b)/i;
function validarTextoComercial(campo, texto) {
  if (!texto) return;
  if (PADROES_COMERCIAIS.some((re) => re.test(texto))) {
    throw erroModelo('O campo ' + campo + ' nao pode conter preco, desconto, cupom ' +
      'ou condicao de pagamento: a informacao comercial vem somente do motor de precos.');
  }
  if (PADRAO_LINK_TEXTO.test(texto)) {
    throw erroModelo('O campo ' + campo + ' nao pode conter link. ' +
      'Links de divulgacao ficam no convite, separados do link de afiliado.');
  }
}
function normalizarLinksConvite(links) {
  const lista = Array.isArray(links) ? links : String(links || '').split(/[\n,]+/);
  const limpos = [];
  for (const bruto of lista) {
    const link = String(bruto || '').trim();
    if (!link) continue;
    let url;
    try { url = new URL(link); } catch (e) {
      throw erroModelo('Link de convite invalido: ' + link);
    }
    if (url.protocol !== 'https:') throw erroModelo('Link de convite precisa ser https: ' + link);
    if (url.username || url.password || !hostConviteAutorizado(url.hostname)) {
      throw erroModelo('Link de convite fora dos destinos autorizados ' +
        '(grupos e redes sociais): ' + link + '. Marketplace, encurtador e ' +
        'link de afiliado nao entram no convite.');
    }
    if (!limpos.includes(link)) limpos.push(link);
  }
  if (limpos.length > 3) throw erroModelo('No maximo 3 links de convite por modelo.');
  return limpos;
}
function validarModelo(entrada) {
  const e = entrada || {};
  const modelo = {
    nome: textoLimpo(e.nome, LIMITES.nome),
    cabecalho: textoLimpo(e.cabecalho, LIMITES.cabecalho),
    rodape: textoLimpo(e.rodape, LIMITES.rodape),
    urgencia: e.urgencia == null ? URGENCIA_PADRAO : textoLimpo(e.urgencia, LIMITES.urgencia),
    conviteAtivo: e.conviteAtivo === true,
    conviteTexto: textoLimpo(e.conviteTexto, LIMITES.conviteTexto),
    conviteLinks: normalizarLinksConvite(e.conviteLinks),
    padrao: e.padrao === true
  };
  if (!modelo.nome) throw erroModelo('Informe o nome do modelo.');
  validarTextoComercial('cabecalho', modelo.cabecalho);
  validarTextoComercial('rodape', modelo.rodape);
  validarTextoComercial('urgencia', modelo.urgencia);
  validarTextoComercial('convite', modelo.conviteTexto);
  return modelo;
}
// Versao congelada que entra no snapshot aprovado: mudar o modelo
// depois nunca reescreve oferta ja aprovada.
function snapshotModelo(modelo) {
  if (!modelo) return null;
  return {
    id: modelo.id || null, nome: modelo.nome || null,
    versao: Number(modelo.versao || 1),
    cabecalho: modelo.cabecalho || '', rodape: modelo.rodape || '',
    urgencia: modelo.urgencia == null ? URGENCIA_PADRAO : modelo.urgencia,
    conviteAtivo: modelo.conviteAtivo === true,
    conviteTexto: modelo.conviteTexto || '',
    conviteLinks: Array.isArray(modelo.conviteLinks) ? modelo.conviteLinks.slice() : []
  };
}
function daLinha(l) {
  return {
    id: l.id, usuario: l.usuario, nome: l.nome, cabecalho: l.cabecalho || '',
    rodape: l.rodape || '', urgencia: l.urgencia == null ? URGENCIA_PADRAO : l.urgencia,
    conviteAtivo: l.convite_ativo === true, conviteTexto: l.convite_texto || '',
    conviteLinks: Array.isArray(l.convite_links) ? l.convite_links : [],
    padrao: l.padrao === true, versao: Number(l.versao || 1),
    criadoEm: l.criado_em, atualizadoEm: l.atualizado_em
  };
}
function paraLinha(m) {
  return {
    id: m.id, usuario: m.usuario, nome: m.nome, cabecalho: m.cabecalho,
    rodape: m.rodape, urgencia: m.urgencia, convite_ativo: m.conviteAtivo,
    convite_texto: m.conviteTexto, convite_links: m.conviteLinks,
    padrao: m.padrao, versao: m.versao, criado_em: m.criadoEm, atualizado_em: m.atualizadoEm
  };
}
function usuarioValido(usuario) {
  const u = String(usuario || '').trim().toLowerCase();
  if (!u) throw erroModelo('Usuario nao identificado; sem fallback de conta.', 'sem_usuario');
  return u;
}

async function listar(usuario, opcoes) {
  const u = usuarioValido(usuario);
  if (configSupabase((opcoes || {}).env)) {
    const linhas = await chamarSupabase(opcoes,
      'modelos_mensagens?usuario=eq.' + encodeURIComponent(u) + '&select=*&order=criado_em.asc');
    return (linhas || []).map(daLinha);
  }
  return lerLocal(opcoes).modelos.filter((m) => m.usuario === u);
}
async function buscar(usuario, id, opcoes) {
  const modelos = await listar(usuario, opcoes);
  return modelos.find((m) => m.id === id) || null;
}
async function padraoDoUsuario(usuario, opcoes) {
  const modelos = await listar(usuario, opcoes);
  return modelos.find((m) => m.padrao) || null;
}
async function persistir(modelo, opcoes) {
  if (configSupabase((opcoes || {}).env)) {
    await chamarSupabase(opcoes, 'modelos_mensagens?on_conflict=id', 'POST', paraLinha(modelo));
  } else {
    const d = lerLocal(opcoes);
    const i = d.modelos.findIndex((m) => m.id === modelo.id);
    if (i >= 0) d.modelos[i] = modelo; else d.modelos.push(modelo);
    gravarLocal(opcoes, d);
  }
  return modelo;
}
// Padrao unico ATOMICO: no Supabase, funcao RPC transacional +
// indice unico parcial (migracao); local, transacao sincrona
// ler-modificar-gravar sem await no meio (concorrentes nao intercalam).
function transacaoLocal(opcoes, fn) {
  const d = lerLocal(opcoes);
  const resultado = fn(d.modelos);
  gravarLocal(opcoes, d);
  return resultado;
}
async function definirPadraoRemoto(usuario, id, opcoes) {
  await chamarSupabase(opcoes, 'rpc/definir_modelo_padrao', 'POST',
    { p_usuario: usuario, p_id: id }, 'return=minimal');
}
async function criar(usuario, entrada, opcoes) {
  const u = usuarioValido(usuario);
  const dados = validarModelo(entrada);
  const agora = new Date().toISOString();
  const base = {
    id: 'mod_' + crypto.randomUUID(), usuario: u, versao: 1,
    criadoEm: agora, atualizadoEm: agora
  };
  if (!configSupabase((opcoes || {}).env)) {
    return transacaoLocal(opcoes, (modelos) => {
      const primeiro = !modelos.some((m) => m.usuario === u);
      const modelo = Object.assign({}, base, dados,
        { padrao: dados.padrao || primeiro });
      if (modelo.padrao) {
        modelos.forEach((m) => { if (m.usuario === u) m.padrao = false; });
      }
      modelos.push(modelo);
      return modelo;
    });
  }
  const existentes = await listar(u, opcoes);
  const querPadrao = dados.padrao || existentes.length === 0;
  const modelo = Object.assign({}, base, dados, { padrao: false });
  await persistir(modelo, opcoes);
  if (querPadrao) {
    await definirPadraoRemoto(u, modelo.id, opcoes);
    modelo.padrao = true;
  }
  return modelo;
}
async function atualizar(usuario, id, entrada, opcoes) {
  const u = usuarioValido(usuario);
  const atual = await buscar(u, id, opcoes);
  if (!atual) throw erroModelo('Modelo nao encontrado nesta conta.', 'modelo_nao_encontrado');
  const dados = validarModelo(Object.assign({}, atual, entrada));
  const modelo = Object.assign({}, atual, dados, {
    id: atual.id, usuario: u, versao: Number(atual.versao || 1) + 1,
    atualizadoEm: new Date().toISOString()
  });
  if (!configSupabase((opcoes || {}).env)) {
    return transacaoLocal(opcoes, (modelos) => {
      const i = modelos.findIndex((m) => m.id === id && m.usuario === u);
      if (i < 0) throw erroModelo('Modelo nao encontrado nesta conta.', 'modelo_nao_encontrado');
      if (modelo.padrao) {
        modelos.forEach((m) => { if (m.usuario === u && m.id !== id) m.padrao = false; });
      }
      modelos[i] = modelo;
      return modelo;
    });
  }
  const querPadrao = modelo.padrao === true;
  await persistir(Object.assign({}, modelo, { padrao: false }), opcoes);
  if (querPadrao) await definirPadraoRemoto(u, id, opcoes);
  return modelo;
}
async function duplicar(usuario, id, opcoes) {
  const u = usuarioValido(usuario);
  const atual = await buscar(u, id, opcoes);
  if (!atual) throw erroModelo('Modelo nao encontrado nesta conta.', 'modelo_nao_encontrado');
  return criar(u, Object.assign({}, atual, {
    nome: (atual.nome + ' (copia)').slice(0, LIMITES.nome), padrao: false
  }), opcoes);
}
async function definirPadrao(usuario, id, opcoes) {
  const u = usuarioValido(usuario);
  const atual = await buscar(u, id, opcoes);
  if (!atual) throw erroModelo('Modelo nao encontrado nesta conta.', 'modelo_nao_encontrado');
  if (!configSupabase((opcoes || {}).env)) {
    return transacaoLocal(opcoes, (modelos) => {
      let alvo = null;
      modelos.forEach((m) => {
        if (m.usuario !== u) return;
        m.padrao = m.id === id;
        if (m.id === id) { m.atualizadoEm = new Date().toISOString(); alvo = m; }
      });
      if (!alvo) throw erroModelo('Modelo nao encontrado nesta conta.', 'modelo_nao_encontrado');
      return alvo;
    });
  }
  await definirPadraoRemoto(u, id, opcoes);
  atual.padrao = true;
  return atual;
}
async function excluir(usuario, id, opcoes) {
  const u = usuarioValido(usuario);
  const atual = await buscar(u, id, opcoes);
  if (!atual) throw erroModelo('Modelo nao encontrado nesta conta.', 'modelo_nao_encontrado');
  if (!configSupabase((opcoes || {}).env)) {
    return transacaoLocal(opcoes, (modelos) => {
      const i = modelos.findIndex((m) => m.id === id && m.usuario === u);
      if (i < 0) throw erroModelo('Modelo nao encontrado nesta conta.', 'modelo_nao_encontrado');
      const eraPadrao = modelos[i].padrao === true;
      modelos.splice(i, 1);
      if (eraPadrao) {
        const restante = modelos.find((m) => m.usuario === u);
        if (restante) restante.padrao = true;
      }
      return { excluido: id };
    });
  }
  await chamarSupabase(opcoes,
    'modelos_mensagens?id=eq.' + encodeURIComponent(id) +
    '&usuario=eq.' + encodeURIComponent(u), 'DELETE', undefined, 'return=minimal');
  // Excluir o padrao promove o mais antigo restante (nunca outra conta).
  if (atual.padrao) {
    const restantes = await listar(u, opcoes);
    if (restantes.length) await definirPadrao(u, restantes[0].id, opcoes);
  }
  return { excluido: id };
}

module.exports = {
  URGENCIA_PADRAO, LIMITES, validarModelo, snapshotModelo,
  HOSTS_CONVITE_AUTORIZADOS, hostConviteAutorizado,
  listar, buscar, padraoDoUsuario, criar, atualizar, duplicar, definirPadrao, excluir
};
