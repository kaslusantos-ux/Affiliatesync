const test=require('node:test');const assert=require('node:assert');const fs=require('node:fs');
const js=fs.readFileSync('public/js/app/operacao.js','utf8');
test('garimpo fluxo ofertas lotes do prototipo',()=>{assert.match(js,/Descobrir/);assert.match(js,/Na fila · Ofertas salvas/);assert.match(js,/Adicionar à fila/);assert.match(js,/Revisar em Lotes/);assert.match(js,/Enviar individual aprovada/);});
