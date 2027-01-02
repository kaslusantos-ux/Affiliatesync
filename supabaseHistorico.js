const { erroSupabase } = require("./supabaseErro");
const { normalizarUrlSupabase } = require("./supabaseUrl");
"use strict";

// Etapa 2: histórico no Supabase gratuito, só pelo servidor.
// A chave nunca vai para o navegador, chat ou foto: vem de variável do servidor.
const TABELA = "historico_eventos";
let chaveConflitoIndisponivel = false;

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

// Serializacao por chave de idempotencia dentro do processo: duas
// gravacoes simultaneas da mesma chave nao passam juntas pela
// pre-checagem do fallback 42P10 (a segunda ve a primeira gravada).
// Entre processos, a garantia definitiva continua sendo o indice
// unico nao parcial do SQL versionado (nao executado sem autorizacao).
const filasPorChave = new Map();
async function registrar(evento, deps) {
  const chave = evento && evento.chaveIdempotencia ? String(evento.chaveIdempotencia) : null;
  if (!chave) return registrarInterno(evento, deps);
  const anterior = filasPorChave.get(chave) || Promise.resolve();
  let liberar;
  const minha = new Promise((r) => { liberar = r; });
  const encadeada = anterior.then(() => minha);
  filasPorChave.set(chave, encadeada);
  await anterior.catch(() => {});
  try { return await registrarInterno(evento, deps); }
  finally {
    liberar();
    if (filasPorChave.get(chave) === encadeada) filasPorChave.delete(chave);
  }
}

async function registrarInterno(evento, deps) {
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
  const conflitoChave = () => corpo.chave_idempotencia && !chaveConflitoIndisponivel
    ? "chave_idempotencia" : (corpo.id ? "id" : null);
  // Fallback sem indice de chave (V2, CTO): idempotencia por
  // pre-checagem. Se a pre-checagem FALHAR ou voltar incerta, NAO
  // grava (resultado incerto nunca vira sucesso nem duplicidade).
  // A chave nunca e removida para contornar duplicidade/conflito.
  const preChecarChave = async () => {
    const existe = await chamar(TABELA + "?select=id&chave_idempotencia=eq." +
      encodeURIComponent(corpo.chave_idempotencia) + "&limit=1", { method: "GET" }, deps);
    if (!existe || !Array.isArray(existe.dados)) {
      const erro = new Error("historico_pre_checagem_incerta");
      erro.codigo = "historico_pre_checagem_incerta";
      throw erro;
    }
    return existe.dados;
  };
  // V3 (CTO 01/01 22h54): resposta vazia/incerta da gravacao
  // (sem representacao do evento) nao e sucesso: confirmar a
  // existencia pela chave de idempotencia antes de declarar ok.
  // Nao existe = falha de persistencia (erro registrado pelo
  // chamador), nunca sucesso silencioso. Leitura de confirmacao
  // incerta propaga pelo preChecarChave.
  const confirmarGravacao = async (resultado) => {
    if (!corpo.chave_idempotencia) return resultado;
    if (resultado && resultado.configurado === false) return resultado;
    if (resultado && resultado.ok === true &&
        Array.isArray(resultado.dados) && resultado.dados.length) {
      return resultado;
    }
    const existentes = await preChecarChave();
    if (existentes.length) {
      return { ok: true, configurado: true, dados: existentes,
        confirmadoPorChave: true };
    }
    const erro = new Error("historico_persistencia_nao_confirmada");
    erro.codigo = "historico_persistencia_nao_confirmada";
    throw erro;
  };
  const gravarSemIndiceChave = async () => {
    if (corpo.chave_idempotencia) {
      const existentes = await preChecarChave(); // falhou: propaga, nao grava
      if (existentes.length) {
        return { ok: true, configurado: true, dados: existentes, duplicado: true };
      }
    }
    try {
      return confirmarGravacao(await post(corpo, corpo.id ? "id" : null));
    } catch (erroPost) {
      // Conflito/duplicidade na gravacao: confirmar pela chave.
      // Existe = duplicado confirmado; nao existe ou leitura
      // incerta = propagar (nunca remover a chave e regravar).
      const msgPost = String((erroPost && erroPost.message) || erroPost);
      if (!corpo.chave_idempotencia ||
          !/23505|duplicate|duplicad|conflict|chave_idempotencia/i.test(msgPost)) throw erroPost;
      const existentes = await preChecarChave();
      if (existentes.length) {
        return { ok: true, configurado: true, dados: existentes, duplicado: true };
      }
      throw erroPost;
    }
  };
  if (corpo.chave_idempotencia && chaveConflitoIndisponivel) {
    return gravarSemIndiceChave();
  }
  try { return confirmarGravacao(await post(corpo, conflitoChave())); }
  catch (erro) {
    const msg = String((erro && erro.message) || erro);
    if (/42P10|no unique or exclusion constraint/i.test(msg)) {
      // Sem indice compativel com on_conflict=chave_idempotencia:
      // nao repetir a requisicao condenada a cada envio.
      chaveConflitoIndisponivel = true;
      return gravarSemIndiceChave();
    }
    // Erro citando a chave (duplicidade/coluna/conflito): nao
    // remover a chave nem regravar sem idempotencia. Se for
    // duplicidade confirmavel pela leitura, devolve duplicado.
    if (/chave_idempotencia/i.test(msg) && corpo.chave_idempotencia &&
        /23505|duplicate|duplicad|conflict/i.test(msg)) {
      const existentes = await preChecarChave();
      if (existentes.length) {
        return { ok: true, configurado: true, dados: existentes, duplicado: true };
      }
      throw erro;
    }
    if (/chave_idempotencia/i.test(msg)) throw erro;
    if (!/usuario/i.test(msg)) throw erro;
    delete corpo.usuario; return confirmarGravacao(await post(corpo, conflitoChave()));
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

// Dedupe UNICO de exibicao sobre a lista ja mesclada (local +
// Supabase normalizados). Nenhum registro de auditoria e apagado:
// duplicata antiga some so da resposta. Aprovada x simulada do mesmo
// item sao eventos distintos (tipo/status na chave); duas execucoes
// com identidade forte disjunta nunca colapsam no fuzzy legado.
function deduplicarExibicao(itens) {
  const norm = (v) => String(v == null ? '' : v).trim().toLowerCase()
    .replace(/\s*[-–—|]\s*r\$\s*[\d.]+(?:,\d{2})?\s*$/i, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\s+/g, ' ').trim();
  const aliasesDe = (e) => [e.chaveEvento, e.eventoId, e.id,
    e.chave_idempotencia].filter(Boolean).map(String);
  const vistosAlias = new Set();
  const mantidos = [];
  const saida = [];
  for (const e of Array.isArray(itens) ? itens : []) {
    if (!e || typeof e !== 'object') continue;
    const aliases = aliasesDe(e);
    if (aliases.some((a) => vistosAlias.has(a))) continue;
    const item = {
      usuario: norm(e.usuario), status: norm(e.status),
      tipo: norm(e.tipo), titulo: norm(e.titulo),
      aprovacaoId: String(e.aprovacaoId || ''),
      grupo: norm(e.grupoNome || e.grupoJid || e.grupo_jid),
      motivo: norm(e.motivo),
      em: Date.parse(e.em || e.criado_em || ''),
      forte: aliases.length > 0
    };
    const dup = mantidos.some((l) => {
      // Identidade forte disjunta nao prova execucao distinta quando
      // o mesmo evento foi registrado por duas rotas (local/Supabase,
      // retry, duplo toque) com UUID/chave diferentes: a semantica
      // completa dentro da janela curta e duplicata de EXIBICAO.
      // Registros originais de auditoria nunca sao apagados.
      if (l.status !== item.status) return false;
      if (l.tipo && item.tipo && l.tipo !== item.tipo) return false;
      if (l.usuario && item.usuario && l.usuario !== item.usuario) return false;
      if (l.titulo !== item.titulo) return false;
      if (l.aprovacaoId && item.aprovacaoId &&
          l.aprovacaoId !== item.aprovacaoId) return false;
      if (l.grupo && item.grupo && l.grupo !== item.grupo) return false;
      if (l.motivo !== item.motivo) return false;
      // Aprovacao registrada e unica por aprovacaoId+usuario, sem janela.
      if (item.status === 'aprovada' && item.aprovacaoId &&
          l.aprovacaoId === item.aprovacaoId) return true;
      return Number.isFinite(l.em) && Number.isFinite(item.em) &&
        Math.abs(l.em - item.em) <= 120000;
    });
    if (dup) continue;
    aliases.forEach((a) => vistosAlias.add(a));
    mantidos.push(item);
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

// Pagina de eventos de tipos especificos de UM usuario (Meus Links
// duravel). limit/offset explicitos: quem chama percorre todas as
// paginas, sem teto silencioso.
async function listarTipoPagina(usuario, tipos, limite, deslocamento, deps) {
  const n = Math.min(Math.max(parseInt(limite, 10) || 100, 1), 1000);
  const off = Math.max(parseInt(deslocamento, 10) || 0, 0);
  const listaTipos = (tipos || []).map((t) => String(t).replace(/[^a-z0-9_]/gi, '')).filter(Boolean);
  const caminho = TABELA + "?select=id,tipo,status,oferta_id,grupo_jid,usuario,chave_idempotencia,detalhe,criado_em" +
    "&usuario=eq." + encodeURIComponent(String(usuario || "")) +
    "&tipo=in.(" + listaTipos.join(",") + ")" +
    "&order=criado_em.asc&limit=" + n + "&offset=" + off;
  return chamar(caminho, { method: "GET" }, deps);
}

module.exports = { TABELA, configuracao, status, registrar, listar, listarTipoPagina, buscarPorMarcador, deduplicarEventos, deduplicarExibicao };
