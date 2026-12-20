/* Respiro mobile Configuracoes (20/12/2026): trava o espacamento de
   Meu WhatsApp / credenciais / Meus Links / caixa de grupos / cards do
   lote SOMENTE no celular, sem alcancar tablet nem notebook. */
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const celular = fs.readFileSync("public/css/celular.css", "utf8");
const tablet = fs.readFileSync("public/css/tablet.css", "utf8");
const notebook = fs.readFileSync("public/css/notebook.css", "utf8");

test("celular: respiro em Meu WhatsApp, credenciais e Links", () => {
  for (const trecho of [
    "#meu-whatsapp,#credenciais-links{margin:24px 0!important}",
    "#meu-whatsapp .mw-acoes{display:flex!important;flex-wrap:wrap!important;gap:12px!important;margin:16px 0!important}",
    "#credenciais-links>button{margin:4px 12px 12px 0!important",
    "#credenciais-links>label.campo{display:grid!important;gap:8px!important;margin:0 0 16px!important}",
    ".main-content button+h2,.main-content button+h3{margin-top:24px!important}",
  ]) assert(celular.includes(trecho), "celular sem: " + trecho);
});

test("celular: respiro na caixa de varios grupos e nos cards do lote", () => {
  for (const trecho of [
    "#meu-whatsapp .mw-caixa{margin-top:20px!important;padding:16px!important}",
    "#meu-whatsapp .mw-lista{gap:12px!important}",
    "#meu-whatsapp .mw-grupo{padding:14px!important;gap:12px!important}",
    '#painel-lote-topo .lote-grid{gap:10px!important}',
    '#painel-lote-topo .lote-card{padding:12px!important}',
  ]) assert(celular.includes(trecho), "celular sem: " + trecho);
});

test("tablet e notebook intactos: sem regras dessas secoes", () => {
  for (const [nome, css] of [["tablet", tablet], ["notebook", notebook]]) {
    for (const id of ["#meu-whatsapp", "#credenciais-links", "#painel-lote-topo"])
      assert(!css.includes(id), nome + " nao pode ter " + id);
  }
});
