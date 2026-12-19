const fs=require('fs');const path=require('path');const crypto=require('crypto');
const {usuarioId}=require('./separacaoUsuario');
const DIR=process.env.CREDENCIAIS_DIR||path.join(__dirname,'.credenciais-usuario');
function chave(){return crypto.createHash('sha256').update(process.env.CREDENCIAIS_CHAVE||'affiliatesync-local').digest();}
function cifrar(v){const iv=crypto.randomBytes(12);const c=crypto.createCipheriv('aes-256-gcm',chave(),iv);const e=Buffer.concat([c.update(String(v),'utf8'),c.final()]);return [iv.toString('base64'),c.getAuthTag().toString('base64'),e.toString('base64')].join('.');}
function decifrar(v){try{const p=String(v).split('.');const d=crypto.createDecipheriv('aes-256-gcm',chave(),Buffer.from(p[0],'base64'));d.setAuthTag(Buffer.from(p[1],'base64'));return Buffer.concat([d.update(Buffer.from(p[2],'base64')),d.final()]).toString('utf8');}catch(e){return '';}}
function arquivo(u){return path.join(DIR,usuarioId(u)+'.json');}
function ler(u){try{return JSON.parse(fs.readFileSync(arquivo(u),'utf8'));}catch(e){return {};}}
function salvar(u,dados){const novo=Object.assign({},ler(u));['mlEtiqueta','mlCookie','amazonTag'].forEach(k=>{if(dados[k])novo[k]=cifrar(dados[k]);});novo.atualizadoEm=new Date().toISOString();fs.mkdirSync(DIR,{recursive:true});fs.writeFileSync(arquivo(u),JSON.stringify(novo,null,2));return status(u);}
function status(u){const c=ler(u);return {mlEtiqueta:Boolean(c.mlEtiqueta),mlCookie:Boolean(c.mlCookie),amazonTag:Boolean(c.amazonTag),atualizadoEm:c.atualizadoEm||null};}
function obter(u,k){const c=ler(u);return c[k]?decifrar(c[k]):'';}
function linkAmazon(u,url){const tag=obter(u,'amazonTag');if(tag===''||String(url).includes('tag='))return url;return url+(String(url).includes('?')?'&':'?')+'tag='+encodeURIComponent(tag);}
function registrarRotas(app,deps){const sessao=deps&&deps.sessaoValida;const usuarioDe=deps&&deps.usuarioDaSessao;function auth(req,res,next){if(sessao&&sessao(req)===false)return res.status(401).json({ok:false});req.usuarioPainel=usuarioDe?usuarioDe(req):{id:req.headers['x-usuario-id']||'lucas-barbara'};next();}app.get('/api/minhas-credenciais',auth,(req,res)=>res.json({ok:true,status:status(req.usuarioPainel)}));app.post('/api/minhas-credenciais',auth,(req,res)=>res.json({ok:true,status:salvar(req.usuarioPainel,req.body||{})}));}
module.exports={salvar,status,obter,linkAmazon,registrarRotas};
