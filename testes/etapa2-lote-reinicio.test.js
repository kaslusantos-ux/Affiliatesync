"use strict";
// Etapa 2 item 1: reinicio no meio de lote simulado.
// Banco falso em memoria falando a REST do Supabase; nenhum numero
// conectado, nenhum envio real: enviar() e uma funcao falsa.
const assert = require("node:assert");
const { criarRepositorioSupabase, processarLote } = require("../loteEstado");

function criarBancoFalso() {
  const banco = { itens: {}, contador: {}, estado: null };
  async function fetchFalso(url, opcoes) {
    const caminho = url.split("/rest/v1/")[1];
    const [tabela, consulta] = caminho.split("?");
    const params = new URLSearchParams(consulta || "");
    const corpo = opcoes.body ? JSON.parse(opcoes.body) : null;
    const responder = (dados) => ({ ok: true, status: 200, text: async () => JSON.stringify(dados) });
    if (tabela === "lote_estado" && opcoes.method === "POST") { banco.estado = corpo; return responder([]); }
    if (tabela === "lote_estado") return responder(banco.estado ? [{ config: banco.estado.config }] : []);
    if (tabela === "lote_itens" && opcoes.method === "POST") {
      corpo.forEach((linha) => { if (!banco.itens[linha.id]) banco.itens[linha.id] = Object.assign({}, linha); });
      return responder([]);
    }
    if (tabela === "lote_itens" && opcoes.method === "GET") {
      if (params.get("status") === "eq.enviando") {
        return responder(Object.values(banco.itens).filter((i) => i.status === "enviando"));
      }
      const ids = params.get("id").replace("in.(", "").replace(")", "").split(",").map(decodeURIComponent);
      return responder(ids.filter((id) => banco.itens[id]).map((id) => banco.itens[id]));
    }
    if (tabela === "lote_itens" && opcoes.method === "PATCH") {
      const filtroStatus = params.get("status");
      const idBruto = params.get("id") || "";
      const idsFiltro = idBruto.indexOf("in.(") === 0
        ? idBruto.replace("in.(", "").replace(")", "").split(",").map(decodeURIComponent)
        : (idBruto ? [decodeURIComponent(idBruto.replace("eq.", ""))] : null);
      const afetados = [];
      Object.values(banco.itens).forEach((linha) => {
        if (idsFiltro && !idsFiltro.includes(linha.id)) return;
        if (filtroStatus === "eq.enviando" && linha.status !== "enviando") return;
        if (filtroStatus && filtroStatus.indexOf("in.(") === 0) {
          const permitidos = filtroStatus.replace("in.(", "").replace(")", "").split(",");
          if (!permitidos.includes(linha.status)) return;
        }
        Object.assign(linha, corpo);
        afetados.push(Object.assign({}, linha));
      });
      return responder(afetados);
    }
    if (tabela === "lote_contador_diario") {
      const dia = params.get("dia").replace("eq.", "");
      return responder(banco.contador[dia] ? [{ enviados: banco.contador[dia] }] : []);
    }
    if (tabela === "rpc/incrementar_contador_diario") {
      banco.contador[corpo.p_dia] = (banco.contador[corpo.p_dia] || 0) + 1;
      return responder(banco.contador[corpo.p_dia]);
    }
    throw new Error("rota falsa nao prevista: " + caminho);
  }
  return { banco, fetchFalso };
}

(async () => {
  const { banco, fetchFalso } = criarBancoFalso();
  const env = { SUPABASE_URL: "https://exemplo.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "chave-de-teste" };
  const itens = [1, 2, 3].map((n) => ({ id: "oferta-" + n, oferta: { titulo: "Oferta " + n } }));
  const enviados = [];
  let cairNoItem2 = true;
  const enviar = async (item) => {
    enviados.push(item.id);
    if (item.id === "oferta-2" && cairNoItem2) {
      cairNoItem2 = false;
      const erro = new Error("queda simulada do processo");
      erro.simularQueda = true;
      throw erro;
    }
  };

  // Primeira execucao: cai no meio, depois de reivindicar o item 2.
  const repo1 = criarRepositorioSupabase({ env, fetch: fetchFalso });
  await repo1.salvarConfig({ agendamento: { ativo: true, horarios: ["09:00", "18:00"], fuso: "America/Sao_Paulo" } });
  await assert.rejects(
    processarLote({ itens, repositorio: repo1, enviar, limiteDiario: 30, dia: "2026-12-15" }),
    /queda simulada/
  );
  assert.strictEqual(banco.itens["oferta-1"].status, "enviada");
  assert.strictEqual(banco.itens["oferta-2"].status, "enviando");
  assert.strictEqual(banco.itens["oferta-3"].status, "pendente");
  assert.strictEqual(banco.contador["2026-12-15"], 1); // contador so apos transporte confirmado/duvidoso
  console.log("antes do reinicio:", JSON.stringify(Object.values(banco.itens).map((i) => i.id + "=" + i.status)), "contador=1");

  // Reinicio: novo repositorio sobre o mesmo banco, como um processo novo.
  const repo2 = criarRepositorioSupabase({ env, fetch: fetchFalso });
  const recuperadas = await repo2.marcarDuvidosas({ ids: ['oferta-2'] });
  assert.strictEqual(recuperadas, 1);
  assert.strictEqual(banco.itens["oferta-2"].status, "duvidosa");
  const config = await repo2.carregarConfig();
  assert.deepStrictEqual(config.agendamento.horarios, ["09:00", "18:00"]);

  const saida = await processarLote({ itens, repositorio: repo2, enviar, limiteDiario: 30, dia: "2026-12-15" });
  assert.deepStrictEqual(enviados, ["oferta-1", "oferta-2", "oferta-3"], "nada reenviado");
  assert.strictEqual(saida.resultados[0].status, "enviada");
  assert.strictEqual(saida.resultados[0].pulada, true);
  assert.strictEqual(saida.resultados[1].status, "duvidosa");
  assert.strictEqual(saida.resultados[1].pulada, true);
  assert.strictEqual(saida.resultados[2].status, "enviada");
  assert.strictEqual(saida.contadorDiario, 2);
  assert.strictEqual(await repo2.contador("2026-12-15"), 2);
  console.log("depois do reinicio:", JSON.stringify(saida.resultados), "contador=3");
  console.log("OK etapa2-lote-reinicio: sem reenvio apos reinicio");
})().catch((erro) => { console.error(erro); process.exit(1); });
