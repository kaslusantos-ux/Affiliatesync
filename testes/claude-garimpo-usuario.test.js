const assert=require('assert');const g=require('../garimpoPlataformas');
(async()=>{let cap;const cred={obterAsync:async(u,k)=>k==='amazonTag'?null:'x-'+u};
await g.buscar('mercadolivre','fone','mariana',{cred,buscarMl:async(t,n,o)=>{cap=o;return[]}});
assert.strictEqual(cap.oauthUsuario,'mariana','consulta secundaria deve usar mariana');
const fs=require('fs');const src=fs.readFileSync(__dirname+'/../garimpoPlataformas.js','utf8');
assert.ok(!src.includes("req.usuario||req.user||'lucas-barbara'"),'sem fallback lucas-barbara na rota');
console.log('garimpo usuario ok');})().catch(e=>{console.error(e);process.exit(1)});
