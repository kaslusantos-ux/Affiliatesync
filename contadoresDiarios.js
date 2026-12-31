"use strict";
// OS-004 consolidacao: UNICA fonte persistente de contagem diaria no
// Supabase (tabelas contadores_diarios_envio + reservas_envio_diario,
// ver supabase-os004-contadores.sql). Reserva atomica no banco (RPC),
// liberacao idempotente persistida (sobrevive a reinicio), sem contagem
// duplicada: cada reserva tem id unico; repetir o mesmo id devolve a
// mesma reserva sem incrementar de novo. Falha do Supabase = erro
// propagado (fail-closed): nenhum envio consome limite "no escuro" e
// nenhum contador local paralelo decide.
const { erroSupabase } = require("./supabaseErro");
const { normalizarUrlSupabase } = require("./supabaseUrl");

const USUARIOS_APROVADOS = ["lucas-barbara", "patricia", "mariana", "rafael", "lucas-teste"];
const LIMITE_MIN = 1;
const LIMITE_MAX = 400; // teto administrativo aprovado (CEO); padrao 100 na config

function validarUsuario(usuario) {
  const u = String(usuario || "");
  if (!USUARIOS_APROVADOS.includes(u)) throw new Error("Usuario nao aprovado para contador diario: " + (u || "(vazio)"));
  return u;
}
function validarLimite(limite) {
  const n = Number(limite);
  if (!Number.isInteger(n) || n < LIMITE_MIN || n > LIMITE_MAX) {
    throw new Error("Limite diario invalido: informe um numero inteiro entre 1 e 400.");
  }
  return n;
}
function validarDia(dia) {
  const d = String(dia || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error("Dia invalido para contador diario: " + d);
  return d;
}
function validarReservaId(id) {
  const s = String(id || "");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)) {
    throw new Error("Id de reserva invalido (esperado UUID).");
  }
  return s.toLowerCase();
}

function configuracao(env) {
  const fonte = env || process.env;
  const url = normalizarUrlSupabase(fonte.SUPABASE_URL);
  const chave = String(fonte.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  return { url, chave, configurado: Boolean(url && chave) };
}

// Adaptador real: somente RPCs (service_role no servidor; anon/authenticated
// sem permissao no SQL). Nenhum acesso direto as tabelas pelo cliente.
function criarAdaptadorSupabase(opcoes) {
  const opts = opcoes || {};
  const cfg = configuracao(opts.env);
  const fetchImpl = opts.fetch || globalThis.fetch;
  async function rpc(nome, corpo) {
    if (!cfg.configurado) throw new Error("Supabase nao configurado para contadores diarios");
    const resp = await fetchImpl(cfg.url + "/rest/v1/rpc/" + nome, {
      method: "POST",
      headers: {
        apikey: cfg.chave,
        Authorization: "Bearer " + cfg.chave,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(corpo || {}),
    });
    const texto = await resp.text();
    let dados = null;
    try { dados = texto ? JSON.parse(texto) : null; } catch (e) { dados = texto; }
    if (!resp.ok) throw erroSupabase({ contexto: "contadores diarios", tabela: nome, status: resp.status, dados });
    return dados;
  }
  return {
    fonte: "supabase-rpc",
    configurado: cfg.configurado,
    reservar: (p) => rpc("reservar_envio_diario", p),
    liberar: (p) => rpc("liberar_envio_diario", p),
    consultar: (p) => rpc("consultar_contadores_diarios", p),
    semear: (p) => rpc("semear_contador_diario", p),
  };
}

// Adaptador simulado fiel ao contrato do SQL, para testes isolados e
// desenvolvimento local sem Supabase. O estado e externo e compartilhado:
// criar outro servico sobre o mesmo estado simula reinicio do processo
// (reservas e liberacoes persistem, como no banco).
function criarAdaptadorMemoria(estado) {
  const db = estado || {};
  db.contadores = db.contadores || {}; // "usuario|dia" -> enviados
  db.reservas = db.reservas || {}; // id -> {usuario, dia, estado}
  let fila = Promise.resolve();
  const serial = (fn) => { const r = fila.then(fn, fn); fila = r.catch(() => {}); return r; };
  const chave = (u, d) => u + "|" + d;
  return {
    fonte: "memoria-simulada",
    configurado: true,
    estado: db,
    reservar: (p) => serial(() => {
      const k = chave(p.p_usuario, p.p_dia);
      // Semeadura atomica e somente na criacao da linha: legado/espelho
      // nunca sobrescreve contagem valida ja existente no banco.
      if (!(k in db.contadores)) {
        db.contadores[k] = Math.min(400, Math.max(0, Math.floor(Number(p.p_enviados_existentes) || 0)));
      }
      const atual = db.contadores[k] || 0;
      const existente = db.reservas[p.p_reserva_id];
      if (existente) {
        if (existente.usuario !== p.p_usuario || existente.dia !== p.p_dia) {
          throw new Error("Reserva pertence a outro usuario/dia");
        }
        if (existente.estado === "reservada") return [{ contador: atual, duplicada: true, retomada: false }];
        // Liberada antes do transporte: retomada manual reativa a MESMA
        // reserva consumindo 1 (a liberacao ja devolveu 1; liquido = 1).
        if (atual >= p.p_limite) return null; // continua liberada; pode retomar se o limite subir
        existente.estado = "reservada";
        db.contadores[k] = atual + 1;
        return [{ contador: atual + 1, duplicada: false, retomada: true }];
      }
      if (atual >= p.p_limite) return null; // sem gravar reserva: pode tentar de novo se o limite subir
      db.contadores[k] = atual + 1;
      db.reservas[p.p_reserva_id] = { usuario: p.p_usuario, dia: p.p_dia, estado: "reservada" };
      return [{ contador: atual + 1, duplicada: false, retomada: false }];
    }),
    liberar: (p) => serial(() => {
      const r = db.reservas[p.p_reserva_id];
      if (!r || r.estado !== "reservada") return null; // idempotente
      r.estado = "liberada";
      const k = chave(r.usuario, r.dia);
      db.contadores[k] = Math.max(0, (db.contadores[k] || 0) - 1);
      return [{ usuario: r.usuario, dia: r.dia, contador: db.contadores[k] }];
    }),
    // enviados=null: banco ainda sem linha (legado vale para semeadura);
    // numero (inclusive 0): banco e a fonte definitiva.
    consultar: (p) => serial(() => USUARIOS_APROVADOS.map((u) => ({
      usuario: u, enviados: (chave(u, p.p_dia) in db.contadores) ? db.contadores[chave(u, p.p_dia)] : null,
    }))),
    // Somente criacao: valor legado/desatualizado nunca sobrescreve
    // contagem valida existente (nem para cima, nem para baixo).
    semear: (p) => serial(() => {
      const k = chave(p.p_usuario, p.p_dia);
      if (!(k in db.contadores)) {
        db.contadores[k] = Math.min(400, Math.max(0, Math.floor(Number(p.p_enviados) || 0)));
      }
      return [{ contador: db.contadores[k] }];
    }),
  };
}

function primeiraLinha(dados) {
  if (Array.isArray(dados)) return dados.length ? dados[0] : null;
  return dados == null ? null : dados;
}

function criarServico(adaptador) {
  if (!adaptador) throw new Error("Adaptador de contadores obrigatorio");
  return {
    fonte: adaptador.fonte,
    // Retorna null se o limite ja foi atingido (sem consumir). Repetir o
    // mesmo reservaId devolve a mesma reserva (duplicada:true), sem contar 2x.
    async reservar({ usuario, dia, limite, reservaId, enviadosExistentes }) {
      const u = validarUsuario(usuario);
      const d = validarDia(dia);
      const lim = validarLimite(limite);
      const id = validarReservaId(reservaId);
      const existentes = Math.min(400, Math.max(0, Math.floor(Number(enviadosExistentes) || 0)));
      const linha = primeiraLinha(await adaptador.reservar({
        p_usuario: u, p_dia: d, p_limite: lim, p_reserva_id: id, p_enviados_existentes: existentes,
      }));
      if (!linha || linha.contador == null) return null;
      const contador = Number(linha.contador);
      return { id, usuario: u, dia: d, contador, limite: lim, restantes: Math.max(0, lim - contador), duplicada: Boolean(linha.duplicada), retomada: Boolean(linha.retomada) };
    },
    // Idempotente e persistente: liberar 2x (mesmo apos reinicio) so
    // decrementa uma vez; segunda chamada retorna null.
    async liberar(reservaId) {
      const id = validarReservaId(reservaId);
      const linha = primeiraLinha(await adaptador.liberar({ p_reserva_id: id }));
      if (!linha) return null;
      return { usuario: linha.usuario, dia: linha.dia, contador: Number(linha.contador) };
    },
    async consultar(dia) {
      const d = validarDia(dia);
      const linhas = await adaptador.consultar({ p_dia: d });
      const out = {};
      for (const u of USUARIOS_APROVADOS) out[u] = null; // null = sem linha no banco
      for (const l of Array.isArray(linhas) ? linhas : []) {
        if (l && USUARIOS_APROVADOS.includes(l.usuario) && l.enviados != null) {
          out[l.usuario] = Math.max(0, Number(l.enviados) || 0);
        }
      }
      return out;
    },
    // Preserva contador comercial existente somente na criacao da linha;
    // legado desatualizado nunca sobrescreve contagem valida do banco.
    async semear({ usuario, dia, enviados }) {
      const u = validarUsuario(usuario);
      const d = validarDia(dia);
      const n = Math.max(0, Math.floor(Number(enviados) || 0));
      const linha = primeiraLinha(await adaptador.semear({ p_usuario: u, p_dia: d, p_enviados: n }));
      return linha ? Number(linha.contador) : n;
    },
  };
}

module.exports = {
  USUARIOS_APROVADOS, LIMITE_MIN, LIMITE_MAX,
  validarUsuario, validarLimite, validarDia, validarReservaId,
  configuracao, criarAdaptadorSupabase, criarAdaptadorMemoria, criarServico,
};
