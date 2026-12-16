"use strict";
// Teste da WHATSAPP_SESSION_KEY. Valores falsos; nada de segredo real e
// nenhuma mensagem e enviada. Rode: node testeChaveSessao.js
const assert = require("assert");
const crypto = require("crypto");
const { chaveDeEnv, criptografar, descriptografar } = require("./sessaoCriptografada");
const chave = (v) => chaveDeEnv({ WHATSAPP_SESSION_KEY: v });

// Formato que o Render gera: base64 de 256 bits (44 caracteres, com =).
// Exemplo publico da documentacao do Render, nao e segredo de ninguem.
const exemploRender = "B0jrphAPOY7pg92AN0c9MN4yecczLMdwnx4OkA1KFUk=";
assert.strictEqual(chave(exemploRender).length, 32);
assert.ok(chave(exemploRender).equals(Buffer.from(exemploRender, "base64")));
assert.ok(chave("  " + exemploRender + "  ").equals(chave(exemploRender)));
assert.ok(chave(String.fromCharCode(34) + exemploRender + String.fromCharCode(34)).equals(chave(exemploRender)));
assert.ok(chave(exemploRender.replace(/=+$/, "")).equals(chave(exemploRender)));

// Formatos antigos continuam com a mesma chave (sessao ja criptografada).
const bytes32 = crypto.createHash("sha256").update("valor-de-teste").digest();
assert.ok(chave(bytes32.toString("hex")).equals(bytes32));
assert.ok(chave(bytes32.toString("base64")).equals(bytes32));
assert.ok(chave(bytes32.toString("base64url")).equals(bytes32));

// Segredo gerado mais longo: deriva 32 bytes com HKDF, sem truncar,
// de forma deterministica e diferente para segredos diferentes.
for (const n of [48, 64]) {
  const longo = Buffer.alloc(n, 7).toString("base64");
  assert.strictEqual(chave(longo).length, 32);
  assert.ok(chave(longo).equals(chave(longo)));
  assert.ok(!chave(longo).equals(Buffer.alloc(n, 7).subarray(0, 32)));
}
assert.ok(!chave(Buffer.alloc(48, 7).toString("base64")).equals(chave(Buffer.alloc(48, 8).toString("base64"))));
const textoLongo = "segredo-gerado-de-teste-com-mais-de-32-caracteres!";
assert.strictEqual(chave(textoLongo).length, 32);
assert.ok(chave(textoLongo).equals(chave(textoLongo)));

// Curto continua recusado, sem vazar o valor na mensagem. Vazio = null.
assert.strictEqual(chave(""), null);
assert.throws(() => chave("curta-demais"), (e) => !e.message.includes("curta-demais"));

// Ida e volta da criptografia da sessao com a chave do formato Render.
const pacote = criptografar("sessao-de-teste", chave(exemploRender));
assert.strictEqual(descriptografar(pacote, chave(exemploRender)), "sessao-de-teste");

console.log("testeChaveSessao: OK (Render base64, hex, base64url, longo via HKDF, curto recusado)");
