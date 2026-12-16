"use strict";
// Item 2: prova com sessao SIMULADA. Nenhum numero conectado,
// nenhum envio. A chave do teste e gerada aqui e nunca impressa.
const assert = require("node:assert");
const crypto = require("node:crypto");
const { criarAuthStateCriptografado } = require("../sessaoCriptografada");

function criarBancoFalso() {
  const banco = { pacote: null };
  async function fetchFalso(url, opcoes) {
    const responder = (dados) => ({ ok: true, status: 200, text: async () => JSON.stringify(dados) });
    if (opcoes.method === "POST") { banco.pacote = JSON.parse(opcoes.body).pacote; return responder([]); }
    if (opcoes.method === "DELETE") { banco.pacote = null; return responder([]); }
    return responder(banco.pacote ? [{ pacote: banco.pacote }] : []);
  }
  return { banco, fetchFalso };
}

(async () => {
  const { banco, fetchFalso } = criarBancoFalso();
  const chaveTeste = crypto.randomBytes(32).toString("base64");
  const env = { SUPABASE_URL: "https://exemplo.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "chave-api-teste", WHATSAPP_SESSION_KEY: chaveTeste };
  const marcador = "SEGREDO-SIMULADO-NAO-PODE-APARECER";

  const primeira = await criarAuthStateCriptografado({ env, fetch: fetchFalso });
  assert.strictEqual(primeira.restaurada, false);
  primeira.state.creds.me = { id: "5500000000000@s.whatsapp.net", name: marcador };
  await primeira.state.keys.set({ "pre-key": { "1": { keyPair: { public: Buffer.from([1, 2, 3]), private: Buffer.from([4, 5, 6]) } } } });
  await primeira.saveCreds();
  await primeira.aguardarPersistencia();

  const guardado = JSON.stringify(banco.pacote);
  assert.ok(banco.pacote && banco.pacote.algoritmo === "aes-256-gcm");
  assert.ok(!guardado.includes(marcador), "texto puro vazou para o banco");
  assert.ok(!guardado.includes(chaveTeste), "chave vazou para o banco");
  console.log("gravado criptografado: algoritmo=" + banco.pacote.algoritmo + " texto-puro-no-banco=nao chave-no-banco=nao");

  // Reinicio: nova instancia sobre o mesmo banco falso.
  const segunda = await criarAuthStateCriptografado({ env, fetch: fetchFalso });
  assert.strictEqual(segunda.restaurada, true);
  assert.strictEqual(segunda.state.creds.me.name, marcador);
  const chaves = await segunda.state.keys.get("pre-key", ["1"]);
  assert.deepStrictEqual(Array.from(chaves["1"].keyPair.private), [4, 5, 6]);
  console.log("apos reinicio simulado: sessao restaurada, creds e chaves conferem");

  const envErrado = Object.assign({}, env, { WHATSAPP_SESSION_KEY: crypto.randomBytes(32).toString("base64") });
  await assert.rejects(criarAuthStateCriptografado({ env: envErrado, fetch: fetchFalso }));
  console.log("chave errada: restauracao recusada");
  console.log("OK item2-sessao-criptografada: gravar, reiniciar e restaurar");
})().catch((erro) => { console.error(erro); process.exit(1); });
