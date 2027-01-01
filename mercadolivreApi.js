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
  if (corpo && corpo.grant_type === 'client_credentials') tokenCache = { valor: dados.access_token, expiraEm: Date.now() + Math.max(60, (dados.expires_in || 3600) - 120) * 1000 };
  return dados.access_token;
}
async function obterToken(env, fetchFn, usuario) {
  const c = configuracao(env); fetchFn = fetchFn || fetch;
  // Access/refresh token de ambiente sao da conta principal somente.
  const contaPrincipal = String(usuario || '').trim().toLowerCase() === 'lucas-barbara';
  if (contaPrincipal && c.accessToken) return c.accessToken;
  if (tokenCache.valor && Date.now() < tokenCache.expiraEm) return tokenCache.valor;
  if (!c.clientId || !c.clientSecret) { const e = new Error('Credenciais do Mercado Livre nao configuradas no servidor (MERCADOLIVRE_CLIENT_ID e MERCADOLIVRE_CLIENT_SECRET).'); e.status = 503; throw e; }
  if (contaPrincipal && c.refreshToken) return pedirToken({ grant_type: 'refresh_token', client_id: c.clientId, client_secret: c.clientSecret, refresh_token: c.refreshToken }, fetchFn);
  return pedirToken({ grant_type: 'client_credentials', client_id: c.clientId, client_secret: c.clientSecret }, fetchFn);
}
function normalizarProduto(item) {
  const preco = Number(item.price) || 0;
  const precoAntigo = Number(item.original_price) || null;
  const produto = { id: item.id, marketplace: 'mercadolivre', nome: item.title || '', preco: preco, precoAntigo: (precoAntigo && precoAntigo > preco) ? precoAntigo : null, fonteDe: (precoAntigo && precoAntigo > preco) ? 'api-ml-item' : null, itemId: item.id || null, descontoPercentual: (precoAntigo && precoAntigo > preco) ? Math.floor((1 - preco / precoAntigo) * 100) : 0, imagem: String(item.thumbnail || '').replace('http:', 'https:'), linkProduto: item.permalink || '', vendedor: (item.seller && item.seller.nickname) || null, freteGratis: Boolean(item.shipping && item.shipping.free_shipping), comissaoDona: 'Barbara', comissaoPercentualDona: 100, destinoComissao: 'Mercado Pago da Barbara', linkAfiliado: null, linkAfiliadoStatus: 'pendente_gerar_na_conta_da_barbara', prontoParaEnviar: false };
  produto.mensagemPreview = formatarOfertaMercadoLivre(produto, '[link de afiliada da Barbara]', null);
  return produto;
}
function decodificarHtmlMl(texto){return String(texto||'').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&nbsp;/g,' ');} function textoHtmlMl(html){return decodificarHtmlMl(String(html||'').replace(/<[^>]*>/g,' ')).replace(/\s+/g,' ').trim();} function linkComissaoMl(url,etiqueta){try{const u=new URL(url);u.search='';u.hash='';if(etiqueta)u.searchParams.set('matt_word',etiqueta);return u.toString();}catch(e){return url;}} function extrairProdutosHtmlMl(html,etiqueta,limite){const produtos=[];const vistos=new Set();const re=/<a[^>]+href="([^"]*(?:mercadolivre\.com\.br)[^"]*(?:MLB-?\d+)[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi;let m;while((m=re.exec(String(html||'')))&&produtos.length<(limite||20)){const url=decodificarHtmlMl(m[1]);const idMatch=url.match(/MLB-?(\d+)/i);if(!idMatch)continue;const id='MLB'+idMatch[1];if(vistos.has(id))continue;const nome=textoHtmlMl(m[2]);if(nome.length<8)continue;const trecho=String(html).slice(m.index,m.index+3000);const precoMatch=trecho.match(/andes-money-amount__fraction[^>]*>([\d.]+)</);const centMatch=trecho.match(/andes-money-amount__cents[^>]*>(\d+)</);const preco=precoMatch?Number(precoMatch[1].replace(/\./g,'')+'.'+(centMatch?centMatch[1]:'00')):0;const imgMatch=trecho.match(/<img[^>]+src="(https:[^"]+mlstatic[^"]*)"/i);vistos.add(id);const link=linkComissaoMl(url,etiqueta);const produto={id:id,marketplace:'mercadolivre',nome:nome,preco:preco,precoAntigo:null,descontoPercentual:0,imagem:imgMatch?decodificarHtmlMl(imgMatch[1]):'',link:link,linkAfiliado:link,etiqueta:etiqueta||null};produto.mensagemPreview=formatarOfertaMercadoLivre(produto,link,null);produtos.push(produto);}return produtos;} async function buscarComCookieMl(termo,limite,opcoes,fetchFn){const slug=String(termo||'').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');const urls=['https://lista.mercadolivre.com.br/'+slug,'https://www.mercadolivre.com.br/'+slug,'https://www.mercadolivre.com.br/jm/search?as_word='+encodeURIComponent(termo)];let ultimoErro=null;for(const url of urls){try{const r=await fetchFn(url,{headers:{Cookie:opcoes.cookie,'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',Accept:'text/html,application/xhtml+xml','Accept-Language':'pt-BR,pt;q=0.9'},redirect:'follow'});const html=await r.text();const produtos=extrairProdutosHtmlMl(html,opcoes.etiqueta,limite);console.log('[garimpo-ml] html '+new URL(url).hostname+' status='+r.status+' bytes='+html.length+' produtos='+produtos.length);if(produtos.length)return{termo:termo,total:produtos.length,envioHabilitado:false,produtos:produtos};if(r.status===401||r.status===403)ultimoErro=new Error('Sessao do Mercado Livre expirada ou bloqueada. Cole um cookie novo em Configuracoes e tente de novo.');}catch(e){console.log('[garimpo-ml] html rede falhou');ultimoErro=e;}}if(ultimoErro&&/Sessao/.test(ultimoErro.message))throw ultimoErro;throw new Error('Nenhum produto encontrado no Mercado Livre. Confira a etiqueta e o cookie salvos em Configuracoes.');} async function buscarComCookieMlAntigo(termo,limite,opcoes,fetchFn){const slug=encodeURIComponent(String(termo||'').trim().toLowerCase().replace(/\s+/g,'-'));const r=await fetchFn('https://lista.mercadolivre.com.br/'+slug,{redirect:'manual',headers:{Cookie:opcoes.cookie,'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126 Safari/537.36',Accept:'text/html,application/xhtml+xml','Accept-Language':'pt-BR,pt;q=0.9'}});const html=await r.text();const destino=r.headers&&r.headers.get?r.headers.get('location')||'':'';if(r.status===401||r.status===403||/\/login/i.test(destino)||/captcha|verifica[cç][aã]o de seguran/i.test(html.slice(0,4000))){throw new Error('Sessao do Mercado Livre expirada ou bloqueada. Cole um cookie novo em Configuracoes e tente de novo.');}if(!r.ok&&r.status!==302){throw new Error('Nao foi possivel buscar no Mercado Livre agora. Tente novamente em instantes.');}const produtos=extrairProdutosHtmlMl(html,opcoes.etiqueta,limite);if(!produtos.length){throw new Error('Nenhum produto encontrado no Mercado Livre. Confira a etiqueta e o cookie salvos em Configuracoes.');}return produtos;} function cookieValorMl(cookie,nome){const bruto=cookieCompletoMl(cookie||'');const parte=bruto.split(';').map(x=>x.trim()).find(x=>x.startsWith(nome+'='));return parte?parte.slice(nome.length+1):'';} function cookieCompletoMl(cookie){let bruto=String(cookie||'').trim();if(!bruto)return'';if(bruto[0]==='['||bruto[0]==='{'){try{const j=JSON.parse(bruto);if(Array.isArray(j))bruto=j.map(c=>c&&c.name?(c.name+'='+(c.value||'')):'').filter(Boolean).join('; ');else if(j&&typeof j==='object')bruto=Object.keys(j).map(k=>k+'='+j[k]).join('; ');}catch(e){}}const vistos=new Map();bruto.split(';').forEach(p=>{const i=p.indexOf('=');if(i<=0)return;const nome=p.slice(0,i).trim();const valor=p.slice(i+1).trim();if(!/^[A-Za-z0-9_\-.]+$/.test(nome)||!valor)return;if(['domain','path','expires','max-age','secure','httponly','samesite'].includes(nome.toLowerCase()))return;vistos.set(nome,valor);});return Array.from(vistos.entries()).map(function(p){return p[0]+'='+p[1];}).join('; ');}function nomesCookieMl(cookie){return cookieCompletoMl(cookie).split(';').map(p=>p.split('=')[0].trim()).filter(Boolean);}function resumoSeguroMl(d){if(!d||typeof d!=='object')return'tipo='+(typeof d);const chaves=Object.keys(d).slice(0,30);let s='chaves='+chaves.join(',');['data','result','results','polycards','items','products','urls'].forEach(k=>{const v=d[k];if(Array.isArray(v))s+=' '+k+'Len='+v.length;else if(v&&typeof v==='object')s+=' '+k+'Chaves='+Object.keys(v).slice(0,20).join(',');});const erro=d.error||d.code||d.message||d.status;if(erro&&typeof erro!=='object')s+=' erro='+String(erro).replace(/[^A-Za-z0-9_ .:\/-]/g,'').slice(0,120);return s;}function profundoMl(o,chaves,prof){if(!o||typeof o!=='object'||prof>6)return'';for(const k of chaves){const v=o[k];if(typeof v==='string'&&v.trim())return v.trim();if(v&&typeof v==='object'&&typeof v.text==='string')return v.text.trim();}for(const k of Object.keys(o)){const v=o[k];if(v&&typeof v==='object'){const r=profundoMl(v,chaves,prof+1);if(r)return r;}}return'';}function precoProfundoMl(o,prof){if(!o||typeof o!=='object'||prof>6)return 0;for(const k of['price','sale_price','current_price','amount','value']){const n=numeroMl(o[k]);if(n>0&&n<1000000)return n;}for(const k of Object.keys(o)){const v=o[k];if(v&&typeof v==='object'){const n=precoProfundoMl(v,prof+1);if(n>0)return n;}}return 0;}function fotoMl(o,prof){if(!o||prof>7)return'';if(typeof o==='string'){const s=o.trim();if(/^https?:\/\//.test(s)&&(s.includes('mlstatic')||/\.(jpg|jpeg|png|webp)(\?|$)/i.test(s)))return s;const mId=s.match(/[0-9]+-ML[A-Z][0-9]+_[0-9]+/);if(mId)return 'https://http2.mlstatic.com/D_Q_NP_2X_'+mId[0]+'-F.webp';if(s.includes('D_NQ_NP'))return 'https://http2.mlstatic.com/'+s.replace(/^\//,'');return'';}if(typeof o!=='object')return'';for(const k of['image','thumbnail','picture','photo','image_url','src','url']){const r=fotoMl(o[k],prof+1);if(r)return r;}for(const k of Object.keys(o)){const r=fotoMl(o[k],prof+1);if(r)return r;}return'';}function chavesMl(o,prof,acc){acc=acc||new Set();if(!o||typeof o!=='object'||prof>5)return acc;Object.keys(o).forEach(k=>{acc.add(k);chavesMl(o[k],prof+1,acc);});return acc;}function headersAfiliadosMl(opcoes,referer){const ssid=cookieValorMl(opcoes.cookie,'ssid');const csrf=cookieValorMl(opcoes.cookie,'_csrf');const h={'content-type':'application/json',accept:'application/json, text/plain, */*','accept-language':'pt-BR,pt;q=0.9',origin:'https://www.mercadolivre.com.br',referer:referer||'https://www.mercadolivre.com.br/afiliados/hub','user-agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',cookie:cookieCompletoMl(opcoes.cookie)};if(csrf)h['x-csrf-token']=csrf;return h;} const cacheLinksMl={};const limitarCacheObjetoMl=require('./cacheLimitado').limitarCacheObjeto;function gravarCacheLinkMl(chave,valor){cacheLinksMl[chave]=valor;limitarCacheObjetoMl(cacheLinksMl,500);}let linksMlAtivos=0;const filaLinksMlEspera=[];async function criarLinksAfiliadosMl(urls,opcoes,fetchFn){if(linksMlAtivos>=2)await new Promise(r=>filaLinksMlEspera.push(r));linksMlAtivos++;try{return await criarLinksAfiliadosMlInterno(urls,opcoes,fetchFn);}finally{linksMlAtivos--;const proximo=filaLinksMlEspera.shift();if(proximo)proximo();}}async function criarLinksAfiliadosMlInterno(urls,opcoes,fetchFn){
  opcoes=opcoes||{};
  const envioSeguro=require('./envioSeguro');
  const usuario=String(opcoes.usuario||opcoes.oauthUsuario||'').trim().toLowerCase();
  const etiqueta=String(opcoes.etiqueta||'').trim();
  const diagnostico=Array.isArray(opcoes.diagnosticoTitularidade)
    ? opcoes.diagnosticoTitularidade : null;
  const registrarDiagnostico=(codigo,extra)=>{ if(diagnostico) diagnostico.push(Object.assign({codigo},extra||{})); };
  const identidadeEsperada=opcoes.identidadeEsperada||{};
  const itemEsperado=/^MLB\d{6,}$/i.test(String(identidadeEsperada.itemId||''))
    ? String(identidadeEsperada.itemId).toUpperCase() : null;
  const catalogoEsperado=/^MLBU?\d{6,}$/i.test(String(identidadeEsperada.catalogoId||''))
    ? String(identidadeEsperada.catalogoId).toUpperCase() : null;
  // CTO-05: keyword tem candidatos distintos; identidade esperada por
  // alvo (urlOriginal do card), nunca uma identidade unica do lote.
  const esperadoDoAlvo=u=>{
    const porUrl=opcoes.identidadesEsperadasPorUrl||{};
    const e=porUrl[u]||{};
    return {
      itemId:/^MLB\d{6,}$/i.test(String(e.itemId||''))
        ? String(e.itemId).toUpperCase() : itemEsperado,
      catalogoId:/^MLBU?\d{6,}$/i.test(String(e.catalogoId||''))
        ? String(e.catalogoId).toUpperCase() : catalogoEsperado};
  };
  // Cache isolado por usuario+etiqueta+sessao, com TTL; nunca vaza
  // entre contas nem reutiliza codigo de outra sessao ML (troca de
  // cookie invalida). So hash em memoria: cookie nunca vai a log,
  // diagnostico ou registro.
  const TTL=10*60*1000; const agora=Date.now();
  const sessaoHash=require('crypto').createHash('sha256')
    .update(cookieValorMl(opcoes.cookie||'','ssid')+'|'+
      cookieValorMl(opcoes.cookie||'','_csrf')).digest('hex').slice(0,16);
  const registroHash=require('crypto').createHash('sha256').update(String((opcoes.registroOpcoes&&opcoes.registroOpcoes.arquivo)||'duravel')).digest('hex').slice(0,12);
  const chaveCache=u=>usuario+'|'+etiqueta+'|'+sessaoHash+'|'+registroHash+'|'+u;
  const tipoAlvo=u=>{try{const t=new URL(u).pathname;
    if(/^\/up\//i.test(t))return 'up';
    if(/^\/p\//i.test(t))return /pdp_filters|item_id/i.test(u)?'catalogo_pdp':'catalogo';
    if(/produto\.mercadolivre/i.test(u))return 'item';
    return 'permalink';}catch(e){return 'outro';}};
  const catalogoDaUrl=u=>{const m=String(u||'').match(/\/(?:p|up)\/(MLBU?\d{6,})/i);return m?m[1].toUpperCase():null;};
  const itemDaUrl=u=>{
    // Catalogo (/p/MLB15458887) nao e item: item exato vem de
    // pdp_filters/wid/item_id ou do caminho do anuncio (MLB-...).
    let t=String(u||''); try{t=decodeURIComponent(t);}catch(e){}
    const catalogo=catalogoDaUrl(t);
    const m=t.match(/pdp_filters=[^&#\s]*item_id[:=](MLB\d{6,}|\d{6,})/i)||
      t.match(/[?&#]wid=(MLB\d{6,}|\d{6,})/i)||t.match(/[?&#]item_id=(MLB\d{6,}|\d{6,})/i)||
      t.match(/\/(MLB)-?(\d{6,})(?:[-/?#]|$)/i);
    if(!m)return null;
    const id=(m[2]?('MLB'+m[2])
      :(/^MLB/i.test(m[1])?m[1]:'MLB'+m[1])).toUpperCase();
    return id!==catalogo?id:null;
  };
  const origemValida=u=>{
    if(!envioSeguro.urlMlAutorizada(u))return false;
    // Perfil Social/sec nao e anuncio nem prova de titularidade:
    // createLink sobre ele nao regenera o link do produto exato.
    try{if(/^\/(?:sec|social|perfil|profile)(?:\/|$)/i.test(new URL(u).pathname))return false;}catch(e){return false;}
    return Boolean(itemDaUrl(u)||catalogoDaUrl(u));
  };
  const urlsBrutas=Array.isArray(urls)?urls:[];
  urls=urlsBrutas.filter(origemValida);
  if(urlsBrutas.length&&!urls.length){
    const social=urlsBrutas.some(u=>{try{return /^\/(?:sec|social|perfil|profile)(?:\/|$)/i.test(new URL(u).pathname);}catch(e){return false;}});
    registrarDiagnostico(social?'alvo_social_nao_e_anuncio':'alvo_sem_item_catalogo');
  }
  if(!etiqueta)registrarDiagnostico('etiqueta_ausente');
  const cookieBruto=cookieCompletoMl(opcoes.cookie||'');
  const temSsid=Boolean(cookieValorMl(cookieBruto,'ssid'));
  const temCsrf=Boolean(cookieValorMl(cookieBruto,'_csrf'));
  if(!cookieBruto)registrarDiagnostico('cookie_ausente',{temSsid:false,temCsrf:false,temEtiqueta:Boolean(etiqueta)});
  else if(!temSsid)registrarDiagnostico('cookie_incompleto_sem_ssid',{temSsid:false,temCsrf:temCsrf,temEtiqueta:Boolean(etiqueta)});
  else if(!temCsrf)registrarDiagnostico('cookie_incompleto_sem_csrf',{temSsid:true,temCsrf:false,temEtiqueta:Boolean(etiqueta)});
  if(!urls.length||!etiqueta||!cookieBruto||!temSsid||!temCsrf)return{};
  const mapa={}; const faltando=[];
  for(const u of urls){
    const c=cacheLinksMl[chaveCache(u)];
    if(c&&c.expiraEm>agora&&typeof c.link==='string'){
      if(!usuario){registrarDiagnostico('usuario_ausente');faltando.push(u);continue;}
      // CTO-02: cache so TRANSPORTA evidencia vinculada ja verificada
      // (conta/etiqueta/item+catalogo/link/alvo/origem). Cache antigo
      // sem evidencia, expirado ou divergente e miss + verificacao
      // completa. Cache nunca cria registro duravel nem emite
      // origemAtestada sem a tupla (prova circular removida).
      const esperadoCache=esperadoDoAlvo(u);
      const identidadeCache={itemId:itemDaUrl(u)||esperadoCache.itemId,
        catalogoId:catalogoDaUrl(u)||esperadoCache.catalogoId,etiqueta:etiqueta};
      if(!envioSeguro.validarEvidenciaTitularidade(c.evidencia,
          Object.assign({usuario:usuario,link:c.link,
            credencialHash:envioSeguro.hashCredencialMl(etiqueta,opcoes.cookie)},
            identidadeCache))){
        registrarDiagnostico('createLink_cache_sem_evidencia',
          {alvoTipo:tipoAlvo(u),origemAtestada:false,curtoPresente:true});
        delete cacheLinksMl[chaveCache(u)];faltando.push(u);continue;
      }
      try{
        const comprovadaCache=await envioSeguro.titularidadeLinkDuravel(c.link,usuario,'mercadolivre',identidadeCache,Object.assign({},opcoes.registroOpcoes,{etiqueta:etiqueta,credencialHash:envioSeguro.hashCredencialMl(etiqueta,opcoes.cookie)}));
        if(!comprovadaCache)throw Object.assign(new Error('registro nao comprova titularidade'),{codigo:'registro_nao_comprova'});
      }catch(e){registrarDiagnostico(e.codigo||'registro_falhou');delete cacheLinksMl[chaveCache(u)];faltando.push(u);continue;}
      registrarDiagnostico('createLink_cache_sessao_registrado',
        {alvoTipo:tipoAlvo(u),alvoPedido:u,linkGerado:c.link,
         itemId:identidadeCache.itemId,catalogoId:identidadeCache.catalogoId,
         origemAtestada:true,curtoPresente:true,
         origemVerificada:c.evidencia.origemVerificada,
         mesmoCodigoColado:Boolean(opcoes.linkColado&&
           String(opcoes.linkColado).replace(/\/$/,'')===c.link.replace(/\/$/,''))});
      mapa[u]=c.link;
      // Identidade unica (por link): um equivalente comprovado basta;
      // reler o registro duravel de cada forma era latencia sequencial
      // sem prova nova. Keyword (produtos distintos) segue todos.
      if(itemEsperado||catalogoEsperado)return Object.assign({},mapa);
    }
    else{faltando.push(u);delete cacheLinksMl[chaveCache(u)];}
  }
  if(!faltando.length)return Object.assign({},mapa);
  const pedir=async(alvos,timeoutMs)=>{
    const inicioPedir=Date.now();
    const init={method:'POST',headers:headersAfiliadosMl(opcoes,'https://www.mercadolivre.com.br/afiliados/linkbuilder'),body:JSON.stringify({urls:alvos,tag:etiqueta})};
    try{if(typeof AbortSignal!=='undefined'&&AbortSignal.timeout)init.signal=AbortSignal.timeout(timeoutMs||10000);}catch(e){}
    const r=await fetchFn('https://www.mercadolivre.com.br/affiliate-program/api/v2/affiliates/createLink',init);
    const d=await r.json().catch(()=>null);
    const listaBruta=(d&&Array.isArray(d.urls))?d.urls
      :(d&&d.data&&Array.isArray(d.data.urls))?d.data.urls
      :(d&&Array.isArray(d.results))?d.results
      :(d&&d.data&&Array.isArray(d.data.results))?d.data.results
      :(d&&Array.isArray(d.data))?d.data
      :(d&&d.urls&&typeof d.urls==='object')?Object.entries(d.urls).map(([origem,curto])=>({url:origem,short_url:typeof curto==='string'?curto:(curto&&(curto.short_url||curto.url))}))
      :(d&&d.data&&d.data.urls&&typeof d.data.urls==='object')?Object.entries(d.data.urls).map(([origem,curto])=>({url:origem,short_url:typeof curto==='string'?curto:(curto&&(curto.short_url||curto.url))}))
      :[];
    const lista=listaBruta.map(u=>typeof u==='string'?{short_url:u}:(u||{}));
    const codigoResposta=String((d&&(d.code||d.error_code||d.error))||'')
      .replace(/[^A-Za-z0-9_.-]/g,'').slice(0,64);
    // Diagnostico sanitizado: status/forma/codigo, nunca etiqueta,
    // cookie, URL com parametros ou resposta bruta.
    const formaSegura=(v)=>String(v==null||v===''?'':v).replace(/[^A-Za-z0-9_.-]/g,'').slice(0,64)||'-';
    const hostsCurto=[...new Set(lista.map(u=>{
      const bruto=u&&(u.short_url||u.shortUrl||u.shortened_url||u.url);
      try{return new URL(bruto).hostname.toLowerCase();}catch(e){return '-';}
    }))].join(',');
    const errosIndividuais=lista.map(u=>u&&(u.error_code!=null?u.error_code:u.errorCode))
      .filter(v=>v!=null&&v!=='').map(formaSegura).join(',');
    console.log('[ml-createLink] status='+r.status+' alvos='+alvos.length+
      ' lista='+lista.length+' codigo='+(codigoResposta||'-')+
      ' totalSucesso='+(d&&d.total_success!=null?formaSegura(d.total_success):'-')+
      ' totalErro='+(d&&d.total_error!=null?formaSegura(d.total_error):'-')+
      ' errosIndividuais='+(errosIndividuais||'-')+
      ' hostsCurto='+(hostsCurto||'-')+
      ' origemItem='+lista.filter(u=>u&&itemDaUrl(u.origin_url||u.url||'')).length+
      ' longItem='+lista.filter(u=>u&&itemDaUrl(u.long_url||u.longUrl||'')).length+
      ' longSocial='+lista.filter(u=>{try{return /^\/(?:sec|social|perfil|profile)(?:\/|$)/i.test(new URL(u.long_url||u.longUrl||'').pathname);}catch(e){return false;}}).length+
      ' chavesEntrada='+[...new Set(lista.flatMap(u=>u&&typeof u==='object'?Object.keys(u):[]))]
        .filter(k=>/^[A-Za-z0-9_.-]{1,40}$/.test(k)).slice(0,16).join(',')+
      ' item='+(itemEsperado||'-')+' catalogo='+(catalogoEsperado||'-')+' ms='+(Date.now()-inicioPedir)+' tagPresente='+Boolean(etiqueta)+' alvoTipos='+alvos.map(tipoAlvo).join(','));
    registrarDiagnostico(r.ok?(lista.length?'createLink_ok':'createLink_vazio')
      :'createLink_http_'+r.status,{httpStatus:r.status,lista:lista.length,codigoResposta:codigoResposta||null,
        chavesTopo:d&&typeof d==='object'?Object.keys(d).filter(k=>/^[A-Za-z0-9_.-]{1,40}$/.test(k)).slice(0,16):null,
        tipoResposta:Array.isArray(d)?'array':(d&&typeof d==='object'?'objeto':typeof d),
        contentType:String((r.headers&&r.headers.get&&r.headers.get('content-type'))||'').split(';')[0].slice(0,60)||null});
    if(r.status===401||r.status===403)recusadoAuth=true;
    if(!r.ok)return [];
    return lista;
  };
  const curtosRegistrados=new Map(); let recusadoAuth=false;
  const temUtilizavel=()=>faltando.some(u=>mapa[u]);
  try{
    const identidadeUnica=Boolean(itemEsperado||catalogoEsperado);
    if(identidadeUnica){
      // Link colado: primario (permalink) SOZINHO primeiro, exatamente
      // o mecanismo provado do garimpo por palavra-chave. O lote de
      // formas equivalentes (catalogo/pdp_filters/up) nao e esse
      // mecanismo: operacionalmente voltava vazio/sem utilizavel e
      // depois ainda pagava retries sequenciais (>30-60s, 0/4).
      // Sem utilizavel do primario e sem recusa de auth, UM lote com
      // as formas restantes; nunca 4 retries sequenciais identicos.
      registrarDiagnostico('createLink_primario_individual',
        {alvoTipo:tipoAlvo(faltando[0]),alvoIndice:0});
      try{
        const individual=await pedir([faltando[0]],6000);
        await processarLista(individual.map(u=>
          Object.assign({},u,{_alvoPedido:faltando[0]})),[faltando[0]]);
      }catch(e){registrarDiagnostico('createLink_primario_falhou',
        {alvoTipo:tipoAlvo(faltando[0]),alvoIndice:0});}
      const restantes=faltando.slice(1);
      if(!temUtilizavel()&&!recusadoAuth&&restantes.length){
        registrarDiagnostico('createLink_equivalentes_lote',
          {alvoTipo:restantes.map(tipoAlvo).join(',')});
        try{
          const listaEquiv=await pedir(restantes);
          await processarLista(listaEquiv,restantes);
        }catch(e){registrarDiagnostico('createLink_equivalentes_falhou');}
      }
      return Object.assign({},mapa);
    }
    let lista;
    try{lista=await pedir(faltando);}
    catch(e){throw e;}
    // Keyword (produtos distintos): um alvo invalido nao derruba o
    // lote; regenera individualmente os que faltaram, mesmo createLink.
    // Sem repetir createLink apos recusa de auth (401/403) nem alvo
    // sem identidade conhecida, e toda repeticao/evitacao deixa
    // diagnostico sanitizado (tipo/indice, nunca URL/etiqueta).
    if(lista.length<faltando.length&&faltando.length>1){
      const vistos=new Set(lista.map(u=>u&&(u.url||u.original_url||u.originalUrl||u.long_url||u.longUrl)).filter(Boolean));
      for(const alvo of faltando){
        if(vistos.has(alvo))continue;
        const esperadoAlvo=esperadoDoAlvo(alvo);
        const identidadeConhecida=Boolean(esperadoAlvo.itemId||
          esperadoAlvo.catalogoId||itemDaUrl(alvo)||catalogoDaUrl(alvo));
        if(recusadoAuth||!identidadeConhecida){
          registrarDiagnostico('createLink_repeticao_evitada',
            {alvoTipo:tipoAlvo(alvo),alvoIndice:faltando.indexOf(alvo),
             motivo:recusadoAuth?'auth_recusado':'sem_identidade'});
          continue;
        }
        registrarDiagnostico('createLink_individual_repeticao',
          {alvoTipo:tipoAlvo(alvo),alvoIndice:faltando.indexOf(alvo)});
        try{lista=lista.concat((await pedir([alvo])).map(u=>Object.assign({},u,{_alvoPedido:alvo})));}catch(e){}
      }
    }
    await processarLista(lista,faltando);
    return Object.assign({},mapa);
  }catch(e){console.log('[ml-createLink] falhou codigo='+String((e&&(e.codigo||e.code))||'rede').replace(/[^A-Za-z0-9_.-]/g,'').slice(0,64));registrarDiagnostico('createLink_rede');return Object.assign({},mapa);}
  async function processarLista(lista,alvosPedidos){
    // CTO-01: mapeamento requisicao->resposta. Cada entrada so pode
    // ser associada a alvo efetivamente pedido NESTA requisicao
    // (alvosPedidos, ou _alvoPedido de pedido individual). O fallback
    // antigo usava faltando[0] (lista original completa): primario
    // vazio + lote de equivalentes so com curto sem origem associava
    // o curto ao primario, que nem estava no pedido que o gerou.
    // Resolve a origem de cada entrada ANTES de registrar: string
    // exata, ou identidade (item/catalogo) unica quando o ML
    // canonicaliza a origem declarada (slug/pdp_filters recodificado).
    // Indice so dentro do pedido e SEM atestacao. Entradas
    // conflitantes (mesma origem, curtos diferentes) bloqueiam o alvo.
    const pedidos=Array.isArray(alvosPedidos)&&alvosPedidos.length
      ?alvosPedidos:faltando;
    const resolvidas=lista.map((u,i)=>{
      u=u||{};
      const urlEntrada=typeof u.url==='string'?u.url:'';
      const curtoBruto=u.short_url||u.shortUrl||u.shortened_url||u.shortenedUrl||u.meli_url||u.meliUrl||u.affiliate_url||u.affiliateUrl||u.affiliate_link||u.affiliateLink||u.generated_url||u.generatedUrl||u.short_link||u.shortLink||(/meli\.la\//i.test(urlEntrada)?urlEntrada:'')||'';
      const origemDeclarada=(urlEntrada&&!/meli\.la\//i.test(urlEntrada)?urlEntrada:null)||u.origin_url||u.originUrl||u.original_url||u.originalUrl||u.long_url||u.longUrl||u.source_url||u.sourceUrl||u.target_url||u.targetUrl||u.destination_url||u.destinationUrl||u.permalink||null;
      let origem=null; let ambiguo=false;
      if(u._alvoPedido&&faltando.includes(u._alvoPedido))origem=u._alvoPedido;
      else if(origemDeclarada&&pedidos.includes(origemDeclarada))origem=origemDeclarada;
      else if(origemDeclarada){
        const itemD=itemDaUrl(origemDeclarada); const catD=catalogoDaUrl(origemDeclarada);
        if(itemD||catD){
          const candidatos=pedidos.filter(f=>{
            const espF=esperadoDoAlvo(f);
            const itemF=itemDaUrl(f)||espF.itemId; const catF=catalogoDaUrl(f)||espF.catalogoId;
            if(itemD&&itemF&&itemD!==itemF)return false;
            if(catD&&catF&&catD!==catF)return false;
            return Boolean((itemD&&itemD===itemF)||(catD&&catD===catF));
          });
          if(candidatos.length>=1)origem=candidatos[0];
          else if((itemEsperado||catalogoEsperado)&&
            (!itemD||!itemEsperado||itemD===itemEsperado)&&
            (!catD||!catalogoEsperado||catD===catalogoEsperado)&&
            ((itemD&&itemD===itemEsperado)||(catD&&catD===catalogoEsperado))){
            // Origem declarada atesta a identidade unica exata, mas
            // a forma declarada nao estava neste pedido (ex.: lote de
            // equivalentes responde declarando o permalink): associa
            // ao equivalente EFETIVAMENTE pedido, nunca ao alvo fora
            // do pedido (CTO-01).
            const equivalentes=pedidos.filter(f=>
              (itemDaUrl(f)&&itemEsperado&&itemDaUrl(f)===itemEsperado)||
              (catalogoDaUrl(f)&&catalogoEsperado&&catalogoDaUrl(f)===catalogoEsperado));
            if(equivalentes.length)origem=equivalentes[0];
          }
          // Alvos do mesmo item/catalogo (permalink, catalogo,
          // pdp_filters) nao sao ambiguidade de produto: a origem
          // declarada canonicalizada casa com a identidade unica.
        }
      }
      // Sem origem declarada, associacao so dentro do pedido:
      // pedido individual (inequivoco), mesmo tamanho (posicional),
      // ou identidade unica (formas equivalentes do mesmo anuncio:
      // representante e o primeiro alvo pedido NESTE lote, nunca um
      // alvo fora dele). Produtos distintos com 1 curto sem origem
      // de varios pedidos e ambiguo: nao presume o primeiro.
      // Origem declarada que nao casa com o pedido nao cai no
      // fallback: bloqueia como sem origem.
      if(!origem&&!origemDeclarada){
        if(pedidos.length===1)origem=pedidos[0];
        else if(lista.length===pedidos.length&&
          !lista.some(x=>x&&x._alvoPedido))origem=pedidos[i];
        else if(lista.length===1&&(itemEsperado||catalogoEsperado))origem=pedidos[0];
        else if(lista.length===1)ambiguo=true;
      }
      return {u:u,curtoBruto:curtoBruto,origemDeclarada:origemDeclarada,
        origem:origem,ambiguo:ambiguo};
    });
    let resolvidasFinais=resolvidas;
    if(itemEsperado||catalogoEsperado){
      const vistosEquivalentes=new Set(); resolvidasFinais=[];
      for(const r of resolvidas){
        if(r.origem&&r.curtoBruto){
          if(vistosEquivalentes.has(r.origem)){registrarDiagnostico('createLink_equivalente_ignorado',{alvoTipo:tipoAlvo(r.origem),alvoIndice:faltando.indexOf(r.origem),curtoPresente:true});continue;}
          vistosEquivalentes.add(r.origem);
        }
        resolvidasFinais.push(r);
      }
    }
    const curtosPorOrigem={};
    resolvidasFinais.forEach(r=>{if(r.origem&&r.curtoBruto){
      (curtosPorOrigem[r.origem]=curtosPorOrigem[r.origem]||new Set()).add(r.curtoBruto);}});
    for(let i=0;i<resolvidasFinais.length;i++){
      // Identidade unica: primeiro equivalente registrado+relido
      // encerra; registrar os demais era latencia sequencial no
      // registro duravel (buscar+gravar+reler por forma) sem prova
      // nova -- causa de >60s mesmo com createLink respondendo.
      if((itemEsperado||catalogoEsperado)&&temUtilizavel()){
        registrarDiagnostico('createLink_equivalente_ignorado',
          {alvoTipo:resolvidasFinais[i].origem?tipoAlvo(resolvidasFinais[i].origem):null,
           alvoIndice:resolvidasFinais[i].origem?faltando.indexOf(resolvidasFinais[i].origem):null,
           curtoPresente:Boolean(resolvidasFinais[i].curtoBruto)});
        continue;
      }
      const u=resolvidasFinais[i].u;
      let curto=resolvidasFinais[i].curtoBruto;
      const origemDeclarada=resolvidasFinais[i].origemDeclarada;
      const origem=resolvidasFinais[i].origem;
      const chavesEntrada=Object.keys(u).filter(k=>/^[A-Za-z0-9_.-]{1,40}$/.test(k)).slice(0,16);
      const diagEntrada={lista:lista.length,chavesEntrada:chavesEntrada,
        origemDeclaradaPresente:Boolean(origemDeclarada),
        curtoPresente:Boolean(curto),
        alvoTipo:origem?tipoAlvo(origem):null,alvoIndice:origem?faltando.indexOf(origem):null};
      if(resolvidasFinais[i].ambiguo){registrarDiagnostico('createLink_origem_ambigua',diagEntrada);continue;}
      const erroIndividual=u.error_code!=null?u.error_code:u.errorCode;
      if(!curto&&erroIndividual!=null&&erroIndividual!==''){
        registrarDiagnostico('createLink_erro_individual',
          Object.assign({codigoResposta:String(erroIndividual)
            .replace(/[^A-Za-z0-9_.-]/g,'').slice(0,64)},diagEntrada));
        continue;
      }
      if(!origem||!curto){registrarDiagnostico('createLink_sem_origem_ou_curto',diagEntrada);continue;}
      if(curtosPorOrigem[origem]&&curtosPorOrigem[origem].size>1){
        registrarDiagnostico('createLink_origem_conflitante',diagEntrada);continue;}
      let hostOk=false;
      try{const parsed=new URL(curto);const host=parsed.hostname.toLowerCase();
        // Formato real do createLink: short_url em
        // mercadolivre.com/sec/<codigo> (logs fc06316: 18/18
        // rejeitados pelo host). Mesmo codigo, normalizado para
        // meli.la/<codigo>; host parecido/sec sem codigo bloqueia.
        const sec=parsed.pathname.match(/^\/sec\/([A-Za-z0-9_-]+)\/?$/);
        hostOk=parsed.protocol==='https:'&&!parsed.username&&!parsed.password&&
          ((host==='meli.la'||host==='www.meli.la')||
           (sec&&(host==='mercadolivre.com'||host==='www.mercadolivre.com'||
             host==='mercadolivre.com.br'||host==='www.mercadolivre.com.br')));
        if(hostOk)curto='https://meli.la/'+(sec?sec[1]:parsed.pathname.replace(/^\//,''));}catch(e){}
      if(!hostOk){registrarDiagnostico('createLink_curto_host_invalido',diagEntrada);continue;}
      const itemOrigem=itemDaUrl(origem);
      const catalogoOrigem=catalogoDaUrl(origem);
      // item_id da resposta tambem numerico (numero/digitos sem MLB).
      const itemRetornoBruto=String(u.item_id||u.itemId||'').trim().toUpperCase();
      const itemRetornoNorm=/^MLB\d{6,}$/.test(itemRetornoBruto)
        ?itemRetornoBruto
        :(/^\d{6,}$/.test(itemRetornoBruto)?'MLB'+itemRetornoBruto:null);
      const itemRetorno=itemRetornoNorm&&itemRetornoNorm!==catalogoOrigem
        ?itemRetornoNorm:itemDaUrl(origemDeclarada||'');
      const catalogoRetorno=catalogoDaUrl(origemDeclarada||'') ||
        (/^MLBU?\d{6,}$/i.test(String(u.catalog_id||u.catalogId||u.product_id||''))?String(u.catalog_id||u.catalogId||u.product_id).toUpperCase():null);
      const esperadoOrigem=esperadoDoAlvo(origem);
      const itemRegistro=itemOrigem||esperadoOrigem.itemId;
      const catalogoRegistro=catalogoOrigem||esperadoOrigem.catalogoId;
      if(itemRetorno&&itemRegistro&&itemRetorno!==itemRegistro){registrarDiagnostico('createLink_item_divergente',diagEntrada);continue;}
      if(catalogoRetorno&&catalogoRegistro&&catalogoRetorno!==catalogoRegistro){registrarDiagnostico('createLink_catalogo_divergente',diagEntrada);continue;}
      // Atestacao do createLink (contrato real): a origem DECLARADA
      // na response tem item/catalogo exatamente iguais ao esperado.
      // E a prova de geracao cookie+etiqueta para o alvo exato; o
      // codigo regenerado nao precisa ser igual ao colado. Sem
      // origem declarada (so indice), nao ha atestacao.
      // Identidade declarada pode vir em qualquer campo da entrada
      // (url/origin_url/long_url/item_id): logs a01969d mostraram
      // origin_url so-catalogo + redirect social sem identidade em
      // massa. Campo com item exato atesta; divergencia entre campos
      // bloqueia (nunca escolhe o conveniente).
      const declaradas=[u.url,u.origin_url,u.originUrl,u.original_url,
        u.originalUrl,u.long_url,u.longUrl,u.source_url,u.sourceUrl,
        u.target_url,u.targetUrl,u.destination_url,u.destinationUrl,
        u.permalink].filter(x=>typeof x==='string'&&x&&!/meli\.la\//i.test(x));
      const itensDeclarados=[...new Set(declaradas.map(x=>itemDaUrl(x)).filter(Boolean))];
      const catalogosDeclarados=[...new Set(declaradas.map(x=>catalogoDaUrl(x)).filter(Boolean))];
      if(itensDeclarados.length>1||catalogosDeclarados.length>1){
        registrarDiagnostico('createLink_origem_conflitante',diagEntrada);continue;}
      const itemDeclarado=itensDeclarados[0]||itemRetorno||null;
      const catalogoDeclarado=catalogosDeclarados[0]||catalogoRetorno||null;
      // CTO-03: item esperado conhecido exige item DECLARADO exato;
      // resposta que declara so catalogo nao vira prova do item.
      const origemAtestada=Boolean((origemDeclarada||itemDeclarado||catalogoDeclarado)&&(itemDeclarado||catalogoDeclarado)&&
        (!itemDeclarado||!itemRegistro||itemDeclarado===itemRegistro)&&
        (!catalogoDeclarado||!catalogoRegistro||catalogoDeclarado===catalogoRegistro)&&
        (itemRegistro
          ? itemDeclarado===itemRegistro
          : catalogoDeclarado===catalogoRegistro));
      diagEntrada.origemIdentidadeConfere=origemAtestada;
      if(!usuario){registrarDiagnostico('usuario_ausente');continue;}
      const mesmoCodigoColado=Boolean(opcoes.linkColado&&String(opcoes.linkColado).replace(/\/$/,'')===curto.replace(/\/$/,''));
      // CTO-02: sem origem declarada atestada nao ha evidencia: o
      // curto volta ao chamador (a central ainda pode provar pelo
      // redirect regenerado), mas NAO grava registro duravel nem
      // cache. Era esse registro/cache sem prova que a busca
      // seguinte promovia a origemAtestada:true (prova circular).
      if(!origemAtestada){
        registrarDiagnostico('createLink_sem_atestacao_origem',
          Object.assign({origemAtestada:false,origemVerificada:null,
            mesmoCodigoColado:mesmoCodigoColado,informativo:true},diagEntrada));
        mapa[origem]=curto;
        continue;
      }
      // CTO-03: evidencia carrega so o que a fonte comprovou
      // (declarado), nunca completa com o esperado.
      const evidencia={usuario:usuario,etiqueta:etiqueta,
        itemId:itemDeclarado||null,catalogoId:catalogoDeclarado||null,
        linkGerado:curto,alvoPedido:origem,
        origemVerificada:'createLink_origem_declarada',
        // OS-006 V2: hash das credenciais efetivamente usadas nesta
        // geracao (cookie do createLink), capturado na origem.
        credencialHash:require('./envioSeguro').hashCredencialMl(etiqueta,opcoes.cookie),
        verificadoEm:new Date().toISOString(),versaoCodigo:'os001d-cto02'};
      // Mesmo curto ja registrado nesta chamada para a MESMA
      // identidade: reaproveita a evidencia sem nova ida ao registro.
      // Mesmo curto para identidade diferente e conflito: bloqueia.
      const identidadeCurto=[itemRegistro||null,catalogoRegistro||null];
      if(curtosRegistrados.has(curto)){
        const registrada=curtosRegistrados.get(curto);
        const compativel=identidadeCurto.some((v,i)=>v&&registrada.identidade[i]&&v===registrada.identidade[i])&&
          identidadeCurto.every((v,i)=>!v||!registrada.identidade[i]||v===registrada.identidade[i]);
        if(compativel){
          registrarDiagnostico('createLink_curto_ja_registrado',
            Object.assign({alvoPedido:origem,linkGerado:curto,
              itemId:itemRegistro,catalogoId:catalogoRegistro,
              origemAtestada:true,
              origemVerificada:registrada.evidencia.origemVerificada},diagEntrada));
          mapa[origem]=curto;
          gravarCacheLinkMl(chaveCache(origem),{link:curto,expiraEm:agora+TTL,
            evidencia:registrada.evidencia});
        }else{
          registrarDiagnostico('createLink_curto_conflito_identidade',diagEntrada);
        }
        continue;
      }
      try{
        const salvo=await envioSeguro.registrarLinkGeradoServidor({link:curto,usuario:usuario,marketplace:'mercadolivre',itemId:itemRegistro,catalogoId:catalogoRegistro,etiqueta:etiqueta,evidencia:evidencia,fonte:'createLink-conta-autenticada'},opcoes.registroOpcoes);
        if(!salvo)throw Object.assign(new Error('registro sem identidade'),{codigo:'registro_sem_identidade'});
        const comprovada=await envioSeguro.titularidadeLinkDuravel(curto,usuario,'mercadolivre',{itemId:itemRegistro,catalogoId:catalogoRegistro},Object.assign({},opcoes.registroOpcoes,{etiqueta:etiqueta,credencialHash:evidencia.credencialHash}));
        if(!comprovada)throw Object.assign(new Error('registro nao comprova titularidade'),{codigo:(salvo&&salvo.schemaFallback)?'registro_schema_sem_evidencia':'registro_nao_comprova'});
      }catch(e){console.log('[link-registro] codigo='+(e.codigo||'erro'));registrarDiagnostico(e.codigo||'registro_falhou',Object.assign({registroCodigo:e.codigo||'registro_falhou'},diagEntrada));continue;}
      registrarDiagnostico('createLink_origem_atestada',
        Object.assign({alvoPedido:origem,linkGerado:curto,
          itemId:itemRegistro,catalogoId:catalogoRegistro,
          origemAtestada:true,
          origemVerificada:'createLink_origem_declarada',
          mesmoCodigoColado:mesmoCodigoColado,informativo:true},diagEntrada));
      mapa[origem]=curto;
      curtosRegistrados.set(curto,{identidade:identidadeCurto,evidencia:evidencia});
      gravarCacheLinkMl(chaveCache(origem),{link:curto,expiraEm:agora+TTL,
        evidencia:evidencia});
    }
  }
} function numeroMl(v){if(typeof v==='number')return v;if(v&&typeof v==='object')return numeroMl(v.amount||v.value||v.price||0);const n=Number(String(v||'').replace(/[^0-9,.-]/g,'').replace('.','').replace(',','.'));return isFinite(n)?n:0;} function extrairPolycardsMl(dados,etiqueta,limite){const achados=[];const vistos={};function andar(o){if(!o||achados.length>=limite)return;if(Array.isArray(o)){o.forEach(andar);return;}if(typeof o!=='object')return;const nome=(typeof o.title==='string'?o.title:'')||o.name||o.product_title||profundoMl(o,['title','name','product_title','headline'],0);const preco=numeroMl(o.price||o.sale_price||o.current_price)||precoProfundoMl(o,0);const url=o.permalink||o.product_url||o.url||o.link||profundoMl(o,['permalink','product_url','url','link'],0);const id=String(o.item_id||o.product_id||o.id||profundoMl(o,['item_id','product_id'],0)||'');const foto=o.image||o.thumbnail||o.picture||o.photo||o.image_url||profundoMl(o,['image','thumbnail','picture','photo','image_url','src'],0);if(nome&&preco>0&&(url||id)&&!/account verification|gz\//i.test(nome+' '+url)){const chave=id||url||nome;if(!vistos[chave]){vistos[chave]=1;const linkBase=url||('https://produto.mercadolivre.com.br/'+id.replace(/^(MLB)(\d+)$/,'$1-$2'));const link=linkComissaoMl(linkBase,etiqueta);const p={id:id||chave,marketplace:'mercadolivre',nome:String(nome),preco:preco,precoAntigo:(function(){var v=null;(function andar2(x,p){if(v||!x||typeof x!=='object'||p>6)return;['original_price','previous_price','list_price','regular_amount','precoAntigo','precoOriginal'].forEach(function(k){if(!v){var n=numeroMl(x[k]);if(n>preco)v=n;}});Object.keys(x).forEach(function(k){andar2(x[k],p+1);});})(o,0);return v;})(),imagem:fotoMl(o,0)||(typeof foto==='string'?foto:''),link:link,linkAfiliado:link,etiqueta:etiqueta,urlOriginal:linkBase};p.mensagemPreview=formatarOfertaMercadoLivre(p,link,null);achados.push(p);}}Object.keys(o).forEach(function(k){andar(o[k]);});}andar(dados);return achados;} async function buscarHubAfiliadosMl(termo,limite,opcoes,fetchFn,offsetHub){const initHub={method:'POST',headers:headersAfiliadosMl(opcoes),body:JSON.stringify({search:termo,sort:'relevance',filters:[],offset:offsetHub||0})};try{if(typeof AbortSignal!=='undefined'&&AbortSignal.timeout)initHub.signal=AbortSignal.timeout(8000);}catch(e){}const r=await fetchFn('https://www.mercadolivre.com.br/affiliate-program/api/hub/search?is_affiliate=true&device=desktop',initHub);console.log('[garimpo-ml] hub status='+r.status+' cookieNomes='+nomesCookieMl(opcoes.cookie).join(',')+' csrf='+(nomesCookieMl(opcoes.cookie).includes('_csrf')?'sim':'nao'));if(r.status===401||r.status===403){const e=new Error('Sessao do Mercado Livre expirada ou bloqueada. Cole um cookie novo em Configuracoes e tente de novo.');e.codigo='ML_COOKIE_EXPIRADO';e.httpStatus=r.status;throw e;}if(!r.ok){const e=new Error('Nao foi possivel buscar no Mercado Livre agora. Tente novamente em instantes.');e.codigo='HUB_HTTP_'+r.status;e.httpStatus=r.status;throw e;}const dados=await r.json().catch(()=>null);let produtos=extrairPolycardsMl(dados,opcoes.etiqueta,limite);console.log('[garimpo-ml] hub produtos='+produtos.length+' comFoto='+produtos.filter(p=>p.imagem).length+' '+resumoSeguroMl(dados)+' chavesPolycard='+Array.from(chavesMl(dados&&dados.polycard_client_model,0)).slice(0,80).join(',')+' fotoTemplate='+String(dados&&dados.polycard_client_model&&dados.polycard_client_model.polycard_context&&dados.polycard_client_model.polycard_context.picture_template||'').slice(0,160)+' fotoPrefix='+String(dados&&dados.polycard_client_model&&dados.polycard_client_model.polycard_context&&dados.polycard_client_model.polycard_context.url_prefix||'').slice(0,120)+' picturesExemplo='+JSON.stringify(dados&&dados.polycard_client_model&&dados.polycard_client_model.polycards&&dados.polycard_client_model.polycards[0]&&dados.polycard_client_model.polycards[0].pictures||null).slice(0,220));if(!produtos.length){const e=new Error('Nenhum produto encontrado no Mercado Livre. Confira a etiqueta e o cookie salvos em Configuracoes.');e.codigo='HUB_VAZIO_'+r.status;e.httpStatus=r.status;throw e;}const diagKw=[];const identidadesKw={};const alvoKw=function(p){/* Card so-catalogo + item conhecido: pedir createLink do anuncio exato (produto/MLB-item), nao do catalogo. Geracao do catalogo nao prova o item (CTO-03) e o redirect cai em /social sem identidade (logs a01969d: 597 pendentes). */const item=String(p.itemId||'').toUpperCase();if(/^MLB\d{6,}$/.test(item)&&item!==String(p.catalogoId||'').toUpperCase()&&!/pdp_filters|wid=|item_id=|produto\.mercadolivre/i.test(String(p.urlOriginal||'')))return 'https://produto.mercadolivre.com.br/'+item.replace(/^(MLB)(\d+)$/,'$1-$2')+'-_JM';return p.urlOriginal;};produtos.forEach(function(p){p.__alvoCreateLink=alvoKw(p);identidadesKw[p.__alvoCreateLink]={itemId:p.itemId||null,catalogoId:p.catalogoId||null};});const mapa=opcoes&&opcoes.semCriarLinks?{}:await criarLinksAfiliadosMl(produtos.map(p=>p.__alvoCreateLink),Object.assign({},opcoes,{diagnosticoTitularidade:diagKw,identidadesEsperadasPorUrl:identidadesKw}),fetchFn);produtos.forEach(function(p){/* CTO-05: mesmo criterio final do link: titularidade so com atestacao do proprio link/alvo; diagnostico de outro candidato nao prova. */const curtoKw=mapa[p.__alvoCreateLink]||mapa[p.urlOriginal];const atestadoKw=Boolean(curtoKw)&&diagKw.some(function(d){return d.origemAtestada===true&&(d.origemVerificada==='createLink_origem_declarada'||d.origemVerificada==='redirect_regenerado_confere')&&d.linkGerado===curtoKw&&(d.alvoPedido===p.__alvoCreateLink||d.alvoPedido===p.urlOriginal);});if(curtoKw){p.link=curtoKw;p.linkAfiliado=p.link;}p.titularidadeComprovada=atestadoKw;if(!atestadoKw){p.motivoTitularidade='Titularidade do link não comprovada nesta conta: o createLink não atestou a origem deste anúncio exato. Gere o link novamente pelo garimpo da sua conta.';p.mensagemPreview='';/* Tentativa ja feita+diagnosticada: camadas externas nao repetem createLink sem identidades/diagnostico. Keyword com curto sobrescreve com o diag do redirect. */if(!(opcoes&&opcoes.semCriarLinks)){p.diagnosticoTitularidadeDetalhe=[{codigo:curtoKw?'createLink_sem_atestacao_origem':'createLink_sem_curto',origemAtestada:false,origemVerificada:null,redirectDestinoTipo:null,redirectHops:0,registroCodigo:null}];p.diagnosticoTitularidade=[p.diagnosticoTitularidadeDetalhe[0].codigo];}}else{p.mensagemPreview=formatarOfertaMercadoLivre(p,p.link,null);}});return{termo:termo,total:produtos.length,envioHabilitado:false,produtos:produtos};} function analisarLinkMl(link){const texto=String(link||'').trim();const idMatch=texto.match(/MLB-?(\d{6,})/i);const id=idMatch?('MLB'+idMatch[1]):'';let slug='';try{const u=new URL(texto);const partes=u.pathname.split('/').filter(Boolean);slug=partes.find(p=>p.includes('-')&&!/^MLB/i.test(p))||partes[partes.length-1]||'';if(/^MLB-/i.test(slug))slug=slug.replace(/^MLB-\d+-?/i,'');}catch(e){}slug=slug.replace(/-_JM.*$/i,'').replace(/\.html$/i,'');const nome=slug?slug.replace(/-/g,' ').replace(/\b\w/g,c=>c.toUpperCase()):'';return{id:id,nome:nome,url:texto};} async function produtoPorLinkMl(link,opcoes,fetchFn){fetchFn=fetchFn||fetch;const info=analisarLinkMl(link);if(!/mercadolivre\.com\.br|meli\.la/i.test(info.url))throw new Error('Cole um link de produto do Mercado Livre.');if(info.nome){try{const busca=await buscarHubAfiliadosMl(info.nome,20,opcoes,fetchFn);const achado=busca.produtos.find(p=>info.id&&String(p.id).replace('-','')===info.id)||(!info.id&&info.nome.includes(' ')?busca.produtos.find(p=>String(p.nome||p.titulo||'').toLowerCase().includes(info.nome.split(' ')[0].toLowerCase())):null);if(achado)return{termo:link,total:1,envioHabilitado:false,produtos:[achado]};}catch(e){console.log('[garimpo-ml] hub por link falhou');}}const mapa=await criarLinksAfiliadosMl([info.url],opcoes,fetchFn);const comissao=mapa[info.url]||linkComissaoMl(info.url,opcoes.etiqueta);const p={id:info.id||info.url,marketplace:'mercadolivre',nome:info.nome||'Produto Mercado Livre',preco:0,precoAntigo:null,imagem:'',link:comissao,linkAfiliado:comissao,etiqueta:opcoes.etiqueta,urlOriginal:info.url};p.mensagemPreview=formatarOfertaMercadoLivre(p,comissao,null);return{termo:link,total:1,envioHabilitado:false,produtos:[p]};} async function buscarApiComCookieMl(termo,limite,opcoes,fetchFn){try{const r=await fetchFn(API+'/sites/MLB/search?q='+encodeURIComponent(termo)+'&limit='+limite,{headers:{Cookie:opcoes.cookie,accept:'application/json','User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36'}});console.log('[garimpo-ml] api status='+r.status);if(!r.ok)return null;const dados=await r.json().catch(()=>null);const itens=(dados&&dados.results)||[];if(!itens.length)return null;const produtos=itens.slice(0,limite).map(function(item){const p=normalizarProduto(item);const link=linkComissaoMl(item.permalink||p.link,opcoes.etiqueta);p.link=link;p.linkAfiliado=link;p.etiqueta=opcoes.etiqueta;p.mensagemPreview=formatarOfertaMercadoLivre(p,link,null);return p;});return{termo:termo,total:produtos.length,envioHabilitado:false,produtos:produtos};}catch(e){console.log('[garimpo-ml] api falhou');return null;}} async function buscarProdutosMercadoLivre(termo,limite,opcoes,fetchFn){opcoes=Object.assign({},opcoes||{});if(opcoes.etiqueta&&typeof opcoes.etiqueta==='object')opcoes.etiqueta=String(opcoes.etiqueta.mlEtiqueta||opcoes.etiqueta.etiquetaMl||opcoes.etiqueta.etiqueta||opcoes.etiqueta.tagMl||opcoes.etiqueta.tag||'').replace(/^.*\/social\//,'').split(/[/?#]/)[0];fetchFn=fetchFn||opcoes.fetchFn||fetch;const resultado=/mercadolivre\.com\.br|meli\.la/i.test(String(termo||''))&&opcoes.etiqueta&&opcoes.cookie?await produtoPorLinkMl(termo,opcoes,fetchFn):await buscarProdutosMercadoLivreInterno(termo,limite,opcoes,fetchFn);return Array.isArray(resultado)?resultado:(resultado.produtos||[]);} async function buscarProdutosMercadoLivreInterno(termo, limite, opcoes) {
  opcoes = opcoes || {};
  const busca = String(termo || '').trim();
  if (!busca) { const e = new Error('Informe o termo de busca.'); e.status = 400; throw e; }
  const qtd = Math.min(20, Math.max(1, Number(limite) || 5));
  const fetchBrutoKw = opcoes.fetchFn || fetch;
  const fetchFn = function (url, init) {
    init = Object.assign({}, init || {});
    try { if (!init.signal && typeof AbortSignal !== 'undefined' && AbortSignal.timeout) init.signal = AbortSignal.timeout(8000); } catch (e) {}
    return fetchBrutoKw(url, init);
  };
  if(opcoes.etiqueta&&opcoes.cookie){try{try{try{return await buscarHubAfiliadosMl(busca,qtd,opcoes,fetchFn);}catch(erroHub){console.log('[garimpo-ml] hub falhou');return await buscarComCookieMl(busca, qtd, opcoes, fetchFn);}}catch(erroHtml){const viaApi=await buscarApiComCookieMl(busca,qtd,opcoes,fetchFn);if(viaApi)return viaApi;console.log('[garimpo-ml] html falhou: '+String(erroHtml&&erroHtml.message||erroHtml).slice(0,120));throw erroHtml;}}catch(e){const c=configuracao(opcoes.env);if(!c.accessToken&&!c.clientId)throw e;}} const token = opcoes.token || await obterToken(opcoes.env, fetchFn, opcoes.oauthUsuario || opcoes.usuario);
  const url = API + '/sites/MLB/search?q=' + encodeURIComponent(busca) + '&limit=' + qtd;
  const r = await fetchFn(url, { headers: { authorization: 'Bearer ' + token, accept: 'application/json' } });
  const dados = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error('Busca no Mercado Livre falhou (HTTP ' + r.status + ').'); e.status = (r.status === 401 || r.status === 403) ? 503 : 502; throw e; }
  const vistos = new Set(); const produtos = [];
  for (const item of (dados.results || [])) { if (!item || !item.id || vistos.has(item.id)) continue; vistos.add(item.id); produtos.push(normalizarProduto(item)); }
  return { termo: busca, total: produtos.length, envioHabilitado: false, produtos: produtos };
}
function paresCookieMl(c){let b=String(c||'').trim(),p=[];if(b[0]==='['){try{JSON.parse(b).forEach(function(x){if(x&&x.name)p.push([String(x.name),String(x.value==null?'':x.value)]);});return p;}catch(e){}}b.split(';').forEach(function(x){const i=x.indexOf('=');if(i>0)p.push([x.slice(0,i).trim(),x.slice(i+1).trim()]);});return p.filter(function(x){return x[0];});}function nomesCookieMl(c){const v=new Set(),n=[];paresCookieMl(c).forEach(function(p){if(!v.has(p[0])){v.add(p[0]);n.push(p[0]);}});return n;}function cookieCompletoMl(c){const v=new Map();paresCookieMl(c).forEach(function(x){if(x[1])v.set(x[0],x[1]);});return Array.from(v.entries()).map(function(p){return p[0]+'='+p[1];}).join('; ');}function resumoSeguroMl(d){if(!d||typeof d!=='object')return String(d||'');return Object.keys(d).map(function(k){const v=d[k];return Array.isArray(v)?k+'Len='+v.length:k+'='+(v&&typeof v==='object'?'object':String(v));}).join(' ');}function profundoMl(o,fn){if(!o||typeof o!=='object')return null;const r=fn(o);if(r)return r;for(const k of Object.keys(o)){const x=profundoMl(o[k],fn);if(x)return x;}return null;}function extrairPolycardsMl(dados,etiqueta,limite){const lista=(dados&&Array.isArray(dados.polycards))?dados.polycards:((dados&&dados.polycard_client_model&&Array.isArray(dados.polycard_client_model.polycards))?dados.polycard_client_model.polycards:[]);return lista.slice(0,Number(limite)||lista.length).map(function(card){const nome=profundoMl(card,function(o){return o.title&&o.title.text?o.title.text:null;})||card.title||card.nome||'';const preco=Number(profundoMl(card,function(o){return o.price&&o.price.amount!=null?o.price.amount:null;}))||Number(card.price)||0;const imagem=profundoMl(card,function(o){return o.pictures&&o.pictures[0]&&(o.pictures[0].url||o.pictures[0].secure_url)?(o.pictures[0].url||o.pictures[0].secure_url):null;})||card.imageUrl||card.imagem||'';const link=card.permalink||card.link||card.productLink||profundoMl(card,function(o){return o.permalink||null;})||'';return{id:card.id||'',marketplace:'mercadolivre',nome:nome,productName:nome,preco:preco,price:preco,imagem:imagem,imageUrl:imagem,link:link,productLink:link,etiqueta:etiqueta||''};}).filter(function(p){return p.nome&&p.preco>0;});} module.exports = { cookieCompletoMl, nomesCookieMl, resumoSeguroMl, extrairPolycardsMl, extrairProdutosHtmlMl, buscarComCookieMl, buscarHubAfiliadosMl, produtoPorLinkMl, analisarLinkMl, extrairPolycardsMl, statusMercadoLivre, buscarProdutosMercadoLivre, normalizarProduto };

/* Lucas 21/12/2026: busca ML intermitente - uma nova tentativa em falha transitoria (rede, 429/5xx ou resposta vazia), com log seguro (sem cookie, sem etiqueta e sem termo) e sem apagar a credencial salva. */
(function(){
var buscarHubOriginalMl=buscarHubAfiliadosMl;
buscarHubAfiliadosMl=async function(termo,limite,opcoes,fetchFn,offsetHub){
var ultimoErro=null;
for(var tentativa=1;tentativa<=2;tentativa++){
try{
var resultado=await buscarHubOriginalMl(termo,limite,opcoes,fetchFn,offsetHub);
if(tentativa>1)console.log('[garimpo-ml] hub recuperou na tentativa '+tentativa+' produtos='+((resultado&&resultado.produtos&&resultado.produtos.length)||0));
return resultado;
}catch(erro){
ultimoErro=erro;
var mensagem=String(erro&&erro.message||erro||'');
var transitorio=/tente novamente|fetch|network|socket|econn|429|502|503|504/i.test(mensagem)&&!/timeout|abort/i.test(mensagem+' '+String(erro&&erro.name||''));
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
if(titulo&&opcoes.etiqueta&&opcoes.cookie){try{var hub=await buscarHubAfiliadosMl(titulo,5,opcoes,fetchFn||fetch);var candidatos=(hub&&hub.produtos)||[];var escolhido=candidatos.find(function(p){return itemId&&String(p.url||p.link||'').indexOf(itemId)>=0;});if(escolhido){comissao=Number(escolhido.comissao)||0;linkAfiliado=escolhido.linkAfiliado||escolhido.link||'';if(!preco)preco=Number(escolhido.preco)||0;if(!imagem)imagem=escolhido.imagem||'';}logSeguroMl('hub por titulo expandido','produtos='+candidatos.length+' comissao='+(comissao?'sim':'nao'));}catch(erro){logSeguroMl('hub por titulo expandido falhou','motivo='+String(erro&&erro.message||erro));}}
if(!titulo||!preco||!imagem){try{var antigo=await produtoPorLinkOriginalMl(urlFinal,opcoes,fetchFn);var p0=antigo&&antigo.produtos&&antigo.produtos[0];if(p0){titulo=titulo||(/^[A-Za-z0-9]{6,10}$/.test(p0.nome||'')?'':p0.nome||'');preco=preco||Number(p0.preco)||0;imagem=imagem||p0.imagem||'';comissao=comissao||Number(p0.comissao)||0;linkAfiliado=linkAfiliado||p0.linkAfiliado||'';}}catch(e){}}
if(!linkAfiliado&&typeof linkComissaoMl==='function'&&opcoes.etiqueta){try{linkAfiliado=linkComissaoMl(urlProduto,opcoes.etiqueta)||'';}catch(e){}}
var produto={id:itemId||String(urlProduto),nome:titulo||nomeInfo||'Produto Mercado Livre',preco:preco,imagem:imagem,url:urlProduto,link:linkAfiliado||urlProduto,linkAfiliado:linkAfiliado||'',comissao:comissao,plataforma:'mercadolivre',marketplace:'mercadolivre',origem:'link-expandido'};
logSeguroMl('produto link ml','titulo='+(produto.nome?'sim':'nao')+' preco='+(produto.preco>0?'sim':'nao')+' foto='+(produto.imagem?'sim':'nao')+' comissao='+(produto.comissao?'sim':'nao')+' meli='+(String(produto.linkAfiliado).indexOf('meli.la')>=0?'sim':'nao'));
return {produtos:[produto],plataforma:'mercadolivre'};};
if(typeof module!=='undefined'&&module.exports){module.exports.produtoPorLinkMl=produtoPorLinkMl;module.exports.extrairPolycardsMl=extrairPolycardsMl;module.exports.expandirLinkMl=expandirLinkMl;}
})();

(function(){
function numMl(v){
if(typeof v==='number')return isFinite(v)?v:0;
if(v&&typeof v==='object'){
if(v.fraction!=null)return numMl(v.fraction)+(Number(v.cents)||0)/100;
return numMl(v.value!=null?v.value:(v.amount!=null?v.amount:v.price));
}
var s=String(v==null?'':v).trim().replace(/R\$/gi,'').replace(/\s+/g,'');
if(s.indexOf(',')>=0)s=s.replace(/\./g,'').replace(',','.');
else if(/^\d{1,3}(\.\d{3})+$/.test(s))s=s.replace(/\./g,'');
var n=Number(s);return isFinite(n)?n:0;
}
function andarMl(no,fn,prof,pai){if(prof>12)return;if(Array.isArray(no)){no.forEach(function(x){if(typeof x==='string')fn(pai,x,pai);else andarMl(x,fn,prof+1,pai);});return;}if(!no||typeof no!=='object')return;Object.keys(no).forEach(function(k){fn(k,no[k],pai);andarMl(no[k],fn,prof+1,k);});}
var extrairAnteriorMl=extrairPolycardsMl;
extrairPolycardsMl=function(dados,etiqueta,limite){
var cards=[];andarMl(dados,function(k,v){if(k==='polycards'&&Array.isArray(v))v.forEach(function(c){cards.push(c);});},0,'');
if(!cards.length){try{return extrairAnteriorMl(dados,etiqueta,limite);}catch(e){return [];}}
var produtos=[],vistos={};
cards.forEach(function(card){
var titulo='',preco=0,precoAntigo=0,imagem='',url='',produtoId='',itemId='',comissao=0,pixExplicito=false,pixRotuloCurto=false,precoAlternativo=0,parcelas=null;
andarMl(card,function(k,v,pai){var chave=String(k).toLowerCase();
if(!titulo&&chave==='text'&&pai==='title'&&typeof v==='string'&&v.trim().length>8)titulo=v.trim();
if(!titulo&&(chave==='title'||chave==='name'||chave==='titulo')&&typeof v==='string'&&v.trim().length>8)titulo=v.trim();
if((chave==='current_price'||chave==='price')&&(typeof v==='number'||typeof v==='string')){var nn=numMl(v);if(nn>0&&!preco)preco=nn;} if((chave==='current_price'||chave==='price')&&v&&typeof v==='object'){var n=numMl(v);if(n>0&&!preco)preco=n;}
if((chave==='original_price'||chave==='previous_price')&&v&&(typeof v==='object'||typeof v==='number'||typeof v==='string')){var a=numMl(v);if(a>0)precoAntigo=a;}
if(!preco&&(chave==='value'||chave==='amount')&&(pai==='current_price'||pai==='price')){var n2=numMl(v);if(n2>0)preco=n2;}
if(!imagem&&chave==='pictures'&&Array.isArray(v)&&v[0]){var p=v[0];if(typeof p==='string')imagem=p;else if(p.url||p.secure_url)imagem=p.url||p.secure_url;else if(p.id)imagem='https://http2.mlstatic.com/D_NQ_NP_'+p.id+'-O.jpg';}
if(!imagem&&(chave==='image'||chave==='image_url'||chave==='thumbnail'||chave==='picture_url')&&typeof v==='string'&&/mlstatic/.test(v))imagem=v;
if(typeof v==='string'){
var vDec=v;try{vDec=decodeURIComponent(v);}catch(e){}
var mItem=vDec.match(/pdp_filters=[^&#\s]*item_id[:=](MLB\d{6,}|\d{6,})/i)||vDec.match(/[?&#]wid=(MLB\d{6,}|\d{6,})/i)||vDec.match(/[?&#]item_id=(MLB\d{6,}|\d{6,})/i)||vDec.match(/\/(MLB)-?(\d{6,})(?:[-/?#]|$)/i);
if(mItem){var idCand=(mItem[2]?('MLB'+mItem[2]):(/^MLB/i.test(mItem[1])?mItem[1]:'MLB'+mItem[1])).toUpperCase();var catCand=(vDec.match(/\/(?:p|up)\/(MLBU?\d{6,})/i)||[])[1];if(idCand!==(catCand||'').toUpperCase()&&(!itemId||itemId===String(produtoId||'').toUpperCase()))itemId=idCand;}
var mCat=v.match(/\/(?:p|up)\/(MLBU?\d{6,})/i);
if(!produtoId&&mCat)produtoId=mCat[1].toUpperCase();
if(/^(?:https?:)?\/\//i.test(v)||/^\/(?:p|up|produto|sec|social)\//i.test(v)){
  try{var uu=new URL(v,'https://www.mercadolivre.com.br');
  if(!uu.username&&!uu.password&&/(^|\.)mercadolivre\.com\.br$|(^|\.)mercadolibre\.com$/i.test(uu.hostname)&&!/lista\.|affiliate-program|container/i.test(uu.href)){
    uu.protocol='https:';if(chave==='permalink'||chave==='target'||chave==='url'||!url)url=uu.toString();
  }}catch(e){}
}
if(/^\s*(?:pix|no pix|via pix|pelo pix|pre[cç]o no pix|pagamento no pix)\s*$/i.test(v))pixRotuloCurto=true;
if(/\bpix\b/i.test(v)&&(pai==='price'||pai==='payment'||pai==='installments'||pai==='subtitle'||pai==='subtitles'||pai==='payment_methods'||pai==='payment_method'||/price|payment|pix|installment|subtitle/.test(chave)||/^\s*(?:no|via|pelo)\s+Pix\s*$/i.test(v)||/R\$\s*[\d.]+(?:,\d{2})?\s*(?:no|via|pelo)\s+Pix\b/i.test(v)))pixExplicito=true;
if(/^pix$/i.test(v.trim())&&/payment|method|type|forma|meio/.test(chave))pixRotuloCurto=true;
var mAltCard=v.match(/\bou\s+R\$\s*([\d.]+(?:,\d{2})?)/i);
if(mAltCard&&!precoAlternativo){var avCard=numMl(String(mAltCard[1]).replace(/\./g,'').replace(',','.'));if(avCard>0)precoAlternativo=avCard;}
var mParc=v.match(/(?:em\s+at[eé]\s+)?(\d{1,2})\s*x(?:\s+de)?\s+R\$\s*([\d.]+(?:,\d{2})?)([^.]*)/i);
if(mParc&&!parcelas){var pv=numMl(String(mParc[2]).replace(/\./g,'').replace(',','.'));if(pv>0)parcelas={quantidade:Number(mParc[1]),valor:pv,semJuros:/sem juros/i.test(mParc[3]||'')}; }
}
if((chave==='installments'||chave==='parcelas')&&v&&typeof v==='object'&&!Array.isArray(v)){
var q=Number(v.quantity||v.quantidade||v.count||v.parcelas);var avBruto=v.amount!=null?v.amount:(v.value!=null?v.value:v.valor);var av=numMl(avBruto&&typeof avBruto==='object'?(avBruto.value!=null?avBruto.value:avBruto.amount):avBruto);
if(q>1&&av>0&&!parcelas)parcelas={quantidade:q,valor:av,semJuros:v.interest_free===true||v.semJuros===true||v.sem_juros===true};
}
if(/pix/.test(chave)&&(v===true||(Array.isArray(v)&&v.some(function(x){return /pix/i.test(String(x&&x.id||x||''));}))))pixExplicito=true;
if(/pix/.test(chave)&&v&&typeof v==='object'&&!Array.isArray(v)){pixExplicito=true;var px=numMl(v.amount!=null?v.amount:(v.value!=null?v.value:v.price));if(px>0&&preco&&Math.round(px*100)!==Math.round(preco*100)&&!precoAlternativo)precoAlternativo=preco;}
if(!produtoId&&(chave==='product_id'||chave==='catalog_product_id'||chave==='catalog_id')&&typeof v==='string')produtoId=v;
if((chave==='item_id'||chave==='id')&&typeof v==='string'&&/^MLB\d+$/.test(v)&&v.toUpperCase()!==String(produtoId||'').toUpperCase()&&(!itemId||itemId===String(produtoId||'').toUpperCase()))itemId=v.toUpperCase();
// item_id numerico do card (numero ou digitos, sem prefixo MLB):
// so o campo explicito item_id, nunca id/product_id numerico
// (ambiguo com catalogo).
if(chave==='item_id'&&(typeof v==='number'||typeof v==='string')&&/^\d{6,}$/.test(String(v).trim())){var idNum='MLB'+String(v).trim();if(idNum!==String(produtoId||'').toUpperCase()&&(!itemId||itemId===String(produtoId||'').toUpperCase()))itemId=idNum;}
if(!comissao&&/commission|comiss/.test(chave)){var c=numMl(typeof v==='object'&&v?(v.rate!=null?v.rate:(v.value!=null?v.value:v.percent)):v);if(c>0)comissao=c<=1?Math.round(c*10000)/100:c;}
},0,'');
if(!url&&produtoId)url='https://www.mercadolivre.com.br/p/'+produtoId;
if(!url&&itemId)url='https://produto.mercadolivre.com.br/MLB-'+itemId.replace(/^MLB/,'')+'-_JM';
if(!titulo||!(preco>0))return;
var unica=(itemId||produtoId||url||titulo).toLowerCase();if(vistos[unica])return;vistos[unica]=1;
if(parcelas&&!precoAlternativo){var tot=Math.round(parcelas.quantidade*parcelas.valor*100)/100;if(Math.round(tot*100)!==Math.round(preco*100))precoAlternativo=tot;}
if(precoAlternativo&&Math.round(precoAlternativo*100)===Math.round(preco*100))precoAlternativo=0;
// Rotulo curto Pix no card so comprova condicao quando o mesmo card
// traz alternativo/parcelas divergente do preco principal; Pix como
// meio aceito isolado nao condiciona o preco.
if(pixRotuloCurto&&(precoAlternativo||parcelas))pixExplicito=true;
if(itemId&&produtoId&&itemId.toUpperCase()===String(produtoId).toUpperCase())itemId='';
var condicaoPagamento=pixExplicito?{tipo:'pix',fonte:'hub-ml-card',precoAlternativo:precoAlternativo||null,parcelas:parcelas}:null;
if(!pixExplicito){precoAlternativo=0;parcelas=null;}
produtos.push({id:itemId||produtoId||url,itemId:itemId||null,catalogoId:produtoId||null,marketplace:'mercadolivre',plataforma:'mercadolivre',nome:titulo,titulo:titulo,preco:preco,precoAntigo:precoAntigo>preco?precoAntigo:0,imagem:imagem,foto:imagem,url:url,link:url,permalink:url,urlOriginal:url,condicaoPagamento:condicaoPagamento,precoAlternativo:precoAlternativo||null,parcelas:parcelas,fontePreco:'hub-ml-card',comissao:comissao,comissaoPercentual:comissao,vendedor:'',freteGratis:false,vendas:0});
});
try{var tipos=[];var comps=cards[0]&&cards[0].components;if(Array.isArray(comps))tipos=comps.map(function(c){return String((c&&c.type)||'?');});console.log('[garimpo-ml] parser polycard cards='+cards.length+' produtos='+produtos.length+' comPix='+produtos.filter(function(p){return p.condicaoPagamento;}).length+' tipos='+tipos.join(','));}catch(e){}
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
if(titulo&&opcoes.etiqueta&&opcoes.cookie){try{var hub=await buscarHubAfiliadosMl(titulo,5,opcoes,fetchFn||fetch);var lista=(hub&&hub.produtos)||[];var achado=lista.find(function(p){return itemId&&String(p.url||p.link||'').indexOf(itemId)>=0;});if(achado){achado.nome=achado.nome||titulo;achado.titulo=achado.titulo||titulo;if(!(achado.preco>0))achado.preco=preco;if(!achado.imagem){achado.imagem=imagem;achado.foto=imagem;}console.log('[garimpo-ml] produto link ml via sec titulo=sim preco='+(achado.preco>0?'sim':'nao')+' foto='+(achado.imagem?'sim':'nao')+' comissao='+(achado.comissao>0?'sim':'nao')+' meli='+(String(achado.linkAfiliado||achado.link||'').indexOf('meli.la')>=0?'sim':'nao'));return {produtos:[achado],plataforma:'mercadolivre'};}}catch(e){console.warn('[garimpo-ml] hub por titulo do link falhou');}}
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
if(slug&&slug.length>8){try{var hub=await buscarHubAfiliadosMl(slug,5,opcoes,fetchFn||fetch);var lista=(hub&&hub.produtos)||[];var achado=lista.find(function(p){return itemId&&String(p.urlOriginal||p.url||'').indexOf(itemId)>=0;});if(achado){console.log('[garimpo-ml] produto link ml via slug titulo=sim preco='+(achado.preco>0?'sim':'nao')+' foto='+(achado.imagem?'sim':'nao')+' comissao='+(achado.comissao>0?'sim':'nao')+' meli='+(String(achado.linkAfiliado||achado.link||'').indexOf('meli.la')>=0?'sim':'nao'));return {produtos:[achado],plataforma:'mercadolivre'};}}catch(e){}}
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
for(var i=0;i<termos.length;i++){try{var hub=await buscarHubAfiliadosMl(termos[i],5,opcoes,fn);var lista=(hub&&hub.produtos)||[];console.log('[garimpo-ml] hub slug/item variante '+(i+1)+' produtos='+lista.length);var achado=lista.find(function(p){return itemId&&String(p.urlOriginal||p.url||'').indexOf(itemId)>=0;});if(achado){console.log('[garimpo-ml] produto link ml via slug/item titulo=sim preco='+(achado.preco>0?'sim':'nao')+' foto='+(achado.imagem?'sim':'nao')+' comissao='+(achado.comissao>0?'sim':'nao')+' meli='+(String(achado.linkAfiliado||achado.link||'').indexOf('meli.la')>=0?'sim':'nao'));return {produtos:[achado],plataforma:'mercadolivre'};}}catch(e){}}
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
    const preco=numero(p.preco??p.price);const original=numero(p.precoOriginal??p.precoDe??p.originalPrice??p.priceOriginal);
    const linhas=[];if(p.nome||p.titulo)linhas.push('🔥 '+(p.nome||p.titulo));
    if(original>preco&&preco>0){linhas.push('De '+brl(original));linhas.push('Por apenas '+brl(preco));}else if(preco>0)linhas.push('Por apenas '+brl(preco));
    if(ehMeli(p.linkAfiliado||p.link))linhas.push('👉 '+(p.linkAfiliado||p.link));
    linhas.push('_Esta oferta pode acabar a qualquer momento!_');return linhas.join('\n');
  }
  function limpar(p){
    if(!p||typeof p!=='object')return p;
    const meli=[p.linkAfiliado,p.link].find(ehMeli)||'';
    // Residual CTO (limpar legado): meli.la presente NAO e prova de
    // titularidade. So a rotina central (evidencia vinculada +
    // registro duravel) marca comprovado/pronto; aqui nunca se
    // promove nem se reescreve a mensagem aprovada com formato antigo.
    if(meli&&p.titularidadeComprovada===true){
      p.linkAfiliado=meli;p.link=meli;p.prontoParaEnviar=true;delete p.erroLink;
    }else if(meli){
      p.prontoParaEnviar=false;
      if(!p.erroLink)p.erroLink='Link meli.la sem titularidade comprovada nesta conta. Envio bloqueado.';
    }else if(/mercadolivre|mercadolibre|matt_|\/social\//i.test(String(p.linkAfiliado||p.link||p.urlOriginal||''))){
      p.link='';p.linkAfiliado='';p.prontoParaEnviar=false;
      p.erroLink='Link meli.la da Bárbara não gerado. Envio bloqueado para não mostrar link longo do Mercado Livre.';
    }
    return p;
  }
  async function tratar(resultado,credenciais,fetchFn){
    const lista=Array.isArray(resultado)?resultado:(resultado&&Array.isArray(resultado.produtos)?resultado.produtos:(resultado&&resultado.nome?[resultado]:[]));
    // Nao repetir createLink sem identidades/diagnostico: produto
    // ja diagnosticado pela camada keyword/central (sem curto,
    // sem item exato, registro falhou) nao gera nova chamada aqui;
    // produto sem identidade conhecida tambem nao. A chamada que
    // resta leva identidades esperadas por alvo e diagnostico, e
    // so aceita curto atestado+registrado para o proprio alvo.
    const candidatos=lista.filter(p=>p&&!ehMeli(p.linkAfiliado||p.link)&&
      p.urlOriginal&&p.titularidadeComprovada!==true&&
      !Array.isArray(p.diagnosticoTitularidadeDetalhe)&&
      (p.itemId||p.catalogoId||/MLB-?\d{6,}|MLBU\d{6,}/i.test(String(p.urlOriginal))));
    const urls=[...new Set(candidatos.map(p=>p.urlOriginal))];
    if(urls.length&&!(credenciais&&credenciais.semCriarLinks)&&typeof criarLinksAfiliadosMl==='function'){
      const identidades={};
      candidatos.forEach(p=>{identidades[p.urlOriginal]=
        {itemId:p.itemId||null,catalogoId:p.catalogoId||null};});
      const diagnostico=[];
      try{
        const mapa=await criarLinksAfiliadosMl(urls,
          Object.assign({},credenciais,
            {identidadesEsperadasPorUrl:identidades,
             diagnosticoTitularidade:diagnostico}),fetchFn);
        for(const p of candidatos){
          const curto=mapa&&(mapa.get?mapa.get(p.urlOriginal):mapa[p.urlOriginal]);
          const atestado=ehMeli(curto)&&diagnostico.some(d=>
            d.origemAtestada===true&&
            (d.origemVerificada==='createLink_origem_declarada'||
             d.origemVerificada==='redirect_regenerado_confere')&&
            d.linkGerado===curto&&d.alvoPedido===p.urlOriginal);
          if(atestado){
            p.linkAfiliado=curto;p.link=curto;
            p.titularidadeComprovada=true;delete p.erroLink;
            delete p.motivoTitularidade;
          }else if(!p.diagnosticoTitularidadeDetalhe){
            p.diagnosticoTitularidadeDetalhe=[{
              codigo:ehMeli(curto)?'createLink_sem_atestacao_origem'
                :'createLink_sem_curto',
              origemAtestada:false,origemVerificada:null,
              redirectDestinoTipo:null,redirectHops:0,
              registroCodigo:null}];
            p.diagnosticoTitularidade=
              [p.diagnosticoTitularidadeDetalhe[0].codigo];
          }
        }
      }catch(e){}
    }
    lista.forEach(limpar);return resultado;
  }
  if(typeof buscarProdutosMercadoLivre==='function'){const o=buscarProdutosMercadoLivre;buscarProdutosMercadoLivre=async function(termo,limite,opcoes,fetchFn){return tratar(await o(termo,limite,opcoes,fetchFn),opcoes,fetchFn);};if(module.exports)module.exports.buscarProdutosMercadoLivre=buscarProdutosMercadoLivre;}
  if(typeof buscarHubAfiliadosMl==='function'){const o=buscarHubAfiliadosMl;buscarHubAfiliadosMl=async function(termo,limite,opcoes,fetchFn,offsetHub){return tratar(await o(termo,limite,opcoes,fetchFn,offsetHub),opcoes,fetchFn);};if(module.exports)module.exports.buscarHubAfiliadosMl=buscarHubAfiliadosMl;}
  if(typeof produtoPorLinkMl==='function'){const o=produtoPorLinkMl;produtoPorLinkMl=async function(link,credenciais,fetchFn,...r){const p=await o(link,credenciais,fetchFn,...r);return tratar(p,credenciais,fetchFn);};if(module.exports)module.exports.produtoPorLinkMl=produtoPorLinkMl;}
})();


// FIX_ML_APP_20261222 expandir app + De real
async function expandirLinkMl(url,fetchFn){const f=fetchFn||globalThis.fetch;const original=String(url||'').trim();if(!original||typeof f!=='function')return original;try{const r=await f(original,{redirect:'follow',headers:{'user-agent':'Mozilla/5.0','accept-language':'pt-BR'}});const final=String((r&&r.url)||'');if(final&&!/meli\.la\//i.test(final))return final;const html=r&&r.text?await r.text():'';const m=String(html||'').match(/https?:\/\/[^"'\s<>]*(?:MLB-?\d{6,}|\/p\/MLB\d+)[^"'\s<>]*/i)||String(html||'').match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i)||String(html||'').match(/property=["']og:url["'][^>]+content=["']([^"']+)["']/i);return m?String(m[1]||m[0]).replace(/&amp;/g,'&'):(final||original);}catch(e){return original;}}
function extrairPrecosMlHtml(html){
  // OS-001B/RO: leitura estrita do bloco de preco do proprio anuncio.
  // Alternativo/parcelas somente dos subtitulos do bloco
  // (ui-pdp-price__subtitles) ou frase explicita de demais meios no
  // inicio do bloco; nunca de recomendacoes, outros vendedores,
  // variacoes ou meios de pagamento genericos da pagina.
  var s=String(html||'');
  function numTxt(v){var n=Number(String(v||'').replace(/\./g,'').replace(',','.'));return isFinite(n)&&n>0?Math.round(n*100)/100:0;}
  function lerInfo(trecho){
    var f=String(trecho||'').match(/andes-money-amount__fraction[^>]*>\s*([\d.]+)\s*</i);
    if(!f)return{valor:0,centavosExplicitos:false};
    var resto=String(trecho).slice(f.index+10,f.index+500);
    var prox=resto.indexOf('andes-money-amount__fraction');
    if(prox>=0)resto=resto.slice(0,prox);
    var c=resto.match(/andes-money-amount__cents[^>]*>\s*(\d{1,2})\s*</i);
    var cents=c?String(c[1]).padEnd(2,'0'):'00';
    return{valor:numTxt(f[1]+','+cents),centavosExplicitos:Boolean(c)};
  }
  function ler(trecho){return lerInfo(trecho).valor;}
  var iBloco=s.search(/ui-pdp-price/i);
  var bloco=iBloco>=0?s.slice(iBloco,iBloco+12000):s.slice(0,12000);
  var iRec=bloco.search(/ui-pdp-recommendations|produtos relacionados|quem comprou|publicidade|ui-pdp-buybox|ui-pdp-actions|ui-pdp-seller|ui-pdp-variations|ui-pdp-payment-methods|outros vendedores/i);
  if(iRec>0)bloco=bloco.slice(0,iRec);
  var antigo=null,fonteDe=null,preco=0,precoCentavosExplicitos=false;
  var iPrev=bloco.search(/andes-money-amount--previous/i);
  if(iPrev>=0){antigo=ler(bloco.slice(iPrev,iPrev+900))||null;if(antigo)fonteDe='pagina-ml-bloco';}
  if(!antigo){var ms=bloco.match(/<s\b[\s\S]{0,1500}?<\/s>/i);if(ms){antigo=ler(ms[0])||null;if(antigo)fonteDe='pagina-ml-bloco';}}
  var semAntigo=bloco.replace(/<s\b[\s\S]{0,1500}?<\/s>/gi,' ');
  var iP=semAntigo.search(/andes-money-amount--previous/i);
  if(iP>=0){var fim=semAntigo.indexOf('andes-money-amount__fraction',semAntigo.indexOf('andes-money-amount__fraction',iP)+10);semAntigo=semAntigo.slice(0,iP)+' '+(fim>=0?semAntigo.slice(fim-60):'');}
  var infoPreco=lerInfo(semAntigo);preco=infoPreco.valor;precoCentavosExplicitos=infoPreco.centavosExplicitos;
  if(!preco){var j=bloco.match(/"(?:current_price|price)"\s*:\s*([0-9]+(?:\.[0-9]+)?)/i);if(j){preco=Number(j[1])||0;precoCentavosExplicitos=/\./.test(j[1]);}}
  if(!antigo){var j2=bloco.match(/"(?:previous_price|original_price|list_price|regular_amount)"\s*:\s*([0-9]+(?:\.[0-9]+)?)/i);if(j2){antigo=Number(j2[1])||null;if(antigo)fonteDe='json-ml-bloco';}}
  if(!(antigo>preco)){antigo=null;fonteDe=null;}
  function textoDe(htmlTrecho){return String(htmlTrecho||'').replace(/<script[\s\S]*?<\/script>/gi,' ').replace(/<[^>]+>/g,' ').replace(/&nbsp;/gi,' ').replace(/\s+/g,' ').trim();}
  var texto=textoDe(bloco);
  // Subtitulos do bloco de preco: unica fonte de Pix/alternativo/parcelas.
  var subtitulos=[];
  var reSub=/ui-pdp-price__subtitles[\s\S]{0,1200}?<\/p>/gi,mSub;
  while((mSub=reSub.exec(bloco))!==null)subtitulos.push(textoDe(mSub[0]));
  var textoSub=subtitulos.join(' ');
  var condicaoPagamento=null,precoAlternativo=null,percentualOff=null,parcelas=null,alternativoExplicito=false;
  var mPct=texto.match(/(\d{1,2})\s*%\s*OFF/i);if(mPct)percentualOff=Number(mPct[1]);
  var fonteAlt=textoSub||texto.slice(0,2500);
  var mParc=fonteAlt.match(/(\d{1,2})\s*x(?:\s+de)?\s+R\$\s*([\d.]+(?:,\d{2})?)([^.]{0,40})/i);
  var parcCand=null;
  if(mParc){var qtd=Number(mParc[1]),vp=numTxt(mParc[2]);if(qtd>1&&vp>0)parcCand={quantidade:qtd,valor:vp,semJuros:/sem juros/i.test(mParc[3]||'')}; }
  var mAltExplicito=fonteAlt.match(/(?:demais meios|outros meios|cart[aã]o)[^R]{0,60}R\$\s*([\d.]+(?:,\d{2})?)/i)||
    fonteAlt.match(/\bou\s+R\$\s*([\d.]+(?:,\d{2})?)\s+(?:nos|em)\s+(?:demais|outros)\s+meios/i);
  var mAlt=textoSub.match(/\bou\s+R\$\s*([\d.]+(?:,\d{2})?)/i)||
    (parcCand?texto.slice(0,2500).match(/\bou\s+R\$\s*([\d.]+(?:,\d{2})?)/i):null)||
    mAltExplicito;
  if(mAlt){var alt=numTxt(mAlt[1]);if(alt>preco){precoAlternativo=alt;alternativoExplicito=Boolean(mAltExplicito)||Boolean(textoSub);}}
  if(parcCand&&precoAlternativo&&Math.abs(parcCand.quantidade*parcCand.valor-precoAlternativo)<=parcCand.quantidade/100)parcelas=parcCand;
  // Sem parcelas coerentes e sem frase explicita de demais meios,
  // "ou R$ X" solto nao prova alternativo: omitir.
  if(precoAlternativo&&!parcelas&&!mAltExplicito){precoAlternativo=null;alternativoExplicito=false;}
  var precoFormatado=preco.toFixed(2).replace('.',',').replace(/\B(?=(\d{3})+(?!\d))/g,'.');
  var pixTextoBloco=/\bPix\b/i.test(textoSub)||
    /\bno Pix\b|\bvia Pix\b|\bpelo Pix\b|^Pix\b|\bPix\b(?=\s+ou\s+R\$)/i.test(texto.slice(0,2500));
  var pixNoBloco=pixTextoBloco&&preco>0;
  if(pixNoBloco){
    condicaoPagamento={tipo:'pix',fonte:'pagina-ml'};
    if(precoAlternativo)condicaoPagamento.precoAlternativo=precoAlternativo;
    if(parcelas)condicaoPagamento.parcelas=parcelas;
  }else{precoAlternativo=null;parcelas=null;alternativoExplicito=false;}
  return{preco:preco||0,precoCentavosExplicitos:precoCentavosExplicitos,precoAntigo:antigo,precoOriginal:antigo,fonteDe:fonteDe,deComprovado:antigo!=null,
    condicaoPagamento:condicaoPagamento,precoAlternativo:precoAlternativo,parcelas:parcelas,alternativoExplicito:alternativoExplicito,
    percentualOff:percentualOff,percentualComprovado:percentualOff!=null,
    fontePercentual:percentualOff!=null?'pagina-ml':null,fontePreco:'pagina-ml',
    diagnosticoCondicao:{pixTextoBloco:pixTextoBloco,
      alternativoTexto:Boolean(precoAlternativo||mAlt),
      parcelasTexto:Boolean(parcelas||parcCand)}};
}
module.exports.extrairPrecosMlHtml=extrairPrecosMlHtml;


/* Emergencia 22/12/2026 11:37: link app meli.la cai em account-verification com go=/up/MLBU... codificado e item_id dentro de pdp_filters; desembrulhar, log seguro sem query/cookie, erro especifico se ML nao retornar dados/Hub. */
;(function(){
function extrairUrlMl(texto){var m=String(texto||'').match(/https?:\/\/[^\s<>"']+/i);return m?m[0].replace(/[),.;]+$/,''):'';}
function limparUrlMl(u){try{var x=new URL(u);['ua','tid','sid','origin','matt_tool','matt_word','matt_source','matt_campaign'].forEach(function(k){x.searchParams.delete(k);});x.hash='';return x.toString();}catch(e){return String(u||'');}}
function desembrulharMl(u){var atual=String(u||'');for(var i=0;i<5;i++){try{var x=new URL(atual);var destino=x.searchParams.get('go')||x.searchParams.get('redirect')||x.searchParams.get('url')||x.searchParams.get('target')||x.searchParams.get('destination');if(!destino)break;try{destino=decodeURIComponent(destino);}catch(e){}var wid='';var hm=String(x.hash||'').match(/wid=(MLB\d+)/);if(hm)wid=hm[1];atual=destino;if(wid&&!/wid=MLB\d+/.test(atual))atual+=(atual.includes('?')?'&':'?')+'wid='+wid;}catch(e){break;}}return limparUrlMl(atual);}
function decodificarMl(s){var t=String(s||'');for(var i=0;i<3;i++){try{var d=decodeURIComponent(t);if(d===t)break;t=d;}catch(e){break;}}return t;}
function itemIdMl(u){var t=decodificarMl(u);var m=t.match(/(?:wid=|item_id[:=]|itemId[:=])(MLB\d{6,})/i)||t.match(/\/(MLB)-?(\d{6,})(?:[-/?#]|$)/i)||t.match(/\b(MLB)(\d{9,})\b/);if(!m)return '';return m[2]?('MLB'+m[2]):m[1].toUpperCase();}
function catalogoIdMl(u){var t=decodificarMl(u);var m=t.match(/\/(?:up|p)\/(MLBU?\d{6,})/i);return m?m[1].toUpperCase():'';}
function logSeguroMl(evento,url,status,item){try{var x=new URL(url);console.warn('[ml-link]',evento,x.host+x.pathname,'status='+(status||'-'),'item='+(item||'-'));}catch(e){console.warn('[ml-link]',evento,'status='+(status||'-'),'item='+(item||'-'));}}
function erroMl(msg,codigo,status){var e=new Error(msg);e.code=codigo;e.status=status||422;return e;}
function headersMl(opcoes,json){var h={'user-agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36','accept-language':'pt-BR,pt;q=0.9',accept:json?'application/json':'text/html,application/xhtml+xml'};try{if(opcoes&&opcoes.cookie)h.cookie=typeof cookieCompletoMl==='function'?cookieCompletoMl(opcoes.cookie):String(opcoes.cookie);}catch(e){}var token=opcoes&&(opcoes.accessToken||opcoes.token);if(token)h.authorization='Bearer '+token;return h;}
async function buscarMl(fetchFn,url,opcoes,json){var init={headers:headersMl(opcoes,json),redirect:'follow'};try{if(typeof AbortSignal!=='undefined'&&AbortSignal.timeout)init.signal=AbortSignal.timeout(12000);}catch(e){}return fetchFn(url,init);}
async function expandirInternoMl(link,opcoes){opcoes=opcoes||{};fetchFn=opcoes.fetch||opcoes.fetchFn||fetchFn||fetch;var original=extrairUrlMl(link);if(!original)throw erroMl('Nenhum link do Mercado Livre foi encontrado no texto colado. Cole o link meli.la ou o texto de compartilhamento do app.','ML_LINK_AUSENTE',400);var r;try{r=await buscarMl(fetchFn,original,opcoes,false);}catch(e){logSeguroMl('expandir-falhou',original,0,'');throw erroMl('Não foi possível expandir o link do app do Mercado Livre ('+new URL(original).host+'): '+(e&&e.name==='TimeoutError'?'tempo esgotado':(e&&e.message||'falha de rede'))+'. Tente novamente ou cole o link direto do produto.','ML_EXPANDIR_FALHOU',502);}
var html='';try{html=r&&r.text?await r.text():'';}catch(e){}
var destino=(r&&r.url)||'';try{if(!destino&&r&&r.headers&&r.headers.get)destino=r.headers.get('location')||'';}catch(e){}
if(r&&r.ok===false&&r.status>=400){logSeguroMl('expandir-http',original,r.status,'');throw erroMl('Não foi possível expandir o link do app do Mercado Livre: o destino respondeu HTTP '+r.status+'. Confira se o link meli.la ainda é válido ou cole o link direto do produto.','ML_EXPANDIR_HTTP',502);}
var urlFinal=desembrulharMl(destino||original);
if((!itemIdMl(urlFinal)&&!catalogoIdMl(urlFinal))&&html){var cm=html.match(/rel=["']canonical["'][^>]+href=["']([^"']+)/i)||html.match(/property=["']og:url["'][^>]+content=["']([^"']+)/i);if(cm)urlFinal=desembrulharMl(cm[1].replace(/&amp;/g,'&'));}
logSeguroMl('expandido',urlFinal,r&&r.status,itemIdMl(urlFinal)||catalogoIdMl(urlFinal));
return{original:original,urlFinal:urlFinal,html:html,status:r&&r.status};}
function metaMl2(html,prop){var s=String(html||"");var i=s.indexOf(prop);if(i<0)return "";var c=s.indexOf("content=",i);if(c<0)return "";var q=s[c+8];var fim=s.indexOf(q,c+9);return fim>c?s.slice(c+9,fim).replace(/&amp;/g,"&").trim():"";}
function dadosHtmlMl(html){var titulo=metaMl2(html,'og:title');if(/mercado livre|verifica/i.test(titulo)&&titulo.length<40)titulo='';var precos={};try{if(typeof extrairPrecosMlHtml==='function')precos=extrairPrecosMlHtml(html)||{};}catch(e){}return{titulo:titulo,preco:Number(precos.preco||precos.precoAtual||precos.price)||0,precoOriginal:Number(precos.precoOriginal||precos.original_price||precos.precoAntigo)||0,condicaoPagamento:precos.condicaoPagamento||null,precoAlternativo:precos.precoAlternativo||null,parcelas:precos.parcelas||null,percentualOff:precos.percentualOff||null,percentualComprovado:!!precos.percentualComprovado,fontePercentual:precos.fontePercentual||null,imagem:metaMl2(html,'og:image')};}
function moedaMl(v){return 'R$ '+Number(v).toFixed(2).replace('.',',');}
async function produtoPorLinkMlNovo(link,opcoes){opcoes=opcoes||{};fetchFn=opcoes.fetch||opcoes.fetchFn||fetchFn||fetch;var exp=await expandirInternoMl(link,opcoes);var item=itemIdMl(exp.urlFinal);var catalogo=catalogoIdMl(exp.urlFinal);var dados=null,apiStatus=0;
async function tokenSeConfigurado(){if(opcoes.accessToken||opcoes.token)return opcoes;try{var c=typeof configuracao==='function'?configuracao(process.env):{};if(c&&(c.accessToken||(c.clientId&&c.clientSecret))&&typeof obterToken==='function'){var t=await obterToken(process.env,fetchFn,opcoes.oauthUsuario||opcoes.usuario);return Object.assign({},opcoes,{accessToken:t});}}catch(e){logSeguroMl('token-falhou',exp.urlFinal,0,item);}return opcoes;}
var opApi=await tokenSeConfigurado();
if(item){try{var r=await buscarMl(fetchFn,'https://api.mercadolibre.com/items/'+item,opApi,true);apiStatus=r&&r.status;var j=r&&r.json?await r.json().catch(function(){return{};}):{};if(r&&r.ok&&j&&j.title&&Number(j.price)>0)dados={titulo:j.title,preco:Number(j.price),precoOriginal:Number(j.original_price)||0,imagem:(j.pictures&&j.pictures[0]&&(j.pictures[0].secure_url||j.pictures[0].url))||j.thumbnail||'',permalink:j.permalink||''};else logSeguroMl('api-item-sem-dados',exp.urlFinal,apiStatus,item);}catch(e){logSeguroMl('api-item-falhou',exp.urlFinal,0,item);}}
if(!dados&&catalogo&&catalogo!==item){try{var r2=await buscarMl(fetchFn,'https://api.mercadolibre.com/products/'+catalogo,opApi,true);apiStatus=apiStatus||(r2&&r2.status);var j2=r2&&r2.json?await r2.json().catch(function(){return{};}):{};var bb=j2&&(j2.buy_box_winner||{});var precoCat=Number(bb.price||j2.price)||0;if(r2&&r2.ok&&(j2.name||j2.title)&&precoCat>0){dados={titulo:j2.name||j2.title,preco:precoCat,precoOriginal:Number(bb.original_price||j2.original_price)||0,imagem:(j2.pictures&&j2.pictures[0]&&(j2.pictures[0].secure_url||j2.pictures[0].url))||'',permalink:j2.permalink||''};if(bb.item_id)item=bb.item_id;}else logSeguroMl('api-catalogo-sem-dados',exp.urlFinal,r2&&r2.status,catalogo);}catch(e){logSeguroMl('api-catalogo-falhou',exp.urlFinal,0,catalogo);}}
if(!dados){var dh=dadosHtmlMl(exp.html);if(dh.titulo&&dh.preco>0)dados=dh;}
if(!dados&&exp.urlFinal&&!/account-verification|\/gz\//.test(exp.urlFinal)){try{var r3=await buscarMl(fetchFn,exp.urlFinal,opcoes,false);var html3=r3&&r3.text?await r3.text():'';var dh3=dadosHtmlMl(html3);if(dh3.titulo&&dh3.preco>0)dados=dh3;else logSeguroMl('pagina-sem-dados',desembrulharMl((r3&&r3.url)||exp.urlFinal),r3&&r3.status,item||catalogo);}catch(e){logSeguroMl('pagina-falhou',exp.urlFinal,0,item||catalogo);}}
if(!dados||!dados.titulo||!(dados.preco>0)){var idTxt=item||catalogo||'sem item identificável';throw erroMl('O link do app expandiu para '+idTxt+', mas o Mercado Livre não retornou título/preço'+(apiStatus?' (API HTTP '+apiStatus+')':'')+'. O produto pode estar indisponível ou não elegível no Hub de Afiliados; confira a elegibilidade no app/Hub antes de enviar. Nenhum dado foi inventado.','ML_SEM_DADOS_HUB',422);}
var linkAfiliado=/meli\.la/i.test(exp.original)?exp.original:(dados.permalink||exp.urlFinal);var originalPreco=dados.precoOriginal>dados.preco?dados.precoOriginal:null;
var linhas=['*'+dados.titulo+'*'];if(originalPreco)linhas.push('~De '+moedaMl(originalPreco)+'~');linhas.push('Por *'+moedaMl(dados.preco)+'*'+(dados.percentualOff?' ('+dados.percentualOff+'% OFF)':'')+(dados.condicaoPagamento?' no Pix':''));if(dados.precoAlternativo)linhas.push(dados.parcelas?('Ou '+moedaMl(dados.precoAlternativo)+' em '+dados.parcelas.quantidade+'x'+(dados.parcelas.semJuros?' sem juros':'')+'.'):('Ou '+moedaMl(dados.precoAlternativo)+' nos demais meios de pagamento.'));linhas.push(linkAfiliado);linhas.push('_Esta oferta pode acabar a qualquer momento!_');var msg=linhas.join('\n');
var produto={id:item||catalogo,itemId:item||null,catalogoId:catalogo||null,marketplace:'mercadolivre',nome:dados.titulo,titulo:dados.titulo,preco:dados.preco,precoPor:dados.preco,precoOriginal:originalPreco,precoAntigo:originalPreco,imagem:dados.imagem||'',condicaoPagamento:dados.condicaoPagamento||null,precoAlternativo:dados.precoAlternativo||null,parcelas:dados.parcelas||null,percentualOff:dados.percentualOff||null,percentualComprovado:!!dados.percentualComprovado,fontePercentual:dados.fontePercentual||null,link:linkAfiliado,linkAfiliado:linkAfiliado,urlFinal:exp.urlFinal,mensagemPreview:msg,mensagemPronta:msg};
return{produtos:[produto],produto:produto,total:1,urlFinal:exp.urlFinal,itemId:item||null,envioHabilitado:false};}
module.exports.expandirLinkMl=async function(url,fetchOuOpcoes){var opcoes=typeof fetchOuOpcoes==='function'?{fetch:fetchOuOpcoes}:(fetchOuOpcoes||{});var exp=await expandirInternoMl(url,opcoes);return exp.urlFinal;};
module.exports.produtoPorLinkMl=produtoPorLinkMlNovo;
try{expandirLinkMl=module.exports.expandirLinkMl;produtoPorLinkMl=produtoPorLinkMlNovo;}catch(e){}
})();

;(function(){var baseMl=module.exports.produtoPorLinkMl;module.exports.produtoPorLinkMl=async function(link,opcoes,fetchFn){opcoes=opcoes||{};if(fetchFn&&!opcoes.fetch)opcoes=Object.assign({},opcoes,{fetch:fetchFn});var r=await baseMl(link,opcoes);var p=r&&r.produtos&&r.produtos[0];if(p){p.urlOriginal=p.urlFinal||p.link;if(/meli\.la/i.test(p.linkAfiliado||'')){p.prontoParaEnviar=true;}else{var gerado='';try{if(typeof criarLinksAfiliadosMl==='function'){var mapa=await criarLinksAfiliadosMl([p.urlOriginal],opcoes,opcoes.fetch||fetch);gerado=mapa&&(mapa[p.urlOriginal]||mapa[0]||'');if(gerado&&typeof gerado==='object')gerado=gerado.link||gerado.url||'';}}catch(e){console.warn('[ml-link] gerar-meli-falhou status=- item='+(p.itemId||'-'));}if(/meli\.la/i.test(String(gerado))){p.link=gerado;p.linkAfiliado=gerado;p.prontoParaEnviar=true;p.mensagemPreview=String(p.mensagemPreview||'').replace(/https?:\/\/\S+/g,gerado);p.mensagemPronta=p.mensagemPreview;}else{p.prontoParaEnviar=false;p.erroLink='Link meli.la da Bárbara não gerado. Envio bloqueado para não mostrar link longo do Mercado Livre.';}}r.envioHabilitado=!!p.prontoParaEnviar;}return r;};try{produtoPorLinkMl=module.exports.produtoPorLinkMl;}catch(e){}})();

;(function(){var baseHubMl=module.exports.produtoPorLinkMl;module.exports.produtoPorLinkMl=async function(link,opcoes,fetchFn){opcoes=opcoes||{};if(fetchFn&&!opcoes.fetch)opcoes=Object.assign({},opcoes,{fetch:fetchFn});try{return await baseHubMl(link,opcoes);}catch(e){if(!e||e.code!=='ML_SEM_DADOS_HUB'||!opcoes.etiqueta||!opcoes.cookie||typeof buscarHubAfiliadosMl!=='function')throw e;var ids=String(e.message||'').match(/MLBU?\d{6,}/g)||[];for(var i=0;i<ids.length;i++){try{var r=await buscarHubAfiliadosMl(ids[i],5,opcoes,opcoes.fetch||fetch);var ps=(r&&r.produtos)||[];var p=ps.find(function(x){return x&&(x.nome||x.titulo)&&Number(x.preco)>0;});if(p){p.itemId=p.itemId||ids[i];p.prontoParaEnviar=/meli\.la/i.test(p.linkAfiliado||p.link||'');var orig=Number(p.precoOriginal||p.precoAntigo)||0;var moeda=function(v){return 'R$ '+Number(v).toFixed(2).replace('.',',');};var linhas=[p.nome||p.titulo];if(orig>Number(p.preco)){p.precoOriginal=orig;linhas.push('De '+moeda(orig));}linhas.push('Por apenas '+moeda(p.preco));linhas.push(p.linkAfiliado||p.link);linhas.push('_Esta oferta pode acabar a qualquer momento!_');p.mensagemPreview=linhas.join('\n');p.mensagemPronta=p.mensagemPreview;console.warn('[ml-link] hub-recuperou status=- item='+ids[i]);return{produtos:[p],produto:p,total:1,itemId:ids[i],envioHabilitado:!!p.prontoParaEnviar};}}catch(e2){console.warn('[ml-link] hub-sem-dados status=- item='+ids[i]);}}throw e;}};try{produtoPorLinkMl=module.exports.produtoPorLinkMl;}catch(e){}})();

/* Emergencia 22/12 13:29: expandir publico meli.la HTTP403. Nao depender dele: redirect manual revela item/catalogo no Location/go; Hub etiqueta+cookie Barbara busca item/catalogo/codigo. Card completo ou erro elegibilidade claro. */
;(function(){function urlOriginal403(t){var m=String(t||'').match(/https?:\/\/[^\s<>"']+/i);return m?m[0].replace(/[),.;]+$/,''):'';}function dec403(s){var t=String(s||'');for(var i=0;i<3;i++){try{var d=decodeURIComponent(t);if(d===t)break;t=d;}catch(e){break;}}return t;}function desembrulhar403(u){var atual=String(u||'');for(var i=0;i<5;i++){try{var x=new URL(atual);var d=x.searchParams.get('go')||x.searchParams.get('redirect')||x.searchParams.get('url')||x.searchParams.get('target');if(!d)break;atual=dec403(d);var hm=String(x.hash||'').match(/wid=(MLB\d+)/);if(hm&&!/wid=MLB\d+/.test(atual))atual+=(atual.includes('?')?'&':'?')+'wid='+hm[1];}catch(e){break;}}try{var y=new URL(atual);['ua','tid','sid','origin','matt_tool','matt_word'].forEach(function(k){y.searchParams.delete(k);});y.hash='';return y.toString();}catch(e){return atual;}}function ids403(t){var s=dec403(t);var item=(s.match(/(?:wid=|item_id[:=])(MLB\d{6,})/i)||[])[1]||'';var cat=(s.match(/\/(?:p|up)\/(MLBU?\d{6,})/i)||[])[1]||'';if(!item){var m=s.match(/\b(MLB\d{9,})\b/);if(m&&m[1]!==cat)item=m[1];}return{item:item?item.toUpperCase():'',catalogo:cat?cat.toUpperCase():''};}function log403(ev,url,status,item){try{var x=new URL(url);console.warn('[ml-link]',ev,x.host+x.pathname,'status='+(status||'-'),'item='+(item||'-'));}catch(e){console.warn('[ml-link]',ev,'status='+(status||'-'),'item='+(item||'-'));}}function moeda403(v){return 'R$ '+Number(v).toFixed(2).replace('.',',');}function produto403(p,original,ids){p=p||{};var nome=p.nome||p.titulo||p.productName||p.title||'';var preco=Number(p.preco!=null?p.preco:p.price)||0;if(!nome||!(preco>0))return null;var orig=Number(p.precoOriginal||p.precoAntigo||p.original_price||p.precoDe)||0;var linkAfiliado=/meli\.la/i.test(original)?original:(p.linkAfiliado||p.link||p.productLink||original);var linhas=[nome];if(orig>preco)linhas.push('De '+moeda403(orig));linhas.push('Por apenas '+moeda403(preco));linhas.push(linkAfiliado);linhas.push('_Esta oferta pode acabar a qualquer momento!_');var msg=linhas.join('\n');return{id:ids.item||p.itemId||ids.catalogo,itemId:ids.item||p.itemId||null,catalogoId:ids.catalogo||null,marketplace:'mercadolivre',nome:nome,titulo:nome,preco:preco,precoPor:preco,precoOriginal:orig>preco?orig:null,precoAntigo:orig>preco?orig:null,imagem:p.imagem||p.imageUrl||p.thumbnail||'',link:linkAfiliado,linkAfiliado:linkAfiliado,urlOriginal:p.link||p.productLink||'',comissao:p.comissao||p.comissaoPercentual||null,prontoParaEnviar:/meli\.la/i.test(linkAfiliado),mensagemPreview:msg,mensagemPronta:msg};}
var base403=module.exports.produtoPorLinkMl;module.exports.produtoPorLinkMl=async function(link,opcoes,fetchFnArg){opcoes=opcoes||{};if(fetchFnArg&&!opcoes.fetch)opcoes=Object.assign({},opcoes,{fetch:fetchFnArg});try{return await base403(link,opcoes);}catch(e){if(!e||!/ML_EXPANDIR|ML_SEM_DADOS_HUB/.test(e.code||''))throw e;var original=urlOriginal403(link);var status403=/403/.test(e.message||'')?403:(e.status||'');if(!opcoes.etiqueta||!opcoes.cookie){var e0=new Error('A expansão pública do link do app do Mercado Livre falhou'+(status403?' (HTTP '+status403+')':'')+' e não há etiqueta/cookie da Bárbara para buscar no Hub de Afiliados. Cole etiqueta e cookie em Minhas credenciais e tente de novo.');e0.code='ML_403_SEM_CREDENCIAL_HUB';e0.status=422;throw e0;}
fetchFn=opcoes.fetch||opcoes.fetchFn||fetchFn||fetch;var destino='';try{var cookieHeader=opcoes.cookie;try{if(typeof paresCookieMl==='function')cookieHeader=cookieCompletoMl(opcoes.cookie)||cookieHeader;}catch(e2){}var r=await fetchFn(original,{redirect:'manual',headers:{cookie:cookieHeader,'user-agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36','accept-language':'pt-BR,pt;q=0.9',accept:'text/html,application/xhtml+xml'}});destino=(r&&r.headers&&r.headers.get&&r.headers.get('location'))||(r&&r.url)||'';log403('redirect-manual',desembrulhar403(destino||original),r&&r.status,ids403(destino).item||ids403(destino).catalogo);}catch(e3){log403('redirect-manual-falhou',original,0,'');}
var ids=ids403(destino+' '+link+' '+(e.message||''));var codigo='';try{codigo=new URL(original).pathname.replace(/^\//,'');}catch(e4){}var termos=[];[ids.item,ids.catalogo,original,codigo].forEach(function(t){if(t&&!termos.includes(t))termos.push(t);});
var hubFn=opcoes.buscarHub||(typeof buscarHubAfiliadosMl==='function'?buscarHubAfiliadosMl:null);var produto=null,erroHub='';
if(hubFn){for(var i=0;i<termos.length&&!produto;i++){try{var rh=await hubFn(termos[i],5,opcoes,fetchFn);var ps=(rh&&rh.produtos)||[];for(var j=0;j<ps.length;j++){var cand=produto403(ps[j],original,ids);var textoCand='';try{textoCand=JSON.stringify(ps[j]).toUpperCase().replace(/-/g,'');}catch(e8){}if(cand&&((ids.item&&textoCand.indexOf(ids.item)>=0)||(!ids.item&&ids.catalogo&&textoCand.indexOf(ids.catalogo)>=0))){produto=cand;break;}}log403('hub-403',original,produto?200:0,ids.item||ids.catalogo||termos[i]);}catch(e5){erroHub=e5&&e5.message||'';log403('hub-403-falhou',original,0,ids.item||ids.catalogo||termos[i]);}}}
if(!produto&&ids.item){try{var ra=await fetchFn('https://api.mercadolibre.com/items/'+ids.item,{headers:{accept:'application/json',cookie:opcoes.cookie}});var ja=ra&&ra.json?await ra.json().catch(function(){return{};}):{};if(ra&&ra.ok&&ja.title)produto=produto403({nome:ja.title,preco:ja.price,precoOriginal:ja.original_price,imagem:ja.pictures&&ja.pictures[0]&&(ja.pictures[0].secure_url||ja.pictures[0].url),link:ja.permalink,itemId:ids.item},original,ids);log403('api-item-403',original,ra&&ra.status,ids.item);}catch(e6){}}
if(!produto&&ids.catalogo){try{var rc=await fetchFn('https://api.mercadolibre.com/products/'+ids.catalogo,{headers:{accept:'application/json',cookie:opcoes.cookie}});var jc=rc&&rc.json?await rc.json().catch(function(){return{};}):{};var bb=jc.buy_box_winner||{};if(rc&&rc.ok&&(jc.name||jc.title)&&(bb.price||jc.price))produto=produto403({nome:jc.name||jc.title,preco:bb.price||jc.price,precoOriginal:bb.original_price||jc.original_price,imagem:jc.pictures&&jc.pictures[0]&&(jc.pictures[0].secure_url||jc.pictures[0].url),link:jc.permalink,itemId:bb.item_id||ids.item},original,ids);log403('api-catalogo-403',original,rc&&rc.status,ids.catalogo);}catch(e7){}}
if(produto)return{produtos:[produto],produto:produto,total:1,itemId:produto.itemId,catalogoId:ids.catalogo||null,urlFinal:desembrulhar403(destino||original),envioHabilitado:!!produto.prontoParaEnviar};
var idTxt=[ids.item,ids.catalogo].filter(Boolean).join(' / ')||('código '+codigo);var e9=new Error('A expansão pública do link do app falhou'+(status403?' (HTTP '+status403+')':'')+'; busquei no Hub de Afiliados com etiqueta/cookie da Bárbara por '+idTxt+', mas o Mercado Livre não retornou título/preço'+(erroHub?' ('+erroHub+')':'')+'. O produto pode estar indisponível ou não elegível no Hub de Afiliados para a etiqueta da Bárbara; confira a elegibilidade no app/Hub e se o cookie está atualizado. Nenhum dado foi inventado.');e9.code='ML_403_HUB_SEM_DADOS';e9.status=422;throw e9;}};
try{produtoPorLinkMl=module.exports.produtoPorLinkMl;}catch(e){}})();

;(function(){var baseErroHub=module.exports.produtoPorLinkMl;module.exports.produtoPorLinkMl=async function(link,opcoes,fetchFnArg){opcoes=opcoes||{};if(fetchFnArg&&!opcoes.fetch)opcoes=Object.assign({},opcoes,{fetch:fetchFnArg});try{return await baseErroHub(link,opcoes);}catch(e){if(!e||e.code!=='ML_403_SEM_CREDENCIAL_HUB')throw e;var original=(String(link||'').match(/https?:\/\/[^\s]+/)||[])[0]||'';var destino='';try{var fetchFn=opcoes.fetch||fetch;var r=await fetchFn(original,{redirect:'manual',headers:{'user-agent':'Mozilla/5.0','accept-language':'pt-BR,pt;q=0.9'}});destino=(r&&r.headers&&r.headers.get&&r.headers.get('location'))||(r&&r.url)||'';}catch(e2){}var texto=destino+' '+link;try{texto+=' '+decodeURIComponent(texto);}catch(e3){}var ids=texto.match(/MLBU?\d{6,}/g)||[];var idTxt=ids.length?Array.from(new Set(ids)).join(' / '):original;var e9=new Error('Não foi possível expandir o link do app do Mercado Livre (HTTP 403) para '+idTxt+'; sem etiqueta/cookie da Bárbara não dá para buscar no Hub de Afiliados, e o Mercado Livre não retornou título/preço. O produto pode estar indisponível ou não elegível no Hub de Afiliados. Cole etiqueta e cookie em Minhas credenciais e tente de novo.');e9.code=e.code;e9.status=422;throw e9;}};try{produtoPorLinkMl=module.exports.produtoPorLinkMl;}catch(e){}})();

;(function(){var baseSocial=module.exports.produtoPorLinkMl;function cookieHdr(c){if(!c)return'';if(Array.isArray(c))return c.map(function(p){return Array.isArray(p)?p[0]+'='+p[1]:(p&&p.name?p.name+'='+p.value:'');}).filter(Boolean).join('; ');if(typeof c==='object')return Object.keys(c).map(function(k){return k+'='+c[k];}).join('; ');var s=String(c).trim().replace(/^cookie:\s*/i,'');if(s[0]==='['||s[0]==='{'){try{return cookieHdr(JSON.parse(s));}catch(e){}}return s;}module.exports.produtoPorLinkMl=async function(link,opcoes,fetchFn){opcoes=opcoes||{};try{return await baseSocial(link,opcoes,fetchFn||fetch);}catch(e){if(!e||!/ML_403/.test(e.code||''))throw e;var ck=cookieHdr(opcoes.cookie);if(!ck||!opcoes.etiqueta)throw e;var falha=function(){var x=new Error('O Hub do Mercado Livre nao retornou produto elegivel para este link (HTTP 403, sem comissao para a etiqueta salva), mesmo com etiqueta e sessao ML salvas; nao e necessario colar cookie novamente. Tente a URL direta do produto. IDs: '+(((JSON.stringify(e||{})+' '+((e&&e.message)||'')).match(/MLB\d+/g)||[]).join(' ')));Object.keys(e||{}).forEach(function(k){x[k]=e[k];});x.code='ML_403_HUB_SEM_DADOS';x.status=403;return x;};fetchFn=opcoes.fetch||opcoes.fetchFn||fetchFn||fetch;var headers={'user-agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36','accept-language':'pt-BR,pt;q=0.9',cookie:ck};var destino='';try{var r=await fetchFn(link,{headers:headers,redirect:'manual'});destino=(r.headers&&r.headers.get&&r.headers.get('location'))||r.url||'';console.log('[ML] etapa=social-redirect status='+(r.status||'')+' destino='+(destino?new URL(destino).pathname:'-'));}catch(x){}if(!destino||/account-verification|\/gz\//.test(destino))throw e;var md=destino.match(/\/p\/(MLB\d+)/i)||destino.match(/(?:wid|item_id)[:=](MLB\d+)/i);if(md){console.log('[ML] etapa=social-produto item='+md[1].toUpperCase());return baseSocial(destino,opcoes,fetchFn||fetch);}var html='';try{var r2=await fetchFn(destino,{headers:headers,redirect:'follow'});html=await r2.text();console.log('[ML] etapa=social-html status='+(r2.status||'')+' bytes='+html.length);}catch(x){}var m=html.match(/\/p\/(MLB\d+)/i)||html.match(/\b(MLB\d{9,})\b/);if(!m)throw e;var id=m[1].toUpperCase();console.log('[ML] etapa=social-produto item='+id);return baseSocial('https://www.mercadolivre.com.br/p/'+id,opcoes,fetchFn||fetch);}};try{produtoPorLinkMl=module.exports.produtoPorLinkMl;}catch(e){}})();

;(function(){var baseDireto=module.exports.produtoPorLinkMl;module.exports.produtoPorLinkMl=async function(link,opcoes,fetchFn){try{return await baseDireto(link,opcoes,fetchFn||fetch);}catch(e){if(e&&/ML_403/.test(e.code||'')&&/MLB-?\d/i.test(String(link||''))){var x=new Error('O Hub do Mercado Livre nao retornou produto elegivel para este item (sem comissao para a etiqueta salva).');x.code='ML_403_HUB_SEM_DADOS';x.status=403;throw x;}throw e;}};try{produtoPorLinkMl=module.exports.produtoPorLinkMl;}catch(e){}})();

;(function(){var baseCL=module.exports.produtoPorLinkMl;module.exports.produtoPorLinkMl=async function(link,opcoes,fetchFn){opcoes=opcoes||{};fetchFn=fetchFn||fetch;try{return await baseCL(link,opcoes,fetchFn);}catch(e){if(!e||!/ML_403/.test(e.code||'')||!opcoes.etiqueta||!opcoes.cookie)throw e;var ck='';try{ck=cookieCompletoMl(opcoes.cookie);}catch(x){ck=String(opcoes.cookie||'');}var headers={'user-agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36','accept-language':'pt-BR,pt;q=0.9',cookie:ck};var destino='';try{var r=await fetchFn(link,{headers:headers,redirect:'manual'});destino=(r.headers&&r.headers.get&&r.headers.get('location'))||r.url||'';}catch(x){}if(!destino)throw e;var md=destino.match(/\/p\/(MLB\d+)/i);var urlProduto=md?destino:null;if(!urlProduto){try{var r2=await fetchFn(destino,{headers:headers,redirect:'follow'});var h2=await r2.text();var m2=h2.match(/\/p\/(MLB\d+)/i);if(m2)urlProduto='https://www.mercadolivre.com.br/p/'+m2[1].toUpperCase();}catch(x){}}if(!urlProduto)throw e;console.log('[ML] etapa=createlink-direto item='+urlProduto.match(/MLB\d+/i)[0].toUpperCase());var mapa={};try{mapa=await criarLinksAfiliadosMl([urlProduto],opcoes,fetchFn);}catch(x){}var afiliado=(mapa&&mapa[urlProduto])||Object.values(mapa||{})[0]||'';console.log('[ML] etapa=createlink-resultado ok='+(afiliado?'sim':'nao'));if(!afiliado)throw e;var titulo='',preco=0,original=0,imagem='';try{var r3=await fetchFn(urlProduto,{headers:headers,redirect:'follow'});var html=await r3.text();var mt=html.match(/property="og:title" content="([^"]+)"/i)||html.match(/<title>([^<]+)<\/title>/i);titulo=mt?mt[1].replace(/\s*\|\s*Mercado Livre.*$/i,'').trim():'';var mi=html.match(/property="og:image" content="([^"]+)"/i);imagem=mi?mi[1]:'';var mp=html.match(/"price"\s*:\s*([0-9]+(?:\.[0-9]+)?)/);preco=mp?Number(mp[1]):0;var mo=html.match(/"original_price"\s*:\s*([0-9]+(?:\.[0-9]+)?)/);original=mo?Number(mo[1]):0;}catch(x){}if(!preco){var mf=(html||'').match(/andes-money-amount__fraction">([0-9.]+)</);var mc=(html||'').match(/andes-money-amount__cents">([0-9]+)</);if(mf)preco=Number(mf[1].replace(/\./g,''))+Number(mc?mc[1]:0)/100;}try{var ex=extrairProdutosHtmlMl(html||'',opcoes.etiqueta,5);var px=(ex||[]).find(function(p){return p&&(p.preco||p.price);})||(ex||[])[0];if(px){titulo=titulo||px.nome||px.titulo||'';preco=preco||Number(px.preco||px.price||0);original=original||Number(px.precoOriginal||px.precoAntigo||0);imagem=imagem||px.imagem||'';}}catch(x){}if(!titulo||!preco){try{var idc=urlProduto.match(/MLB\d+/i)[0].toUpperCase();var ra=await fetchFn('https://api.mercadolibre.com/products/'+idc,{headers:{accept:'application/json','user-agent':'Mozilla/5.0'}});var ja=await ra.json().catch(function(){return{};});titulo=titulo||ja.name||'';var bw=ja.buy_box_winner||{};preco=preco||Number(bw.price||ja.price||0);original=original||Number(bw.original_price||0);imagem=imagem||((ja.pictures&&ja.pictures[0]&&ja.pictures[0].url)||'');console.log('[ML] etapa=api-catalogo status='+ra.status+' preco='+preco+' tituloLen='+titulo.length);}catch(x){}}if(!titulo||!preco){try{var hp={headers:{accept:'text/html','user-agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36','accept-language':'pt-BR'}};var urls=[urlProduto,'https://lista.mercadolivre.com.br/'+(urlProduto.match(/MLB\d+/i)||[''])[0]];for(var ui=0;ui<urls.length&&(!titulo||!preco);ui++){var rp=await fetchFn(urls[ui],hp);var tx=await rp.text();var ex=extrairProdutosHtmlMl(tx,opcoes.etiqueta,5);var pp=(ex||[]).find(function(p){return p.preco||p.price;})||(ex||[])[0];if(pp){titulo=titulo||pp.titulo||pp.nome||'';preco=preco||Number(pp.preco||pp.price||0);original=original||Number(pp.precoOriginal||pp.precoAntigo||0);imagem=imagem||pp.imagem||'';}if(!titulo){var mo=tx.match(/property="og:title" content="([^"]+)"/);if(mo&&!/mercado livre/i.test(mo[1]))titulo=mo[1];}if(!preco){var mp=tx.match(/"price"\s*:\s*([0-9]+(?:\.[0-9]+)?)/);if(mp)preco=Number(mp[1]);}console.log('[ML] etapa=html-plain status='+rp.status+' bytes='+tx.length+' preco='+preco+' tituloLen='+titulo.length);}}catch(x){}}if(/sou novo/i.test(titulo))titulo='';if(!titulo||!preco){try{var idh=(urlProduto.match(/MLB\d+/i)||[''])[0].toUpperCase();var termos=[urlProduto,idh];for(var ti=0;ti<termos.length&&(!titulo||!preco);ti++){var hs=await buscarHubAfiliadosMl(termos[ti],5,opcoes,fetchFn).catch(function(){return[];});var arr=Array.isArray(hs)?hs:(hs&&hs.produtos)||[];var ph=arr.find(function(p){return JSON.stringify(p).toUpperCase().includes(idh);})||arr[0];console.log('[ML] etapa=hub-url termo='+ti+' produtos='+arr.length);if(ph){titulo=titulo||ph.titulo||ph.nome||'';preco=preco||Number(ph.preco||ph.price||0);original=original||Number(ph.precoOriginal||ph.precoAntigo||0);imagem=imagem||ph.imagem||'';}}}catch(x){}}if(!titulo||!preco){try{var id2=(urlProduto.match(/MLB\d+/i)||[''])[0].toUpperCase();var rr=await fetchFn(urlProduto,{headers:headers,redirect:'manual'});var loc=rr.headers.get('location')||'';var pn='';try{pn=new URL(loc,urlProduto).pathname;}catch(e){}console.log('[ML] etapa=p-redirect status='+rr.status+' destino='+pn);var slug=pn.split('/').filter(Boolean)[0]||'';if(slug&&slug!=='p'&&slug.length>3){var termoSlug=slug.replace(/-/g,' ');var hs2=await buscarHubAfiliadosMl(termoSlug,10,opcoes,fetchFn).catch(function(){return[];});var arr2=Array.isArray(hs2)?hs2:(hs2&&hs2.produtos)||[];var ph2=arr2.find(function(p){return JSON.stringify(p).toUpperCase().includes(id2);});console.log('[ML] etapa=hub-slug produtos='+arr2.length+' match='+(ph2?'sim':'nao'));if(ph2){titulo=ph2.titulo||ph2.nome||titulo;preco=Number(ph2.preco||ph2.price||preco);original=Number(ph2.precoOriginal||ph2.precoAntigo||original);imagem=ph2.imagem||imagem;}if(!titulo)titulo=termoSlug;}}catch(x){}}if(/captcha|sou novo/i.test(titulo))titulo='';if(!titulo||!preco){try{var rh=await fetchFn(urlProduto,{headers:headers});var th=await rh.text();console.log('[ML] etapa=html-cookie status='+rh.status+' bytes='+th.length+' og='+(th.includes('og:title')?1:0)+' andes='+(th.includes('andes-money')?1:0)+' preload='+(th.includes('__PRELOADED__')?1:0));var mt=th.match(/property="og:title" content="([^"]+)"/)||th.match(/<title>([^<]+)<\/title>/);if(mt&&!/captcha|sou novo|account verification|mercado livre$/i.test(mt[1]))titulo=titulo||mt[1].replace(/\s*\|.*$/,'').trim();var mf=th.match(/andes-money-amount__fraction[^>]*>([\d.]+)</);var mc=th.match(/andes-money-amount__cents[^>]*>(\d+)</);if(mf)preco=preco||Number(mf[1].replace(/\./g,'')+'.'+(mc?mc[1]:'00'));if(!preco){var mpr=th.match(/"price"\s*:\s*([0-9]+(?:\.[0-9]+)?)/);if(mpr)preco=Number(mpr[1]);}}catch(x){}}if(!titulo||!preco){try{var r2=await fetchFn(urlProduto,{headers:headers});var t2=await r2.text();console.log('[ML] etapa=html-marcadores title='+(t2.match(/"title"/g)||[]).length+' name='+(t2.match(/"name"/g)||[]).length+' amount='+(t2.match(/amount/g)||[]).length+' next='+(t2.includes('__NEXT_DATA__')?1:0)+' poly='+(t2.includes('polycard')?1:0));var cand=[...t2.matchAll(/"(?:title|name)"\s*:\s*"([^"]{15,160})"/g)].map(function(m){return m[1];}).filter(function(s){return !/mercado|captcha|verifica/i.test(s);}).sort(function(a,b){return b.length-a.length;});if(cand[0])titulo=titulo||cand[0];var am=t2.match(/"amount"\s*:\s*([0-9]+(?:\.[0-9]+)?)/)||t2.match(/R\$\s*([0-9.]+,[0-9]{2})/);if(am&&!preco)preco=Number(String(am[1]).replace(/\./g,'').replace(',','.'));}catch(x){}}if(!titulo||!preco||!imagem){try{var alvos=[];try{if(link)alvos.push(link);}catch(e){}alvos.push(urlProduto);for(var ai=0;ai<alvos.length&&(!titulo||!preco||!imagem);ai++){var rc=await fetchFn(alvos[ai],{headers:{'user-agent':'facebookexternalhit/1.1','accept-language':'pt-BR'}});var tc=await rc.text();var ogt=tc.match(/property="og:title" content="([^"]+)"/);var ogd=tc.match(/property="og:description" content="([^"]+)"/);console.log('[ML] etapa=preview alvo='+ai+' status='+rc.status+' bytes='+tc.length+' og='+(ogt?ogt[1].length:0));if(ogt&&!/captcha|sou novo|mercado livre$/i.test(ogt[1]))titulo=titulo||ogt[1].trim();var ogi=tc.match(/property="og:image" content="([^"]+)"/)||tc.match(/name="twitter:image" content="([^"]+)"/);if(!ogi)ogi=tc.match(/content="([^"]+)"[^>]*property="og:image"/)||tc.match(/"image"\s*:\s*"(https:[^"]+)"/);if(ogi)imagem=imagem||ogi[1].replace(/&amp;/g,'&');console.log('[ML] etapa=preview-foto '+(imagem?'sim':'nao')+' desc='+(ogd?ogd[1].length:0)+' cifrao='+(tc.includes('$')?1:0)+' price='+(tc.match(/price/g)||[]).length);if(!preco){var dec=tc.replace(/&#x24;|&#36;/g,'$').replace(/&nbsp;/g,' ');var mpp=dec.match(/R\$\s*([0-9.]+,[0-9]{2})/)||dec.match(/"price"\s*:\s*"?([0-9]+(?:\.[0-9]{2})?)/);if(mpp)preco=Number(String(mpp[1]).replace(/\.(?=[0-9]{3})/g,'').replace(',','.'));}var fonte=(ogd?ogd[1]:'')+' '+tc;var mp2=fonte.match(/R\$\s*([0-9.]+,[0-9]{2})/);if(mp2&&!preco)preco=Number(mp2[1].replace(/\./g,'').replace(',','.'));}}catch(x){}}if(!preco){try{var rl=await fetchFn(link,{headers:headers,redirect:'manual'});var loc2=rl.headers.get('location')||'';var wid=(loc2.match(/(?:wid|item_id)[=:](MLB\d+)/i)||[])[1]||'';console.log('[ML] etapa=wid status='+rl.status+' wid='+(wid||'nao'));var termosWid=[wid,urlProduto,wid?urlProduto+'?wid='+wid:''].filter(Boolean);for(var wi=0;wi<termosWid.length&&!preco;wi++){var hw=await buscarHubAfiliadosMl(termosWid[wi],50,opcoes,fetchFn).catch(function(){return[];});var aw=Array.isArray(hw)?hw:(hw&&hw.produtos)||[];var pw=aw.find(function(p){return JSON.stringify(p).toUpperCase().includes((wid||'').toUpperCase())&&wid;})||aw.find(function(p){return JSON.stringify(p).toUpperCase().includes((urlProduto.match(/MLB\d+/i)||[''])[0].toUpperCase());});console.log('[ML] etapa=hub-wid i='+wi+' produtos='+aw.length+' match='+(pw?'sim':'nao'));if(pw){preco=Number(pw.preco||pw.price||0);var comissao=Number(pw.comissao||pw.comissaoPercentual||0);imagem=pw.imagem||imagem;}}if(!preco){var hb={'user-agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36','accept':'text/html','accept-language':'pt-BR','cookie':cookieCompletoMl(opcoes.cookie)};var rp2=await fetchFn(urlProduto+(wid?'?wid='+wid:''),{headers:hb});var tp=await rp2.text();var mf2=tp.match(/andes-money-amount__fraction[^>]*>([\d.]+)</);var mc2=tp.match(/andes-money-amount__cents[^>]*>(\d+)</);console.log('[ML] etapa=pagina-auth status='+rp2.status+' bytes='+tp.length+' andes='+(mf2?1:0)+' og='+(tp.includes('og:title')?1:0));if(mf2)preco=Number(mf2[1].replace(/\./g,'')+'.'+(mc2?mc2[1]:'00'));var ogi2=tp.match(/property="og:image" content="([^"]+)"/);if(ogi2)imagem=imagem||ogi2[1];}}catch(x){console.log('[ML] etapa=wid-erro '+(x&&x.message||''));}}if(!preco&&titulo){try{var slug=titulo.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-');var cat=(urlProduto.match(/MLB\d+/i)||[''])[0].toUpperCase();var uas=['facebookexternalhit/1.1','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36'];for(var ui=0;ui<uas.length&&!preco;ui++){var rl2=await fetchFn('https://lista.mercadolivre.com.br/'+slug,{headers:{'user-agent':uas[ui],'accept':'text/html','accept-language':'pt-BR'}});var tl=await rl2.text();var idx=cat?tl.toUpperCase().indexOf(cat):-1;console.log('[ML] etapa=lista ui='+ui+' status='+rl2.status+' bytes='+tl.length+' andes='+(tl.match(/andes-money-amount__fraction/g)||[]).length+' catIdx='+idx);if(idx>-1){var seg=tl.slice(Math.max(0,idx-3000),idx+3000);var mf3=seg.match(/andes-money-amount__fraction[^>]*>([\d.]+)</);var mc3=seg.match(/andes-money-amount__cents[^>]*>(\d+)</);if(mf3)preco=Number(mf3[1].replace(/\./g,'')+'.'+(mc3?mc3[1]:'00'));var im3=seg.match(/https:\/\/http2\.mlstatic\.com\/[^"' ]+\.(?:jpg|webp)/);if(im3)imagem=imagem||im3[0];}}}catch(x){console.log('[ML] etapa=lista-erro '+(x&&x.message||''));}}if(titulo){try{var id3=(urlProduto.match(/MLB\d+/i)||[''])[0].toUpperCase();var base=titulo.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-zA-Z0-9 ]/g,' ').split(/\s+/).filter(Boolean);var termos=[base.slice(0,2).join(' '),base[0],base.slice(0,3).join(' '),base[1]+' '+base[0],base[0]+' '+(base[base.length-2]||'')];var at=[];for(var ti2=0;ti2<termos.length;ti2++){for(var oi=0;oi<4;oi++){var ht=await buscarHubAfiliadosMl(termos[ti2],50,opcoes,fetchFn,oi*18).catch(function(){return[];});var arrT=Array.isArray(ht)?ht:(ht&&ht.produtos)||[];at=at.concat(arrT);console.log('[ML] etapa=hub-termo i='+ti2+' off='+oi+' produtos='+arrT.length);if(!arrT.length)break;}}var pt=at.find(function(p){return JSON.stringify(p).toUpperCase().includes(id3);});if(!pt){var norm=function(s){return String(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9 ]/g,' ').split(/\s+/).filter(function(w){return w.length>2;});};var tw=norm(titulo);var best=null,bs=0;at.forEach(function(p){var pw=norm(p.titulo||p.nome);var inter=pw.filter(function(w){return tw.includes(w);}).length;var sc=inter/Math.max(1,Math.min(tw.length,pw.length));if(sc>bs){bs=sc;best=p;}});console.log('[ML] etapa=hub-sim score='+bs.toFixed(2));if(best&&bs>=0.75&&norm(best.titulo||best.nome)[0]===tw[0])pt=best;}console.log('[ML] etapa=hub-titulo produtos='+at.length+' match='+(pt?'sim':'nao'));if(pt){preco=Number(pt.preco||pt.price||0)||preco;var comissao=Number(pt.comissao||pt.comissaoPercentual||pt.percentualComissao||pt.commission||0);console.log('[ML] etapa=hub-chaves '+Object.keys(pt).join(','));console.log('[ML] etapa=hub-dados preco='+preco+' comissao='+comissao+' foto='+(pt.imagem||imagem?'sim':'nao'));original=Number(pt.precoOriginal||pt.precoAntigo||original);imagem=pt.imagem||imagem;}}catch(x){}}console.log('[ML] etapa=createlink-produto preco='+preco+' tituloLen='+titulo.length);if(!titulo)titulo='Produto Mercado Livre '+urlProduto.match(/MLB\d+/i)[0].toUpperCase();var prod={nome:titulo,titulo:titulo,preco:preco,price:preco,precoOriginal:original,precoAntigo:original,link:afiliado,linkAfiliado:afiliado,productLink:urlProduto,imagem:imagem,foto:imagem,thumbnail:imagem,comissao:(typeof comissao!=='undefined'&&comissao)||0};return Object.assign({},prod,{produtos:[prod]});}};try{produtoPorLinkMl=module.exports.produtoPorLinkMl;}catch(e){}})();

/* RO-001/RO-002 saneamento: De por titulo/semelhante proibido e
   removido. Cache Hub por conta preservado; De somente do mesmo
   anuncio/card estruturado, normalizado pelo motor central. */
module.exports.buscarPrecoAntigoReal = async function () { return 0; };
;(function(){
  // Residual CTO (hubCache): cache de descoberta do Hub isolado por
  // usuario+etiqueta+sessao+registro; hit com titularidade comprovada
  // relê o registro duravel de cada produto antes de devolver a
  // prova. Sem duravel, descarta e reverifica (nunca fabrica prova).
  var hubCache=new (require('./cacheLimitado').CacheLimitado)(50,{ttlMs:600000}); var hubBase=buscarHubAfiliadosMl;
  try{global.__hubCacheMl=hubCache;}catch(e){}
  function chaveHub(termo,limite,opcoes,offsetHub){
    var crypto=require('crypto');
    return [String((opcoes&&(opcoes.usuario||opcoes.oauthUsuario))||'sem-usuario').toLowerCase(),
      String((opcoes&&opcoes.etiqueta)||''),
      opcoes&&opcoes.semCriarLinks?'sem-links':'com-links',
      crypto.createHash('sha256').update(String((opcoes&&opcoes.cookie)||'')).digest('hex'),
      crypto.createHash('sha256').update(String((opcoes&&opcoes.registroOpcoes&&opcoes.registroOpcoes.arquivo)||'duravel')).digest('hex').slice(0,16),
      String(termo||'').toLowerCase().trim(), limite||'', offsetHub||0].join('|');
  }
  async function provaDuravelOk(resultado,opcoes){
    var lista=Array.isArray(resultado)?resultado:
      (resultado&&(resultado.produtos||resultado.itens))||[];
    var provados=lista.filter(function(p){return p&&p.titularidadeComprovada===true;});
    if(!provados.length)return true;
    var usuario=String((opcoes&&(opcoes.usuario||opcoes.oauthUsuario))||'').toLowerCase();
    if(!usuario)return false;
    var envioSeguro=require('./envioSeguro');
    for(var i=0;i<provados.length;i++){
      var p=provados[i];
      var link=p.linkAfiliado||p.link||'';
      try{
        var ok=await envioSeguro.titularidadeLinkDuravel(link,usuario,
          'mercadolivre',{itemId:p.itemId||null,catalogoId:p.catalogoId||null},
          Object.assign({},opcoes&&opcoes.registroOpcoes,
            {etiqueta:(opcoes&&opcoes.etiqueta)||null,
             credencialHash:envioSeguro.hashCredencialMl(
               opcoes&&opcoes.etiqueta,opcoes&&opcoes.cookie)}));
        if(!ok)return false;
      }catch(e){return false;}
    }
    return true;
  }
  buscarHubAfiliadosMl=async function(termo,limite,opcoes,fetchFn,offsetHub){
    var k=chaveHub(termo,limite,opcoes,offsetHub);
    var c=hubCache.get(k);
    if(c&&Date.now()-c.t<600000){
      var emCache=JSON.parse(JSON.stringify(await c.p));
      if(await provaDuravelOk(emCache,opcoes))return emCache;
      hubCache.delete(k);
    }
    var p=(async function(){return hubBase(termo,limite,opcoes,fetchFn,offsetHub)})();
    hubCache.set(k,{t:Date.now(),p:p});
    try{
      var r=await p;
      var lista=r&&(r.produtos||r.itens||r);
      if(!lista||!lista.length||lista.some(function(x){return x&&x.titularidadeComprovada===false;}))hubCache.delete(k);
      return JSON.parse(JSON.stringify(r));
    }catch(e){hubCache.delete(k);throw e;}
  };
})();

/*pr16-extrator-previous*/;(function(){var base=extrairPolycardsMl;function val(v){if(typeof v==='number')return v;if(v&&typeof v==='object'){if(v.fraction!=null)return val(v.fraction)+(Number(v.cents)||0)/100;return val(v.value!=null?v.value:(v.amount!=null?v.amount:v.price))}var s=String(v==null?'':v).trim().replace(/R\$/gi,'').replace(/\s+/g,'');if(s.indexOf(',')>=0)s=s.replace(/\./g,'').replace(',','.');else if(/^\d{1,3}(\.\d{3})+$/.test(s))s=s.replace(/\./g,'');return Number(s)||0}function antigoCard(o,prof){if(!o||typeof o!=='object'||prof>6)return 0;var ks=['previous_price','original_price','list_price','old_price','precoAntigo'];for(var i=0;i<ks.length;i++){var n=val(o[ks[i]]);if(n>0)return n}for(var k in o){var r=antigoCard(o[k],prof+1);if(r>0)return r}return 0}function cards(o,prof,out){if(!o||typeof o!=='object'||prof>8)return out;if(Array.isArray(o.polycards))o.polycards.forEach(function(c){out.push(c)});for(var k in o)cards(o[k],prof+1,out);return out}extrairPolycardsMl=function(dados,etiqueta,limite){var produtos=base(dados,etiqueta,limite);try{var lista=cards(dados,0,[]);var com=0;produtos.forEach(function(p,i){var a=lista[i]?antigoCard(lista[i],0):0;if(a>Number(p.preco||0)){p.precoAntigo=a;p.precoOriginal=a;if(!p.fonteDe)p.fonteDe='hub-ml-card';com++}});console.log('[de-extrator-pr16] comDe='+com+' cards='+lista.length+' produtos='+produtos.length)}catch(e){console.log('[de-extrator-pr16] erro='+(e&&e.message))}return produtos};module.exports.extrairPolycardsMl=extrairPolycardsMl})();

;/*pr36 ML item exato, similar bloqueado*/(function(){try{var orig=module.exports.produtoPorLinkMl;if(!orig||orig.__exatoPr36)return;var novo=async function(link,opcoes,fetchImpl){opcoes=opcoes||{};if(fetchImpl&&!opcoes.fetchFn)opcoes=Object.assign({},opcoes,{fetchFn:fetchImpl});var r=await orig(link,opcoes,fetchImpl);try{var fetchFn=opcoes.fetchFn||fetch;var resp=await fetchFn(link,{redirect:'follow',headers:{'User-Agent':'Mozilla/5.0',Accept:'text/html'}});var final=resp.url||link;var html=await resp.text();var ids=[];String(final+' '+html.slice(0,300000)).replace(/MLB-?(\d{6,})/g,function(m,n){var id='MLB'+n;if(ids.indexOf(id)<0)ids.push(id);return m;});console.log('[ml-exato-pr36] ids='+ids.slice(0,8).join(','));if(opcoes.cookie&&ids.length){for(var i=0;i<Math.min(ids.length,6);i++){try{var busca=await buscarHubAfiliadosMl(ids[i],20,opcoes,opcoes.fetchFn);var cand=(busca.produtos||[]).find(function(p){return ids.indexOf(String(p.id||'').replace('-',''))>=0||ids.some(function(id){return String(p.linkProduto||'').indexOf(id)>=0;});});if(cand&&Number(cand.preco)>0){cand.link=link;cand.linkAfiliado=link;console.log('[ml-exato-pr36] achou id='+cand.id+' preco='+cand.preco+' antigo='+(cand.precoAntigo||0));return{produtos:[cand],produto:cand,total:1};}}catch(e){}}}var prod=r&&(r.produto||r);if(prod&&Number(prod.preco)>0&&ids.length&&ids.indexOf(String(prod.id||prod.itemId||'').replace('-',''))<0&&ids.indexOf(String(prod.catalogoId||'').replace('-',''))<0){console.log('[ml-exato-pr36] similar bloqueado id='+(prod.id||'')+' preco='+prod.preco);prod.preco=0;prod.precoAntigo=null;prod.erro='Produto similar bloqueado: nao confirmei item exato do link';}}catch(e){console.log('[ml-exato-pr36] erro='+(e&&e.message));}return r;};novo.__exatoPr36=true;module.exports.produtoPorLinkMl=novo;}catch(e){}})();
;/*pr37 ML item exato forno/lixeira/bolsa: preco/titulo/cor so pagina link, semelhante nunca*/(function(){var orig=module.exports.produtoPorLinkMl;if(!orig||orig.__itemExato)return;function num(v){var n=Number(String(v==null?"":v).replace(/\.(?=\d{3}(\D|$))/g,"").replace(",","."));return isFinite(n)&&n>0?n:0}function precoHtml(html){var h=String(html||"");var m=h.match(/property=["']product:price:amount["'][^>]*content=["']([\d.,]+)["']/i)||h.match(/content=["']([\d.,]+)["'][^>]*property=["']product:price:amount["']/i);if(m&&num(m[1]))return num(m[1]);m=h.match(/"offers"\s*:\s*\{[^}]{0,800}?"price"\s*:\s*"?([\d]+(?:[.,]\d{1,2})?)/i);if(m&&num(m[1]))return num(m[1]);m=h.match(/"current_price"\s*:\s*\{[^}]{0,400}?"value"\s*:\s*([\d]+(?:\.\d{1,2})?)/i);if(m&&num(m[1]))return num(m[1]);var i=h.indexOf("ui-pdp-price");var trecho=i>=0?h.slice(i,i+9000):"";var limpo=trecho.replace(/<s\b[\s\S]{0,1500}?<\/s>/gi," ");var f=limpo.match(/andes-money-amount__fraction[^>]*>\s*([\d.]+)\s*</i);if(f){var resto=limpo.slice(f.index,f.index+500);var c=resto.match(/andes-money-amount__cents[^>]*>\s*(\d{1,2})\s*</i);var v=num(f[1])+(c?Number(c[1])/100:0);if(v>0)return Math.round(v*100)/100}m=limpo.match(/aria-label=["']([\d.]+)\s+reais(?:\s+com\s+(\d{1,2})\s+centavos)?["']/i);if(m){var v2=num(m[1])+(m[2]?Number(m[2])/100:0);if(v2>0)return Math.round(v2*100)/100}return 0}function precoAntigoHtml(html,preco){var h=String(html||"");var i=h.indexOf("ui-pdp-price");if(i<0)return 0;var trecho=h.slice(i,i+9000);var s=trecho.match(/<s\b[\s\S]{0,1500}?andes-money-amount__fraction[^>]*>\s*([\d.]+)\s*</i);if(!s)return 0;var resto=trecho.slice(s.index,s.index+700);var c=resto.match(/andes-money-amount__cents[^>]*>\s*(\d{1,2})\s*</i);var v=num(s[1])+(c?Number(c[1])/100:0);return v>preco?Math.round(v*100)/100:0}function meta(html,prop){var h=String(html||"");var m=h.match(new RegExp("property=\""+prop+"\"[^>]*content=\"([^\"]+)\"","i"))||h.match(new RegExp("content=\"([^\"]+)\"[^>]*property=\""+prop+"\"","i"));return m?m[1]:""}function idsDe(txt){var out=[],re=/MLB-?(\d{5,})/gi,m;while((m=re.exec(String(txt||"")))){var id="MLB"+m[1];if(out.indexOf(id)<0)out.push(id)}return out}function prodExato(prod,ids){if(!prod||!ids.length)return false;var campos=[prod.id,prod.itemId,prod.catalogoId,prod.linkProduto,prod.link,prod.url].join(" ");return idsDe(campos).some(function(id){return ids.indexOf(id)>=0})}var wrapper=async function(link,opcoes,fakeFetch){opcoes=opcoes||{};if(fakeFetch&&!opcoes.fetch)opcoes.fetch=fakeFetch;var r=null,erroOrig=null;try{r=await orig(link,opcoes,fakeFetch||opcoes.fetch||opcoes.fetchFn)}catch(e){erroOrig=e}var prod=r&&(r.produto||(r.produtos&&r.produtos[0]));var html="",final="";try{var fetchFn=fakeFetch||opcoes.fetch||opcoes.fetchFn||fetch;var headers={"User-Agent":"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36","Accept-Language":"pt-BR,pt;q=0.9"};var ck=opcoes.cookieHeader||(typeof opcoes.cookie==="string"?opcoes.cookie:"");if(ck)headers.Cookie=ck;var resp=await fetchFn(link,{redirect:"follow",headers:headers});final=(resp&&resp.url)||"";html=resp&&resp.text?await resp.text():""}catch(e){}var ids=idsDe(final+" "+link);var titulo=meta(html,"og:title");var imagem=meta(html,"og:image");var preco=precoHtml(html);if(preco>0&&titulo){var antigo=precoAntigoHtml(html,preco);var novo={id:ids[0]||"",itemId:ids[0]||"",catalogoId:ids[1]||"",titulo:titulo,imagem:imagem,preco:preco,precoAtual:preco,precoAntigo:antigo||undefined,precoOriginal:antigo||undefined,linkProduto:final||link,linkAfiliado:link,link:link,plataforma:"mercadolivre"};return{produtos:[novo],produto:novo,total:1,itemId:novo.itemId,catalogoId:novo.catalogoId}}if(prod&&Number(prod.preco)>0&&prodExato(prod,ids)){if(titulo)prod.titulo=titulo;if(imagem)prod.imagem=imagem;prod.linkAfiliado=link;return r}if(erroOrig)throw erroOrig;if(prod&&prod.erro)throw new Error(prod.erro);throw new Error("Item exato do link nao elegivel ou sem preco confirmado na pagina do anuncio. Nenhum produto semelhante foi usado.")};wrapper.__itemExato=true;module.exports.produtoPorLinkMl=wrapper;try{produtoPorLinkMl=wrapper}catch(e){}module.exports.__precoHtmlMlParaTeste=precoHtml;module.exports.__prodExatoMlParaTeste=prodExato})();
;/*pr38 preco pagina exata v2 JSON/aria/fraction*/(function(){var orig=module.exports.produtoPorLinkMl;function num(v){var n=Number(String(v==null?"":v).replace(/\.(?=\d{3}(\D|$))/g,"").replace(",","."));return isFinite(n)&&n>0?n:0}function precoV2(html){var h=String(html||"");var limpo=h.replace(/<s\b[\s\S]{0,1500}?<\/s>/gi," ");var m=limpo.match(/aria-label=["']([\d.]+)\s+reais(?:\s+com\s+(\d{1,2})\s+centavos)?["']/i);if(m)return Math.round((num(m[1])+(m[2]?Number(m[2])/100:0))*100)/100;var f=limpo.match(/andes-money-amount__fraction[^>]*>\s*([\d.]+)\s*</i);if(f){var resto=limpo.slice(f.index,f.index+500);var c=resto.match(/andes-money-amount__cents[^>]*>\s*(\d{1,2})\s*</i);return Math.round((num(f[1])+(c?Number(c[1])/100:0))*100)/100}m=h.match(/R\$\s*([\d.]+),([\d]{2})/);if(m)return Math.round((num(m[1])+Number(m[2])/100)*100)/100;m=h.match(/"price"\s*:\s*"?([\d]+(?:\.\d{1,2})?)"?/i);if(m&&num(m[1]))return num(m[1]);m=h.match(/"amount"\s*:\s*"?([\d]+(?:\.\d{1,2})?)"?/i);if(m&&num(m[1]))return num(m[1]);return 0}function precosCardMl(html,tituloBruto){var h=String(html||"");function ariaValor(seg,rotulo){var m=seg.match(new RegExp('aria-label="'+rotulo+':\\s*([\\d.]+)\\s+reais(?:\\s+com\\s+(\\d{1,2})\\s+centavos)?"',"i"));return m?Math.round((num(m[1])+(m[2]?Number(m[2])/100:0))*100)/100:0}function deRiscado(seg){var m=seg.match(/<s\b[^>]*aria-label="Antes:\s*([\d.]+)\s+reais(?:\s+com\s+(\d{1,2})\s+centavos)?"/i);if(m)return Math.round((num(m[1])+(m[2]?Number(m[2])/100:0))*100)/100;var x=seg.match(/<s\b[\s\S]{0,1500}?<\/s>/i);if(x){var f=x[0].match(/andes-money-amount__fraction[^>]*>\s*([\d.]+)\s*</i);if(f){var c=x[0].match(/andes-money-amount__cents[^>]*>\s*(\d{1,2})\s*</i);return Math.round((num(f[1])+(c?Number(c[1])/100:0))*100)/100}}return 0}var titulo=String(tituloBruto||"").replace(/\s*-\s*R\$\s*[\d.,]+\s*$/i,"").trim();if(titulo&&/poly-card/.test(h)){var idx=0;while(true){var pos=h.indexOf(titulo,idx);if(pos<0)break;idx=pos+titulo.length;if(!/poly-component__title"[^>]*>$/.test(h.slice(Math.max(0,pos-120),pos)))continue;var ini=h.lastIndexOf("poly-card",pos);if(ini<0||pos-ini>4000)continue;var fim=h.indexOf("poly-card",pos+titulo.length);var seg=h.slice(ini,fim>0?fim:ini+9000);if(!/poly-component__price|poly-price__current/.test(seg))continue;var por=ariaValor(seg,"Agora");if(!por)por=precoV2(seg.replace(/<s\b[\s\S]{0,1500}?<\/s>/gi," "));if(!por)return null;var de=deRiscado(seg);return{preco:por,de:de>por?de:0}}return null}var por2=precoV2(h);if(!por2)return null;var de2=deRiscado(h);return{preco:por2,de:de2>por2?de2:0}}function meta(html,prop){var m=String(html||"").match(new RegExp("property=\""+prop+"\"[^>]*content=\"([^\"]+)\"","i"));return m?m[1]:""}var w=async function(link,opcoes,fakeFetch){opcoes=opcoes||{};try{return await orig(link,opcoes,fakeFetch)}catch(erro){try{var fetchFn=fakeFetch||opcoes.fetch||opcoes.fetchFn||fetch;var headers={"User-Agent":"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36","Accept-Language":"pt-BR,pt;q=0.9"};var ck=opcoes.cookieHeader||(typeof opcoes.cookie==="string"?opcoes.cookie:"");if(ck)headers.Cookie=ck;var resp=await fetchFn(link,{redirect:"follow",headers:headers});var html=resp&&resp.text?await resp.text():"";var titulo=meta(html,"og:title");var pc=precosCardMl(html,titulo);if(!pc||!pc.preco)throw erro;var preco=pc.preco;if(preco>0&&titulo){var ids=[];var re=/MLB-?(\d{5,})/gi,mm;var txt=((resp&&resp.url)||"")+" "+link;while((mm=re.exec(txt))){var id="MLB"+mm[1];if(ids.indexOf(id)<0)ids.push(id)}var novo={id:ids[0]||"",itemId:ids[0]||"",catalogoId:ids[1]||"",titulo:titulo,imagem:meta(html,"og:image"),preco:preco,precoAtual:preco,precoAntigo:pc.de||0,precoOriginal:pc.de||0,previous_price:pc.de||0,linkProduto:(resp&&resp.url)||link,linkAfiliado:link,link:link,plataforma:"mercadolivre"};return{produtos:[novo],produto:novo,total:1,itemId:novo.itemId,catalogoId:novo.catalogoId}}}catch(e){}throw erro}};module.exports.produtoPorLinkMl=w;try{produtoPorLinkMl=w}catch(e){}module.exports.__precoV2MlParaTeste=precoV2;module.exports.__precosCardMlParaTeste=precosCardMl})();
;/*pr39 Hub item exato por id/catalogo/titulo igual*/(function(){var orig=module.exports.produtoPorLinkMl;function norm(s){return String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim()}function meta(html,prop){var m=String(html||"").match(new RegExp("property=\""+prop+"\"[^>]*content=\"([^\"]+)\"","i"));return m?m[1]:""}var w=async function(link,opcoes,fakeFetch){opcoes=opcoes||{};try{return await orig(link,opcoes,fakeFetch)}catch(erro){try{var fetchFn=fakeFetch||opcoes.fetch||opcoes.fetchFn||fetch;var headers={"User-Agent":"Mozilla/5.0","Accept-Language":"pt-BR"};var ck=opcoes.cookieHeader||(typeof opcoes.cookie==="string"?opcoes.cookie:"");if(ck)headers.Cookie=ck;var resp=await fetchFn(link,{redirect:"follow",headers:headers});var html=resp&&resp.text?await resp.text():"";var titulo=meta(html,"og:title");var ids=[];var re=/MLB-?(\d{5,})/gi,mm;var txt=((resp&&resp.url)||"")+" "+link;while((mm=re.exec(txt))){var id="MLB"+mm[1];if(ids.indexOf(id)<0)ids.push(id)}var hubFn=opcoes.buscarHub||(typeof buscarHubAfiliadosMl==="function"?buscarHubAfiliadosMl:null);if(hubFn){var termos=ids.concat(titulo?[titulo]:[]);for(var i=0;i<termos.length;i++){try{var rh=await hubFn(termos[i],20,opcoes,fetchFn);var lista=(rh&&rh.produtos)||rh||[];for(var j=0;j<lista.length;j++){var c=lista[j];if(!c||!(Number(c.preco)>0))continue;var campos=[c.id,c.itemId,c.catalogoId,c.linkProduto].join(" ");var idOk=ids.some(function(x){return campos.indexOf(x)>=0});var titOk=titulo&&norm(c.titulo)===norm(titulo);if(idOk||titOk){c.linkAfiliado=link;if(titulo)c.titulo=titulo;return{produtos:[c],produto:c,total:1,itemId:c.itemId||c.id,catalogoId:c.catalogoId}}}}catch(e){}}}}catch(e){}throw erro}};module.exports.produtoPorLinkMl=w;try{produtoPorLinkMl=w}catch(e){}})();

/* Correcao: link /up/MLBU... com wid/item_id MLB... O regex antigo nao reconhecia MLBU (catalogo), a busca exata nao recebia esse codigo e o erro tecnico longo chegava ao painel. Aqui: ids exatos do redirect, candidato so com o mesmo id, e mensagem curta em portugues. Sem produto semelhante e sem inventar titulo/preco. */
;(function(){
function idsExatosMl(texto){var s=String(texto||'');try{s=decodeURIComponent(s);}catch(e){}var achados=[],vistos={},m,re=/\bMLB(U)?-?(\d{6,})\b/gi;while((m=re.exec(s))!==null){var id='MLB'+(m[1]?'U':'')+m[2];if(!vistos[id]){vistos[id]=1;achados.push(id);}}return achados;}
function mensagemCurtaMl(erro){if(erro&&/SEM_ETIQUETA|SEM_CREDENCIAL|NAO_CONECTADO/.test(String(erro.codigo||'')))return 'Falta conectar a conta do Mercado Livre. Conecte em Minhas credenciais.';return 'Não consegui ler este produto do Mercado Livre agora. Nada foi inventado; tente novamente.';}
async function idsDoRedirectMl(link,fetchFn,opcoes){var ids=idsExatosMl(link),atual=String(link||'');var envioSeguroIds=require('./envioSeguro');for(var i=0;i<8&&atual;i++){if(!envioSeguroIds.urlMlAutorizada(atual))break;var headersIds={'user-agent':(typeof UA_PAGINA!=='undefined'?UA_PAGINA:'Mozilla/5.0')};var cookieIds=envioSeguroIds.cookieHeaderMl(opcoes&&opcoes.cookie);if(cookieIds)headersIds.Cookie=cookieIds;var r;try{r=await fetchFn(atual,{redirect:'manual',headers:headersIds});}catch(e){break;}var destino=(r&&r.headers&&r.headers.get)?(r.headers.get('location')||''):'';if(!destino)break;try{destino=new URL(destino,atual).href;}catch(e){break;}if(!envioSeguroIds.urlMlAutorizada(destino))break;idsExatosMl(destino).forEach(function(id){if(ids.indexOf(id)<0)ids.push(id);});if(destino===atual)break;atual=destino;}return ids;}
function candidatoExatoMl(lista,ids){var arr=Array.isArray(lista)?lista:((lista&&lista.produtos)||[]);for(var i=0;i<arr.length;i++){var c=arr[i]||{},texto='';try{texto=JSON.stringify(c).toUpperCase();}catch(e){}var bate=ids.some(function(id){return texto.indexOf(id)>=0;});var titulo=String(c.titulo||c.title||c.nome||c.name||'').trim();var preco=Number(c.preco!=null?c.preco:c.price)||0;if(bate&&titulo&&preco>0){var antigo=Number(c.precoAntigo||c.precoOriginal||c.original_price)||0;return Object.assign({},c,{titulo:titulo,nome:titulo,preco:preco,precoAtual:preco,precoAntigo:antigo>preco?antigo:null,precoOriginal:antigo>preco?antigo:undefined,imagem:c.imagem||c.image||c.thumbnail||'',fonte:'hub-ml-item-exato'});}}return null;}
var anterior=module.exports.produtoPorLinkMl;
if(typeof anterior==='function'&&!anterior.__mensagemCurtaMl){var corrigida=async function(link,opcoes){opcoes=opcoes||{};try{return await anterior(link,opcoes);}catch(erro){try{var fetchFn=opcoes.fetch||opcoes.fetchFn||(typeof fetch!=='undefined'?fetch:null);var hubFn=opcoes.buscarHub||(typeof buscarHubAfiliadosMl==='function'?buscarHubAfiliadosMl:null);if(fetchFn&&hubFn&&(opcoes.etiqueta||opcoes.cookie)){var ids=await idsDoRedirectMl(link,fetchFn,opcoes);var termos=ids.filter(function(id){return id.indexOf('MLBU')!==0;}).concat(ids.filter(function(id){return id.indexOf('MLBU')===0;}));for(var i=0;i<termos.length;i++){var achados=null;try{achados=await hubFn(termos[i],10,opcoes,fetchFn);}catch(e){}var produto=candidatoExatoMl(achados,ids);if(produto){var itemId=ids.filter(function(id){return id.indexOf('MLBU')!==0;})[0]||produto.itemId||'';var catalogoId=ids.filter(function(id){return id.indexOf('MLBU')===0;})[0]||produto.catalogoId||'';produto.itemId=itemId;produto.catalogoId=catalogoId;return {produtos:[produto],produto:produto,total:1,itemId:itemId,catalogoId:catalogoId};}}}}catch(e){}var curto=new Error(mensagemCurtaMl(erro));curto.codigo=(erro&&erro.codigo)||'ML_NAO_LIDO';curto.status=(erro&&erro.status)||422;throw curto;}};corrigida.__mensagemCurtaMl=true;module.exports.produtoPorLinkMl=corrigida;try{produtoPorLinkMl=corrigida;}catch(e){}}
module.exports.__idsExatosMlParaTeste=idsExatosMl;module.exports.__mensagemCurtaMlParaTeste=mensagemCurtaMl;module.exports.__candidatoExatoMlParaTeste=candidatoExatoMl;
})();
/* repassa fetch do 3o argumento (testes/servidor) */
;(function(){var ant=module.exports.produtoPorLinkMl;module.exports.produtoPorLinkMl=async function(link,opcoes,fetchArg){opcoes=Object.assign({},opcoes||{});if(fetchArg&&!opcoes.fetch)opcoes.fetch=fetchArg;return ant(link,opcoes,fetchArg);};})();

/* OAuth ML: se Hub/pagina nao lerem o link, consulta o item exato pela API oficial.
   So aceita MLB do redirect e resposta com o mesmo id, titulo e preco > 0. */
;(function(){
  var anteriorOAuth = module.exports.produtoPorLinkMl;
  if (typeof anteriorOAuth !== 'function' || anteriorOAuth.__oauthItemExato) return;
  function idsMlb(texto){var out=[],m,re=/\bMLB(U)?-?(\d{6,})\b/gi;var s=String(texto||'');try{s=decodeURIComponent(s);}catch(e){}while((m=re.exec(s))){var id='MLB'+(m[1]?'U':'')+m[2];if(out.indexOf(id)<0)out.push(id);}return out;}
  function analisarRedirectMl(texto){var s=String(texto||'');try{s=decodeURIComponent(s);}catch(e){}var catalogo=(s.match(/\/(?:p|up)\/(MLBU?\d{6,})/i)||[])[1]||'';catalogo=catalogo.toUpperCase();var item=(s.match(/pdp_filters=[^&#]*item_id[:=](MLB\d{6,})/i)||s.match(/[?&#]wid=(MLB\d{6,})/i)||s.match(/[?&#]item_id=(MLB\d{6,})/i)||[])[1]||'';item=item.toUpperCase();var itens=item?[item]:idsMlb(s).filter(function(id){return id!==catalogo&&id.indexOf('MLBU')!==0;});return {itemIds:itens,catalogoId:catalogo};}
  async function idsRedirect(link,fetchFn,opcoes){var info=analisarRedirectMl(link),atual=String(link||'');var envioSeguroOauth=require('./envioSeguro');for(var i=0;i<8&&atual;i++){if(!envioSeguroOauth.urlMlAutorizada(atual))break;var headersOauth={'user-agent':'Mozilla/5.0'};var cookieOauth=envioSeguroOauth.cookieHeaderMl(opcoes&&opcoes.cookie);if(cookieOauth)headersOauth.Cookie=cookieOauth;var r;try{r=await fetchFn(atual,{redirect:'manual',headers:headersOauth});}catch(e){break;}var destino=r&&r.headers&&r.headers.get?r.headers.get('location')||'':'';if(!destino)break;try{destino=new URL(destino,atual).href;}catch(e){break;}if(!envioSeguroOauth.urlMlAutorizada(destino))break;var parte=analisarRedirectMl(destino);if(parte.catalogoId)info.catalogoId=parte.catalogoId;if(parte.itemIds.length)info.itemIds=parte.itemIds;if(destino===atual)break;atual=destino;}info.itemIds=info.itemIds.filter(function(id){return id!==info.catalogoId;});return info;}
  var corrigida = async function(link,opcoes,fetchArg){
    opcoes = opcoes || {};
    try { return await anteriorOAuth(link,opcoes,fetchArg); }
    catch (erro) {
      try {
        var usuario = opcoes.oauthUsuario || opcoes.usuario;
        var buscar = opcoes.buscarItemOAuth || null;
        if (!buscar && usuario) {
          var oauth = require('./mercadolivreOAuth');
          var servico = oauth.criarServico({fetch: opcoes.fetch || fetchArg || fetch});
          buscar = function(id,catalogoId){ return servico.buscarItemExato(usuario,id,{catalogoId:catalogoId}); };
        }
        if (buscar) {
          var fetchFn = opcoes.fetch || fetchArg || fetch;
          var infoRedirect = await idsRedirect(link,fetchFn,opcoes);
          var ids = infoRedirect.itemIds;
          console.log('[ml-oauth-fallback] item='+(ids[0]||'-')+' catalogo='+(infoRedirect.catalogoId||'-'));
          for (var i=0;i<ids.length;i++) {
            try {
              var produto = await buscar(ids[i],infoRedirect.catalogoId||'');
              if (produto && String(produto.id||produto.itemId).toUpperCase()===ids[i] && produto.titulo && Number(produto.preco)>0) {
                produto.linkAfiliado = link; produto.link = link;
                return {produtos:[produto],produto:produto,total:1,itemId:ids[i]};
              }
            } catch(e) { console.log('[ml-oauth-fallback] id='+ids[i]+' codigo='+((e&&e.codigo)||'-')+' http='+((e&&e.httpStatus)||'-')); }
          }
        } else { console.log('[ml-oauth-fallback] sem usuario OAuth para link ML'); }
      } catch(e) {}
      throw erro;
    }
  };
  corrigida.__oauthItemExato = true;
  module.exports.__analisarRedirectMlParaTeste = analisarRedirectMl;
  module.exports.produtoPorLinkMl = corrigida;
  try { produtoPorLinkMl = corrigida; } catch(e) {}
})();


/* Hub/cookie Barbara exato: API oficial recusa anuncio de terceiro (403
   PolicyAgent) e catalogo nao traz preco. Ultima fonte: Hub de afiliados
   com a sessao salva, buscando item/catalogo/URL final e aceitando SOMENTE
   o mesmo MLB do redirect (catalogo sozinho nao aceita buy-box de outro
   vendedor). Sem semelhante, sem manual, sem inventar. Cookie expirado
   vira mensagem clara para recoletar no tablet. */
;(function(){
  var anteriorHub = module.exports.produtoPorLinkMl;
  if (typeof anteriorHub !== 'function' || anteriorHub.__hubExatoCookie) return;
  function idsTexto(texto){var out=[],m,re=/\bMLB(U)?-?(\d{6,})\b/gi;var s=String(texto||'');try{s=decodeURIComponent(s);}catch(e){}while((m=re.exec(s))){var id='MLB'+(m[1]?'U':'')+m[2];if(out.indexOf(id)<0)out.push(id);}return out;}
  async function redirectInfo(link,fetchFn,opcoes){
    var info={itemIds:[],catalogoId:'',urlFinal:String(link||'')};
    function absorver(url){
      var s=String(url||'');try{s=decodeURIComponent(s);}catch(e){}
      var cat=(s.match(/\/(?:p|up)\/(MLBU?\d{6,})/i)||[])[1]||'';
      if(cat)info.catalogoId=cat.toUpperCase();
      var item=(s.match(/pdp_filters=[^&#]*item_id[:=](MLB\d{6,})/i)||s.match(/[?&#]wid=(MLB\d{6,})/i)||s.match(/[?&#]item_id=(MLB\d{6,})/i)||[])[1]||'';
      if(item)info.itemIds=[item.toUpperCase()];
      else{var outros=idsTexto(s).filter(function(id){return id!==info.catalogoId&&id.indexOf('MLBU')!==0;});if(outros.length&&!info.itemIds.length)info.itemIds=outros;}
      if(s)info.urlFinal=s;
    }
    absorver(link);
    var atual=String(link||'');
    var envioSeguroHub=require('./envioSeguro');
    for(var i=0;i<8&&atual;i++){
      if(!envioSeguroHub.urlMlAutorizada(atual))break;
      var headersHub={'user-agent':'Mozilla/5.0'};
      var cookieHub=envioSeguroHub.cookieHeaderMl(opcoes&&opcoes.cookie);
      if(cookieHub)headersHub.Cookie=cookieHub;
      var r;try{r=await fetchFn(atual,{redirect:'manual',headers:headersHub});}catch(e){break;}
      var destino=r&&r.headers&&r.headers.get?r.headers.get('location')||'':'';
      if(!destino)break;
      try{destino=new URL(destino,atual).href;}catch(e){break;}
      if(!envioSeguroHub.urlMlAutorizada(destino))break;
      absorver(destino);
      if(destino===atual)break;
      atual=destino;
    }
    info.itemIds=info.itemIds.filter(function(id){return id!==info.catalogoId;});
    return info;
  }
  function candidatoHubExato(lista,info){
    var arr=Array.isArray(lista)?lista:((lista&&lista.produtos)||[]);
    var exigidos=info.itemIds.length?info.itemIds:(info.catalogoId?[info.catalogoId]:[]);
    for(var i=0;i<arr.length;i++){
      var c=arr[i]||{},texto='';
      try{texto=JSON.stringify(c).toUpperCase().replace(/-/g,'');}catch(e){}
      var bate=exigidos.some(function(id){return texto.indexOf(id)>=0;});
      var titulo=String(c.titulo||c.title||c.nome||c.name||'').trim();
      var preco=Number(c.preco!=null?c.preco:c.price)||0;
      if(bate&&titulo&&preco>0){
        var antigo=Number(c.precoAntigo||c.precoOriginal||c.original_price)||0;
        return Object.assign({},c,{id:info.itemIds[0]||c.id,itemId:info.itemIds[0]||c.itemId||'',catalogoId:info.catalogoId||c.catalogoId||'',titulo:titulo,nome:titulo,preco:preco,precoAtual:preco,precoAntigo:antigo>preco?antigo:null,precoOriginal:antigo>preco?antigo:undefined,imagem:c.imagem||c.image||c.thumbnail||'',fonte:'hub-ml-cookie-item-exato'});
      }
    }
    return null;
  }
  var corrigida=async function(link,opcoes,fetchArg){
    opcoes=opcoes||{};
    try{return await anteriorHub(link,opcoes,fetchArg);}
    catch(erro){
      var fetchFn=opcoes.fetch||fetchArg||opcoes.fetchFn||(typeof fetch!=='undefined'?fetch:null);
      var hubFn=opcoes.buscarHub||(typeof buscarHubAfiliadosMl==='function'?buscarHubAfiliadosMl:null);
      if(!fetchFn||!hubFn||!(opcoes.cookie||opcoes.etiqueta))throw erro;
      var info=await redirectInfo(link,fetchFn,opcoes);
      if(!info.itemIds.length&&!info.catalogoId)throw erro;
      var termos=[];
      info.itemIds.forEach(function(id){termos.push(id);termos.push('https://produto.mercadolivre.com.br/'+id.replace(/^(MLB)(\d+)$/,'$1-$2'));});
      if(info.catalogoId){termos.push(info.catalogoId);termos.push('https://www.mercadolivre.com.br/p/'+info.catalogoId);}
      if(info.urlFinal&&termos.indexOf(info.urlFinal)<0)termos.push(info.urlFinal);
      var cookieExpirado=false;
      for(var i=0;i<termos.length;i++){
        var achados=null;
        try{achados=await hubFn(termos[i],20,opcoes,fetchFn);}
        catch(e){if(/expirada|bloqueada/i.test(String(e&&e.message||'')))cookieExpirado=true;continue;}
        var produto=candidatoHubExato(achados,info);
        console.log('[ml-hub-exato] item='+(info.itemIds[0]||'-')+' catalogo='+(info.catalogoId||'-')+' termo='+(i+1)+'/'+termos.length+' achou='+(produto?'sim':'nao'));
        if(produto){
          if(/meli\.la/i.test(String(link||''))){produto.link=link;produto.linkAfiliado=link;}
          return {produtos:[produto],produto:produto,total:1,itemId:info.itemIds[0]||'',catalogoId:info.catalogoId||''};
        }
      }
      if(cookieExpirado){
        var e2=new Error('Sessão do Mercado Livre da Bárbara expirada ou bloqueada. Recolete o cookie no tablet em Configurações e tente de novo.');
        e2.codigo='ML_COOKIE_EXPIRADO';e2.status=422;throw e2;
      }
      throw erro;
    }
  };
  corrigida.__hubExatoCookie=true;
  module.exports.__candidatoHubExatoMlParaTeste=candidatoHubExato;
  module.exports.produtoPorLinkMl=corrigida;
  try{produtoPorLinkMl=corrigida;}catch(e){}
})();

/* Hub por titulo exato: buscar no Hub por item/catalogo/URL retorna 0 ou
   400 para alguns anuncios, e a API oficial recusa preco de terceiro.
   Ultima fonte: titulo exato do catalogo oficial (/products/{catalogo},
   que responde 200 com name/pictures) ou do og:title da pagina final,
   busca no Hub de afiliados por esse titulo e aceita SOMENTE candidato
   com o mesmo MLB do redirect. Semelhante nunca, manual nunca. */
;(function(){
  var anteriorTitulo = module.exports.produtoPorLinkMl;
  if (typeof anteriorTitulo !== 'function' || anteriorTitulo.__hubTituloExato) return;
  function limparTitulo(t){
    var s = String(t||'').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;/g,"'")
      .replace(/\s*[|\-–]\s*Mercado Livre.*$/i,'').replace(/\s+/g,' ').trim();
    if (s.length < 8) return '';
    if (/^(mercado livre|verifica|account|login|bloqueado)/i.test(s)) return '';
    return s;
  }
  function tituloOg(html){
    var s = String(html||'');
    var m = s.match(/property=["']og:title["'][^>]*content=["']([^"']+)["']/i)
      || s.match(/content=["']([^"']+)["'][^>]*property=["']og:title["']/i)
      || s.match(/name=["']twitter:title["'][^>]*content=["']([^"']+)["']/i)
      || s.match(/<title[^>]*>([^<]+)<\/title>/i);
    return limparTitulo(m && m[1]);
  }
  async function redirectInfo(link, fetchFn, opcoes){
    var info = { itemId:'', catalogoId:'', urlFinal:String(link||'') };
    function absorver(url){
      var s = String(url||''); try { s = decodeURIComponent(s); } catch(e){}
      var cat = (s.match(/\/(?:p|up)\/(MLBU?\d{6,})/i)||[])[1]||'';
      if (cat) info.catalogoId = cat.toUpperCase();
      var item = (s.match(/pdp_filters=[^&#]*item_id[:=](MLB\d{6,})/i)
        || s.match(/[?&#]wid=(MLB\d{6,})/i)
        || s.match(/[?&#]item_id=(MLB\d{6,})/i)
        || s.match(/\/(MLB)-?(\d{6,})(?:[-/?#]|$)/i)||[])[1]||'';
      if (item && /^MLB$/i.test(item)) {
        var mPath = s.match(/\/(MLB)-?(\d{6,})(?:[-/?#]|$)/i);
        item = mPath ? 'MLB' + mPath[2] : '';
      }
      if (item) info.itemId = item.toUpperCase();
      if (s) info.urlFinal = s;
    }
    absorver(link);
    var atual = String(link||'');
    var envioSeguroTitulo2 = require('./envioSeguro');
    for (var i=0;i<8&&atual;i++){
      if (!envioSeguroTitulo2.urlMlAutorizada(atual)) break;
      var headersTitulo = {'user-agent':'Mozilla/5.0'};
      var cookieTitulo = envioSeguroTitulo2.cookieHeaderMl(opcoes && opcoes.cookie);
      if (cookieTitulo) headersTitulo.Cookie = cookieTitulo;
      var r; try { r = await fetchFn(atual,{redirect:'manual',headers:headersTitulo}); } catch(e){ break; }
      var destino = r && r.headers && r.headers.get ? r.headers.get('location')||'' : '';
      if (!destino) break;
      try { destino = new URL(destino, atual).href; } catch(e){ break; }
      if (!envioSeguroTitulo2.urlMlAutorizada(destino)) break;
      absorver(destino);
      if (destino === atual) break;
      atual = destino;
    }
    if (info.itemId === info.catalogoId) info.itemId = '';
    try {
      var fim = new URL(info.urlFinal || '');
      info.destinoTipo = /account-verification|\/gz\//i.test(fim.pathname)
        ? 'verificacao'
        : /^\/(?:sec|social|perfil|profile)(?:\/|$)/i.test(fim.pathname)
        ? 'social'
        : /^\/up\//i.test(fim.pathname) ? 'up'
        : /^\/p\//i.test(fim.pathname) ? 'catalogo'
        : /produto\.mercadolivre/i.test(fim.hostname) ? 'produto'
        : /meli\.la/i.test(fim.hostname) ? 'curto' : 'outro';
    } catch (e) { info.destinoTipo = 'outro'; }
    return info;
  }
  async function tituloCatalogo(info, opcoes, fetchFn){
    if (!info.catalogoId) return null;
    try {
      var headers = { accept:'application/json', 'user-agent':'Mozilla/5.0' };
      try {
        var tokenCatalogo = opcoes.accessToken || opcoes.token ||
          (typeof obterToken === 'function'
            ? await obterToken(opcoes.env, fetchFn, opcoes.oauthUsuario || opcoes.usuario)
            : null);
        if (tokenCatalogo) headers.authorization = 'Bearer ' + tokenCatalogo;
      } catch(e) { /* sem token, API pode recusar; Hub continua */ }
      var r = await fetchFn('https://api.mercadolibre.com/products/'+info.catalogoId, { headers:headers });
      if (!r || (r.ok === false) || r.status >= 400) return null;
      var j = r.json ? await r.json().catch(function(){return{};}) : {};
      var titulo = limparTitulo(j.name || j.title);
      if (!titulo) return null;
      var foto = '';
      var pics = j.pictures || j.images || [];
      if (pics[0]) foto = pics[0].secure_url || pics[0].url || '';
      return { titulo:titulo, imagem:foto, fonte:'catalogo' };
    } catch(e){ return null; }
  }
  async function tituloPagina(info, opcoes, fetchFn){
    if (!info.urlFinal || /account-verification|\/gz\//.test(info.urlFinal)) return null;
    try {
      var envioSeguroTitulo = require('./envioSeguro');
      if (!envioSeguroTitulo.urlMlAutorizada(info.urlFinal)) return null;
      var pagina = await envioSeguroTitulo.buscarPaginaMlSegura(
        info.urlFinal, { cookie: opcoes.cookie || null }, fetchFn);
      var html = pagina.html || '';
      var titulo = tituloOg(html);
      if (!titulo) return null;
      var img = (html.match(/property=["']og:image["'][^>]*content=["']([^"']+)["']/i)||[])[1]||'';
      return { titulo:titulo, imagem:img.replace(/&amp;/g,'&'), fonte:'og' };
    } catch(e){ return null; }
  }
  function candidatoTituloExato(lista, info, tituloBuscado){
    var arr = Array.isArray(lista) ? lista : ((lista && lista.produtos) || []);
    if (!info.itemId && !info.catalogoId) return null;
    for (var i=0;i<arr.length;i++){
      var c = arr[i] || {}, texto = '';
      try { texto = JSON.stringify(c).toUpperCase().replace(/-/g,''); } catch(e){}
      // Identidade propria do card (id/item/url), nao qualquer MLB
      // aninhado em recomendacoes do JSON do Hub.
      var textoProprio = [c.id, c.itemId, c.catalogoId, c.urlOriginal,
        c.permalink, c.url, c.link, c.productLink].filter(Boolean)
        .join(' ').toUpperCase().replace(/-/g, '');
      var idsCandidato = textoProprio.match(/MLBU?\d{6,}/g) || [];
      var temItem = textoProprio.indexOf(info.itemId) >= 0 ||
        texto.indexOf(info.itemId) >= 0;
      var temCatalogo = info.catalogoId &&
        (textoProprio.indexOf(info.catalogoId) >= 0 ||
         texto.indexOf(info.catalogoId) >= 0);
      var itemDivergente = idsCandidato.some(function(id){
        return id !== info.itemId && id !== info.catalogoId; });
      // RO-002: card do Hub pode trazer so o catalogo (/p/MLB29736240)
      // e nao o item do redirect (MLB5523722395). Aceita catalogo +
      // titulo exato somente sem nenhum item divergente no card;
      // semelhante ou outro vendedor do catalogo nunca entra.
      var tituloCandidato = String(c.titulo||c.title||c.nome||c.name||'')
        .normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
        .replace(/[^a-z0-9]+/g,' ').trim();
      var tituloBuscadoNorm = String(tituloBuscado||'')
        .normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
        .replace(/[^a-z0-9]+/g,' ').trim();
      var tituloEquivalente = tituloCandidato && tituloBuscadoNorm &&
        (tituloCandidato === tituloBuscadoNorm ||
         tituloCandidato.indexOf(tituloBuscadoNorm) >= 0 ||
         tituloBuscadoNorm.indexOf(tituloCandidato) >= 0 ||
         (function(){
           var a = tituloCandidato.split(' ').filter(function(x){return x.length>2;});
           var b = tituloBuscadoNorm.split(' ').filter(function(x){return x.length>2;});
           if (!a.length || !b.length) return false;
           var comuns = a.filter(function(x){return b.indexOf(x)>=0;}).length;
           return comuns / Math.max(a.length, b.length) >= 0.8;
         })());
      // Reconfirmacao producao: snapshot aprovado pode conhecer so o
      // catalogo. O card Hub que prova o par catalogo+item (campo
      // proprio itemId/pdp_filters, nao recomendacao aninhada) com
      // titulo equivalente identifica o anuncio exato; dois itens
      // divergentes no mesmo card bloqueiam. Sem par provado, nao
      // aceita: catalogo sozinho nunca vira item inventado.
      var itensProprios = Array.from(new Set(idsCandidato.filter(function(id){
        return id !== info.catalogoId; })));
      var itemDoCard = '';
      if (!info.itemId && temCatalogo && tituloEquivalente &&
          itensProprios.length === 1) {
        itemDoCard = itensProprios[0];
      }
      if (!temItem && !itemDoCard && !(temCatalogo && !itemDivergente &&
          tituloEquivalente)) continue;
      if (itemDivergente && !temItem && !itemDoCard) continue;
      if (!info.itemId && !itemDoCard) continue;
      var titulo = String(c.titulo||c.title||c.nome||c.name||tituloBuscado||'').trim();
      var preco = Number(c.preco != null ? c.preco : c.price) || 0;
      if (!titulo || !(preco > 0)) continue;
      var antigo = Number(c.precoAntigo||c.precoOriginal||c.original_price)||0;
      return Object.assign({}, c, {
        id: info.itemId || itemDoCard, itemId: info.itemId || itemDoCard,
        catalogoId: info.catalogoId||c.catalogoId||'',
        titulo: titulo, nome: titulo, preco: preco, precoAtual: preco,
        precoAntigo: antigo > preco ? antigo : null,
        precoOriginal: antigo > preco ? antigo : undefined,
        imagem: c.imagem||c.image||c.thumbnail||'',
        fonte: 'hub-ml-titulo-exato',
        fonteDe: antigo > preco ? 'hub-ml-titulo-exato' : null
      });
    }
    return null;
  }
  var corrigida = async function(link, opcoes, fetchArg){
    opcoes = opcoes || {};
    try { return await anteriorTitulo(link, opcoes, fetchArg); }
    catch (erro) {
      var fetchFn = opcoes.fetch || fetchArg || opcoes.fetchFn || (typeof fetch!=='undefined' ? fetch : null);
      var hubFn = opcoes.buscarHub || (typeof buscarHubAfiliadosMl==='function' ? buscarHubAfiliadosMl : null);
      if (!fetchFn || !hubFn || !(opcoes.cookie || opcoes.etiqueta)) throw erro;
      var info = await redirectInfo(link, fetchFn, opcoes);
      if (!info.itemId) throw erro;
      // Hub por identidade exata antes do titulo: card com itemId
      // do redirect dispensa titulo; catalogo sozinho continua
      // exigindo titulo exato em candidatoTituloExato.
      var termosId = [info.itemId, info.catalogoId].filter(Boolean);
      for (var ti=0; ti<termosId.length; ti++) {
        try {
          var achadosId = await hubFn(termosId[ti], 20, opcoes, fetchFn);
          var produtoId = candidatoTituloExato(achadosId, info, '');
          console.log('[ml-hub-id] item='+info.itemId+' catalogo='+(info.catalogoId||'-')
            +' termo='+termosId[ti]+' achou='+(produtoId?'sim':'nao'));
          if (produtoId) {
            produtoId.titularidadeComprovada = false;
            try {
              var urlItemId = 'https://produto.mercadolivre.com.br/' +
                info.itemId.replace(/^(MLB)(\d+)$/, '$1-$2');
              var mapaId = await criarLinksAfiliadosMl([urlItemId], opcoes, fetchFn);
              if (mapaId && mapaId[urlItemId]) {
                produtoId.link = mapaId[urlItemId];
                produtoId.linkAfiliado = mapaId[urlItemId];
                produtoId.titularidadeComprovada = true;
              }
            } catch(e) {}
            if (!produtoId.titularidadeComprovada && /meli\.la/i.test(String(link||''))) {
              produtoId.link = link; produtoId.linkAfiliado = link;
              produtoId.motivoTitularidade = 'Link colado sem titularidade comprovada; gere pelo garimpo da sua conta.';
            }
            return { produtos:[produtoId], produto:produtoId, total:1, itemId:info.itemId, catalogoId:info.catalogoId||'' };
          }
        } catch(e) { /* segue para titulo */ }
      }
      var fontes = [];
      var doCatalogo = await tituloCatalogo(info, opcoes, fetchFn);
      if (doCatalogo) fontes.push(doCatalogo);
      var daPagina = await tituloPagina(info, opcoes, fetchFn);
      if (daPagina && !fontes.some(function(f){return f.titulo===daPagina.titulo;})) fontes.push(daPagina);
      for (var i=0;i<fontes.length;i++){
        var achados = null;
        try { achados = await hubFn(fontes[i].titulo, 20, opcoes, fetchFn); } catch(e){ continue; }
        var produto = candidatoTituloExato(achados, info, fontes[i].titulo);
        console.log('[ml-hub-titulo] item='+info.itemId+' catalogo='+(info.catalogoId||'-')
          +' fonte='+fontes[i].fonte+' achou='+(produto?'sim':'nao'));
        if (produto){
          if (!produto.imagem && fontes[i].imagem) produto.imagem = fontes[i].imagem;
          // RO-002/titularidade: meli.la colado nao e da conta.
          // Regenera com createLink da conta para o item exato;
          // sem regeneracao, marca nao comprovada (aprovacao bloqueia).
          produto.titularidadeComprovada = false;
          try {
            var urlItem = 'https://produto.mercadolivre.com.br/' +
              info.itemId.replace(/^(MLB)(\d+)$/, '$1-$2');
            var mapaLinks = await criarLinksAfiliadosMl([urlItem], opcoes, fetchFn);
            if (mapaLinks && mapaLinks[urlItem]) {
              produto.link = mapaLinks[urlItem];
              produto.linkAfiliado = mapaLinks[urlItem];
              produto.titularidadeComprovada = true;
            }
          } catch(e) { /* mantem bloqueado na aprovacao */ }
          if (!produto.titularidadeComprovada && /meli\.la/i.test(String(link||''))){
            produto.link = link; produto.linkAfiliado = link;
            produto.motivoTitularidade = 'Link colado sem titularidade comprovada; gere pelo garimpo da sua conta.';
          }
          return { produtos:[produto], produto:produto, total:1, itemId:info.itemId, catalogoId:info.catalogoId||'' };
        }
      }
      throw erro;
    }
  };
  corrigida.__hubTituloExato = true;
  module.exports.__candidatoHubTituloMlParaTeste = candidatoTituloExato;
  module.exports.__tituloOgMlParaTeste = tituloOg;
  module.exports.produtoPorLinkMl = corrigida;
  try { produtoPorLinkMl = corrigida; } catch(e){}
})();

module.exports.__criarLinksAfiliadosMlParaTeste = criarLinksAfiliadosMl; // OS-001A ajuste CTO

/* OS-001B fontes: enriquecer oferta ML antes da aprovacao lendo uma
   vez a pagina do anuncio correspondente (identidade, De, Por,
   condicao, alternativo/parcelas, percentual oficial, fonte/horario).
   Sem leitura comprovada, condicao fica indeterminada e o motor nao
   apresenta o preco como incondicional. */
async function enriquecerOfertaMl(oferta, opcoes, fetchFn) {
  var o = Object.assign({}, oferta || {});
  var op = opcoes || {};
  // Enriquecimento nunca modifica oferta ja aprovada sem nova aprovacao.
  if ((o.precoSnapshot && o.mensagemAprovada) || o.etapaOferta === 'aprovada') {
    var erroAprovada = new Error('Oferta ja aprovada nao pode ser enriquecida/alterada sem nova aprovacao explicita.');
    erroAprovada.codigo = 'exige_nova_aprovacao';
    throw erroAprovada;
  }
  var link = String(o.linkAfiliado || o.link || o.url || '');
  var envioSeguro = require('./envioSeguro');
  if (!envioSeguro.urlMlAutorizada(link)) {
    var erroUrl = new Error('Endereco fora dos dominios autorizados do Mercado Livre; nenhuma credencial foi enviada.');
    erroUrl.codigo = 'url_nao_autorizada';
    throw erroUrl;
  }
  var cookie = null;
  try { cookie = op.cookie ? (typeof cookieCompletoMl === 'function' ? cookieCompletoMl(op.cookie) : String(op.cookie)) : null; } catch (e) {}
  var pagina = await envioSeguro.buscarPaginaMlSegura(link, { cookie: cookie }, fetchFn || op.fetchFn || op.fetch);
  var html = pagina.html;
  var final = pagina.finalUrl;
  var idsFinal = String(final).match(/MLB-?\d{6,}/gi) || [];
  var idsHtml = String(html).match(/MLB-?\d{6,}/gi) || [];
  var normalizarId = function (x) { return String(x || '').toUpperCase().replace('-', ''); };
  var idBruto = normalizarId(o.itemId || o.anuncioId || o.id || '');
  var idOferta = /^MLB\d{6,}$/.test(idBruto) ? idBruto : '';
  var catalogoOferta = normalizarId(o.catalogoId ||
    (/^MLBU?\d{6,}$/.test(idBruto) ? idBruto : ''));
  var idsPagina = idsFinal.concat(idsHtml).map(normalizarId);
  if (idOferta && catalogoOferta && idOferta === catalogoOferta) {
    // Fila legada: catalogo gravado como item. Item exato vem do
    // destino (pdp_filters/wid) ou do HTML da pagina correspondente.
    var fonteItem = String(final) + ' ' + String(html).slice(0, 300000);
    try { fonteItem = decodeURIComponent(fonteItem); } catch (e) {}
    var mItemPagina = fonteItem.match(/pdp_filters=[^&#\s]*item_id[:=](MLB\d{6,})/i) ||
      fonteItem.match(/[?&#]wid=(MLB\d{6,})/i) ||
      fonteItem.match(/[?&#]item_id=(MLB\d{6,})/i);
    if (mItemPagina && normalizarId(mItemPagina[1]) !== catalogoOferta) {
      idOferta = normalizarId(mItemPagina[1]);
    }
  }
  if (idOferta.indexOf('MLB') === 0 && idOferta !== catalogoOferta) {
    if (!idsPagina.includes(idOferta)) {
      var erroId = new Error('Identidade do anuncio nao confirmada na pagina correspondente; enriquecimento bloqueado.');
      erroId.codigo = idsPagina.length ? 'identidade_divergente' : 'identidade_nao_confirmada';
      throw erroId;
    }
  } else if (idsFinal.length || catalogoOferta) {
    var decodificado = final; try { decodificado = decodeURIComponent(final); } catch(e){}
    var itemRedirect = (decodificado.match(/pdp_filters=[^&#]*item_id[:=](MLB\d{6,})/i)
      || decodificado.match(/[?&#]wid=(MLB\d{6,})/i) || [])[1];
    var catalogoRedirect = (decodificado.match(/\/(?:p|up)\/(MLBU?\d{6,})/i) || [])[1];
    if (catalogoOferta && catalogoRedirect &&
        normalizarId(catalogoRedirect) !== catalogoOferta) {
      var erroCat = new Error('Catálogo divergente no destino; enriquecimento bloqueado.');
      erroCat.codigo = 'identidade_divergente'; throw erroCat;
    }
    idOferta = itemRedirect ? normalizarId(itemRedirect)
      : normalizarId(idsFinal.map(normalizarId)
          .find(function(id){ return id !== normalizarId(catalogoRedirect || ''); }) || '');
    if (!idOferta && catalogoOferta && idsPagina.includes(catalogoOferta)) {
      // Pagina do catalogo sem item exato no destino: identidade e o
      // catalogo (titularidade registrada para ele), nunca um item
      // inventado/semelhante.
      idOferta = catalogoOferta;
    }
    if (!idOferta) {
      var erroItem = new Error('Item exato não confirmado no destino; enriquecimento bloqueado.');
      erroItem.codigo = 'identidade_nao_confirmada'; throw erroItem;
    }
  } else {
    var erroSemId = new Error('Identidade do anuncio nao confirmada (sem MLB no destino); enriquecimento bloqueado.');
    erroSemId.codigo = 'identidade_nao_confirmada';
    throw erroSemId;
  }
  var dados = extrairPrecosMlHtml(html);
  console.log('[ml-enriquecer] item=' + idOferta +
    ' catalogo=' + (catalogoOferta || '-') +
    ' precoCentavos=' + Math.round((dados.preco || 0) * 100) +
    ' pix=' + (dados.condicaoPagamento ? 'sim' : 'nao') +
    ' pixTextoBloco=' + (dados.diagnosticoCondicao && dados.diagnosticoCondicao.pixTextoBloco ? 'sim' : 'nao') +
    ' alternativo=' + (dados.precoAlternativo ? 'sim' : 'nao') +
    ' parcelas=' + (dados.parcelas ? 'sim' : 'nao'));
  if (!(dados.preco > 0)) {
    var erro = new Error('Preco do anuncio nao encontrado na pagina; oferta nao aprovada como incondicional.');
    erro.codigo = 'preco_nao_encontrado';
    throw erro;
  }
  // Entrada ja comprovada (Hub card estruturado) nao e apagada em
  // silencio se a pagina nao repetir Pix/De no MESMO preco/item:
  // preserva a prova da entrada. Preco diferente sem reconfirmar a
  // condicao bloqueia visivel, nunca vira preco incondicional.
  var motorEnriq = require('./precoMotor');
  var snapEntrada = null;
  try { snapEntrada = motorEnriq.normalizarOferta(o); } catch (e) {}
  var mesmoPreco = snapEntrada && snapEntrada.precoCentavos != null &&
    snapEntrada.precoCentavos === motorEnriq.parseCentavos(dados.preco);
  // RO f0a8eb8: snapshot estruturado do Garimpo e a fonte ate a
  // pagina do mesmo item provar cada campo. Pagina sem centavos
  // explicitos nao trunca centavos do snapshot (3499,20 -> 3499,00).
  if (snapEntrada && snapEntrada.precoCentavos != null &&
      motorEnriq.parseCentavos(dados.preco) ===
        Math.floor(snapEntrada.precoCentavos / 100) * 100 &&
      snapEntrada.precoCentavos % 100 !== 0) {
    dados.preco = snapEntrada.precoCentavos / 100;
    mesmoPreco = true;
  }
  // Preco da pagina divergente nao substitui o card em silencio:
  // mantem snapshot, avisa antes/depois e exige nova aprovacao
  // explicita apos conferencia. Alternativo/parcelas da leitura
  // divergente nao sao adotados.
  if (snapEntrada && snapEntrada.precoCentavos != null && !mesmoPreco) {
    o.divergenciaPrecoPagina = true;
    o.divergenciaLeitura = 'Preço divergente na leitura do anúncio: Garimpo ' +
      motorEnriq.formatarCentavos(snapEntrada.precoCentavos) + ' → anúncio ' +
      motorEnriq.formatarCentavos(motorEnriq.parseCentavos(dados.preco)) +
      '. Valor do Garimpo mantido; confira antes de aprovar.';
    o.exigeNovaAprovacao = true;
    o.motivoNovaAprovacao = 'preco_alterado_leitura_anuncio';
    dados.preco = snapEntrada.precoCentavos / 100;
    dados.precoAntigo = snapEntrada.precoOriginalCentavos != null
      ? snapEntrada.precoOriginalCentavos / 100 : null;
    dados.precoOriginal = dados.precoAntigo;
    dados.fonteDe = snapEntrada.fonteDe || o.fonteDe || null;
    dados.deComprovado = dados.precoAntigo != null;
    dados.condicaoPagamento = snapEntrada.condicaoPagamento || null;
    dados.precoAlternativo = snapEntrada.precoAlternativoCentavos != null
      ? snapEntrada.precoAlternativoCentavos / 100 : null;
    dados.parcelas = snapEntrada.condicaoPagamento &&
      snapEntrada.condicaoPagamento.parcelas
      ? { quantidade: snapEntrada.condicaoPagamento.parcelas.quantidade,
          valor: snapEntrada.condicaoPagamento.parcelas.valorCentavos / 100,
          valorCentavos: snapEntrada.condicaoPagamento.parcelas.valorCentavos,
          semJuros: snapEntrada.condicaoPagamento.parcelas.semJuros }
      : null;
    dados.percentualOff = snapEntrada.percentualOff || null;
    mesmoPreco = true;
  }
  // De divergente no mesmo Por: mantem De do snapshot e avisa;
  // De novo comprovado entra com aviso e nova aprovacao.
  if (snapEntrada && mesmoPreco && !o.divergenciaPrecoPagina &&
      dados.precoAntigo > dados.preco) {
    var dePaginaCentavos = motorEnriq.parseCentavos(dados.precoAntigo);
    if (snapEntrada.precoOriginalCentavos != null &&
        dePaginaCentavos !== snapEntrada.precoOriginalCentavos) {
      o.divergenciaLeitura = 'Preço De divergente na leitura do anúncio: Garimpo ' +
        motorEnriq.formatarCentavos(snapEntrada.precoOriginalCentavos) +
        ' → anúncio ' + motorEnriq.formatarCentavos(dePaginaCentavos) +
        '. Valor do Garimpo mantido; confira antes de aprovar.';
      o.exigeNovaAprovacao = true;
      o.motivoNovaAprovacao = 'preco_alterado_leitura_anuncio';
      dados.precoAntigo = snapEntrada.precoOriginalCentavos / 100;
      dados.precoOriginal = dados.precoAntigo;
      dados.fonteDe = snapEntrada.fonteDe || o.fonteDe || dados.fonteDe;
    } else if (snapEntrada.precoOriginalCentavos == null) {
      o.divergenciaLeitura = 'Preço De comprovado na leitura do anúncio: ' +
        motorEnriq.formatarCentavos(dePaginaCentavos) +
        '. Confira antes de aprovar.';
      o.exigeNovaAprovacao = true;
      o.motivoNovaAprovacao = 'preco_alterado_leitura_anuncio';
    }
  }
  if (!dados.condicaoPagamento && snapEntrada && snapEntrada.condicaoPagamento) {
    if (!mesmoPreco) {
      var erroCond = new Error('Preço mudou e a condição de pagamento (Pix/parcelas) não foi reconfirmada na página do anúncio; oferta bloqueada até nova leitura.');
      erroCond.codigo = 'condicao_nao_reconfirmada'; throw erroCond;
    }
    dados.condicaoPagamento = o.condicaoPagamento;
    dados.precoAlternativo = o.precoAlternativo != null ? o.precoAlternativo
      : (snapEntrada.precoAlternativoCentavos != null
        ? snapEntrada.precoAlternativoCentavos / 100 : null);
    dados.parcelas = o.parcelas || (snapEntrada.condicaoPagamento.parcelas
      ? { quantidade: snapEntrada.condicaoPagamento.parcelas.quantidade,
          valor: snapEntrada.condicaoPagamento.parcelas.valorCentavos / 100,
          valorCentavos: snapEntrada.condicaoPagamento.parcelas.valorCentavos,
          semJuros: snapEntrada.condicaoPagamento.parcelas.semJuros }
      : null);
  }
  if (dados.condicaoPagamento && !dados.precoAlternativo && mesmoPreco &&
      snapEntrada && snapEntrada.precoAlternativoCentavos != null) {
    dados.precoAlternativo = snapEntrada.precoAlternativoCentavos / 100;
    dados.parcelas = snapEntrada.condicaoPagamento &&
      snapEntrada.condicaoPagamento.parcelas
      ? { quantidade: snapEntrada.condicaoPagamento.parcelas.quantidade,
          valor: snapEntrada.condicaoPagamento.parcelas.valorCentavos / 100,
          valorCentavos: snapEntrada.condicaoPagamento.parcelas.valorCentavos,
          semJuros: snapEntrada.condicaoPagamento.parcelas.semJuros }
      : dados.parcelas;
    dados.condicaoPagamento.precoAlternativo = dados.precoAlternativo;
    if (dados.parcelas) dados.condicaoPagamento.parcelas = dados.parcelas;
  }
  if (!(dados.precoAntigo > dados.preco) && mesmoPreco && snapEntrada &&
      snapEntrada.precoOriginalCentavos != null) {
    dados.precoAntigo = snapEntrada.precoOriginalCentavos / 100;
    dados.precoOriginal = dados.precoAntigo;
    dados.fonteDe = o.fonteDe || snapEntrada.fonteDe;
    dados.deComprovado = true;
  }
  if (snapEntrada && mesmoPreco && !o.divergenciaPrecoPagina &&
      dados.condicaoPagamento && !snapEntrada.condicaoPagamento) {
    o.divergenciaLeitura = 'Condição de pagamento comprovada na leitura do anúncio (Pix' +
      (dados.precoAlternativo ? '/alternativo' : '') +
      '). Confira antes de aprovar.';
    o.exigeNovaAprovacao = true;
    o.motivoNovaAprovacao = 'preco_alterado_leitura_anuncio';
  }
  o.itemId = idOferta;
  o.anuncioId = idOferta;
  if (catalogoOferta) o.catalogoId = catalogoOferta;
  if (String(o.id || '').toUpperCase() === catalogoOferta && idOferta !== catalogoOferta) o.id = idOferta;
  o.preco = dados.preco; o.precoAtual = dados.preco; o.precoPor = dados.preco;
  delete o.precoCentavos;
  delete o.precoOriginalCentavos;
  delete o.precoAntigoCentavos;
  o.precoAntigo = dados.precoAntigo; o.precoOriginal = dados.precoOriginal;
  o.fonteDe = dados.fonteDe; o.deComprovado = dados.deComprovado === true;
  o.condicaoPagamento = dados.condicaoPagamento;
  o.precoAlternativo = dados.precoAlternativo;
  o.parcelas = dados.parcelas;
  if (dados.percentualOff) { o.percentualOff = dados.percentualOff; o.percentualComprovado = true; o.fontePercentual = 'pagina-ml'; }
  else if (!mesmoPreco) { o.percentualOff = null; o.percentualComprovado = false; o.fontePercentual = null; }
  o.fontePreco = 'pagina-ml';
  o.consultadoEm = new Date().toISOString();
  o.enriquecidoEm = o.consultadoEm;
  o.etapaOferta = 'enriquecida';
  o.condicaoIndeterminada = false;
  delete o.enriquecimentoErro;
  // Zero divergencia: snapshot, rotulos, dadosComerciais e mensagem
  // recomputados dos MESMOS campos enriquecidos (Pix/alternativo/
  // parcelas exibidos em todos, ou bloqueio verdadeiro).
  var snapEnriq = motorEnriq.normalizarOferta(o);
  if (snapEnriq.erroPreco) {
    var erroSnap = new Error(snapEnriq.erroPreco === 'de_menor_que_por'
      ? 'De menor que o Por na leitura do anúncio (unidade/fonte inconsistente); oferta bloqueada.'
      : 'Preço condicionado sem condição comprovada na página do anúncio; oferta bloqueada até nova leitura.');
    erroSnap.codigo = snapEnriq.erroPreco; throw erroSnap;
  }
  if (snapEntrada && snapEntrada.precoCentavos != null &&
      snapEntrada.precoCentavos !== snapEnriq.precoCentavos) {
    o.divergenciaLeitura = 'Preço atualizado na leitura do anúncio: Garimpo ' +
      motorEnriq.formatarCentavos(snapEntrada.precoCentavos) + ' → anúncio ' +
      motorEnriq.formatarCentavos(snapEnriq.precoCentavos) +
      '. Confira antes de aprovar.';
    console.log('[ml-enriquecer] divergencia precoEntradaCentavos=' +
      snapEntrada.precoCentavos + ' precoPaginaCentavos=' + snapEnriq.precoCentavos);
  } else if (!o.divergenciaLeitura) delete o.divergenciaLeitura;
  var rotulosEnriq = motorEnriq.rotulosSnapshot(snapEnriq);
  o.precoSnapshot = snapEnriq;
  o.precoCentavos = snapEnriq.precoCentavos;
  o.precoOriginalCentavos = snapEnriq.precoOriginalCentavos;
  o.precoOriginal = snapEnriq.precoOriginalCentavos != null
    ? snapEnriq.precoOriginalCentavos / 100 : null;
  o.precoAntigo = o.precoOriginal;
  o.rotuloPreco = rotulosEnriq.rotuloPreco;
  o.rotuloDe = rotulosEnriq.rotuloDe;
  o.rotuloAlternativo = rotulosEnriq.rotuloAlternativo;
  o.condicaoPagamento = snapEnriq.condicaoPagamento;
  o.precoAlternativo = snapEnriq.precoAlternativoCentavos != null
    ? snapEnriq.precoAlternativoCentavos / 100 : null;
  o.parcelas = snapEnriq.condicaoPagamento && snapEnriq.condicaoPagamento.parcelas
    ? { quantidade: snapEnriq.condicaoPagamento.parcelas.quantidade,
        valor: snapEnriq.condicaoPagamento.parcelas.valorCentavos / 100,
        valorCentavos: snapEnriq.condicaoPagamento.parcelas.valorCentavos,
        semJuros: snapEnriq.condicaoPagamento.parcelas.semJuros === true }
    : null;
  o.erroPreco = null;
  o.mensagemProposta = motorEnriq.montarMensagem(snapEnriq);
  o.mensagemPronta = o.mensagemProposta;
  o.mensagemPreview = o.mensagemProposta;
  o.msg = o.mensagemProposta;
  o.dadosComerciais = {
    precoCentavos: snapEnriq.precoCentavos,
    precoOriginalCentavos: snapEnriq.precoOriginalCentavos,
    percentualOff: snapEnriq.percentualOff,
    tipoPreco: snapEnriq.tipoPreco,
    faixaCentavos: snapEnriq.faixaCentavos || null,
    precoAlternativoCentavos: snapEnriq.precoAlternativoCentavos || null,
    condicaoPagamento: snapEnriq.condicaoPagamento || null,
    erroPreco: null,
    condicaoIndeterminada: false,
    enriquecimentoErro: null,
    titularidadeComprovada: o.titularidadeComprovada != null ? o.titularidadeComprovada : null,
    motivoTitularidade: o.motivoTitularidade || null,
    rotuloPreco: o.rotuloPreco, rotuloDe: o.rotuloDe,
    rotuloAlternativo: o.rotuloAlternativo,
    mensagem: o.mensagemProposta
  };
  if (o.titularidadeComprovada !== false) {
    o.selecionavel = true;
    o.motivoBloqueio = null;
  } else {
    // Bloqueado nao tem previa/mensagem apresentavel: a mensagem
    // montada carregaria link sem titularidade comprovada.
    o.selecionavel = false;
    o.motivoBloqueio = o.motivoBloqueio || o.motivoTitularidade ||
      'Não selecionável: titularidade do link não comprovada nesta conta. O link colado não é apresentado como seu.';
    o.mensagemProposta = ''; o.mensagemPronta = '';
    o.mensagemPreview = ''; o.msg = '';
    if (o.dadosComerciais) o.dadosComerciais.mensagem = '';
  }
  return o;
}
module.exports.enriquecerOfertaMl = enriquecerOfertaMl;

/* RO-002 fechamento: titularidade central do link exato.
   Qualquer caminho que recupere o produto (pagina, Hub, OAuth) passa
   aqui: meli.la colado NUNCA e apresentado como da conta. Regenera
   com createLink da conta autenticada para o item exato (depois
   catalogo) e registra titularidade; sem regeneracao, produto volta
   marcado nao selecionavel com motivo verdadeiro. Redirect so por
   hosts da allowlist, hop a hop, cookie so em host autorizado. */
;(function () {
  var anteriorCentral = module.exports.produtoPorLinkMl;
  if (typeof anteriorCentral !== 'function' || anteriorCentral.__titularidadeCentral) return;

  function idsDoTexto(texto) {
    var s = String(texto || '');
    for (var volta = 0; volta < 4; volta++) {
      var antes = s;
      try { s = decodeURIComponent(s); } catch (e) {}
      var aninhado = s.match(/[?&#](?:go|redirect|url|target|destination)=([^&#\s]+)/i);
      if (aninhado) {
        var destino = aninhado[1];
        try { destino = decodeURIComponent(destino); } catch (e) {}
        if (/^\//.test(destino) || /mercadolivre\.com\.br|mercadolibre\.com|meli\.la/i.test(destino)) {
          s = destino + ' ' + s;
        }
      }
      if (s === antes) break;
    }
    var catalogo = (s.match(/\/(?:p|up)\/(MLBU?\d{6,})/i) || [])[1] || '';
    catalogo = catalogo.toUpperCase();
    var mItem = s.match(/pdp_filters=[^&#\s]*item_id[:=](MLB\d{6,}|\d{6,})/i) ||
      s.match(/[?&#]wid=(MLB\d{6,}|\d{6,})/i) ||
      s.match(/[?&#]item_id=(MLB\d{6,}|\d{6,})/i) ||
      s.match(/\/(MLB)-?(\d{6,})(?:[-/?#]|$)/i);
    var item = '';
    if (mItem) item = (mItem[2] ? 'MLB' + mItem[2]
      : (/^MLB/i.test(mItem[1]) ? mItem[1] : 'MLB' + mItem[1])).toUpperCase();
    if (item === catalogo) item = '';
    return { itemId: item, catalogoId: catalogo };
  }

  async function redirectSeguro(link, opcoes, fetchFn) {
    var envioSeguro = require('./envioSeguro');
    var info = idsDoTexto(link);
    info.urlFinal = String(link || '');
    info.hops = 0;
    var atual = String(link || '');
    for (var i = 0; i < 8 && atual; i++) {
      if (!envioSeguro.urlMlAutorizada(atual)) break;
      var headers = { 'user-agent': 'Mozilla/5.0', 'accept-language': 'pt-BR' };
      var cookie = envioSeguro.cookieHeaderMl(opcoes && opcoes.cookie);
      if (cookie) headers.Cookie = cookie;
      var r;
      try {
        var initRedirect = { redirect: 'manual', headers: headers };
        try { if (typeof AbortSignal !== 'undefined' && AbortSignal.timeout) initRedirect.signal = AbortSignal.timeout(5000); } catch (e) {}
        r = await fetchFn(atual, initRedirect);
      } catch (e) { break; }
      var destino = r && r.headers && r.headers.get
        ? r.headers.get('location') || '' : '';
      if (!destino) {
        // Pouso social/verificacao 200 sem Location: identidade so
        // do canonical/og:url/meta-refresh da propria pagina (nunca
        // qualquer MLB do corpo, que pode ser recomendacao).
        try {
          if (r && r.text && Number(r.status || 200) >= 200 && Number(r.status || 200) < 300) {
            var htmlSocial = await require('./respostaLimitada').lerTextoLimitado(r, 300000);
            var mCanon = htmlSocial.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i) ||
              htmlSocial.match(/<link[^>]+href=["']([^"']+)["'][^>]+rel=["']canonical["']/i) ||
              htmlSocial.match(/property=["']og:url["'][^>]*content=["']([^"']+)["']/i) ||
              htmlSocial.match(/content=["']([^"']+)["'][^>]*property=["']og:url["']/i) ||
              htmlSocial.match(/http-equiv=["']refresh["'][^>]*content=["'][^"']*url=([^"']+)["']/i);
            if (mCanon) {
              var canonUrl = mCanon[1].replace(/&amp;/g, '&');
              try { canonUrl = new URL(canonUrl, atual).href; } catch (e) { canonUrl = ''; }
              if (canonUrl && envioSeguro.urlMlAutorizada(canonUrl) &&
                  !/^\/(?:sec|social|perfil|profile)(?:\/|$)/i.test(new URL(canonUrl).pathname)) {
                var parteCanon = idsDoTexto(canonUrl);
                if (parteCanon.catalogoId) info.catalogoId = parteCanon.catalogoId;
                if (parteCanon.itemId) info.itemId = parteCanon.itemId;
              }
            }
          }
        } catch (e) {}
        break;
      }
      try { destino = new URL(destino, atual).href; } catch (e) { break; }
      if (!envioSeguro.urlMlAutorizada(destino)) {
        info.bloqueadoExterno = true;
        break;
      }
      info.hops++;
      try {
        var matt = new URL(destino).searchParams.get('matt_word');
        if (matt) info.mattWord = matt;
      } catch (e) {}
      var parte = idsDoTexto(destino);
      if (parte.catalogoId) info.catalogoId = parte.catalogoId;
      if (parte.itemId) info.itemId = parte.itemId;
      info.urlFinal = destino;
      if (destino === atual) break;
      // Item/catalogo ja identificados no destino autorizado: nao
      // baixar a pagina inteira so para confirmar redirect (latencia).
      if ((info.itemId || info.catalogoId) &&
          (/\/p\//i.test(destino) || /produto\.mercadolivre/i.test(destino))) break;
      atual = destino;
    }
    if (info.itemId === info.catalogoId) info.itemId = '';
    try {
      var fim = new URL(info.urlFinal || '');
      info.destinoTipo = /account-verification|\/gz\//i.test(fim.pathname)
        ? 'verificacao'
        : /^\/(?:sec|social|perfil|profile)(?:\/|$)/i.test(fim.pathname)
        ? 'social'
        : /^\/up\//i.test(fim.pathname) ? 'up'
        : /^\/p\//i.test(fim.pathname) ? 'catalogo'
        : /produto\.mercadolivre/i.test(fim.hostname) ? 'produto'
        : /meli\.la/i.test(fim.hostname) ? 'curto' : 'outro';
    } catch (e) { info.destinoTipo = 'outro'; }
    return info;
  }


  async function recuperarPaginaExata(info, opcoes, fetchFn) {
    if (!fetchFn || !info || (!info.itemId && !info.catalogoId)) return null;
    var envioSeguro = require('./envioSeguro');
    var urls = [];
    if (info.catalogoId) {
      urls.push('https://www.mercadolivre.com.br/p/' + info.catalogoId +
        (info.itemId ? '?pdp_filters=item_id:' + info.itemId : ''));
    }
    if (info.itemId) {
      urls.push('https://produto.mercadolivre.com.br/' +
        info.itemId.replace(/^(MLB)(\d+)$/, '$1-$2'));
    }
    if (info.urlFinal && envioSeguro.urlMlAutorizada(info.urlFinal) &&
        !/meli\.la|account-verification|\/gz\//i.test(info.urlFinal) &&
        urls.indexOf(info.urlFinal) < 0) urls.push(info.urlFinal);
    var verificacaoPagina = false;
    for (var i = 0; i < urls.length; i++) {
      try {
        var pagina = await envioSeguro.buscarPaginaMlSegura(
          urls[i], { cookie: opcoes && opcoes.cookie }, fetchFn);
        var html = String(pagina.html || '');
        if (/account-verification|\/gz\//i.test(String(pagina.finalUrl || '')) ||
            /<title[^>]*>[^<]*(verifica|captcha|account verification)/i.test(html.slice(0, 200000))) {
          verificacaoPagina = true;
        }
        var identidade = (String(pagina.finalUrl || '') + ' ' +
          html.slice(0, 500000)).toUpperCase().replace(/MLB-/g, 'MLB');
        var itemOk = info.itemId
          ? identidade.indexOf(info.itemId) >= 0
          : identidade.indexOf(info.catalogoId) >= 0;
        if (!itemOk) {
          console.log('[ml-pagina-exata] item=' + (info.itemId || '-') +
            ' catalogo=' + (info.catalogoId || '-') +
            ' tentativa=' + (i + 1) + ' identidade=nao');
          continue;
        }
        var tituloBruto = (html.match(/property=["']og:title["'][^>]*content=["']([^"']+)["']/i) ||
          html.match(/content=["']([^"']+)["'][^>]*property=["']og:title["']/i) ||
          html.match(/<title[^>]*>([^<]+)<\/title>/i) || [])[1] || '';
        var titulo = tituloBruto.replace(/&amp;/g, '&').replace(/&quot;/g, '"')
          .replace(/\s*[|\-–]\s*Mercado Livre.*$/i, '').replace(/\s*[-–—|]\s*R\$\s*[\d.]+(?:,\d{2})?\s*$/i, '').replace(/\s+/g, ' ').trim();
        if (!titulo || /^(mercado livre|verifica|account|login|bloqueado)/i.test(titulo)) continue;
        var dados = extrairPrecosMlHtml(html);
        if (!(dados.preco > 0)) continue;
        var imagem = (html.match(/property=["']og:image["'][^>]*content=["']([^"']+)["']/i) || [])[1] || '';
        console.log('[ml-pagina-exata] item=' + (info.itemId || '-') +
          ' catalogo=' + (info.catalogoId || '-') +
          ' tentativa=' + (i + 1) + ' achou=sim pix=' +
          (dados.condicaoPagamento ? 'sim' : 'nao'));
        return {
          id: info.itemId || info.catalogoId,
          itemId: info.itemId || null,
          catalogoId: info.catalogoId || null,
          marketplace: 'mercadolivre', plataforma: 'mercadolivre',
          titulo: titulo, nome: titulo,
          preco: dados.preco, precoAtual: dados.preco, precoPor: dados.preco,
          precoAntigo: dados.precoAntigo || null,
          precoOriginal: dados.precoOriginal || null,
          fonteDe: dados.fonteDe || null,
          deComprovado: dados.deComprovado === true,
          condicaoPagamento: dados.condicaoPagamento || null,
          precoAlternativo: dados.precoAlternativo || null,
          parcelas: dados.parcelas || null,
          percentualOff: dados.percentualOff || null,
          percentualComprovado: dados.percentualComprovado === true,
          fontePercentual: dados.fontePercentual || null,
          imagem: imagem.replace(/&amp;/g, '&'),
          urlOriginal: urls[i], urlFinal: pagina.finalUrl || urls[i],
          fonte: 'pagina-ml-exata', fontePreco: 'pagina-ml'
        };
      } catch (e) {
        if (Number(e && e.httpStatus) === 401 || Number(e && e.httpStatus) === 403 ||
            /verifica|captcha|account-verification/i.test(String(e && e.message || ''))) {
          verificacaoPagina = true;
        }
        console.log('[ml-pagina-exata] item=' + (info.itemId || '-') +
          ' catalogo=' + (info.catalogoId || '-') +
          ' tentativa=' + (i + 1) + ' achou=nao codigo=' +
          String((e && (e.codigo || e.code)) || 'erro').replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 64) +
          ' http=' + (Number(e && e.httpStatus) || 0));
      }
    }
    if (verificacaoPagina) {
      var erroVerificacao = new Error(
        'O Mercado Livre pediu verificação na página deste anúncio exato' +
        (info.itemId ? ' (item ' + info.itemId + ')' : '') +
        '. Nenhum semelhante foi usado. Recolete o cookie no tablet em ' +
        'Configurações e tente novamente.');
      erroVerificacao.codigo = 'ML_VERIFICACAO_PAGINA';
      erroVerificacao.status = 422;
      erroVerificacao.itemId = info.itemId || null;
      erroVerificacao.catalogoId = info.catalogoId || null;
      throw erroVerificacao;
    }
    return null;
  }


  var CacheLimitadoMl = require('./cacheLimitado').CacheLimitado;
  var cacheIdentidadeMl = new CacheLimitadoMl(200);
  var cacheProdutoMl = new CacheLimitadoMl(200);
  function cloneMl(v) { return v == null ? v : JSON.parse(JSON.stringify(v)); }
  function fetchComTimeout(fetchFn, ms) {
    if (!fetchFn) return fetchFn;
    return function (url, init) {
      init = Object.assign({}, init || {});
      try {
        var sinalTimeout = AbortSignal.timeout(ms || 7000);
        init.signal = init.signal && AbortSignal.any
          ? AbortSignal.any([init.signal, sinalTimeout]) : sinalTimeout;
      } catch (e) {}
      return fetchFn(url, init);
    };
  }
  // Frente B (link frio): identidade TIPADA. Item (MLB) e catalogo
  // (MLB/MLBU em /p|/up ou campo proprio) nunca se confundem: o
  // regex antigo /MLB-?(\d+)/ nao enxergava MLBU e tratava catalogo
  // MLB como item. Candidato so associa sem ambiguidade.
  function identidadeTipadaMl(c) {
    var itens = [], catalogos = [];
    function addItem(v) {
      v = String(v || '').toUpperCase().replace('-', '');
      if (/^MLB\d{6,}$/.test(v) && itens.indexOf(v) < 0) itens.push(v);
    }
    function addCatalogo(v) {
      v = String(v || '').toUpperCase().replace('-', '');
      if (/^MLBU?\d{6,}$/.test(v) && catalogos.indexOf(v) < 0) catalogos.push(v);
    }
    if (!c || typeof c !== 'object') return { itemIds: itens, catalogoIds: catalogos };
    addItem(c.itemId); addItem(c.item_id);
    addCatalogo(c.catalogoId); addCatalogo(c.catalog_id);
    addCatalogo(c.catalogProductId); addCatalogo(c.catalog_product_id);
    if (/^MLBU\d{6,}$/i.test(String(c.product_id || ''))) addCatalogo(c.product_id);
    var idBruto = String(c.id || '').toUpperCase().replace('-', '');
    if (/^MLBU\d{6,}$/.test(idBruto)) addCatalogo(idBruto); else addItem(idBruto);
    var texto = [c.urlOriginal, c.permalink, c.url, c.linkProduto,
      c.link, c.urlFinal].filter(Boolean).join(' ');
    for (var volta = 0; volta < 3; volta++) {
      var antes = texto;
      try { texto = decodeURIComponent(texto); } catch (e) {}
      if (texto === antes) break;
    }
    var m;
    var reCat = /\/(?:p|up)\/(MLBU?\d{6,})/gi;
    while ((m = reCat.exec(texto))) addCatalogo(m[1]);
    var reItem = /pdp_filters=[^&#\s]*item_id[:=](MLB\d{6,})|[?&#](?:wid|item_id)=(MLB\d{6,})|\/(MLB)-(\d{6,})(?:[-/?#\s]|$)/gi;
    while ((m = reItem.exec(texto))) addItem(m[1] || m[2] || ('MLB' + m[3]));
    itens = itens.filter(function (id) { return catalogos.indexOf(id) < 0; });
    return { itemIds: itens, catalogoIds: catalogos };
  }
  function candidatoHubExatoMl(resultado, info) {
    var lista = (resultado && resultado.produtos) || resultado || [];
    if (!Array.isArray(lista) || !info || (!info.itemId && !info.catalogoId)) return null;
    var achados = [];
    for (var i = 0; i < lista.length; i++) {
      var c = lista[i];
      if (!c || !(Number(c.preco) > 0)) continue;
      var idt = identidadeTipadaMl(c);
      var itens = idt.itemIds.filter(function (id) { return id !== info.catalogoId; });
      var catalogos = idt.catalogoIds.slice();
      if (info.catalogoId && idt.itemIds.indexOf(info.catalogoId) >= 0 &&
          catalogos.indexOf(info.catalogoId) < 0) catalogos.push(info.catalogoId);
      if (info.itemId) {
        // MLBU/catalogo sem o item exato e preco de outro vendedor:
        // rejeita. Item divergente ao lado do exato tambem rejeita.
        if (itens.indexOf(info.itemId) < 0 || itens.length > 1) continue;
        if (catalogos.length > 1) continue;
        if (info.catalogoId && catalogos.length &&
            catalogos[0] !== info.catalogoId) continue;
      } else {
        if (catalogos.indexOf(info.catalogoId) < 0 || catalogos.length > 1) continue;
        if (itens.length > 1) continue;
      }
      achados.push({ candidato: c, itemId: itens[0] || info.itemId || null,
        centavos: Math.round(Number(c.preco) * 100) });
    }
    if (!achados.length) return null;
    // Convergencia: duplicatas do mesmo item/preco ok; preco ou item
    // divergente entre exatos e associacao ambigua, nao escolhe um.
    var chaves = {};
    achados.forEach(function (a) { chaves[(a.itemId || '') + '|' + a.centavos] = true; });
    if (Object.keys(chaves).length > 1) {
      console.log('[ml-link-exato] hub-ambiguo item=' + (info.itemId || '-') +
        ' catalogo=' + (info.catalogoId || '-') +
        ' candidatos=' + achados.length);
      return null;
    }
    var produto = cloneMl(achados[0].candidato);
    if (info.itemId) { produto.itemId = info.itemId; produto.id = info.itemId; }
    else if (achados[0].itemId) produto.itemId = achados[0].itemId;
    if (info.catalogoId) produto.catalogoId = info.catalogoId;
    produto.titulo = produto.titulo || produto.nome || produto.title || '';
    produto.nome = produto.nome || produto.titulo;
    if (produto.precoAntigo == null && produto.precoOriginal != null) {
      produto.precoAntigo = produto.precoOriginal;
    }
    if (produto.precoOriginal == null && produto.precoAntigo != null) {
      produto.precoOriginal = produto.precoAntigo;
    }
    produto.fontePreco = produto.fontePreco || 'hub-ml-item-exato';
    if (!produto.mensagemPreview && typeof formatarOfertaMercadoLivre === 'function') {
      try { produto.mensagemPreview = formatarOfertaMercadoLivre(
        produto, produto.linkAfiliado || produto.link || '', null); } catch (e) {}
    }
    if (!produto.fonteDe && Number(produto.precoOriginal || produto.precoAntigo) > Number(produto.preco)) {
      produto.fonteDe = 'hub-ml-item-exato';
    }
    return produto;
  }
  // Paginacao limitada do Hub filtrando o item exato: pagina cheia
  // (18, tamanho real do Hub) sem exato busca a proxima, ate 3
  // paginas. Pagina curta/vazia encerra; erro apos a 1a pagina nao
  // inventa nem apaga o que ja foi varrido.
  async function hubBuscaExataMl(hubFn, termo, info, opcoes, fetchFn) {
    var PAGINA = 18, MAX_PAGINAS = 3;
    for (var pagina = 0; pagina < MAX_PAGINAS; pagina++) {
      var resultado;
      try {
        resultado = await hubFn(termo, PAGINA, opcoes, fetchFn, pagina * PAGINA);
      } catch (e) {
        if (pagina === 0) throw e;
        return null;
      }
      var produto = candidatoHubExatoMl(resultado, info);
      if (produto) return produto;
      var lista = (resultado && resultado.produtos) || resultado || [];
      if (!Array.isArray(lista) || lista.length < PAGINA) return null;
    }
    return null;
  }
  async function produtoApiExatoMl(info, opcoes, fetchFn) {
    if (!info.itemId || !fetchFn) return null;
    var headers = { accept: 'application/json' };
    try {
      var token = await obterToken(opcoes.env, fetchFn,
        opcoes.oauthUsuario || opcoes.usuario);
      if (token) headers.Authorization = 'Bearer ' + token;
    } catch (e) {}
    var r = await fetchFn('https://api.mercadolibre.com/items/' +
      encodeURIComponent(info.itemId), { headers: headers });
    if (!r || !r.ok) {
      var erroApi = new Error('API do item exato recusou a leitura.');
      erroApi.codigo = 'API_ITEM_HTTP_' + (Number(r && r.status) || 0);
      erroApi.httpStatus = Number(r && r.status) || null;
      throw erroApi;
    }
    var d = r.json ? await r.json().catch(function () { return null; }) : null;
    if (!d || String(d.id || '').toUpperCase() !== info.itemId ||
        !(Number(d.price) > 0)) {
      var erroSemPreco = new Error('API do item exato sem preço/identidade.');
      erroSemPreco.codigo = 'API_ITEM_SEM_PRECO';
      throw erroSemPreco;
    }
    var foto = (d.pictures && d.pictures[0] &&
      (d.pictures[0].secure_url || d.pictures[0].url)) || d.thumbnail || '';
    return {
      id: info.itemId, itemId: info.itemId,
      catalogoId: info.catalogoId || d.catalog_product_id || null,
      marketplace: 'mercadolivre', plataforma: 'mercadolivre',
      titulo: d.title || '', nome: d.title || '',
      preco: Number(d.price), precoAtual: Number(d.price),
      precoOriginal: Number(d.original_price) > Number(d.price)
        ? Number(d.original_price) : null,
      precoAntigo: Number(d.original_price) > Number(d.price)
        ? Number(d.original_price) : null,
      fonteDe: Number(d.original_price) > Number(d.price) ? 'api-ml-item' : null,
      imagem: foto, urlOriginal: d.permalink || '', permalink: d.permalink || '',
      fonte: 'api-ml-item', fontePreco: 'api-ml-item'
    };
  }
  function tituloSlugMl(urlFinal) {
    // Slug do destino do redirect e o titulo que o garimpo por
    // palavra-chave buscaria no Hub. Sem ele, link so com item (sem
    // catalogo) nao tinha busca por titulo e o preco exato falhava
    // mesmo com a keyword achando o mesmo card. Candidato continua
    // filtrado por identidade exata: slug nunca aceita semelhante.
    var texto = String(urlFinal || '');
    for (var volta = 0; volta < 3; volta++) {
      var aninhado = texto.match(/[?&#](?:go|redirect|url|target|destination)=([^&#\s]+)/i);
      if (!aninhado) break;
      try { texto = decodeURIComponent(aninhado[1]); } catch (e) { break; }
    }
    var caminho = texto;
    try { caminho = new URL(texto).pathname; } catch (e) {}
    try { caminho = decodeURIComponent(caminho); } catch (e) {}
    var partes = caminho.split('/').filter(Boolean);
    var slug = '';
    for (var i = 0; i < partes.length; i++) {
      var parte = partes[i].replace(/-_JM.*$/i, '').replace(/\.html$/i, '');
      if (/^(p|up|sec|social|perfil|profile|gz)$/i.test(parte)) continue;
      if (/^MLBU?\d+$/i.test(parte)) continue;
      parte = parte.replace(/^MLB-\d+-?/i, '').replace(/-MLB\d+$/i, '');
      if (parte.split('-').filter(Boolean).length >
          slug.split('-').filter(Boolean).length) slug = parte;
    }
    var palavras = slug.split('-').filter(function (w) {
      return w && !/^MLBU?\d+$/i.test(w);
    }).slice(0, 10);
    if (palavras.length < 2 || palavras.join(' ').length < 8) return '';
    return palavras.join(' ');
  }
  async function recuperarHubTituloMl(info, opcoes, fetchFn, hubFn) {
    if (!hubFn || !fetchFn) return null;
    // Frente B: cada titulo (slug, catalogo, og:title) e tentado no
    // Hub, um a um, com paginacao limitada e filtro de item exato.
    // Antes og:title so entrava se o catalogo nao desse titulo: link
    // frio MLBU+item cujo titulo de catalogo nao acha o card no Hub
    // nunca tentava o og:title e falhava sem preco.
    var titulosTentados = {};
    async function tentarTitulo(titulo, preservarTituloCard) {
      var chave = String(titulo || '').normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '').toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ').trim();
      if (!chave || titulosTentados[chave]) return null;
      titulosTentados[chave] = true;
      var produto = await hubBuscaExataMl(hubFn, titulo, info, opcoes, fetchFn);
      if (produto) {
        if (!preservarTituloCard) { produto.titulo = titulo; produto.nome = titulo; }
        produto.fontePreco = 'hub-ml-titulo-exato';
      }
      return produto;
    }
    var slugTitulo = tituloSlugMl(info.urlFinal);
    if (slugTitulo) {
      try {
        var produtoSlug = await tentarTitulo(slugTitulo, true);
        if (produtoSlug) return produtoSlug;
      } catch (e) { /* segue catalogo/pagina; erro entra nas fontes */ }
    }
    if (info.catalogoId) {
      try {
        var headers = { accept: 'application/json' };
        try {
          var token = await obterToken(opcoes.env, fetchFn,
            opcoes.oauthUsuario || opcoes.usuario);
          if (token) headers.Authorization = 'Bearer ' + token;
        } catch (e) {}
        var r = await fetchFn('https://api.mercadolibre.com/products/' +
          encodeURIComponent(info.catalogoId), { headers: headers });
        if (r && r.ok && r.json) {
          var d = await r.json().catch(function () { return null; });
          if (d && String(d.id || '').toUpperCase() === info.catalogoId) {
            // Buy box so vale se for o item exato do redirect.
            var vencedor = d.buy_box_winner;
            if (vencedor && info.itemId &&
                String(vencedor.item_id || vencedor.id || '').toUpperCase() === info.itemId &&
                Number(vencedor.price) > 0) {
              var fotoV = (vencedor.pictures && vencedor.pictures[0] &&
                (vencedor.pictures[0].secure_url || vencedor.pictures[0].url)) ||
                (d.pictures && d.pictures[0] &&
                (d.pictures[0].secure_url || d.pictures[0].url)) || '';
              return {
                id: info.itemId, itemId: info.itemId,
                catalogoId: info.catalogoId,
                marketplace: 'mercadolivre', plataforma: 'mercadolivre',
                titulo: vencedor.title || d.name || d.title || '',
                nome: vencedor.title || d.name || d.title || '',
                preco: Number(vencedor.price),
                precoOriginal: Number(vencedor.original_price) > Number(vencedor.price)
                  ? Number(vencedor.original_price) : null,
                precoAntigo: Number(vencedor.original_price) > Number(vencedor.price)
                  ? Number(vencedor.original_price) : null,
                fonteDe: Number(vencedor.original_price) > Number(vencedor.price)
                  ? 'oauth-ml-catalogo-exato' : null,
                imagem: fotoV, permalink: vencedor.permalink || '',
                urlOriginal: vencedor.permalink || '',
                fonte: 'oauth-ml-catalogo-exato',
                fontePreco: 'oauth-ml-catalogo-exato'
              };
            }
            if (d.name || d.title) {
              var produtoCatalogo = await tentarTitulo(d.name || d.title);
              if (produtoCatalogo) return produtoCatalogo;
            }
          }
        }
      } catch (e) { if (e && e.codigo) throw e; }
    }
    if (info.catalogoId || info.itemId) {
      try {
        var envioSeguro = require('./envioSeguro');
        var pagina = await envioSeguro.buscarPaginaMlSegura(
          info.catalogoId
            ? 'https://www.mercadolivre.com.br/p/' + info.catalogoId +
              (info.itemId ? '?pdp_filters=item_id:' + info.itemId : '')
            : 'https://produto.mercadolivre.com.br/' +
              info.itemId.replace(/^(MLB)(\d+)$/, '$1-$2'),
          { cookie: opcoes.cookie }, fetchFn);
        var html = String(pagina.html || '');
        var og = (html.match(/property=["']og:title["'][^>]*content=["']([^"']+)["']/i) ||
          html.match(/content=["']([^"']+)["'][^>]*property=["']og:title["']/i) || [])[1] || '';
        og = og.replace(/\s*[|\-–]\s*Mercado Livre.*$/i, '').trim();
        if (og && !/^(mercado livre|verifica|account|login)/i.test(og)) {
          var produtoOg = await tentarTitulo(og);
          if (produtoOg) return produtoOg;
        }
      } catch (e) {
        // Hub recusou tambem no og:title: propaga p/ fontes, sem
        // preco inventado (mesmo comportamento do titulo catalogo).
        if (e && e.codigo) throw e;
      }
    }
    return null;
  }
  async function recuperarRapidoExatoMl(info, opcoes, fetchFn) {
    if (!fetchFn || (!info.itemId && !info.catalogoId)) return null;
    var hubFn = opcoes.buscarHub ||
      (typeof buscarHubAfiliadosMl === 'function' ? buscarHubAfiliadosMl : null);
    var tarefas = [];
    var nomes = [];
    function tarefa(nome, promessa) { nomes.push(nome); tarefas.push(promessa); }
    if (hubFn && (opcoes.cookie || opcoes.etiqueta)) {
      // Caminho exato nao cria link para todos os cards: a central
      // regenera titularidade de 1 alvo depois da identidade provada.
      var opcoesHub = Object.assign({}, opcoes, { semCriarLinks: true });
      if (info.itemId) tarefa('hub-item',
        hubBuscaExataMl(hubFn, info.itemId, info, opcoesHub, fetchFn));
      if (info.catalogoId && info.catalogoId !== info.itemId) {
        tarefa('hub-catalogo',
          hubBuscaExataMl(hubFn, info.catalogoId, info, opcoesHub, fetchFn));
      }
      var urlsHub = [];
      if (info.urlFinal && !/meli\.la|account-verification|\/gz\//i.test(info.urlFinal)) {
        urlsHub.push(info.urlFinal);
      }
      if (info.catalogoId) {
        urlsHub.push('https://www.mercadolivre.com.br/p/' + info.catalogoId +
          (info.itemId ? '?pdp_filters=item_id:' + info.itemId : ''));
      }
      if (info.itemId) {
        urlsHub.push('https://produto.mercadolivre.com.br/' +
          info.itemId.replace(/^MLB/, 'MLB-'));
      }
      urlsHub = urlsHub.filter(function (u, i) { return urlsHub.indexOf(u) === i; });
      if (urlsHub.length) {
        tarefa('hub-url', (async function () {
          var settled = await Promise.allSettled(urlsHub.map(function (u) {
            return hubFn(u, 10, opcoesHub, fetchFn)
              .then(function (r) { return candidatoHubExatoMl(r, info); });
          }));
          for (var i = 0; i < settled.length; i++) {
            if (settled[i].status === 'fulfilled' && settled[i].value) return settled[i].value;
          }
          var rejeitada = settled.find(function (r) { return r.status === 'rejected'; });
          if (rejeitada) throw rejeitada.reason;
          return null;
        })());
      }
      tarefa('hub-titulo', recuperarHubTituloMl(info, opcoesHub, fetchFn, hubFn));
    }
    tarefa('pagina-exata', recuperarPaginaExata(info, opcoes, fetchFn));
    tarefa('api-item', produtoApiExatoMl(info, opcoes, fetchFn));
    // OAuth exato ja existente (item/multiget/busca/catalogo-ofertas,
    // so id identico) ligado ao caminho central; antes era bypassado.
    var usuarioOauth = opcoes.oauthUsuario || opcoes.usuario;
    if (info.itemId && usuarioOauth) {
      tarefa('oauth-exato', (async function () {
        var oauth = opcoes.oauthServico ||
          require('./mercadolivreOAuth').criarServico(
            Object.assign({}, opcoes, { fetch: fetchFn }));
        var produto = await oauth.buscarItemExato(usuarioOauth, info.itemId,
          { catalogoId: info.catalogoId || '' });
        if (produto && Number(produto.preco) > 0) {
          produto.fontePreco = produto.fontePreco || produto.fonte ||
            'oauth-ml-item-exato';
          produto.marketplace = 'mercadolivre';
          produto.plataforma = 'mercadolivre';
          return produto;
        }
        return null;
      })());
    }
    // Primeiro sucesso comprovado vence: esperar TODAS as fontes
    // descartava preco exato ja achado quando outra fonte travava
    // ate o deadline (latencia >60s e erro sem preco). Log sanitizado
    // por fonte com duracao, sem termo/cookie/etiqueta/segredo.
    var inicioFontes = Date.now();
    var resultados = await new Promise(function (resolve) {
      var restantes = tarefas.length;
      var coletados = new Array(tarefas.length);
      var encerrado = false;
      var timer = setTimeout(function () {
        if (encerrado) return;
        encerrado = true;
        console.log('[ml-link-exato] deadline item=' + (info.itemId || '-') +
          ' catalogo=' + (info.catalogoId || '-') +
          ' ms=' + (Date.now() - inicioFontes));
        // Fontes parciais no erro: deadline nao apaga o estagio.
        resolve(coletados);
      }, 12000);
      if (!restantes) { clearTimeout(timer); resolve([]); return; }
      tarefas.forEach(function (tarefa, i) {
        Promise.resolve(tarefa).then(function (valor) {
          coletados[i] = { status: 'fulfilled', value: valor };
          console.log('[ml-link-exato] fonte=' + nomes[i] +
            ' resultado=' + (valor && Number(valor.preco) > 0
              ? 'achou' : 'vazio') +
            ' ms=' + (Date.now() - inicioFontes) +
            ' item=' + (info.itemId || '-') +
            ' catalogo=' + (info.catalogoId || '-'));
          if (!encerrado && valor && Number(valor.preco) > 0) {
            encerrado = true;
            clearTimeout(timer);
            resolve(coletados);
            return;
          }
        }, function (erro) {
          coletados[i] = { status: 'rejected', reason: erro };
          console.log('[ml-link-exato] fonte=' + nomes[i] +
            ' resultado=erro:' +
            String((erro && (erro.codigo || erro.code)) || 'sem-codigo')
              .replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 48) +
            ' ms=' + (Date.now() - inicioFontes) +
            ' item=' + (info.itemId || '-') +
            ' catalogo=' + (info.catalogoId || '-'));
        }).then(function () {
          restantes--;
          if (!encerrado && restantes === 0) {
            encerrado = true;
            clearTimeout(timer);
            resolve(coletados);
          }
        });
      });
    });
    if (!resultados) return null;
    for (var i = 0; i < resultados.length; i++) {
      if (resultados[i] && resultados[i].status === 'fulfilled' &&
          resultados[i].value && Number(resultados[i].value.preco) > 0) {
        return resultados[i].value;
      }
    }
    // Recoleta so com causa comprovada: cookie ausente/incompleto
    // (sem ssid/csrf). Hub 401/403 com cookie completo pode ser
    // etiqueta/conta/permissao e NAO prova expiracao: entra nas
    // fontes, sem mandar recoletar cookie recem-coletado.
    var cookieIncompleto = !cookieValorMl(opcoes.cookie || '', 'ssid') ||
      !cookieValorMl(opcoes.cookie || '', '_csrf');
    var sessao = cookieIncompleto && resultados.find(function (r) {
      return r && r.status === 'rejected' && r.reason &&
        /expirada ou bloqueada/i.test(String(r.reason.message || ''));
    });
    if (sessao) {
      var erroSessao = new Error(
        'Sessão do Mercado Livre expirada ou bloqueada. Recolete o cookie no tablet.');
      erroSessao.codigo = 'ML_COOKIE_EXPIRADO';
      erroSessao.status = 422;
      throw erroSessao;
    }
    var verificacao = resultados.find(function (r) {
      return r && r.status === 'rejected' && r.reason &&
        r.reason.codigo === 'ML_VERIFICACAO_PAGINA';
    });
    if (verificacao) throw verificacao.reason;
    // Log/resumo sanitizado por fonte: comprova o estagio que
    // bloqueou (hub vazio, pagina verificacao, api recusada) sem
    // termo/cookie/etiqueta/segredo.
    var resumoFontes = resultados.map(function (r, i) {
      return nomes[i] + ':' + (!r ? 'sem-resultado'
        : r.status === 'fulfilled'
          ? (r.value && Number(r.value.preco) > 0 ? 'achou' : 'vazio')
          : 'erro:' + String((r.reason && (r.reason.codigo || r.reason.code)) || 'sem-codigo')
              .replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 48));
    }).join(',');
    console.log('[ml-link-exato] sem-preco item=' + (info.itemId || '-') +
      ' catalogo=' + (info.catalogoId || '-') + ' fontes=' + resumoFontes);
    var erroFontes = new Error('sem preco exato');
    erroFontes.codigo = 'produto_exato_nao_recuperado_hub';
    erroFontes.fontesMl = resumoFontes;
    throw erroFontes;
  }

  var central = async function (link, opcoes, fetchArg) {
    opcoes = opcoes || {};
    var envioSeguro = require('./envioSeguro');
    link = (String(link || '').match(/https?:\/\/[^\s<>"']+/i) || [link])[0].replace(/[),.;]+$/, '');
    if (!envioSeguro.urlMlAutorizada(link)) {
      var erroUrl = new Error('Link fora dos domínios autorizados do Mercado Livre; nenhuma credencial foi enviada.');
      erroUrl.codigo = 'url_nao_autorizada'; erroUrl.status = 400;
      throw erroUrl;
    }
    var fetchBruto = opcoes.fetch || fetchArg || opcoes.fetchFn ||
      (typeof fetch !== 'undefined' ? fetch : null);
    var fetchFn = function (url, init) {
      var ms = /createLink/i.test(String(url || '')) ? 10000 : 5000;
      return fetchComTimeout(fetchBruto, ms)(url, init);
    };
    opcoes = Object.assign({}, opcoes, { fetch: fetchFn, fetchFn: fetchFn });
    // Hop a hop antes das camadas legadas: redirect para fora da
    // allowlist bloqueia sem seguir e sem enviar cookie ao destino.
    var preInfo = { itemId: '', catalogoId: '' };
    if (fetchFn) {
      // Redirect hop a hop sempre conferido (allowlist/cookie);
      // cache fica so no produto exato ja comprovado.
      preInfo = await redirectSeguro(link, opcoes, fetchFn);
      if (preInfo.bloqueadoExterno) {
        var erroExterno = new Error('Redirecionamento para domínio não autorizado do Mercado Livre; nenhuma credencial foi enviada ao destino.');
        erroExterno.codigo = 'url_nao_autorizada'; erroExterno.status = 400;
        throw erroExterno;
      }
    }
    // CTO-04: cache de produto isolado por conta+etiqueta+SESSAO+
    // registro; hit nunca devolve titularidadeComprovada sem reler
    // a evidencia duravel daquele link/identidade/etiqueta atual.
    var sessaoHashProduto = require('crypto').createHash('sha256')
      .update(cookieValorMl(opcoes.cookie || '', 'ssid') + '|' +
        cookieValorMl(opcoes.cookie || '', '_csrf')).digest('hex').slice(0, 16);
    var registroHashProduto = require('crypto').createHash('sha256')
      .update(String((opcoes.registroOpcoes &&
        opcoes.registroOpcoes.arquivo) || 'duravel')).digest('hex').slice(0, 12);
    var chaveProduto = (preInfo.itemId || preInfo.catalogoId)
      ? [preInfo.itemId || '', preInfo.catalogoId || '',
          opcoes.usuario || opcoes.oauthUsuario || '',
          opcoes.etiqueta || '', sessaoHashProduto,
          registroHashProduto].join('|') : '';
    if (chaveProduto) {
      var hitProduto = cacheProdutoMl.get(chaveProduto);
      if (hitProduto && hitProduto.expiraEm > Date.now()) {
        var produtoCache = hitProduto.valor &&
          (hitProduto.valor.produto ||
            (hitProduto.valor.produtos && hitProduto.valor.produtos[0]));
        var linkCache = produtoCache &&
          (produtoCache.linkAfiliado || produtoCache.link);
        var duravelCache = false;
        try {
          duravelCache = Boolean(linkCache) &&
            await envioSeguro.titularidadeLinkDuravel(linkCache,
              opcoes.usuario || opcoes.oauthUsuario || '',
              'mercadolivre',
              { itemId: preInfo.itemId || (produtoCache && produtoCache.itemId) || null,
                catalogoId: preInfo.catalogoId ||
                  (produtoCache && produtoCache.catalogoId) || null },
              Object.assign({}, opcoes.registroOpcoes,
                { etiqueta: opcoes.etiqueta || null,
                  credencialHash: envioSeguro.hashCredencialMl(
                    opcoes.etiqueta, opcoes.cookie) }));
        } catch (e) { duravelCache = false; }
        if (duravelCache) return cloneMl(hitProduto.valor);
        cacheProdutoMl.delete(chaveProduto);
      } else if (hitProduto) cacheProdutoMl.delete(chaveProduto);
    }
    var resultado;
    try {
      if (preInfo.itemId || preInfo.catalogoId) {
        // Redirect ja identificou item/catalogo: caminho rapido
        // central em paralelo, sem repetir a pilha legada sequencial
        // (Hub/pagina varias vezes = 60-120s). Sem exato, erro
        // verdadeiro rapido, nunca semelhante.
        var rapido = await recuperarRapidoExatoMl(preInfo, opcoes, fetchFn);
        if (!rapido) {
          var erroRapido = new Error(
            'Não consegui ler o preço exato deste anúncio do Mercado Livre' +
            ' (item ' + (preInfo.itemId || '-') + ', catálogo ' +
            (preInfo.catalogoId || '-') + '). Nenhum semelhante foi usado.');
          erroRapido.codigo = 'produto_exato_nao_recuperado_hub';
          erroRapido.etapa = 'identificacao_produto';
          erroRapido.status = 422;
          erroRapido.itemId = preInfo.itemId || null;
          erroRapido.catalogoId = preInfo.catalogoId || null;
          throw erroRapido;
        }
        resultado = { produtos: [rapido], produto: rapido, total: 1,
          itemId: rapido.itemId, catalogoId: rapido.catalogoId };
      } else {
        resultado = await anteriorCentral(link, opcoes, fetchFn);
      }
    } catch (erro) {
      if (erro && (erro.codigo === 'ML_COOKIE_EXPIRADO' ||
          erro.codigo === 'ML_VERIFICACAO_PAGINA' ||
          /expirada ou bloqueada/i.test(String(erro.message || '')))) throw erro;
      var infoErro = preInfo && (preInfo.itemId || preInfo.catalogoId)
        ? preInfo : { itemId: '', catalogoId: '' };
      try {
        if (fetchFn && !infoErro.itemId && !infoErro.catalogoId) {
          infoErro = await redirectSeguro(link, opcoes, fetchFn);
        }
      } catch (e) {}
      var recuperado = (preInfo.itemId || preInfo.catalogoId)
        ? null
        : await recuperarPaginaExata(infoErro, opcoes, fetchFn);
      if (recuperado) {
        resultado = { produtos: [recuperado], produto: recuperado, total: 1,
          itemId: recuperado.itemId, catalogoId: recuperado.catalogoId };
      } else {
        var idTxt = [infoErro.itemId && ('item ' + infoErro.itemId),
          infoErro.catalogoId && ('catálogo ' + infoErro.catalogoId)]
          .filter(Boolean).join(', ');
        // Mensagem por causa: recoletar so com cookie
        // ausente/incompleto, expirado comprovado ou verificacao
        // de pagina. Nos demais casos o preco exato nao foi lido
        // naquela fonte e cookie recem-coletado nao e causa
        // comprovada: nao mandar recoletar. Nenhum semelhante.
        var codigoOrigemErro = String((erro && (erro.codigo || erro.code)) || '');
        var recoletarComprovado =
          /^(ML_COOKIE_EXPIRADO|ML_VERIFICACAO_PAGINA|cookie_ausente|cookie_incompleto)/.test(codigoOrigemErro) ||
          !cookieValorMl(opcoes.cookie || '', 'ssid') ||
          !cookieValorMl(opcoes.cookie || '', '_csrf');
        var verdadeiro = new Error(recoletarComprovado
          ? 'Não consegui ler o anúncio exato do Mercado Livre. ' +
            'Recolete a sessão no tablet em Configurações e busque de novo.'
          : 'Não consegui ler o preço exato deste anúncio do Mercado Livre' +
            (idTxt ? ' (' + idTxt + ')' : '') +
            '. Nenhum semelhante foi usado. O cookie recém-coletado não é ' +
            'causa comprovada, então não recolete sem diagnóstico; ' +
            'busque pelo link novamente e, se repetir, avise o suporte ' +
            'com o código/fontes abaixo.');
        verdadeiro.codigo = 'produto_exato_nao_recuperado_hub';
        verdadeiro.codigoOriginal = String((erro && (erro.codigo || erro.code)) || '')
          .replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 64) || null;
        verdadeiro.etapa = 'identificacao_produto';
        verdadeiro.httpStatus = Number(erro && (erro.httpStatus || erro.status)) || null;
        verdadeiro.status = 422;
        verdadeiro.itemId = infoErro.itemId || null;
        verdadeiro.catalogoId = infoErro.catalogoId || null;
        verdadeiro.fontesMl = (erro && erro.fontesMl) || null;
        console.log('[ml-link-exato] falhou item=' + (infoErro.itemId || '-') +
          ' catalogo=' + (infoErro.catalogoId || '-') +
          ' origem=' + (verdadeiro.codigoOriginal || 'sem-codigo') +
          ' http=' + (verdadeiro.httpStatus || 0) +
          ' fontes=' + (verdadeiro.fontesMl || '-'));
        throw verdadeiro;
      }
    }
    var produto = resultado && (resultado.produto ||
      (resultado.produtos && resultado.produtos[0]));
    if (!produto || !(Number(produto.preco) > 0)) return resultado;
    if (!produto.fonteDe && (preInfo.itemId || produto.itemId) &&
        Number(produto.precoOriginal || produto.precoAntigo) > Number(produto.preco)) {
      produto.fonteDe = 'hub-ml-item-exato';
    }
    // Link exato recuperado: preco estruturado do item/catalogo
    // identificado e fonte unica aprovavel; pagina indisponivel no
    // enriquecimento nao apaga snapshot nem exige nova aprovacao.
    if ((preInfo.itemId || produto.itemId || produto.catalogoId) &&
        Number(produto.preco) > 0 && !produto.fontePreco) {
      produto.fontePreco = 'hub-ml-item-exato';
    }
    ['titulo','nome','productName','title'].forEach(function (campo) {
      if (produto[campo]) produto[campo] = String(produto[campo])
        .replace(/\s*[-–—|]\s*R\$\s*[\d.]+(?:,\d{2})?\s*$/i, '').trim();
    });
    // Identidade do redirect comprovado manda: catalogo gravado como
    // item vira o item exato do destino; item divergente e semelhante.
    if (preInfo.catalogoId && (!produto.catalogoId ||
        String(produto.catalogoId).toUpperCase() === preInfo.itemId)) {
      produto.catalogoId = preInfo.catalogoId;
    }
    var itemProdutoBruto = String(produto.itemId || produto.id || '')
      .toUpperCase().replace('-', '');
    if (preInfo.itemId && itemProdutoBruto &&
        itemProdutoBruto !== preInfo.itemId &&
        itemProdutoBruto !== preInfo.catalogoId &&
        itemProdutoBruto !== String(produto.catalogoId || '').toUpperCase()) {
      var erroSemelhante = new Error(
        'Produto semelhante bloqueado: o link aponta para o item ' +
        preInfo.itemId + ' e a leitura retornou ' + itemProdutoBruto +
        '. Nenhum semelhante foi usado.');
      erroSemelhante.codigo = 'produto_exato_nao_recuperado_hub';
      erroSemelhante.status = 422;
      throw erroSemelhante;
    }
    if (preInfo.itemId && (!itemProdutoBruto ||
        itemProdutoBruto === preInfo.catalogoId ||
        itemProdutoBruto === String(produto.catalogoId || '').toUpperCase())) {
      produto.itemId = preInfo.itemId;
      produto.id = preInfo.itemId;
    }
    // Identidade catalogo x item a partir dos campos/URLs do produto.
    var idsProduto = idsDoTexto([produto.urlOriginal, produto.urlFinal,
      produto.permalink, produto.url, produto.linkProduto].filter(Boolean).join(' '));
    if (!produto.catalogoId && idsProduto.catalogoId) produto.catalogoId = idsProduto.catalogoId;
    var itemAtual = String(produto.itemId || produto.id || '').toUpperCase().replace('-', '');
    if ((!itemAtual || itemAtual === String(produto.catalogoId || '').toUpperCase()) &&
        idsProduto.itemId) {
      produto.itemId = idsProduto.itemId;
      produto.id = idsProduto.itemId;
      itemAtual = idsProduto.itemId;
    } else if (itemAtual && /^MLB\d{6,}$/.test(itemAtual)) {
      produto.itemId = itemAtual;
    }
    if (produto.titularidadeComprovada === true &&
        /^https:\/\/meli\.la\//i.test(String(produto.linkAfiliado || produto.link || ''))) {
      // CTO-05: criterio final unico tambem neste atalho: so aceita
      // com evidencia duravel relida p/ este link/identidade/etiqueta;
      // sem isso cai na regeneracao central abaixo.
      var duravelAtalho = false;
      try {
        duravelAtalho = await envioSeguro.titularidadeLinkDuravel(
          produto.linkAfiliado || produto.link,
          opcoes.usuario || opcoes.oauthUsuario || '', 'mercadolivre',
          { itemId: produto.itemId || null,
            catalogoId: produto.catalogoId || null },
          Object.assign({}, opcoes.registroOpcoes,
            { etiqueta: opcoes.etiqueta || null,
              credencialHash: envioSeguro.hashCredencialMl(
                opcoes.etiqueta, opcoes.cookie) }));
      } catch (e) { duravelAtalho = false; }
      if (duravelAtalho) {
        if (chaveProduto) cacheProdutoMl.set(chaveProduto, {
          expiraEm: Date.now() + 60000, valor: cloneMl(resultado) });
        return resultado;
      }
      produto.titularidadeComprovada = false;
    }
    // Regenera na conta autenticada: URL real do anuncio primeiro
    // (permalink/urlFinal como copiada do navegador/Central), depois
    // catalogo com pdp_filters codificado, catalogo puro e item.
    var alvos = [];
    function alvoCanonico(u) {
      if (!u || !envioSeguro.urlMlAutorizada(u) || /meli\.la/i.test(u)) return;
      try {
        var parsed = new URL(u);
        // Perfil Social/sec/perfil nunca e alvo nem prova: o link
        // precisa nascer do item/catalogo exatos na conta autenticada.
        if (/^\/(?:sec|social|perfil|profile)(?:\/|$)/i.test(parsed.pathname) ||
            /account-verification|\/gz\//i.test(parsed.pathname)) return;
        // Remove rastreio/etiqueta de outra conta; mantem so a
        // identidade do anuncio (pdp_filters/wid/item_id).
        var manter = new URLSearchParams();
        ['pdp_filters', 'wid', 'item_id'].forEach(function (k) {
          if (parsed.searchParams.get(k)) manter.set(k, parsed.searchParams.get(k));
        });
        parsed.search = manter.toString() ? '?' + manter.toString() : '';
        parsed.hash = '';
        u = parsed.toString();
      } catch (e) { return; }
      if (alvos.indexOf(u) < 0) alvos.push(u);
    }
    // Permalink real primeiro: e o alvo que o garimpo por
    // palavra-chave usa no mesmo createLink central. Catalogo/
    // pdp_filters sao alternativas, nao a primeira tentativa
    // sequencial (vazio/timeout neles atrasava e bloqueava).
    [produto.permalink, produto.urlFinal, preInfo.urlFinal,
     produto.urlOriginal].forEach(alvoCanonico);
    if (produto.catalogoId) {
      if (produto.itemId && produto.itemId !== produto.catalogoId) {
        alvoCanonico('https://www.mercadolivre.com.br/p/' + produto.catalogoId +
          '?pdp_filters=' + encodeURIComponent('item_id:' + produto.itemId));
        alvoCanonico('https://www.mercadolivre.com.br/p/' + produto.catalogoId +
          '?pdp_filters=item_id:' + produto.itemId);
        alvoCanonico('https://www.mercadolivre.com.br/p/' + produto.catalogoId +
          '?item_id=' + produto.itemId);
      }
      alvoCanonico('https://www.mercadolivre.com.br/p/' + produto.catalogoId);
      if (/^MLBU/i.test(String(produto.catalogoId))) {
        alvoCanonico('https://www.mercadolivre.com.br/up/' + produto.catalogoId);
      }
    }
    if (produto.itemId && produto.itemId !== produto.catalogoId) {
      alvoCanonico('https://produto.mercadolivre.com.br/' +
        String(produto.itemId).replace(/^(MLB)(\d+)$/, '$1-$2'));
    }
    var criar = opcoes.criarLinksAfiliados || criarLinksAfiliadosMl;
    var diagnosticoTitularidade = [];
    var opcoesCriar = Object.assign({}, opcoes, {
      usuario: opcoes.usuario || opcoes.oauthUsuario || null,
      identidadeEsperada: { itemId: produto.itemId || null,
        catalogoId: produto.catalogoId || null },
      diagnosticoTitularidade: diagnosticoTitularidade,
      linkColado: link || null
    });
    var regenerado = '';
    if (opcoes.__titularidadeDuravelInterna === true &&
        /^https:\/\/meli\.la\//i.test(String(link || ''))) {
      // Reconfirmacao de oferta ja aprovada: titularidade duravel foi
      // comprovada no servidor antes; nao regenerar createLink nem
      // redirect. Identidade/preco atuais seguem conferidos fora.
      regenerado = String(link);
      diagnosticoTitularidade.push({ codigo: 'titularidade_duravel_reconfirmacao', origemAtestada: true,
        origemVerificada: 'titularidade_duravel_reconfirmada' });
    }
    if (!regenerado && fetchFn && opcoes.etiqueta && alvos.length && typeof criar === 'function') {
      var mapaLote = {};
      try { mapaLote = await criar(alvos, opcoesCriar, fetchFn) || {}; }
      catch (e) { diagnosticoTitularidade.push({ codigo: (e && e.codigo) || 'createLink_excecao' }); }
      for (var i = 0; i < alvos.length && !regenerado; i++) {
        try {
          var mapa = mapaLote;
          if (mapa && mapa[alvos[i]] &&
              /^https:\/\/meli\.la\//i.test(mapa[alvos[i]])) {
            var candidato = mapa[alvos[i]];
            // Mesmo mecanismo central do garimpo por palavra-chave
            // (criarLinksAfiliadosMl + registro duravel), sem
            // caminho paralelo: a prova e a geracao cookie+etiqueta
            // para o alvo exato com origem declarada atestada e
            // registro relido. O codigo regenerado NAO precisa ser
            // identico ao colado; identidade exata + titularidade
            // da conta sao o criterio. Sem atestacao, o redirect
            // continua precisando mostrar a identidade.
            // Identidade esperada e unica nesta chamada: atestacao de
            // qualquer forma equivalente prova o mesmo item/catalogo.
            // Exigir alvoIndice===i quebrava quando cache/filtro
            // deslocava os indices entre alvos e faltando.
            // CTO-02: atestacao so vale com origem verificada
            // declarada (tupla de evidencia); diagnostico generico
            // origemAtestada sem origemVerificada nao comprova.
            // CTO-05: atestacao pertence ao link/alvo especificos;
            // diagnostico positivo de outro candidato nao prova este.
            var atestado = diagnosticoTitularidade
              .some(function (d) { return d.origemAtestada === true &&
                (d.origemVerificada === 'createLink_origem_declarada' ||
                 d.origemVerificada === 'redirect_regenerado_confere' ||
                 d.origemVerificada === 'titularidade_duravel_reconfirmada') &&
                d.linkGerado === candidato &&
                (!d.alvoPedido || d.alvoPedido === alvos[i]); });
            var infoRegenerado = await redirectSeguro(candidato, opcoes, fetchFn);
            var itemEsperado = String(produto.itemId || '').toUpperCase();
            var catalogoEsperado = String(produto.catalogoId || '').toUpperCase();
            var diagRedirect = {
              redirectDestinoTipo: infoRegenerado.destinoTipo || null,
              redirectHops: infoRegenerado.hops || 0,
              origemAtestada: atestado };
            if (infoRegenerado.bloqueadoExterno) {
              diagnosticoTitularidade.push(Object.assign(
                { codigo: 'redirect_regenerado_externo' }, diagRedirect));
              continue;
            }
            if ((infoRegenerado.itemId && itemEsperado &&
                  infoRegenerado.itemId !== itemEsperado &&
                  infoRegenerado.itemId !== catalogoEsperado) ||
                (infoRegenerado.catalogoId && catalogoEsperado &&
                  infoRegenerado.catalogoId !== catalogoEsperado)) {
              diagnosticoTitularidade.push(Object.assign(
                { codigo: 'redirect_regenerado_divergente' }, diagRedirect));
              continue; // tenta o proximo alvo; sem semelhante
            }
            if (!infoRegenerado.itemId && !infoRegenerado.catalogoId &&
                !atestado) {
              diagnosticoTitularidade.push(Object.assign(
                { codigo: 'redirect_regenerado_sem_identidade' }, diagRedirect));
              continue;
            }
            // CTO-03: redirect so-catalogo nao prova item esperado.
            if (itemEsperado && itemEsperado !== catalogoEsperado &&
                infoRegenerado.itemId !== itemEsperado && !atestado) {
              diagnosticoTitularidade.push(Object.assign(
                { codigo: 'redirect_regenerado_sem_item_exato' }, diagRedirect));
              continue;
            }
            if (!infoRegenerado.itemId && !infoRegenerado.catalogoId) {
              // Pouso social/sec sem identidade nao descarta geracao
              // atestada+registrada do item/catalogo exatos.
              diagnosticoTitularidade.push(Object.assign(
                { codigo: 'redirect_sem_identidade_origem_atestada_aceito' },
                diagRedirect));
            } else if (!atestado) {
              // CTO-02: redirect do regenerado resolvendo para a
              // identidade exata e a segunda forma de evidencia.
              // Registra a tupla vinculada e rele o duravel ANTES de
              // comprovar; sem registro relido, bloqueia (nunca prova
              // circular de cache/registro sem evidencia).
              var usuarioCentral = String(opcoes.usuario ||
                opcoes.oauthUsuario || '').trim().toLowerCase();
              // CTO-03: evidencia so com identidade OBSERVADA no
              // redirect, nunca completada com a esperada.
              var evidenciaRedirect = {
                usuario: usuarioCentral, etiqueta: opcoes.etiqueta,
                itemId: infoRegenerado.itemId &&
                  infoRegenerado.itemId !== infoRegenerado.catalogoId
                  ? infoRegenerado.itemId : null,
                catalogoId: infoRegenerado.catalogoId || null,
                linkGerado: candidato, alvoPedido: alvos[i],
                origemVerificada: 'redirect_regenerado_confere',
                credencialHash: require('./envioSeguro')
                  .hashCredencialMl(opcoes.etiqueta, opcoes.cookie),
                verificadoEm: new Date().toISOString(),
                versaoCodigo: 'os001d-cto02' };
              var registradoRedirect = false;
              try {
                var salvoRedirect = usuarioCentral &&
                  await envioSeguro.registrarLinkGeradoServidor({
                    link: candidato, usuario: usuarioCentral,
                    marketplace: 'mercadolivre',
                    itemId: evidenciaRedirect.itemId,
                    catalogoId: evidenciaRedirect.catalogoId,
                    etiqueta: opcoes.etiqueta,
                    evidencia: evidenciaRedirect,
                    fonte: 'createLink-conta-autenticada' },
                    opcoes.registroOpcoes);
                registradoRedirect = Boolean(salvoRedirect) &&
                  await envioSeguro.titularidadeLinkDuravel(
                    candidato, usuarioCentral, 'mercadolivre',
                    { itemId: evidenciaRedirect.itemId,
                      catalogoId: evidenciaRedirect.catalogoId },
                    Object.assign({}, opcoes.registroOpcoes,
                      { etiqueta: opcoes.etiqueta,
                        credencialHash: evidenciaRedirect.credencialHash }));
              } catch (e) { registradoRedirect = false; }
              if (!registradoRedirect) {
                diagnosticoTitularidade.push(Object.assign(
                  { codigo: 'redirect_confere_registro_falhou' },
                  diagRedirect));
                continue;
              }
              diagnosticoTitularidade.push(Object.assign(
                { codigo: 'redirect_regenerado_confere',
                  alvoPedido: alvos[i], linkGerado: candidato,
                  origemAtestada: true,
                  origemVerificada: 'redirect_regenerado_confere' },
                diagRedirect));
            }
            regenerado = candidato;
          }
        } catch (e) { diagnosticoTitularidade.push({ codigo: (e && e.codigo) || 'createLink_excecao' }); }
      }
    }
    var detalheTitularidade = diagnosticoTitularidade.slice(0, 16).map(function (d) {
      return { codigo: d.codigo, httpStatus: d.httpStatus || null,
        codigoResposta: d.codigoResposta || null,
        lista: d.lista != null ? d.lista : null,
        alvoTipo: d.alvoTipo || null,
        alvoIndice: d.alvoIndice != null ? d.alvoIndice : null,
        chavesEntrada: Array.isArray(d.chavesEntrada) ? d.chavesEntrada : null,
        chavesTopo: Array.isArray(d.chavesTopo) ? d.chavesTopo : null,
        tipoResposta: d.tipoResposta || null,
        contentType: d.contentType || null,
        origemDeclaradaPresente: d.origemDeclaradaPresente != null
          ? d.origemDeclaradaPresente : null,
        origemIdentidadeConfere: d.origemIdentidadeConfere != null
          ? d.origemIdentidadeConfere : null,
        origemAtestada: d.origemAtestada === true,
        origemVerificada: d.origemVerificada || null,
        curtoPresente: d.curtoPresente != null ? d.curtoPresente : null,
        registroCodigo: d.registroCodigo || null,
        redirectDestinoTipo: d.redirectDestinoTipo || null,
        redirectHops: d.redirectHops != null ? d.redirectHops : null,
        temSsid: d.temSsid != null ? d.temSsid : null,
        temCsrf: d.temCsrf != null ? d.temCsrf : null,
        temEtiqueta: d.temEtiqueta != null ? d.temEtiqueta : null,
        mesmoCodigoColado: d.mesmoCodigoColado === true };
    });
    produto.diagnosticoTitularidade =
      diagnosticoTitularidade.map(function (d) { return d.codigo; });
    produto.diagnosticoTitularidadeDetalhe = detalheTitularidade;
    if (regenerado) {
      produto.link = regenerado;
      produto.linkAfiliado = regenerado;
      produto.titularidadeComprovada = true;
      // RO-002: codigo curto regenerado NAO precisa ser identico
      // ao colado; igualdade e so diagnostico informativo.
      // Indicador 3 de 3: operacional so com createLink gerado E
      // titularidade registrada/comprovada. Codigo regenerado pode
      // ser DIFERENTE do colado: nao e falha. Criterio: identidade
      // do anuncio exato + titularidade da conta.
      var coladoNorm = String(link || '').trim().replace(/\/$/, '');
      produto.integracaoOperacionalMl = { createLink: 'comprovado',
        titularidadeComprovada: true,
        criterio: 'identidade_exata_e_titularidade',
        codigoIgualAoColado: coladoNorm
          ? regenerado.replace(/\/$/, '') === coladoNorm : null,
        codigoRegeneradoDiferenteDoColado: coladoNorm
          ? regenerado.replace(/\/$/, '') !== coladoNorm : null };
      ['mensagemProposta', 'mensagemPronta', 'mensagemPreview',
       'mensagemAprovada', 'msg'].forEach(function (campo) {
        if (produto[campo]) produto[campo] = String(produto[campo])
          .replace(/https:\/\/meli\.la\/[A-Za-z0-9_-]+/g, regenerado);
      });
      if (produto.dadosComerciais && produto.dadosComerciais.mensagem) {
        produto.dadosComerciais = Object.assign({},
          produto.dadosComerciais, { mensagem: String(
            produto.dadosComerciais.mensagem)
            .replace(/https:\/\/meli\.la\/[A-Za-z0-9_-]+/g, regenerado) });
      }
      delete produto.motivoTitularidade;
    } else {
      produto.titularidadeComprovada = false;
      // Igualdade de codigo e informativo, nunca codigo de falha.
      var codigosDiagnostico = diagnosticoTitularidade
        .map(function (d) { return d.codigo; })
        .filter(function (c) { return c !== 'createLink_mesmo_codigo_colado'; });
      produto.diagnosticoTitularidade = codigosDiagnostico;
      produto.diagnosticoTitularidadeDetalhe = detalheTitularidade;
      var acaoTitularidade =
        codigosDiagnostico.some(function (c) { return /^cookie_(ausente|incompleto)/.test(c); })
          ? 'o cookie salvo está ausente/incompleto para gerar o link (diagnóstico comprovado). Ação: recolete o cookie no tablet em Configurações (homologação, sem senha, nunca pelo chat) e busque pelo link novamente.'
          : codigosDiagnostico.some(function (c) { return /createLink_http_(401|403)/.test(c); })
          ? 'o Mercado Livre recusou gerar o link (401/403): a falha é da integração operacional (createLink), e este código sozinho não prova cookie expirado. Ação: confira se a etiqueta salva é a da Central de Afiliados da Bárbara e teste a sessão em Configurações; se a sessão estiver ativa e/ou o OAuth autorizado, não recolete o cookie por esta falha — o problema está na geração do link (etiqueta/permissão/createLink), não na sessão.'
          : codigosDiagnostico.includes('conflito_titularidade_link')
            ? 'o link regenerado já está registrado no servidor para outra conta/anúncio e não foi sobrescrito (conflito de registro, não de cookie; não recolete). Ação: gere o link pelo garimpo da sua conta.'
            : codigosDiagnostico.includes('redirect_regenerado_divergente') ||
              codigosDiagnostico.some(function (c) { return /divergente/.test(c); })
              ? 'o link regenerado apontou para outro item/catálogo e foi bloqueado sem usar semelhante. Ação: busque pelo link direto do anúncio exato.'
              : codigosDiagnostico.some(function (c) { return /^registro_/.test(c); })
                ? 'o link foi gerado, mas o registro de titularidade no servidor não comprovou a conta. Ação: tente buscar pelo link novamente; se repetir, não use o link colado e avise o suporte com o código abaixo.'
                : codigosDiagnostico.includes('etiqueta_ausente') ||
                  codigosDiagnostico.includes('usuario_ausente')
                  ? 'faltou etiqueta/conta autenticada para gerar o link. Ação: confira a etiqueta salva em Configurações e busque novamente; esta falha não indica cookie expirado.'
                  : 'o createLink da sua conta não regenerou/registrou o link deste item/catálogo (Perfil Social não comprova titularidade): integração operacional não comprovada, mesmo que a sessão esteja ativa e/ou o OAuth autorizado. Ação: confira se a etiqueta salva é a da Central de Afiliados da Bárbara e busque pelo link novamente; não recolete o cookie por esta falha isolada.';
      produto.motivoTitularidade =
        'Titularidade do link não comprovada nesta conta: ' +
        acaoTitularidade +
        (codigosDiagnostico.length
          ? ' Código: ' + codigosDiagnostico.slice(0, 4).join(', ') + '.' : '') +
        ' O link colado não é apresentado como seu.' +
        ' Código curto diferente do colado, por si só, não é falha:' +
        ' o critério é identidade do anúncio exato + titularidade da conta.';
      produto.integracaoOperacionalMl = { createLink: 'nao_comprovado',
        titularidadeComprovada: false,
        criterio: 'identidade_exata_e_titularidade',
        codigos: codigosDiagnostico.slice(0, 4) };
      // Previa bloqueada (limpeza unica, aqui na central):
      // Qualquer meli.la nao regenerado nesta conta e nao
      // comprovado sai de link/linkAfiliado/mensagem; link
      // colado/herdado nao comprovado nunca volta como link da
      // conta em link/linkAfiliado/mensagem.
      if (/^https:\/\/meli\.la\//i.test(String(produto.linkAfiliado || ''))) {
        produto.linkAfiliado = '';
      }
      if (/^https:\/\/meli\.la\//i.test(String(produto.link || ''))) {
        produto.link = '';
      }
      ['mensagemProposta', 'mensagemPronta', 'mensagemPreview',
       'mensagemAprovada', 'msg'].forEach(function (campo) {
        if (/meli\.la\//i.test(String(produto[campo] || ''))) {
          produto[campo] = '';
        }
      });
      if (produto.dadosComerciais &&
          /meli\.la\//i.test(String(produto.dadosComerciais.mensagem || ''))) {
        produto.dadosComerciais = Object.assign({},
          produto.dadosComerciais, { mensagem: '' });
      }
    }
    if (resultado && typeof resultado === 'object') {
      if (produto.itemId) resultado.itemId = produto.itemId;
      if (produto.catalogoId) resultado.catalogoId = produto.catalogoId;
    }
    if (chaveProduto && produto.titularidadeComprovada === true) {
      cacheProdutoMl.set(chaveProduto, {
        expiraEm: Date.now() + 60000, valor: cloneMl(resultado) });
    }
    return resultado;
  };
  central.__titularidadeCentral = true;
  module.exports.produtoPorLinkMl = central;
  module.exports.__redirectSeguroMlParaTeste = redirectSeguro;
  module.exports.__tituloSlugMlParaTeste = tituloSlugMl;
  module.exports.__identidadeTipadaMlParaTeste = identidadeTipadaMl;
  module.exports.__candidatoHubExatoCentralMlParaTeste = candidatoHubExatoMl;
  module.exports.__hubBuscaExataMlParaTeste = hubBuscaExataMl;
  module.exports.__limparCacheMlParaTeste = function () { cacheIdentidadeMl.clear(); cacheProdutoMl.clear(); try{if(global.__hubCacheMl)global.__hubCacheMl.clear();}catch(e){} Object.keys(cacheLinksMl).forEach(function(k){delete cacheLinksMl[k];}); };
  module.exports.__criarLinksAfiliadosMlParaTeste = criarLinksAfiliadosMl;
  try { produtoPorLinkMl = central; } catch (e) {}
})();

/* Keyword ML: createLink real pode devolver so short_url ou ecoar
   so catalogo; sem origem declarada com item exato nao ha atestacao
   (CTO-03). Mesma prova do caminho por link (central): redirect do
   candidato gerado nesta chamada (cookie+etiqueta) resolvendo para
   identidade observada exata + evidencia registrada e relida.
   Alinhado ao central: pouso social/verificacao COM identidade
   observada exata (item exato + catalogo compativel) comprova;
   sem identidade exata bloqueia. Sem flexibilizar: redirect
   so-catalogo nao prova item conhecido, catalogo divergente
   bloqueia, e nada aqui repete createLink. */
;(function () {
  var hubAnteriorKw = buscarHubAfiliadosMl;
  buscarHubAfiliadosMl = async function (termo, limite, opcoes, fetchFn, offsetHub) {
    var resultado = await hubAnteriorKw(termo, limite, opcoes, fetchFn, offsetHub);
    var lista = Array.isArray(resultado) ? resultado :
      (resultado && resultado.produtos) || [];
    var usuario = String((opcoes && (opcoes.usuario || opcoes.oauthUsuario)) || '')
      .trim().toLowerCase();
    var etiqueta = String((opcoes && opcoes.etiqueta) || '');
    var fetchReal = fetchFn || (opcoes && (opcoes.fetchFn || opcoes.fetch)) || fetch;
    if (!usuario || !etiqueta || (opcoes && opcoes.semCriarLinks)) {
      lista.forEach(function (p) { if (p) delete p.__alvoCreateLink; });
      return resultado;
    }
    var envioSeguro = require('./envioSeguro');
    // Sem curto gerado ou sem identidade esperada: diagnostico
    // verdadeiro e bloqueio, sem repetir createLink nesta camada.
    lista.forEach(function (p) {
      if (!p || p.titularidadeComprovada === true) return;
      var temCurto = /^https:\/\/meli\.la\//i.test(
        String(p.linkAfiliado || p.link || ''));
      if (!temCurto) {
        p.diagnosticoTitularidadeDetalhe = [{
          codigo: 'createLink_sem_curto', origemAtestada: false,
          origemVerificada: null, redirectDestinoTipo: null,
          redirectHops: 0, registroCodigo: null }];
        p.diagnosticoTitularidade = ['createLink_sem_curto'];
      } else if (!p.itemId && !p.catalogoId) {
        p.diagnosticoTitularidadeDetalhe = [{
          codigo: 'keyword_sem_identidade_esperada',
          origemAtestada: false, origemVerificada: null,
          redirectDestinoTipo: null, redirectHops: 0,
          registroCodigo: null }];
        p.diagnosticoTitularidade = ['keyword_sem_identidade_esperada'];
      }
    });
    var pendentes = lista.filter(function (p) {
      return p && p.titularidadeComprovada !== true &&
        (p.itemId || p.catalogoId) &&
        /^https:\/\/meli\.la\//i.test(String(p.linkAfiliado || p.link || ''));
    });
    var indice = 0;
    async function trabalhador() {
      while (indice < pendentes.length) {
        var p = pendentes[indice++];
        var candidato = String(p.linkAfiliado || p.link || '');
        var itemEsperado = String(p.itemId || '').toUpperCase();
        var catalogoEsperado = String(p.catalogoId || '').toUpperCase();
        try {
          var info = await module.exports.__redirectSeguroMlParaTeste(
            candidato, opcoes, fetchReal);
          var itemObs = info.itemId && info.itemId !== info.catalogoId
            ? info.itemId : null;
          var catObs = info.catalogoId || null;
          // Central: destino social/verificacao nao bloqueia por si;
          // quem decide e a identidade observada exata. Sem item
          // exato (quando esperado) ou com catalogo divergente,
          // bloqueia em qualquer destino.
          var confere = !info.bloqueadoExterno &&
            (!info.mattWord || info.mattWord === etiqueta) &&
            (itemObs || catObs) &&
            (!itemEsperado || itemObs === itemEsperado) &&
            (!catalogoEsperado || !catObs || catObs === catalogoEsperado) &&
            (itemEsperado ? itemObs === itemEsperado
              : catObs === catalogoEsperado);
          var diagKw = {
            codigo: 'redirect_regenerado_sem_item_exato',
            origemAtestada: false, origemVerificada: null,
            redirectDestinoTipo: info.destinoTipo || null,
            redirectHops: info.hops || 0, registroCodigo: null };
          p.diagnosticoTitularidadeDetalhe = [diagKw];
          p.diagnosticoTitularidade = [diagKw.codigo];
          if (!confere) continue;
          var evidencia = {
            usuario: usuario, etiqueta: etiqueta,
            itemId: itemObs, catalogoId: catObs,
            linkGerado: candidato,
            alvoPedido: p.__alvoCreateLink || p.urlOriginal || p.permalink || p.url || candidato,
            origemVerificada: 'redirect_regenerado_confere',
            credencialHash: require('./envioSeguro')
              .hashCredencialMl(etiqueta, opcoes.cookie),
            verificadoEm: new Date().toISOString(),
            versaoCodigo: 'os001d-cto02' };
          /* Card real: permalink so-catalogo (/p/MLB<cat> sem
             pdp_filters) + item exato em campo do card; redirect
             resolve so para o item. Evidencia continua so com o
             observado (item), mas registro/releitura precisam do
             par esperado do card: sem catalogoEsperado, a
             correspondencia alvo-catalogo de
             validarEvidenciaTitularidade rejeitava e o registro
             nascia sem_comprovacao (0 selecionaveis com diag
             'confere'). Par esperado nao completa a evidencia. */
          var catalogoRegistro = catObs || catalogoEsperado || null;
          var relido = false;
          try {
            var salvo = await envioSeguro.registrarLinkGeradoServidor({
              link: candidato, usuario: usuario, marketplace: 'mercadolivre',
              itemId: itemObs, catalogoId: catalogoRegistro,
              etiqueta: etiqueta,
              evidencia: evidencia, fonte: 'createLink-conta-autenticada' },
              opcoes && opcoes.registroOpcoes);
            if (!salvo) diagKw.registroCodigo = 'registro_sem_identidade';
            relido = Boolean(salvo) &&
              await envioSeguro.titularidadeLinkDuravel(
                candidato, usuario, 'mercadolivre',
                { itemId: itemObs, catalogoId: catalogoRegistro },
                Object.assign({}, opcoes && opcoes.registroOpcoes,
                  { etiqueta: etiqueta,
                    credencialHash: evidencia.credencialHash }));
            if (salvo && !relido) {
              diagKw.registroCodigo = salvo.schemaFallback
                ? 'registro_schema_sem_evidencia'
                : 'registro_nao_comprova';
            }
          } catch (e) {
            relido = false;
            diagKw.registroCodigo = String((e && e.codigo) ||
              'registro_falhou').replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 64);
          }
          if (!relido) {
            diagKw.codigo = 'redirect_confere_registro_falhou';
            p.diagnosticoTitularidade = [diagKw.codigo];
            continue;
          }
          diagKw.codigo = 'redirect_regenerado_confere';
          p.diagnosticoTitularidade = [diagKw.codigo];
          diagKw.origemAtestada = true;
          diagKw.origemVerificada = 'redirect_regenerado_confere';
          p.titularidadeComprovada = true;
          p.prontoParaEnviar = true;
          delete p.erroLink;
          delete p.motivoTitularidade;
          p.mensagemPreview = formatarOfertaMercadoLivre(p, candidato, null);
        } catch (e) {
          /* sem prova: continua bloqueado, com diagnostico */
          if (!p.diagnosticoTitularidadeDetalhe) {
            p.diagnosticoTitularidadeDetalhe = [{
              codigo: 'redirect_falhou', origemAtestada: false,
              origemVerificada: null, redirectDestinoTipo: null,
              redirectHops: 0, registroCodigo: null }];
            p.diagnosticoTitularidade = ['redirect_falhou'];
          }
        }
      }
    }
    await Promise.all([trabalhador(), trabalhador(), trabalhador(), trabalhador()]);
    lista.forEach(function (p) { if (p) delete p.__alvoCreateLink; });
    // Log agregado sanitizado: so contagens por codigo/destino/
    // registroCodigo; nunca link, etiqueta, cookie ou termo.
    var contagens = { codigos: {}, destinos: {}, registroCodigos: {} };
    lista.forEach(function (p) {
      var d = p && Array.isArray(p.diagnosticoTitularidadeDetalhe) &&
        p.diagnosticoTitularidadeDetalhe[0];
      if (!d) return;
      var seguro = function (v) {
        return String(v || '-').replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 64) || '-';
      };
      contagens.codigos[seguro(d.codigo)] =
        (contagens.codigos[seguro(d.codigo)] || 0) + 1;
      contagens.destinos[seguro(d.redirectDestinoTipo)] =
        (contagens.destinos[seguro(d.redirectDestinoTipo)] || 0) + 1;
      contagens.registroCodigos[seguro(d.registroCodigo)] =
        (contagens.registroCodigos[seguro(d.registroCodigo)] || 0) + 1;
    });
    var formatarContagens = function (mapa) {
      var chaves = Object.keys(mapa).sort();
      return chaves.length
        ? chaves.map(function (k) { return k + ':' + mapa[k]; }).join(',')
        : '-';
    };
    console.log('[ml-keyword-titularidade] total=' + lista.length +
      ' pendentes=' + pendentes.length +
      ' codigos=' + formatarContagens(contagens.codigos) +
      ' destinos=' + formatarContagens(contagens.destinos) +
      ' registroCodigos=' + formatarContagens(contagens.registroCodigos));
    return resultado;
  };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports.buscarHubAfiliadosMl = buscarHubAfiliadosMl;
  }
})();
