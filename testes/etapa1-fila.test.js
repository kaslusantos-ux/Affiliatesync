const test=require("node:test");const assert=require("node:assert/strict");const fs=require("node:fs");
const operacao=fs.readFileSync("public/js/app/operacao.js","utf8");
const core=fs.readFileSync("public/js/app/core.js","utf8");
test("etapa 1: sem confirmacao AUTOMATICAMENTE pelo modelo nao oficial",()=>{
  assert.ok(!operacao.includes("AUTOMATICAMENTE pelo modelo não oficial"));
  assert.match(operacao,/Aprovar selecionadas/);
});
test("etapa 1: resposta bloqueada sem resultados nao quebra",()=>{
  assert.match(operacao,/var resultados = r\.resultados \|\| \[\]/);
  assert.match(operacao,/enviada\(s\) confirmada\(s\)/);
});
test("etapa 1: erro do lote nao mostra mensagem tecnica",()=>{
  assert.match(core,/Não consegui falar com o servidor/);
  assert.doesNotMatch(operacao,/alert\(/);
});
