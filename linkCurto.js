"use strict";
// Link curto profissional /o/:id: os dados da oferta ficam no servidor/Supabase,
// nunca num token gigante na URL da mensagem. Crawler recebe OG 200 direto;
// navegador humano recebe redirect 302 para o link de afiliado original.
const crypto = require("node:crypto");
const ofertaPreview = require("./ofertaPreview"); const { normalizarUrlSupabase } = require("./supabaseUrl");

const ALFABETO = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const memoria = new Map();
const LIMITE_MEMORIA = 1000;

function gerarIdCurto(tamanho = 8) {
  const bytes = crypto.randomBytes(tamanho);
  let id = "";
  for (const byte of bytes) id += ALFABETO[byte % ALFABETO.length];
  return id;
}

function idValido(id) {
  return typeof id === "string" && /^[A-Za-z0-9]{6,16}$/.test(id);
}

function configSupabase(env = process.env) {
  const url = normalizarUrlSupabase(env.SUPABASE_URL || "");
  const chave = env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_KEY || "";
  return url && chave ? { url, chave } : null;
}

async function supabaseFetch(caminho, opcoes = {}, env = process.env, fetchImpl = globalThis.fetch) {
  const cfg = configSupabase(env);
  if (!cfg || typeof fetchImpl !== "function") return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    return await fetchImpl(`${cfg.url}/rest/v1/${caminho}`, {
      ...opcoes,
      signal: controller.signal,
      headers: {
        apikey: cfg.chave,
        Authorization: `Bearer ${cfg.chave}`,
        "Content-Type": "application/json",
        ...(opcoes.headers || {}),
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

async function salvarLinkCurto(dados, opcoes = {}) {
  const limpos = ofertaPreview.validarDados(dados);
  if (!limpos) throw new Error("dados_preview_invalidos");
  const id = opcoes.id && idValido(opcoes.id) ? opcoes.id : gerarIdCurto();
  memoria.set(id, limpos);
  while (memoria.size > LIMITE_MEMORIA) memoria.delete(memoria.keys().next().value);
  let supabase = "nao_configurado";
  try {
    const resposta = await supabaseFetch(
      "links_curtos?on_conflict=id",
      {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({ id, dados: limpos, atualizado_em: new Date().toISOString() }),
      },
      opcoes.env,
      opcoes.fetchImpl
    );
    if (resposta) supabase = resposta.ok ? "ok" : `http_${resposta.status}`;
  } catch (erro) {
    supabase = `falhou_${erro && erro.name ? erro.name : "erro"}`;
  }
  console.log(`[link-curto] salvo id=${id} supabase=${supabase} memoria=ok`);
  return { id, supabase };
}

async function buscarLinkCurto(id, opcoes = {}) {
  if (!idValido(id)) return null;
  if (memoria.has(id)) return memoria.get(id);
  try {
    const resposta = await supabaseFetch(
      `links_curtos?id=eq.${encodeURIComponent(id)}&select=dados&limit=1`,
      { method: "GET" },
      opcoes.env,
      opcoes.fetchImpl
    );
    if (!resposta || !resposta.ok) {
      console.log(`[link-curto] busca id=${id} resultado=nao_encontrado supabase=${resposta ? `http_${resposta.status}` : "nao_configurado"}`);
      return null;
    }
    const linhas = await resposta.json();
    const dados = Array.isArray(linhas) && linhas[0] ? ofertaPreview.validarDados(linhas[0].dados) : null;
    if (dados) memoria.set(id, dados);
    console.log(`[link-curto] busca id=${id} resultado=${dados ? "ok" : "nao_encontrado"} supabase=ok`);
    return dados;
  } catch (erro) {
    console.log(`[link-curto] busca id=${id} resultado=falhou erro=${erro && erro.name ? erro.name : "erro"}`);
    return null;
  }
}

function basePublica(base) {
  const texto = String(base || process.env.PUBLIC_BASE_URL || "https://affiliatesync.onrender.com")
    .trim()
    .replace(/\/+$/, "");
  try {
    const url = new URL(texto);
    return url.protocol === "https:" || url.hostname === "localhost" ? url.origin : null;
  } catch {
    return null;
  }
}

async function criarUrlCurta(base, dados, opcoes = {}) {
  const origem = basePublica(base);
  if (!origem) return null;
  const { id } = await salvarLinkCurto(dados, opcoes);
  return `${origem}/o/${id}`;
}

async function substituirUrlTokenPorCurta(payload, base, opcoes = {}) {
  if (!payload || typeof payload.text !== "string") return payload;
  const achado = payload.text.match(/https?:\/\/[^\s]+\/oferta\/([A-Za-z0-9_-]+)/);
  if (!achado) return payload;
  const dados = ofertaPreview.decodificar(achado[1]);
  if (!dados) {
    console.log("[link-curto] substituicao resultado=token_invalido");
    return payload;
  }
  const urlCurta = await criarUrlCurta(base, dados, opcoes);
  if (!urlCurta) {
    console.log("[link-curto] substituicao resultado=base_invalida");
    return payload;
  }
  const texto = payload.text.replace(achado[0], urlCurta);
  console.log(`[link-curto] substituicao resultado=ok url_antes=${achado[0].length} url_depois=${urlCurta.length}`);
  return { ...payload, text: texto, urlPreview: urlCurta };
}

const CRAWLERS =
  /(facebookexternalhit|facebot|whatsapp|twitterbot|telegrambot|discordbot|slackbot|linkedinbot|googlebot|bingbot|duckduckbot|applebot|baiduspider|yandexbot|pinterest|embedly|link-preview|baileys|curl|wget|python-requests|node-fetch|undici|axios)/i;

function ehCrawler(userAgent) {
  const ua = String(userAgent || "").trim();
  if (!ua) return true;
  if (CRAWLERS.test(ua)) return true;
  return !/(mozilla\/5\.0.*(chrome|chromium|safari|firefox|edg|opr|vivaldi|samsungbrowser))/i.test(ua);
}

function decidirResposta({ userAgent, query } = {}) {
  if (query && (query.preview === "1" || query.og === "1")) return "og";
  if (query && query.ir === "1") return "redirect";
  return ehCrawler(userAgent) ? "og" : "redirect";
}

module.exports = {
  gerarIdCurto,
  idValido,
  salvarLinkCurto,
  buscarLinkCurto,
  criarUrlCurta,
  substituirUrlTokenPorCurta,
  ehCrawler,
  decidirResposta,
  basePublica,
  _memoria: memoria,
};
