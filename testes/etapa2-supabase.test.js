const test = require("node:test");
const assert = require("node:assert/strict");
const historico = require("../supabaseHistorico");

test("etapa 2: sem variáveis, Supabase fica desligado e não chama rede", async () => {
  let chamou = false;
  const r = await historico.registrar({ tipo: "prova_reinicio" }, { env: {}, fetch: async () => { chamou = true; } });
  assert.equal(r.configurado, false);
  assert.equal(chamou, false);
  assert.deepEqual(historico.status({}), { configurado: false, tabela: "historico_eventos" });
});

test("etapa 2: com variáveis no servidor, grava histórico pela REST", async () => {
  const chamadas = [];
  const fetchFake = async (url, opcoes) => {
    chamadas.push({ url, opcoes });
    return { ok: true, status: 201, text: async () => JSON.stringify([{ id: "1", tipo: "prova_reinicio" }]) };
  };
  const env = { SUPABASE_URL: "https://exemplo.supabase.co/", SUPABASE_SERVICE_ROLE_KEY: "chave-de-teste" };
  const r = await historico.registrar({ tipo: "prova_reinicio", status: "gravado", detalhe: { marcador: "etapa2-teste" } }, { env, fetch: fetchFake });
  assert.equal(r.ok, true);
  assert.equal(chamadas[0].url, "https://exemplo.supabase.co/rest/v1/historico_eventos");
  assert.equal(chamadas[0].opcoes.method, "POST");
  assert.equal(JSON.parse(chamadas[0].opcoes.body).detalhe.marcador, "etapa2-teste");
});

test("etapa 2: conferir marcador depois do reinício lê do Supabase", async () => {
  const fetchFake = async (url) => ({ ok: true, status: 200, text: async () => JSON.stringify([{ id: "1", criado_em: "2026-12-15T12:00:00Z", detalhe: { marcador: "etapa2-teste" } }]) });
  const env = { SUPABASE_URL: "https://exemplo.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "chave-de-teste" };
  const r = await historico.buscarPorMarcador("etapa2-teste", { env, fetch: fetchFake });
  assert.equal(r.dados.length, 1);
  assert.equal(r.dados[0].detalhe.marcador, "etapa2-teste");
});
