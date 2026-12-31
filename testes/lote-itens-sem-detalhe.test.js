// Regressao: banco antigo sem a coluna detalhe em lote_itens bloqueava o QR
// ja na inicializacao (marcarDuvidosas). O repositorio deve gravar o status
// sem o campo opcional ausente, sem esconder outros erros.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { criarRepositorioSupabase } = require("../loteEstado");

function resposta(status, corpo) {
  return { ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(corpo) };
}
function erroColuna(coluna) {
  return resposta(400, {
    code: "PGRST204",
    message: "Could not find the '" + coluna + "' column of 'lote_itens' in the schema cache",
  });
}

async function main() {
  const chamadas = [];
  const fetchFalso = async (url, opcoes) => {
    const corpo = opcoes && opcoes.body ? JSON.parse(opcoes.body) : null;
    chamadas.push({ url: String(url), metodo: opcoes && opcoes.method, corpo });
    if (String(url).includes("lote_contador_diario")) return resposta(200, [{ dia: "2026-12-16", total: 7 }]);
    if (corpo && "detalhe" in corpo) return erroColuna("detalhe");
    if (corpo && "enviado_em" in corpo) return erroColuna("enviado_em");
    return resposta(200, [{ id: "item-1" }]);
  };
  const repo = criarRepositorioSupabase({
    env: { SUPABASE_URL: "https://exemplo.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "chave-de-teste" },
    fetch: fetchFalso,
  });

  // 1) O passo que bloqueava o QR: marcar duvidosas sem a coluna detalhe.
  const duvidosas = await repo.marcarDuvidosas({ ids: ['item-1'] });
  assert.strictEqual(duvidosas, 1);
  const ultimaDuvidosa = chamadas[chamadas.length - 1];
  assert.strictEqual(ultimaDuvidosa.corpo.status, "duvidosa");
  assert.ok(!("detalhe" in ultimaDuvidosa.corpo), "retry nao pode mandar detalhe");

  // 2) atualizarItem descarta detalhe e enviado_em ausentes, mantem status.
  await repo.atualizarItem("item-1", "enviada", "ok");
  const ultimaAtualizacao = chamadas[chamadas.length - 1];
  assert.strictEqual(ultimaAtualizacao.corpo.status, "enviada");
  assert.ok(!("detalhe" in ultimaAtualizacao.corpo));
  assert.ok(!("enviado_em" in ultimaAtualizacao.corpo));

  // 3) Contador antigo usa a coluna total (nao enviados) e nao trava.
  assert.strictEqual(await repo.contador("2026-12-16"), 7);

  // 4) Erro que nao e coluna ausente continua aparecendo.
  const repoChaveRuim = criarRepositorioSupabase({
    env: { SUPABASE_URL: "https://exemplo.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "chave-de-teste" },
    fetch: async () => resposta(401, { code: "401", message: "Invalid API key" }),
  });
  await assert.rejects(() => repoChaveRuim.marcarDuvidosas({ ids: ['item-1'] }), /401|Invalid API key|chave/i);

  // 5) O schema traz a migracao para bancos ja criados.
  const schema = fs.readFileSync(path.join(__dirname, "..", "supabase", "schema.sql"), "utf8");
  assert.ok(schema.includes("alter table public.lote_itens add column if not exists detalhe text;"));
  assert.ok(schema.includes("alter table public.lote_itens add column if not exists enviado_em timestamptz;"));

  console.log("lote-itens-sem-detalhe: OK");
}
main().catch((erro) => { console.error(erro); process.exit(1); });
