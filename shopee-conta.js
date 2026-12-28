"use strict";
const crypto = require("crypto");
const { normalizarUrlSupabase } = require("./supabaseUrl");
const fs = require("fs");
const path = require("path");

const TABELA = "contas_shopee";
const ARQUIVO = process.env.SHOPEE_CONTAS_ARQUIVO || path.join(__dirname, "contas-shopee.local.json");

function chave() {
  const bruta = String(process.env.SHOPEE_CREDENCIAIS_CHAVE || "").trim();
  if (!bruta) return null;
  if (/^[0-9a-fA-F]{64}$/.test(bruta)) return Buffer.from(bruta, "hex");
  const b64 = Buffer.from(bruta, "base64");
  if (b64.length === 32) return b64;
  return crypto.createHash("sha256").update(bruta).digest();
}
function criptografar(texto) {
  const k = chave();
  if (!k) { const e = new Error("A chave de proteção ainda não foi configurada no servidor. Avise o Lucas."); e.codigo = "SEM_CHAVE"; e.etapa = "configuracao"; throw e; }
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", k, iv);
  const dados = Buffer.concat([c.update(String(texto), "utf8"), c.final()]);
  return [iv, c.getAuthTag(), dados].map((b) => b.toString("base64")).join(".");
}
function descriptografar(pacote) {
  const k = chave();
  if (!k) return null;
  try {
    const [iv, tag, dados] = String(pacote).split(".").map((p) => Buffer.from(p, "base64"));
    const d = crypto.createDecipheriv("aes-256-gcm", k, iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(dados), d.final()]).toString("utf8");
  } catch (e) { return null; }
}

function supabaseConfig() {
  const url = normalizarUrlSupabase(process.env.SUPABASE_URL);
  const chaveServico = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  return url && chaveServico ? { url, chaveServico } : null;
}
async function supabaseFetch(caminho, opcoes) {
  const cfg = supabaseConfig();
  if (!cfg) return null;
  let r;
  try {
    r = await fetch(cfg.url + "/rest/v1/" + caminho, {
    method: (opcoes && opcoes.method) || "GET",
    headers: { apikey: cfg.chaveServico, Authorization: "Bearer " + cfg.chaveServico, "Content-Type": "application/json", Prefer: "return=representation,resolution=merge-duplicates" },
      body: opcoes && opcoes.body ? JSON.stringify(opcoes.body) : undefined
    });
  } catch (causa) {
    console.error('[shopee-conta] Supabase inacessivel etapa=armazenamento');
    const erro = new Error("Nao foi possivel guardar com seguranca agora. Tente de novo em instantes.");
    erro.codigo = "ARMAZENAMENTO"; erro.etapa = "armazenamento"; erro.codigoTecnico = "SUPABASE_INACESSIVEL";
    throw erro;
  }
  const texto = await r.text();
  let dados = null;
  try { dados = texto ? JSON.parse(texto) : null; } catch (e) {}
  if (!r.ok) { console.error('[shopee-conta] Supabase respondeu', r.status, (dados && dados.code) || 'sem-codigo'); const erro = new Error("Nao foi possivel guardar com seguranca agora. Tente de novo em instantes."); erro.codigo = "ARMAZENAMENTO"; erro.etapa = "armazenamento"; erro.httpStatus = r.status; erro.codigoTecnico = String((dados && dados.code) || "").replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 64); throw erro; }
  return dados;
}
function lerArquivo() {
  try { return JSON.parse(fs.readFileSync(ARQUIVO, "utf8")); } catch (e) { return {}; }
}
function gravarArquivo(dados) {
  fs.writeFileSync(ARQUIVO, JSON.stringify(dados, null, 2), { mode: 0o600 });
}
async function buscarRegistro(login) {
  const cfg = supabaseConfig();
  if (cfg) {
    const linhas = await supabaseFetch(TABELA + "?login=eq." + encodeURIComponent(login) + "&select=login,app_id_criptografado,secret_criptografado,atualizado_em&limit=1");
    return Array.isArray(linhas) && linhas[0] ? linhas[0] : null;
  }
  return lerArquivo()[login] || null;
}
async function salvarCredenciais(login, appId, secret) {
  const registro = { login, app_id_criptografado: criptografar(appId), secret_criptografado: criptografar(secret), atualizado_em: new Date().toISOString() };
  if (supabaseConfig()) {
    await supabaseFetch(TABELA + "?on_conflict=login", { method: "POST", body: registro });
  } else {
    const dados = lerArquivo(); dados[login] = registro; gravarArquivo(dados);
  }
  return { conectado: true };
}
async function removerCredenciais(login) {
  if (supabaseConfig()) {
    await supabaseFetch(TABELA + "?login=eq." + encodeURIComponent(login), { method: "DELETE" });
  } else {
    const dados = lerArquivo(); delete dados[login]; gravarArquivo(dados);
  }
  return { conectado: false };
}
async function credenciaisDaConta(login) {
  const registro = await buscarRegistro(login);
  if (!registro) return null;
  const appId = descriptografar(registro.app_id_criptografado);
  const secret = descriptografar(registro.secret_criptografado);
  return appId && secret ? { appId, secret } : null;
}
async function statusDaConta(login) {
  const credenciais = await credenciaisDaConta(login);
  return { conectado: !!credenciais };
}
async function resolverCredenciais(login, credenciaisAmbiente) {
  const proprias = await credenciaisDaConta(login);
  if (proprias) return { credenciais: proprias, origem: "conta" };
  if (login === "lucas-barbara" && credenciaisAmbiente && credenciaisAmbiente.appId && credenciaisAmbiente.secret) {
    return { credenciais: credenciaisAmbiente, origem: "ambiente-admin" };
  }
  const erro = new Error("Conecte sua Shopee para usar esta funcao com a sua comissao. Abra Minha Shopee no painel e cole seu App ID e Secret.");
  erro.codigo = "SHOPEE_NAO_CONECTADA"; erro.status = 403;
  throw erro;
}

module.exports = { criptografar, descriptografar, salvarCredenciais, removerCredenciais, credenciaisDaConta, statusDaConta, resolverCredenciais };
