"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { normalizarUrlSupabase } = require("../supabaseUrl");
const lote = require("../loteEstado");
const historico = require("../supabaseHistorico");

const BASE = "https://exemplo.supabase.co";

test("aceita SUPABASE_URL sem o sufixo da API", () => {
    assert.equal(normalizarUrlSupabase(BASE), BASE);
    assert.equal(normalizarUrlSupabase(BASE + "/"), BASE);
    assert.equal(normalizarUrlSupabase("  " + BASE + "//  "), BASE);
});

test("aceita SUPABASE_URL com o sufixo /rest/v1", () => {
    assert.equal(normalizarUrlSupabase(BASE + "/rest/v1"), BASE);
    assert.equal(normalizarUrlSupabase(BASE + "/rest/v1/"), BASE);
    assert.equal(normalizarUrlSupabase("  " + BASE + "/rest/v1//  "), BASE);
});

test("valor vazio continua vazio", () => {
    assert.equal(normalizarUrlSupabase(""), "");
    assert.equal(normalizarUrlSupabase(undefined), "");
});

test("lote e historico normalizam a base da configuracao", () => {
    const env = { SUPABASE_URL: BASE + "/rest/v1/", SUPABASE_SERVICE_ROLE_KEY: "chave-de-teste" };
    assert.equal(lote.configuracao(env).url, BASE);
    assert.equal(historico.configuracao(env).url, BASE);
    assert.equal(lote.configuracao(env).configurado, true);
});

test("salvar a configuracao do lote monta um unico /rest/v1", async () => {
    const chamadas = [];
    const fetchSimulado = async (url, opcoes) => {
        chamadas.push({ url, opcoes });
        return { ok: true, status: 200, text: async () => "[]" };
    };
    for (const sufixo of ["", "/", "/rest/v1", "/rest/v1/"]) {
        const repo = lote.criarRepositorioSupabase({
            env: { SUPABASE_URL: BASE + sufixo, SUPABASE_SERVICE_ROLE_KEY: "chave-de-teste" },
            fetch: fetchSimulado,
        });
        await repo.salvarConfig({ quantidade: 1 });
    }
    assert.deepEqual(
        chamadas.map((c) => c.url),
        Array(4).fill(BASE + "/rest/v1/lote_estado")
    );
    assert.ok(chamadas.every((c) => c.opcoes.method === "POST"));
  // Sessao do WhatsApp: o mesmo sufixo /rest/v1 nao pode duplicar o caminho
  // (PGRST125), senao a leitura da sessao falha e o QR nao gera.
  const { criarRepositorioSessao } = require("../sessaoCriptografada");
  const urlsSessao = [];
  const repoSessao = criarRepositorioSessao({
    env: { SUPABASE_URL: "https://projeto.supabase.co/rest/v1/", SUPABASE_SERVICE_ROLE_KEY: "chave-de-teste" },
    fetch: async (url) => { urlsSessao.push(String(url)); return { ok: true, status: 200, text: async () => "[]" }; },
  });
  await repoSessao.carregarPacote();
  assert.deepStrictEqual(urlsSessao, ["https://projeto.supabase.co/rest/v1/whatsapp_sessao?id=eq.principal&select=pacote"]);

});
