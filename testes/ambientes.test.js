/* OS-001D integral: responsividade unica do prototipo aprovado. */
const fs=require('fs'); const assert=require('assert');
const css=fs.readFileSync('public/css/prototipo.css','utf8');
const index=fs.readFileSync('public/index.html','utf8');
assert(index.includes('/css/prototipo.css'),'index sem CSS do prototipo');
for(const trecho of ['grid-template-columns:244px','@media(max-width:1150px)','@media(max-width:760px)','.bottom','overflow-x:hidden','safe-area-inset-bottom']) assert(css.includes(trecho),'prototipo sem '+trecho);
for(const legado of ['celular.css','tablet.css','notebook.css','os001d.css','os001d-interface.js','ambientes.js']) assert(!index.includes(legado),'index ainda carrega legado '+legado);
console.log('ambientes: ok - prototipo responsivo desktop/tablet/celular');
