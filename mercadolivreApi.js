// mercadolivreApi.js - Fase ML-1: leitura segura (garimpo), sem envio.
// Comissao: 100% da Barbara, no Mercado Pago dela. O link de afiliada
// NAO e gerado aqui: ele nasce na conta de afiliada da Barbara (meli.la).
// Sem esse link o produto fica pendente e nao deve ser enviado.
// Credenciais so por variavel de ambiente; nenhum segredo e retornado.
const { formatarOfertaMercadoLivre } = require('./mercadolivreService');
const API = 'https://api.mercadolibre.com';
let tokenCache = { valor: null, expiraEm: 0 };
function configuracao(env) {
  env = env || process.env;
  return { clientId: env.MERCADOLIVRE_CLIENT_ID || '', clientSecret: env.MERCADOLIVRE_CLIENT_SECRET || '', accessToken: env.MERCADOLIVRE_ACCESS_TOKEN || '', refreshToken: env.MERCADOLIVRE_REFRESH_TOKEN || '' };
}
function statusMercadoLivre(env) {
  const c = configuracao(env);
  return { marketplace: 'mercadolivre', fase: 'ML-1-leitura', envioHabilitado: false, credenciaisConfiguradas: Boolean(c.accessToken || (c.clientId && c.clientSecret)), comissao: { dona: 'Barbara', percentualDona: 100, destino: 'Mercado Pago da Barbara' }, linkAfiliada: 'gerado na conta de afiliada da Barbara (meli.la); nao gerado pelo sistema' };
}
async function pedirToken(corpo, fetchFn) {
  const r = await fetchFn(API + '/oauth/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: new URLSearchParams(corpo).toString() });
  const dados = await r.json().catch(() => ({}));
  if (!r.ok || !dados.access_token) { const e = new Error('Mercado Livre nao autorizou a leitura (HTTP ' + r.status + '). Confira as credenciais do aplicativo.'); e.status = (r.status === 401 || r.status === 403) ? 503 : 502; throw e; }
  tokenCache = { valor: dados.access_token, expiraEm: Date.now() + Math.max(60, (dados.expires_in || 3600) - 120) * 1000 };
  return tokenCache.valor;
}
async function obterToken(env, fetchFn) {
  const c = configuracao(env); fetchFn = fetchFn || fetch;
  if (c.accessToken) return c.accessToken;
  if (tokenCache.valor && Date.now() < tokenCache.expiraEm) return tokenCache.valor;
  if (!c.clientId || !c.clientSecret) { const e = new Error('Credenciais do Mercado Livre nao configuradas no servidor (MERCADOLIVRE_CLIENT_ID e MERCADOLIVRE_CLIENT_SECRET).'); e.status = 503; throw e; }
  if (c.refreshToken) return pedirToken({ grant_type: 'refresh_token', client_id: c.clientId, client_secret: c.clientSecret, refresh_token: c.refreshToken }, fetchFn);
  return pedirToken({ grant_type: 'client_credentials', client_id: c.clientId, client_secret: c.clientSecret }, fetchFn);
}
function normalizarProduto(item) {
  const preco = Number(item.price) || 0;
  const precoAntigo = Number(item.original_price) || null;
  const produto = { id: item.id, marketplace: 'mercadolivre', nome: item.title || '', preco: preco, precoAntigo: (precoAntigo && precoAntigo > preco) ? precoAntigo : null, descontoPercentual: (precoAntigo && precoAntigo > preco) ? Math.round((1 - preco / precoAntigo) * 100) : 0, imagem: String(item.thumbnail || '').replace('http:', 'https:'), linkProduto: item.permalink || '', vendedor: (item.seller && item.seller.nickname) || null, freteGratis: Boolean(item.shipping && item.shipping.free_shipping), comissaoDona: 'Barbara', comissaoPercentualDona: 100, destinoComissao: 'Mercado Pago da Barbara', linkAfiliado: null, linkAfiliadoStatus: 'pendente_gerar_na_conta_da_barbara', prontoParaEnviar: false };
  produto.mensagemPreview = formatarOfertaMercadoLivre(produto, '[link de afiliada da Barbara]', null);
  return produto;
}
async function buscarProdutosMercadoLivre(termo, limite, opcoes) {
  opcoes = opcoes || {};
  const busca = String(termo || '').trim();
  if (!busca) { const e = new Error('Informe o termo de busca.'); e.status = 400; throw e; }
  const qtd = Math.min(20, Math.max(1, Number(limite) || 5));
  const fetchFn = opcoes.fetchFn || fetch;
  const token = opcoes.token || await obterToken(opcoes.env, fetchFn);
  const url = API + '/sites/MLB/search?q=' + encodeURIComponent(busca) + '&limit=' + qtd;
  const r = await fetchFn(url, { headers: { authorization: 'Bearer ' + token, accept: 'application/json' } });
  const dados = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error('Busca no Mercado Livre falhou (HTTP ' + r.status + ').'); e.status = (r.status === 401 || r.status === 403) ? 503 : 502; throw e; }
  const vistos = new Set(); const produtos = [];
  for (const item of (dados.results || [])) { if (!item || !item.id || vistos.has(item.id)) continue; vistos.add(item.id); produtos.push(normalizarProduto(item)); }
  return { termo: busca, total: produtos.length, envioHabilitado: false, produtos: produtos };
}
module.exports = { statusMercadoLivre, buscarProdutosMercadoLivre, normalizarProduto };
