'use strict';
// OS-001B bloqueios criticos (CTO 26/12): camada obrigatoria unica de
// autorizacao de envio + validacao de URLs/credenciais + registro
// servidor de titularidade de link de afiliado. Nenhuma rota de envio
// (lote, individual, manual, por usuario, multi-grupo) pode pular isto.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const motor = require('./precoMotor');
const registroOperacional = require('./registroOperacional');

const HOSTS_ML = new Set([
  'meli.la',
  'mercadolivre.com.br', 'www.mercadolivre.com.br', 'produto.mercadolivre.com.br',
  'lista.mercadolivre.com.br', 'mercadolibre.com', 'www.mercadolibre.com',
  'api.mercadolibre.com'
]);
const HOSTS_SHOPEE_CURTO = new Set(['s.shopee.com.br', 'shp.ee', 'shope.ee']);
const HOSTS_SHOPEE = new Set(['shopee.com.br', 'www.shopee.com.br', 's.shopee.com.br', 'shp.ee', 'shope.ee']);
// Compartilhamento atual da Shopee usa subdominio de pais no curto
// (br.shp.ee); so esse formato exato, nunca subdominio arbitrario.
const RE_HOST_SHOPEE_CURTO_PAIS = /^[a-z]{2}\.(?:shp|shope)\.ee$/;
function hostShopeeCurto(hostname) {
  const h = String(hostname || '').toLowerCase().replace(/\.$/, '');
  return HOSTS_SHOPEE_CURTO.has(h) || RE_HOST_SHOPEE_CURTO_PAIS.test(h);
}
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
  return Boolean(u && (hostAutorizado(u.hostname, HOSTS_SHOPEE, ['.shopee.com.br']) ||
    hostShopeeCurto(u.hostname)));
}
function linkCurtoShopeeValido(valor) {
  const u = urlSegura(valor);
  return Boolean(u && hostShopeeCurto(u.hostname));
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

// Cookie ML sempre como header "nome=valor; nome2=valor2".
// Array de pares/objetos (paresCookieMl) NUNCA vira String(array)
// ("ssid,abc,_csrf,xyz"): esse header malformado derrubava a sessao
// autenticada, o enriquecimento falhava e a oferta bloqueava oculta.
function cookieHeaderMl(cookie) {
  if (!cookie) return '';
  if (Array.isArray(cookie)) {
    return cookie.map((par) => {
      if (Array.isArray(par) && par[0]) return String(par[0]) + '=' + String(par[1] == null ? '' : par[1]);
      if (par && typeof par === 'object' && par.name) return String(par.name) + '=' + String(par.value == null ? '' : par.value);
      return '';
    }).filter(Boolean).join('; ');
  }
  const bruto = String(cookie).trim();
  if (bruto.startsWith('[')) {
    try { return cookieHeaderMl(JSON.parse(bruto)); } catch (e) { return ''; }
  }
  return bruto;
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
  for (let hop = 0; hop <= 8; hop++) {
    if (!urlMlAutorizada(atual)) {
      throw erroCodigo('url_nao_autorizada', 'Redirecionamento para dominio nao autorizado do Mercado Livre; nenhuma credencial foi enviada ao destino.');
    }
    const headers = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36',
      'Accept-Language': 'pt-BR,pt;q=0.9', Accept: 'text/html'
    };
    const cookieMl = cookieHeaderMl(op.cookie);
    if (cookieMl) headers.Cookie = cookieMl;
    const initPagina = { redirect: 'manual', headers };
    try { if (typeof AbortSignal !== 'undefined' && AbortSignal.timeout) initPagina.signal = AbortSignal.timeout(8000); } catch (e) {}
    const resp = await buscar(atual, initPagina);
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
    const html = resp ? await require('./respostaLimitada').lerTextoLimitado(resp) : '';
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
// CTO-02: evidencia de titularidade ML e uma tupla imutavel vinculada
// a conta/etiqueta/anuncio (item+catalogo)/link/alvo pedido/origem
// verificada. Cache e registro duravel so TRANSPORTAM a tupla: nunca
// criam nem promovem prova. Sem origem verificada de uma das duas
// formas, nao ha evidencia: registro nasce sem_comprovacao (preservado
// para auditoria, reconfirmacao obrigatoria) e nunca comprova.
const ORIGENS_VERIFICADAS_ML = new Set([
  'createLink_origem_declarada', 'redirect_regenerado_confere']);
// OS-006 V2: criterio unico de validade da comprovacao (selo,
// titularidade duravel e caminho sincrono): 30 dias da verificacao.
const VALIDADE_COMPROVACAO_ML_MS = 30 * 24 * 60 * 60 * 1000;
function evidenciaVigente(evidencia, agoraMs) {
  const quando = Date.parse((evidencia || {}).verificadoEm || '');
  if (!Number.isFinite(quando)) return false;
  const agora = Number.isFinite(agoraMs) ? agoraMs : Date.now();
  return agora - quando <= VALIDADE_COMPROVACAO_ML_MS;
}
function mesmoId(a, b) {
  return a != null && a !== '' && b != null && b !== '' &&
    String(a).toUpperCase() === String(b).toUpperCase();
}
// Identidade tipada presente no alvo efetivamente pedido ao
// createLink: catalogo (/p|/up/MLBU?) separado do item exato
// (pdp_filters/wid/item_id ou caminho do anuncio).
function idsDoAlvoPedido(alvo) {
  let s = String(alvo || '');
  try { s = decodeURIComponent(s); } catch (e) {}
  const catalogo = ((s.match(/\/(?:p|up)\/(MLBU?\d{6,})/i) || [])[1] || '')
    .toUpperCase() || null;
  // item_id/wid tambem numericos (sem prefixo MLB): o parametro
  // explicito identifica o item; numero solto no caminho, nao.
  const m = s.match(/pdp_filters=[^&#\s]*item_id[:=](MLB\d{6,}|\d{6,})/i) ||
    s.match(/[?&#]wid=(MLB\d{6,}|\d{6,})/i) ||
    s.match(/[?&#]item_id=(MLB\d{6,}|\d{6,})/i) ||
    s.match(/\/(MLB)-?(\d{6,})(?:[-/?#]|$)/i);
  let item = m ? (m[2] ? 'MLB' + m[2]
    : (/^MLB/i.test(m[1]) ? m[1] : 'MLB' + m[1])).toUpperCase() : null;
  if (item && item === catalogo) item = null;
  return { itemId: item, catalogoId: catalogo };
}
function validarEvidenciaTitularidade(evidencia, esperado) {
  const ev = evidencia || {}; const esp = esperado || {};
  if (!ORIGENS_VERIFICADAS_ML.has(ev.origemVerificada)) return false;
  if (!ev.usuario || String(ev.usuario).trim().toLowerCase() !==
      String(esp.usuario || '').trim().toLowerCase()) return false;
  // CTO-03: etiqueta esperada e a etiqueta ATUAL da conta, sempre
  // exigida; ausencia nao aceita a evidencia sem conferir a atual
  // (troca de etiqueta nao herda prova anterior).
  if (!ev.etiqueta || String(ev.etiqueta).trim() === '') return false;
  if (!esp.etiqueta || String(esp.etiqueta).trim() === '' ||
      String(ev.etiqueta) !== String(esp.etiqueta)) return false;
  // OS-006 V2 (CTO 1/6): evidencia so vale vinculada as credenciais
  // vigentes. Legado sem hash NUNCA comprova (nem apos troca de
  // cookie, nem com a mesma etiqueta): exige recomprovacao com
  // hash capturado na geracao do link.
  if (!ev.credencialHash || !esp.credencialHash ||
      String(ev.credencialHash) !== String(esp.credencialHash)) return false;
  if (!ev.linkGerado || String(ev.linkGerado).trim() !==
      String(esp.link || '').trim()) return false;
  if (!ev.alvoPedido || String(ev.alvoPedido).trim() === '') return false;
  if (!ev.itemId && !ev.catalogoId) return false;
  // Divergencia explicita item/catalogo bloqueia (mesmo catalogo com
  // item diferente e outro anuncio/buy-box, nunca prova).
  if (ev.itemId && esp.itemId && !mesmoId(ev.itemId, esp.itemId)) return false;
  if (ev.catalogoId && esp.catalogoId &&
      !mesmoId(ev.catalogoId, esp.catalogoId)) return false;
  // CTO-03: item esperado conhecido exige prova do item exato;
  // catalogo sozinho nunca completa o item que a fonte nao provou.
  // Sem item esperado, catalogo exato comprovado basta.
  if (esp.itemId) {
    if (!mesmoId(ev.itemId, esp.itemId)) return false;
  } else if (!mesmoId(ev.catalogoId, esp.catalogoId)) return false;
  // CTO-03: alvoPedido precisa corresponder efetivamente a
  // identidade comprovada: item comprovado exige o item no alvo
  // (alvo so-catalogo nao corresponde); catalogo comprovado exige
  // o catalogo no alvo quando presente. Divergencia bloqueia.
  const alvo = idsDoAlvoPedido(ev.alvoPedido);
  if (alvo.itemId && ev.itemId && !mesmoId(alvo.itemId, ev.itemId)) return false;
  if (alvo.catalogoId && ev.catalogoId &&
      !mesmoId(alvo.catalogoId, ev.catalogoId)) return false;
  // Forma equivalente do mesmo anuncio: alvo catalogo corresponde
  // quando o par item+catalogo esperado e conhecido e o item
  // comprovado e o exato desse par. Alvo sem identidade ou de
  // outro anuncio nunca corresponde.
  const alvoCorresponde = mesmoId(alvo.itemId, ev.itemId) ||
    (alvo.catalogoId && ev.catalogoId &&
      mesmoId(alvo.catalogoId, ev.catalogoId) &&
      (!esp.itemId || mesmoId(ev.itemId, esp.itemId))) ||
    (alvo.catalogoId && esp.catalogoId &&
      mesmoId(alvo.catalogoId, esp.catalogoId) &&
      mesmoId(ev.itemId, esp.itemId));
  if (!alvoCorresponde) return false;
  if (alvo.catalogoId && esp.catalogoId &&
      !mesmoId(alvo.catalogoId, esp.catalogoId)) return false;
  return true;
}
function normalizarEvidencia(evidencia) {
  const ev = evidencia || {};
  return {
    usuario: String(ev.usuario || '').trim().toLowerCase(),
    etiqueta: String(ev.etiqueta || '').trim(),
    itemId: ev.itemId ? String(ev.itemId).toUpperCase() : null,
    catalogoId: ev.catalogoId ? String(ev.catalogoId).toUpperCase() : null,
    linkGerado: String(ev.linkGerado || '').trim(),
    alvoPedido: String(ev.alvoPedido || '').trim(),
    origemVerificada: ev.origemVerificada,
    verificadoEm: ev.verificadoEm || new Date().toISOString(),
    versaoCodigo: ev.versaoCodigo || null,
    credencialHash: ev.credencialHash || null
  };
}
function hashCredencialMl(etiqueta, cookie) {
  if (!etiqueta || !cookie) return null;
  return crypto.createHash('sha256')
    .update(String(etiqueta) + '|' + String(cookie)).digest('hex').slice(0, 32);
}
async function credencialAtualMl(usuario, opcoes) {
  if (opcoes && opcoes.credencialHash) {
    return { etiqueta: opcoes.etiqueta || null, credencialHash: opcoes.credencialHash };
  }
  try {
    const cred = await require('./credenciaisUsuario').obterAsync(usuario) || {};
    // OS-006 V3 (CTO 3): fonte remota indisponivel nao autoriza
    // comprovacao com credencial local desatualizada.
    if (cred.__fonteIndisponivel) {
      return { etiqueta: null, credencialHash: null, indisponivel: true };
    }
    const etiqueta = cred.mlEtiqueta || cred.mlLinkbuilderEtiqueta || null;
    const cookie = cred.mlCookie || cred.mlLinkbuilderCookie || null;
    return { etiqueta, credencialHash: hashCredencialMl(etiqueta, cookie),
      atualizadoEm: cred.atualizadoEm || null };
  } catch (e) { return { etiqueta: null, credencialHash: null }; }
}
async function registrarLinkGeradoServidor(dados, opcoes) {
  const d = dados || {};
  const link = String(d.link || '').trim();
  const usuario = String(d.usuario || '').trim().toLowerCase();
  if (!link || !usuario) return null;
  // Sem identidade do anuncio nao ha titularidade comprovavel.
  const identidade = d.itemId != null && String(d.itemId).trim() !== ''
    ? String(d.itemId) : (d.catalogoId != null ? String(d.catalogoId) : '');
  if (!identidade) return null;
  if (!urlMarketplaceAutorizada(link, d.marketplace)) return null;
  // Evidencia so vale se a tupla confere com esta conta/etiqueta/
  // anuncio/link; divergente ou ausente em ML = sem_comprovacao
  // (auditoria preservada, nunca prova). Shopee segue a geracao
  // servidor propria (fora do escopo CTO-02/ML).
  // OS-006 V2 (CTO 6): o hash precisa ter sido capturado na GERACAO
  // (evidencia.credencialHash ou d.credencialHash do gerador, com as
  // credenciais efetivamente usadas no createLink). Nunca anexar a
  // credencial vigente no momento do registro: troca de cookie
  // entre geracao e registro nao pode herdar a prova.
  const evidenciaGeracao = d.evidencia && !d.evidencia.credencialHash &&
      d.credencialHash
    ? Object.assign({}, d.evidencia, { credencialHash: d.credencialHash })
    : d.evidencia;
  const evidenciaValida = d.marketplace === 'mercadolivre' &&
    validarEvidenciaTitularidade(evidenciaGeracao, {
      usuario, link,
      itemId: d.itemId != null ? String(d.itemId) : null,
      catalogoId: d.catalogoId != null ? String(d.catalogoId) : null,
      etiqueta: d.etiqueta != null ? String(d.etiqueta) : null,
      credencialHash: evidenciaGeracao &&
        evidenciaGeracao.credencialHash || null });
  const reg = {
    link, usuario, marketplace: d.marketplace || null,
    itemId: identidade,
    catalogoId: d.catalogoId != null ? String(d.catalogoId) : null,
    shopId: d.shopId != null ? String(d.shopId) : null,
    vendedor: d.vendedor != null ? String(d.vendedor) : (d.loja != null ? String(d.loja) : null),
    variacao: d.variacao != null ? String(d.variacao) : (d.variacaoId != null ? String(d.variacaoId) : null),
    etiqueta: evidenciaValida ? normalizarEvidencia(evidenciaGeracao).etiqueta
      : (d.etiqueta != null ? String(d.etiqueta) : null),
    evidencia: evidenciaValida
      ? normalizarEvidencia(evidenciaGeracao) : null,
    comprovacao: evidenciaValida ? 'comprovada'
      : (d.marketplace === 'mercadolivre' ? 'sem_comprovacao'
        : (d.fonte === 'shopee-api-offerLink-conta'
          ? 'pendente_conferencia_destino' : 'geracao_servidor')),
    fonte: d.fonte || 'geracao-servidor',
    geradoEm: new Date().toISOString()
  };
  // Duravel (Supabase) e a fonte de verdade; arquivo local e so cache
  // de compatibilidade e nunca substitui o registro duravel.
  const salvo = await registroOperacional.salvarLink(reg, opcoes);
  try { const r = lerRegistro(); r[chaveLink(link)] = reg; fs.writeFileSync(arquivoRegistro, JSON.stringify(r)); } catch (e) {}
  return salvo;
}
function identidadeCompativel(registrado, esperado) {
  // Estrito: identidade ausente em qualquer lado NAO comprova nada.
  if (registrado == null || registrado === '') return false;
  if (esperado == null || esperado === '') return false;
  return String(registrado).toUpperCase() === String(esperado).toUpperCase();
}
function identidadeOpcionalCompativel(registrado, esperado) {
  // Loja/variacao/vendedor sao conferencia adicional: a identidade
  // obrigatoria e o anuncio (itemId, estrito acima). Registro legitimo
  // pode nao trazer loja/variacao (ex.: link gerado sem variacao) e a
  // oferta aprovada pode trazer shopId; ausencia de um lado nao bloqueia,
  // divergencia entre os dois lados bloqueia.
  const temReg = registrado != null && registrado !== '';
  const temEsp = esperado != null && esperado !== '';
  if (!temReg || !temEsp) return true;
  return String(registrado).toUpperCase() === String(esperado).toUpperCase();
}
// Identidade unica de titularidade: aprovacao, simulacao e envio
// conferem exatamente os mesmos campos (item + catalogo + loja +
// variacao + vendedor). Pre-checagem divergente aprovava num caminho
// e bloqueava no outro (A17 aprovado, simulacao individual barrada).
function identidadeTitularidade(snap, oferta) {
  const s = snap || {}; const o = oferta || {};
  const catalogoId = s.catalogoId || o.catalogoId || null;
  // anuncioId as vezes carrega o catalogo; item exato da oferta vence.
  const itemId = (o.itemId && o.itemId !== catalogoId) ? o.itemId
    : (s.anuncioId || o.anuncioId || o.itemId || null);
  return {
    itemId,
    catalogoId,
    shopId: s.shopId || o.shopId || null,
    variacao: s.variacaoId || o.variacaoId || null,
    vendedor: o.loja || o.vendedor || s.vendedor || null,
    // CTO-02: etiqueta da conta verificada faz parte da evidencia;
    // troca de etiqueta nao herda a prova anterior.
    etiqueta: s.etiqueta || o.etiqueta || null
  };
}
async function titularidadeLinkDuravel(link, usuario, marketplace, identidade, opcoes) {
  if (!urlMarketplaceAutorizada(link, marketplace)) return false;
  const reg = opcoes && typeof opcoes.buscarRegistro === 'function'
    ? await opcoes.buscarRegistro(link)
    : await registroOperacional.buscarLink(link, opcoes);
  if (!reg) return false;
  if (reg.usuario !== String(usuario || '').trim().toLowerCase()) return false;
  if (marketplace && reg.marketplace && reg.marketplace !== marketplace) return false;
  // Shopee: offerLink do Garimpo nasce pendente_conferencia_destino e
  // nao e titularidade duravel ate o destino exato ser conferido e o
  // registro promovido. Legado gerado pelo servidor (fonte propria,
  // sem coluna comprovacao) continua aceito; pendente nunca.
  if ((marketplace === 'shopee' || reg.marketplace === 'shopee') &&
      (reg.comprovacao === 'pendente_conferencia_destino' ||
       (reg.fonte === 'shopee-api-offerLink-conta' &&
        reg.comprovacao !== 'geracao_servidor'))) return false;
  const id = identidade || {};
  // Link registrado para um produto nao serve para outro produto.
  const itemOk = identidadeCompativel(reg.itemId, id.itemId) ||
    (id.catalogoId && identidadeCompativel(reg.itemId, id.catalogoId)) ||
    (reg.catalogoId && identidadeCompativel(reg.catalogoId, id.catalogoId)) ||
    (reg.catalogoId && identidadeCompativel(reg.catalogoId, id.itemId));
  if (!itemOk) return false;
  // Divergencia explicita item/catalogo bloqueia (sem semelhante).
  if (reg.itemId && id.itemId && !identidadeCompativel(reg.itemId, id.itemId) &&
      !(id.catalogoId && identidadeCompativel(reg.itemId, id.catalogoId))) return false;
  if (reg.catalogoId && id.catalogoId &&
      !identidadeCompativel(reg.catalogoId, id.catalogoId)) return false;
  if (!identidadeOpcionalCompativel(reg.shopId, id.shopId)) return false;
  if (!identidadeOpcionalCompativel(reg.variacao, id.variacao)) return false;
  if (!identidadeOpcionalCompativel(reg.vendedor, id.vendedor)) return false;
  // CTO-02: ML so comprova com evidencia vinculada (conta/etiqueta/
  // item+catalogo/link/alvo/origem verificada). Registro legado sem
  // evidencia (todos os anteriores) fica sem_comprovacao: preservado
  // para auditoria, reconfirmacao obrigatoria antes de qualquer uso.
  if (marketplace === 'mercadolivre' || reg.marketplace === 'mercadolivre') {
    const atual = await credencialAtualMl(usuario, opcoes);
    // OS-006 V2 (CTO 3): autoridade e a credencial VIGENTE no
    // servidor; etiqueta antiga gravada na oferta (id.etiqueta)
    // nunca aceita prova de etiqueta anterior.
    if (!validarEvidenciaTitularidade(reg.evidencia, {
      usuario, link, itemId: id.itemId, catalogoId: id.catalogoId,
      etiqueta: atual.etiqueta || null,
      credencialHash: atual.credencialHash })) return false;
    // OS-006 V2 (CTO 2): mesmo criterio de validade do selo.
    if (!evidenciaVigente(reg.evidencia,
        opcoes && opcoes.agora ? Date.parse(opcoes.agora) : undefined)) {
      return false;
    }
  }
  return true;
}
// OS-006: estado operacional ML a partir do registro DURAVEL (nao da
// sessao do painel): sobrevive a recarregar/reiniciar/deploy. Nao
// substitui reconfirmacao de preco/anuncio no envio.
async function comprovacaoOperacionalMl(usuario, opcoes) {
  const op = opcoes || {};
  const u = String(usuario || '').trim().toLowerCase();
  const base = { comprovada: false, estado: 'sem_comprovacao', motivo: null,
    comprovadoEm: null, etiquetaMascarada: null, itemId: null };
  if (!u) return Object.assign(base, { motivo: 'usuario_nao_identificado' });
  const atual = await credencialAtualMl(u, op);
  if (atual.indisponivel) return Object.assign(base,
    { estado: 'indisponivel', motivo: 'credenciais_indisponiveis' });
  if (!atual.etiqueta) return Object.assign(base, { motivo: 'etiqueta_ausente' });
  let registros;
  try {
    registros = typeof op.listarLinks === 'function'
      ? await op.listarLinks(u, 'mercadolivre')
      : await registroOperacional.listarLinksUsuario(u, 'mercadolivre', op, 50);
  } catch (e) {
    return Object.assign(base, { estado: 'indisponivel',
      motivo: 'registro_indisponivel' });
  }
  const agora = op.agora ? Date.parse(op.agora) : Date.now();
  let expirada = false, credencialTrocada = false, legadaSemHash = false;
  for (const reg of (registros || [])) {
    if (!reg || !reg.evidencia) continue;
    const ev = reg.evidencia;
    const valida = validarEvidenciaTitularidade(ev, {
      usuario: u, link: reg.link, itemId: ev.itemId || null,
      catalogoId: ev.catalogoId || null, etiqueta: atual.etiqueta,
      credencialHash: atual.credencialHash });
    if (!valida) {
      if (String(ev.etiqueta || '') === String(atual.etiqueta)) {
        if (!ev.credencialHash) legadaSemHash = true;
        else if (atual.credencialHash &&
            ev.credencialHash !== atual.credencialHash) {
          credencialTrocada = true;
        }
      }
      continue;
    }
    const quando = Date.parse(ev.verificadoEm || reg.geradoEm || '');
    if (!Number.isFinite(quando) || agora - quando > VALIDADE_COMPROVACAO_ML_MS) {
      expirada = true; continue;
    }
    return { comprovada: true, estado: 'comprovada', motivo: null,
      comprovadoEm: new Date(quando).toISOString(),
      etiquetaMascarada: String(atual.etiqueta).slice(0, 2) + '***' +
        String(atual.etiqueta).slice(-2),
      itemId: ev.itemId || null, catalogoId: ev.catalogoId || null };
  }
  if (credencialTrocada) return Object.assign(base,
    { estado: 'invalidada', motivo: 'credenciais_alteradas_recomprovar_garimpo' });
  if (legadaSemHash) return Object.assign(base,
    { estado: 'invalidada',
      motivo: 'evidencia_legada_sem_vinculo_recomprovar_garimpo' });
  if (expirada) return Object.assign(base,
    { estado: 'expirada', motivo: 'comprovacao_expirada_recomprovar_garimpo' });
  return Object.assign(base, { motivo: 'sem_evidencia_duravel_recomprovar_garimpo' });
}
// Estado do registro Shopee da conta para reuso no encurtar:
// geracao_servidor (reutiliza), pendente (offerLink do Garimpo:
// reutiliza so apos destino exato + promocao) ou null.
async function registroLinkShopeeConta(link, usuario, identidade, opcoes) {
  if (!urlMarketplaceAutorizada(link, 'shopee')) return null;
  const reg = opcoes && typeof opcoes.buscarRegistro === 'function'
    ? await opcoes.buscarRegistro(link)
    : await registroOperacional.buscarLink(link, opcoes);
  if (!reg || reg.usuario !== String(usuario || '').trim().toLowerCase() ||
      reg.marketplace !== 'shopee') return null;
  const id = identidade || {};
  if (!identidadeCompativel(reg.itemId, id.itemId) ||
      !identidadeCompativel(reg.shopId, id.shopId)) return null;
  if (reg.comprovacao === 'pendente_conferencia_destino' ||
      (reg.fonte === 'shopee-api-offerLink-conta' &&
       reg.comprovacao !== 'geracao_servidor')) {
    return { estado: 'pendente', registro: reg };
  }
  // Geracao servidor atual ou legado da mesma conta/anuncio sem
  // marcacao pendente: reutilizavel, sem regenerar outro codigo.
  return { estado: 'geracao_servidor', registro: reg };
}

// Promocao do offerLink pendente do garimpo fora da rota de encurtar:
// previa/aprovacao/simulacao/envio conferem o destino real do curto
// SEM registro e promovem o registro da mesma conta/anuncio somente
// se pousar no shop/item exatos. Divergente/error_page/indisponivel
// nao promove nem flexibiliza (reteste 46d45e1: curto abria exato,
// mas a aprovacao direta da fila nunca chamava a promocao).
async function promoverTitularidadeShopeePendente(snap, oferta, opcoes) {
  const op = opcoes || {};
  if (!snap || snap.marketplace !== 'shopee' || !snap.linkAfiliado) return false;
  const identidade = identidadeTitularidade(snap, oferta);
  if (!/^\d+$/.test(String(identidade.itemId || '')) ||
      !/^\d+$/.test(String(identidade.shopId || ''))) return false;
  let estado = null;
  try {
    estado = await registroLinkShopeeConta(snap.linkAfiliado, snap.usuario,
      identidade, op);
  } catch (e) { return false; }
  if (!estado || estado.estado !== 'pendente') return false;
  let destino = null;
  try {
    destino = await resolverLinkMarketplace(snap.linkAfiliado,
      Object.assign({}, op, { usuario: snap.usuario,
        buscarRegistro: async () => null }));
  } catch (e) { return false; }
  if (!destino || String(destino.shopId) !== String(identidade.shopId) ||
      String(destino.itemId) !== String(identidade.itemId)) return false;
  try {
    await registrarLinkGeradoServidor({
      link: snap.linkAfiliado, usuario: snap.usuario,
      marketplace: 'shopee', itemId: String(identidade.itemId),
      shopId: String(identidade.shopId),
      variacao: estado.registro.variacao || null,
      vendedor: estado.registro.vendedor || null,
      fonte: 'generateShortLink-conta-autenticada' }, op);
  } catch (e) { return false; }
  console.log('[shopee-link] titularidadePromovida=sim destinoExato=sim');
  return true;
}
async function titularidadeComPromocaoShopee(snap, oferta, opcoes) {
  const identidade = await identidadeComEtiquetaAtual(
    snap, oferta, snap.usuario, opcoes);
  if (await titularidadeLinkDuravel(snap.linkAfiliado, snap.usuario,
      snap.marketplace, identidade, opcoes)) return true;
  if (!await promoverTitularidadeShopeePendente(snap, oferta, opcoes)) {
    return false;
  }
  return titularidadeLinkDuravel(snap.linkAfiliado, snap.usuario,
    snap.marketplace, identidade, opcoes);
}
function titularidadeLinkComprovada(link, usuario, marketplace, opcoes) {
  const op = opcoes || {};
  if (!urlMarketplaceAutorizada(link, marketplace)) return false;
  if (typeof op.comprovarLink === 'function') {
    try { if (op.comprovarLink(link, usuario, marketplace) === true) return true; } catch (e) {}
  }
  const reg = (op.registro || lerRegistro())[chaveLink(link)];
  if (!reg || reg.itemId == null || String(reg.itemId).trim() === '' ||
      reg.usuario !== String(usuario || '').trim().toLowerCase() ||
      !marketplace || reg.marketplace !== marketplace) return false;
  // CTO-02: mesmo criterio do duravel; registro ML sem evidencia
  // vinculada nao comprova neste caminho tambem.
  if (marketplace === 'mercadolivre') {
    // OS-006 V2: mesmo criterio do duravel — etiqueta/hash VIGENTES
    // no servidor (injecao do servidor ou credenciais salvas),
    // hash obrigatorio e validade de 30 dias.
    let etiquetaAtual = op.etiqueta || null;
    let hashAtual = op.credencialHash || null;
    if (!etiquetaAtual || !hashAtual) {
      try {
        const cred = require('./credenciaisUsuario').obter(usuario) || {};
        etiquetaAtual = etiquetaAtual ||
          cred.mlEtiqueta || cred.mlLinkbuilderEtiqueta || null;
        hashAtual = hashAtual || hashCredencialMl(etiquetaAtual,
          cred.mlCookie || cred.mlLinkbuilderCookie || null);
      } catch (e) {}
    }
    return validarEvidenciaTitularidade(reg.evidencia, {
      usuario, link,
      itemId: op.itemId || (op.identidade && op.identidade.itemId) || reg.itemId,
      catalogoId: op.catalogoId ||
        (op.identidade && op.identidade.catalogoId) || reg.catalogoId || null,
      etiqueta: etiquetaAtual, credencialHash: hashAtual }) &&
      evidenciaVigente(reg.evidencia,
        op.agora ? Date.parse(op.agora) : undefined);
  }
  return true;
}


// Comparacao por conteudo, independente da ordem dos campos JSON
// (Supabase/jsonb e frontend podem reordenar chaves).
function canonicalizarJson(valor) {
  if (Array.isArray(valor)) return '[' + valor.map(canonicalizarJson).join(',') + ']';
  if (valor && typeof valor === 'object') {
    return '{' + Object.keys(valor).sort()
      .filter((k) => valor[k] !== undefined)
      .map((k) => JSON.stringify(k) + ':' + canonicalizarJson(valor[k])).join(',') + '}';
  }
  return JSON.stringify(valor === undefined ? null : valor);
}
function snapshotsIguais(a, b) { return canonicalizarJson(a) === canonicalizarJson(b); }
function snapshotSemEscolha(snapshot) {
  const copia = Object.assign({}, snapshot || {});
  delete copia.escolhaModelo;
  return copia;
}
// Identidade Shopee comprovada pelo servidor a partir da propria URL de
// origem (nunca de campos enviados pelo cliente): formatos
// ...-i.<shopId>.<itemId>, /product/<shopId>/<itemId>,
// /opaanlp/<shopId>/<itemId>, /universal-link/product/<shopId>/<itemId>
// e query shopid+itemid (os dois, nunca um so).
function identidadeShopeeDaUrl(url) {
  let u;
  try { u = new URL(String(url || '')); } catch (e) { return null; }
  const m = u.pathname.match(/-i\.(\d+)\.(\d+)/) ||
    u.pathname.match(/\/(?:product|opaanlp|universal-link\/product)\/(\d+)\/(\d+)/);
  if (m) return { shopId: m[1], itemId: m[2] };
  const shopId = u.searchParams.get('shopid') || u.searchParams.get('shopId') || u.searchParams.get('shop_id');
  const itemId = u.searchParams.get('itemid') || u.searchParams.get('itemId') || u.searchParams.get('item_id');
  if (/^\d+$/.test(shopId || '') && /^\d+$/.test(itemId || '')) {
    return { shopId, itemId };
  }
  return null;
}

// Geracao de link Shopee (error_page): generateShortLink NUNCA recebe
// link curto de afiliado (s.shopee/shp.ee/offerLink — encurtar o curto
// gera destino que a Shopee resolve para error_page), nem URL com
// rastreio de outra conta (utm_source=an_*, uls_trackid, sp_atk vindos
// do finalUrl do resolver), nem wrapper universal-link/opaanlp. Com
// identidade shop/item comprovada, a origem e sempre a URL canonica
// limpa do anuncio; sem identidade, so pagina Shopee sem rastreio.
function urlProdutoShopeeCanonica(shopId, itemId) {
  if (!/^\d+$/.test(String(shopId || '')) ||
      !/^\d+$/.test(String(itemId || ''))) return null;
  return 'https://shopee.com.br/product/' + String(shopId) + '/' +
    String(itemId);
}
// Identidade direta ou desembrulhada de origin_link/next/link/url,
// somente destinos da allowlist Shopee (an_redir, verify, error_page
// com next exato). Sem identidade exata, null — nunca semelhante.
function identidadeShopeeDesembrulhada(url, nivel) {
  const direta = identidadeShopeeDaUrl(url);
  if (direta) return direta;
  if ((nivel || 0) >= 3) return null;
  let u;
  try { u = new URL(String(url || '')); } catch (e) { return null; }
  if (!hostResolucaoAutorizado(u.hostname) ||
      !/(^|\.)shopee\.com(\.br)?$/i.test(u.hostname) &&
      !hostShopeeCurto(u.hostname)) return null;
  for (const chave of ['origin_link', 'next', 'link', 'url',
      'fallback_url', 'af_web_dp', 'deep_link']) {
    const valor = u.searchParams.get(chave);
    if (!valor) continue;
    const deep = destinoDeepShopee(valor);
    if (deep && deep.identidade) return deep.identidade;
    let destino = null;
    try {
      destino = urlResolucaoAutorizada(new URL(
        deep && deep.url ? deep.url : valor, u.href).href);
    } catch (e) { destino = null; }
    if (!destino) continue;
    const identidade = identidadeShopeeDesembrulhada(
      destino.href, (nivel || 0) + 1);
    if (identidade) return identidade;
  }
  return null;
}
function mesmaIdentidadeShopee(a, b) {
  return Boolean(a && b && String(a.shopId) === String(b.shopId) &&
    String(a.itemId) === String(b.itemId));
}
// Origem segura para generateShortLink ou motivo de bloqueio.
// identidadeEsperada (comprovada pelo servidor) divergente bloqueia.
function origemGeracaoShopee(originUrl, identidadeEsperada) {
  const u = urlResolucaoAutorizada(originUrl);
  if (!u || !(/(^|\.)shopee\.com(\.br)?$/i.test(u.hostname) ||
      hostShopeeCurto(u.hostname))) {
    return { ok: false, motivo: 'host_nao_autorizado' };
  }
  const identidade = identidadeShopeeDesembrulhada(u.href);
  if (identidadeEsperada && identidade &&
      !mesmaIdentidadeShopee(identidade, identidadeEsperada)) {
    return { ok: false, motivo: 'identidade_divergente' };
  }
  const identidadeFinal = identidade || identidadeEsperada || null;
  if (identidadeFinal) {
    const canonica = urlProdutoShopeeCanonica(
      identidadeFinal.shopId, identidadeFinal.itemId);
    if (!canonica) return { ok: false, motivo: 'identidade_invalida' };
    const idFinal = { shopId: String(identidadeFinal.shopId),
      itemId: String(identidadeFinal.itemId) };
    // Longo slug exato e a origem que a Shopee conhece: descartar o
    // slug e gerar da canonica product/shop/item produziu curto
    // error_page (5q5Wc9gL8r) mesmo com longLink exato. Preserva o
    // slug limpo (sem rastreio/query) e oferece a canonica como
    // alternativa se o destino real do curto falhar.
    const direta = identidadeShopeeDaUrl(u.href);
    if (direta && mesmaIdentidadeShopee(direta, idFinal) &&
        /(^|\.)shopee\.com(\.br)?$/i.test(u.hostname) &&
        /-i\.\d+\.\d+\/?$/i.test(u.pathname)) {
      return { ok: true,
        url: 'https://shopee.com.br' + u.pathname.replace(/\/$/, ''),
        alternativa: canonica, identidade: idFinal, forma: 'slug-exato' };
    }
    return { ok: true, url: canonica, alternativa: null,
      identidade: idFinal, forma: 'canonica' };
  }
  if (hostShopeeCurto(u.hostname)) {
    // Curto sem identidade desembrulhavel: encurtar de novo e a causa
    // do error_page; gerar so a partir do anuncio exato comprovado.
    return { ok: false, motivo: 'origem_curta_sem_identidade' };
  }
  if (/\/error_page(?:[/?#]|$)/i.test(u.pathname)) {
    return { ok: false, motivo: 'origem_error_page' };
  }
  const limpa = new URL(u.href);
  for (const chave of Array.from(limpa.searchParams.keys())) {
    if (/^(utm_|uls_trackid$|sp_atk$|affiliate_id$|sub_id$)/i.test(chave)) {
      limpa.searchParams.delete(chave);
    }
  }
  limpa.hash = '';
  return { ok: true, url: limpa.href, identidade: null, forma: 'pagina' };
}
// Link recem-gerado so e utilizavel/registravel se o shortLink e de
// host curto Shopee e o longLink pousa no anuncio exato esperado
// (nunca error_page, nunca outro anuncio). Sem identidade esperada
// (pagina generica), longLink Shopee sem error_page basta.
function validarLinkGeradoShopee(shortLink, longLink, identidadeEsperada) {
  const curto = urlSegura(shortLink);
  if (!curto || !hostShopeeCurto(curto.hostname) ||
      /\/error_page(?:[/?#]|$)/i.test(curto.pathname)) {
    return { ok: false, motivo: 'shortlink_host_invalido' };
  }
  const longo = urlResolucaoAutorizada(longLink);
  if (!longo || !(/(^|\.)shopee\.com(\.br)?$/i.test(longo.hostname) ||
      hostShopeeCurto(longo.hostname))) {
    return { ok: false, motivo: 'longlink_host_invalido' };
  }
  if (/\/error_page(?:[/?#]|$)/i.test(longo.pathname)) {
    return { ok: false, motivo: 'longlink_error_page' };
  }
  if (identidadeEsperada) {
    const identidadeLongo = identidadeShopeeDesembrulhada(longo.href);
    if (!mesmaIdentidadeShopee(identidadeLongo, identidadeEsperada)) {
      return { ok: false, motivo: 'longlink_identidade_divergente' };
    }
    // Identidade direta exata nao mascara origin_link/next aninhado
    // divergente (longos 3/5 divergentes no reteste).
    for (const chave of ['origin_link', 'next', 'link', 'url',
        'fallback_url', 'af_web_dp', 'deep_link']) {
      const valor = longo.searchParams.get(chave);
      if (!valor) continue;
      let aninhada = null;
      try {
        aninhada = identidadeShopeeDesembrulhada(
          new URL(valor, longo.href).href);
      } catch (e) { aninhada = null; }
      if (aninhada && !mesmaIdentidadeShopee(aninhada, identidadeEsperada)) {
        return { ok: false, motivo: 'longlink_identidade_divergente' };
      }
    }
  }
  return { ok: true, motivo: null };
}

// Destino REAL do curto recem-gerado, resolvido sem registro:
// longLink exato declarado nao basta (curto pode pousar error_page).
// So devolve ok se pousar no anuncio exato, fora de error_page.
async function validarDestinoLinkGeradoShopee(shortLink, identidade, opcoes) {
  try {
    const destino = await resolverLinkMarketplace(shortLink, {
      buscarRegistro: async () => null,
      fetchFn: opcoes && (opcoes.fetchFn || opcoes.fetchDestino) });
    if (!mesmaIdentidadeShopee(destino, identidade) ||
        destino.fonteIdentidade === 'error-page-next-exato' ||
        /\/error_page(?:[/?#]|$)/i.test(
          new URL(destino.finalUrl || shortLink).pathname)) {
      return { ok: false, motivo: 'destino_curto_divergente' };
    }
    return { ok: true, motivo: null };
  } catch (e) {
    return { ok: false, motivo: e && e.codigo === 'link_shopee_invalido'
      ? 'destino_curto_error_page' : 'destino_curto_indisponivel' };
  }
}

// Resolucao de link colado (busca por link): allowlist por dominio
// registravel legitimo + subdominios, validada hop a hop ANTES de
// buscar. Host com ponto final e o mesmo host; hop http em host
// autorizado e elevado para https (nunca buscado em http); dominio
// arbitrario continua bloqueado sem nenhuma requisicao ao destino.
const DOMINIOS_RESOLUCAO = [
  'shopee.com.br', 'shopee.com', 'shp.ee', 'shope.ee',
  'mercadolivre.com.br', 'mercadolibre.com', 'meli.la', 'mlstatic.com'
];
function hostResolucaoAutorizado(hostname) {
  const h = String(hostname || '').toLowerCase().replace(/\.$/, '');
  const exatos = new Set(['shp.ee', 'shope.ee', 'meli.la', 'app.appsflyer.com', 'onelink.me']);
  if (exatos.has(h) || hostShopeeCurto(h)) return true;
  // OneLink (AppsFlyer) usa subdominio da marca (<marca>.onelink.me);
  // o destino de cada hop continua validado antes de buscar e a
  // identidade precisa pousar no anuncio Shopee exato.
  if (/^[a-z0-9-]+\.onelink\.me$/.test(h)) return true;
  return DOMINIOS_RESOLUCAO.some((d) => !exatos.has(d) &&
    (h === d || h.endsWith('.' + d)));
}
// URL normalizada para resolucao ou null (protocolo/credencial/host
// fora da allowlist). http so em host autorizado, ja elevado.
function urlResolucaoAutorizada(valor) {
  let u;
  try { u = new URL(String(valor || '').trim()); } catch (e) { return null; }
  if (u.username || u.password) return null;
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  u.hostname = u.hostname.toLowerCase().replace(/\.$/, '');
  if (!hostResolucaoAutorizado(u.hostname)) return null;
  u.protocol = 'https:';
  return u;
}
// Deep link shopee:// ou intent://: identidade direta do anuncio ou
// fallback_url/browser_fallback_url em host autorizado (o intent sem
// identidade caia em dominio_nao_permitido mesmo com fallback exato).
function destinoDeepShopee(bruto) {
  const texto = String(bruto || '');
  if (!/^(?:shopee|intent):\/\//i.test(texto)) return null;
  const identidade = identidadeShopeeDaUrl(
    'https://shopee.com.br/' + texto.replace(/^(?:shopee|intent):\/\//i, '')
      .replace(/^.*?(?:shopee\.com\.br\/|product\/)/i, 'product/'));
  if (identidade) return { identidade };
  const m = texto.match(/(?:S\.browser_fallback_url|fallback_url)=([^;&\s]+)/i);
  if (m) {
    try {
      const fb = urlResolucaoAutorizada(decodeURIComponent(m[1]));
      if (fb) return { url: fb.href, identidade: identidadeShopeeDaUrl(fb.href) };
    } catch (e) { /* fallback invalido nao prova nada */ }
  }
  return {};
}
function identidadeDaPagina(html, baseUrl) {
  // Somente canonical/og:url da propria pagina; nunca o primeiro
  // -i.<shop>.<item> do HTML (poderia ser produto semelhante).
  // Canonical relativo resolve contra a pagina buscada e o host
  // precisa ser Shopee: canonical de outro dominio nao prova.
  const texto = String(html || '');
  const m = texto.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i) ||
    texto.match(/<link[^>]+href=["']([^"']+)["'][^>]+rel=["']canonical["']/i) ||
    texto.match(/property=["']og:url["'][^>]*content=["']([^"']+)["']/i) ||
    texto.match(/content=["']([^"']+)["'][^>]*property=["']og:url["']/i);
  if (!m) return null;
  try {
    const u = new URL(m[1].replace(/&amp;/g, '&'), baseUrl || undefined);
    if (!/(^|\.)shopee\.com(\.br)?$/i.test(u.hostname)) return null;
    return identidadeShopeeDaUrl(u.href);
  } catch (e) { return null; }
}
// Resolve link Shopee/ML colado ate a identidade exata shop/item.
// Link curto gerado pela propria conta (registro de titularidade do
// servidor) resolve pelo registro, sem depender da cadeia de
// redirects; link de outra conta nunca ganha titularidade aqui —
// resolve como link publico e o garimpo da conta gera o proprio.
async function resolverLinkMarketplace(urlBruta, opcoes) {
  const op = opcoes || {};
  const inicial = urlResolucaoAutorizada(urlBruta);
  if (!inicial) {
    throw erroCodigo('dominio_nao_permitido',
      'Link não é da Shopee nem do Mercado Livre.', { status: 400 });
  }
  const url = inicial.href;
  const usuario = String(op.usuario || '').trim().toLowerCase();
  if (usuario) {
    let reg = null;
    try {
      reg = typeof op.buscarRegistro === 'function'
        ? await op.buscarRegistro(url)
        : await registroOperacional.buscarLink(url, op);
    } catch (e) { reg = null; /* registro fora nao bloqueia resolver */ }
    if (reg && reg.usuario === usuario && reg.marketplace === 'shopee' &&
        reg.comprovacao === 'geracao_servidor' &&
        reg.fonte === 'generateShortLink-conta-autenticada' &&
        /^\d+$/.test(String(reg.itemId || '')) &&
        /^\d+$/.test(String(reg.shopId || ''))) {
      return {
        finalUrl: url, urlsVisitadas: [url],
        shopId: String(reg.shopId), itemId: String(reg.itemId),
        titularidadeComprovada: true, linkAfiliado: url,
        fonteIdentidade: 'registro-titularidade-conta'
      };
    }
  }
  const identidadeInicial = identidadeShopeeDaUrl(url);
  if (identidadeInicial) {
    // Slug do anuncio vira termo de apoio para a busca exata (a API
    // itemId as vezes volta vazia); identidade continua shop/item.
    let termoBusca = '';
    try {
      const caminho = decodeURIComponent(new URL(url).pathname);
      const mSlug = caminho.match(/\/([^/]+)-i\.\d+\.\d+/);
      if (mSlug) termoBusca = mSlug[1].replace(/[-_]+/g, ' ').trim().slice(0, 120);
    } catch (e) { termoBusca = ''; }
    return {
      finalUrl: url, urlsVisitadas: [url],
      shopId: identidadeInicial.shopId, itemId: identidadeInicial.itemId,
      titularidadeComprovada: false, linkAfiliado: null,
      fonteIdentidade: 'url-colada', termoBusca
    };
  }
  const buscar = op.fetchFn || op.fetch ||
    (typeof fetch !== 'undefined' ? fetch : null);
  if (!buscar) {
    throw erroCodigo('identidade_nao_comprovada',
      'Não consegui comprovar o anúncio exato deste link. Nada foi preenchido com semelhante.',
      { status: 422 });
  }
  const visitadas = [url];
  let atual = url;
  let html = '';
  for (let salto = 0; salto <= 8; salto++) {
    let resp;
    try {
      resp = await buscar(atual, {
        redirect: 'manual',
        signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout
          ? AbortSignal.timeout(8000) : undefined,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36',
          'Accept-Language': 'pt-BR,pt;q=0.9'
        }
      });
    } catch (e) { break; /* identidade das URLs visitadas ainda vale */ }
    const status = Number(resp && resp.status) || 200;
    const destino = resp && resp.headers &&
      typeof resp.headers.get === 'function'
      ? resp.headers.get('location')
      : (resp && resp.headers &&
        (resp.headers.location || resp.headers.Location));
    if (status >= 300 && status < 400 && destino) {
      let proxBruta;
      try { proxBruta = new URL(destino, atual); } catch (e) {
        throw erroCodigo('dominio_nao_permitido',
          'Redirecionamento inválido deste link; busca bloqueada.',
          { status: 400 });
      }
      const deep = destinoDeepShopee(destino);
      if (deep) {
        if (deep.identidade) return { finalUrl: deep.url || atual,
          urlsVisitadas: visitadas,
          shopId: deep.identidade.shopId, itemId: deep.identidade.itemId,
          titularidadeComprovada: false, linkAfiliado: null,
          fonteIdentidade: 'deep-link-shopee' };
        if (deep.url && !visitadas.includes(deep.url)) {
          atual = deep.url;
          visitadas.push(atual);
          continue;
        }
        throw erroCodigo('identidade_nao_comprovada',
          'Não consegui comprovar o anúncio exato deste link da Shopee. Nada foi preenchido manualmente ou com semelhante.',
          { status: 422 });
      }
      const prox = urlResolucaoAutorizada(proxBruta.href);
      if (!prox) {
        throw erroCodigo('dominio_nao_permitido',
          'Redirecionamento para domínio não permitido (' +
          proxBruta.hostname + ').', { status: 400 });
      }
      atual = prox.href;
      visitadas.push(atual);
      if (/\/error_page(?:[/?#]|$)/i.test(new URL(atual).pathname)) {
        // error_page com next/origin_link exato na allowlist ainda
        // comprova o anuncio (titularidade NAO: link novo e gerado
        // pela conta a partir da identidade). Sem identidade exata,
        // o curto e invalido/nao encontrado na Shopee (error_page)
        // — sem evidencia, nunca classificar como expirado.
        const idErro = identidadeShopeeDesembrulhada(atual);
        if (idErro) {
          return {
            finalUrl: urlProdutoShopeeCanonica(idErro.shopId, idErro.itemId),
            urlsVisitadas: visitadas,
            shopId: idErro.shopId, itemId: idErro.itemId,
            titularidadeComprovada: false, linkAfiliado: null,
            fonteIdentidade: 'error-page-next-exato'
          };
        }
        throw erroCodigo('link_shopee_invalido',
          'Este link curto da Shopee é inválido ou não foi encontrado (error_page). Gere um novo link pelo Garimpo da sua conta; nenhum semelhante foi usado.',
          { status: 422 });
      }
      const identidade = identidadeShopeeDaUrl(atual);
      if (identidade) {
        return {
          finalUrl: atual, urlsVisitadas: visitadas,
          shopId: identidade.shopId, itemId: identidade.itemId,
          titularidadeComprovada: false, linkAfiliado: null,
          fonteIdentidade: 'redirecionamento'
        };
      }
      continue;
    }
    // Pagina de erro/verify (403 etc.) tambem carrega canonical/next
    // do anuncio exato; ler o corpo nao flexibiliza a identidade.
    if (resp && resp.text) {
      try { html = await require('./respostaLimitada').lerTextoLimitado(resp, 400000); } catch (e) {}
    }
    if (status >= 200 && status < 300 && html) {
      const idPagina = identidadeDaPagina(html, atual);
      if (idPagina) {
        return {
          finalUrl: atual, urlsVisitadas: visitadas,
          shopId: idPagina.shopId, itemId: idPagina.itemId,
          titularidadeComprovada: false, linkAfiliado: null,
          fonteIdentidade: 'canonical-pagina'
        };
      }
      // Meta-refresh para outro curto legitimo sem identidade:
      // seguir o hop (validado) em vez de desistir. window.location
      // de bundle nao desvia da pagina (so vale com identidade, no
      // pos-loop).
      const mRefreshHop = html.match(
        /http-equiv=["']refresh["'][^>]*content=["'][^"']*url=([^"']+)/i);
      if (mRefreshHop) {
        const brutoRefresh = (mRefreshHop[1] || '')
          .replace(/&amp;/g, '&').trim();
        const deepRefresh = destinoDeepShopee(brutoRefresh);
        if (deepRefresh && deepRefresh.identidade) {
          return {
            finalUrl: deepRefresh.url || atual, urlsVisitadas: visitadas,
            shopId: deepRefresh.identidade.shopId,
            itemId: deepRefresh.identidade.itemId,
            titularidadeComprovada: false, linkAfiliado: null,
            fonteIdentidade: 'meta-refresh-pagina'
          };
        }
        let destinoRefresh = null;
        try {
          destinoRefresh = urlResolucaoAutorizada(
            new URL(deepRefresh && deepRefresh.url ? deepRefresh.url
              : brutoRefresh, atual).href);
        } catch (e) { destinoRefresh = null; }
        if (destinoRefresh && !visitadas.includes(destinoRefresh.href)) {
          const idRefresh = identidadeShopeeDaUrl(destinoRefresh.href);
          if (idRefresh) {
            return {
              finalUrl: destinoRefresh.href, urlsVisitadas: visitadas,
              shopId: idRefresh.shopId, itemId: idRefresh.itemId,
              titularidadeComprovada: false, linkAfiliado: null,
              fonteIdentidade: 'meta-refresh-pagina'
            };
          }
          atual = destinoRefresh.href;
          visitadas.push(atual);
          html = '';
          continue;
        }
      }
    }
    break;
  }
  // Verify/captcha da Shopee carrega o destino em ?next=; so vale se
  // o next tambem estiver na allowlist e trouxer a identidade.
  for (let i = visitadas.length - 1; i >= 0; i--) {
    const identidade = identidadeShopeeDaUrl(visitadas[i]);
    if (identidade) {
      return {
        finalUrl: visitadas[i], urlsVisitadas: visitadas,
        shopId: identidade.shopId, itemId: identidade.itemId,
        titularidadeComprovada: false, linkAfiliado: null,
        fonteIdentidade: 'redirecionamento'
      };
    }
    try {
      // Deep links aninhados (AppsFlyer/Shopee): desembrulhar
      // recursivamente somente destinos da allowlist.
      const fila = [visitadas[i]];
      const vistos = new Set();
      for (let nivel = 0; nivel < 4 && fila.length; nivel++) {
        const atualUrl = fila.shift();
        if (!atualUrl || vistos.has(atualUrl)) continue;
        vistos.add(atualUrl);
        const idAtual = identidadeShopeeDaUrl(atualUrl);
        if (idAtual) {
          return {
            finalUrl: atualUrl, urlsVisitadas: visitadas,
            shopId: idAtual.shopId, itemId: idAtual.itemId,
            titularidadeComprovada: false, linkAfiliado: null,
            fonteIdentidade: 'redirecionamento-next'
          };
        }
        const params = new URL(atualUrl).searchParams;
        ['next', 'af_android_url', 'af_ios_url', 'af_dp', 'af_web_dp',
         'deep_link', 'deep_link_value', 'link', 'url', 'target', 'go',
         'redirect', 'origin_link', 'fallback_url'].forEach((k) => {
          const v = params.get(k);
          if (!v) return;
          try {
            const deepParam = destinoDeepShopee(v);
            if (deepParam && deepParam.identidade) {
              fila.push('https://shopee.com.br/product/' +
                deepParam.identidade.shopId + '/' +
                deepParam.identidade.itemId);
              return;
            }
            const bruto = deepParam && deepParam.url ? deepParam.url : v;
            const destino = urlResolucaoAutorizada(
              new URL(bruto, atualUrl).href);
            if (destino) fila.push(destino.href);
          } catch (e) {}
        });
      }
    } catch (e) {}
  }
  const mRefresh = String(html || '').match(
    /(?:http-equiv=["']refresh["'][^>]*content=["'][^"']*url=([^"']+)|window\.location(?:\.href)?\s*=\s*["']([^"']+))/i);
  if (mRefresh) {
    const brutoRefresh = (mRefresh[1] || mRefresh[2] || '')
      .replace(/&amp;/g, '&').trim();
    const deepRefresh = destinoDeepShopee(brutoRefresh);
    if (deepRefresh && deepRefresh.identidade) {
      return {
        finalUrl: deepRefresh.url || atual, urlsVisitadas: visitadas,
        shopId: deepRefresh.identidade.shopId,
        itemId: deepRefresh.identidade.itemId,
        titularidadeComprovada: false, linkAfiliado: null,
        fonteIdentidade: 'meta-refresh-pagina'
      };
    }
    let destinoRefresh = null;
    try {
      destinoRefresh = urlResolucaoAutorizada(new URL(
        deepRefresh && deepRefresh.url ? deepRefresh.url : brutoRefresh,
        atual).href);
    } catch (e) { destinoRefresh = null; }
    const idRefresh = destinoRefresh &&
      identidadeShopeeDaUrl(destinoRefresh.href);
    if (idRefresh) {
      return {
        finalUrl: destinoRefresh.href, urlsVisitadas: visitadas,
        shopId: idRefresh.shopId, itemId: idRefresh.itemId,
        titularidadeComprovada: false, linkAfiliado: null,
        fonteIdentidade: 'meta-refresh-pagina'
      };
    }
  }
  const identidadePagina = identidadeDaPagina(html, atual);
  if (identidadePagina) {
    return {
      finalUrl: atual, urlsVisitadas: visitadas,
      shopId: identidadePagina.shopId, itemId: identidadePagina.itemId,
      titularidadeComprovada: false, linkAfiliado: null,
      fonteIdentidade: 'canonical-pagina'
    };
  }
  const mEstruturada = String(html || '').match(
    /"(?:shopid|shop_id)"\s*:\s*"?([0-9]+)"?[^}]{0,200}"(?:itemid|item_id)"\s*:\s*"?([0-9]+)"?/i) ||
    String(html || '').match(
    /"(?:itemid|item_id)"\s*:\s*"?([0-9]+)"?[^}]{0,200}"(?:shopid|shop_id)"\s*:\s*"?([0-9]+)"?/i);
  if (mEstruturada) {
    const ordemShopPrimeiro = /shop/i.test(mEstruturada[0].slice(0, 30));
    return {
      finalUrl: atual, urlsVisitadas: visitadas,
      shopId: ordemShopPrimeiro ? mEstruturada[1] : mEstruturada[2],
      itemId: ordemShopPrimeiro ? mEstruturada[2] : mEstruturada[1],
      titularidadeComprovada: false, linkAfiliado: null,
      fonteIdentidade: 'estruturado-pagina'
    };
  }
  const mNextPagina = String(html || '').match(
    /(?:name=["']next["'][^>]*value=["']([^"']+)|[?&#]next=([^"'&\s]+))/i);
  if (mNextPagina) {
    try {
      const destinoNext = urlResolucaoAutorizada(new URL(
        decodeURIComponent((mNextPagina[1] || mNextPagina[2] || '')
          .replace(/&amp;/g, '&')), atual).href);
      const idNext = destinoNext && identidadeShopeeDaUrl(destinoNext.href);
      if (idNext) return { finalUrl: destinoNext.href, urlsVisitadas: visitadas,
        shopId: idNext.shopId, itemId: idNext.itemId,
        titularidadeComprovada: false, linkAfiliado: null,
        fonteIdentidade: 'next-pagina-verificacao' };
    } catch (e) {}
  }
  throw erroCodigo('identidade_nao_comprovada',
    'Não consegui comprovar o anúncio exato deste link da Shopee. Nada foi preenchido manualmente ou com semelhante.',
    { status: 422 });
}

// Etapas formais da oferta.
const ETAPAS = ['coletada', 'enriquecida', 'aprovada', 'reconfirmada', 'payload'];
// Formatar NAO aprova: devolve a oferta enriquecida com a mensagem
// proposta, sem nenhum comprovante de aprovacao.
function formatarOferta(oferta, usuario) {
  const o = Object.assign({}, oferta || {});
  delete o.mensagemAprovada; delete o.aprovacaoId; delete o.aprovadoEm;
  const snap = motor.normalizarOferta(Object.assign({}, o, { _usuario: usuario || o._usuario || o.usuario }));
  o._usuario = snap.usuario;
  o.precoSnapshot = snap;
  o.mensagemProposta = motor.montarMensagem(snap);
  o.etapaOferta = o.enriquecidoEm ? 'enriquecida' : 'coletada';
  return o;
}
// Aprovacao explicita registrada NO SERVIDOR: id gerado aqui, com
// usuario, horario, versao do snapshot e mensagem. Campos vindos do
// frontend (mensagemAprovada/precoSnapshot/aprovacaoId) nao comprovam.

// CTO-03: etiqueta esperada e sempre a ATUAL da conta no servidor
// (opcoes.etiqueta injetada pelo servidor ou credenciais salvas),
// nunca campo da oferta/cliente nem ausencia.
async function etiquetaAtualMl(usuario, opcoes) {
  if (opcoes && opcoes.etiqueta) return String(opcoes.etiqueta);
  try {
    const cred = await require('./credenciaisUsuario').obterAsync(usuario) || {};
    return cred.mlEtiqueta || cred.mlLinkbuilderEtiqueta || null;
  } catch (e) { return null; }
}
async function identidadeComEtiquetaAtual(snap, oferta, usuario, opcoes) {
  const identidade = identidadeTitularidade(snap, oferta);
  if (snap.marketplace === 'mercadolivre') {
    identidade.etiqueta = await etiquetaAtualMl(usuario, opcoes);
  }
  return identidade;
}
// Titularidade na previa/aprovacao: link colado de outra conta (ex.:
// meli.la de terceiro) nao vira aprovado; precisa ter sido gerado
// pelo servidor com as credenciais desta conta para este anuncio.
async function exigirTitularidade(snap, oferta, opcoes) {
  let comprovada = false;
  try {
    comprovada = await titularidadeComPromocaoShopee(snap, oferta, opcoes);
  } catch (e) {
    throw erroCodigo(e.codigo || 'registro_indisponivel', e.message, { status: 503 });
  }
  if (!comprovada && opcoes && opcoes.registro) {
    comprovada = titularidadeLinkComprovada(snap.linkAfiliado, snap.usuario,
      snap.marketplace, Object.assign({}, opcoes, {
        etiqueta: await etiquetaAtualMl(snap.usuario, opcoes) }));
  }
  if (!comprovada) {
    throw erroCodigo('link_afiliado_nao_comprovado',
      'Titularidade do link nao comprovada para esta conta/anuncio; gere o link pelo garimpo da sua conta e aprove de novo. Link colado nao e apresentado como seu.',
      { status: 409 });
  }
}
async function registrarAprovacaoServidor(oferta, usuario, opcoes) {
  const aprovada = aprovarOferta(oferta, usuario);
  const snap = aprovada.precoSnapshot;
  await exigirTitularidade(snap, oferta, opcoes);
  // Re-salvar oferta inalterada preserva a aprovacao existente (mesmo
  // id/versao/horario): nao gera nova aprovacao nem nova chave de
  // idempotencia, o que reabriria duplicidade.
  const idDeterministico = 'apr_' + crypto.createHash('sha256')
    .update([snap.usuario, snap.marketplace, snap.anuncioId || snap.itemId || '',
      canonicalizarJson(snapshotSemEscolha(snap)), aprovada.mensagemAprovada].join('|')).digest('hex').slice(0, 40);
  const candidatos = [oferta && oferta.aprovacaoId, idDeterministico].filter(Boolean);
  for (const candidato of candidatos) {
    let existente = null;
    try { existente = await registroOperacional.buscarAprovacao(candidato, opcoes); } catch (e) { existente = null; }
    if (existente && existente.usuario === snap.usuario &&
        existente.mensagem === aprovada.mensagemAprovada &&
        snapshotsIguais(snapshotSemEscolha(existente.snapshot), snapshotSemEscolha(snap))) {
      aprovada.aprovacaoId = existente.id;
      aprovada.aprovacaoVersao = existente.versao;
      aprovada.aprovadoEm = existente.aprovadoEm;
      aprovada.aprovadoPor = snap.usuario;
      aprovada.aprovacaoPreservada = true;
      return aprovada;
    }
  }
  const versao = Number((oferta && oferta.aprovacaoVersao) || 0) + 1;
  const id = idDeterministico;
  const registro = {
    id, usuario: snap.usuario, marketplace: snap.marketplace,
    itemId: snap.anuncioId || snap.itemId || null,
    snapshot: snap, mensagem: aprovada.mensagemAprovada,
    versao, aprovadoEm: new Date().toISOString()
  };
  await registroOperacional.salvarAprovacao(registro, opcoes);
  aprovada.aprovacaoId = id;
  aprovada.aprovacaoVersao = versao;
  aprovada.aprovadoEm = registro.aprovadoEm;
  aprovada.aprovadoPor = snap.usuario;
  return aprovada;
}
// OS-001D fechamento: previa integral registrada no servidor.
// O hash cobre usuario, anuncio, snapshot completo, modelo e versao,
// mensagem final e link. A versao do modelo isolada nunca e prova.
function conteudoIntegralPrevia(snapshot, mensagem) {
  const modelo = snapshot && snapshot.modeloMensagem ? snapshot.modeloMensagem : null;
  return {
    usuario: snapshot ? snapshot.usuario : null,
    marketplace: snapshot ? snapshot.marketplace : null,
    anuncioId: snapshot ? snapshot.anuncioId : null,
    shopId: snapshot ? snapshot.shopId : null,
    vendedorId: snapshot ? snapshot.vendedorId : null,
    variacaoId: snapshot ? snapshot.variacaoId : null,
    snapshot: snapshot || null,
    modeloId: modelo ? modelo.id : null,
    modeloVersao: modelo ? Number(modelo.versao || 1) : null,
    modeloMensagem: modelo,
    escolhaModelo: snapshot && snapshot.escolhaModelo ? snapshot.escolhaModelo : null,
    mensagem: mensagem || null,
    linkAfiliado: snapshot ? snapshot.linkAfiliado : null
  };
}
function hashIntegralPrevia(snapshot, mensagem) {
  return crypto.createHash('sha256')
    .update(canonicalizarJson(conteudoIntegralPrevia(snapshot, mensagem)))
    .digest('hex');
}
async function registrarPreviaServidor(oferta, usuario, opcoes) {
  const candidata = aprovarOferta(oferta, usuario);
  const snap = candidata.precoSnapshot;
  await exigirTitularidade(snap, oferta, opcoes);
  const mensagem = candidata.mensagemAprovada;
  const modelo = snap.modeloMensagem || null;
  const registro = {
    id: 'prev_' + crypto.randomUUID(),
    usuario: snap.usuario, marketplace: snap.marketplace,
    itemId: snap.anuncioId || null,
    hashIntegral: hashIntegralPrevia(snap, mensagem),
    snapshot: snap, mensagem,
    modeloId: modelo ? modelo.id : null,
    modeloVersao: modelo ? Number(modelo.versao || 1) : null,
    escolhaModelo: snap.escolhaModelo || null,
    linkAfiliado: snap.linkAfiliado,
    criadoEm: new Date().toISOString(), aprovacaoId: null
  };
  await registroOperacional.salvarPrevia(registro, opcoes);
  return {
    previaId: registro.id, mensagemFinal: mensagem,
    escolhaModelo: registro.escolhaModelo,
    modeloId: registro.modeloId, modeloVersao: registro.modeloVersao,
    linkAfiliado: registro.linkAfiliado, hashIntegral: registro.hashIntegral
  };
}
async function aprovarComPreviaServidor(oferta, usuario, previaId, opcoes) {
  if (!previaId) {
    throw erroCodigo('previa_ausente',
      'Aprovacao bloqueada: confira a mensagem final completa antes de aprovar.',
      { status: 409 });
  }
  const previa = await registroOperacional.buscarPrevia(String(previaId), opcoes);
  if (!previa) {
    throw erroCodigo('previa_nao_encontrada',
      'Previa final nao encontrada no servidor; confira a mensagem final e aprove de novo.',
      { status: 409 });
  }
  const candidata = aprovarOferta(oferta, usuario);
  const snap = candidata.precoSnapshot;
  const mensagem = candidata.mensagemAprovada;
  const modelo = snap.modeloMensagem || null;
  const divergencias = [];
  if (previa.usuario !== snap.usuario) divergencias.push('usuario');
  if ((previa.marketplace || null) !== (snap.marketplace || null) ||
      (previa.itemId || null) !== (snap.anuncioId || null)) divergencias.push('anuncio');
  if (!snapshotsIguais(previa.snapshot, snap)) divergencias.push('snapshot');
  if ((previa.modeloId || null) !== (modelo ? modelo.id : null)) divergencias.push('modelo');
  if ((previa.modeloVersao == null ? null : Number(previa.modeloVersao)) !==
      (modelo ? Number(modelo.versao || 1) : null)) divergencias.push('modelo_versao');
  const modeloPrevia = previa.snapshot && previa.snapshot.modeloMensagem
    ? previa.snapshot.modeloMensagem : null;
  if (!snapshotsIguais(modeloPrevia, modelo)) divergencias.push('modelo_conteudo');
  const escolhaPrevia = previa.escolhaModelo ||
    (previa.snapshot && previa.snapshot.escolhaModelo) || null;
  if (!snapshotsIguais(escolhaPrevia, snap.escolhaModelo || null)) {
    divergencias.push('escolha_modelo');
  }
  if (previa.mensagem !== mensagem) divergencias.push('mensagem');
  if ((previa.linkAfiliado || null) !== (snap.linkAfiliado || null)) divergencias.push('link');
  if (previa.hashIntegral !== hashIntegralPrevia(previa.snapshot, previa.mensagem) ||
      previa.hashIntegral !== hashIntegralPrevia(snap, mensagem)) {
    divergencias.push('hash_integral');
  }
  if (divergencias.length) {
    // RO-003: motivo especifico e acionavel, nunca aviso generico
    // em loop. Sem mudanca real de conteudo nao ha divergencia e a
    // segunda confirmacao conclui a aprovacao da previa exibida.
    const rotulos = {
      usuario: 'a conta', anuncio: 'o anuncio',
      snapshot: 'preco/condicao do anuncio', modelo: 'o modelo de mensagem',
      modelo_versao: 'a versao do modelo',
      modelo_conteudo: 'o texto do modelo',
      escolha_modelo: 'a escolha do modelo', mensagem: 'a mensagem final',
      link: 'o link de afiliado', hash_integral: 'o conteudo integral'
    };
    const motivos = divergencias.map((d) => rotulos[d] || d);
    throw erroCodigo('previa_divergente',
      'Mudou depois da conferencia: ' + motivos.join(', ') +
      '. Nada foi aprovado com conteudo diferente do exibido; ' +
      'toque em Aprovar para gerar a nova mensagem final, confira ' +
      'e aprove explicitamente de novo.',
      { status: 409, divergencias });
  }
  const aprovada = await registrarAprovacaoServidor(oferta, usuario, opcoes);
  aprovada.previaId = previa.id;
  await registroOperacional.marcarPreviaAprovada(previa.id, aprovada.aprovacaoId, opcoes);
  return aprovada;
}
function aprovarOferta(oferta, usuario) {
  const o = Object.assign({}, oferta || {});
  const snap = motor.normalizarOferta(Object.assign({}, o, { _usuario: usuario || o._usuario || o.usuario }));
  if (snap.precoCentavos == null) throw erroCodigo('sem_preco_confirmado', 'Oferta sem preco confirmado nao pode ser aprovada.');
  if (snap.erroPreco) throw erroCodigo(snap.erroPreco, snap.erroPreco === 'de_menor_que_por' ? 'De menor que o Por: preco de origem inconsistente (unidade), oferta nao pode ser aprovada nem simulada como valida. Faca nova leitura do anuncio.' : 'Preco condicionado sem condicao comprovada nao pode ser aprovado.');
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
  delete o.motivoNovaAprovacao;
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
  const inconsistencia = motor.validarSnapshotConsistente(snap);
  if (inconsistencia) {
    return { ok: false, codigo: inconsistencia, motivo: 'Preco aprovado inconsistente (De menor que o Por ou percentual incompativel); oferta bloqueada ate nova leitura/aprovacao. Confira a unidade do preco de origem.' };
  }
  const esperada = motor.montarMensagem(snap);
  const esperadaLegada = motor.montarMensagem(snap, null, { ordemLegada: true });
  if (mensagem !== esperada && mensagem !== esperadaLegada) {
    return { ok: false, codigo: 'aprovacao_divergente', motivo: 'Mensagem aprovada diverge do snapshot aprovado; exige nova aprovacao.', esperada };
  }
  if (snap.precoCentavos == null || snap.erroPreco) {
    return { ok: false, codigo: snap.erroPreco || 'sem_preco_confirmado', motivo: 'Snapshot aprovado sem preco/condicao comprovados; envio bloqueado.' };
  }
  if (!snap.linkAfiliado || !urlMarketplaceAutorizada(snap.linkAfiliado, snap.marketplace)) {
    return { ok: false, codigo: 'link_afiliado_nao_comprovado', motivo: 'Link aprovado fora do dominio autorizado do marketplace; envio bloqueado.' };
  }
  if (snap.cupom) {
    const info = snap.cupomInfo || {};
    const hoje = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit'
    }).format(new Date());
    if (!info.validade || String(info.validade).slice(0, 10) < hoje ||
        info.marketplace !== snap.marketplace ||
        String(info.usuario || '').toLowerCase() !== String(snap.usuario || '').toLowerCase()) {
      return { ok: false, codigo: 'cupom_nao_comprovado', motivo: 'Cupom aprovado sem vinculo valido (marketplace/conta/validade) ou expirado; exige nova aprovacao.' };
    }
  }
  return { ok: true, snapshot: snap, mensagem };
}

// Camada obrigatoria: bloqueio global, usuario, destino identificado e
// validado pelo servidor, aprovacao registrada no servidor, titularidade
// duravel do link vinculada a identidade, reconfirmacao com dados
// comparaveis (true/ok:true sozinhos NAO bastam) e compararAprovado.
async function garantirBloqueioGlobal(opcoes) {
  let bloqueado = false;
  try { bloqueado = await registroOperacional.bloqueioGlobalAtivo(opcoes || {}); }
  catch (e) { throw erroCodigo(e.codigo || 'registro_indisponivel', e.message); }
  if (bloqueado) throw erroCodigo('bloqueio_global_disparos',
    'Bloqueio global de disparos ativo; nenhum envio real autorizado.');
  return true;
}
async function finalizarReserva(chaveIdempotencia, estado, detalhe, opcoes) {
  if (!chaveIdempotencia) return null;
  return registroOperacional.atualizarReserva(chaveIdempotencia, estado, detalhe || {}, opcoes);
}
async function autorizarEnvio(opcoes) {
  const op = opcoes || {};
  const oferta = op.oferta || {};
  const usuario = String(op.usuario || oferta._usuario || oferta.usuario || '').trim().toLowerCase();
  if (!usuario) return { ok: false, codigo: 'sem_usuario', motivo: 'Usuario autenticado nao identificado; envio bloqueado sem fallback de conta.' };
  // Bloqueio global vale para toda rota real (preview, individual,
  // teste, lote, multi-grupo). Simulacao nao aciona transporte e nao
  // passa por aqui como envio real.
  if (op.simulacao !== true) {
    let bloqueado = false;
    try { bloqueado = await registroOperacional.bloqueioGlobalAtivo(op); }
    catch (e) { return { ok: false, codigo: e.codigo || 'registro_indisponivel', motivo: e.message }; }
    if (bloqueado) return { ok: false, codigo: 'bloqueio_global_disparos', motivo: 'Bloqueio global de disparos ativo; nenhum envio real autorizado.' };
  }
  if (oferta._usuario && String(oferta._usuario).toLowerCase() !== usuario) {
    return { ok: false, codigo: 'isolamento_usuario', motivo: 'Oferta pertence a outra conta; envio bloqueado.' };
  }
  // Destino escolhido e preservado e validado em todo o fluxo:
  // interface -> rota -> autorizacao -> transporte -> auditoria.
  // Real exige destino identificado e autorizado. Simulacao com
  // destino escolhido valida igual (mesmas regras, so muda o
  // transporte); simulacao sem destino nao inventa um.
  {
    const validos = (op.destinosValidos || []).map(String).filter(Boolean);
    const destino = op.destinoJid != null && op.destinoJid !== '' ? String(op.destinoJid) : '';
    // Destino simulado explicito: somente simulacao em homologacao
    // (HOMOLOGACAO=1 no servidor), sem grupo real/WhatsApp. As demais
    // validacoes (aprovacao, titularidade, reconfirmacao, payload)
    // sao exatamente as do envio real. Producao e envio real exigem
    // destino real @g.us validado.
    const ambiente = require('./ambienteHomologacao');
    const destinoSimuladoOk = op.simulacao === true &&
      ambiente.ehHomologacao(op.env) &&
      ambiente.ehDestinoSimulacao(destino) &&
      validos.includes(destino);
    if (!destinoSimuladoOk && (op.simulacao !== true || destino)) {
      if (!destino || !/@g\.us$/.test(destino) || !validos.length || !validos.includes(destino)) {
        return { ok: false, codigo: 'destino_invalido', motivo: 'Destino nao identificado ou fora dos grupos validados pelo servidor para esta conta; envio bloqueado.' };
      }
    }
  }
  const aprovacaoLocal = validarAprovacao(oferta);
  if (!aprovacaoLocal.ok) return aprovacaoLocal;
  // Aprovacao precisa existir no registro do servidor, identica ao
  // snapshot/mensagem apresentados. Frontend nao comprova aprovacao.
  let registroAprovacao = null;
  { // aprovacao registrada sempre exigida (sem flag de bypass)
    if (!oferta.aprovacaoId) {
      return { ok: false, codigo: 'aprovacao_nao_registrada', motivo: 'Aprovacao nao registrada no servidor; aprove explicitamente pelo painel antes de enviar.' };
    }
    try { registroAprovacao = await registroOperacional.buscarAprovacao(oferta.aprovacaoId, op); }
    catch (e) { return { ok: false, codigo: e.codigo || 'registro_indisponivel', motivo: e.message }; }
    if (!registroAprovacao || registroAprovacao.usuario !== usuario ||
        registroAprovacao.mensagem !== aprovacaoLocal.mensagem ||
        !snapshotsIguais(registroAprovacao.snapshot, aprovacaoLocal.snapshot)) {
      return { ok: false, codigo: 'aprovacao_nao_registrada', motivo: 'Aprovacao apresentada nao confere com o registro do servidor; exige nova aprovacao explicita.' };
    }
  }
  const snap = aprovacaoLocal.snapshot;
  if (snap.usuario && String(snap.usuario).toLowerCase() !== usuario) {
    return { ok: false, codigo: 'isolamento_usuario', motivo: 'Snapshot aprovado pertence a outra conta; envio bloqueado.' };
  }
  { // titularidade sempre exigida (sem flag de bypass)
    let comprovada = false;
    try {
      comprovada = await titularidadeComPromocaoShopee(snap, oferta, op);
    } catch (e) { return { ok: false, codigo: e.codigo || 'registro_indisponivel', motivo: e.message }; }
    // Compatibilidade de teste/integracao: registro injetado pelo
    // servidor (nunca indicador do cliente) tambem comprova.
    if (!comprovada && op.registro) {
      comprovada = titularidadeLinkComprovada(snap.linkAfiliado, usuario,
        snap.marketplace, Object.assign({}, op, {
          etiqueta: await etiquetaAtualMl(usuario, op) }));
    }
    if (!comprovada) {
      return { ok: false, codigo: 'link_afiliado_nao_comprovado', motivo: 'Titularidade do link nao comprovada no registro duravel do servidor para este usuario/anuncio; gere o link novamente e aprove de novo.' };
    }
  }
  if (typeof op.verificar !== 'function') {
    return { ok: false, codigo: 'sem_verificador', motivo: 'Reconfirmacao operacional indisponivel; envio bloqueado.' };
  }
  let r;
  try { r = await op.verificar(oferta); } catch (e) {
    return { ok: false, codigo: (e && e.codigo) || 'verificacao_falhou', motivo: (e && e.message) || 'Reconfirmacao falhou; envio bloqueado.', divergencias: e && e.divergencias || null, novaVersaoSomentePor: e && e.novaVersaoSomentePor || null };
  }
  if (!(r && typeof r === 'object' && r.ok === true)) {
    return { ok: false, codigo: (r && r.codigo) || 'reconfirmacao_sem_evidencia', motivo: (r && r.motivo) || 'Reconfirmacao sem evidencia comparavel; envio bloqueado.', divergencias: (r && r.divergencias) || null, novaVersaoSomentePor: (r && r.novaVersaoSomentePor) || null };
  }
  const atual = r.snapshotAtual || r.ofertaAtual || r.atual;
  if (!atual || typeof atual !== 'object') {
    return { ok: false, codigo: 'reconfirmacao_sem_evidencia', motivo: 'Reconfirmacao nao trouxe dados comparaveis (identidade/preco/link/condicao); envio bloqueado.' };
  }
  const cmp = motor.compararAprovado(snap, atual);
  if (!cmp.ok) {
    return { ok: false, codigo: 'exige_nova_aprovacao', motivo: 'Dados reconfirmados divergem do aprovado (' + cmp.divergencias.join(', ') + '); exige nova aprovacao.', divergencias: cmp.divergencias };
  }
  // Identidade/link reconfirmados precisam existir, nao so nao divergir.
  if (snap.anuncioId && !cmp.atual.anuncioId) {
    return { ok: false, codigo: 'identidade_nao_confirmada', motivo: 'Identidade do anuncio nao reconfirmada; envio bloqueado.' };
  }
  if (!cmp.atual.linkAfiliado || cmp.atual.linkAfiliado !== snap.linkAfiliado) {
    return { ok: false, codigo: 'link_nao_reconfirmado', motivo: 'Link aprovado nao reconfirmado identico; envio bloqueado.' };
  }
  const texto = aprovacaoLocal.mensagem;
  if (op.payloadTexto != null && String(op.payloadTexto) !== texto) {
    return { ok: false, codigo: 'payload_divergente', motivo: 'Payload final diverge da mensagem aprovada; envio bloqueado.' };
  }
  // Idempotencia: mesma aprovacao+destino ja enviada/incerta nao repete.
  // Idempotencia consolidada: usuario + aprovacao + destino efetivo.
  // Nenhuma chave legada (titulo/link/texto) participa.
  const chaveIdempotencia = oferta.aprovacaoId
    ? usuario + '|' + oferta.aprovacaoId + '|' + String(op.destinoJid || '')
    : null;
  if (op.simulacao !== true && chaveIdempotencia) {
    try {
      { // Reserva atomica sempre: so um concorrente consegue; os demais
        // bloqueiam aqui, antes de qualquer transporte.
        const reserva = await registroOperacional.reservarEnvio(
          { usuario, aprovacaoId: oferta.aprovacaoId || null, destino: op.destinoJid || null, chaveIdempotencia }, op);
        if (!reserva.reservado) {
          return { ok: false, codigo: reserva.estado === 'duvidosa' ? 'envio_duvidoso' : 'duplicado',
            motivo: 'Envio ja reservado/registrado como ' + (reserva.estado || 'enviando') + ' para esta aprovacao/destino; nao repetir sem reconciliar.' };
        }
      }
    } catch (e) { return { ok: false, codigo: e.codigo || 'registro_indisponivel', motivo: e.message }; }
  }
  return { ok: true, usuario, snapshot: snap, mensagem: texto, payload: { text: texto },
    etapaOferta: 'payload', aprovacaoId: oferta.aprovacaoId || null,
    destinoJid: op.destinoJid ? String(op.destinoJid) : null, chaveIdempotencia };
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
  cookieHeaderMl,
  registrarLinkGeradoServidor,
  canonicalizarJson,
  snapshotsIguais,
  identidadeShopeeDaUrl,
  urlProdutoShopeeCanonica,
  identidadeShopeeDesembrulhada,
  origemGeracaoShopee,
  validarLinkGeradoShopee,
  hostResolucaoAutorizado,
  hostShopeeCurto,
  urlResolucaoAutorizada,
  resolverLinkMarketplace,
  titularidadeLinkComprovada,
  titularidadeLinkDuravel, registroLinkShopeeConta, comprovacaoOperacionalMl, hashCredencialMl,
  validarDestinoLinkGeradoShopee, identidadeTitularidade,
  validarEvidenciaTitularidade, evidenciaVigente,
  formatarOferta,
  registrarAprovacaoServidor,
  registrarPreviaServidor,
  aprovarComPreviaServidor,
  hashIntegralPrevia,
  aprovarOferta,
  validarAprovacao,
  garantirBloqueioGlobal,
  finalizarReserva,
  autorizarEnvio
};
