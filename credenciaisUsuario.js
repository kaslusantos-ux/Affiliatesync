const fs=require("fs");
const path=require("path");
const crypto=require("crypto");
const DIR=process.env.CREDENCIAIS_DIR||path.join(__dirname,".credenciais-usuario");
const CHAVE=process.env.CREDENCIAIS_CHAVE||"affiliatesync-credenciais-v1";
const CAMPOS=["mlEtiqueta","mlCookie","amazonTag","mlOauth"];
const cache=new Map();
function idSeguro(u){const id=typeof u==="string"?u:(u&&(u.id||u.usuario||u.login||u.email))||"";return String(id).replace(/[^a-zA-Z0-9_-]/g,"_");} /* OS-001A: sem fallback para conta principal */
function arquivo(u){return path.join(DIR,idSeguro(u)+".json");}
function chave(){return crypto.createHash("sha256").update(CHAVE).digest();}
function cifrar(v){if(!v)return "";const iv=crypto.randomBytes(12);const c=crypto.createCipheriv("aes-256-gcm",chave(),iv);const dados=Buffer.concat([c.update(String(v),"utf8"),c.final()]);return [iv,c.getAuthTag(),dados].map(function(b){return b.toString("base64");}).join(".");}
function decifrar(v){if(!v)return "";try{const p=String(v).split(".");const d=crypto.createDecipheriv("aes-256-gcm",chave(),Buffer.from(p[0],"base64"));d.setAuthTag(Buffer.from(p[1],"base64"));return Buffer.concat([d.update(Buffer.from(p[2],"base64")),d.final()]).toString("utf8");}catch(e){return "";}}
function extrairEtiquetaML(valor){const bruto=String(valor||"").trim();if(!bruto)return "";let candidato=bruto.replace(/\s+/g,"");try{const comProtocolo=/^https?:\/\//i.test(candidato)?candidato:((candidato.indexOf(".")>-1||candidato.indexOf("/")>-1)?"https://"+candidato.replace(/^\/+/,""):"");if(comProtocolo){const u=new URL(comProtocolo);const q=u.searchParams.get("matt_word")||u.searchParams.get("tag")||u.searchParams.get("etiqueta")||u.searchParams.get("word");if(q)candidato=q;else{const partes=u.pathname.split("/").filter(Boolean);const i=partes.findIndex(function(p){return ["social","perfil","profile","loja"].indexOf(p.toLowerCase())>-1;});candidato=(i>-1&&partes[i+1])?decodeURIComponent(partes[i+1]):decodeURIComponent(partes[partes.length-1]||"");}}}catch(e){}candidato=String(candidato).split(/[?#]/)[0].replace(/\/$/,"");if(!/^[A-Za-z0-9._-]{2,80}$/.test(candidato))throw new Error("Etiqueta do Mercado Livre invalida. Cole a etiqueta ou a URL do seu perfil de afiliado.");return candidato;}
function extrairTagAmazon(valor){const bruto=String(valor||"").trim();if(!bruto)return "";try{if(/^https?:\/\//i.test(bruto)){const t=new URL(bruto).searchParams.get("tag");if(t)return t;}}catch(e){}return bruto.replace(/\s+/g,"");}
function mascarar(v){const s=String(v||"");if(!s)return "";if(s.length<=4)return "****";return s.slice(0,2)+"***"+s.slice(-2);}
function statusDe(cred,extra){cred=cred||{};const st={mlEtiqueta:!!cred.mlEtiqueta,mlCookie:!!cred.mlCookie,amazonTag:!!cred.amazonTag,mlOauth:!!cred.mlOauth,mlEtiquetaMascarada:mascarar(cred.mlEtiqueta),amazonTagMascarada:mascarar(cred.amazonTag),mlCookieMascarado:cred.mlCookie?"salvo (oculto)":""};return Object.assign(st,extra||{});}
function decifrarObjeto(o){const c={};CAMPOS.forEach(function(k){c[k]=decifrar(o&&o[k]);});c.atualizadoEm=(o&&o.atualizadoEm)||null;return c;}
function cifrarObjeto(cred,atualizadoEm){const o={atualizadoEm:atualizadoEm};CAMPOS.forEach(function(k){o[k]=cifrar(cred[k]);});return o;}
function lerArquivo(u){try{return decifrarObjeto(JSON.parse(fs.readFileSync(arquivo(u),"utf8")));}catch(e){return null;}}
function gravarArquivo(u,cifrado){try{fs.mkdirSync(DIR,{recursive:true});fs.writeFileSync(arquivo(u),JSON.stringify(cifrado),{mode:384});}catch(e){}}
function obter(u){const id=idSeguro(u);if(!id)return {mlEtiqueta:"",mlCookie:"",amazonTag:"",mlOauth:"",atualizadoEm:null};if(cache.has(id))return cache.get(id);const c=lerArquivo(u)||{mlEtiqueta:"",mlCookie:"",amazonTag:"",mlOauth:"",atualizadoEm:null};cache.set(id,c);return c;}
function status(u){const c=obter(u);return statusDe(c,{atualizadoEm:c.atualizadoEm||null,persistencia:supabaseConfig()?"supabase":"arquivo"});}
function supabaseConfig(){const url=String(process.env.SUPABASE_URL||'').trim().replace(/\/+$/,'').replace(/\/rest\/v1$/,'');const chave=String(process.env.SUPABASE_SERVICE_ROLE_KEY||'').trim();return (url&&chave)?{url:url,chave:chave}:null;}
async function chamarSupabase(caminho,opcoes){const cfg=supabaseConfig();if(!cfg)return null;const r=await fetch(cfg.url+"/rest/v1/"+caminho,Object.assign({headers:{apikey:cfg.chave,Authorization:"Bearer "+cfg.chave,"Content-Type":"application/json"}},opcoes||{}));const t=await r.text();if(!r.ok){let codigo="";try{codigo=String((JSON.parse(t)||{}).code||"").replace(/[^A-Za-z0-9_.-]/g,"").slice(0,32);}catch(e){}console.error("[credenciais] etapa=armazenamento http="+r.status+" codigo="+(codigo||"sem-codigo"));const trava=codigo==="23514";const erro=new Error(trava?"O armazenamento seguro deste ambiente recusou as credenciais (400): configuracao do banco incompleta (trava antiga da tabela lote_estado). Nao e falha do Mercado Livre; avise o Lucas para completar a configuracao do ambiente. Nada foi confirmado como salvo.":"Falha ao acessar o armazenamento seguro ("+r.status+(codigo?", codigo "+codigo:"")+"). Nada foi confirmado como salvo.");erro.httpStatus=r.status;erro.codigoTecnico=codigo;erro.etapa="armazenamento";throw erro;}return t?JSON.parse(t):null;}
function idSupabase(u){return "credenciais:"+idSeguro(u).toLowerCase();}
async function carregarRemoto(u){if(!supabaseConfig())return null;const linhas=await chamarSupabase("lote_estado?id=eq."+encodeURIComponent(idSupabase(u))+"&select=config,atualizado_em");const linha=Array.isArray(linhas)&&linhas[0];if(!linha||!linha.config||!linha.config.credenciaisCifradas)return null;const cred=decifrarObjeto(linha.config.credenciaisCifradas);cred.atualizadoEm=cred.atualizadoEm||linha.atualizado_em||null;cache.set(idSeguro(u),cred);gravarArquivo(u,linha.config.credenciaisCifradas);return cred;}
const COOKIES_SESSAO_ML=["ssid","_csrf","orguseridp","orgnickp","nsa_rotok","x-meli-session-id","_d2id","_mldataSessionId","ftid","cp"]; const LIMITE_COOKIE_ML=60000; function normalizarCookieMl(valor){   const bruto=String(valor||"").trim().replace(/^cookie:\s*/i,"");   if(!bruto)return "";   const pares=new Map();   bruto.split(";").forEach(function(parte){     const i=parte.indexOf("=");     if(i<1)return;     const nome=parte.slice(0,i).trim();     const conteudo=parte.slice(i+1).trim();     if(!/^[A-Za-z0-9!#$%&'*+\-.^_`|~]+$/.test(nome))return;     if(/^(path|domain|expires|max-age|secure|httponly|samesite)$/i.test(nome))return;     if(!conteudo)return;     pares.set(nome,conteudo);   });   if(!pares.size){     if(bruto.length>LIMITE_COOKIE_ML)throw new Error("Cookie muito longo. Cole somente o cookie da sessao.");     return bruto;   }   let normalizado=Array.from(pares.entries()).map(function(p){return p[0]+"="+p[1];}).join("; ");   if(normalizado.length>LIMITE_COOKIE_ML)throw new Error("Cookie muito longo. Cole somente o cookie da sessao.");   return normalizado; } function aplicarEntrada(atual,entrada){const cred=Object.assign({},atual);entrada=entrada||{};if(Object.prototype.hasOwnProperty.call(entrada,"mlEtiqueta"))cred.mlEtiqueta=extrairEtiquetaML(entrada.mlEtiqueta);if(Object.prototype.hasOwnProperty.call(entrada,"amazonTag"))cred.amazonTag=extrairTagAmazon(entrada.amazonTag);if(Object.prototype.hasOwnProperty.call(entrada,"mlCookie")){cred.mlCookie=normalizarCookieMl(entrada.mlCookie);}return cred;}
async function salvarRemoto(u,cifrado){await chamarSupabase("lote_estado?on_conflict=id",{method:"POST",headers:{apikey:supabaseConfig().chave,Authorization:"Bearer "+supabaseConfig().chave,"Content-Type":"application/json",Prefer:"resolution=merge-duplicates,return=minimal"},body:JSON.stringify([{id:idSupabase(u),config:{tipo:"credenciais-usuario",credenciaisCifradas:cifrado},atualizado_em:cifrado.atualizadoEm}])});}
async function obterAsync(u,campo){let remoto=null;try{remoto=await carregarRemoto(u);}catch(e){}const c=remoto||obter(u);return campo?c[campo]:c;} async function statusAsync(u){let remoto=null;try{remoto=await carregarRemoto(u);}catch(e){}const c=remoto||obter(u);return statusDe(c,{atualizadoEm:c.atualizadoEm||null,persistencia:remoto?"segura":(supabaseConfig()?"segura":"local")});}
async function salvarAsync(u,entrada){if(!idSeguro(u)){const e=new Error("Usuario nao identificado na sessao. Faca login novamente e tente salvar as credenciais. Nada foi confirmado como salvo.");e.codigoTecnico="SEM_USUARIO";e.etapa="autenticacao";throw e;}let atual=null;if(supabaseConfig())atual=await carregarRemoto(u);atual=atual||obter(u);const cred=aplicarEntrada(atual,entrada);cred.atualizadoEm=new Date().toISOString();const cifrado=cifrarObjeto(cred,cred.atualizadoEm);if(supabaseConfig())await salvarRemoto(u,cifrado);gravarArquivo(u,cifrado);cache.set(idSeguro(u),cred);return statusDe(cred,{atualizadoEm:cred.atualizadoEm,persistencia:supabaseConfig()?"supabase":"arquivo"});}
function salvar(u,entrada){const cred=aplicarEntrada(obter(u),entrada);cred.atualizadoEm=new Date().toISOString();const cifrado=cifrarObjeto(cred,cred.atualizadoEm);if(supabaseConfig())salvarRemoto(u,cifrado).catch(function(){});gravarArquivo(u,cifrado);cache.set(idSeguro(u),cred);return statusDe(cred,{atualizadoEm:cred.atualizadoEm,persistencia:supabaseConfig()?"supabase":"arquivo"});}
async function linkAmazon(u,url){const tag=await obterAsync(u,"amazonTag");if(!tag)return url;try{const parsed=new URL(String(url));if(!["amazon.com.br","www.amazon.com.br"].includes(parsed.hostname.toLowerCase()))return url;parsed.searchParams.set("tag",tag);return parsed.toString();}catch(e){return url;}}
async function testarCookieML(u){
  // Indicador 1 de 3 (sessao/cookie): este teste prova SOMENTE se a
  // sessao salva esta ativa no Hub. Nao prova etiqueta, OAuth nem
  // integracao operacional (createLink/titularidade), e falha de
  // rede nao prova cookie expirado. Campos novos sao explicitos
  // (true/false/null=desconhecido); ok/conectado/codigo/motivo
  // antigos sao mantidos para compatibilidade.
  let cred=null;try{cred=await carregarRemoto(u);}catch(e){}
  cred=cred||obter(u);
  const base={etiquetaSalva:!!cred.mlEtiqueta,etiquetaComprovada:false,
    cookieSalvo:!!cred.mlCookie,integracaoOperacional:null,
    etiquetaMascarada:mascarar(cred.mlEtiqueta),
    atualizadoEm:cred.atualizadoEm||null};
  if(!cred.mlCookie)return Object.assign({},base,{ok:false,conectado:false,
    sessaoAtiva:false,cookieValido:false,estadoSessao:"ausente",
    codigo:"sem_credenciais",motivo:"sem-cookie",
    mensagem:"Cookie do Mercado Livre ainda não salvo. Sem cookie não há sessão para testar; OAuth autorizado, sozinho, não gera o link da conta."});
  if(!/(?:^|;\s*)ssid=/.test(cred.mlCookie)||!/(?:^|;\s*)_csrf=/.test(cred.mlCookie))
    return Object.assign({},base,{ok:false,conectado:false,
      sessaoAtiva:false,cookieValido:false,estadoSessao:"incompleta",
      codigo:"cookie_incompleto",motivo:"cookie-incompleto",
      mensagem:"Cookie salvo incompleto (faltam dados da sessão). Recolete o cookie no tablet em Configurações."});
  try{
    const r=await fetch("https://www.mercadolivre.com.br/afiliados/hub",
      {headers:{Cookie:cred.mlCookie,"User-Agent":"Mozilla/5.0"},redirect:"manual"});
    const loc=r.headers.get("location")||"";
    const expirado=r.status===401||r.status===403||/login|lgz/.test(loc);
    return Object.assign({},base,{ok:!expirado,conectado:!expirado,
      sessaoAtiva:!expirado,cookieValido:!expirado,
      estadoSessao:expirado?"expirada_ou_recusada":"ativa",
      codigo:expirado?"credenciais_invalidas":"ok",
      motivo:expirado?"expirado":"ativo",
      mensagem:expirado
        ?"Sessão do Mercado Livre expirada ou recusada no teste do Hub. Atualize o cookie em Configurações; OAuth autorizado não substitui a sessão para gerar o link."
        :"Sessão do Mercado Livre ativa (cookie válido neste teste). Isso não comprova etiqueta nem integração operacional: ela só é comprovada quando o createLink gera e o servidor registra o link da conta. Se o createLink falhar com a sessão ativa, não recolete o cookie por essa falha."});
  }catch(e){
    return Object.assign({},base,{ok:false,conectado:false,
      sessaoAtiva:null,cookieValido:null,estadoSessao:"desconhecida",
      codigo:"marketplace_indisponivel",motivo:"rede",
      mensagem:"Não foi possível testar a sessão do Mercado Livre agora (rede/indisponível). Isso não prova cookie expirado; não recolete o cookie só por esta falha, tente testar novamente."});
  }
}
async function obterOAuthAsync(u){let remoto=null;try{remoto=await carregarRemoto(u);}catch(e){}const c=remoto||obter(u);return c.mlOauth||"";} async function salvarOAuthAsync(u,cifrado){let atual=null;if(supabaseConfig())atual=await carregarRemoto(u);atual=atual||obter(u);const cred=Object.assign({},atual,{mlOauth:String(cifrado||"")});cred.atualizadoEm=new Date().toISOString();const pacote=cifrarObjeto(cred,cred.atualizadoEm);gravarArquivo(u,pacote);cache.set(idSeguro(u),cred);if(supabaseConfig())await salvarRemoto(u,pacote);return statusDe(cred,{atualizadoEm:cred.atualizadoEm,persistencia:supabaseConfig()?"supabase":"arquivo"});} function registrarRotas(app,deps){const sessao=deps&&deps.sessaoValida;const usuarioDe=deps&&deps.usuarioDaSessao;function auth(req,res,next){if(sessao&&sessao(req)===false)return res.status(401).json({ok:false,erro:"Nao autenticado. Faca login novamente."});req.usuarioPainel=usuarioDe?usuarioDe(req):req.usuarioPainel;if(!idSeguro(req.usuarioPainel))return res.status(401).json({ok:false,erro:"Usuario nao identificado na sessao. Faca login novamente."});next();}app.get("/api/minhas-credenciais",auth,async function(req,res){try{res.json({ok:true,status:await statusAsync(req.usuarioPainel)});}catch(e){res.status(500).json({ok:false,erro:"Nao foi possivel carregar suas credenciais salvas."});}});app.post("/api/minhas-credenciais",auth,async function(req,res){try{const st=await salvarAsync(req.usuarioPainel,req.body||{});res.json({ok:true,mensagem:"Credenciais salvas com sucesso",status:st});}catch(e){res.status(400).json({ok:false,erro:e.message||"Nao foi possivel salvar as credenciais. Confira os dados e tente novamente."});}});app.post("/api/minhas-credenciais/testar-ml",auth,async function(req,res){try{res.json(Object.assign({ok:true},await testarCookieML(req.usuarioPainel)));}catch(e){res.status(500).json({ok:false,erro:"Nao foi possivel testar a sessao do Mercado Livre."});}});}
module.exports={obterOAuthAsync:obterOAuthAsync,salvarOAuthAsync:salvarOAuthAsync,normalizarCookieMl:normalizarCookieMl,salvar:salvar,salvarAsync:salvarAsync,status:status,statusAsync:statusAsync,obterAsync:obterAsync,obter:obter,linkAmazon:linkAmazon,registrarRotas:registrarRotas,extrairEtiquetaML:extrairEtiquetaML,extrairTagAmazon:extrairTagAmazon,mascarar:mascarar,testarCookieML:testarCookieML};
