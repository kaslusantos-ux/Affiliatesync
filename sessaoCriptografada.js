const { erroSupabase } = require("./supabaseErro");
const { normalizarUrlSupabase } = require("./supabaseUrl");
"use strict";
// Item 2: sessao do WhatsApp criptografada no Supabase.
// A chave (WHATSAPP_SESSION_KEY) vive so nas variaveis do Render:
// nunca no Git, nunca no chat, nunca em log ou tela. No banco vai
// apenas o pacote AES-256-GCM (iv + tag + dados em base64).
const crypto = require("node:crypto");

// O Render gera segredo aleatorio em base64 (256 bits, 44 caracteres com =).
// Aceitamos esse formato direto, sem exibir o valor. Segredos gerados mais
// longos tambem sao aceitos com seguranca: a chave AES-256 e derivada com
// HKDF-SHA256, nunca truncada. Hex de 64 e base64 de 32 bytes continuam
// gerando a mesma chave de antes, sem invalidar sessao ja criptografada.
function derivarChaveDeSegredo(segredo) {
  return Buffer.from(crypto.hkdfSync("sha256", segredo, "affiliatesync-whatsapp-session", "chave-de-sessao-whatsapp-v1", 32));
}

function chaveDeEnv(env) {
  const fonte = env || process.env;
  let bruto = String(fonte.WHATSAPP_SESSION_KEY || "").trim();
  if (!bruto) return null;
  const aspas = bruto.length >= 2 && ((bruto.startsWith(String.fromCharCode(34)) && bruto.endsWith(String.fromCharCode(34))) || (bruto.startsWith(String.fromCharCode(39)) && bruto.endsWith(String.fromCharCode(39))));
  if (aspas) bruto = bruto.slice(1, -1).trim();
  const compacto = bruto.replace(/\s+/g, "");
  if (/^[0-9a-fA-F]{64}$/.test(compacto)) return Buffer.from(compacto, "hex");
  if (/^[A-Za-z0-9+/=_-]+$/.test(compacto)) {
    const normalizado = compacto.replace(/-/g, "+").replace(/_/g, "/");
    const decodificada = Buffer.from(normalizado, "base64");
    const canonico = decodificada.toString("base64").replace(/=+$/, "") === normalizado.replace(/=+$/, "");
    if (canonico && decodificada.length === 32) return decodificada;
    if (canonico && decodificada.length > 32) return derivarChaveDeSegredo(decodificada);
  }
  if (bruto.length >= 32) return derivarChaveDeSegredo(bruto);
  throw new Error("WHATSAPP_SESSION_KEY em formato invalido. Use o valor gerado pelo Render ou uma chave de 32 bytes em hexadecimal/base64.");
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


function idSessaoAmbiente(idBruto, env) {
  // OS-001A ajuste CTO: homologacao nunca usa o id de sessao de producao,
  // mesmo se apontar para o mesmo banco por engano.
  const base = String(idBruto || "principal").replace(/[^a-z0-9_-]/gi, "").slice(0, 60) || "principal";
  const fonte = env || process.env;
  if (String(fonte.HOMOLOGACAO || "") === "1" && !base.startsWith("homologacao-")) return ("homologacao-" + base).slice(0, 60);
  return base;
}
function criarRepositorioSessao(opcoes) { const id = idSessaoAmbiente((opcoes || {}).id, (opcoes || {}).env);
  const opts = opcoes || {};
  const fonte = opts.env || process.env;
  // Mesma normalizacao do lote: a SUPABASE_URL do Render pode vir com
  // /rest/v1 no fim; sem tirar, o caminho duplica (/rest/v1/rest/v1/...),
  // o Supabase responde PGRST125 e o QR nao gera.
  const url = normalizarUrlSupabase(fonte.SUPABASE_URL);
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
      const linhas = await chamar("whatsapp_sessao?id=eq." + encodeURIComponent(id) + "&select=pacote", "GET");
      return linhas && linhas[0] ? linhas[0].pacote : null;
    },
    async salvarPacote(pacote) {
      await chamar("whatsapp_sessao", "POST",
        { id, pacote, atualizado_em: new Date().toISOString() },
        "resolution=merge-duplicates,return=minimal");
    },
    async apagar() {
      await chamar("whatsapp_sessao?id=eq." + encodeURIComponent(id), "DELETE", undefined, "return=minimal");
    }
  };
}


const geracoesSessao = new Map();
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
  let persistenciaInvalidada = false;
  // Geracao por id: uma instancia antiga (socket anterior) nunca
  // sobrescreve credenciais de uma sessao mais recente do mesmo id.
  const geracao = (geracoesSessao.get(idSessaoAmbiente(opts.id, opts.env)) || 0) + 1;
  geracoesSessao.set(idSessaoAmbiente(opts.id, opts.env), geracao);
  const vigente = () => geracoesSessao.get(idSessaoAmbiente(opts.id, opts.env)) === geracao;
  function persistir() {
    if (persistenciaInvalidada || !vigente()) return filaPersistencia;
    const texto = JSON.stringify({ creds, chaves }, baileys.BufferJSON.replacer);
    const novoPacote = criptografar(texto, chave);
    filaPersistencia = filaPersistencia.then(() => { if (!persistenciaInvalidada && vigente()) return repo.salvarPacote(novoPacote); });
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
    invalidarPersistencia: () => { persistenciaInvalidada = true; },
    restaurada: Boolean(pacote)
  };
}

module.exports = { idSessaoAmbiente,
  chaveDeEnv, configurado, criptografar, descriptografar,
  criarRepositorioSessao, criarAuthStateCriptografado
};
