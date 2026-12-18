const { erroSupabase } = require("./supabaseErro");
const { normalizarUrlSupabase } = require("./supabaseUrl");
"use strict";
// Etapa 2 item 1: estado do lote no Supabase.
// Config/agendamento, itens (pendente/enviando/enviada/duvidosa/erro/simulada)
// e contador diario vivem no Supabase, nao no disco efemero do Render.
// Regra anti-duplicado: item sai de pendente para enviando ANTES do envio,
// com PATCH condicional. Se o processo cair no meio, na volta o item vira
// duvidosa e nunca e reenviado automaticamente.

function configuracao(env) {
  const fonte = env || process.env;
  const url = normalizarUrlSupabase(fonte.SUPABASE_URL);
  const chave = String(fonte.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  return { url, chave, configurado: Boolean(url && chave) };
}

function diaSaoPaulo(agora) {
  const data = agora ? new Date(agora) : new Date();
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit"
  }).format(data);
}

// Bancos criados por uma versao antiga do schema podem nao ter as colunas
// opcionais detalhe/enviado_em em lote_itens (create table if not exists nao
// adiciona coluna em tabela que ja existe). Isso nao pode travar o QR:
// grava o essencial (status) e descarta so o campo opcional ausente.
// A migracao em supabase/schema.sql adiciona as colunas quando aplicada.
function colunaAusente(erro, coluna) {
  const msg = String((erro && erro.message) || erro || "");
  return (
    msg.includes("Could not find the '" + coluna + "' column") ||
    msg.includes("." + coluna + " does not exist") ||
    msg.includes('column "' + coluna + '"') ||
    (msg.includes("'" + coluna + "'") && msg.includes("schema cache"))
  );
}

function criarRepositorioSupabase(opcoes) {
  const opts = opcoes || {};
  const cfg = configuracao(opts.env);
  const fetchImpl = opts.fetch || globalThis.fetch;
  async function chamar(caminho, metodo, corpo, prefer) {
    if (!cfg.configurado) throw new Error("Supabase nao configurado");
    const resposta = await fetchImpl(cfg.url + "/rest/v1/" + caminho, {
      method: metodo || "GET",
      headers: {
        apikey: cfg.chave,
        Authorization: "Bearer " + cfg.chave,
        "Content-Type": "application/json",
        Prefer: prefer || "return=representation"
      },
      body: corpo === undefined ? undefined : JSON.stringify(corpo)
    });
    const texto = await resposta.text();
    let dados = null;
    try { dados = texto ? JSON.parse(texto) : null; } catch (e) { dados = texto; }
    if (!resposta.ok) {
      const detalhe = dados && dados.message ? dados.message : texto;
      throw erroSupabase({ contexto: "estado do lote", tabela: String(caminho).split(/[?/]/)[0], status: resposta.status, dados });
    }
    return dados;
  }
  // Repete a chamada removendo apenas colunas opcionais que o banco ainda
  // nao tem. Qualquer outro erro (chave, tabela, rede) continua aparecendo.
  async function chamarTolerante(rota, metodo, corpo, preferencia, opcionais) {
    let corpoAtual = corpo;
    for (;;) {
      try {
        return await chamar(rota, metodo, corpoAtual, preferencia);
      } catch (erro) {
        const ausentes = (opcionais || []).filter(
          (coluna) => corpoAtual && (Array.isArray(corpoAtual) ? corpoAtual.some((obj) => obj && coluna in obj) : coluna in corpoAtual) && colunaAusente(erro, coluna)
        );
        if (!ausentes.length) throw erro;
        corpoAtual = { ...corpoAtual };
        for (const coluna of ausentes) if (Array.isArray(corpoAtual)) corpoAtual.forEach((obj) => { if (obj) delete obj[coluna]; }); else delete corpoAtual[coluna];
      }
    }
  }

  return {
    fonte: "supabase",
    configurado: cfg.configurado,
    async carregarConfig() {
      const linhas = await chamar("lote_estado?id=eq.principal&select=config", "GET");
      return linhas && linhas[0] ? linhas[0].config : null;
    },
    async salvarConfig(config) {
      await chamar("lote_estado", "POST",
        { id: "principal", config, atualizado_em: new Date().toISOString() },
        "resolution=merge-duplicates,return=minimal");
    },
    async garantirItens(itens) {
      if (itens.length) {
        await chamarTolerante("lote_itens", "POST", itens.map((item, i) => ({
          id: item.id, posicao: i, oferta: item.oferta || {}, usuario: (item.oferta && item.oferta._usuario) || null, status: "pendente"
        })), "resolution=ignore-duplicates,return=minimal", ["usuario"]);
      }
      const ids = itens.map((item) => encodeURIComponent(item.id)).join(",");
      if (!ids) return [];
      return chamar("lote_itens?id=in.(" + ids + ")&select=id,status,posicao,oferta&order=posicao", "GET");
    },
    async reivindicar(id) {
      const linhas = await chamar(
        "lote_itens?id=eq." + encodeURIComponent(id) + "&status=in.(pendente,erro,simulada)",
        "PATCH", { status: "enviando", atualizado_em: new Date().toISOString() });
      return Boolean(linhas && linhas.length);
    },
    async atualizarItem(id, status, detalhe) {
      const campos = { status, detalhe: detalhe || null, atualizado_em: new Date().toISOString() };
      if (status === "enviada") campos.enviado_em = campos.atualizado_em;
      await chamarTolerante("lote_itens?id=eq." + encodeURIComponent(id), "PATCH", campos, "return=minimal", ["detalhe", "enviado_em"]);
    },
    async marcarDuvidosas() {
      const linhas = await chamarTolerante("lote_itens?status=eq.enviando", "PATCH",
        { status: "duvidosa", detalhe: "processo interrompido durante o envio", atualizado_em: new Date().toISOString() }, undefined, ["detalhe"]);
      return linhas ? linhas.length : 0;
    },
    async listarItensUsuario(usuario){if(!cfg.configurado)return[];const dono=String(usuario||'').trim();const campos='id,posicao,status,oferta,detalhe,criado_em,atualizado_em,enviado_em';try{const linhas=await chamar('lote_itens?select='+campos+',usuario&usuario=eq.'+encodeURIComponent(dono)+'&order=criado_em.desc&limit=200','GET');return Array.isArray(linhas)?linhas:[];}catch(erro){if(!/usuario/i.test(String((erro&&erro.message)||erro)))throw erro;const linhas=await chamar('lote_itens?select='+campos+'&order=criado_em.desc&limit=200','GET');return(Array.isArray(linhas)?linhas:[]).filter((item)=>{const donoItem=item&&item.oferta&&item.oferta._usuario;return donoItem?donoItem===dono:dono==='lucas-barbara';});}},async contador(dia) {
      // Banco antigo guarda o total na coluna "total"; o schema atual usa
      // "enviados". select=* le a que existir, sem travar a inicializacao.
      const linhas = await chamar("lote_contador_diario?dia=eq." + dia + "&select=*", "GET");
      if (!linhas || !linhas[0]) return 0;
      return Math.max(Number(linhas[0].enviados) || 0, Number(linhas[0].total) || 0);
    },
    async listarItensUsuario(usuario) { if (!configurado) return []; const dono = String(usuario || '').trim(); const campos = 'id,posicao,status,oferta,detalhe,criado_em,atualizado_em,enviado_em'; try { const linhas = await chamar('lote_itens?select=' + campos + ',usuario&usuario=eq.' + encodeURIComponent(dono) + '&order=criado_em.desc&limit=200', { method: 'GET' }); return Array.isArray(linhas) ? linhas : []; } catch (erro) { if (!/usuario/i.test(String((erro && erro.message) || erro))) throw erro; const linhas = await chamar('lote_itens?select=' + campos + '&order=criado_em.desc&limit=200', { method: 'GET' }); return (Array.isArray(linhas) ? linhas : []).filter((item) => { const donoItem = item && item.oferta && item.oferta._usuario; return donoItem ? donoItem === dono : dono === 'lucas-barbara'; }); } }, async incrementarContador(dia) {
      const total = await chamar("rpc/incrementar_contador_diario", "POST", { p_dia: dia });
      return Number(total) || 0;
    }
  };
}

// Processa o lote contra um repositorio (Supabase ou fake de teste).
// enviar(item) e o unico ponto que fala com o WhatsApp; nos testes e falso.
async function processarLote(opcoes) {
  const repo = opcoes.repositorio;
  const dia = opcoes.dia || diaSaoPaulo();
  const limite = Number(opcoes.limiteDiario) || 0;
  const simulacao = Boolean(opcoes.simulacao);
  const aguardar = opcoes.aguardar || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const existentes = await repo.garantirItens(opcoes.itens);
  const statusPorId = {};
  const donoPorId = {}; existentes.forEach((linha) => { statusPorId[linha.id] = linha.status; donoPorId[linha.id] = linha.usuario || (linha.oferta && linha.oferta._usuario) || null; });
  let contador = simulacao ? 0 : await repo.contador(dia);
  const resultados = [];
  for (let i = 0; i < opcoes.itens.length; i++) {
    const item = opcoes.itens[i];
    const anterior = statusPorId[item.id];
    const donoAnterior = donoPorId[item.id]; const donoAtual = item.oferta && item.oferta._usuario; if (donoAnterior && donoAtual && donoAnterior !== donoAtual && anterior !== "enviada") { resultados.push({ id: item.id, status: "duvidosa", pulada: true, motivo: "item de outro usuario" }); continue; } if (anterior === "enviada" || anterior === "enviando" || anterior === "duvidosa") {
      resultados.push({ id: item.id, status: anterior, pulada: true, motivo: "ja consta como " + anterior });
      continue;
    }
    if (!simulacao && limite > 0 && contador >= limite) {
      resultados.push({ id: item.id, status: "pendente", pulada: true, motivo: "limite diario atingido" });
      continue;
    }
    if (opcoes.deveParar && opcoes.deveParar()) {
      resultados.push({ id: item.id, status: "pendente", pulada: true, motivo: "pausado" });
      continue;
    }
    let verificacao = null; if (opcoes.antesDeEnviar) {
      verificacao = await opcoes.antesDeEnviar(item); const pode = verificacao === true || Boolean(verificacao && verificacao.ok);
      if (!pode) {
        resultados.push({ id: item.id, status: "pendente", pulada: true, motivo: "preco_nao_confirmado", motivoDetalhe: (verificacao && verificacao.motivo) || "Preço não confirmado na Shopee agora; oferta não enviada para não anunciar preço desatualizado.", codigo: verificacao && verificacao.codigo, precoSalvo: verificacao && verificacao.precoSalvo, precoAtualMin: verificacao && verificacao.precoAtualMin, precoAtualMax: verificacao && verificacao.precoAtualMax, itemId: verificacao && verificacao.itemId, shopId: verificacao && verificacao.shopId });
        continue;
      }
    }
    const reivindicado = await repo.reivindicar(item.id);
    if (!reivindicado) {
      resultados.push({ id: item.id, status: "duvidosa", pulada: true, motivo: "nao reivindicado" });
      continue;
    }
    if (!simulacao) contador = await repo.incrementarContador(dia);
    try {
      await opcoes.enviar(item);
      const statusFinal = simulacao ? "simulada" : "enviada";
      await repo.atualizarItem(item.id, statusFinal, simulacao ? "simulacao" : null);
      resultados.push({ id: item.id, status: statusFinal, precoConfirmado: verificacao ? verificacao.motivo : undefined, codigo: verificacao && verificacao.codigo, precoSalvo: verificacao && verificacao.precoSalvo, precoAtualMin: verificacao && verificacao.precoAtualMin, precoAtualMax: verificacao && verificacao.precoAtualMax, itemId: verificacao && verificacao.itemId, shopId: verificacao && verificacao.shopId });
      if (opcoes.registrar) await opcoes.registrar(item, statusFinal);
    } catch (erro) {
      // Queda simulada: o processo real nao conseguiria gravar nada aqui.
      // O item fica enviando e vira duvidosa na recuperacao, sem reenvio.
        if (erro && erro.codigo === "PAUSADO_ANTES_DO_ENVIO") { resultados.push({ id: item.id, status: "pausado", motivo: String(erro.message || erro) }); break; }
      if (erro && erro.simularQueda) throw erro;
      await repo.atualizarItem(item.id, "erro", String(erro && erro.message || erro));
      resultados.push({ id: item.id, status: "erro", motivo: String(erro && erro.message || erro) });
      if (opcoes.registrar) await opcoes.registrar(item, "erro");
    }
    if (opcoes.intervaloMs && i < opcoes.itens.length - 1) await aguardar(opcoes.intervaloMs);
  }
  return { resultados, contadorDiario: contador, dia };
}

module.exports = { configuracao, diaSaoPaulo, criarRepositorioSupabase, processarLote, listarItensUsuario: (usuario, deps) => criarRepositorioSupabase(deps).listarItensUsuario(usuario) };
