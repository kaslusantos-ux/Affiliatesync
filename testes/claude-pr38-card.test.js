const fs = require("fs");
const assert = require("assert");
const ml = require("../mercadolivreApi.js");
const precosCardMl = ml.__precosCardMlParaTeste;
assert.strictEqual(typeof precosCardMl, "function");
const titulo = "Fone de Ouvido Bluetooth Inova Clip-ear com Microfone e IPX5 Roxo - R$ 67,60";
const real = fs.readFileSync(__dirname + "/fixtures/fone-ml-card-real-limpo.html", "utf8");
// HTML real: De e Por do mesmo card
assert.deepStrictEqual(precosCardMl(real, titulo), { preco: 67.6, de: 145 });
// card sem De riscado: só Por
const semDe = real.replace(/<s\b[\s\S]{0,1500}?<\/s>/i, "");
assert.deepStrictEqual(precosCardMl(semDe, titulo), { preco: 67.6, de: 0 });
// outro produto antes na página não contamina
const outro = '<div class="poly-card"><a class="poly-component__title">Outro Produto</a><div class="poly-component__price"><s aria-label="Antes: 999 reais"></s><div class="poly-price__current"><span aria-label="Agora: 888 reais"></span></div></div></div>';
assert.deepStrictEqual(precosCardMl(outro + real, titulo), { preco: 67.6, de: 145 });
// card do link ausente: bloqueia, nunca preço de outro
assert.strictEqual(precosCardMl(outro, titulo), null);
console.log("pr38 card ok: real De145/Por67,60; semDe ok; outro-antes ok; ausente bloqueia");
