const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const html = fs.readFileSync(path.join(__dirname, "..", "public", "index.html"), "utf8");

test("etapa 1: sem confirmacao AUTOMATICAMENTE pelo modelo nao oficial", () => {
  assert.ok(!html.includes("AUTOMATICAMENTE pelo modelo não oficial"));
});

test("etapa 1: resposta bloqueada sem resultados nao quebra em forEach", () => {
  const guarda = html.indexOf("Array.isArray(dados.resultados)");
  const forEach = html.indexOf("dados.resultados.forEach");
  assert.ok(guarda > -1);
  assert.ok(forEach > guarda);
  assert.ok(html.includes("O envio automático ainda está bloqueado por segurança, então nada foi enviado. As ofertas continuam na fila."));
});

test("etapa 1: erro do lote nao mostra mensagem tecnica", () => {
  assert.ok(!html.includes("escaparLote(e.message)"));
  assert.ok(html.includes("Não consegui concluir agora e nada foi enviado."));
  assert.ok(html.includes("Não consegui falar com o servidor agora."));
});
