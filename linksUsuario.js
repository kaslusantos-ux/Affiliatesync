'use strict';
// Meus Links por operador (isolamento integral).
// OS-003 ajustes: persistencia duravel sem descarte silencioso.
// Com Supabase: eventos meus_link em historico_eventos (idempotentes)
// + itens enviada de lote_itens + arquivo legado (leitura). Exclusao
// e ordem sao eventos; nada e apagado do historico. Sem Supabase:
// arquivo local SEM o corte de 500. Listagem paginada com total;
// leitura das fontes percorre todas as paginas, sem teto silencioso.
const fs = require('fs');
const path = require('path');
const { usuarioId, podeEnviarOficial } = require('./separacaoUsuario');
const supabaseHistorico = require('./supabaseHistorico');
const DIR = process.env.LINKS_DIR || path.join(__dirname, '.links-usuario');
const POR_PAGINA_PADRAO = 50;
const POR_PAGINA_MAX = 100;
function arquivo(u) { return path.join(DIR, usuarioId(u) + '.json'); }
function listar(u) {
  try {
    const lista = JSON.parse(fs.readFileSync(arquivo(u), 'utf8'));
    return Array.isArray(lista) ? lista : [];
  } catch (e) { return []; }
}
function salvarLista(u, lista) {
  fs.mkdirSync(DIR, { recursive: true });
  const limpa = (lista || []).map((x, i) =>
    Object.assign({}, x, { usuarioId: usuarioId(u), ordem: i }));
  fs.writeFileSync(arquivo(u), JSON.stringify(limpa, null, 2));
  return limpa;
}
function novoId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
function chaveLink(item) {
  if (!item) return null;
  if (item.aprovacaoId) return 'aprovacao:' + item.aprovacaoId;
  const url = String(item.url || item.link || '').split('?')[0].toLowerCase();
  return url ? 'url:' + url : null;
}
function normalizarRegistro(u, item, origemPadrao) {
  const bruto = item || {};
  return Object.assign({}, bruto, {
    id: bruto.id || novoId(),
    titulo: bruto.titulo || bruto.title || bruto.nome || 'Link',
    url: bruto.url || bruto.link || '',
    link: bruto.link || bruto.url || '',
    origem: bruto.origem || origemPadrao || 'manual',
    criadaEm: bruto.criadaEm || bruto.criadoEm || bruto.enviadoEm || new Date().toISOString(),
    usuarioId: usuarioId(u)
  });
}
function mesclarLinks(entrada) {
  const dados = entrada || {};
  const excluidos = new Set((dados.excluidos || []).map(String));
  const vistos = new Map();
  const saida = [];
  const fontes = [].concat(dados.eventos || [], dados.loteItens || [], dados.legado || []);
  for (const bruto of fontes) {
    if (!bruto) continue;
    const item = normalizarRegistro({ id: dados.usuario }, bruto);
    if (excluidos.has(String(item.id))) continue;
    const chave = chaveLink(item);
    if (chave && excluidos.has(chave)) continue;
    if (chave && vistos.has(chave)) {
      const existente = vistos.get(chave);
      if (!existente.preco && item.preco) existente.preco = item.preco;
      continue;
    }
    if (chave) vistos.set(chave, item);
    saida.push(item);
  }
  const ordem = Array.isArray(dados.ordem) ? dados.ordem.map(String) : [];
  if (ordem.length) {
    const posicao = new Map(ordem.map((id, i) => [id, i]));
    saida.sort((a, b) => {
      const pa = posicao.has(String(a.id)) ? posicao.get(String(a.id)) : Infinity;
      const pb = posicao.has(String(b.id)) ? posicao.get(String(b.id)) : Infinity;
      return pa - pb;
    });
  }
  return saida.map((x, i) => Object.assign({}, x, { ordem: i }));
}
function paginar(lista, opcoes) {
  const o = opcoes || {};
  const porPagina = Math.min(POR_PAGINA_MAX, Math.max(1, parseInt(o.porPagina, 10) || POR_PAGINA_PADRAO));
  const total = (lista || []).length;
  const totalPaginas = Math.max(1, Math.ceil(total / porPagina));
  const pagina = Math.min(totalPaginas, Math.max(1, parseInt(o.pagina, 10) || 1));
  const inicio = (pagina - 1) * porPagina;
  return {
    links: (lista || []).slice(inicio, inicio + porPagina),
    total, pagina, porPagina, totalPaginas,
    temProxima: pagina < totalPaginas, temAnterior: pagina > 1
  };
}
function supabaseConfigurado(deps) {
  return supabaseHistorico.configuracao(deps && deps.env).configurado;
}
async function registrarEvento(u, tipo, registro, deps) {
  const usuario = usuarioId(u);
  const chave = 'meus-link:' + usuario + ':' + tipo + ':' +
    (registro.chaveIdempotencia || registro.id || chaveLink(registro) || novoId());
  const r = await supabaseHistorico.registrar({
    tipo, status: registro.status || null, usuario,
    grupoJid: registro.destinoJid || null,
    chaveIdempotencia: chave,
    detalhe: Object.assign({}, registro, { usuario })
  }, deps);
  if (r && r.configurado === false) throw new Error('Supabase nao configurado para Meus Links duravel.');
  return r;
}
async function lerTodasPaginas(buscarPagina) {
  const todos = [];
  const tamanho = 500;
  for (let deslocamento = 0; ; deslocamento += tamanho) {
    const pagina = await buscarPagina(tamanho, deslocamento);
    const linhas = Array.isArray(pagina) ? pagina : [];
    todos.push(...linhas);
    if (linhas.length < tamanho) break;
  }
  return todos;
}
async function listarDuravel(u, deps) {
  const usuario = usuarioId(u);
  const eventosBrutos = await lerTodasPaginas(async (limite, deslocamento) => {
    const r = await supabaseHistorico.listarTipoPagina(
      usuario, ['meus_link', 'meus_link_excluido', 'meus_link_ordem'],
      limite, deslocamento, deps);
    return (r && r.dados) || [];
  });
  const eventos = [];
  const excluidos = [];
  let ordem = [];
  let ordemEm = '';
  for (const e of eventosBrutos) {
    const d = (e && e.detalhe) || {};
    if ((d.usuario || e.usuario) !== usuario) continue;
    if (e.tipo === 'meus_link') eventos.push(d);
    else if (e.tipo === 'meus_link_excluido') {
      if (d.id) excluidos.push(String(d.id));
      if (d.chave) excluidos.push(String(d.chave));
    } else if (e.tipo === 'meus_link_ordem') {
      const quando = String(d.em || e.criado_em || '');
      if (quando >= ordemEm && Array.isArray(d.ids)) { ordemEm = quando; ordem = d.ids; }
    }
  }
  let loteItens = [];
  try {
    const loteEstado = require('./loteEstado');
    const linhas = await lerTodasPaginas((limite, deslocamento) =>
      loteEstado.listarItensUsuarioPagina(usuario,
        { status: 'enviada', limite, deslocamento }, deps));
    // Item simulado nunca vira historico real de Meus Links.
    loteItens = linhas.filter((item) => {
      const o = item.oferta || {};
      return o._modo !== 'simulacao' && o._simulacao !== true &&
        o._destinoJid !== 'homologacao-simulacao';
    }).map((item) => {
      const oferta = item.oferta || {};
      const url = oferta.linkAfiliado || oferta.offerLink || oferta.link || oferta.url || '';
      return {
        id: 'lote:' + item.id,
        titulo: oferta.titulo || 'Oferta enviada',
        url, link: url,
        aprovacaoId: oferta.aprovacaoId || null,
        preco: oferta.preco != null ? oferta.preco : null,
        destinoJid: oferta._destinoJid || null,
        enviadoEm: item.enviado_em || null,
        criadaEm: item.enviado_em || item.criado_em || null,
        origem: 'envio-confirmado'
      };
    }).filter((x) => x.url || x.aprovacaoId);
  } catch (e) {
    console.error('[meus-links] lote_itens indisponivel:', e && e.message);
  }
  return mesclarLinks({ usuario, eventos, loteItens, legado: listar(u), excluidos, ordem });
}
// Cache curto da lista mesclada por operador: paginar (Anterior/
// Proxima) nao relê nem reprocessa todo o historico a cada pagina.
// Invalidado em qualquer escrita (adicionar/excluir/reordenar/envio
// confirmado); TTL curto cobre escrita de outro processo. Historico
// legado continua incluido na mescla (nunca apagado).
const CACHE_TTL_MS = 30000;
const cacheLinks = new Map();
let consultasDuraveis = 0;
function invalidarCacheLinks(u) { cacheLinks.delete(usuarioId(u)); }
async function listaMesclada(u, deps) {
  const usuario = usuarioId(u);
  const agora = deps && deps.agora ? deps.agora() : Date.now();
  const hit = cacheLinks.get(usuario);
  if (hit && agora - hit.em < CACHE_TTL_MS) return hit.promessa;
  consultasDuraveis += 1;
  const promessa = listarDuravel(u, deps).catch((e) => {
    cacheLinks.delete(usuario); throw e;
  });
  cacheLinks.set(usuario, { em: agora, promessa });
  return promessa;
}
async function listarAsync(u, opcoes, deps) {
  const duravel = supabaseConfigurado(deps);
  const lista = duravel ? await listaMesclada(u, deps) : listar(u);
  return Object.assign(paginar(lista, opcoes), {
    fonte: duravel ? 'supabase' : 'arquivo-local', duravel
  });
}
async function adicionarAsync(u, item, deps) {
  const registro = normalizarRegistro(u,
    Object.assign({ criadoEm: new Date().toISOString() }, item), 'manual');
  if (!supabaseConfigurado(deps)) {
    return { lista: salvarLista(u, listar(u).concat([registro])), registro };
  }
  await registrarEvento(u, 'meus_link', registro, deps);
  invalidarCacheLinks(u);
  return { registro };
}
function adicionar(u, item) {
  const registro = normalizarRegistro(u,
    Object.assign({ id: Date.now().toString(36), criadoEm: new Date().toISOString() }, item), 'manual');
  return salvarLista(u, listar(u).concat([registro]));
}
async function excluirAsync(u, ids, deps) {
  const alvo = (ids || []).map(String);
  if (!supabaseConfigurado(deps)) {
    const set = new Set(alvo);
    return { lista: salvarLista(u, listar(u).filter((x) => !set.has(String(x.id)))) };
  }
  const atuais = await listarDuravel(u, deps);
  for (const id of alvo) {
    const item = atuais.find((x) => String(x.id) === id);
    await registrarEvento(u, 'meus_link_excluido', {
      id, chave: item ? chaveLink(item) : null,
      em: new Date().toISOString(),
      chaveIdempotencia: 'excluir:' + id + ':' + Date.now().toString(36)
    }, deps);
  }
  return {};
}
function excluir(u, ids) {
  const set = new Set((ids || []).map(String));
  return salvarLista(u, listar(u).filter((x) => !set.has(String(x.id))));
}
async function reordenarAsync(u, ids, deps) {
  if (!supabaseConfigurado(deps)) return { lista: reordenar(u, ids) };
  await registrarEvento(u, 'meus_link_ordem', {
    ids: (ids || []).map(String),
    em: new Date().toISOString(),
    chaveIdempotencia: 'ordem:' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
  }, deps);
  invalidarCacheLinks(u);
  return {};
}
function reordenar(u, ids) {
  const mapa = new Map(listar(u).map((x) => [String(x.id), x]));
  const ordenada = (ids || []).map((id) => mapa.get(String(id))).filter(Boolean);
  listar(u).forEach((x) => {
    if (!ordenada.some((y) => String(y.id) === String(x.id))) ordenada.push(x);
  });
  return salvarLista(u, ordenada);
}
async function registrarEnviadaAsync(u, item, deps) {
  const registro = normalizarRegistro(u,
    Object.assign({ origem: 'envio-confirmado' }, item), 'envio-confirmado');
  if (!supabaseConfigurado(deps)) {
    const lista = listar(u);
    const chave = chaveLink(registro);
    if (chave && lista.some((x) => chaveLink(x) === chave && x.origem === 'envio-confirmado')) {
      return { lista, registrado: false, duravel: false };
    }
    return { lista: salvarLista(u, lista.concat([registro])), registrado: true, duravel: false };
  }
  registro.chaveIdempotencia = chaveLink(registro) || ('link:' + (registro.url || registro.id));
  await registrarEvento(u, 'meus_link', Object.assign({ status: 'enviada' }, registro), deps);
  invalidarCacheLinks(u);
  return { registrado: true, duravel: true };
}
function registrarEnviada(u, item) {
  const lista = listar(u);
  const registro = normalizarRegistro(u,
    Object.assign({ origem: 'envio-confirmado' }, item), 'envio-confirmado');
  const chave = chaveLink(registro);
  if (chave && lista.some((x) =>
    (x.aprovacaoId && registro.aprovacaoId && x.aprovacaoId === registro.aprovacaoId) ||
    (registro.link && x.link === registro.link && x.origem === 'envio-confirmado'))) {
    return { lista, registrado: false };
  }
  return { lista: salvarLista(u, lista.concat([registro])), registrado: true };
}
function registrarRotas(app, deps) {
  const sessao = deps && deps.sessaoValida;
  const usuarioDe = deps && deps.usuarioDaSessao;
  function auth(req, res, next) {
    if (sessao && sessao(req) === false) return res.status(401).json({ ok: false });
    req.usuarioPainel = usuarioDe ? usuarioDe(req) : { id: null, papel: 'operador' };
    next();
  }
  async function responderPagina(req, res) {
    const pagina = await listarAsync(req.usuarioPainel, {
      pagina: req.query && req.query.pagina,
      porPagina: req.query && req.query.porPagina
    }, deps);
    res.json(Object.assign({ ok: true, oficial: podeEnviarOficial(req.usuarioPainel) }, pagina));
  }
  const erro = (res, msg) => res.status(500).json({ ok: false, erro: msg });
  app.get('/api/meus-links', auth, async (req, res) => {
    try { await responderPagina(req, res); } catch (e) { erro(res, 'Não foi possível ler Meus Links agora.'); }
  });
  app.post('/api/meus-links', auth, async (req, res) => {
    try { await adicionarAsync(req.usuarioPainel, req.body || {}, deps); await responderPagina(req, res); }
    catch (e) { erro(res, 'Não foi possível salvar o link agora.'); }
  });
  app.post('/api/meus-links/excluir', auth, async (req, res) => {
    try { await excluirAsync(req.usuarioPainel, (req.body || {}).ids, deps); await responderPagina(req, res); }
    catch (e) { erro(res, 'Não foi possível excluir agora.'); }
  });
  app.post('/api/meus-links/ordem', auth, async (req, res) => {
    try { await reordenarAsync(req.usuarioPainel, (req.body || {}).ids, deps); await responderPagina(req, res); }
    catch (e) { erro(res, 'Não foi possível reordenar agora.'); }
  });
  app.post('/api/meus-links/revalidar', auth, async (req, res) => {
    try {
      const todos = supabaseConfigurado(deps)
        ? await listarDuravel(req.usuarioPainel, deps) : listar(req.usuarioPainel);
      const ids = ((req.body || {}).ids || []).map(String);
      res.json({
        ok: true,
        revalidados: todos.filter((x) => ids.includes(String(x.id))).map((x) => ({
          id: x.id, precoSalvo: x.preco || null, preco: x.preco || null,
          conferido: false,
          motivo: 'Preço salvo não conferido agora; a reconfirmação acontece na aprovação/envio.'
        }))
      });
    } catch (e) { erro(res, 'Não foi possível ler os links agora.'); }
  });
}
module.exports = {
  listar, salvarLista, adicionar, excluir, reordenar, registrarRotas,
  registrarEnviada, registrarEnviadaAsync, adicionarAsync, excluirAsync,
  reordenarAsync, listarAsync, listarDuravel, mesclarLinks, paginar,
  chaveLink, POR_PAGINA_PADRAO, POR_PAGINA_MAX, invalidarCacheLinks,
  __test: { consultasDuraveis: () => consultasDuraveis,
    limparCache: () => cacheLinks.clear() }
};
