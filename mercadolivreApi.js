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
function decodificarHtmlMl(texto){return String(texto||'').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&nbsp;/g,' ');} function textoHtmlMl(html){return decodificarHtmlMl(String(html||'').replace(/<[^>]*>/g,' ')).replace(/\s+/g,' ').trim();} function linkComissaoMl(url,etiqueta){try{const u=new URL(url);u.search='';u.hash='';if(etiqueta)u.searchParams.set('matt_word',etiqueta);return u.toString();}catch(e){return url;}} function extrairProdutosHtmlMl(html,etiqueta,limite){const produtos=[];const vistos=new Set();const re=/<a[^>]+href="([^"]*(?:mercadolivre\.com\.br)[^"]*(?:MLB-?\d+)[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi;let m;while((m=re.exec(String(html||'')))&&produtos.length<(limite||20)){const url=decodificarHtmlMl(m[1]);const idMatch=url.match(/MLB-?(\d+)/i);if(!idMatch)continue;const id='MLB'+idMatch[1];if(vistos.has(id))continue;const nome=textoHtmlMl(m[2]);if(nome.length<8)continue;const trecho=String(html).slice(m.index,m.index+3000);const precoMatch=trecho.match(/andes-money-amount__fraction[^>]*>([\d.]+)</);const centMatch=trecho.match(/andes-money-amount__cents[^>]*>(\d+)</);const preco=precoMatch?Number(precoMatch[1].replace(/\./g,'')+'.'+(centMatch?centMatch[1]:'00')):0;const imgMatch=trecho.match(/<img[^>]+src="(https:[^"]+mlstatic[^"]*)"/i);vistos.add(id);const link=linkComissaoMl(url,etiqueta);const produto={id:id,marketplace:'mercadolivre',nome:nome,preco:preco,precoAntigo:null,descontoPercentual:0,imagem:imgMatch?decodificarHtmlMl(imgMatch[1]):'',link:link,linkAfiliado:link,etiqueta:etiqueta||null};produto.mensagemPreview=formatarOfertaMercadoLivre(produto,link,null);produtos.push(produto);}return produtos;} async function buscarComCookieMl(termo,limite,opcoes,fetchFn){const slug=String(termo||'').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');const urls=['https://lista.mercadolivre.com.br/'+slug,'https://www.mercadolivre.com.br/'+slug,'https://www.mercadolivre.com.br/jm/search?as_word='+encodeURIComponent(termo)];let ultimoErro=null;for(const url of urls){try{const r=await fetchFn(url,{headers:{Cookie:opcoes.cookie,'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',Accept:'text/html,application/xhtml+xml','Accept-Language':'pt-BR,pt;q=0.9'},redirect:'follow'});const html=await r.text();const produtos=extrairProdutosHtmlMl(html,opcoes.etiqueta,limite);console.log('[garimpo-ml] html '+new URL(url).hostname+' status='+r.status+' bytes='+html.length+' produtos='+produtos.length);if(produtos.length)return{termo:termo,total:produtos.length,envioHabilitado:false,produtos:produtos};if(r.status===401||r.status===403)ultimoErro=new Error('Sessao do Mercado Livre expirada ou bloqueada. Cole um cookie novo em Configuracoes e tente de novo.');}catch(e){console.log('[garimpo-ml] html rede falhou');ultimoErro=e;}}if(ultimoErro&&/Sessao/.test(ultimoErro.message))throw ultimoErro;throw new Error('Nenhum produto encontrado no Mercado Livre. Confira a etiqueta e o cookie salvos em Configuracoes.');} async function buscarComCookieMlAntigo(termo,limite,opcoes,fetchFn){const slug=encodeURIComponent(String(termo||'').trim().toLowerCase().replace(/\s+/g,'-'));const r=await fetchFn('https://lista.mercadolivre.com.br/'+slug,{redirect:'manual',headers:{Cookie:opcoes.cookie,'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126 Safari/537.36',Accept:'text/html,application/xhtml+xml','Accept-Language':'pt-BR,pt;q=0.9'}});const html=await r.text();const destino=r.headers&&r.headers.get?r.headers.get('location')||'':'';if(r.status===401||r.status===403||/\/login/i.test(destino)||/captcha|verifica[cç][aã]o de seguran/i.test(html.slice(0,4000))){throw new Error('Sessao do Mercado Livre expirada ou bloqueada. Cole um cookie novo em Configuracoes e tente de novo.');}if(!r.ok&&r.status!==302){throw new Error('Nao foi possivel buscar no Mercado Livre agora. Tente novamente em instantes.');}const produtos=extrairProdutosHtmlMl(html,opcoes.etiqueta,limite);if(!produtos.length){throw new Error('Nenhum produto encontrado no Mercado Livre. Confira a etiqueta e o cookie salvos em Configuracoes.');}return produtos;} function cookieValorMl(cookie,nome){const m=String(cookie||'').match(new RegExp('(?:^|;\s*)'+nome+'=([^;]+)'));return m?m[1]:'';} function cookieCompletoMl(cookie){let bruto=String(cookie||'').trim();if(!bruto)return'';if(bruto[0]==='['||bruto[0]==='{'){try{const j=JSON.parse(bruto);if(Array.isArray(j))bruto=j.map(c=>c&&c.name?(c.name+'='+(c.value||'')):'').filter(Boolean).join('; ');else if(j&&typeof j==='object')bruto=Object.keys(j).map(k=>k+'='+j[k]).join('; ');}catch(e){}}const vistos=new Set();const partes=[];bruto.split(';').forEach(p=>{const i=p.indexOf('=');if(i<=0)return;const nome=p.slice(0,i).trim();const valor=p.slice(i+1).trim();if(!/^[A-Za-z0-9_\-.]+$/.test(nome)||!valor||vistos.has(nome))return;if(['domain','path','expires','max-age','secure','httponly','samesite'].includes(nome.toLowerCase()))return;vistos.add(nome);partes.push(nome+'='+valor);});return partes.join('; ');}function nomesCookieMl(cookie){return cookieCompletoMl(cookie).split(';').map(p=>p.split('=')[0].trim()).filter(Boolean);}function resumoSeguroMl(d){if(!d||typeof d!=='object')return'tipo='+(typeof d);const chaves=Object.keys(d).slice(0,30);let s='chaves='+chaves.join(',');['data','result','results','polycards','items','products','urls'].forEach(k=>{const v=d[k];if(Array.isArray(v))s+=' '+k+'Len='+v.length;else if(v&&typeof v==='object')s+=' '+k+'Chaves='+Object.keys(v).slice(0,20).join(',');});const erro=d.error||d.code||d.message||d.status;if(erro&&typeof erro!=='object')s+=' erro='+String(erro).replace(/[^A-Za-z0-9_ .:\/-]/g,'').slice(0,120);return s;}function profundoMl(o,chaves,prof){if(!o||typeof o!=='object'||prof>6)return'';for(const k of chaves){const v=o[k];if(typeof v==='string'&&v.trim())return v.trim();if(v&&typeof v==='object'&&typeof v.text==='string')return v.text.trim();}for(const k of Object.keys(o)){const v=o[k];if(v&&typeof v==='object'){const r=profundoMl(v,chaves,prof+1);if(r)return r;}}return'';}function precoProfundoMl(o,prof){if(!o||typeof o!=='object'||prof>6)return 0;for(const k of['price','sale_price','current_price','amount','value']){const n=numeroMl(o[k]);if(n>0&&n<1000000)return n;}for(const k of Object.keys(o)){const v=o[k];if(v&&typeof v==='object'){const n=precoProfundoMl(v,prof+1);if(n>0)return n;}}return 0;}function fotoMl(o,prof){if(!o||prof>7)return'';if(typeof o==='string'){const s=o.trim();if(/^https?:\/\//.test(s)&&(s.includes('mlstatic')||/\.(jpg|jpeg|png|webp)(\?|$)/i.test(s)))return s;const mId=s.match(/[0-9]+-ML[A-Z][0-9]+_[0-9]+/);if(mId)return 'https://http2.mlstatic.com/D_Q_NP_2X_'+mId[0]+'-F.webp';if(s.includes('D_NQ_NP'))return 'https://http2.mlstatic.com/'+s.replace(/^\//,'');return'';}if(typeof o!=='object')return'';for(const k of['image','thumbnail','picture','photo','image_url','src','url']){const r=fotoMl(o[k],prof+1);if(r)return r;}for(const k of Object.keys(o)){const r=fotoMl(o[k],prof+1);if(r)return r;}return'';}function chavesMl(o,prof,acc){acc=acc||new Set();if(!o||typeof o!=='object'||prof>5)return acc;Object.keys(o).forEach(k=>{acc.add(k);chavesMl(o[k],prof+1,acc);});return acc;}function headersAfiliadosMl(opcoes,referer){const ssid=cookieValorMl(opcoes.cookie,'ssid');const csrf=cookieValorMl(opcoes.cookie,'_csrf');const h={'content-type':'application/json',accept:'application/json, text/plain, */*','accept-language':'pt-BR,pt;q=0.9',origin:'https://www.mercadolivre.com.br',referer:referer||'https://www.mercadolivre.com.br/afiliados/hub','user-agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',cookie:cookieCompletoMl(opcoes.cookie)};if(csrf)h['x-csrf-token']=csrf;return h;} const cacheLinksMl={};let filaLinksMl=Promise.resolve();async function criarLinksAfiliadosMl(urls,opcoes,fetchFn){const tarefa=filaLinksMl.then(()=>criarLinksAfiliadosMlInterno(urls,opcoes,fetchFn));filaLinksMl=tarefa.catch(()=>{});return tarefa;}async function criarLinksAfiliadosMlInterno(urls,opcoes,fetchFn){const faltando=urls.filter(u=>!cacheLinksMl[u]);if(!faltando.length)return Object.fromEntries(urls.map(u=>[u,cacheLinksMl[u]]));urls=faltando;try{const r=await fetchFn('https://www.mercadolivre.com.br/affiliate-program/api/v2/affiliates/createLink',{method:'POST',headers:headersAfiliadosMl(opcoes,'https://www.mercadolivre.com.br/afiliados/linkbuilder'),body:JSON.stringify({urls:urls,tag:opcoes.etiqueta})});console.log('[garimpo-ml] linkbuilder status='+r.status+' cookieNomes='+nomesCookieMl(opcoes.cookie).join(',')+' csrf='+(nomesCookieMl(opcoes.cookie).includes('_csrf')?'sim':'nao'));if(!r.ok)return{};const d=await r.json().catch(()=>null);const lista=(d&&d.urls)||[];console.log('[garimpo-ml] linkbuilder retorno lista='+lista.length+' '+resumoSeguroMl(d));const mapa={};lista.forEach(function(u,i){if(u&&(u.short_url||u.shortUrl))mapa[urls[i]]=u.short_url||u.shortUrl;cacheLinksMl[urls[i]]=mapa[urls[i]];});return mapa;}catch(e){console.log('[garimpo-ml] linkbuilder falhou');return{};}} function numeroMl(v){if(typeof v==='number')return v;if(v&&typeof v==='object')return numeroMl(v.amount||v.value||v.price||0);const n=Number(String(v||'').replace(/[^0-9,.-]/g,'').replace('.','').replace(',','.'));return isFinite(n)?n:0;} function extrairPolycardsMl(dados,etiqueta,limite){const achados=[];const vistos={};function andar(o){if(!o||achados.length>=limite)return;if(Array.isArray(o)){o.forEach(andar);return;}if(typeof o!=='object')return;const nome=(typeof o.title==='string'?o.title:'')||o.name||o.product_title||profundoMl(o,['title','name','product_title','headline'],0);const preco=numeroMl(o.price||o.sale_price||o.current_price)||precoProfundoMl(o,0);const url=o.permalink||o.product_url||o.url||o.link||profundoMl(o,['permalink','product_url','url','link'],0);const id=String(o.item_id||o.product_id||o.id||profundoMl(o,['item_id','product_id'],0)||'');const foto=o.image||o.thumbnail||o.picture||o.photo||o.image_url||profundoMl(o,['image','thumbnail','picture','photo','image_url','src'],0);if(nome&&preco>0&&(url||id)&&!/account verification|gz\//i.test(nome+' '+url)){const chave=id||url||nome;if(!vistos[chave]){vistos[chave]=1;const linkBase=url||('https://produto.mercadolivre.com.br/'+id.replace(/^(MLB)(\d+)$/,'$1-$2'));const link=linkComissaoMl(linkBase,etiqueta);const p={id:id||chave,marketplace:'mercadolivre',nome:String(nome),preco:preco,precoAntigo:numeroMl(o.original_price||o.list_price)||null,imagem:fotoMl(o,0)||(typeof foto==='string'?foto:''),link:link,linkAfiliado:link,etiqueta:etiqueta,urlOriginal:linkBase};p.mensagemPreview=formatarOfertaMercadoLivre(p,link,null);achados.push(p);}}Object.keys(o).forEach(function(k){andar(o[k]);});}andar(dados);return achados;} async function buscarHubAfiliadosMl(termo,limite,opcoes,fetchFn){const r=await fetchFn('https://www.mercadolivre.com.br/affiliate-program/api/hub/search?is_affiliate=true&device=desktop',{method:'POST',headers:headersAfiliadosMl(opcoes),body:JSON.stringify({search:termo,sort:'relevance',filters:[],offset:0})});console.log('[garimpo-ml] hub status='+r.status+' cookieNomes='+nomesCookieMl(opcoes.cookie).join(',')+' csrf='+(nomesCookieMl(opcoes.cookie).includes('_csrf')?'sim':'nao'));if(r.status===401||r.status===403)throw new Error('Sessao do Mercado Livre expirada ou bloqueada. Cole um cookie novo em Configuracoes e tente de novo.');if(!r.ok)throw new Error('Nao foi possivel buscar no Mercado Livre agora. Tente novamente em instantes.');const dados=await r.json().catch(()=>null);let produtos=extrairPolycardsMl(dados,opcoes.etiqueta,limite);console.log('[garimpo-ml] hub produtos='+produtos.length+' comFoto='+produtos.filter(p=>p.imagem).length+' '+resumoSeguroMl(dados)+' chavesPolycard='+Array.from(chavesMl(dados&&dados.polycard_client_model,0)).slice(0,80).join(',')+' fotoTemplate='+String(dados&&dados.polycard_client_model&&dados.polycard_client_model.polycard_context&&dados.polycard_client_model.polycard_context.picture_template||'').slice(0,160)+' fotoPrefix='+String(dados&&dados.polycard_client_model&&dados.polycard_client_model.polycard_context&&dados.polycard_client_model.polycard_context.url_prefix||'').slice(0,120)+' picturesExemplo='+JSON.stringify(dados&&dados.polycard_client_model&&dados.polycard_client_model.polycards&&dados.polycard_client_model.polycards[0]&&dados.polycard_client_model.polycards[0].pictures||null).slice(0,220));if(!produtos.length)throw new Error('Nenhum produto encontrado no Mercado Livre. Confira a etiqueta e o cookie salvos em Configuracoes.');const mapa=await criarLinksAfiliadosMl(produtos.map(p=>p.urlOriginal),opcoes,fetchFn);produtos.forEach(function(p){if(mapa[p.urlOriginal]){p.link=mapa[p.urlOriginal];p.linkAfiliado=p.link;p.mensagemPreview=formatarOfertaMercadoLivre(p,p.link,null);}});return{termo:termo,total:produtos.length,envioHabilitado:false,produtos:produtos};} function analisarLinkMl(link){const texto=String(link||'').trim();const idMatch=texto.match(/MLB-?(\d{6,})/i);const id=idMatch?('MLB'+idMatch[1]):'';let slug='';try{const u=new URL(texto);const partes=u.pathname.split('/').filter(Boolean);slug=partes.find(p=>p.includes('-')&&!/^MLB/i.test(p))||partes[partes.length-1]||'';if(/^MLB-/i.test(slug))slug=slug.replace(/^MLB-\d+-?/i,'');}catch(e){}slug=slug.replace(/-_JM.*$/i,'').replace(/\.html$/i,'');const nome=slug?slug.replace(/-/g,' ').replace(/\b\w/g,c=>c.toUpperCase()):'';return{id:id,nome:nome,url:texto};} async function produtoPorLinkMl(link,opcoes,fetchFn){fetchFn=fetchFn||fetch;const info=analisarLinkMl(link);if(!/mercadolivre\.com\.br|meli\.la/i.test(info.url))throw new Error('Cole um link de produto do Mercado Livre.');if(info.nome){try{const busca=await buscarHubAfiliadosMl(info.nome,20,opcoes,fetchFn);const achado=busca.produtos.find(p=>info.id&&String(p.id).replace('-','')===info.id)||busca.produtos[0];if(achado)return{termo:link,total:1,envioHabilitado:false,produtos:[achado]};}catch(e){console.log('[garimpo-ml] hub por link falhou');}}const mapa=await criarLinksAfiliadosMl([info.url],opcoes,fetchFn);const comissao=mapa[info.url]||linkComissaoMl(info.url,opcoes.etiqueta);const p={id:info.id||info.url,marketplace:'mercadolivre',nome:info.nome||'Produto Mercado Livre',preco:0,precoAntigo:null,imagem:'',link:comissao,linkAfiliado:comissao,etiqueta:opcoes.etiqueta,urlOriginal:info.url};p.mensagemPreview=formatarOfertaMercadoLivre(p,comissao,null);return{termo:link,total:1,envioHabilitado:false,produtos:[p]};} async function buscarApiComCookieMl(termo,limite,opcoes,fetchFn){try{const r=await fetchFn(API+'/sites/MLB/search?q='+encodeURIComponent(termo)+'&limit='+limite,{headers:{Cookie:opcoes.cookie,accept:'application/json','User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36'}});console.log('[garimpo-ml] api status='+r.status);if(!r.ok)return null;const dados=await r.json().catch(()=>null);const itens=(dados&&dados.results)||[];if(!itens.length)return null;const produtos=itens.slice(0,limite).map(function(item){const p=normalizarProduto(item);const link=linkComissaoMl(item.permalink||p.link,opcoes.etiqueta);p.link=link;p.linkAfiliado=link;p.etiqueta=opcoes.etiqueta;p.mensagemPreview=formatarOfertaMercadoLivre(p,link,null);return p;});return{termo:termo,total:produtos.length,envioHabilitado:false,produtos:produtos};}catch(e){console.log('[garimpo-ml] api falhou');return null;}} async function buscarProdutosMercadoLivre(termo,limite,opcoes,fetchFn){opcoes=Object.assign({},opcoes||{});if(opcoes.etiqueta&&typeof opcoes.etiqueta==='object')opcoes.etiqueta=String(opcoes.etiqueta.mlEtiqueta||opcoes.etiqueta.etiquetaMl||opcoes.etiqueta.etiqueta||opcoes.etiqueta.tagMl||opcoes.etiqueta.tag||'').replace(/^.*\/social\//,'').split(/[/?#]/)[0];fetchFn=fetchFn||opcoes.fetchFn||fetch;const resultado=/mercadolivre\.com\.br|meli\.la/i.test(String(termo||''))&&opcoes.etiqueta&&opcoes.cookie?await produtoPorLinkMl(termo,opcoes,fetchFn):await buscarProdutosMercadoLivreInterno(termo,limite,opcoes,fetchFn);return Array.isArray(resultado)?resultado:(resultado.produtos||[]);} async function buscarProdutosMercadoLivreInterno(termo, limite, opcoes) {
  opcoes = opcoes || {};
  const busca = String(termo || '').trim();
  if (!busca) { const e = new Error('Informe o termo de busca.'); e.status = 400; throw e; }
  const qtd = Math.min(20, Math.max(1, Number(limite) || 5));
  const fetchFn = opcoes.fetchFn || fetch;
  if(opcoes.etiqueta&&opcoes.cookie){try{try{try{return await buscarHubAfiliadosMl(busca,qtd,opcoes,fetchFn);}catch(erroHub){console.log('[garimpo-ml] hub falhou');return await buscarComCookieMl(busca, qtd, opcoes, fetchFn);}}catch(erroHtml){const viaApi=await buscarApiComCookieMl(busca,qtd,opcoes,fetchFn);if(viaApi)return viaApi;console.log('[garimpo-ml] html falhou: '+String(erroHtml&&erroHtml.message||erroHtml).slice(0,120));throw erroHtml;}}catch(e){const c=configuracao(opcoes.env);if(!c.accessToken&&!c.clientId)throw e;}} const token = opcoes.token || await obterToken(opcoes.env, fetchFn);
  const url = API + '/sites/MLB/search?q=' + encodeURIComponent(busca) + '&limit=' + qtd;
  const r = await fetchFn(url, { headers: { authorization: 'Bearer ' + token, accept: 'application/json' } });
  const dados = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error('Busca no Mercado Livre falhou (HTTP ' + r.status + ').'); e.status = (r.status === 401 || r.status === 403) ? 503 : 502; throw e; }
  const vistos = new Set(); const produtos = [];
  for (const item of (dados.results || [])) { if (!item || !item.id || vistos.has(item.id)) continue; vistos.add(item.id); produtos.push(normalizarProduto(item)); }
  return { termo: busca, total: produtos.length, envioHabilitado: false, produtos: produtos };
}
function paresCookieMl(c){let b=String(c||'').trim(),p=[];if(b[0]==='['){try{JSON.parse(b).forEach(function(x){if(x&&x.name)p.push([String(x.name),String(x.value==null?'':x.value)]);});return p;}catch(e){}}b.split(';').forEach(function(x){const i=x.indexOf('=');if(i>0)p.push([x.slice(0,i).trim(),x.slice(i+1).trim()]);});return p.filter(function(x){return x[0];});}function nomesCookieMl(c){const v=new Set(),n=[];paresCookieMl(c).forEach(function(p){if(!v.has(p[0])){v.add(p[0]);n.push(p[0]);}});return n;}function cookieCompletoMl(c){const v=new Set(),p=[];paresCookieMl(c).forEach(function(x){if(!v.has(x[0])){v.add(x[0]);p.push(x[0]+'='+x[1]);}});return p.join('; ');}function resumoSeguroMl(d){if(!d||typeof d!=='object')return String(d||'');return Object.keys(d).map(function(k){const v=d[k];return Array.isArray(v)?k+'Len='+v.length:k+'='+(v&&typeof v==='object'?'object':String(v));}).join(' ');}function profundoMl(o,fn){if(!o||typeof o!=='object')return null;const r=fn(o);if(r)return r;for(const k of Object.keys(o)){const x=profundoMl(o[k],fn);if(x)return x;}return null;}function extrairPolycardsMl(dados,etiqueta,limite){const lista=(dados&&Array.isArray(dados.polycards))?dados.polycards:((dados&&dados.polycard_client_model&&Array.isArray(dados.polycard_client_model.polycards))?dados.polycard_client_model.polycards:[]);return lista.slice(0,Number(limite)||lista.length).map(function(card){const nome=profundoMl(card,function(o){return o.title&&o.title.text?o.title.text:null;})||card.title||card.nome||'';const preco=Number(profundoMl(card,function(o){return o.price&&o.price.amount!=null?o.price.amount:null;}))||Number(card.price)||0;const imagem=profundoMl(card,function(o){return o.pictures&&o.pictures[0]&&(o.pictures[0].url||o.pictures[0].secure_url)?(o.pictures[0].url||o.pictures[0].secure_url):null;})||card.imageUrl||card.imagem||'';const link=card.permalink||card.link||card.productLink||profundoMl(card,function(o){return o.permalink||null;})||'';return{id:card.id||'',marketplace:'mercadolivre',nome:nome,productName:nome,preco:preco,price:preco,imagem:imagem,imageUrl:imagem,link:link,productLink:link,etiqueta:etiqueta||''};}).filter(function(p){return p.nome&&p.preco>0;});} module.exports = { cookieCompletoMl, nomesCookieMl, resumoSeguroMl, extrairPolycardsMl, extrairProdutosHtmlMl, buscarComCookieMl, buscarHubAfiliadosMl, produtoPorLinkMl, analisarLinkMl, extrairPolycardsMl, statusMercadoLivre, buscarProdutosMercadoLivre, normalizarProduto };

/* Lucas 21/12/2026: busca ML intermitente - uma nova tentativa em falha transitoria (rede, 429/5xx ou resposta vazia), com log seguro (sem cookie, sem etiqueta e sem termo) e sem apagar a credencial salva. */
(function(){
var buscarHubOriginalMl=buscarHubAfiliadosMl;
buscarHubAfiliadosMl=async function(termo,limite,opcoes,fetchFn){
var ultimoErro=null;
for(var tentativa=1;tentativa<=2;tentativa++){
try{
var resultado=await buscarHubOriginalMl(termo,limite,opcoes,fetchFn);
if(tentativa>1)console.log('[garimpo-ml] hub recuperou na tentativa '+tentativa+' produtos='+((resultado&&resultado.produtos&&resultado.produtos.length)||0));
return resultado;
}catch(erro){
ultimoErro=erro;
var mensagem=String(erro&&erro.message||erro||'');
var transitorio=/tente novamente|nenhum produto|fetch|network|timeout|abort|socket|econn|429|502|503|504/i.test(mensagem);
console.warn('[garimpo-ml] hub tentativa '+tentativa+' falhou transitorio='+(transitorio?'sim':'nao')+' motivo='+mensagem.replace(/[^A-Za-z0-9_ .:\/-]/g,'').slice(0,120)+' credencialMantida=sim');
if(!transitorio||tentativa===2)throw erro;
await new Promise(function(resolve){setTimeout(resolve,700);});
}
}
throw ultimoErro;
};
if(typeof module!=='undefined'&&module.exports)module.exports.buscarHubAfiliadosMl=buscarHubAfiliadosMl;
})();

/* Lucas 21/12/2026: link app ML (meli.la) no Garimpo/Gerador. Antes o codigo do link curto virava titulo, com R$ 0 e sem foto. Agora expande ate o produto real: titulo, preco, foto e comissao da etiqueta (Barbara), formato do card Shopee. Log seguro, credencial nunca apagada. */
(function(){
function logSeguroMl(etapa,detalhe){console.log('[garimpo-ml] '+etapa+' '+String(detalhe||'').replace(/[^A-Za-z0-9_ .:\/-]/g,'').slice(0,140)+' credencialMantida=sim');}
function textoLimpoMl(v){return String(v||'').replace(/<[^>]*>/g,' ').replace(/&quot;/g,'"').replace(/&amp;/g,'&').replace(/\s+/g,' ').trim();}
function metaMl(html,nome){var i=html.indexOf(nome);if(i<0)return '';var t=html.slice(i,i+600);var m=t.match(/content=.([^>]+)./);return m?m['']:'';}
function precoHtmlMl(html){var s=String(html||'');var m=s.match(/"price"\s*:\s*([0-9]+(?:\.[0-9]+)?)/)||s.match(/"amount"\s*:\s*([0-9]+(?:\.[0-9]+)?)/)||s.match(/R\$\s*([0-9]{1,3}(?:\.[0-9]{3})*,[0-9]{2})/);if(!m)return 0;var v=String(m[1]).indexOf(',')>=0?Number(String(m[1]).replace(/\./g,'').replace(',','.')):Number(m[1]);return isFinite(v)?v:0;}
function comissaoProfundaMl(valor,prof){if(!valor||typeof valor!=='object'||prof>7)return 0;for(var chave in valor){var item=valor[chave];if(/commission|comiss/i.test(chave)){var n=typeof item==='number'?item:(typeof item==='string'?Number(String(item).replace('%','').replace(',','.')):NaN);if(isFinite(n)&&n>0&&n<=1)return n;if(isFinite(n)&&n>1&&n<=100)return n/100;if(item&&typeof item==='object'){var d=comissaoProfundaMl(item,prof+1);if(d)return d;}}else if(item&&typeof item==='object'){var a=comissaoProfundaMl(item,prof+1);if(a)return a;}}return 0;}
var extrairOriginalMl=extrairPolycardsMl;
extrairPolycardsMl=function(dados,etiqueta,limite){var produtos=extrairOriginalMl(dados,etiqueta,limite);var cards=(dados&&dados.polycards)||[];var validos=cards.filter(function(card){var cs=(card&&card.components)||[];return cs.some(function(c){return c&&c.title&&c.title.text;})&&cs.some(function(c){return c&&c.price&&Number(c.price.amount)>0;});});produtos.forEach(function(p,i){var c=comissaoProfundaMl(validos[i]||cards[i],0);if(c)p.comissao=c;});return produtos;};
async function expandirLinkMl(link,fetchFn,opcoes){var fn=fetchFn||fetch;try{var resp=await fn(link,{redirect:'follow',headers:Object.assign({},typeof headersNavegador==='function'?headersNavegador((opcoes&&opcoes.cookie)||''):{},{accept:'text/html,application/xhtml+xml'}),signal:AbortSignal.timeout(20000)});var html='';try{html=await resp.text();}catch(e){}var urlFinal=resp.url||link;logSeguroMl('link expandido','status='+(resp.status||0)+' destino='+String(urlFinal).replace(/^https?:\/\//,'').split('/')[0]);return {urlFinal:urlFinal,html:html,status:resp.status||0};}catch(erro){logSeguroMl('expandir link falhou','motivo='+String(erro&&erro.message||erro));return {urlFinal:link,html:'',status:0};}}
async function produtoApiMl(itemId,fetchFn){if(!itemId)return null;var fn=fetchFn||fetch;try{var resp=await fn('https://api.mercadolibre.com/items/'+encodeURIComponent(itemId),{headers:{accept:'application/json'},signal:AbortSignal.timeout(15000)});if(!resp.ok){logSeguroMl('api item ml','status='+resp.status);return null;}var d=await resp.json();var foto=(d.pictures&&d.pictures[0]&&(d.pictures[0].secure_url||d.pictures[0].url))||d.thumbnail||'';return {nome:d.title||'',preco:Number(d.price)||0,imagem:foto,url:d.permalink||''};}catch(erro){logSeguroMl('api item ml falhou','motivo='+String(erro&&erro.message||erro));return null;}}
var produtoPorLinkOriginalMl=produtoPorLinkMl;
produtoPorLinkMl=async function(link,opcoes,fetchFn){opcoes=opcoes||{};var expandido=await expandirLinkMl(link,fetchFn,opcoes);var urlFinal=expandido.urlFinal||link;var info={};try{info=analisarLinkMl(urlFinal)||{};}catch(e){}var itemMatch=String(urlFinal).match(/(?:wid=|item_id%3A|item_id=|\/)(MLB-?\d{6,})/i);var itemId=itemMatch?itemMatch[1].replace('-','').toUpperCase():'';var api=await produtoApiMl(itemId,fetchFn);var titulo=(api&&api.nome)||metaMl(expandido.html,'og:title')||metaMl(expandido.html,'twitter:title')||'';titulo=textoLimpoMl(titulo).replace(/\s*\|\s*Mercado\s*Livre.*$/i,'').trim();var nomeInfo=textoLimpoMl(info.nome||'');if(!titulo&&nomeInfo&&!/^[A-Za-z0-9]{6,10}$/.test(nomeInfo))titulo=nomeInfo;var preco=(api&&api.preco)||precoHtmlMl(expandido.html)||0;var imagem=(api&&api.imagem)||metaMl(expandido.html,'og:image')||metaMl(expandido.html,'twitter:image')||'';var urlProduto=(api&&api.url)||info.url||urlFinal;var comissao=0;var linkAfiliado='';
if(titulo&&opcoes.etiqueta&&opcoes.cookie){try{var hub=await buscarHubAfiliadosMl(titulo,5,opcoes,fetchFn||fetch);var candidatos=(hub&&hub.produtos)||[];var escolhido=candidatos.find(function(p){return itemId&&String(p.url||p.link||'').indexOf(itemId)>=0;})||candidatos[0];if(escolhido){comissao=Number(escolhido.comissao)||0;linkAfiliado=escolhido.linkAfiliado||escolhido.link||'';if(!preco)preco=Number(escolhido.preco)||0;if(!imagem)imagem=escolhido.imagem||'';}logSeguroMl('hub por titulo expandido','produtos='+candidatos.length+' comissao='+(comissao?'sim':'nao'));}catch(erro){logSeguroMl('hub por titulo expandido falhou','motivo='+String(erro&&erro.message||erro));}}
if(!titulo||!preco||!imagem){try{var antigo=await produtoPorLinkOriginalMl(urlFinal,opcoes,fetchFn);var p0=antigo&&antigo.produtos&&antigo.produtos[0];if(p0){titulo=titulo||(/^[A-Za-z0-9]{6,10}$/.test(p0.nome||'')?'':p0.nome||'');preco=preco||Number(p0.preco)||0;imagem=imagem||p0.imagem||'';comissao=comissao||Number(p0.comissao)||0;linkAfiliado=linkAfiliado||p0.linkAfiliado||'';}}catch(e){}}
if(!linkAfiliado&&typeof linkComissaoMl==='function'&&opcoes.etiqueta){try{linkAfiliado=linkComissaoMl(urlProduto,opcoes.etiqueta)||'';}catch(e){}}
var produto={id:itemId||String(urlProduto),nome:titulo||nomeInfo||'Produto Mercado Livre',preco:preco,imagem:imagem,url:urlProduto,link:linkAfiliado||urlProduto,linkAfiliado:linkAfiliado||'',comissao:comissao,plataforma:'mercadolivre',marketplace:'mercadolivre',origem:'link-expandido'};
logSeguroMl('produto link ml','titulo='+(produto.nome?'sim':'nao')+' preco='+(produto.preco>0?'sim':'nao')+' foto='+(produto.imagem?'sim':'nao')+' comissao='+(produto.comissao?'sim':'nao')+' meli='+(String(produto.linkAfiliado).indexOf('meli.la')>=0?'sim':'nao'));
return {produtos:[produto],plataforma:'mercadolivre'};};
if(typeof module!=='undefined'&&module.exports){module.exports.produtoPorLinkMl=produtoPorLinkMl;module.exports.extrairPolycardsMl=extrairPolycardsMl;module.exports.expandirLinkMl=expandirLinkMl;}
})();

(function(){
function numMl(v){var n=Number(String(v==null?'':v).replace(',','.'));return isFinite(n)?n:0;}
function andarMl(no,fn,prof,pai){if(!no||typeof no!=='object'||prof>12)return;if(Array.isArray(no)){no.forEach(function(x){andarMl(x,fn,prof+1,pai);});return;}Object.keys(no).forEach(function(k){fn(k,no[k],pai);andarMl(no[k],fn,prof+1,k);});}
var extrairAnteriorMl=extrairPolycardsMl;
extrairPolycardsMl=function(dados,etiqueta,limite){
var cards=[];andarMl(dados,function(k,v){if(k==='polycards'&&Array.isArray(v))v.forEach(function(c){cards.push(c);});},0,'');
if(!cards.length){try{return extrairAnteriorMl(dados,etiqueta,limite);}catch(e){return [];}}
var produtos=[],vistos={};
cards.forEach(function(card){
var titulo='',preco=0,precoAntigo=0,imagem='',url='',produtoId='',itemId='',comissao=0;
andarMl(card,function(k,v,pai){var chave=String(k).toLowerCase();
if(!titulo&&chave==='text'&&pai==='title'&&typeof v==='string'&&v.trim().length>8)titulo=v.trim();
if(!titulo&&(chave==='title'||chave==='name'||chave==='titulo')&&typeof v==='string'&&v.trim().length>8)titulo=v.trim();
if((chave==='current_price'||chave==='price')&&(typeof v==='number'||typeof v==='string')){var nn=numMl(v);if(nn>0&&!preco)preco=nn;} if((chave==='current_price'||chave==='price')&&v&&typeof v==='object'){var n=numMl(v.value!=null?v.value:(v.amount!=null?v.amount:v.price));if(n>0&&!preco)preco=n;}
if(chave==='original_price'&&v&&typeof v==='object'){var a=numMl(v.value!=null?v.value:v.amount);if(a>0)precoAntigo=a;}
if(!preco&&(chave==='value'||chave==='amount')&&(pai==='current_price'||pai==='price')){var n2=numMl(v);if(n2>0)preco=n2;}
if(!imagem&&chave==='pictures'&&Array.isArray(v)&&v[0]){var p=v[0];if(typeof p==='string')imagem=p;else if(p.url||p.secure_url)imagem=p.url||p.secure_url;else if(p.id)imagem='https://http2.mlstatic.com/D_NQ_NP_'+p.id+'-O.jpg';}
if(!imagem&&(chave==='image'||chave==='image_url'||chave==='thumbnail'||chave==='picture_url')&&typeof v==='string'&&/mlstatic/.test(v))imagem=v;
if(typeof v==='string'&&/mercadolivre\.com\.br\//.test(v)&&!/lista\.|affiliate-program|container/i.test(v)){if(chave==='permalink'||!url)url=v;}
if(!produtoId&&(chave==='product_id'||chave==='catalog_product_id')&&typeof v==='string')produtoId=v;
if(!itemId&&(chave==='item_id'||chave==='id')&&typeof v==='string'&&/^MLB\d+$/.test(v))itemId=v;
if(!comissao&&/commission|comiss/.test(chave)){var c=numMl(typeof v==='object'&&v?(v.rate!=null?v.rate:(v.value!=null?v.value:v.percent)):v);if(c>0)comissao=c<=1?Math.round(c*10000)/100:c;}
},0,'');
if(!url&&produtoId)url='https://www.mercadolivre.com.br/p/'+produtoId;
if(!url&&itemId)url='https://produto.mercadolivre.com.br/MLB-'+itemId.replace(/^MLB/,'')+'-_JM';
if(!titulo||!(preco>0))return;
var unica=(produtoId||itemId||url||titulo).toLowerCase();if(vistos[unica])return;vistos[unica]=1;
produtos.push({id:itemId||produtoId||url,marketplace:'mercadolivre',plataforma:'mercadolivre',nome:titulo,titulo:titulo,preco:preco,precoAntigo:precoAntigo>preco?precoAntigo:0,imagem:imagem,foto:imagem,url:url,link:url,permalink:url,comissao:comissao,comissaoPercentual:comissao,vendedor:'',freteGratis:false,vendas:0});
});
try{var tipos=[];var comps=cards[0]&&cards[0].components;if(Array.isArray(comps))tipos=comps.map(function(c){return String((c&&c.type)||'?');});console.log('[garimpo-ml] parser polycard cards='+cards.length+' produtos='+produtos.length+' tipos='+tipos.join(','));}catch(e){}
if(!produtos.length){try{return extrairAnteriorMl(dados,etiqueta,limite);}catch(e){return produtos;}}
return limite?produtos.slice(0,limite):produtos;
};
var produtoLinkAnteriorMl=produtoPorLinkMl;
produtoPorLinkMl=async function(link,opcoes,fetchFn){
opcoes=opcoes||{};var fn=fetchFn||fetch;var codigo=(String(link||'').match(/meli\.la\/([A-Za-z0-9]+)/)||String(link||'').match(/\/sec\/([A-Za-z0-9]+)/)||[])[1]||'';
if(codigo){
var variantes=['https://www.mercadolivre.com.br/sec/'+codigo,'https://mercadolivre.com.br/sec/'+codigo,String(link)];
for(var i=0;i<variantes.length;i++){
try{
var resp=await fn(variantes[i],{redirect:'follow',headers:typeof headersNavegador==='function'?headersNavegador(opcoes.cookie||''):undefined});
var destino=String(resp.url||variantes[i]);var html='';try{html=await resp.text();}catch(e){}
var itemId=(destino.match(/wid=(MLB\d+)/)||destino.match(/(MLB\d{6,})/)||html.match(/wid=(MLB\d+)/)||[])[1]||'';
var titulo='';var mOg=html.match(/property=["']og:title["'][^>]*content=["']([^"']+)["']/i)||html.match(/content=["']([^"']+)["'][^>]*property=["']og:title["']/i);if(mOg)titulo=mOg[1].replace(/\s*\|.*$/,'').trim();
if(/^[A-Za-z0-9]{6,10}$/.test(titulo))titulo='';
var mImg=html.match(/property=["']og:image["'][^>]*content=["']([^"']+)["']/i);var imagem=mImg?mImg[1]:'';
var mPreco=html.match(/"price"\s*:\s*([0-9]+(?:\.[0-9]+)?)/);var preco=mPreco?numMl(mPreco[1]):0;
console.log('[garimpo-ml] expandir variante '+(i+1)+' status='+resp.status+' titulo='+(titulo?'sim':'nao')+' preco='+(preco>0?'sim':'nao')+' foto='+(imagem?'sim':'nao')+' item='+(itemId?'sim':'nao'));
if(titulo&&opcoes.etiqueta&&opcoes.cookie){try{var hub=await buscarHubAfiliadosMl(titulo,5,opcoes,fetchFn||fetch);var lista=(hub&&hub.produtos)||[];var achado=lista.find(function(p){return itemId&&String(p.url||p.link||'').indexOf(itemId)>=0;})||lista[0];if(achado){achado.nome=achado.nome||titulo;achado.titulo=achado.titulo||titulo;if(!(achado.preco>0))achado.preco=preco;if(!achado.imagem){achado.imagem=imagem;achado.foto=imagem;}console.log('[garimpo-ml] produto link ml via sec titulo=sim preco='+(achado.preco>0?'sim':'nao')+' foto='+(achado.imagem?'sim':'nao')+' comissao='+(achado.comissao>0?'sim':'nao')+' meli='+(String(achado.linkAfiliado||achado.link||'').indexOf('meli.la')>=0?'sim':'nao'));return {produtos:[achado],plataforma:'mercadolivre'};}}catch(e){console.warn('[garimpo-ml] hub por titulo do link falhou');}}
if(titulo&&preco>0){var urlProduto=/mercadolivre\.com\.br/.test(destino)?destino:(itemId?'https://produto.mercadolivre.com.br/MLB-'+itemId.replace(/^MLB/,'')+'-_JM':String(link));var linkAfiliado='';if(typeof gerarLinkAfiliadoMl==='function'&&opcoes.etiqueta){try{var gerado=await gerarLinkAfiliadoMl([urlProduto],opcoes,fetchFn);linkAfiliado=Array.isArray(gerado)?(gerado[0]||''):(gerado&&gerado.link)||'';}catch(e){}}
var produto={id:itemId||urlProduto,marketplace:'mercadolivre',plataforma:'mercadolivre',nome:titulo,titulo:titulo,preco:preco,imagem:imagem,foto:imagem,url:urlProduto,link:linkAfiliado||urlProduto,permalink:urlProduto,linkAfiliado:linkAfiliado,comissao:0,comissaoPercentual:0};
console.log('[garimpo-ml] produto link ml via sec direto titulo=sim preco='+(preco>0?'sim':'nao')+' foto='+(imagem?'sim':'nao')+' meli='+(String(linkAfiliado).indexOf('meli.la')>=0?'sim':'nao'));
return {produtos:[produto],plataforma:'mercadolivre'};}
}catch(e){console.warn('[garimpo-ml] expandir variante '+(i+1)+' erro');}
}
}
var resultado=await produtoLinkAnteriorMl(link,opcoes,fetchFn);
var p0=resultado&&resultado.produtos&&resultado.produtos[0];
if(p0&&(/^[A-Za-z0-9]{6,10}$/.test(String(p0.nome||''))||!(p0.preco>0)))throw new Error('Nao foi possivel expandir o link do Mercado Livre agora. Tente novamente em instantes.');
return resultado;
};
if(typeof module!=='undefined'&&module.exports){module.exports.extrairPolycardsMl=extrairPolycardsMl;module.exports.produtoPorLinkMl=produtoPorLinkMl;}
})();
(function(){
var extrair2Ml=extrairPolycardsMl;
extrairPolycardsMl=function(dados,etiqueta,limite){var ps=extrair2Ml(dados,etiqueta,limite)||[];ps.forEach(function(p){p.urlOriginal=p.urlOriginal||p.url||p.permalink||p.link||'';p.etiqueta=p.etiqueta||etiqueta||'';if(etiqueta&&p.urlOriginal&&typeof linkComissaoMl==='function')p.link=linkComissaoMl(p.urlOriginal,etiqueta);});return ps;};
var produtoLink2Ml=produtoPorLinkMl;
produtoPorLinkMl=async function(link,opcoes,fetchFn){
try{return await produtoLink2Ml(link,opcoes,fetchFn);}catch(erro){
opcoes=opcoes||{};var codigo=(String(link||'').match(/meli\.la\/([A-Za-z0-9]+)/)||String(link||'').match(/\/sec\/([A-Za-z0-9]+)/)||[])[1]||'';
if(codigo&&opcoes.etiqueta&&opcoes.cookie){
var termos=[String(link),'https://www.mercadolivre.com.br/sec/'+codigo,codigo];
for(var i=0;i<termos.length;i++){try{var hub=await buscarHubAfiliadosMl(termos[i],5,opcoes,fetchFn||fetch);var lista=(hub&&hub.produtos)||[];console.log('[garimpo-ml] hub link completo variante '+(i+1)+' produtos='+lista.length);if(lista.length)return {produtos:lista,plataforma:'mercadolivre'};}catch(e){}}
try{var mapa=await gerarLinkAfiliadoMl(['https://www.mercadolivre.com.br/sec/'+codigo],opcoes,fetchFn);console.log('[garimpo-ml] linkbuilder sec meli='+(mapa&&Object.keys(mapa).length?'sim':'nao'));}catch(e){}
}
throw erro;
}
};
if(typeof module!=='undefined'&&module.exports){module.exports.extrairPolycardsMl=extrairPolycardsMl;module.exports.produtoPorLinkMl=produtoPorLinkMl;}
})();
(function(){
var produtoLink3Ml=produtoPorLinkMl;
produtoPorLinkMl=async function(link,opcoes,fetchFn){
opcoes=opcoes||{};var fn=fetchFn||fetch;var codigo=(String(link||'').match(/meli\.la\/([A-Za-z0-9]+)/)||String(link||'').match(/\/sec\/([A-Za-z0-9]+)/)||[])[1]||'';
if(codigo&&opcoes.etiqueta&&opcoes.cookie){
var tentativas=[
{url:'https://meli.la/'+codigo,metodo:'GET',manual:true},
{url:'https://meli.la/'+codigo,metodo:'HEAD',manual:true},
{url:'http://meli.la/'+codigo,metodo:'GET',manual:true},
{url:'https://www.meli.la/'+codigo,metodo:'GET',manual:true},
{url:'https://www.mercadolivre.com.br/sec/'+codigo,metodo:'GET',manual:true,app:true},
{url:'https://meli.la/'+codigo,metodo:'GET',manual:false,app:true}
];
for(var i=0;i<tentativas.length;i++){
try{
var t=tentativas[i];var headers=typeof headersNavegador==='function'?Object.assign({},headersNavegador(opcoes.cookie||'')):{};
if(t.app)headers['User-Agent']='MercadoLibre/10.0 (Android 13) Mobile';
var resp=await fn(t.url,{method:t.metodo,redirect:t.manual?'manual':'follow',headers:headers});
var location='';try{location=resp.headers&&resp.headers.get?resp.headers.get('location')||'':'';}catch(e){}
var destino=location||String(resp.url||'');
var itemId=(destino.match(/wid=(MLB\d+)/)||destino.match(/(MLB\d{6,})/)||[])[1]||'';
var slug='';try{var caminho=new URL(destino).pathname;slug=decodeURIComponent(caminho.split('/').filter(Boolean)[0]||'').replace(/-_JM.*$/,'').replace(/-/g,' ').trim();}catch(e){}
if(/^[A-Za-z0-9]{6,10}$/.test(slug)||/^(sec|p|produto)$/i.test(slug))slug='';
console.log('[garimpo-ml] expandir manual '+(i+1)+' status='+resp.status+' location='+(location?'sim':'nao')+' item='+(itemId?'sim':'nao')+' slug='+(slug?'sim':'nao'));
if(slug&&slug.length>8){try{var hub=await buscarHubAfiliadosMl(slug,5,opcoes,fetchFn||fetch);var lista=(hub&&hub.produtos)||[];var achado=lista.find(function(p){return itemId&&String(p.urlOriginal||p.url||'').indexOf(itemId)>=0;})||lista[0];if(achado){console.log('[garimpo-ml] produto link ml via slug titulo=sim preco='+(achado.preco>0?'sim':'nao')+' foto='+(achado.imagem?'sim':'nao')+' comissao='+(achado.comissao>0?'sim':'nao')+' meli='+(String(achado.linkAfiliado||achado.link||'').indexOf('meli.la')>=0?'sim':'nao'));return {produtos:[achado],plataforma:'mercadolivre'};}}catch(e){}}
}catch(e){console.warn('[garimpo-ml] expandir manual '+(i+1)+' erro');}
}
}
return produtoLink3Ml(link,opcoes,fetchFn);
};
if(typeof module!=='undefined'&&module.exports)module.exports.produtoPorLinkMl=produtoPorLinkMl;
})();
(function(){
var produtoLink4Ml=produtoPorLinkMl;
produtoPorLinkMl=async function(link,opcoes,fetchFn){
opcoes=opcoes||{};var fn=fetchFn||fetch;var codigo=(String(link||'').match(/meli\.la\/([A-Za-z0-9]+)/)||String(link||'').match(/\/sec\/([A-Za-z0-9]+)/)||[])[1]||'';
if(codigo&&opcoes.etiqueta&&opcoes.cookie){
try{
var headers=typeof headersNavegador==='function'?Object.assign({},headersNavegador(opcoes.cookie||'')):{};headers['User-Agent']='MercadoLibre/10.0 (Android 13) Mobile';
var resp=await fn('https://meli.la/'+codigo,{redirect:'follow',headers:headers});var destino=String(resp.url||'');var html='';try{html=await resp.text();}catch(e){}
var itemId=(destino.match(/wid=(MLB\d+)/)||destino.match(/item_id=(MLB\d+)/)||destino.match(/(MLB\d{6,})/)||html.match(/wid=(MLB\d+)/)||[])[1]||'';
var segmentos=[];try{segmentos=new URL(destino).pathname.split('/').filter(Boolean).map(function(s){try{return decodeURIComponent(s);}catch(e){return s;}});}catch(e){}
var slugSegmento=segmentos.slice().sort(function(a,b){return (b.split('-').length-a.split('-').length)||(b.length-a.length);})[0]||'';
var slug=slugSegmento.replace(/-_JM.*$/,'').replace(/-/g,' ').trim();if(slug.length<=8||/^[A-Za-z0-9 ]{6,10}$/.test(slug))slug='';
console.log('[garimpo-ml] expandir app status='+resp.status+' segmentos='+segmentos.length+' item='+(itemId?'sim':'nao')+' slugLongo='+(slug?'sim':'nao'));
var termos=[];if(slug)termos.push(slug);if(itemId)termos.push(itemId);
for(var i=0;i<termos.length;i++){try{var hub=await buscarHubAfiliadosMl(termos[i],5,opcoes,fn);var lista=(hub&&hub.produtos)||[];console.log('[garimpo-ml] hub slug/item variante '+(i+1)+' produtos='+lista.length);var achado=lista.find(function(p){return itemId&&String(p.urlOriginal||p.url||'').indexOf(itemId)>=0;})||lista[0];if(achado){console.log('[garimpo-ml] produto link ml via slug/item titulo=sim preco='+(achado.preco>0?'sim':'nao')+' foto='+(achado.imagem?'sim':'nao')+' comissao='+(achado.comissao>0?'sim':'nao')+' meli='+(String(achado.linkAfiliado||achado.link||'').indexOf('meli.la')>=0?'sim':'nao'));return {produtos:[achado],plataforma:'mercadolivre'};}}catch(e){}}
if(itemId){try{var apiResp=await fn('https://api.mercadolibre.com/items/'+itemId,{headers:headers});console.log('[garimpo-ml] api item status='+apiResp.status);if(apiResp.ok){var item=await apiResp.json();if(item&&item.title){var hub2=await buscarHubAfiliadosMl(item.title,5,opcoes,fn);var lista2=(hub2&&hub2.produtos)||[];if(lista2[0])return {produtos:[lista2[0]],plataforma:'mercadolivre'};var foto=(item.pictures&&item.pictures[0]&&(item.pictures[0].secure_url||item.pictures[0].url))||item.thumbnail||'';var produto={id:itemId,marketplace:'mercadolivre',plataforma:'mercadolivre',nome:item.title,titulo:item.title,preco:Number(item.price||0),imagem:foto,foto:foto,url:item.permalink||destino,link:item.permalink||destino,permalink:item.permalink||destino,comissao:0,comissaoPercentual:0};if(produto.preco>0)return {produtos:[produto],plataforma:'mercadolivre'};}}}catch(e){}}
}catch(e){console.warn('[garimpo-ml] expandir app erro');}
}
return produtoLink4Ml(link,opcoes,fetchFn);
};
if(typeof module!=='undefined'&&module.exports)module.exports.produtoPorLinkMl=produtoPorLinkMl;
})();
(function(){
var produtoLink5Ml=produtoPorLinkMl;
produtoPorLinkMl=async function(link,opcoes,fetchFn){
opcoes=opcoes||{};var fn=fetchFn||fetch;var codigo=(String(link||'').match(/meli\.la\/([A-Za-z0-9]+)/)||String(link||'').match(/\/sec\/([A-Za-z0-9]+)/)||[])[1]||'';
if(codigo&&opcoes.etiqueta&&opcoes.cookie){
try{
var headers=typeof headersNavegador==='function'?Object.assign({},headersNavegador(opcoes.cookie||'')):{};headers['User-Agent']='MercadoLibre/10.0 (Android 13) Mobile';
var resp=await fn('https://meli.la/'+codigo,{redirect:'follow',headers:headers});var destino=String(resp.url||'');var html='';try{html=await resp.text();}catch(e){}
function meta(nome){var i=html.indexOf(nome);if(i<0)return '';var t=html.slice(i,i+600);var m=t.match(/content=.([^>]+)./);return m?m['']:'';}
var titulo=meta('og:title').replace(/\s*\|.*$/,'').trim();if(/^[A-Za-z0-9]{6,10}$/.test(titulo))titulo='';
var imagem=meta('og:image');
var preco=0;var candidatos=[/"price"\s*:\s*"?([0-9]+(?:\.[0-9]+)?)"?/,/"amount"\s*:\s*([0-9]+(?:\.[0-9]+)?)/,/property=["']product:price:amount["'][^>]*content=["']([0-9.,]+)["']/i];
for(var j=0;j<candidatos.length&&!(preco>0);j++){var mp=html.match(candidatos[j]);if(mp)preco=Number(String(mp[1]).replace(',','.'))||0;}
console.log('[garimpo-ml] og app status='+resp.status+' bytes='+html.length+' titulo='+(titulo?'sim':'nao')+' preco='+(preco>0?'sim':'nao')+' foto='+(imagem?'sim':'nao'));
if(titulo){
var termos=[titulo,titulo.split(/\s+/).slice(0,5).join(' '),titulo.split(/\s+/).slice(0,3).join(' ')];
for(var i=0;i<termos.length;i++){try{var hub=await buscarHubAfiliadosMl(termos[i],5,opcoes,fn);var lista=(hub&&hub.produtos)||[];console.log('[garimpo-ml] hub og variante '+(i+1)+' produtos='+lista.length);if(lista[0]){var achado=lista[0];if(!achado.imagem&&imagem){achado.imagem=imagem;achado.foto=imagem;}console.log('[garimpo-ml] produto link ml via og titulo=sim preco='+(achado.preco>0?'sim':'nao')+' foto='+(achado.imagem?'sim':'nao')+' comissao='+(achado.comissao>0?'sim':'nao')+' meli='+(String(achado.linkAfiliado||achado.link||'').indexOf('meli.la')>=0?'sim':'nao'));return {produtos:[achado],plataforma:'mercadolivre'};}}catch(e){}}
if(preco>0){var linkAfiliado='';try{var mapa=await gerarLinkAfiliadoMl([destino],opcoes,fn);linkAfiliado=mapa&&mapa[destino]?mapa[destino]:'';}catch(e){}
var produto={id:destino,marketplace:'mercadolivre',plataforma:'mercadolivre',nome:titulo,titulo:titulo,preco:preco,imagem:imagem,foto:imagem,url:destino,link:linkAfiliado||destino,permalink:destino,linkAfiliado:linkAfiliado,comissao:0,comissaoPercentual:0};
console.log('[garimpo-ml] produto link ml via og direto titulo=sim preco=sim foto='+(imagem?'sim':'nao')+' meli='+(String(linkAfiliado).indexOf('meli.la')>=0?'sim':'nao'));
return {produtos:[produto],plataforma:'mercadolivre'};}
}
}catch(e){console.warn('[garimpo-ml] og app erro');}
}
return produtoLink5Ml(link,opcoes,fetchFn);
};
if(typeof module!=='undefined'&&module.exports)module.exports.produtoPorLinkMl=produtoPorLinkMl;
})();
(function(){var produtoLink6Ml=produtoPorLinkMl;produtoPorLinkMl=async function(link,opcoes,fetchFn){opcoes=opcoes||{};var fn=fetchFn||fetch;var codigo=(String(link||'').match(/meli\.la\/([A-Za-z0-9]+)/)||[])[1];if(codigo&&opcoes.etiqueta&&opcoes.cookie){try{var headers=typeof headersNavegador==='function'?Object.assign({},headersNavegador(opcoes.cookie||'')):{cookie:opcoes.cookie};headers['User-Agent']='MercadoLibre/10.0 (Android 13) Mobile';var resp=await fn('https://meli.la/'+codigo,{redirect:'follow',headers:headers});var destino=String(resp.url||'');var html=await resp.text();function meta(nome){var i=html.indexOf(nome);if(i<0)return '';var t=html.slice(i,i+600);var m=t.match(/content=["']([^"']+)["']/);return m?m[1]:''}var titulo=(meta('og:title')||meta('twitter:title')).replace(/\s*\|.*$/,'').trim();var imagem=meta('og:image')||meta('twitter:image');if(!imagem){var mi=html.match(/https:\/\/[^"' ]*mlstatic[^"' ]*/);imagem=mi?mi[0].replace(/\\u002F/g,'/'):''}var preco=0;var candidatos=[/andes-money-amount__fraction[^>]*>([0-9.]+)</,/R\$\s*([0-9]{1,3}(?:\.[0-9]{3})*,[0-9]{2})/,/"current_price"\s*:\s*\{[^}]*"value"\s*:\s*([0-9]+(?:\.[0-9]+)?)/,/"price_value"\s*:\s*([0-9]+(?:\.[0-9]+)?)/,/"price"\s*:\s*"?([0-9]+(?:\.[0-9]+)?)"?/,/"amount"\s*:\s*([0-9]+(?:\.[0-9]+)?)/];for(var j=0;j<candidatos.length&&!(preco>0);j++){var mp=html.match(candidatos[j]);if(mp)preco=Number(mp[1].includes(',')?mp[1].replace(/\./g,'').replace(',','.'):mp[1])||0}console.log('[garimpo-ml] og2 status='+resp.status+' titulo='+(titulo?'sim':'nao')+' preco='+(preco>0?'sim':'nao')+' foto='+(imagem?'sim':'nao'));if(titulo){var limpo=titulo.normalize('NFD').replace(/[\u0300-\u036f]/g,'');var palavras=limpo.split(/\s+/);var termos=[palavras.slice(0,4).join(' '),palavras.slice(0,3).join(' '),palavras.slice(0,2).join(' '),palavras.slice(0,2).join(' ')+' '+palavras[palavras.length-1]];for(var i=0;i<termos.length;i++){try{var hub=await buscarHubAfiliadosMl(termos[i],5,opcoes,fn);var lista=(hub&&hub.produtos)||[];var achado=lista.find(function(p){var n=(p.nome||p.titulo||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();return palavras.slice(0,2).every(function(w){return n.includes(w.toLowerCase())})});console.log('[garimpo-ml] hub og2 produtos='+lista.length+' achado='+(achado?'sim':'nao'));if(achado)return {produtos:[achado],plataforma:'mercadolivre'}}catch(e){console.warn('[garimpo-ml] hub og2 erro')}}if(preco>0){var linkAfiliado='';try{var mapa=await gerarLinkAfiliadoMl([destino],opcoes,fn);linkAfiliado=(mapa&&(mapa[destino]||mapa.link||mapa.url))||''}catch(e){}var produto={id:destino,marketplace:'mercadolivre',plataforma:'mercadolivre',nome:titulo,titulo:titulo,preco:preco,imagem:imagem,imageUrl:imagem,link:linkAfiliado||destino,url:linkAfiliado||destino,urlOriginal:destino,comissao:null};return {produtos:[produto],plataforma:'mercadolivre'}}}}catch(e){console.warn('[garimpo-ml] og2 erro')}}return produtoLink6Ml(link,opcoes,fetchFn)};if(typeof module!=='undefined'&&module.exports)module.exports.produtoPorLinkMl=produtoPorLinkMl;})();
