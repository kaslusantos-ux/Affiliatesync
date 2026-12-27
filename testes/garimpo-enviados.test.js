"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const GarimpoEnviados = require("../public/js/garimpo-enviados");
function storageFake() { const m = {}; return { getItem: (k) => m[k] || null, setItem: (k, v) => { m[k] = v; } }; }
function produto(i) { return { itemId: String(i), shopId: "9", productName: "Produto " + i, offerLink: "https://s.shopee.com.br/produto" + i, imageUrl: "https://img/" + i, price: i }; }
test("antes repetia, depois pula enviados e salva links para repetir", () => {
  const storage = storageFake();
  const vinte = Array.from({ length: 20 }, (_, i) => produto(i + 1));
  GarimpoEnviados.marcarEnviados([produto(1), produto(2), produto(3)], storage, "2026-12-15T00:00:00.000Z");
  const filtro = GarimpoEnviados.filtrarNovos(vinte, GarimpoEnviados.ler(storage));
  assert.equal(filtro.pulados.length, 3);
  assert.equal(filtro.novos.length, 17);
  assert.deepEqual(filtro.novos.map((p) => p.itemId).slice(0, 3), ["4", "5", "6"]);
  const salvos = GarimpoEnviados.ler(storage);
  assert.equal(salvos.length, 3);
  assert.equal(salvos[0].status, "enviado");
  assert.match(salvos[0].url, /shopee/);
});
test("garimpo pede 20 e nao inventa recentes na Shopee", () => {
  const html = fs.readFileSync("public/index.html", "utf8") + fs.readFileSync("public/js/app/operacao.js", "utf8");
  const api = fs.readFileSync("shopeeApi.js", "utf8");
  const servidor = fs.readFileSync("server.js", "utf8");
  assert.match(html, /&limit=20/);
  assert.match(html, /garimpo-enviados\.js/);
  assert.match(html, /filtrarNovos|GarimpoEnviados/);
  assert.match(api, /limit = 20/);
  assert.match(servidor, /lerInteiro\(.limit., 20\)/);
  assert.match(api, /sem ordenação por mais recentes/);
  assert.match(api, /sortType = 2/);
});
