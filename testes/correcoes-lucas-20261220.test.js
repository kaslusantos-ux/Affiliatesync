const test=require("node:test");const assert=require("node:assert");const fs=require("fs");
test("correcoes Lucas 2026-12-20",()=>{
const idx=fs.readFileSync("public/index.html","utf8");const lote=fs.readFileSync("public/js/lote-status.js","utf8");const wa=fs.readFileSync("public/js/whatsapp-usuario.js","utf8");
assert.match(lote,/position:static;top:auto/);assert.doesNotMatch(lote,/position:sticky/);assert.match(lote,/__paginaAtual!=="lotes"/);
assert.match(idx,/pagina===.configuracoes./);assert.match(idx,/lucas-mobile-20261220/);
assert.match(wa,/meu-whatsapp-lotes/);assert.match(wa,/mw-caixa.*remove|remove.*mw-caixa/s);assert.match(wa,/filaAprovadasLer/);assert.match(wa,/whatsappAutoDestino/);assert.match(wa,/btn-oficial-grande\" id=\"wa-grupos/);
assert.doesNotMatch(wa,/WhatsApp pode bloquear/);});
