const test=require("node:test");const assert=require("node:assert");const fs=require("fs");
test("correcoes Lucas 2026-12-20 na interface integral",()=>{
const core=fs.readFileSync("public/js/app/core.js","utf8");
const operacao=fs.readFileSync("public/js/app/operacao.js","utf8");
const config=fs.readFileSync("public/js/app/configuracoes.js","utf8");
const css=fs.readFileSync("public/css/prototipo.css","utf8");
assert.match(core,/Descontinhos da Babi/);
assert.match(operacao,/Grupo de destino/);
assert.match(operacao,/Um único destino por lote/);
assert.match(config,/Meu WhatsApp/);
assert.match(config,/aceite: true/);
assert.match(css,/@media\(max-width:760px\)/);
});
