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
function decodificarHtmlMl(texto){return String(texto||'').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&nbsp;/g,' ');} function textoHtmlMl(html){return decodificarHtmlMl(String(html||'').replace(/<[^>]*>/g,' ')).replace(/\s+/g,' ').trim();} function linkComissaoMl(url,etiqueta){try{const u=new URL(url);u.search='';u.hash='';if(etiqueta)u.searchParams.set('matt_word',etiqueta);return u.toString();}catch(e){return url;}} function extrairProdutosHtmlMl(html,etiqueta,limite){const produtos=[];const vistos=new Set();const re=/<a[^>]+href="([^"]*(?:mercadolivre\.com\.br)[^"]*(?:MLB-?\d+)[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi;let m;while((m=re.exec(String(html||'')))&&produtos.length<(limite||20)){const url=decodificarHtmlMl(m[1]);const idMatch=url.match(/MLB-?(\d+)/i);if(!idMatch)continue;const id='MLB'+idMatch[1];if(vistos.has(id))continue;const nome=textoHtmlMl(m[2]);if(nome.length<8)continue;const trecho=String(html).slice(m.index,m.index+3000);const precoMatch=trecho.match(/andes-money-amount__fraction[^>]*>([\d.]+)</);const centMatch=trecho.match(/andes-money-amount__cents[^>]*>(\d+)</);const preco=precoMatch?Number(precoMatch[1].replace(/\./g,'')+'.'+(centMatch?centMatch[1]:'00')):0;const imgMatch=trecho.match(/<img[^>]+src="(https:[^"]+mlstatic[^"]*)"/i);vistos.add(id);const link=linkComissaoMl(url,etiqueta);const produto={id:id,marketplace:'mercadolivre',nome:nome,preco:preco,precoAntigo:null,descontoPercentual:0,imagem:imgMatch?decodificarHtmlMl(imgMatch[1]):'',link:link,linkAfiliado:link,etiqueta:etiqueta||null};produto.mensagemPreview=formatarOfertaMercadoLivre(produto,link,null);produtos.push(produto);}return produtos;} async function buscarComCookieMl(termo,limite,opcoes,fetchFn){const slug=String(termo||'').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');const urls=['https://lista.mercadolivre.com.br/'+slug,'https://www.mercadolivre.com.br/'+slug,'https://www.mercadolivre.com.br/jm/search?as_word='+encodeURIComponent(termo)];let ultimoErro=null;for(const url of urls){try{const r=await fetchFn(url,{headers:{Cookie:opcoes.cookie,'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',Accept:'text/html,application/xhtml+xml','Accept-Language':'pt-BR,pt;q=0.9'},redirect:'follow'});const html=await r.text();const produtos=extrairProdutosHtmlMl(html,opcoes.etiqueta,limite);console.log('[garimpo-ml] html '+new URL(url).hostname+' status='+r.status+' bytes='+html.length+' produtos='+produtos.length);if(produtos.length)return{termo:termo,total:produtos.length,envioHabilitado:false,produtos:produtos};if(r.status===401||r.status===403)ultimoErro=new Error('Sessao do Mercado Livre expirada ou bloqueada. Cole um cookie novo em Configuracoes e tente de novo.');}catch(e){console.log('[garimpo-ml] html rede falhou');ultimoErro=e;}}if(ultimoErro&&/Sessao/.test(ultimoErro.message))throw ultimoErro;throw new Error('Nenhum produto encontrado no Mercado Livre. Confira a etiqueta e o cookie salvos em Configuracoes.');} async function buscarComCookieMlAntigo(termo,limite,opcoes,fetchFn){const slug=encodeURIComponent(String(termo||'').trim().toLowerCase().replace(/\s+/g,'-'));const r=await fetchFn('https://lista.mercadolivre.com.br/'+slug,{redirect:'manual',headers:{Cookie:opcoes.cookie,'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126 Safari/537.36',Accept:'text/html,application/xhtml+xml','Accept-Language':'pt-BR,pt;q=0.9'}});const html=await r.text();const destino=r.headers&&r.headers.get?r.headers.get('location')||'':'';if(r.status===401||r.status===403||/\/login/i.test(destino)||/captcha|verifica[cç][aã]o de seguran/i.test(html.slice(0,4000))){throw new Error('Sessao do Mercado Livre expirada ou bloqueada. Cole um cookie novo em Configuracoes e tente de novo.');}if(!r.ok&&r.status!==302){throw new Error('Nao foi possivel buscar no Mercado Livre agora. Tente novamente em instantes.');}const produtos=extrairProdutosHtmlMl(html,opcoes.etiqueta,limite);if(!produtos.length){throw new Error('Nenhum produto encontrado no Mercado Livre. Confira a etiqueta e o cookie salvos em Configuracoes.');}return produtos;} async function buscarApiComCookieMl(termo,limite,opcoes,fetchFn){try{const r=await fetchFn(API+'/sites/MLB/search?q='+encodeURIComponent(termo)+'&limit='+limite,{headers:{Cookie:opcoes.cookie,accept:'application/json','User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36'}});console.log('[garimpo-ml] api status='+r.status);if(!r.ok)return null;const dados=await r.json().catch(()=>null);const itens=(dados&&dados.results)||[];if(!itens.length)return null;const produtos=itens.slice(0,limite).map(function(item){const p=normalizarProduto(item);const link=linkComissaoMl(item.permalink||p.link,opcoes.etiqueta);p.link=link;p.linkAfiliado=link;p.etiqueta=opcoes.etiqueta;p.mensagemPreview=formatarOfertaMercadoLivre(p,link,null);return p;});return{termo:termo,total:produtos.length,envioHabilitado:false,produtos:produtos};}catch(e){console.log('[garimpo-ml] api falhou');return null;}} async function buscarProdutosMercadoLivre(termo, limite, opcoes) {
  opcoes = opcoes || {};
  const busca = String(termo || '').trim();
  if (!busca) { const e = new Error('Informe o termo de busca.'); e.status = 400; throw e; }
  const qtd = Math.min(20, Math.max(1, Number(limite) || 5));
  const fetchFn = opcoes.fetchFn || fetch;
  if(opcoes.etiqueta&&opcoes.cookie){try{try{return await buscarComCookieMl(busca, qtd, opcoes, fetchFn);}catch(erroHtml){const viaApi=await buscarApiComCookieMl(busca,qtd,opcoes,fetchFn);if(viaApi)return viaApi;console.log('[garimpo-ml] html falhou: '+String(erroHtml&&erroHtml.message||erroHtml).slice(0,120));throw erroHtml;}}catch(e){const c=configuracao(opcoes.env);if(!c.accessToken&&!c.clientId)throw e;}} const token = opcoes.token || await obterToken(opcoes.env, fetchFn);
  const url = API + '/sites/MLB/search?q=' + encodeURIComponent(busca) + '&limit=' + qtd;
  const r = await fetchFn(url, { headers: { authorization: 'Bearer ' + token, accept: 'application/json' } });
  const dados = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error('Busca no Mercado Livre falhou (HTTP ' + r.status + ').'); e.status = (r.status === 401 || r.status === 403) ? 503 : 502; throw e; }
  const vistos = new Set(); const produtos = [];
  for (const item of (dados.results || [])) { if (!item || !item.id || vistos.has(item.id)) continue; vistos.add(item.id); produtos.push(normalizarProduto(item)); }
  return { termo: busca, total: produtos.length, envioHabilitado: false, produtos: produtos };
}
module.exports = { extrairProdutosHtmlMl, buscarComCookieMl, statusMercadoLivre, buscarProdutosMercadoLivre, normalizarProduto };
