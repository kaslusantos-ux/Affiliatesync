"use strict";
// Tabelas/colunas esperadas (conferidas contra supabase/schema.sql).
const ESPERADO = {
  lote_estado: "lote_estado(id, config, atualizado_em)",
  lote_itens: "lote_itens(id, posicao, oferta, status, tentativas, detalhe, criado_em, atualizado_em, enviado_em)",
  lote_contador_diario: "lote_contador_diario(dia, enviados, atualizado_em)",
  historico_eventos: "historico_eventos(id, tipo, status, oferta_id, grupo_jid, detalhe, criado_em)",
  whatsapp_sessao: "whatsapp_sessao(id, pacote, atualizado_em)",
  incrementar_contador_diario: "incrementar_contador_diario(p_dia)"
};
function segredos(env) {
  const e = env || process.env;
  return [e.SUPABASE_SERVICE_ROLE_KEY, e.SUPABASE_ANON_KEY, e.WHATSAPP_SESSION_KEY, e.PANEL_PASSWORD, e.SHOPEE_APP_SECRET].filter((v) => typeof v === "string" && v.length >= 8);
}
function sanitizar(texto, env) {
  let s = String(texto == null ? "" : texto);
  for (const segredo of segredos(env)) s = s.split(segredo).join("[segredo oculto]");
  s = s.replace(/Bearer\s+[A-Za-z0-9._~+\/=\-]+/gi, "Bearer [segredo oculto]");
  s = s.replace(/\b(sb_secret|sb_publishable)_[A-Za-z0-9._-]+/g, "[segredo oculto]");
  s = s.replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, "[segredo oculto]");
  s = s.replace(/https?:\/\/[^\s"\x27)]+/gi, "[endereço oculto]");
  s = s.replace(/\b(apikey|authorization|password|senha|secret|token)(\s*[:=]\s*)[^\s,;]+/gi, "$1$2[segredo oculto]");
  s = s.replace(/\b[A-Za-z0-9_-]{48,}\b/g, "[segredo oculto]");
  return s.slice(0, 700);
}
function detalheErro(erro, env) {
  const partes = [];
  const add = (v) => { if (v && !partes.includes(String(v))) partes.push(String(v)); };
  if (erro && typeof erro === "object") {
    add(erro.code); add(erro.message); add(erro.details); add(erro.hint);
    if (erro.cause) { add(erro.cause.code); add(erro.cause.message); }
  } else add(erro);
  return sanitizar(partes.join(" | ") || "erro sem detalhe", env);
}
function erroSupabase(opcoes) {
  const o = opcoes || {};
  const tabela = o.tabela || "";
  const esperado = ESPERADO[tabela] || tabela;
  const detalhe = o.dados ? sanitizar(typeof o.dados === "string" ? o.dados : ([o.dados.code, o.dados.message, o.dados.details, o.dados.hint].filter(Boolean).join(" | ") || "erro no Supabase"), o.env) : detalheErro(o.causa, o.env);
  const http = o.status ? " — HTTP " + o.status : "";
  const msg = "Falha ao acessar o Supabase a partir do Render (" + (o.contexto || "acesso") + ")" + http + ": " + detalhe + (esperado ? ". Esperado: " + esperado + "." : "") + " Confira a tabela/colunas no Supabase e as variáveis SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY no Render (valores não exibidos).";
  const erro = new Error(msg);
  erro.codigo = "SUPABASE_FALHA"; erro.tabela = tabela || null; erro.status = o.status || null;
  return erro;
}
function registrarErro(contexto, erro, env) {
  const msg = detalheErro(erro, env);
  console.error("[erro] " + contexto + ": " + msg);
  return msg;
}
function mensagemQrNaoGerado(contexto, erro, env) {
  const detalhe = detalheErro(erro, env);
  if (detalhe.startsWith("QR não gerado")) return detalhe;
  return "QR não gerado: o acesso ao Supabase a partir do Render falhou antes da geração do QR (" + contexto + "). " + detalhe;
}
module.exports = { ESPERADO, sanitizar, detalheErro, erroSupabase, registrarErro, mensagemQrNaoGerado };
