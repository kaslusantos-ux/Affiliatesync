const { erroSupabase } = require("./supabaseErro");
"use strict";
// Item 2: sessao do WhatsApp criptografada no Supabase.
// A chave (WHATSAPP_SESSION_KEY) vive so nas variaveis do Render:
// nunca no Git, nunca no chat, nunca em log ou tela. No banco vai
// apenas o pacote AES-256-GCM (iv + tag + dados em base64).
const crypto = require("node:crypto");

function chaveDeEnv(env) {
  const fonte = env || process.env;
  const bruto = String(fonte.WHATSAPP_SESSION_KEY || "").trim();
  if (!bruto) return null;
  let chave = null;
  if (/^[0-9a-fA-F]{64}$/.test(bruto)) chave = Buffer.from(bruto, "hex");
  else { try { chave = Buffer.from(bruto, "base64"); } catch (e) { chave = null; } }
  if (!chave || chave.length !== 32) throw new Error("WHATSAPP_SESSION_KEY invalida: use 32 bytes em base64 ou hex.");
  return chave;
}

function configurado(env) {
  const fonte = env || process.env;
  return Boolean(String(fonte.SUPABASE_URL || "").trim() && String(fonte.SUPABASE_SERVICE_ROLE_KEY || "").trim() && String(fonte.WHATSAPP_SESSION_KEY || "").trim());
}

function criptografar(texto, chave) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", chave, iv);
  const dados = Buffer.concat([cipher.update(texto, "utf8"), cipher.final()]);
  return { algoritmo: "aes-256-gcm", iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"), dados: dados.toString("base64") };
}

function descriptografar(pacote, chave) {
  const decipher = crypto.createDecipheriv("aes-256-gcm", chave, Buffer.from(pacote.iv, "base64"));
  decipher.setAuthTag(Buffer.from(pacote.tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(pacote.dados, "base64")), decipher.final()]).toString("utf8");
}


function criarRepositorioSessao(opcoes) {
  const opts = opcoes || {};
  const fonte = opts.env || process.env;
  const url = String(fonte.SUPABASE_URL || "").trim().replace(/\/$/, "");
  const chaveApi = String(fonte.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  const fetchImpl = opts.fetch || globalThis.fetch;
  async function chamar(caminho, metodo, corpo, prefer) {
    const resposta = await fetchImpl(url + "/rest/v1/" + caminho, {
      method: metodo || "GET",
      headers: {
        apikey: chaveApi,
        Authorization: "Bearer " + chaveApi,
        "Content-Type": "application/json",
        Prefer: prefer || "return=representation"
      },
      body: corpo === undefined ? undefined : JSON.stringify(corpo)
    });
    const texto = await resposta.text();
    let dados = null;
    try { dados = texto ? JSON.parse(texto) : null; } catch (e) { dados = texto; }
    if (!resposta.ok) {
      
      throw erroSupabase({ contexto: "sessão do WhatsApp", tabela: "whatsapp_sessao", status: resposta.status, dados });
    }
    return dados;
  }
  return {
    async carregarPacote() {
      const linhas = await chamar("whatsapp_sessao?id=eq.principal&select=pacote", "GET");
      return linhas && linhas[0] ? linhas[0].pacote : null;
    },
    async salvarPacote(pacote) {
      await chamar("whatsapp_sessao", "POST",
        { id: "principal", pacote, atualizado_em: new Date().toISOString() },
        "resolution=merge-duplicates,return=minimal");
    },
    async apagar() {
      await chamar("whatsapp_sessao?id=eq.principal", "DELETE", undefined, "return=minimal");
    }
  };
}


// Auth state compativel com o Baileys (mesma interface do
// useMultiFileAuthState), mas persistido criptografado no Supabase.
async function criarAuthStateCriptografado(opcoes) {
  const opts = opcoes || {};
  const baileys = opts.baileys || require("@whiskeysockets/baileys");
  const chave = chaveDeEnv(opts.env);
  if (!chave) throw new Error("WHATSAPP_SESSION_KEY nao configurada.");
  const repo = criarRepositorioSessao(opts);
  const pacote = await repo.carregarPacote();
  let creds;
  let chaves = {};
  if (pacote) {
    const texto = descriptografar(pacote, chave);
    const restaurado = JSON.parse(texto, baileys.BufferJSON.reviver);
    creds = restaurado.creds;
    chaves = restaurado.chaves || {};
  } else {
    creds = baileys.initAuthCreds();
  }
  let filaPersistencia = Promise.resolve();
  function persistir() {
    const texto = JSON.stringify({ creds, chaves }, baileys.BufferJSON.replacer);
    const novoPacote = criptografar(texto, chave);
    filaPersistencia = filaPersistencia.then(() => repo.salvarPacote(novoPacote));
    return filaPersistencia;
  }
  const keys = {
    async get(tipo, ids) {
      const saida = {};
      ids.forEach((id) => {
        let valor = chaves[tipo] ? chaves[tipo][id] : undefined;
        if (valor && tipo === "app-state-sync-key" && baileys.proto) {
          valor = baileys.proto.Message.AppStateSyncKeyData.fromObject(valor);
        }
        saida[id] = valor;
      });
      return saida;
    },
    async set(dados) {
      Object.keys(dados).forEach((tipo) => {
        chaves[tipo] = chaves[tipo] || {};
        Object.keys(dados[tipo]).forEach((id) => {
          const valor = dados[tipo][id];
          if (valor === null || valor === undefined) delete chaves[tipo][id];
          else chaves[tipo][id] = valor;
        });
      });
      await persistir();
    }
  };
  return {
    state: { creds, keys },
    saveCreds: async () => { await persistir(); },
    aguardarPersistencia: () => filaPersistencia,
    restaurada: Boolean(pacote)
  };
}

module.exports = {
  chaveDeEnv, configurado, criptografar, descriptografar,
  criarRepositorioSessao, criarAuthStateCriptografado
};
