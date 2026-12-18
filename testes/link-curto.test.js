"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const linkCurto = require("../linkCurto");
const ofertaPreview = require("../ofertaPreview");

const dados = {
  titulo: "Fone Bluetooth - R$ 11,49",
  descricao: "Oferta Shopee",
  link: "https://s.shopee.com.br/abc123?afiliado=teste",
  imagem: "https://down-br.img.susercontent.com/file/fone.jpg",
};

test("id curto tem 8 caracteres base62", () => {
  assert.match(linkCurto.gerarIdCurto(), /^[A-Za-z0-9]{8}$/);
  assert.equal(linkCurto.idValido("AbC12345"), true);
  assert.equal(linkCurto.idValido("curto"), false);
});

test("criarUrlCurta gera /o/:id curto sem token", async () => {
  const url = await linkCurto.criarUrlCurta("https://affiliatesync.onrender.com", dados, { env: {} });
  assert.match(url, /^https:\/\/affiliatesync\.onrender\.com\/o\/[A-Za-z0-9]{8}$/);
  assert.ok(url.length < 60);
  const id = url.split("/o/")[1];
  assert.deepEqual(await linkCurto.buscarLinkCurto(id, { env: {} }), ofertaPreview.validarDados(dados));
});

test("substituirUrlTokenPorCurta troca token gigante por link curto", async () => {
  const token = ofertaPreview.codificar(dados);
  const payload = { text: `Confira https://affiliatesync.onrender.com/oferta/${token} agora` };
  const resultado = await linkCurto.substituirUrlTokenPorCurta(payload, "https://affiliatesync.onrender.com", { env: {} });
  assert.match(resultado.text, /\/o\/[A-Za-z0-9]{8} agora$/);
  assert.doesNotMatch(resultado.text, /\/oferta\//);
  assert.ok(resultado.urlPreview.length < 60);
});

test("salvar no Supabase usa links_curtos", async () => {
  const chamadas = [];
  const fetchImpl = async (url, opcoes) => {
    chamadas.push({ url, opcoes });
    return { ok: true, status: 201, json: async () => [] };
  };
  const env = { SUPABASE_URL: "https://exemplo.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "segredo" };
  const salvo = await linkCurto.salvarLinkCurto(dados, { env, fetchImpl, id: "Teste123" });
  assert.equal(salvo.supabase, "ok");
  assert.match(chamadas[0].url, /\/rest\/v1\/links_curtos/);
  assert.equal(JSON.parse(chamadas[0].opcoes.body).dados.link, dados.link);
});

test("crawler recebe OG e humano recebe redirect", () => {
  assert.equal(linkCurto.decidirResposta({ userAgent: "facebookexternalhit/1.1" }), "og");
  assert.equal(linkCurto.decidirResposta({ userAgent: "WhatsApp/2.0" }), "og");
  assert.equal(linkCurto.decidirResposta({ userAgent: "" }), "og");
  assert.equal(linkCurto.decidirResposta({ userAgent: "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36" }), "redirect");
  assert.equal(linkCurto.decidirResposta({ userAgent: "Mozilla/5.0 Chrome/120", query: { preview: "1" } }), "og");
});

test("dependencias do preview HQ do Baileys estao instaladas", () => {
  const pkg = require("../package.json");
  assert.ok(pkg.dependencies["link-preview-js"]);
  assert.ok(pkg.dependencies.sharp);
  assert.doesNotThrow(() => require.resolve("link-preview-js"));
  assert.doesNotThrow(() => require.resolve("sharp"));
});

test("OG do link curto nao tem meta refresh nem script de redirect", () => {
  const html = ofertaPreview.htmlPreviewOferta(dados, "https://affiliatesync.onrender.com/o/AbC12345", { semRedirect: true });
  assert.match(html, /property="og:image"/);
  assert.doesNotMatch(html, /http-equiv="refresh"/i);
  assert.doesNotMatch(html, /window\.location\.replace/);
});
