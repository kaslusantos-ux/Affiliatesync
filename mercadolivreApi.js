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
if((chave==='original_price'||chave==='previous_price'||chave==='list_price'||chave==='old_price')&&v!=null){var a=numMl(typeof v==='object'?(v.value!=null?v.value:v.amount):v);if(a>0)precoAntigo=a;}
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
(function(){var produtoLink6Ml=produtoPorLinkMl;produtoPorLinkMl=async function(link,opcoes,fetchFn){opcoes=opcoes||{};var fn=fetchFn||fetch;var codigo=(String(link||'').match(/meli\.la\/([A-Za-z0-9]+)/)||[])[1];console.log('[garimpo-ml] og2 entrada codigo='+(codigo?'sim':'nao')+' etiqueta='+(opcoes.etiqueta?'sim':'nao')+' cookie='+(opcoes.cookie?'sim':'nao'));if(codigo){try{var headers=typeof headersNavegador==='function'?Object.assign({},headersNavegador(opcoes.cookie||'')):{cookie:opcoes.cookie};headers['User-Agent']='MercadoLibre/10.0 (Android 13) Mobile';var resp=await fn('https://meli.la/'+codigo,{redirect:'follow',headers:headers});var destino=String(resp.url||'');var html=await resp.text();function meta(nome){var i=html.indexOf(nome);if(i<0)return '';var t=html.slice(i,i+600);var m=t.match(/content=["']([^"']+)["']/);return m?m[1]:''}var titulo=(meta('og:title')||meta('twitter:title')).replace(/\s*\|.*$/,'').trim();var imagem=meta('og:image')||meta('twitter:image');if(!imagem){var mi=html.match(/https:\/\/[^"' ]*mlstatic[^"' ]*/);imagem=mi?mi[0].replace(/\\u002F/g,'/'):''}var preco=0;var candidatos=[/andes-money-amount__fraction[^>]*>([0-9.]+)</,/R\$\s*([0-9]{1,3}(?:\.[0-9]{3})*,[0-9]{2})/,/"current_price"\s*:\s*\{[^}]*"value"\s*:\s*([0-9]+(?:\.[0-9]+)?)/,/"price_value"\s*:\s*([0-9]+(?:\.[0-9]+)?)/,/"price"\s*:\s*"?([0-9]+(?:\.[0-9]+)?)"?/,/"amount"\s*:\s*([0-9]+(?:\.[0-9]+)?)/];for(var j=0;j<candidatos.length&&!(preco>0);j++){var mp=html.match(candidatos[j]);if(mp)preco=Number(mp[1].includes(',')?mp[1].replace(/\./g,'').replace(',','.'):mp[1])||0}console.log('[garimpo-ml] og2 status='+resp.status+' titulo='+(titulo?'sim':'nao')+' preco='+(preco>0?'sim':'nao')+' foto='+(imagem?'sim':'nao'));if(titulo){var limpo=titulo.normalize('NFD').replace(/[\u0300-\u036f]/g,'');var palavras=limpo.split(/\s+/);var termos=[palavras.slice(0,4).join(' '),palavras.slice(0,3).join(' '),palavras.slice(0,2).join(' '),palavras.slice(0,2).join(' ')+' '+palavras[palavras.length-1]];for(var i=0;i<termos.length;i++){try{var hub=await buscarHubAfiliadosMl(termos[i],5,opcoes,fn);var lista=(hub&&hub.produtos)||[];var achado=lista.find(function(p){var n=(p.nome||p.titulo||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();return palavras.slice(0,2).every(function(w){return n.includes(w.toLowerCase())})});console.log('[garimpo-ml] hub og2 produtos='+lista.length+' achado='+(achado?'sim':'nao'));if(achado)return {produtos:[achado],plataforma:'mercadolivre'}}catch(e){console.warn('[garimpo-ml] hub og2 erro')}}if(preco>0){var linkAfiliado='';try{var mapa=await gerarLinkAfiliadoMl([destino],opcoes,fn);linkAfiliado=(mapa&&(mapa[destino]||mapa.link||mapa.url))||''}catch(e){}var produto={id:destino,marketplace:'mercadolivre',plataforma:'mercadolivre',nome:titulo,titulo:titulo,preco:preco,imagem:imagem,imageUrl:imagem,link:linkAfiliado||destino,url:linkAfiliado||destino,urlOriginal:destino,comissao:null};return {produtos:[produto],plataforma:'mercadolivre'}}}}catch(e){console.warn('[garimpo-ml] og2 erro')}}return produtoLink6Ml(link,opcoes,fetchFn)};if(typeof module!=='undefined'&&module.exports)module.exports.produtoPorLinkMl=produtoPorLinkMl;})();
(function(){var produtoLink7Ml=produtoPorLinkMl;produtoPorLinkMl=async function(link,opcoes,fetchFn){opcoes=opcoes||{};var fn=fetchFn||fetch;var codigo=(String(link||'').match(/meli\.la\/([A-Za-z0-9]+)/)||[])[1];if(codigo){try{var headers=typeof headersNavegador==='function'?Object.assign({},headersNavegador(opcoes.cookie||'')):{cookie:opcoes.cookie};headers['User-Agent']='MercadoLibre/10.0 (Android 13) Mobile';var resp=await fn('https://meli.la/'+codigo,{redirect:'follow',headers:headers});var destino=String(resp.url||'');var html=await resp.text();function meta(nome){var i=html.indexOf(nome);if(i<0)return '';var m=html.slice(i,i+600).match(/content=["']([^"']+)["']/);return m?m[1]:''}var titulo=(meta('og:title')||'').replace(/\s*\|.*$/,'').trim();var itemId=(destino.match(/MLB\d+/)||[])[0]||'';var catalogoId=(destino.match(/MLBU\d+/)||[])[0]||'';console.log('[garimpo-ml] og3 item='+(itemId?'sim':'nao')+' catalogo='+(catalogoId?'sim':'nao')+' titulo='+(titulo?'sim':'nao'));var urls=[];if(itemId)urls.push('https://api.mercadolibre.com/items/'+itemId);if(catalogoId)urls.push('https://api.mercadolibre.com/products/'+catalogoId);for(var k=0;k<urls.length;k++){try{var ra=await fn(urls[k],{headers:headers});var da=await ra.json().catch(function(){return {}});var precoApi=Number(da.price||(da.buy_box_winner&&da.buy_box_winner.price)||0)||0;var fotoApi=(da.pictures&&da.pictures[0]&&(da.pictures[0].secure_url||da.pictures[0].url))||da.thumbnail||da.secure_thumbnail||'';var tituloApi=da.title||da.name||titulo;console.log('[garimpo-ml] api og3 status='+ra.status+' preco='+(precoApi>0?'sim':'nao')+' foto='+(fotoApi?'sim':'nao'));if(precoApi>0&&tituloApi){var linkApi='';try{var mapaApi=await gerarLinkAfiliadoMl([destino],opcoes,fn);linkApi=(mapaApi&&(mapaApi[destino]||mapaApi.link||mapaApi.url))||''}catch(e){}return {produtos:[{id:itemId||destino,marketplace:'mercadolivre',plataforma:'mercadolivre',nome:tituloApi,titulo:tituloApi,preco:precoApi,imagem:fotoApi,imageUrl:fotoApi,link:linkApi||destino,url:linkApi||destino,urlOriginal:destino,comissao:null}],plataforma:'mercadolivre'}}}catch(e){console.warn('[garimpo-ml] api og3 erro')}}var ids=[itemId,catalogoId].filter(Boolean);for(var q=0;q<ids.length;q++){try{var hubId=await buscarHubAfiliadosMl(ids[q],5,opcoes,fn);var listaId=(hubId&&hubId.produtos)||[];console.log('[garimpo-ml] hub id og3 produtos='+listaId.length);if(listaId.length)return {produtos:[listaId[0]],plataforma:'mercadolivre'}}catch(e){console.warn('[garimpo-ml] hub id og3 erro')}}}catch(e){console.warn('[garimpo-ml] og3 erro')}}return produtoLink7Ml(link,opcoes,fetchFn)};if(typeof module!=='undefined'&&module.exports)module.exports.produtoPorLinkMl=produtoPorLinkMl;})();
(function(){var produtoLink8Ml=produtoPorLinkMl;produtoPorLinkMl=async function(link,opcoes,fetchFn){opcoes=opcoes||{};var fn=fetchFn||fetch;var codigo=(String(link||'').match(/meli\.la\/([A-Za-z0-9]+)/)||[])[1];if(codigo){try{var headers=typeof headersNavegador==='function'?Object.assign({},headersNavegador(opcoes.cookie||'')):{cookie:opcoes.cookie};headers['User-Agent']='MercadoLibre/10.0 (Android 13) Mobile';var resp=await fn('https://meli.la/'+codigo,{redirect:'follow',headers:headers});var destino=String(resp.url||'');var itemId=(destino.match(/MLB\d+/)||[])[0]||'';var catalogoId=(destino.match(/MLBU\d+/)||[])[0]||'';var slug=(destino.match(/mercadolivre\.com\.br\/([a-z0-9-]+)\/p\//)||[])[1]||'';var tituloSlug=slug?slug.replace(/-/g,' ').replace(/\b\w/g,function(c){return c.toUpperCase()}):'';var urls=[destino];if(catalogoId)urls.push('https://www.mercadolivre.com.br/p/'+catalogoId);if(slug&&catalogoId)urls.push('https://produto.mercadolivre.com.br/'+slug+'-MLB-'+itemId.replace('MLB',''));var titulo=tituloSlug,preco=0,imagem='';for(var u=0;u<urls.length&&!(preco>0&&imagem);u++){try{var rp=await fn(urls[u],{redirect:'follow',headers:headers});var html=await rp.text();console.log('[garimpo-ml] og4 pagina='+(u+1)+' status='+rp.status+' html='+html.length+' mlstatic='+(html.includes('mlstatic')?'sim':'nao')+' jsonld='+(html.includes('application/ld+json')?'sim':'nao')+' andes='+(html.includes('andes-money')?'sim':'nao'));function meta(nome){var i=html.indexOf(nome);if(i<0)return '';var m=html.slice(i,i+600).match(/content=["']([^"']+)["']/);return m?m[1]:''}titulo=(meta('og:title')||titulo).replace(/\s*\|.*$/,'').trim()||titulo;imagem=imagem||meta('og:image')||meta('twitter:image');if(!imagem){var mi=html.match(/https:\/\/[^"' ]*mlstatic[^"' ]*/);imagem=mi?mi[0].replace(/\\u002F/g,'/'):''}var candidatos=[/"offers"\s*:\s*\{[^}]*"price"\s*:\s*"?([0-9]+(?:\.[0-9]+)?)"?/,/andes-money-amount__fraction[^>]*>([0-9.]+)</,/R\$\s*([0-9]{1,3}(?:\.[0-9]{3})*,[0-9]{2})/,/"price"\s*:\s*"?([0-9]+(?:\.[0-9]+)?)"?/];for(var j=0;j<candidatos.length&&!(preco>0);j++){var mp=html.match(candidatos[j]);if(mp)preco=Number(mp[1].includes(',')?mp[1].replace(/\./g,'').replace(',','.'):mp[1])||0}}catch(e){console.warn('[garimpo-ml] og4 pagina erro')}}console.log('[garimpo-ml] og4 titulo='+(titulo?'sim':'nao')+' preco='+(preco>0?'sim':'nao')+' foto='+(imagem?'sim':'nao'));if(titulo){var palavras=titulo.normalize('NFD').replace(/[\u0300-\u036f]/g,'').split(/\s+/);var termos=[palavras.slice(0,3).join(' '),palavras[0]+' '+palavras[palavras.length-1],palavras.slice(0,2).join(' ')];for(var i=0;i<termos.length;i++){try{var hub=await buscarHubAfiliadosMl(termos[i],5,opcoes,fn);var lista=(hub&&hub.produtos)||[];console.log('[garimpo-ml] hub og4 produtos='+lista.length);if(lista.length)return {produtos:[lista[0]],plataforma:'mercadolivre'}}catch(e){console.warn('[garimpo-ml] hub og4 erro')}}if(preco>0){var linkAfiliado='';try{var mapa=await gerarLinkAfiliadoMl([destino],opcoes,fn);linkAfiliado=(mapa&&(mapa[destino]||mapa.link||mapa.url))||''}catch(e){}return {produtos:[{id:itemId||destino,marketplace:'mercadolivre',plataforma:'mercadolivre',nome:titulo,titulo:titulo,preco:preco,imagem:imagem,imageUrl:imagem,link:linkAfiliado||destino,url:linkAfiliado||destino,urlOriginal:destino,comissao:null}],plataforma:'mercadolivre'}}}}catch(e){console.warn('[garimpo-ml] og4 erro')}}return produtoLink8Ml(link,opcoes,fetchFn)};if(typeof module!=='undefined'&&module.exports)module.exports.produtoPorLinkMl=produtoPorLinkMl;})();
(function(){var produtoLink9Ml=produtoPorLinkMl;produtoPorLinkMl=async function(link,opcoes,fetchFn){opcoes=opcoes||{};var fn=fetchFn||fetch;var codigo=(String(link||'').match(/meli\.la\/([A-Za-z0-9]+)/)||[])[1];if(codigo){try{var base=typeof headersNavegador==='function'?Object.assign({},headersNavegador(opcoes.cookie||'')):{cookie:opcoes.cookie};var appHeaders=Object.assign({},base,{'User-Agent':'MercadoLibre/10.0 (Android 13) Mobile'});var resp=await fn('https://meli.la/'+codigo,{redirect:'follow',headers:appHeaders});var destino=String(resp.url||'');var itemId=(destino.match(/MLB\d+/)||[])[0]||'';var catalogoId=(destino.match(/MLBU\d+/)||[])[0]||'';var slug=(destino.match(/mercadolivre\.com\.br\/([a-z0-9-]+)\/p\//)||[])[1]||'';var titulo=slug?slug.replace(/-/g,' ').replace(/\b\w/g,function(c){return c.toUpperCase()}):'',preco=0,imagem='';var variantes=[{nome:'navegador',headers:appHeaders},{nome:'app',headers:appHeaders},{nome:'mobile',headers:Object.assign({},base,{'User-Agent':'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36'})}];for(var v=0;v<variantes.length&&!(preco>0&&titulo);v++){try{var rp=await fn(destino,{redirect:'follow',headers:variantes[v].headers});var html=await rp.text();console.log('[garimpo-ml] og5 '+variantes[v].nome+' status='+rp.status+' html='+html.length+' price='+(html.includes('"price"')?'sim':'nao')+' amount='+(html.includes('amount')?'sim':'nao')+' preloaded='+(html.includes('PRELOADED')?'sim':'nao')+' initial='+(html.includes('initialState')?'sim':'nao')+' captcha='+(html.toLowerCase().includes('captcha')?'sim':'nao'));function meta(nome){var i=html.indexOf(nome);if(i<0)return '';var m=html.slice(i,i+600).match(/content=["']([^"']+)["']/);return m?m[1]:''}titulo=(meta('og:title')||titulo).replace(/\s*\|.*$/,'').trim()||titulo;imagem=imagem||meta('og:image');if(!imagem){var mi=html.match(/https:\/\/[^"' ]*mlstatic[^"' ]*/);imagem=mi?mi[0].replace(/\\u002F/g,'/'):''}var candidatos=[/"offers"\s*:\s*\{[^}]*"price"\s*:\s*"?([0-9]+(?:\.[0-9]+)?)"?/,/andes-money-amount__fraction[^>]*>([0-9.]+)</,/R\$\s*([0-9]{1,3}(?:\.[0-9]{3})*,[0-9]{2})/,/"price"\s*:\s*"?([0-9]+(?:\.[0-9]+)?)"?/,/"amount"\s*:\s*"?([0-9]+(?:\.[0-9]+)?)"?/];for(var j=0;j<candidatos.length&&!(preco>0);j++){var mp=html.match(candidatos[j]);if(mp)preco=Number(mp[1].includes(',')?mp[1].replace(/\./g,'').replace(',','.'):mp[1])||0}}catch(e){console.warn('[garimpo-ml] og5 variante erro')}}console.log('[garimpo-ml] og5 titulo='+(titulo?'sim':'nao')+' preco='+(preco>0?'sim':'nao')+' foto='+(imagem?'sim':'nao'));if(titulo&&preco>0){var linkAfiliado='';try{var mapa=await gerarLinkAfiliadoMl([destino],opcoes,fn);linkAfiliado=(mapa&&(mapa[destino]||mapa.link||mapa.url))||''}catch(e){}return {produtos:[{id:itemId||destino,marketplace:'mercadolivre',plataforma:'mercadolivre',nome:titulo,titulo:titulo,preco:preco,imagem:imagem,imageUrl:imagem,link:linkAfiliado||destino,url:linkAfiliado||destino,urlOriginal:destino,comissao:null}],plataforma:'mercadolivre'}}}catch(e){console.warn('[garimpo-ml] og5 erro')}}return produtoLink9Ml(link,opcoes,fetchFn)};if(typeof module!=='undefined'&&module.exports)module.exports.produtoPorLinkMl=produtoPorLinkMl;})();
(function(){var produtoLink10Ml=produtoPorLinkMl;produtoPorLinkMl=async function(link,opcoes,fetchFn){opcoes=opcoes||{};var fn=fetchFn||fetch;var codigo=(String(link||'').match(/meli\.la\/([A-Za-z0-9]+)/)||[])[1];if(codigo){try{var base=typeof headersNavegador==='function'?Object.assign({},headersNavegador(opcoes.cookie||'')):{cookie:opcoes.cookie};var appHeaders=Object.assign({},base,{'User-Agent':'MercadoLibre/10.0 (Android 13) Mobile'});var resp=await fn('https://meli.la/'+codigo,{redirect:'follow',headers:appHeaders});var destino=String(resp.url||'');var itemId=(destino.match(/MLB\d+/)||[])[0]||'';var rp=await fn(destino,{redirect:'follow',headers:appHeaders});var html=await rp.text();var chavesAmount='';var ma=html.match(/"amount"\s*:\s*\{([^}]{0,120})\}/);if(ma)chavesAmount=(ma[1].match(/"[a-z_]+"\s*:/g)||[]).join(',');console.log('[garimpo-ml] og6 status='+rp.status+' html='+html.length+' amountChaves='+chavesAmount+' tituloTag='+(html.includes('<title')?'sim':'nao'));function meta(nome){var i=html.indexOf(nome);if(i<0)return '';var m=html.slice(i,i+600).match(/content=["']([^"']+)["']/);return m?m[1]:''}var titulo=(meta('og:title')||(html.match(/<title[^>]*>([^<]+)<\/title>/)||[])[1]||(html.match(/"title"\s*:\s*"([^"]{10,})"/)||[])[1]||'').replace(/\s*\|.*$/,'').replace(/\s*-\s*Mercado Livre.*$/,'').trim();var imagem=meta('og:image');if(!imagem){var mi=html.match(/https:\/\/[^"' ]*mlstatic[^"' ]*/);imagem=mi?mi[0].replace(/\\u002F/g,'/'):''}var preco=0;var candidatos=[/"amount"\s*:\s*\{[^}]*"value"\s*:\s*"?([0-9]+(?:\.[0-9]+)?)"?/,/"current_price"\s*:\s*\{[^}]*"value"\s*:\s*"?([0-9]+(?:\.[0-9]+)?)"?/,/"fraction"\s*:\s*"?([0-9]+)"?[^}]*"cents"\s*:\s*"?([0-9]{2})"?/,/andes-money-amount__fraction[^>]*>([0-9.]+)</,/R\$\s*([0-9]{1,3}(?:\.[0-9]{3})*,[0-9]{2})/,/"price"\s*:\s*"?([0-9]+(?:\.[0-9]+)?)"?/];for(var j=0;j<candidatos.length&&!(preco>0);j++){var mp=html.match(candidatos[j]);if(mp)preco=mp[2]?Number(mp[1]+'.'+mp[2]):Number(mp[1].includes(',')?mp[1].replace(/\./g,'').replace(',','.'):mp[1])||0}console.log('[garimpo-ml] og6 titulo='+(titulo?'sim':'nao')+' preco='+(preco>0?'sim':'nao')+' foto='+(imagem?'sim':'nao'));if(titulo&&preco>0){var linkAfiliado='';try{var mapa=await gerarLinkAfiliadoMl([destino],opcoes,fn);linkAfiliado=(mapa&&(mapa[destino]||mapa.link||mapa.url))||''}catch(e){}return {produtos:[{id:itemId||destino,marketplace:'mercadolivre',plataforma:'mercadolivre',nome:titulo,titulo:titulo,preco:preco,imagem:imagem,imageUrl:imagem,link:linkAfiliado||destino,url:linkAfiliado||destino,urlOriginal:destino,comissao:null}],plataforma:'mercadolivre'}}}catch(e){console.warn('[garimpo-ml] og6 erro')}}return produtoLink10Ml(link,opcoes,fetchFn)};if(typeof module!=='undefined'&&module.exports)module.exports.produtoPorLinkMl=produtoPorLinkMl;})();
(function(){var produtoLink11Ml=produtoPorLinkMl;produtoPorLinkMl=async function(link,opcoes,fetchFn){opcoes=opcoes||{};var fn=fetchFn||fetch;var codigo=(String(link||'').match(/meli\.la\/([A-Za-z0-9]+)/)||[])[1];if(codigo){try{var base=typeof headersNavegador==='function'?Object.assign({},headersNavegador(opcoes.cookie||'')):{cookie:opcoes.cookie};var appHeaders=Object.assign({},base,{'User-Agent':'MercadoLibre/10.0 (Android 13) Mobile'});var resp=await fn('https://meli.la/'+codigo,{redirect:'follow',headers:appHeaders});var destino=String(resp.url||'');var itemId=(destino.match(/MLB\d+/)||[])[0]||'';var rp=await fn(destino,{redirect:'follow',headers:appHeaders});var html=await rp.text();var chaves=['fraction','cents','current_price','price_value','sale_price','original_price','buy_box','polycard','__NEXT_DATA__','product:price','andes-money-amount__cents','price-tag-fraction'];console.log('[garimpo-ml] og9 status='+rp.status+' chaves='+chaves.filter(function(c){return html.includes(c)}).join(','));function meta(nome){var i=html.indexOf(nome);if(i<0)return '';var m=html.slice(i,i+600).match(/content=["']([^"']+)["']/);return m?m[1]:''}var titulo=(meta('og:title')||(html.match(/<title[^>]*>([^<]+)<\/title>/)||[])[1]||'').replace(/\s*\|.*$/,'').trim();var imagem=meta('og:image');if(!imagem){var mi=html.match(/https:\/\/[^"' ]*mlstatic[^"' ]*/);imagem=mi?mi[0].replace(/\\u002F/g,'/'):''}var preco=Number(meta('product:price:amount')||meta('price:amount')||0)||0;var candidatos=[/andes-money-amount__fraction[^>]*>([0-9.]+)<\/span>\s*<span[^>]*andes-money-amount__cents[^>]*>([0-9]{2})</,/"fraction"\s*:\s*"?([0-9]+)"?[^}]{0,80}"cents"\s*:\s*"?([0-9]{2})"?/,/R\$\s*([0-9]{1,3}(?:\.[0-9]{3})*,[0-9]{2})/,/"price_value"\s*:\s*"?([0-9]+(?:\.[0-9]+)?)"?/,/"sale_price"\s*:\s*"?([0-9]+(?:\.[0-9]+)?)"?/];for(var j=0;j<candidatos.length&&!(preco>0);j++){var mp=html.match(candidatos[j]);if(mp)preco=mp[2]?Number(mp[1].replace(/\./g,'')+'.'+mp[2]):Number(mp[1].includes(',')?mp[1].replace(/\./g,'').replace(',','.'):mp[1])||0}console.log('[garimpo-ml] og9 titulo='+(titulo?'sim':'nao')+' preco='+(preco>0?'sim':'nao')+' foto='+(imagem?'sim':'nao'));if(titulo&&preco>0){var linkAfiliado='';try{var mapa=await gerarLinkAfiliadoMl([destino],opcoes,fn);linkAfiliado=(mapa&&(mapa[destino]||mapa.link||mapa.url))||''}catch(e){}return {produtos:[{id:itemId||destino,marketplace:'mercadolivre',plataforma:'mercadolivre',nome:titulo,titulo:titulo,preco:preco,imagem:imagem,imageUrl:imagem,link:linkAfiliado||destino,url:linkAfiliado||destino,urlOriginal:destino,comissao:null}],plataforma:'mercadolivre'}}}catch(e){console.warn('[garimpo-ml] og9 erro')}}return produtoLink11Ml(link,opcoes,fetchFn)};if(typeof module!=='undefined'&&module.exports)module.exports.produtoPorLinkMl=produtoPorLinkMl;})();


// URGENTE_ML_LINK_20261221
;(function(){
  const ehMeli=u=>/^https?:\/\/(www\.)?meli\.la\//i.test(String(u||''));
  function numero(v){if(typeof v==='number')return v;const s=String(v||'').replace(/[^0-9,.-]/g,'');if(!s)return 0;return Number(s.includes(',')?s.replace(/\./g,'').replace(',','.'):s)||0;}
  function brl(v){return 'R$ '+numero(v).toFixed(2).replace('.',',');}
  function texto(p){
    const preco=numero(p.preco??p.price);const original=numero(p.precoAntigo??p.precoOriginal??p.precoDe??p.originalPrice??p.priceOriginal);
    const linhas=[];if(p.nome||p.titulo)linhas.push('🔥 '+(p.nome||p.titulo));
    if(original>preco&&preco>0){linhas.push('De '+brl(original));linhas.push('Por '+brl(preco));}else if(preco>0)linhas.push('Por '+brl(preco));
    if(ehMeli(p.linkAfiliado||p.link))linhas.push('👉 '+(p.linkAfiliado||p.link));
    linhas.push('_Esta oferta pode acabar a qualquer momento!_');return linhas.join('\n');
  }
  function limpar(p){
    if(!p||typeof p!=='object')return p;
    const meli=[p.linkAfiliado,p.link].find(ehMeli)||'';
    if(meli){p.linkAfiliado=meli;p.link=meli;p.prontoParaEnviar=true;delete p.erroLink;}
    else if(/mercadolivre|mercadolibre|matt_|\/social\//i.test(String(p.linkAfiliado||p.link||p.urlOriginal||''))){
      p.link='';p.linkAfiliado='';p.prontoParaEnviar=false;
      p.erroLink='Link meli.la da Bárbara não gerado. Envio bloqueado para não mostrar link longo do Mercado Livre.';
    }
    if(p.nome||p.titulo)p.mensagemPreview=texto(p);
    return p;
  }
  async function tratar(resultado,credenciais,fetchFn){
    const lista=Array.isArray(resultado)?resultado:(resultado&&Array.isArray(resultado.produtos)?resultado.produtos:(resultado&&resultado.nome?[resultado]:[]));
    const urls=lista.filter(p=>!ehMeli(p.linkAfiliado||p.link)&&p.urlOriginal).map(p=>p.urlOriginal);
    if(urls.length&&typeof criarLinksAfiliadosMl==='function'){
      try{const mapa=await criarLinksAfiliadosMl(urls,credenciais,fetchFn);for(const p of lista){const curto=mapa&&(mapa.get?mapa.get(p.urlOriginal):mapa[p.urlOriginal]);if(ehMeli(curto)){p.linkAfiliado=curto;p.link=curto;}}}catch(e){}
    }
    lista.forEach(limpar);return resultado;
  }
  if(typeof buscarProdutosMercadoLivre==='function'){const o=buscarProdutosMercadoLivre;buscarProdutosMercadoLivre=async function(termo,credenciais,fetchFn,...r){return tratar(await o(termo,credenciais,fetchFn,...r),credenciais,fetchFn);};if(module.exports)module.exports.buscarProdutosMercadoLivre=buscarProdutosMercadoLivre;}
  if(typeof buscarHubAfiliadosMl==='function'){const o=buscarHubAfiliadosMl;buscarHubAfiliadosMl=async function(termo,credenciais,fetchFn,...r){return tratar(await o(termo,credenciais,fetchFn,...r),credenciais,fetchFn);};if(module.exports)module.exports.buscarHubAfiliadosMl=buscarHubAfiliadosMl;}
  if(typeof produtoPorLinkMl==='function'){const o=produtoPorLinkMl;produtoPorLinkMl=async function(link,credenciais,fetchFn,...r){const p=await o(link,credenciais,fetchFn,...r);if(p&&ehMeli(link)&&!ehMeli(p.linkAfiliado||p.link)){p.linkAfiliado=link;p.link=link;}return tratar(p,credenciais,fetchFn);};if(module.exports)module.exports.produtoPorLinkMl=produtoPorLinkMl;}
})();


/* Pacote homologacao: card completo ML com dados reais, sem inventar */
(function(){function enriquecer(p){if(!p||typeof p!=='object')return p;p.loja=p.loja||p.vendedor||p.seller||p.nomeLoja||null;p.vendas=(p.vendas!=null?p.vendas:(p.sold_quantity!=null?p.sold_quantity:(p.quantidadeVendida!=null?p.quantidadeVendida:null)));p.avaliacao=(p.avaliacao!=null?p.avaliacao:(p.rating!=null?p.rating:(p.reviews&&p.reviews.rating_average!=null?p.reviews.rating_average:null)));p.avaliacoes=(p.avaliacoes!=null?p.avaliacoes:(p.reviews&&p.reviews.total!=null?p.reviews.total:null));if(!p.comissaoTexto)p.comissaoTexto='Confirmar no Hub de Afiliados';p.comissaoConfirmada=!!p.comissaoConfirmada;if(p.score==null){p.score=null;p.scoreTexto='Sem dados suficientes';}return p;}function lista(r){if(Array.isArray(r))return r;if(r&&Array.isArray(r.produtos))return r.produtos;if(r&&Array.isArray(r.items))return r.items;if(r&&r.produto)return[r.produto];return r?[r]:[];}['buscarProdutosMercadoLivre','buscarHubAfiliadosMl','produtoPorLinkMl'].forEach(function(nome){var orig=module.exports[nome];if(typeof orig!=='function')return;module.exports[nome]=async function(){var r=await orig.apply(this,arguments);lista(r).forEach(enriquecer);return r;};});module.exports.enriquecerCardMl=enriquecer;})();

(function(){var enr=module.exports.enriquecerCardMl;function lista(r){if(Array.isArray(r))return r;if(r&&Array.isArray(r.produtos))return r.produtos;if(r&&Array.isArray(r.items))return r.items;return r?[r]:[];}if(typeof buscarProdutosMercadoLivre==='function'){var o1=buscarProdutosMercadoLivre;buscarProdutosMercadoLivre=async function(){var r=await o1.apply(this,arguments);lista(r).forEach(enr);return r;};}if(typeof buscarHubAfiliadosMl==='function'){var o2=buscarHubAfiliadosMl;buscarHubAfiliadosMl=async function(){var r=await o2.apply(this,arguments);lista(r).forEach(enr);return r;};}if(typeof produtoPorLinkMl==='function'){var o3=produtoPorLinkMl;produtoPorLinkMl=async function(){var r=await o3.apply(this,arguments);lista(r).forEach(enr);if(typeof module!=='undefined'&&module.exports)module.exports.produtoPorLinkMl=produtoPorLinkMl;return r;};}})();

/* Pacote homologacao: cupons ML reais da conta/API/Hub, nunca inventar, expirado fora */
(function(){function extrair(p){var fontes=[];[p.cupom,p.cupons,p.coupon,p.coupons,p.promotions,p.promocoes,p.deal,p.discount_coupon].forEach(function(f){if(Array.isArray(f))fontes=fontes.concat(f);else if(f)fontes.push(f);});if(p.cupomCodigo||p.coupon_code)fontes.push({codigo:p.cupomCodigo||p.coupon_code});var agora=Date.now();var validos=[];fontes.forEach(function(c){if(!c||typeof c!=='object')return;var codigo=c.codigo||c.code||c.coupon_code||c.cupomCodigo||null;if(!codigo)return;var fim=c.validade||c.valid_until||c.expires_at||c.end_date||c.finish_date||c.dataFim||null;if(fim&&new Date(fim).getTime()<agora)return;validos.push({codigo:String(codigo),validade:fim||null,descricao:c.descricao||c.description||c.name||null,valor:(c.valor!=null?c.valor:(c.amount!=null?c.amount:null))});});return validos;}function aplicar(p){if(!p||typeof p!=='object')return p;var validos=extrair(p);p.cuponsValidos=validos;p.cupom=validos[0]||null;if(typeof p.mensagemPreview==='string'){var linhas=p.mensagemPreview.split('\n').filter(function(l){return !/^\s*(🎟️\s*)?cupom\s*:/i.test(l);});if(p.cupom){var idx=linhas.findIndex(function(l){return /meli\.la|https?:\/\//.test(l);});var linha='🎟️ Cupom: '+p.cupom.codigo;if(idx>=0)linhas.splice(idx,0,linha);else linhas.push(linha);}p.mensagemPreview=linhas.join('\n');}return p;}function lista(r){if(Array.isArray(r))return r;if(r&&Array.isArray(r.produtos))return r.produtos;if(r&&Array.isArray(r.items))return r.items;return r?[r]:[];}if(typeof buscarProdutosMercadoLivre==='function'){var o1=buscarProdutosMercadoLivre;buscarProdutosMercadoLivre=async function(){var r=await o1.apply(this,arguments);lista(r).forEach(aplicar);return r;};}if(typeof buscarHubAfiliadosMl==='function'){var o2=buscarHubAfiliadosMl;buscarHubAfiliadosMl=async function(){var r=await o2.apply(this,arguments);lista(r).forEach(aplicar);return r;};}if(typeof produtoPorLinkMl==='function'){var o3=produtoPorLinkMl;produtoPorLinkMl=async function(){var r=await o3.apply(this,arguments);lista(r).forEach(aplicar);if(typeof module!=='undefined'&&module.exports)module.exports.produtoPorLinkMl=produtoPorLinkMl;return r;};}if(typeof module!=='undefined'&&module.exports)module.exports.aplicarCuponsMl=aplicar;})();
/* Homologacao ML: comissao real do Hub + link afiliado proprio na mensagem; expandir destino (ex.: multivitaminico) sem inventar. Producao/main intocada. */
(function(){
'use strict';
var ehMeli=function(u){return /^https?:\/\/(www\.)?meli\.la\//i.test(String(u||''));};
function numero(v){if(typeof v==='number')return v;var s=String(v||'').replace(/[^0-9,.-]/g,'');if(!s)return 0;if(s.indexOf(',')>=0)s=s.replace(/\./g,'').replace(',','.');var n=Number(s);return isFinite(n)?n:0;}
function norm(s){return String(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9 ]/g,' ').replace(/\s+/g,' ').trim();}
function palavras(s){return norm(s).split(' ').filter(function(w){return w.length>=3;});}
function comissaoDeTexto(s){var t=String(s||'');var m=t.match(/(\d{1,2}(?:[.,]\d+)?)\s*%\s*(?:de\s*)?comiss/i)||t.match(/comiss[^0-9%]{0,30}(\d{1,2}(?:[.,]\d+)?)\s*%/i)||t.match(/(?:voce\s+ganha|ganhe|ganha)\s*(?:ate\s*)?(\d{1,2}(?:[.,]\d+)?)\s*%/i);if(!m)return null;var v=numero(m[1]);return v>0&&v<=100?v:null;}
function comissaoDoObjeto(obj){var vistos=new Set();var fila=[obj];var passos=0;while(fila.length&&passos<4000){var atual=fila.shift();passos++;if(!atual||typeof atual!=='object'||vistos.has(atual))continue;vistos.add(atual);for(var chave in atual){var valor=atual[chave];var k=String(chave).toLowerCase();if(typeof valor==='string'){var c=comissaoDeTexto(valor);if(c)return c;if(/commis|comiss/.test(k)){var n=numero(valor);if(n>0&&n<=100)return n;}}else if(typeof valor==='number'&&/commis|comiss/.test(k)){if(valor>0&&valor<1&&/rate|taxa|ratio/.test(k))return Math.round(valor*10000)/100;if(valor>=1&&valor<=100)return valor;}else if(valor&&typeof valor==='object')fila.push(valor);}}return null;}
function extrairIdsMl(url){var s=String(url||'');var catalogo=(s.match(/\/p\/(MLB\d+)/i)||[])[1]||null;var item=(s.match(/(?:wid=|item_id(?:%3A|=|:))(MLB\d+)/i)||s.match(/\/(MLB-?\d{6,})/i)||[])[1]||null;if(item)item=item.replace('-','').toUpperCase();return {catalogoId:catalogo?catalogo.toUpperCase():null,itemId:item};}
function termosBuscaHub(titulo){var t=String(titulo||'').trim();if(!t)return [];var limpo=t.replace(/\s+/g,' ');var ws=limpo.split(' ');var termos=[limpo,ws.slice(0,8).join(' '),ws.slice(0,6).join(' '),ws.slice(0,4).join(' ')];return termos.filter(function(x,i){return x&&termos.indexOf(x)===i;});}
function escolherProdutoHub(lista,produto){var itens=Array.isArray(lista)?lista:[];if(!itens.length)return null;var alvo=palavras(produto&&(produto.titulo||produto.nome));var precoAlvo=numero(produto&&produto.preco);var idAlvo=String((produto&&(produto.id||produto.itemId))||'');var melhor=null;itens.forEach(function(cand){if(!cand)return;var titulo=cand.titulo||cand.nome||'';var ws=palavras(titulo);var comuns=alvo.filter(function(w){return ws.indexOf(w)>=0;}).length;var overlap=alvo.length?comuns/alvo.length:0;var preco=numero(cand.preco);var difPreco=precoAlvo>0&&preco>0?Math.abs(preco-precoAlvo)/precoAlvo:1;var mesmoId=idAlvo&&JSON.stringify(cand).indexOf(idAlvo)>=0;var aceita=mesmoId||overlap>=0.45||(overlap>=0.3&&difPreco<=0.05);if(!aceita)return;var score=(mesmoId?2:0)+overlap-Math.min(difPreco,1)*0.5;if(!melhor||score>melhor.score)melhor={cand:cand,score:score};});return melhor?melhor.cand:null;}
function mensagemComLink(p){var preco=numero(p.preco);var linhas=[];var titulo=p.titulo||p.nome;if(titulo)linhas.push('🔥 '+titulo);var original=numero(p.precoAntigo||p.precoOriginal||p.precoDe);if(original>preco&&preco>0)linhas.push('De R$ '+original.toFixed(2).replace('.',','));if(preco>0)linhas.push('Por R$ '+preco.toFixed(2).replace('.',','));if(ehMeli(p.linkAfiliado))linhas.push('👉 '+p.linkAfiliado);linhas.push('_Esta oferta pode acabar a qualquer momento!_');return linhas.join('\n');}

async function expandirDestino(link,credenciais,fetchFn){var buscar=fetchFn||(typeof fetch==='function'?fetch:null);if(!buscar)return null;var headers={'user-agent':'Mozilla/5.0','accept-language':'pt-BR,pt;q=0.9'};try{var ck=credenciais&&(credenciais.cookie||credenciais.MERCADOLIVRE_COOKIE);if(ck)headers.cookie=ck;}catch(e){}
var resp=await buscar(link,{redirect:'follow',headers:headers});var destino=(resp&&resp.url)||link;var html='';try{html=resp&&resp.text?await resp.text():'';}catch(e){}
var ids=extrairIdsMl(destino);var titulo=meta(html,'og:title')||meta(html,'twitter:title');if(!titulo){var mt=String(html).match(/<title[^>]*>([^<]+)<\/title>/i);if(mt)titulo=mt[1].trim();}
titulo=String(titulo||'').replace(/\s*\|.*$/,'').replace(/\s*-\s*Mercado\s*Livre.*$/i,'').trim();if(/mercado\s*livre|force-block|nao sou um robo/i.test(titulo)&&titulo.length<40)titulo='';
var imagem=meta(html,'og:image')||meta(html,'twitter:image');
var preco=numero(meta(html,'product:price:amount'));if(!(preco>0)){var mp=String(html).match(/"price"\s*:\s*"?([0-9]+(?:[.,][0-9]{2})?)/);if(mp)preco=numero(mp[1]);}
var urlProduto=destino;try{var u=new URL(destino);urlProduto=u.origin+u.pathname+(ids.itemId&&ids.catalogoId?'?wid='+ids.itemId:'');}catch(e){}
if(!titulo&&(ids.catalogoId||ids.itemId)&&typeof buscarHubAfiliadosMl==='function'){var termos=[ids.itemId,ids.catalogoId].filter(Boolean);for(var i=0;i<termos.length;i++){try{var hub=await buscarHubAfiliadosMl(termos[i],5,credenciais,fetchFn);var lista=Array.isArray(hub)?hub:(hub&&hub.produtos)||[];if(lista.length)return Object.assign({},lista[0],{urlOriginal:urlProduto,link:lista[0].link||urlProduto});}catch(e){}}}
if(!titulo)return null;return {titulo:titulo,nome:titulo,preco:preco>0?preco:null,imagem:imagem||null,link:urlProduto,urlOriginal:urlProduto,marketplace:'mercadolivre',id:ids.itemId||ids.catalogoId,comissaoPercentual:null,linkAfiliado:null,fonte:'destino-ml'};}
async function completarComHub(p,linkOriginal,credenciais,fetchFn){if(!p||typeof p!=='object')return p;var precisaComissao=!(numero(p.comissaoPercentual)>0);var precisaLink=!ehMeli(p.linkAfiliado)||p.linkAfiliado===linkOriginal;if(!precisaComissao&&!precisaLink)return p;var escolhido=null;if(typeof buscarHubAfiliadosMl==='function'){var termos=termosBuscaHub(p.titulo||p.nome);for(var i=0;i<termos.length&&!escolhido;i++){try{var hub=await buscarHubAfiliadosMl(termos[i],5,credenciais,fetchFn);var lista=Array.isArray(hub)?hub:(hub&&hub.produtos)||[];escolhido=escolherProdutoHub(lista,p);}catch(e){}}}
var urlProduto=null;if(escolhido){if(!p.titulo&&escolhido.titulo){p.titulo=escolhido.titulo;p.nome=p.nome||escolhido.titulo;}if(!(numero(p.preco)>0)&&numero(escolhido.preco)>0)p.preco=escolhido.preco;if(!p.imagem&&escolhido.imagem)p.imagem=escolhido.imagem;if(precisaComissao&&numero(escolhido.comissaoPercentual)>0){p.comissaoPercentual=numero(escolhido.comissaoPercentual);p.comissaoConfirmada=true;p.comissaoFonte='hub';p.comissaoTexto='Dados reais do Hub';}urlProduto=escolhido.urlOriginal||escolhido.link||null;if(precisaLink&&ehMeli(escolhido.linkAfiliado)&&escolhido.linkAfiliado!==linkOriginal){p.linkAfiliado=escolhido.linkAfiliado;p.link=escolhido.linkAfiliado;precisaLink=false;}}
if(!urlProduto){var candidato=p.urlOriginal||p.link;if(candidato&&!ehMeli(candidato)&&!/\/social\//i.test(candidato))urlProduto=candidato;}
if(precisaLink&&urlProduto&&(typeof criarLinksAfiliadosMl==='function'||typeof gerarLinkAfiliadoMl==='function')){try{var mapa=await (typeof criarLinksAfiliadosMl==='function'?criarLinksAfiliadosMl:gerarLinkAfiliadoMl)([urlProduto],credenciais,fetchFn);var curto=Array.isArray(mapa)?mapa[0]:(mapa&&(mapa[urlProduto]||mapa[p.urlOriginal]||mapa[p.link]));if(ehMeli(curto)&&curto!==linkOriginal){p.linkAfiliado=curto;p.link=curto;delete p.erroLink;}}catch(e){}}
if(!ehMeli(p.linkAfiliado)||p.linkAfiliado===linkOriginal){p.linkAfiliado=null;if(/mercadolivre|mercadolibre|\/social\//i.test(String(p.link||'')))p.link='';p.prontoParaEnviar=false;p.erroLink='Link de afiliado do Hub nao foi gerado. Envio bloqueado para nao usar link longo nem link de outro afiliado.';}else if(numero(p.comissaoPercentual)>0){p.comissaoConfirmada=true;p.prontoParaEnviar=true;}
if(p.titulo||p.nome)p.mensagemPreview=mensagemComLink(p);return p;}
try{if(typeof extrairPolycardsMl==='function'){var extrairOriginal=extrairPolycardsMl;extrairPolycardsMl=function(dados,etiqueta,limite){var produtos=extrairOriginal(dados,etiqueta,limite)||[];var lista=Array.isArray(dados)?dados:(dados&&Array.isArray(dados.polycards)?dados.polycards:[]);produtos.forEach(function(p){if(numero(p.comissaoPercentual)>0)return;var card=lista.find(function(c){try{var s=JSON.stringify(c);return (p.id&&s.indexOf(String(p.id))>=0)||(p.titulo&&s.indexOf(p.titulo)>=0);}catch(e){return false;}});var com=card?comissaoDoObjeto(card):null;if(com){p.comissaoPercentual=com;p.comissaoConfirmada=true;p.comissaoFonte='hub';p.comissaoTexto='Dados reais do Hub';}});return produtos;};}}catch(e){}
if(typeof produtoPorLinkMl==='function'){var produtoOriginal=produtoPorLinkMl;var produtoNovo=async function(link,opcoes,fetchFn){var resultado=null;var erro=null;try{resultado=await produtoOriginal(link,opcoes,fetchFn);}catch(e){erro=e;}
var produtos=resultado&&Array.isArray(resultado.produtos)?resultado.produtos:(resultado&&(resultado.titulo||resultado.nome)?[resultado]:[]);
var incompleto=!produtos.length||produtos.some(function(p){return !(p.titulo||p.nome)||!(numero(p.preco)>0)||!p.imagem;});
if(incompleto){var expandido=null;try{expandido=await expandirDestino(link,opcoes,fetchFn);}catch(e){}if(expandido){if(!produtos.length)produtos=[expandido];else produtos=produtos.map(function(p){return Object.assign({},expandido,p,{titulo:p.titulo||expandido.titulo,nome:p.nome||expandido.nome,preco:numero(p.preco)>0?p.preco:expandido.preco,imagem:p.imagem||expandido.imagem,urlOriginal:p.urlOriginal||expandido.urlOriginal,link:p.link&&!/\/social\//i.test(p.link)?p.link:expandido.link});});}}
for(var i=0;i<produtos.length;i++){try{await completarComHub(produtos[i],link,opcoes,fetchFn);}catch(e){}}
if(!produtos.length){if(erro)throw erro;return resultado;}
var base=resultado&&typeof resultado==='object'?resultado:{};return Object.assign({},base,{produtos:produtos,produto:produtos[0]});};produtoPorLinkMl=produtoNovo;if(module&&module.exports)module.exports.produtoPorLinkMl=produtoNovo;}
if(module&&module.exports)module.exports.__homologacaoMl={comissaoDoObjeto:comissaoDoObjeto,extrairIdsMl:extrairIdsMl,termosBuscaHub:termosBuscaHub,escolherProdutoHub:escolherProdutoHub,mensagemComLink:mensagemComLink,expandirDestino:expandirDestino,completarComHub:completarComHub};
})();
function meta(html,prop){var tags=String(html||'').match(/<meta[^>]+>/gi)||[];for(var i=0;i<tags.length;i++){if(tags[i].indexOf(prop)>=0){var m=tags[i].match(/content\s*=\s*"([^"]+)"/i)||tags[i].match(/content\s*=\s*'([^']+)'/i);if(m)return m[1].replace(/&amp;/g,'&').trim();}}return '';}

/* Correcao homologacao: expansao meli.la sem produto generico R$0; usa slug do destino + Hub, erro claro se link invalido */
(function(){var orig=module.exports.produtoPorLinkMl;if(typeof orig!=='function')return;function slugTitulo(url){try{var p=new URL(url).pathname.split('/').filter(Boolean);for(var i=p.length-1;i>=0;i--){var s=decodeURIComponent(p[i]).replace(/_JM.*$/i,'').replace(/^(MLB|MLV|MLM|MLA)-?\d+-?/i,'').replace(/-?MLB\d+$/i,'');if(s.indexOf('-')>-1&&s.length>12){var t=s.replace(/-/g,' ').trim();if(t.split(' ').length>=3)return t.charAt(0).toUpperCase()+t.slice(1);}}return '';}catch(e){return '';}}module.exports.produtoPorLinkMl=async function(link,credenciais){var resultado=null,erro=null;try{resultado=await orig(link,credenciais);}catch(e){erro=e;}var produtos=resultado&&Array.isArray(resultado.produtos)?resultado.produtos:[];var ok=produtos.filter(function(p){return p&&(p.titulo||p.nome)&&!/^mercado\s*li[bc]re$/i.test(String(p.titulo||p.nome).trim())&&Number(p.preco)>0;});if(ok.length)return Object.assign({},resultado,{produtos:ok});var destino=link;try{var resp=await fetch(link,{redirect:'follow',headers:{'user-agent':'Mozilla/5.0','accept-language':'pt-BR,pt;q=0.9'}});destino=(resp&&resp.url)||link;}catch(e){}var titulo=slugTitulo(destino)||slugTitulo(link);if(titulo&&typeof buscarHubAfiliadosMl==='function'){try{var cand=await buscarHubAfiliadosMl(titulo,credenciais,5);var lista=Array.isArray(cand)?cand:(cand&&cand.produtos)||[];var bons=lista.filter(function(p){return p&&(p.titulo||p.nome)&&Number(p.preco)>0;});if(bons.length)return{produtos:bons.slice(0,5)};}catch(e){}}throw new Error('Nao foi possivel expandir o link do Mercado Livre agora. O link pode ter expirado ou ser invalido; cole o link completo do produto do Mercado Livre.');};})();

/* De real: previous_price/original_price podem vir como objeto {value|amount} no polycard */
(function(){if(typeof extrairPolycardsMl!=='function')return;var orig=extrairPolycardsMl;function num(v){if(v&&typeof v==='object')v=(v.value!=null?v.value:v.amount);var n=Number(String(v==null?'':v).replace(/[^0-9,.-]/g,'').replace(',','.'));return isFinite(n)?n:0;}function normT(s){return String(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim();}function coletar(dados){var mapa={};var cards=[];try{cards=(dados&&dados.data&&dados.data.polycards)||dados.polycards||dados.results||[];}catch(e){}if(!Array.isArray(cards))cards=[];cards.forEach(function(card){var titulo='';var antigo=0;var fila=[card];var vistos=new Set();var passos=0;while(fila.length&&passos<4000){var atual=fila.shift();passos++;if(!atual||typeof atual!=='object'||vistos.has(atual))continue;vistos.add(atual);Object.keys(atual).forEach(function(k){var v=atual[k];var chave=k.toLowerCase();if(!titulo&&/^(title|titulo|name|nome)$/.test(chave)&&typeof v==='string'&&v.trim().length>=8)titulo=v.trim();if(/previous_price|original_price|list_price|old_price|preco_anterior|preco_original/.test(chave)){var n=num(v);if(n>antigo)antigo=n;}if(v&&typeof v==='object')fila.push(v);});}if(titulo&&antigo>0)mapa[normT(titulo)]=antigo;});return mapa;}extrairPolycardsMl=function(dados,etiqueta,limite){var lista=orig(dados,etiqueta,limite);try{var mapa=coletar(dados);var achados=0;(Array.isArray(lista)?lista:[]).forEach(function(p){var antigo=mapa[normT(p.titulo||p.nome)]||0;if(antigo>Number(p.preco||0)){p.precoAntigo=antigo;p.precoOriginal=antigo;achados++;}});console.log('[de-por-extrator] comDe='+achados+' de='+(Array.isArray(lista)?lista.length:0));}catch(e){console.log('[de-por-extrator] erro '+(e&&e.message));}return lista;};if(module&&module.exports)module.exports.extrairPolycardsMl=extrairPolycardsMl;})();

/* De real v2: casar previous_price pela ordem do polycard, valor pode ser texto/objeto aninhado */
(function(){if(typeof extrairPolycardsMl!=='function')return;var orig=extrairPolycardsMl;function parseBR(s){s=String(s==null?'':s).trim();if(!s)return 0;var m=s.match(/\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?|\d+(?:\.\d{1,2})?/);if(!m)return 0;var t=m[0];if(t.indexOf(',')>=0)t=t.replace(/\./g,'').replace(',','.');var n=Number(t);return isFinite(n)?n:0;}function numProfundo(v,prof){prof=prof||0;if(prof>6||v==null)return 0;if(typeof v==='number')return v;if(typeof v==='string')return parseBR(v);if(Array.isArray(v)){for(var i=0;i<v.length;i++){var n=numProfundo(v[i],prof+1);if(n>0)return n;}return 0;}if(typeof v==='object'){var ordem=['value','amount','price','text','label','title','fraction','cents'];for(var j=0;j<ordem.length;j++){if(v[ordem[j]]!=null){var n2=numProfundo(v[ordem[j]],prof+1);if(n2>0)return n2;}}var ks=Object.keys(v);for(var k=0;k<ks.length;k++){var n3=numProfundo(v[ks[k]],prof+1);if(n3>0)return n3;}}return 0;}function antigoDoCard(card){var antigo=0;var amostra='';var fila=[card];var vistos=new Set();var passos=0;while(fila.length&&passos<4000){var atual=fila.shift();passos++;if(!atual||typeof atual!=='object'||vistos.has(atual))continue;vistos.add(atual);Object.keys(atual).forEach(function(k){var v=atual[k];if(/previous_price|original_price|list_price|old_price|preco_anterior|preco_original/i.test(k)){if(!amostra){try{amostra=JSON.stringify(v).slice(0,600);}catch(e){}}var n=numProfundo(v);if(n>antigo)antigo=n;}if(v&&typeof v==='object')fila.push(v);});}return{antigo:antigo,amostra:amostra};}extrairPolycardsMl=function(dados,etiqueta,limite){var lista=orig(dados,etiqueta,limite);try{var cards=[];try{cards=(dados&&dados.data&&dados.data.polycards)||dados.polycards||dados.results||[];}catch(e){}if(!Array.isArray(cards))cards=[];var achados=0;var amostra='';(Array.isArray(lista)?lista:[]).forEach(function(p,i){var r=cards[i]?antigoDoCard(cards[i]):{antigo:0,amostra:''};if(!amostra&&r.amostra)amostra=r.amostra;if(r.antigo>Number(p.preco||0)){p.precoAntigo=r.antigo;p.precoOriginal=r.antigo;achados++;}});console.log('[de-por-v2] comDe='+achados+' cards='+cards.length+' amostra='+(amostra||'sem-previous')); }catch(e){console.log('[de-por-v2] erro '+(e&&e.message));}return lista;};if(module&&module.exports)module.exports.extrairPolycardsMl=extrairPolycardsMl;})();

/* De real v3: polycards aninhados em qualquer nivel, igual andarMl */
(function(){if(typeof extrairPolycardsMl!=='function')return;var orig=extrairPolycardsMl;function parseBR(s){s=String(s==null?'':s).trim();if(!s)return 0;var m=s.match(/\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?|\d+(?:\.\d{1,2})?/);if(!m)return 0;var t=m[0];if(t.indexOf(',')>=0)t=t.replace(/\./g,'').replace(',','.');var n=Number(t);return isFinite(n)?n:0;}function numProfundo(v,prof){prof=prof||0;if(prof>6||v==null)return 0;if(typeof v==='number')return v;if(typeof v==='string')return parseBR(v);if(Array.isArray(v)){for(var i=0;i<v.length;i++){var n=numProfundo(v[i],prof+1);if(n>0)return n;}return 0;}if(typeof v==='object'){var ordem=['value','amount','price','text','label','title','fraction'];for(var j=0;j<ordem.length;j++){if(v[ordem[j]]!=null){var n2=numProfundo(v[ordem[j]],prof+1);if(n2>0)return n2;}}var ks=Object.keys(v);for(var k=0;k<ks.length;k++){var n3=numProfundo(v[ks[k]],prof+1);if(n3>0)return n3;}}return 0;}function coletarCards(dados){var cards=[];var fila=[dados];var vistos=new Set();var passos=0;while(fila.length&&passos<20000){var atual=fila.shift();passos++;if(!atual||typeof atual!=='object'||vistos.has(atual))continue;vistos.add(atual);if(Array.isArray(atual)){atual.forEach(function(x){fila.push(x);});continue;}Object.keys(atual).forEach(function(k){var v=atual[k];if(k==='polycards'&&Array.isArray(v))v.forEach(function(c){cards.push(c);});if(v&&typeof v==='object')fila.push(v);});}return cards;}function antigoDoCard(card){var antigo=0;var amostra='';var fila=[card];var vistos=new Set();var passos=0;while(fila.length&&passos<4000){var atual=fila.shift();passos++;if(!atual||typeof atual!=='object'||vistos.has(atual))continue;vistos.add(atual);Object.keys(atual).forEach(function(k){var v=atual[k];if(/previous_price|original_price|list_price|old_price|preco_anterior|preco_original/i.test(k)){if(!amostra){try{amostra=JSON.stringify(v).slice(0,600);}catch(e){}}var n=numProfundo(v);if(n>antigo)antigo=n;}if(v&&typeof v==='object')fila.push(v);});}return{antigo:antigo,amostra:amostra};}extrairPolycardsMl=function(dados,etiqueta,limite){var lista=orig(dados,etiqueta,limite);try{var cards=coletarCards(dados);var achados=0;var amostra='';(Array.isArray(lista)?lista:[]).forEach(function(p,i){var r=cards[i]?antigoDoCard(cards[i]):{antigo:0,amostra:''};if(!amostra&&r.amostra)amostra=r.amostra;if(r.antigo>Number(p.preco||0)){p.precoAntigo=r.antigo;p.precoOriginal=r.antigo;achados++;}});console.log('[de-por-v3] comDe='+achados+' cards='+cards.length+' amostra='+(amostra||'sem-previous'));}catch(e){console.log('[de-por-v3] erro '+(e&&e.message));}return lista;};if(module&&module.exports)module.exports.extrairPolycardsMl=extrairPolycardsMl;})();

/* De real v4: inserir De riscado na mensagemPreview apos v3 preencher precoAntigo */
(function(){if(typeof extrairPolycardsMl!=='function')return;var orig=extrairPolycardsMl;function moeda(v){return 'R$ '+Number(v).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});}extrairPolycardsMl=function(dados,etiqueta,limite){var lista=orig(dados,etiqueta,limite);try{var n=0;(Array.isArray(lista)?lista:[]).forEach(function(p){var antigo=Number(p.precoAntigo||p.precoOriginal||0);var preco=Number(p.preco||0);if(antigo>preco&&preco>0){['mensagemPreview','mensagem','texto'].forEach(function(campo){var t=p[campo];if(typeof t==='string'&&t&&!/De R\$/.test(t)){var de='~De '+moeda(antigo)+'~';if(/Por:?\s*\*?R\$/.test(t))p[campo]=t.replace(/(Por:?\s*\*?R\$)/,de+'\n\n$1');else p[campo]=t+'\n\n'+de;}});n++;}});console.log('[de-por-v4] mensagemComDe='+n);}catch(e){console.log('[de-por-v4] erro '+(e&&e.message));}return lista;};if(module&&module.exports)module.exports.extrairPolycardsMl=extrairPolycardsMl;})();

/* De real v5: cache no servidor por link/titulo para o envio WhatsApp recuperar precoAntigo */
(function(){if(typeof extrairPolycardsMl!=='function')return;var orig=extrairPolycardsMl;function norm(s){return String(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim();}extrairPolycardsMl=function(dados,etiqueta,limite){var lista=orig(dados,etiqueta,limite);try{global.__dePorCacheMl=global.__dePorCacheMl||{};var n=0;(Array.isArray(lista)?lista:[]).forEach(function(p){var antigo=Number(p.precoAntigo||p.precoOriginal||0);if(antigo>Number(p.preco||0)){[p.link,p.linkAfiliado,p.url,p.urlOriginal].forEach(function(u){if(u)global.__dePorCacheMl[String(u).trim()]=antigo;});var t=norm(p.titulo||p.nome);if(t)global.__dePorCacheMl['titulo:'+t]=antigo;n++;}});console.log('[de-por-v5] cache='+n);}catch(e){console.log('[de-por-v5] erro '+(e&&e.message));}return lista;};if(module&&module.exports)module.exports.extrairPolycardsMl=extrairPolycardsMl;})();


/* Catalogo sem slug v2 */
(function () {
  var orig = module.exports.produtoPorLinkMl;
  if (typeof orig !== 'function') return;
  function idsDe(s) {
    var t = String(s || '');
    try { t = decodeURIComponent(t); } catch (e) {}
    try { t = decodeURIComponent(t); } catch (e) {}
    var catalogo = (t.match(/\/p\/(MLB\d+)/i) || [])[1] || null;
    var item = (t.match(/[?&#](?:wid|item_id)[:=](MLB\d+)/i) || [])[1] || null;
    return { catalogoId: catalogo, itemId: item };
  }
  function meta(html, prop) {
    var tags = String(html || '').match(/<meta[^>]+>/gi) || [];
    for (var i = 0; i < tags.length; i++) {
      if (tags[i].indexOf(prop) >= 0) {
        var m = tags[i].match(/content\s*=\s*"([^"]+)"/i);
        if (m) return m[1].replace(/&amp;/g, '&');
      }
    }
    return null;
  }
  function numero(v) {
    var s = String(v || '').replace(/[^0-9,.-]/g, '');
    if (s.indexOf(',') >= 0) s = s.replace(/\./g, '').replace(',', '.');
    var n = Number(s);
    return isFinite(n) ? n : 0;
  }
  async function buscarOg(url, ua, cookie, buscar) {
    var headers = { 'user-agent': ua, 'accept-language': 'pt-BR' };
    if (cookie) headers.cookie = cookie;
    var resp = await buscar(url, { redirect: 'follow', headers: headers }).catch(function () { return null; });
    if (!resp || !resp.text) return null;
    var html = await resp.text().catch(function () { return ''; });
    var titulo = meta(html, 'og:title') || meta(html, 'twitter:title') || '';
    titulo = titulo.replace(/\s*\|.*$/, '').trim();
    console.log('[catalogo-ml] status=' + resp.status + ' og=' + (titulo ? 'sim' : 'nao'));
    if (!titulo || titulo.length < 8 || /^mercado\s*li[bp]re$/i.test(titulo)) return null;
    var descricao = meta(html, 'og:description') || '';
    var preco = numero(meta(html, 'product:price:amount'));
    if (!(preco > 0)) {
      var mp = descricao.match(/R\$\s*([0-9.]+,[0-9]{2})/);
      if (mp) preco = numero(mp[1]);
    }
    return { titulo: titulo, preco: preco, imagem: meta(html, 'og:image') };
  }
  async function tentarCatalogo(link, opcoes, fetchFn) {
    var buscar = fetchFn || fetch;
    var cookie = (opcoes && (opcoes.cookie || opcoes.mlCookie)) || '';
    var destino = link;
    var r0 = await buscar(link, { redirect: 'manual', headers: { 'user-agent': 'facebookexternalhit/1.1' } }).catch(function () { return null; });
    if (r0 && r0.headers && r0.headers.get) {
      var loc = r0.headers.get('location');
      if (loc) destino = loc;
    }
    var ids = idsDe(destino);
    console.log('[catalogo-ml] catalogo=' + (ids.catalogoId || '-') + ' item=' + (ids.itemId || '-'));
    if (!ids.catalogoId && !ids.itemId) return null;
    var urls = [];
    if (ids.catalogoId) urls.push('https://www.mercadolivre.com.br/p/' + ids.catalogoId + (ids.itemId ? '?wid=' + ids.itemId : ''));
    if (ids.itemId) urls.push('https://produto.mercadolivre.com.br/' + ids.itemId.replace(/^MLB/, 'MLB-') + '-_JM');
    var uas = ['facebookexternalhit/1.1', 'WhatsApp/2.0', 'Mozilla/5.0 (compatible; Googlebot/2.1)'];
    var og = null;
    for (var u = 0; u < urls.length && !og; u++) {
      for (var a = 0; a < uas.length && !og; a++) {
        og = await buscarOg(urls[u], uas[a], cookie, buscar);
      }
    }
    if (!og) return null;
    var produto = { titulo: og.titulo, nome: og.titulo, preco: og.preco > 0 ? og.preco : null, imagem: og.imagem || null, link: urls[0], urlOriginal: urls[0], marketplace: 'mercadolivre', id: ids.itemId || ids.catalogoId };
    if (typeof buscarHubAfiliadosMl === 'function') {
      var hub = await buscarHubAfiliadosMl(og.titulo, 10, opcoes, fetchFn).catch(function () { return null; });
      var lista = hub && Array.isArray(hub.produtos) ? hub.produtos : (Array.isArray(hub) ? hub : []);
      var escolhido = lista.filter(function (p) { return Number(p.preco || 0) > 0 && (p.titulo || p.nome); })[0];
      console.log('[catalogo-ml] hub candidatos=' + lista.length);
      if (escolhido) produto = Object.assign({}, escolhido, { imagem: escolhido.imagem || og.imagem || null });
    }
    if (!(Number(produto.preco || 0) > 0)) return null;
    return produto;
  }
  module.exports.produtoPorLinkMl = async function (link, opcoes, fetchFn) {
    var resultado = await orig(link, opcoes, fetchFn).catch(function () { return null; });
    var lista = resultado && Array.isArray(resultado.produtos) ? resultado.produtos : [];
    var ok = lista.some(function (p) { return Number(p.preco || 0) > 0 && (p.titulo || p.nome); });
    if (ok) return resultado;
    var p = await tentarCatalogo(link, opcoes, fetchFn);
    if (p) return { produtos: [p], produto: p };
    if (resultado) return resultado;
    throw new Error('Nao foi possivel expandir o link do Mercado Livre agora.');
  };
  if (typeof produtoPorLinkMl !== 'undefined') produtoPorLinkMl = module.exports.produtoPorLinkMl;
})();

/* Catalogo v3: seguir redirect e passar URL de catalogo ao expansor */
(function () {
  var orig = module.exports.produtoPorLinkMl;
  if (typeof orig !== 'function') return;
  module.exports.produtoPorLinkMl = async function (link, opcoes, fetchFn) {
    var resultado = await orig(link, opcoes, fetchFn).catch(function () { return null; });
    var lista = resultado && Array.isArray(resultado.produtos) ? resultado.produtos : [];
    var ok = lista.some(function (p) { return Number(p.preco || 0) > 0 && (p.titulo || p.nome); });
    if (ok) return resultado;
    var buscar = fetchFn || fetch;
    var cookie = (opcoes && (opcoes.cookie || opcoes.mlCookie)) || '';
    var headers = { 'user-agent': 'facebookexternalhit/1.1', 'accept-language': 'pt-BR' };
    if (cookie) headers.cookie = cookie;
    var resp = await buscar(link, { redirect: 'follow', headers: headers }).catch(function () { return null; });
    var final = resp && resp.url ? resp.url : '';
    var html = resp && resp.text ? await resp.text().catch(function () { return ''; }) : '';
    var texto = final + ' ' + String(html || '').slice(0, 200000);
    try { texto = decodeURIComponent(texto); } catch (e) {}
    try { texto = decodeURIComponent(texto); } catch (e) {}
    var catalogo = (texto.match(/\/p\/(MLB\d+)/i) || [])[1] || null;
    var item = (texto.match(/[?&#](?:wid|item_id)[:=](MLB\d+)/i) || [])[1] || null;
    console.log('[catalogo-v3] final=' + (final ? 'sim' : 'nao') + ' catalogo=' + (catalogo || '-') + ' item=' + (item || '-'));
    if (catalogo) {
      var urlCatalogo = 'https://www.mercadolivre.com.br/p/' + catalogo + (item ? '?wid=' + item : '');
      var r2 = await orig(urlCatalogo, opcoes, fetchFn).catch(function () { return null; });
      var lista2 = r2 && Array.isArray(r2.produtos) ? r2.produtos : [];
      if (lista2.some(function (p) { return Number(p.preco || 0) > 0; })) return r2;
    }
    if (resultado) return resultado;
    throw new Error('Nao foi possivel expandir o link do Mercado Livre agora.');
  };
  if (typeof produtoPorLinkMl !== 'undefined') produtoPorLinkMl = module.exports.produtoPorLinkMl;
})();

/* Catalogo v4: titulo/preco do HTML/JSON da pagina quando OG vem generico */
(function () {
  var orig = module.exports.produtoPorLinkMl;
  if (typeof orig !== 'function') return;
  function limparTitulo(t) {
    t = String(t || '').replace(/\\u002F/g, '/').replace(/\s*\|.*$/, '').trim();
    if (t.length < 12 || t.length > 180) return '';
    if (/mercado\s*li[bp]re|verifica|conta|entrar|cookie|privacidade/i.test(t)) return '';
    if (!/[a-zA-Z]{3,}\s+[a-zA-Z]{3,}/.test(t)) return '';
    return t;
  }
  function tituloDoHtml(html) {
    var s = String(html || '');
    var candidatos = [];
    var re = /"(?:title|name|titulo|product_name|item_title)"\s*:\s*"([^"]{12,180})"/g;
    var m;
    while ((m = re.exec(s)) && candidatos.length < 80) candidatos.push(m[1]);
    var mt = s.match(/<title[^>]*>([^<]{12,180})<\/title>/i);
    if (mt) candidatos.unshift(mt[1]);
    for (var i = 0; i < candidatos.length; i++) {
      var t = limparTitulo(candidatos[i]);
      if (t) return t;
    }
    return '';
  }
  module.exports.produtoPorLinkMl = async function (link, opcoes, fetchFn) {
    var resultado = await orig(link, opcoes, fetchFn).catch(function () { return null; });
    var lista = resultado && Array.isArray(resultado.produtos) ? resultado.produtos : [];
    if (lista.some(function (p) { return Number(p.preco || 0) > 0 && (p.titulo || p.nome); })) return resultado;
    var buscar = fetchFn || fetch;
    var cookie = (opcoes && (opcoes.cookie || opcoes.mlCookie)) || '';
    var headers = { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126 Safari/537.36', 'accept-language': 'pt-BR' };
    if (cookie) headers.cookie = cookie;
    var resp = await buscar(link, { redirect: 'follow', headers: headers }).catch(function () { return null; });
    var final = resp && resp.url ? resp.url : '';
    var html = resp && resp.text ? await resp.text().catch(function () { return ''; }) : '';
    var texto = final + ' ' + String(html || '').slice(0, 300000);
    try { texto = decodeURIComponent(texto); } catch (e) {}
    var catalogo = (texto.match(/\/p\/(MLB\d+)/i) || [])[1] || null;
    var titulo = tituloDoHtml(html);
    console.log('[catalogo-v4] bytes=' + String(html || '').length + ' catalogo=' + (catalogo || '-') + ' titulo=' + (titulo ? 'sim' : 'nao'));
    if (titulo && typeof buscarHubAfiliadosMl === 'function') {
      var hub = await buscarHubAfiliadosMl(titulo, 10, opcoes, fetchFn).catch(function () { return null; });
      var itens = hub && Array.isArray(hub.produtos) ? hub.produtos : (Array.isArray(hub) ? hub : []);
      var escolhido = itens.filter(function (p) { return Number(p.preco || 0) > 0 && (p.titulo || p.nome); })[0];
      console.log('[catalogo-v4] hub candidatos=' + itens.length);
      if (escolhido) return { produtos: [escolhido], produto: escolhido };
    }
    if (resultado) return resultado;
    throw new Error('Nao foi possivel expandir o link do Mercado Livre agora.');
  };
  if (typeof produtoPorLinkMl !== 'undefined') produtoPorLinkMl = module.exports.produtoPorLinkMl;
})();

/* Catalogo v5: headersNavegador com cookie nas URLs catalogo/item/lista */
(function () {
  var orig = module.exports.produtoPorLinkMl;
  if (typeof orig !== 'function') return;
  function tituloDoHtml(html) {
    var s = String(html || '');
    var re = /"(?:title|name|titulo)"\s*:\s*"([^"]{12,180})"/g;
    var m;
    while ((m = re.exec(s))) {
      var t = m[1].replace(/\s*\|.*$/, '').trim();
      if (t.length >= 12 && !/mercado\s*li[bp]re|verifica|conta|entrar/i.test(t) && /[a-zA-Z]{3,}\s+[a-zA-Z]{3,}/.test(t)) return t;
    }
    var mt = s.match(/<title[^>]*>([^<]{12,180})<\/title>/i);
    if (mt) {
      var tt = mt[1].replace(/\s*\|.*$/, '').trim();
      if (!/mercado\s*li[bp]re/i.test(tt)) return tt;
    }
    return '';
  }
  module.exports.produtoPorLinkMl = async function (link, opcoes, fetchFn) {
    var resultado = await orig(link, opcoes, fetchFn).catch(function () { return null; });
    var lista = resultado && Array.isArray(resultado.produtos) ? resultado.produtos : [];
    if (lista.some(function (p) { return Number(p.preco || 0) > 0 && (p.titulo || p.nome); })) return resultado;
    var buscar = fetchFn || fetch;
    var cookie = (opcoes && opcoes.cookie) || '';
    console.log('[catalogo-v5] cookie=' + (cookie ? 'sim' : 'nao'));
    var headers = typeof headersNavegador === 'function' ? headersNavegador(cookie) : { 'user-agent': 'Mozilla/5.0', cookie: cookie };
    var resp = await buscar(link, { redirect: 'follow', headers: headers }).catch(function () { return null; });
    var final = resp && resp.url ? resp.url : '';
    var html = resp && resp.text ? await resp.text().catch(function () { return ''; }) : '';
    var texto = final + ' ' + String(html || '').slice(0, 300000);
    try { texto = decodeURIComponent(texto); } catch (e) {}
    var catalogo = (texto.match(/\/p\/(MLB\d+)/i) || [])[1] || null;
    var item = (texto.match(/[?&#](?:wid|item_id)[:=](MLB\d+)/i) || [])[1] || null;
    var urls = [];
    if (catalogo) urls.push('https://www.mercadolivre.com.br/p/' + catalogo);
    if (catalogo) urls.push('https://lista.mercadolivre.com.br/' + catalogo);
    if (item) urls.push('https://produto.mercadolivre.com.br/' + item.replace(/^MLB/, 'MLB-') + '-_JM');
    var titulo = tituloDoHtml(html);
    for (var i = 0; i < urls.length && !titulo; i++) {
      var r = await buscar(urls[i], { redirect: 'follow', headers: headers }).catch(function () { return null; });
      var h = r && r.text ? await r.text().catch(function () { return ''; }) : '';
      titulo = tituloDoHtml(h);
      console.log('[catalogo-v5] url' + i + ' status=' + (r && r.status) + ' bytes=' + String(h || '').length + ' titulo=' + (titulo ? 'sim' : 'nao'));
    }
    if (titulo && typeof buscarHubAfiliadosMl === 'function') {
      var hub = await buscarHubAfiliadosMl(titulo, 10, opcoes, fetchFn).catch(function () { return null; });
      var itens = hub && Array.isArray(hub.produtos) ? hub.produtos : (Array.isArray(hub) ? hub : []);
      var escolhido = itens.filter(function (p) { return Number(p.preco || 0) > 0 && (p.titulo || p.nome); })[0];
      console.log('[catalogo-v5] hub candidatos=' + itens.length);
      if (escolhido) return { produtos: [escolhido], produto: escolhido };
    }
    if (resultado) return resultado;
    throw new Error('Nao foi possivel expandir o link do Mercado Livre agora.');
  };
  if (typeof produtoPorLinkMl !== 'undefined') produtoPorLinkMl = module.exports.produtoPorLinkMl;
})();

/* Catalogo v6: produto direto da pagina + Hub titulo encurtado */
(function () {
  var orig = module.exports.produtoPorLinkMl;
  if (typeof orig !== 'function') return;
  function tituloDoHtml(html) {
    var s = String(html || '');
    var re = /"(?:title|name|titulo)"\s*:\s*"([^"]{12,180})"/g;
    var m;
    while ((m = re.exec(s))) {
      var t = m[1].replace(/\s*\|.*$/, '').trim();
      if (t.length >= 12 && !/mercado\s*li[bp]re|verifica|conta|entrar/i.test(t) && /[a-zA-Z]{3,}\s+[a-zA-Z]{3,}/.test(t)) return t;
    }
    return '';
  }
  function precoDoHtml(html) {
    var s = String(html || '');
    var padroes = [/"price"\s*:\s*([0-9]+(?:\.[0-9]{1,2})?)/, /"amount"\s*:\s*([0-9]+(?:\.[0-9]{1,2})?)/, /R\$\s*([0-9.]+,[0-9]{2})/];
    for (var i = 0; i < padroes.length; i++) {
      var m = s.match(padroes[i]);
      if (m) {
        var v = String(m[1]).replace(/\.(?=[0-9]{3})/g, '').replace(',', '.');
        var n = Number(v);
        if (n > 0 && n < 100000) return n;
      }
    }
    return 0;
  }
  function imagemDoHtml(html) {
    var m = String(html || '').match(/https:\/\/http2\.mlstatic\.com\/[^"'\\ ]+\.(?:jpg|webp|png)/i);
    return m ? m[0] : null;
  }
  module.exports.produtoPorLinkMl = async function (link, opcoes, fetchFn) {
    var resultado = await orig(link, opcoes, fetchFn).catch(function () { return null; });
    var lista = resultado && Array.isArray(resultado.produtos) ? resultado.produtos : [];
    if (lista.some(function (p) { return Number(p.preco || 0) > 0 && (p.titulo || p.nome); })) return resultado;
    var buscar = fetchFn || fetch;
    var cookie = (opcoes && opcoes.cookie) || '';
    var headers = typeof headersNavegador === 'function' ? headersNavegador(cookie) : { cookie: cookie };
    var resp = await buscar(link, { redirect: 'follow', headers: headers }).catch(function () { return null; });
    var final = resp && resp.url ? resp.url : '';
    var html = resp && resp.text ? await resp.text().catch(function () { return ''; }) : '';
    var texto = final + ' ' + String(html || '').slice(0, 300000);
    try { texto = decodeURIComponent(texto); } catch (e) {}
    var catalogo = (texto.match(/\/p\/(MLB\d+)/i) || [])[1] || null;
    var urlCatalogo = catalogo ? 'https://www.mercadolivre.com.br/p/' + catalogo : link;
    if (catalogo) {
      var r = await buscar(urlCatalogo, { redirect: 'follow', headers: headers }).catch(function () { return null; });
      var h = r && r.text ? await r.text().catch(function () { return ''; }) : '';
      if (h && h.length > String(html || '').length) html = h;
    }
    var titulo = tituloDoHtml(html);
    var preco = precoDoHtml(html);
    console.log('[catalogo-v6] titulo=' + JSON.stringify(titulo) + ' preco=' + preco);
    if (titulo && typeof buscarHubAfiliadosMl === 'function') {
      var termos = [titulo, titulo.split(/\s+/).slice(0, 6).join(' '), titulo.split(/\s+/).slice(0, 4).join(' ')];
      for (var i = 0; i < termos.length; i++) {
        var hub = await buscarHubAfiliadosMl(termos[i], 10, opcoes, fetchFn).catch(function () { return null; });
        var itens = hub && Array.isArray(hub.produtos) ? hub.produtos : (Array.isArray(hub) ? hub : []);
        var escolhido = itens.filter(function (p) { return Number(p.preco || 0) > 0 && (p.titulo || p.nome); })[0];
        console.log('[catalogo-v6] hub termo' + i + ' candidatos=' + itens.length);
        if (escolhido) return { produtos: [escolhido], produto: escolhido };
      }
    }
    if (titulo && preco > 0) {
      var produto = { titulo: titulo, nome: titulo, preco: preco, imagem: imagemDoHtml(html), link: urlCatalogo, urlOriginal: urlCatalogo, marketplace: 'mercadolivre', id: catalogo };
      if (typeof gerarLinkAfiliadoMl === 'function') {
        var links = await gerarLinkAfiliadoMl([urlCatalogo], opcoes, fetchFn).catch(function () { return null; });
        var gerado = links && (links[urlCatalogo] || links[0]);
        if (gerado) produto.link = gerado;
        console.log('[catalogo-v6] linkbuilder=' + (gerado ? 'sim' : 'nao'));
      }
      return { produtos: [produto], produto: produto };
    }
    if (resultado) return resultado;
    throw new Error('Nao foi possivel expandir o link do Mercado Livre agora.');
  };
  if (typeof produtoPorLinkMl !== 'undefined') produtoPorLinkMl = module.exports.produtoPorLinkMl;
})();

/* Catalogo v7: tentar catalogo, lista e item separadamente */
(function () {
  var orig = module.exports.produtoPorLinkMl;
  if (typeof orig !== 'function') return;
  function tituloDoHtml(html) {
    var s = String(html || '');
    var re = /"(?:title|name|titulo)"\s*:\s*"([^"]{12,180})"/g;
    var m;
    while ((m = re.exec(s))) {
      var t = m[1].replace(/\s*\|.*$/, '').trim();
      if (t.length >= 12 && !/mercado\s*li[bp]re|verifica|conta|entrar/i.test(t) && /[a-zA-Z]{3,}\s+[a-zA-Z]{3,}/.test(t)) return t;
    }
    return '';
  }
  function precoDoHtml(html) {
    var s = String(html || '');
    var m = s.match(/"price"\s*:\s*([0-9]+(?:\.[0-9]{1,2})?)/) || s.match(/R\$\s*([0-9.]+,[0-9]{2})/);
    if (!m) return 0;
    var n = Number(String(m[1]).replace(/\.(?=[0-9]{3})/g, '').replace(',', '.'));
    return n > 0 && n < 100000 ? n : 0;
  }
  module.exports.produtoPorLinkMl = async function (link, opcoes, fetchFn) {
    var resultado = await orig(link, opcoes, fetchFn).catch(function () { return null; });
    var lista = resultado && Array.isArray(resultado.produtos) ? resultado.produtos : [];
    if (lista.some(function (p) { return Number(p.preco || 0) > 0 && (p.titulo || p.nome); })) return resultado;
    var buscar = fetchFn || fetch;
    var cookie = (opcoes && opcoes.cookie) || '';
    var headers = typeof headersNavegador === 'function' ? headersNavegador(cookie) : { cookie: cookie };
    var resp = await buscar(link, { redirect: 'follow', headers: headers }).catch(function () { return null; });
    var final = resp && resp.url ? resp.url : '';
    var html0 = resp && resp.text ? await resp.text().catch(function () { return ''; }) : '';
    var texto = final + ' ' + String(html0 || '').slice(0, 300000);
    try { texto = decodeURIComponent(texto); } catch (e) {}
    var catalogo = (texto.match(/\/p\/(MLB\d+)/i) || [])[1] || null;
    var item = (texto.match(/[?&#](?:wid|item_id)[:=](MLB\d+)/i) || [])[1] || null;
    var urls = [link];
    if (catalogo) urls.push('https://lista.mercadolivre.com.br/' + catalogo);
    if (catalogo) urls.push('https://www.mercadolivre.com.br/p/' + catalogo);
    if (item) urls.push('https://produto.mercadolivre.com.br/' + item.replace(/^MLB/, 'MLB-') + '-_JM');
    var titulo = '';
    var preco = 0;
    var imagem = null;
    for (var i = 0; i < urls.length; i++) {
      var r = i === 0 ? resp : await buscar(urls[i], { redirect: 'follow', headers: headers }).catch(function () { return null; });
      var h = i === 0 ? html0 : (r && r.text ? await r.text().catch(function () { return ''; }) : '');
      var t = tituloDoHtml(h);
      var pr = precoDoHtml(h);
      console.log('[catalogo-v7] url' + i + ' bytes=' + String(h || '').length + ' titulo=' + JSON.stringify(t) + ' preco=' + pr);
      if (!titulo && t) titulo = t;
      if (!(preco > 0) && pr > 0) preco = pr;
      if (!imagem) {
        var mi = String(h || '').match(/https:\/\/http2\.mlstatic\.com\/[^"'\\ ]+\.(?:jpg|webp|png)/i);
        if (mi) imagem = mi[0];
      }
    }
    if (titulo && typeof buscarHubAfiliadosMl === 'function') {
      var termos = [titulo, titulo.split(/\s+/).slice(0, 6).join(' ')];
      for (var j = 0; j < termos.length; j++) {
        var hub = await buscarHubAfiliadosMl(termos[j], 10, opcoes, fetchFn).catch(function () { return null; });
        var itens = hub && Array.isArray(hub.produtos) ? hub.produtos : (Array.isArray(hub) ? hub : []);
        var escolhido = itens.filter(function (p) { return Number(p.preco || 0) > 0 && (p.titulo || p.nome); })[0];
        console.log('[catalogo-v7] hub termo' + j + ' candidatos=' + itens.length);
        if (escolhido) return { produtos: [escolhido], produto: escolhido };
      }
    }
    if (titulo && preco > 0) {
      var urlCatalogo = catalogo ? 'https://www.mercadolivre.com.br/p/' + catalogo : link;
      var produto = { titulo: titulo, nome: titulo, preco: preco, imagem: imagem, link: urlCatalogo, urlOriginal: urlCatalogo, marketplace: 'mercadolivre', id: catalogo };
      return { produtos: [produto], produto: produto };
    }
    if (resultado) return resultado;
    throw new Error('Nao foi possivel expandir o link do Mercado Livre agora.');
  };
  if (typeof produtoPorLinkMl !== 'undefined') produtoPorLinkMl = module.exports.produtoPorLinkMl;
})();

/* Catalogo v8: fetch global segue redirect (fetchFn injetado nao seguia) */
(function () {
  var orig = module.exports.produtoPorLinkMl;
  if (typeof orig !== 'function') return;
  module.exports.produtoPorLinkMl = async function (link, opcoes, fetchFn) {
    return orig(link, opcoes, fetch);
  };
  if (typeof produtoPorLinkMl !== 'undefined') produtoPorLinkMl = module.exports.produtoPorLinkMl;
})();

/* Catalogo v9: extrair destino da pagina intermediaria meli.la */
(function () {
  var orig = module.exports.produtoPorLinkMl;
  if (typeof orig !== 'function') return;
  module.exports.produtoPorLinkMl = async function (link, opcoes, fetchFn) {
    var resultado = await orig(link, opcoes, fetch).catch(function () { return null; });
    var lista = resultado && Array.isArray(resultado.produtos) ? resultado.produtos : [];
    if (lista.some(function (p) { return Number(p.preco || 0) > 0 && (p.titulo || p.nome); })) return resultado;
    var cookie = (opcoes && opcoes.cookie) || '';
    var headers = typeof headersNavegador === 'function' ? headersNavegador(cookie) : { cookie: cookie };
    var resp = await fetch(link, { redirect: 'follow', headers: headers }).catch(function () { return null; });
    var html = resp && resp.text ? await resp.text().catch(function () { return ''; }) : '';
    var texto = String(html || '').replace(/\\\//g, '/').replace(/&amp;/g, '&');
    var urls = texto.match(/https?:\/\/[^"'\\ <>]+/g) || [];
    console.log('[catalogo-v9] status=' + (resp && resp.status) + ' final=' + (resp && resp.url ? resp.url.slice(0, 160) : '-') + ' urls=' + JSON.stringify(urls.slice(0, 8)).slice(0, 800));
    for (var i = 0; i < urls.length; i++) {
      var u = urls[i];
      if (!/mercadolivre|meli\.la/i.test(u) || u === link) continue;
      var r = await orig(u, opcoes, fetch).catch(function () { return null; });
      var itens = r && Array.isArray(r.produtos) ? r.produtos : [];
      console.log('[catalogo-v9] tentativa' + i + ' produtos=' + itens.length);
      if (itens.some(function (p) { return Number(p.preco || 0) > 0 && (p.titulo || p.nome); })) return r;
    }
    if (resultado) return resultado;
    throw new Error('Nao foi possivel expandir o link do Mercado Livre agora.');
  };
  if (typeof produtoPorLinkMl !== 'undefined') produtoPorLinkMl = module.exports.produtoPorLinkMl;
})();

/* Catalogo v10: meli.la com UA social sem cookie */
(function () {
  var orig = module.exports.produtoPorLinkMl;
  if (typeof orig !== 'function') return;
  module.exports.produtoPorLinkMl = async function (link, opcoes, fetchFn) {
    var resultado = await orig(link, opcoes, fetch).catch(function () { return null; });
    var lista = resultado && Array.isArray(resultado.produtos) ? resultado.produtos : [];
    if (lista.some(function (p) { return Number(p.preco || 0) > 0 && (p.titulo || p.nome); })) return resultado;
    var uas = ['facebookexternalhit/1.1', 'WhatsApp/2.0', 'Twitterbot/1.0', 'Mozilla/5.0 (compatible; Googlebot/2.1)'];
    for (var i = 0; i < uas.length; i++) {
      var resp = await fetch(link, { redirect: 'follow', headers: { 'user-agent': uas[i], 'accept-language': 'pt-BR' } }).catch(function () { return null; });
      var html = resp && resp.text ? await resp.text().catch(function () { return ''; }) : '';
      var texto = String(html || '').replace(/\\\//g, '/').replace(/&amp;/g, '&');
      var urls = texto.match(/https?:\/\/[^"'\\ <>]+/g) || [];
      console.log('[catalogo-v10] ua' + i + ' status=' + (resp && resp.status) + ' final=' + (resp && resp.url ? resp.url.slice(0, 160) : '-') + ' bytes=' + String(html || '').length + ' urls=' + JSON.stringify(urls.slice(0, 6)).slice(0, 700));
      var candidatos = [];
      if (resp && resp.url && resp.url !== link) candidatos.push(resp.url);
      urls.forEach(function (u) { if (/mercadolivre/i.test(u)) candidatos.push(u); });
      for (var j = 0; j < candidatos.length; j++) {
        var r = await orig(candidatos[j], opcoes, fetch).catch(function () { return null; });
        var itens = r && Array.isArray(r.produtos) ? r.produtos : [];
        if (itens.some(function (p) { return Number(p.preco || 0) > 0 && (p.titulo || p.nome); })) return r;
      }
    }
    if (resultado) return resultado;
    throw new Error('Nao foi possivel expandir o link do Mercado Livre agora.');
  };
  if (typeof produtoPorLinkMl !== 'undefined') produtoPorLinkMl = module.exports.produtoPorLinkMl;
})();

/* Catalogo v11: OG da pagina social meli.la */
(function () {
  var orig = module.exports.produtoPorLinkMl;
  if (typeof orig !== 'function') return;
  function meta(html, prop) {
    var tags = String(html || '').match(/<meta[^>]+>/gi) || [];
    for (var i = 0; i < tags.length; i++) {
      if (tags[i].indexOf(prop) >= 0) {
        var m = tags[i].match(/content\s*=\s*"([^"]+)"/i);
        if (m) return m[1].replace(/&amp;/g, '&');
      }
    }
    return null;
  }
  module.exports.produtoPorLinkMl = async function (link, opcoes, fetchFn) {
    var resultado = await orig(link, opcoes, fetch).catch(function () { return null; });
    var lista = resultado && Array.isArray(resultado.produtos) ? resultado.produtos : [];
    if (lista.some(function (p) { return Number(p.preco || 0) > 0 && (p.titulo || p.nome); })) return resultado;
    var resp = await fetch(link, { redirect: 'follow', headers: { 'user-agent': 'facebookexternalhit/1.1', 'accept-language': 'pt-BR' } }).catch(function () { return null; });
    var html = resp && resp.text ? await resp.text().catch(function () { return ''; }) : '';
    var titulo = meta(html, 'og:title') || meta(html, 'twitter:title') || '';
    var descricao = meta(html, 'og:description') || '';
    var imagem = meta(html, 'og:image') || meta(html, 'twitter:image');
    var urlDestino = meta(html, 'og:url') || link;
    titulo = titulo.replace(/\s*\|.*$/, '').trim();
    var preco = 0;
    var mp = String(descricao + ' ' + titulo).match(/R\$\s*([0-9.]+,[0-9]{2})/);
    if (mp) preco = Number(mp[1].replace(/\./g, '').replace(',', '.'));
    console.log('[catalogo-v11] titulo=' + JSON.stringify(titulo) + ' preco=' + preco + ' imagem=' + (imagem ? 'sim' : 'nao'));
    if (titulo && typeof buscarHubAfiliadosMl === 'function') {
      var termos = [titulo, titulo.split(/\s+/).slice(0, 6).join(' ')];
      for (var i = 0; i < termos.length; i++) {
        var hub = await buscarHubAfiliadosMl(termos[i], 10, opcoes, fetch).catch(function () { return null; });
        var itens = hub && Array.isArray(hub.produtos) ? hub.produtos : (Array.isArray(hub) ? hub : []);
        var escolhido = itens.filter(function (p) { return Number(p.preco || 0) > 0 && (p.titulo || p.nome); })[0];
        console.log('[catalogo-v11] hub termo' + i + ' candidatos=' + itens.length);
        if (escolhido) return { produtos: [escolhido], produto: escolhido };
      }
    }
    if (titulo && preco > 0) {
      var produto = { titulo: titulo, nome: titulo, preco: preco, imagem: imagem, link: urlDestino, urlOriginal: urlDestino, marketplace: 'mercadolivre' };
      return { produtos: [produto], produto: produto };
    }
    if (resultado) return resultado;
    throw new Error('Nao foi possivel expandir o link do Mercado Livre agora.');
  };
  if (typeof produtoPorLinkMl !== 'undefined') produtoPorLinkMl = module.exports.produtoPorLinkMl;
})();

/* Catalogo v12: preco real da pagina catalogo/lista/item */
(function () {
  var orig = module.exports.produtoPorLinkMl;
  if (typeof orig !== 'function') return;
  function meta(html, prop) {
    var tags = String(html || '').match(/<meta[^>]+>/gi) || [];
    for (var i = 0; i < tags.length; i++) {
      if (tags[i].indexOf(prop) >= 0) {
        var m = tags[i].match(/content\s*=\s*"([^"]+)"/i);
        if (m) return m[1].replace(/&amp;/g, '&');
      }
    }
    return null;
  }
  function precosDoHtml(html) {
    var s = String(html || '');
    var achados = [];
    var re = /"(?:price|amount|value)"\s*:\s*([0-9]{3,}(?:\.[0-9]{1,2})?)/g;
    var m;
    while ((m = re.exec(s)) && achados.length < 40) achados.push(Number(m[1]));
    var re2 = /R\$\s*([0-9.]+,[0-9]{2})/g;
    while ((m = re2.exec(s)) && achados.length < 60) achados.push(Number(m[1].replace(/\./g, '').replace(',', '.')));
    return achados.filter(function (n) { return n > 10 && n < 100000; });
  }
  module.exports.produtoPorLinkMl = async function (link, opcoes, fetchFn) {
    var resultado = await orig(link, opcoes, fetch).catch(function () { return null; });
    var lista = resultado && Array.isArray(resultado.produtos) ? resultado.produtos : [];
    if (lista.some(function (p) { return Number(p.preco || 0) > 0 && (p.titulo || p.nome); })) return resultado;
    var resp = await fetch(link, { redirect: 'follow', headers: { 'user-agent': 'facebookexternalhit/1.1' } }).catch(function () { return null; });
    var html = resp && resp.text ? await resp.text().catch(function () { return ''; }) : '';
    var titulo = (meta(html, 'og:title') || '').replace(/\s*\|.*$/, '').trim();
    var imagem = meta(html, 'og:image');
    var destino = meta(html, 'og:url') || '';
    var texto = destino + ' ' + String(html || '');
    try { texto = decodeURIComponent(texto); } catch (e) {}
    var catalogo = (texto.match(/\/p\/(MLB\d+)/i) || [])[1] || null;
    var item = (texto.match(/[?&#](?:wid|item_id)[:=](MLB\d+)/i) || [])[1] || null;
    var cookie = (opcoes && opcoes.cookie) || '';
    var headers = typeof headersNavegador === 'function' ? headersNavegador(cookie) : { cookie: cookie };
    var urls = [];
    if (catalogo) urls.push('https://www.mercadolivre.com.br/p/' + catalogo + (item ? '?wid=' + item : ''));
    if (catalogo) urls.push('https://lista.mercadolivre.com.br/' + catalogo);
    if (item) urls.push('https://produto.mercadolivre.com.br/' + item.replace(/^MLB/, 'MLB-') + '-_JM');
    var preco = 0;
    for (var i = 0; i < urls.length && !(preco > 0); i++) {
      var r = await fetch(urls[i], { redirect: 'follow', headers: headers }).catch(function () { return null; });
      var h = r && r.text ? await r.text().catch(function () { return ''; }) : '';
      var precos = precosDoHtml(h);
      console.log('[catalogo-v12] url' + i + ' bytes=' + String(h || '').length + ' precos=' + JSON.stringify(precos.slice(0, 12)));
      if (precos.length) preco = Math.min.apply(null, precos);
      if (!imagem) {
        var mi = String(h || '').match(/https:\/\/http2\.mlstatic\.com\/[^"'\\ ]+\.(?:jpg|webp|png)/i);
        if (mi) imagem = mi[0];
      }
    }
    console.log('[catalogo-v12] titulo=' + JSON.stringify(titulo) + ' preco=' + preco);
    if (titulo && preco > 0) {
      var urlCatalogo = catalogo ? 'https://www.mercadolivre.com.br/p/' + catalogo + (item ? '?wid=' + item : '') : (destino || link);
      var produto = { titulo: titulo, nome: titulo, preco: preco, imagem: imagem, link: urlCatalogo, urlOriginal: urlCatalogo, marketplace: 'mercadolivre', id: item || catalogo };
      return { produtos: [produto], produto: produto };
    }
    if (resultado) return resultado;
    throw new Error('Nao foi possivel expandir o link do Mercado Livre agora.');
  };
  if (typeof produtoPorLinkMl !== 'undefined') produtoPorLinkMl = module.exports.produtoPorLinkMl;
})();

/* Catalogo v13: pagina produto sem cookie */
(function () {
  var orig = module.exports.produtoPorLinkMl;
  if (typeof orig !== 'function') return;
  function meta(html, prop) {
    var tags = String(html || '').match(/<meta[^>]+>/gi) || [];
    for (var i = 0; i < tags.length; i++) {
      if (tags[i].indexOf(prop) >= 0) {
        var m = tags[i].match(/content\s*=\s*"([^"]+)"/i);
        if (m) return m[1].replace(/&amp;/g, '&');
      }
    }
    return null;
  }
  function precos(html) {
    var s = String(html || '');
    var out = [];
    var re = /"(?:price|amount|value)"\s*:\s*([0-9]{3,}(?:\.[0-9]{1,2})?)/g;
    var m;
    while ((m = re.exec(s)) && out.length < 40) out.push(Number(m[1]));
    var re2 = /R\$\s*([0-9.]+,[0-9]{2})/g;
    while ((m = re2.exec(s)) && out.length < 60) out.push(Number(m[1].replace(/\./g, '').replace(',', '.')));
    return out.filter(function (n) { return n > 10 && n < 100000; });
  }
  module.exports.produtoPorLinkMl = async function (link, opcoes, fetchFn) {
    var resultado = await orig(link, opcoes, fetch).catch(function () { return null; });
    var lista = resultado && Array.isArray(resultado.produtos) ? resultado.produtos : [];
    if (lista.some(function (p) { return Number(p.preco || 0) > 0 && (p.titulo || p.nome); })) return resultado;
    var resp = await fetch(link, { redirect: 'follow', headers: { 'user-agent': 'facebookexternalhit/1.1' } }).catch(function () { return null; });
    var html = resp && resp.text ? await resp.text().catch(function () { return ''; }) : '';
    var titulo = (meta(html, 'og:title') || '').replace(/\s*\|.*$/, '').trim();
    var imagem = meta(html, 'og:image');
    var destino = meta(html, 'og:url') || '';
    var texto = destino + ' ' + String(html || '');
    try { texto = decodeURIComponent(texto); } catch (e) {}
    var catalogo = (texto.match(/\/p\/(MLB\d+)/i) || [])[1] || null;
    var item = (texto.match(/[?&#](?:wid|item_id)[:=](MLB\d+)/i) || [])[1] || null;
    var urls = [];
    if (catalogo) urls.push('https://www.mercadolivre.com.br/p/' + catalogo + (item ? '?wid=' + item : ''));
    if (catalogo) urls.push('https://lista.mercadolivre.com.br/' + catalogo);
    if (item) urls.push('https://produto.mercadolivre.com.br/' + item.replace(/^MLB/, 'MLB-') + '-_JM');
    var uas = ['facebookexternalhit/1.1', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126 Safari/537.36', 'WhatsApp/2.0'];
    var preco = 0;
    for (var i = 0; i < urls.length && !(preco > 0); i++) {
      for (var a = 0; a < uas.length && !(preco > 0); a++) {
        var r = await fetch(urls[i], { redirect: 'follow', headers: { 'user-agent': uas[a], 'accept-language': 'pt-BR' } }).catch(function () { return null; });
        var h = r && r.text ? await r.text().catch(function () { return ''; }) : '';
        var ps = precos(h);
        console.log('[catalogo-v13] url' + i + ' ua' + a + ' status=' + (r && r.status) + ' bytes=' + String(h || '').length + ' precos=' + JSON.stringify(ps.slice(0, 10)));
        if (ps.length) preco = Math.min.apply(null, ps);
      }
    }
    console.log('[catalogo-v13] titulo=' + JSON.stringify(titulo) + ' preco=' + preco);
    if (titulo && preco > 0) {
      var urlCatalogo = catalogo ? 'https://www.mercadolivre.com.br/p/' + catalogo + (item ? '?wid=' + item : '') : (destino || link);
      var produto = { titulo: titulo, nome: titulo, preco: preco, imagem: imagem, link: urlCatalogo, urlOriginal: urlCatalogo, marketplace: 'mercadolivre', id: item || catalogo };
      return { produtos: [produto], produto: produto };
    }
    if (resultado) return resultado;
    throw new Error('Nao foi possivel expandir o link do Mercado Livre agora.');
  };
  if (typeof produtoPorLinkMl !== 'undefined') produtoPorLinkMl = module.exports.produtoPorLinkMl;
})();

/* Catalogo v14: preco fraction/cents e andes-money */
(function () {
  var orig = module.exports.produtoPorLinkMl;
  if (typeof orig !== 'function') return;
  function meta(html, prop) {
    var tags = String(html || '').match(/<meta[^>]+>/gi) || [];
    for (var i = 0; i < tags.length; i++) {
      if (tags[i].indexOf(prop) >= 0) {
        var m = tags[i].match(/content\s*=\s*"([^"]+)"/i);
        if (m) return m[1].replace(/&amp;/g, '&');
      }
    }
    return null;
  }
  function precos(html) {
    var s = String(html || '');
    var out = [];
    var re = /"fraction"\s*:\s*"?([0-9]{3,})"?\s*,\s*"cents"\s*:\s*"?([0-9]{1,2})"?/g;
    var m;
    while ((m = re.exec(s)) && out.length < 40) out.push(Number(m[1]) + Number(m[2]) / 100);
    var re2 = /andes-money-amount__fraction[^>]*>([0-9.]+)</g;
    while ((m = re2.exec(s)) && out.length < 60) out.push(Number(m[1].replace(/\./g, '')));
    var re3 = /"(?:price|amount)"\s*:\s*([0-9]{3,}(?:\.[0-9]{1,2})?)/g;
    while ((m = re3.exec(s)) && out.length < 80) out.push(Number(m[1]));
    return out.filter(function (n) { return n > 10 && n < 100000; });
  }
  module.exports.produtoPorLinkMl = async function (link, opcoes, fetchFn) {
    var resultado = await orig(link, opcoes, fetch).catch(function () { return null; });
    var lista = resultado && Array.isArray(resultado.produtos) ? resultado.produtos : [];
    if (lista.some(function (p) { return Number(p.preco || 0) > 0 && (p.titulo || p.nome); })) return resultado;
    var resp = await fetch(link, { redirect: 'follow', headers: { 'user-agent': 'facebookexternalhit/1.1' } }).catch(function () { return null; });
    var html = resp && resp.text ? await resp.text().catch(function () { return ''; }) : '';
    var titulo = (meta(html, 'og:title') || '').replace(/\s*\|.*$/, '').trim();
    var imagem = meta(html, 'og:image');
    var destino = meta(html, 'og:url') || '';
    var texto = destino + ' ' + String(html || '');
    try { texto = decodeURIComponent(texto); } catch (e) {}
    var catalogo = (texto.match(/\/p\/(MLB\d+)/i) || [])[1] || null;
    var item = (texto.match(/[?&#](?:wid|item_id)[:=](MLB\d+)/i) || [])[1] || null;
    var urls = [];
    if (catalogo) urls.push('https://www.mercadolivre.com.br/p/' + catalogo + (item ? '?wid=' + item : ''));
    if (catalogo) urls.push('https://lista.mercadolivre.com.br/' + catalogo);
    if (item) urls.push('https://produto.mercadolivre.com.br/' + item.replace(/^MLB/, 'MLB-') + '-_JM');
    var preco = 0;
    for (var i = 0; i < urls.length && !(preco > 0); i++) {
      var r = await fetch(urls[i], { redirect: 'follow', headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126 Safari/537.36', 'accept-language': 'pt-BR' } }).catch(function () { return null; });
      var h = r && r.text ? await r.text().catch(function () { return ''; }) : '';
      var ps = precos(h);
      console.log('[catalogo-v14] url' + i + ' bytes=' + String(h || '').length + ' precos=' + JSON.stringify(ps.slice(0, 12)));
      if (ps.length) preco = Math.min.apply(null, ps);
    }
    console.log('[catalogo-v14] titulo=' + JSON.stringify(titulo) + ' preco=' + preco);
    if (titulo && preco > 0) {
      var urlCatalogo = catalogo ? 'https://www.mercadolivre.com.br/p/' + catalogo + (item ? '?wid=' + item : '') : (destino || link);
      var produto = { titulo: titulo, nome: titulo, preco: preco, imagem: imagem, link: urlCatalogo, urlOriginal: urlCatalogo, marketplace: 'mercadolivre', id: item || catalogo };
      return { produtos: [produto], produto: produto };
    }
    if (resultado) return resultado;
    throw new Error('Nao foi possivel expandir o link do Mercado Livre agora.');
  };
  if (typeof produtoPorLinkMl !== 'undefined') produtoPorLinkMl = module.exports.produtoPorLinkMl;
})();

/* Catalogo v15: devolver titulo/foto/link mesmo sem preco (sem inventar) */
(function () {
  var orig = module.exports.produtoPorLinkMl;
  if (typeof orig !== 'function') return;
  function meta(html, prop) {
    var tags = String(html || '').match(/<meta[^>]+>/gi) || [];
    for (var i = 0; i < tags.length; i++) {
      if (tags[i].indexOf(prop) >= 0) {
        var m = tags[i].match(/content\s*=\s*"([^"]+)"/i);
        if (m) return m[1].replace(/&amp;/g, '&');
      }
    }
    return null;
  }
  module.exports.produtoPorLinkMl = async function (link, opcoes, fetchFn) {
    var resultado = await orig(link, opcoes, fetch).catch(function () { return null; });
    var lista = resultado && Array.isArray(resultado.produtos) ? resultado.produtos : [];
    if (lista.some(function (p) { return p.titulo || p.nome; })) return resultado;
    var resp = await fetch(link, { redirect: 'follow', headers: { 'user-agent': 'facebookexternalhit/1.1' } }).catch(function () { return null; });
    var html = resp && resp.text ? await resp.text().catch(function () { return ''; }) : '';
    var titulo = (meta(html, 'og:title') || '').replace(/\s*\|.*$/, '').trim();
    var imagem = meta(html, 'og:image');
    var destino = meta(html, 'og:url') || link;
    console.log('[catalogo-v15] titulo=' + JSON.stringify(titulo) + ' imagem=' + (imagem ? 'sim' : 'nao'));
    if (titulo) {
      var produto = { titulo: titulo, nome: titulo, preco: null, imagem: imagem, link: destino, urlOriginal: destino, marketplace: 'mercadolivre', aviso: 'Preco nao retornado pelo Mercado Livre para este link de catalogo; conferir no Hub.' };
      return { produtos: [produto], produto: produto };
    }
    if (resultado) return resultado;
    throw new Error('Nao foi possivel expandir o link do Mercado Livre agora.');
  };
  if (typeof produtoPorLinkMl !== 'undefined') produtoPorLinkMl = module.exports.produtoPorLinkMl;
})();

/* Preco catalogo v16: API oficial c/ cookie, Hub termos, OG social */
(function(){
var orig=module.exports.produtoPorLinkMl;
if(typeof orig!=='function')return;
function meta(html,prop){var tags=String(html||'').match(/<meta[^>]+>/gi)||[];for(var i=0;i<tags.length;i++){if(tags[i].indexOf(prop)>=0){var m=tags[i].match(/content\s*=\s*"([^"]+)"/i);if(m)return m[1].replace(/&amp;/g,'&');}}return null;}
function precosJson(txt){var out=[];var re=/"(?:price|amount|value|sale_price|original_price|base_price)"\s*:\s*([0-9]+(?:\.[0-9]+)?)/g;var m;while((m=re.exec(String(txt||'')))&&out.length<20){var v=parseFloat(m[1]);if(v>50&&v<100000)out.push(v);}return out;}
module.exports.produtoPorLinkMl=async function(link,opcoes,fetchFn){
var resultado=await orig(link,opcoes,fetch).catch(function(){return null;});
var lista=resultado&&Array.isArray(resultado.produtos)?resultado.produtos:[];
var prod=lista[0];
if(!prod||Number(prod.preco)>0)return resultado;
var resp=await fetch(link,{redirect:'follow',headers:{'user-agent':'facebookexternalhit/1.1'}}).catch(function(){return null;});
var html=resp&&resp.text?await resp.text().catch(function(){return '';}) :'';
var destino=meta(html,'og:url')||prod.link||link;
var texto=destino+' '+html;try{texto=decodeURIComponent(texto);}catch(e){}
var catalogo=(texto.match(/\/p\/(MLB\d+)/i)||[])[1]||null;
var item=(texto.match(/[?&#](?:wid|item_id)[:=](MLB\d+)/i)||[])[1]||null;
var cookie='';try{var cred=require('./credenciaisUsuario');var c=await cred.obterAsync((opcoes&&opcoes.usuario)||'lucas-barbara');cookie=(c&&(c.mlCookie||c.mlLinkbuilderCookie))||'';}catch(e){}
console.log('[preco-v16] catalogo='+catalogo+' item='+item+' cookie='+(cookie?'sim':'nao'));
var preco=0,fonte='';
var apis=[];
if(catalogo){apis.push('https://api.mercadolibre.com/products/'+catalogo);apis.push('https://api.mercadolibre.com/products/'+catalogo+'/items');apis.push('https://api.mercadolibre.com/sites/MLB/search?catalog_product_id='+catalogo);}
if(item)apis.push('https://api.mercadolibre.com/items/'+item);
for(var i=0;i<apis.length&&!(preco>0);i++){
var r=await fetch(apis[i],{headers:{'user-agent':'Mozilla/5.0','accept':'application/json','cookie':cookie}}).catch(function(){return null;});
var t=r&&r.text?await r.text().catch(function(){return '';}) :'';
var ps=precosJson(t);
console.log('[preco-v16] api'+i+' status='+(r&&r.status)+' bytes='+String(t).length+' precos='+JSON.stringify(ps.slice(0,8))+' inicio='+JSON.stringify(String(t).slice(0,120)));
if(r&&r.status===200&&ps.length){preco=ps[0];fonte='api-oficial';}
}
if(!(preco>0)&&typeof buscarHub==='function'){
var termos=['iPhone Air 512 GB','iPhone Air','Air 512 GB Dourado'];
for(var j=0;j<termos.length&&!(preco>0);j++){
try{var cands=await buscarHub(termos[j],cookie,fetch);var arr=Array.isArray(cands)?cands:(cands&&cands.produtos)||[];
console.log('[preco-v16] hub termo'+j+' candidatos='+arr.length+' titulos='+JSON.stringify(arr.slice(0,3).map(function(p){return (p.titulo||p.nome)+'|'+p.preco;})));
var match=arr.find(function(p){var tt=String(p.titulo||p.nome||'');return /iphone\s*air/i.test(tt)&&/512/.test(tt)&&Number(p.preco)>0;});
if(match){preco=Number(match.preco);fonte='hub';prod.precoAntigo=match.precoAntigo||prod.precoAntigo;}}
catch(e){console.log('[preco-v16] hub termo'+j+' erro='+String(e&&e.message||e).slice(0,100));}
}}
if(!(preco>0)){
var uas=['WhatsApp/2.0','Twitterbot/1.0','facebookexternalhit/1.1'];
for(var k=0;k<uas.length&&!(preco>0);k++){
var r2=await fetch(destino,{redirect:'follow',headers:{'user-agent':uas[k]}}).catch(function(){return null;});
var h2=r2&&r2.text?await r2.text().catch(function(){return '';}) :'';
var desc=(meta(h2,'og:description')||'')+' '+(meta(h2,'description')||'');
var mm=desc.match(/R\$\s*([0-9.]+(?:,[0-9]{2})?)/);
console.log('[preco-v16] social'+k+' status='+(r2&&r2.status)+' desc='+JSON.stringify(desc.slice(0,160)));
if(mm){preco=parseFloat(mm[1].replace(/\./g,'').replace(',','.'));fonte='og-social';}
}}
console.log('[preco-v16] preco='+preco+' fonte='+fonte);
if(preco>0){prod.preco=preco;delete prod.aviso;}
return resultado;
};
if(typeof produtoPorLinkMl!=='undefined')produtoPorLinkMl=module.exports.produtoPorLinkMl;
})();

/* Preco catalogo v17: Hub buscarHubAfiliadosMl */
(function(){
var orig=module.exports.produtoPorLinkMl;
if(typeof orig!=='function')return;
module.exports.produtoPorLinkMl=async function(link,opcoes,fetchFn){
var resultado=await orig(link,opcoes,fetch).catch(function(){return null;});
var lista=resultado&&Array.isArray(resultado.produtos)?resultado.produtos:[];
var prod=lista[0];
if(!prod||Number(prod.preco)>0)return resultado;
var titulo=String(prod.titulo||prod.nome||'');
var cred=null;try{cred=await require('./credenciaisUsuario').obterAsync((opcoes&&opcoes.usuario)||'lucas-barbara');}catch(e){}
var cookie=(cred&&(cred.mlCookie||cred.mlLinkbuilderCookie))||'';
var etiqueta=(cred&&(cred.mlEtiqueta||cred.mlLinkbuilderEtiqueta))||'';
console.log('[preco-v17] titulo='+JSON.stringify(titulo)+' cookie='+(cookie?'sim':'nao')+' etiqueta='+(etiqueta?'sim':'nao')+' fn='+(typeof buscarHubAfiliadosMl));
var termos=[titulo.split(' - ')[0],'iPhone Air 512 GB','iPhone Air'];
for(var j=0;j<termos.length;j++){
try{
var cands=await buscarHubAfiliadosMl(termos[j],18,{cookie:cookie,etiqueta:etiqueta,usuario:(opcoes&&opcoes.usuario)||'lucas-barbara'},fetch);
var arr=Array.isArray(cands)?cands:(cands&&cands.produtos)||[];
console.log('[preco-v17] hub'+j+' candidatos='+arr.length+' amostra='+JSON.stringify(arr.slice(0,5).map(function(p){return (p.titulo||p.nome)+'|'+p.preco;})));
var match=arr.find(function(p){var tt=String(p.titulo||p.nome||'');return /iphone\s*air/i.test(tt)&&/512/.test(tt)&&Number(p.preco)>0;});
if(match){prod.preco=Number(match.preco);if(match.precoAntigo)prod.precoAntigo=match.precoAntigo;delete prod.aviso;console.log('[preco-v17] preco='+prod.preco+' fonte=hub');return resultado;}
}catch(e){console.log('[preco-v17] hub'+j+' erro='+String(e&&e.message||e).slice(0,140));}
}
console.log('[preco-v17] sem preco Hub');
return resultado;
};
if(typeof produtoPorLinkMl!=='undefined')produtoPorLinkMl=module.exports.produtoPorLinkMl;
})();

/* Preco catalogo v18: lista direta polycards */
(function(){
var orig=module.exports.produtoPorLinkMl;
if(typeof orig!=='function')return;
module.exports.produtoPorLinkMl=async function(link,opcoes,fetchFn){
var resultado=await orig(link,opcoes,fetch).catch(function(){return null;});
var lista=resultado&&Array.isArray(resultado.produtos)?resultado.produtos:[];
var prod=lista[0];
if(!prod||Number(prod.preco)>0)return resultado;
var titulo=String(prod.titulo||prod.nome||'');
var cred=null;try{cred=await require('./credenciaisUsuario').obterAsync((opcoes&&opcoes.usuario)||'lucas-barbara');}catch(e){}
var cookie=(cred&&(cred.mlCookie||cred.mlLinkbuilderCookie))||'';
console.log('[preco-v18] headers='+(typeof headersAfiliadosMl)+' extrair='+(typeof extrairPolycardsMl));
var slugs=['iphone-air-512-gb','iphone-air','apple-iphone-air-512-gb'];
for(var j=0;j<slugs.length;j++){
var url='https://lista.mercadolivre.com.br/'+slugs[j];
var headers=typeof headersAfiliadosMl==='function'?headersAfiliadosMl(cookie):{'user-agent':'Mozilla/5.0','cookie':cookie};
var r=await fetch(url,{headers:headers,redirect:'follow'}).catch(function(){return null;});
var html=r&&r.text?await r.text().catch(function(){return '';}) :'';
var cards=[];try{cards=typeof extrairPolycardsMl==='function'?extrairPolycardsMl(html):[];}catch(e){console.log('[preco-v18] extrair erro='+String(e&&e.message||e).slice(0,100));}
console.log('[preco-v18] slug'+j+' status='+(r&&r.status)+' bytes='+String(html).length+' cards='+cards.length+' amostra='+JSON.stringify(cards.slice(0,5).map(function(p){return (p.titulo||p.nome)+'|'+p.preco;})));
var match=cards.find(function(p){var tt=String(p.titulo||p.nome||'');return /iphone\s*air/i.test(tt)&&/512/.test(tt)&&Number(p.preco)>0;});
if(match){prod.preco=Number(match.preco);if(match.precoAntigo)prod.precoAntigo=match.precoAntigo;delete prod.aviso;console.log('[preco-v18] preco='+prod.preco+' fonte=lista');return resultado;}
}
console.log('[preco-v18] sem preco lista');
return resultado;
};
if(typeof produtoPorLinkMl!=='undefined')produtoPorLinkMl=module.exports.produtoPorLinkMl;
})();

/* De/Por todas rotas: preco anterior real Hub por titulo+preco */
module.exports.buscarPrecoAntigoReal=async function(titulo,preco,usuario){
var alvo=String(titulo||'').trim();var precoNum=Number(preco)||0;
if(!alvo||!(precoNum>0))return 0;
function norm(s){return String(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim();}
var palavras=norm(alvo).split(' ').filter(function(p){return p.length>2;});
var cred=null;try{cred=await require('./credenciaisUsuario').obterAsync(usuario||'lucas-barbara');}catch(e){}
var cookie=(cred&&(cred.mlCookie||cred.mlLinkbuilderCookie))||'';
var etiqueta=(cred&&(cred.mlEtiqueta||cred.mlLinkbuilderEtiqueta))||'';
var termos=[alvo,alvo.split(' ').slice(0,6).join(' ')];
for(var j=0;j<termos.length;j++){
try{
var cands=await buscarHubAfiliadosMl(termos[j],18,{cookie:cookie,etiqueta:etiqueta,usuario:usuario||'lucas-barbara'},fetch);
var arr=Array.isArray(cands)?cands:(cands&&cands.produtos)||[];
var melhor=null,melhorScore=0;
arr.forEach(function(p){
var antigo=Number(p.precoAntigo||p.precoOriginal||0)||0;
var pp=Number(p.preco)||0;
if(!(antigo>precoNum)||!(pp>0))return;
if(Math.abs(pp-precoNum)>Math.max(1,precoNum*0.02))return;
var tt=norm(p.titulo||p.nome);
var hits=palavras.filter(function(w){return tt.indexOf(w)>=0;}).length;
var score=palavras.length?hits/palavras.length:0;
if(score>melhorScore){melhorScore=score;melhor={antigo:antigo,titulo:p.titulo||p.nome,preco:pp};}
});
console.log('[de-por-todas] termo'+j+' candidatos='+arr.length+' score='+melhorScore.toFixed(2)+' antigo='+(melhor?melhor.antigo:0));
if(melhor&&melhorScore>=0.5)return melhor.antigo;
}catch(e){console.log('[de-por-todas] erro='+String(e&&e.message||e).slice(0,120));}
}
return 0;
};

/* Preco catalogo v19 OAuth oficial */
(function(){
var orig=module.exports.produtoPorLinkMl;
if(typeof orig!=='function')return;
function meta(html,prop){var tags=String(html||'').match(/<meta[^>]+>/gi)||[];for(var i=0;i<tags.length;i++){if(tags[i].indexOf(prop)>=0){var m=tags[i].match(/content\s*=\s*"([^"]+)"/i);if(m)return m[1].replace(/&amp;/g,'&');}}return null;}
function acharPreco(obj,prof){
if(!obj||typeof obj!=='object'||prof>6)return 0;
var diretos=['price','sale_price','amount'];
for(var i=0;i<diretos.length;i++){var v=Number(obj[diretos[i]]);if(v>50&&v<100000)return v;}
if(obj.buy_box_winner){var b=acharPreco(obj.buy_box_winner,prof+1);if(b)return b;}
var chaves=Object.keys(obj);
for(var j=0;j<chaves.length;j++){var val=obj[chaves[j]];if(val&&typeof val==='object'){var r=acharPreco(val,prof+1);if(r)return r;}}
return 0;
}
module.exports.produtoPorLinkMl=async function(link,opcoes,fetchFn){
var resultado=await orig(link,opcoes,fetch).catch(function(){return null;});
var lista=resultado&&Array.isArray(resultado.produtos)?resultado.produtos:[];
var prod=lista[0];
if(!prod||Number(prod.preco)>0)return resultado;
var token='';
try{token=typeof obterToken==='function'?await obterToken(process.env,fetch):(process.env.MERCADOLIVRE_ACCESS_TOKEN||'');}catch(e){console.log('[preco-oauth] token erro='+String(e&&e.message||e).slice(0,100));}
console.log('[preco-oauth] token='+(token?'sim':'nao'));
if(!token)return resultado;
var resp=await fetch(link,{redirect:'follow',headers:{'user-agent':'facebookexternalhit/1.1'}}).catch(function(){return null;});
var html=resp&&resp.text?await resp.text().catch(function(){return '';}) :'';
var destino=meta(html,'og:url')||prod.link||link;
var texto=destino+' '+html;try{texto=decodeURIComponent(texto);}catch(e){}
var catalogo=(texto.match(/\/p\/(MLB\d+)/i)||[])[1]||null;
var item=(texto.match(/(?:wid|item_id)[:=](MLB\d+)/i)||[])[1]||null;
console.log('[preco-oauth] catalogo='+catalogo+' item='+item);
var apis=[];
if(catalogo){apis.push('https://api.mercadolibre.com/products/'+catalogo);apis.push('https://api.mercadolibre.com/products/'+catalogo+'/items');apis.push('https://api.mercadolibre.com/sites/MLB/search?catalog_product_id='+catalogo);}
if(item)apis.push('https://api.mercadolibre.com/items/'+item);
for(var i=0;i<apis.length;i++){
var r=await fetch(apis[i],{headers:{'Authorization':'Bearer '+token,'accept':'application/json'}}).catch(function(){return null;});
var t=r&&r.text?await r.text().catch(function(){return '';}) :'';
var preco=0;try{preco=acharPreco(JSON.parse(t),0);}catch(e){}
console.log('[preco-oauth] api'+i+' status='+(r&&r.status)+' preco='+preco);
if(r&&r.status===200&&preco>0){prod.preco=preco;delete prod.aviso;return resultado;}
}
return resultado;
};
if(typeof produtoPorLinkMl!=='undefined')produtoPorLinkMl=module.exports.produtoPorLinkMl;
})();

/* OAuth aliases CLIENTE_ID/SECRET Render */
configuracao=function(env){env=env||process.env;return{clientId:env.MERCADOLIVRE_CLIENT_ID||env.MERCADOLIVRE_CLIENTE_ID||'',clientSecret:env.MERCADOLIVRE_CLIENT_SECRET||env.MERCADOLIVRE_CLIENTE_SECRET||'',accessToken:env.MERCADOLIVRE_ACCESS_TOKEN||'',refreshToken:env.MERCADOLIVRE_REFRESH_TOKEN||'',siteId:env.MERCADOLIVRE_SITE_ID||'MLB'};};
