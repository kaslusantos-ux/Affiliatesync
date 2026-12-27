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

async function listar(limite, deps) {
  const n = Math.min(Math.max(parseInt(limite, 10) || 20, 1), 100);
  return chamar(TABELA + "?select=id,tipo,status,oferta_id,grupo_jid,detalhe,criado_em&order=criado_em.desc&limit=" + n, { method: "GET" }, deps);
}

async function buscarPorMarcador(marcador, deps) {
  const caminho = TABELA + "?select=id,tipo,status,detalhe,criado_em&tipo=eq.prova_reinicio&detalhe->>marcador=eq." + encodeURIComponent(String(marcador || "")) + "&order=criado_em.desc&limit=5";
  return chamar(caminho, { method: "GET" }, deps);
}

module.exports = { TABELA, configuracao, status, registrar, listar, buscarPorMarcador };
