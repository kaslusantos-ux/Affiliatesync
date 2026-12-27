const { erroSupabase } = require("./supabaseErro");
const { normalizarUrlSupabase } = require("./supabaseUrl");
"use strict";

// Etapa 2: histórico no Supabase gratuito, só pelo servidor.
// A chave nunca vai para o navegador, chat ou foto: vem de variável do servidor.
const TABELA = "historico_eventos";

function configuracao(env) {
  const fonte = env || process.env;
  const url = normalizarUrlSupabase(fonte.SUPABASE_URL);
  const chave = String(fonte.SUPABASE_SERVICE_ROLE_KEY || "");
  return { url, chave, configurado: Boolean(url && chave) };
}

function status(env) {
  return { configurado: configuracao(env).configurado, tabela: TABELA };
}

async function chamar(caminho, opcoes, deps) {
  const cfg = configuracao(deps && deps.env);
  if (!cfg.configurado) {
    return { ok: false, configurado: false, motivo: "Supabase não configurado no servidor" };
  }
  const fetchFn = (deps && deps.fetch) || globalThis.fetch;
  const resp = await fetchFn(cfg.url + "/rest/v1/" + caminho, {
    ...(opcoes || {}),
    headers: {
      apikey: cfg.chave,
      Authorization: "Bearer " + cfg.chave,
      "Content-Type": "application/json",
      ...((opcoes && opcoes.headers) || {}),
    },
  });
  const texto = await resp.text();
  let dados = null;
  try { dados = texto ? JSON.parse(texto) : null; } catch { dados = null; }
  if (!resp.ok) throw erroSupabase({ contexto: "histórico", tabela: String(caminho).split(/[?/]/)[0], status: resp.status, dados });
  return { ok: true, configurado: true, dados };
}

async function registrar(evento, deps) {
  const e = evento || {};
  const corpo = {
    ...(e.id ? { id: e.id } : {}),
    ...(e.chaveIdempotencia ? { chave_idempotencia: e.chaveIdempotencia } : {}),
    tipo: String(e.tipo || "evento"),
    status: e.status || null,
    oferta_id: e.ofertaId || e.oferta_id || null,
    grupo_jid: e.grupoJid || e.grupo_jid || null,
    usuario: e.usuario || null, detalhe: Object.assign({}, e.detalhe || {}, { usuario: e.usuario || null }),
  };
  const post = (c, conflito) => chamar(TABELA + (conflito ? "?on_conflict=" + conflito : ""), {
    method: "POST",
    headers: { Prefer: "return=representation,resolution=ignore-duplicates" },
    body: JSON.stringify(c),
  }, deps);
  try { return await post(corpo, corpo.chave_idempotencia ? "chave_idempotencia" : (corpo.id ? "id" : null)); }
  catch (erro) {
    const msg = String((erro && erro.message) || erro);
    if (/chave_idempotencia/i.test(msg)) { delete corpo.chave_idempotencia; return post(corpo, corpo.id ? "id" : null); }
    if (!/usuario/i.test(msg)) throw erro;
    delete corpo.usuario; return post(corpo, corpo.chave_idempotencia ? "chave_idempotencia" : (corpo.id ? "id" : null));
  }
}

// Duplicatas antigas (pre-migration, sem chave_idempotencia) sao
// deduplicadas somente na EXIBICAO: nenhum dado e apagado. Chave
// forte = evento/chave; legado = usuario+status+titulo+aprovacao+
// motivo+grupo em janela curta (retry do mesmo evento).
function deduplicarEventos(eventos) {
  const vistosChave = new Set();
  const legados = [];
  const saida = [];
  for (const e of Array.isArray(eventos) ? eventos : []) {
    const d = (e && e.detalhe) || {};
    const chave = d.chaveEvento || d.eventoId || e.chave_idempotencia || null;
    if (chave) {
      if (vistosChave.has(chave)) continue;
      vistosChave.add(chave);
      saida.push(e);
      continue;
    }
    const item = {
      usuario: d.usuario || e.usuario || '',
      status: e.status || d.status || '',
      titulo: d.titulo || d.tipo || e.tipo || '',
      aprovacaoId: d.aprovacaoId || '',
      grupoNome: d.grupoNome || e.grupo_jid || '',
      motivo: d.motivo || '',
      em: Date.parse(d.em || e.criado_em || '')
    };
    const dup = legados.some((l) =>
      l.usuario === item.usuario && l.status === item.status &&
      l.titulo === item.titulo && l.aprovacaoId === item.aprovacaoId &&
      l.grupoNome === item.grupoNome && l.motivo === item.motivo &&
      Number.isFinite(l.em) && Number.isFinite(item.em) &&
      Math.abs(l.em - item.em) <= 120000);
    if (dup) continue;
    legados.push(item);
    saida.push(e);
  }
  return saida;
}

async function listar(limite, deps) {
  const n = Math.min(Math.max(parseInt(limite, 10) || 20, 1), 100);
  try {
    return await chamar(TABELA + "?select=id,tipo,status,oferta_id,grupo_jid,usuario,chave_idempotencia,detalhe,criado_em&order=criado_em.desc&limit=" + n, { method: "GET" }, deps);
  } catch (e) {
    if (!/chave_idempotencia|usuario|column/i.test(String((e && e.message) || e))) throw e;
    return chamar(TABELA + "?select=id,tipo,status,oferta_id,grupo_jid,detalhe,criado_em&order=criado_em.desc&limit=" + n, { method: "GET" }, deps);
  }
}

async function buscarPorMarcador(marcador, deps) {
  const caminho = TABELA + "?select=id,tipo,status,detalhe,criado_em&tipo=eq.prova_reinicio&detalhe->>marcador=eq." + encodeURIComponent(String(marcador || "")) + "&order=criado_em.desc&limit=5";
  return chamar(caminho, { method: "GET" }, deps);
}

module.exports = { TABELA, configuracao, status, registrar, listar, buscarPorMarcador, deduplicarEventos };
