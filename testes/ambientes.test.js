/* Trava de separacao celular/tablet/notebook. Rodar: node testes/ambientes.test.js */
const fs=require('fs'); const assert=require('assert');
const esperado={
 'public/css/celular.css':'@media (max-width: 640px)',
 'public/css/tablet.css':'@media (min-width: 641px) and (max-width: 1180px), (min-width: 1181px) and (max-width: 1366px) and (pointer: coarse)',
 'public/css/notebook.css':'@media (min-width: 1181px) and (pointer: fine), (min-width: 1367px)'
};
for(const [arquivo,media] of Object.entries(esperado)){
 const css=fs.readFileSync(arquivo,'utf8');
 const semComentarios=css.replace(/\/\*[\s\S]*?\*\//g,'').trim();
 assert(semComentarios.startsWith(media+' {'), arquivo+': regra fora da faixa exclusiva');
 assert(semComentarios.endsWith('}'), arquivo+': fechamento');
 assert.strictEqual((css.match(/{/g)||[]).length,(css.match(/}/g)||[]).length,arquivo+': chaves');
}
const index=fs.readFileSync('public/index.html','utf8');
for(const href of ['/css/celular.css','/css/tablet.css','/css/notebook.css','/js/ambientes.js']) assert(index.includes(href),'index sem '+href);
const celular=fs.readFileSync('public/css/celular.css','utf8');
for(const trecho of ['#navCelular','#topoDireita','.search-bar','grid-template-columns: repeat(5']) assert(celular.includes(trecho),'celular sem '+trecho);
assert(fs.readFileSync('public/css/tablet.css','utf8').includes('APROVADO E TRAVADO'),'tablet sem trava');
console.log('ambientes: ok - celular, tablet e notebook isolados');
