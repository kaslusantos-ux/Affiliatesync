'use strict';
// OS-001B bloqueios criticos (CTO 26/12): camada obrigatoria unica de
// autorizacao de envio + validacao de URLs/credenciais + registro
// servidor de titularidade de link de afiliado. Nenhuma rota de envio
// (lote, individual, manual, por usuario, multi-grupo) pode pular isto.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const motor = require('./precoMotor');

const HOSTS_ML = new Set([
  'meli.la',
  'mercadolivre.com.br', 'www.mercadolivre.com.br', 'produto.mercadolivre.com.br',
  'lista.mercadolivre.com.br', 'mercadolibre.com', 'www.mercadolibre.com',
  'api.mercadolibre.com'
]);
const HOSTS_SHOPEE_CURTO = new Set(['s.shopee.com.br', 'shp.ee']);
const HOSTS_SHOPEE = new Set(['shopee.com.br', 'www.shopee.com.br', 's.shopee.com.br', 'shp.ee']);
const HOSTS_AMAZON = new Set(['amazon.com.br', 'www.amazon.com.br', 'amzn.to', 'a.co']);

function erroCodigo(codigo, mensagem, extra) {
  const e = new Error(mensagem); e.codigo = codigo;
  if (extra) Object.assign(e, extra);
  return e;
}
function urlSegura(valor) {
  try {
    const u = new URL(String(valor || '').trim());
    if (u.protocol !== 'https:') return null;
    if (u.username || u.password) return null;
    return u;
  } catch (e) { return null; }
}
function hostAutorizado(hostname, conjunto, sufixos) {
  const h = String(hostname || '').toLowerCase();
  if (conjunto.has(h)) return true;
  return (sufixos || []).some((s) => h.endsWith(s));
}
function urlMlAutorizada(valor) {
  const u = urlSegura(valor);
  return Boolean(u && hostAutorizado(u.hostname, HOSTS_ML, ['.mercadolivre.com.br', '.mercadolibre.com']));
}
function urlShopeeAutorizada(valor) {
  const u = urlSegura(valor);
  return Boolean(u && hostAutorizado(u.hostname, HOSTS_SHOPEE, ['.shopee.com.br']));
}
function linkCurtoShopeeValido(valor) {
  const u = urlSegura(valor);
  return Boolean(u && HOSTS_SHOPEE_CURTO.has(u.hostname.toLowerCase()));
}
function linkMlValido(valor) { return urlMlAutorizada(valor); }
function urlMarketplaceAutorizada(valor, marketplace) {
  const u = urlSegura(valor);
  if (!u) return false;
  if (marketplace === 'mercadolivre') return urlMlAutorizada(valor);
  if (marketplace === 'shopee') return urlShopeeAutorizada(valor);
  if (marketplace === 'amazon') return HOSTS_AMAZON.has(u.hostname.toLowerCase());
  return false;
}

// Busca pagina ML sem vazar cookie: valida protocolo/host de cada
// redirecionamento ANTES de seguir; cookie so vai a host autorizado
// (todos os hops sao validados); HTTP sem sucesso e rejeitado.
async function buscarPaginaMlSegura(link, opcoes, fetchFn) {
  const op = opcoes || {};
  const buscar = fetchFn || op.fetchFn || op.fetch || (typeof fetch !== 'undefined' ? fetch : null);
  if (!buscar) throw erroCodigo('preco_nao_encontrado', 'Sem acesso de rede para reconfirmar o anuncio.');
  if (!urlMlAutorizada(link)) {
    throw erroCodigo('url_nao_autorizada', 'Endereco fora dos dominios autorizados do Mercado Livre; nenhuma credencial foi enviada.');
  }
  let atual = String(link).trim();
  for (let hop = 0; hop <= 5; hop++) {
    if (!urlMlAutorizada(atual)) {
      throw erroCodigo('url_nao_autorizada', 'Redirecionamento para dominio nao autorizado do Mercado Livre; nenhuma credencial foi enviada ao destino.');
    }
    const headers = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36',
      'Accept-Language': 'pt-BR,pt;q=0.9', Accept: 'text/html'
    };
    if (op.cookie) headers.Cookie = String(op.cookie);
    const resp = await buscar(atual, { redirect: 'manual', headers });
    const status = Number(resp && resp.status) || (resp && resp.ok === false ? 500 : 200);
    if (status >= 300 && status < 400) {
      const destino = resp.headers && typeof resp.headers.get === 'function'
        ? resp.headers.get('location') : (resp.headers && (resp.headers.location || resp.headers.Location));
      if (!destino) throw erroCodigo('preco_nao_encontrado', 'Redirecionamento do Mercado Livre sem destino.');
      let proxima;
      try { proxima = new URL(destino, atual).href; } catch (e) {
        throw erroCodigo('url_nao_autorizada', 'Redirecionamento invalido do Mercado Livre.');
      }
      if (!urlMlAutorizada(proxima)) {
        throw erroCodigo('url_nao_autorizada', 'Redirecionamento para dominio nao autorizado do Mercado Livre; nenhuma credencial foi enviada ao destino.');
      }
      atual = proxima;
      continue;
    }
    if (status < 200 || status >= 300 || (resp && resp.ok === false)) {
      throw erroCodigo('preco_nao_encontrado', 'Pagina do anuncio respondeu HTTP ' + status + '; preco nao confirmado.', { httpStatus: status });
    }
    const html = resp && resp.text ? await resp.text() : '';
    const finalUrl = (resp && resp.url && urlMlAutorizada(resp.url)) ? resp.url : atual;
    return { html: String(html || ''), finalUrl, status };
  }
  throw erroCodigo('preco_nao_encontrado', 'Redirecionamentos demais no Mercado Livre; preco nao confirmado.');
}

// Registro servidor de titularidade: so o servidor grava, quando gera
// o link com as credenciais da conta autenticada. Indicador vindo do
// cliente (linkAfiliadoOrigem etc.) nunca e aceito como prova.
const arquivoRegistro = process.env.LINK_ORIGEM_REGISTRO || path.join(__dirname, '.link-origem-registro.json');
function chaveLink(link) { return crypto.createHash('sha256').update(String(link || '').trim()).digest('hex'); }
function lerRegistro() {
  try { return JSON.parse(fs.readFileSync(arquivoRegistro, 'utf8')) || {}; } catch (e) { return {}; }
}
function registrarLinkGeradoServidor(dados) {
  const d = dados || {};
  const link = String(d.link || '').trim();
  const usuario = String(d.usuario || '').trim().toLowerCase();
  if (!link || !usuario) return null;
  if (!urlMarketplaceAutorizada(link, d.marketplace)) return null;
  const registro = lerRegistro();
  registro[chaveLink(link)] = {
    usuario, marketplace: d.marketplace || null,
    itemId: d.itemId != null ? String(d.itemId) : null,
    shopId: d.shopId != null ? String(d.shopId) : null,
    fonte: d.fonte || 'geracao-servidor',
    geradoEm: new Date().toISOString()
  };
  try { fs.writeFileSync(arquivoRegistro, JSON.stringify(registro)); } catch (e) {}
  return registro[chaveLink(link)];
}
function titularidadeLinkComprovada(link, usuario, marketplace, opcoes) {
  const op = opcoes || {};
  if (!urlMarketplaceAutorizada(link, marketplace)) return false;
  if (typeof op.comprovarLink === 'function') {
    try { if (op.comprovarLink(link, usuario, marketplace) === true) return true; } catch (e) {}
  }
  const reg = (op.registro || lerRegistro())[chaveLink(link)];
  return Boolean(reg && reg.usuario === String(usuario || '').trim().toLowerCase() &&
    (!marketplace || !reg.marketplace || reg.marketplace === marketplace));
}

// Etapas formais da oferta.
const ETAPAS = ['coletada', 'enriquecida', 'aprovada', 'reconfirmada', 'payload'];
function aprovarOferta(oferta, usuario) {
  const o = Object.assign({}, oferta || {});
  const snap = motor.normalizarOferta(Object.assign({}, o, { _usuario: usuario || o._usuario || o.usuario }));
  if (snap.precoCentavos == null) throw erroCodigo('sem_preco_confirmado', 'Oferta sem preco confirmado nao pode ser aprovada.');
  if (snap.erroPreco) throw erroCodigo(snap.erroPreco, 'Preco condicionado sem condicao comprovada nao pode ser aprovado.');
  if (!snap.linkAfiliado || !urlMarketplaceAutorizada(snap.linkAfiliado, snap.marketplace)) {
    throw erroCodigo('link_afiliado_nao_comprovado', 'Link de afiliado fora do dominio autorizado do marketplace; aprovacao bloqueada.');
  }
  o._usuario = snap.usuario;
  o.precoSnapshot = snap;
  o.mensagemAprovada = motor.montarMensagem(snap);
  o.msg = o.mensagemAprovada; o.mensagemPronta = o.mensagemAprovada;
  o.etapaOferta = 'aprovada';
  o.aprovadoEm = new Date().toISOString();
  o.exigeNovaAprovacao = false;
  return o;
}
function snapshotAprovado(oferta) {
  const o = oferta || {};
  const snap = o.precoSnapshot && o.precoSnapshot.versao === 'os001b-1' ? o.precoSnapshot : null;
  return snap;
}
// Mensagem aprovada tem que ser exatamente a gerada do snapshot.
function validarAprovacao(oferta) {
  const o = oferta || {};
  const snap = snapshotAprovado(o);
  const mensagem = o.mensagemAprovada || null;
  if (!snap || !mensagem) return { ok: false, codigo: 'oferta_nao_aprovada', motivo: 'Oferta sem aprovacao registrada (snapshot + mensagem aprovada); envio bloqueado ate nova aprovacao.' };
  const esperada = motor.montarMensagem(snap);
  if (mensagem !== esperada) {
    return { ok: false, codigo: 'aprovacao_divergente', motivo: 'Mensagem aprovada diverge do snapshot aprovado; exige nova aprovacao.', esperada };
  }
  if (snap.precoCentavos == null || snap.erroPreco) {
    return { ok: false, codigo: snap.erroPreco || 'sem_preco_confirmado', motivo: 'Snapshot aprovado sem preco/condicao comprovados; envio bloqueado.' };
  }
  if (!snap.linkAfiliado || !urlMarketplaceAutorizada(snap.linkAfiliado, snap.marketplace)) {
    return { ok: false, codigo: 'link_afiliado_nao_comprovado', motivo: 'Link aprovado fora do dominio autorizado do marketplace; envio bloqueado.' };
  }
  return { ok: true, snapshot: snap, mensagem };
}

// Camada obrigatoria: usuario, destino, aprovacao imutavel, titularidade
// do link, reconfirmacao operacional e compararAprovado. Retorna o
// payload final (texto = mensagem aprovada, byte a byte) ou bloqueia.
async function autorizarEnvio(opcoes) {
  const op = opcoes || {};
  const oferta = op.oferta || {};
  const usuario = String(op.usuario || oferta._usuario || oferta.usuario || '').trim().toLowerCase();
  if (!usuario) return { ok: false, codigo: 'sem_usuario', motivo: 'Usuario autenticado nao identificado; envio bloqueado sem fallback de conta.' };
  if (oferta._usuario && String(oferta._usuario).toLowerCase() !== usuario) {
    return { ok: false, codigo: 'isolamento_usuario', motivo: 'Oferta pertence a outra conta; envio bloqueado.' };
  }
  if (op.destinoJid != null) {
    const validos = (op.destinosValidos || []).map(String);
    if (!/@g\.us$/.test(String(op.destinoJid)) || (validos.length && !validos.includes(String(op.destinoJid)))) {
      return { ok: false, codigo: 'destino_invalido', motivo: 'Destino fora dos grupos validados desta conta; envio bloqueado.' };
    }
  }
  const aprovacao = validarAprovacao(oferta);
  if (!aprovacao.ok) return aprovacao;
  const snap = aprovacao.snapshot;
  if (snap.usuario && String(snap.usuario).toLowerCase() !== usuario) {
    return { ok: false, codigo: 'isolamento_usuario', motivo: 'Snapshot aprovado pertence a outra conta; envio bloqueado.' };
  }
  if (op.exigirTitularidadeLink !== false &&
      !titularidadeLinkComprovada(snap.linkAfiliado, usuario, snap.marketplace, op)) {
    return { ok: false, codigo: 'link_afiliado_nao_comprovado', motivo: 'Titularidade do link de afiliado nao comprovada pela geracao/registro do servidor nesta conta; gere o link novamente e aprove de novo.' };
  }
  if (typeof op.verificar !== 'function') {
    return { ok: false, codigo: 'sem_verificador', motivo: 'Reconfirmacao operacional indisponivel; envio bloqueado.' };
  }
  let r;
  try { r = await op.verificar(oferta); } catch (e) {
    return { ok: false, codigo: (e && e.codigo) || 'verificacao_falhou', motivo: (e && e.message) || 'Reconfirmacao falhou; envio bloqueado.', novaVersaoSomentePor: e && e.novaVersaoSomentePor || null };
  }
  if (!(r === true || (r && r.ok === true))) {
    return { ok: false, codigo: (r && r.codigo) || 'preco_nao_confirmado', motivo: (r && r.motivo) || 'Preco nao reconfirmado; envio bloqueado.', novaVersaoSomentePor: (r && r.novaVersaoSomentePor) || null };
  }
  const atual = r && (r.snapshotAtual || r.ofertaAtual || r.atual);
  if (atual) {
    const cmp = motor.compararAprovado(snap, atual);
    if (!cmp.ok) {
      return { ok: false, codigo: 'exige_nova_aprovacao', motivo: 'Dados reconfirmados divergem do aprovado (' + cmp.divergencias.join(', ') + '); exige nova aprovacao.', divergencias: cmp.divergencias };
    }
  }
  const texto = aprovacao.mensagem;
  if (op.payloadTexto != null && String(op.payloadTexto) !== texto) {
    return { ok: false, codigo: 'payload_divergente', motivo: 'Payload final diverge da mensagem aprovada; envio bloqueado.' };
  }
  return { ok: true, usuario, snapshot: snap, mensagem: texto, payload: { text: texto }, etapaOferta: 'payload' };
}

module.exports = {
  ETAPAS,
  erroCodigo,
  urlSegura,
  urlMlAutorizada,
  urlShopeeAutorizada,
  linkCurtoShopeeValido,
  linkMlValido,
  urlMarketplaceAutorizada,
  buscarPaginaMlSegura,
  registrarLinkGeradoServidor,
  titularidadeLinkComprovada,
  aprovarOferta,
  validarAprovacao,
  autorizarEnvio
};
