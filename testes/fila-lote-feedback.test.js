const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');
const operacao=fs.readFileSync('public/js/app/operacao.js','utf8');
const css=fs.readFileSync('public/css/prototipo.css','utf8');
test('preco revisado antes de aprovar com mensagem final integral',()=>{
  assert.match(operacao,/previsualizar-oferta/);
  assert.match(operacao,/Mensagem final completa/);
  assert.match(operacao,/Confira antes de aprovar/);
});
test('painel claro selecionadas aprovadas limite e restantes',()=>{
  assert.match(operacao,/selecionada\(s\)/);
  assert.match(operacao,/Restantes hoje/);
  assert.match(operacao,/limite diário atingido/);
});
test('sucesso so apos envio confirmado pelo servidor',()=>{
  assert.match(operacao,/enviada\(s\) confirmada\(s\)/);
  assert.match(operacao,/Nada foi enviado/);
});
test('destino recolhivel e busca loja abaixo do link',()=>{
  assert.ok(operacao.indexOf('Buscar pelo link') < operacao.indexOf('Buscar pela loja'));
  assert.match(operacao,/destino-abrir/);
  assert.match(css,/@media\(max-width:760px\)/);
});
