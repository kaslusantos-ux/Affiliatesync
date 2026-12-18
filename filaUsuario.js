'use strict';

// Fila de ofertas aprovadas no servidor, separada por usuario (conta).
// Mesma conta em celular/tablet/computador le a mesma fila; outra conta
// nunca le nem apaga a fila alheia. Item com envio confirmado (estado
// "enviada") sai da fila; pendente/erro/duvidosa/nao selecionada fica.
// Persistencia: tabela fila_aprovadas no Supabase (migracao aditiva em
// supabase/migrations/20261218_fila_por_usuario.sql). Sem tabela/sem
// configuracao, cai para memoria do processo sem quebrar o painel.

const crypto = require('crypto');

const LIMITE_ITENS = 100;
const USUARIO_LEGADO = 'lucas-barbara';

function normalizarUsuario(valor) {
  const usuario = String(valor || '').trim().toLowerCase();
  return /^[a-z0-9][a-z0-9._-]{0,63}$/.test(usuario) ? usuario : '';
}

function produtoDoItem(item) {
  if (!item || typeof item !== 'object') return {};
  return item.p || item.oferta || item;
}

function tituloDoItem(item) {
  const p = produtoDoItem(item);
  return String(p.titulo || p.nome || item.titulo || '').trim();
}

function estadoDoItem(item) {
  return String((item && (item.estado || item.status)) || 'pendente').trim().toLowerCase();
}

function chaveDoItem(item) {
  const p = produtoDoItem(item);
  return String(p.id || p.link || p.url || p.linkOriginal || tituloDoItem(item) || '').trim();
}

function idDoItem(item) {
  return crypto.createHash('sha256').update(chaveDoItem(item)).digest('hex').slice(0, 32);
}

// Remove enviadas, duplicados e itens invalidos. Mantem pendente, erro,
// duvidosa e nao selecionada exatamente como estavam (inclusive a ordem).
function limparFila(itens) {
  if (!Array.isArray(itens)) return [];
  const vistos = new Set();
  const saida = [];
  for (const bruto of itens) {
    if (!bruto || typeof bruto !== 'object') continue;
    if (estadoDoItem(bruto) === 'enviada') continue;
    if (!chaveDoItem(bruto)) continue;
    const id = idDoItem(bruto);
    if (vistos.has(id)) continue;
    vistos.add(id);
    let item;
    try { item = JSON.parse(JSON.stringify(bruto)); } catch (e) { continue; }
    item.estado = estadoDoItem(bruto);
    item.selecionada = !!bruto.selecionada;
    saida.push(item);
    if (saida.length >= LIMITE_ITENS) break;
  }
  return saida;
}

// Aplica resultados de um lote: so "enviada" confirmada sai da fila.
// Erro, duvidosa, pulada e pendente permanecem para revisao/reenvio.
function reconciliarResultados(fila, resultados) {
  let restante = Array.isArray(fila) ? fila.slice() : [];
  const removidas = [];
  const mantidas = [];
  for (const resultado of Array.isArray(resultados) ? resultados : []) {
    if (!resultado || estadoDoItem(resultado) !== 'enviada') {
      if (resultado) mantidas.push(resultado);
      continue;
    }
    const titulo = String(resultado.titulo || '').trim();
    const indice = restante.findIndex((item) => tituloDoItem(item) === titulo);
    if (indice >= 0) removidas.push(restante.splice(indice, 1)[0]);
  }
  return { fila: limparFila(restante), removidas, mantidas };
}

// Item de lote_itens pertence ao usuario gravado em oferta._usuario.
// Item legado (sem dono, anterior a esta etapa) so pertence a conta
// principal, para nao vazar para operadores nem sumir em silencio.
function pertenceAoUsuario(item, usuario) {
  const dono = normalizarUsuario(item && item.oferta && item.oferta._usuario);
  const quem = normalizarUsuario(usuario);
  if (!quem) return false;
  return dono ? dono === quem : quem === USUARIO_LEGADO;
}

function criarRepositorioMemoria() {
  const porUsuario = new Map();
  return {
    fonte: 'memoria',
    async carregar(usuario) { return limparFila(porUsuario.get(usuario) || []); },
    async salvar(usuario, itens) {
      const fila = limparFila(itens);
      porUsuario.set(usuario, fila);
      return fila;
    }
  };
}

function configuracaoSupabase(opcoes) {
  const env = (opcoes && opcoes.env) || process.env;
  const url = String(env.SUPABASE_URL || '').replace(/\/$/, '');
  const chave = String(env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_KEY || '');
  return url && chave ? { url, chave } : null;
}

function criarRepositorioSupabase(opcoes) {
  const config = configuracaoSupabase(opcoes);
  if (!config) return null;
  const buscar = (opcoes && opcoes.fetch) || global.fetch;
  if (typeof buscar !== 'function') return null;
  const base = config.url + '/rest/v1/fila_aprovadas';
  const cabecalhos = {
    apikey: config.chave,
    Authorization: 'Bearer ' + config.chave,
    'Content-Type': 'application/json'
  };
  async function chamar(url, init) {
    const resposta = await buscar(url, Object.assign({}, init, {
      headers: Object.assign({}, cabecalhos, (init && init.headers) || {})
    }));
    if (!resposta.ok) throw new Error('fila_aprovadas HTTP ' + resposta.status);
    return resposta;
  }
  return {
    fonte: 'supabase',
    async carregar(usuario) {
      const url = base + '?usuario=eq.' + encodeURIComponent(usuario) +
        '&select=item&order=posicao.asc';
      const resposta = await chamar(url, { method: 'GET' });
      const linhas = await resposta.json();
      return limparFila((Array.isArray(linhas) ? linhas : []).map((linha) => linha.item));
    },
    async salvar(usuario, itens) {
      const fila = limparFila(itens);
      const agora = new Date().toISOString();
      const linhas = fila.map((item, posicao) => ({
        usuario, id: idDoItem(item), posicao, item, atualizado_em: agora
      }));
      if (linhas.length) {
        await chamar(base + '?on_conflict=usuario,id', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: JSON.stringify(linhas)
        });
      }
      const ids = linhas.map((linha) => '"' + linha.id + '"').join(',');
      const filtro = linhas.length
        ? '?usuario=eq.' + encodeURIComponent(usuario) + '&id=not.in.(' + ids + ')'
        : '?usuario=eq.' + encodeURIComponent(usuario);
      await chamar(base + filtro, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
      return fila;
    }
  };
}

function criarServicoFila(opcoes) {
  const memoria = criarRepositorioMemoria();
  const supabase = criarRepositorioSupabase(opcoes);
  async function comFallback(operacao) {
    if (!supabase) return { valor: await operacao(memoria), fonte: 'memoria' };
    try {
      return { valor: await operacao(supabase), fonte: 'supabase' };
    } catch (erro) {
      return { valor: await operacao(memoria), fonte: 'memoria', aviso: String(erro.message || erro) };
    }
  }
  return {
    async carregarFila(usuarioBruto) {
      const usuario = normalizarUsuario(usuarioBruto);
      if (!usuario) throw new Error('usuario invalido');
      const r = await comFallback((repo) => repo.carregar(usuario));
      return { usuario, fila: r.valor, fonte: r.fonte, aviso: r.aviso || null };
    },
    async salvarFila(usuarioBruto, itens) {
      const usuario = normalizarUsuario(usuarioBruto);
      if (!usuario) throw new Error('usuario invalido');
      const r = await comFallback((repo) => repo.salvar(usuario, itens));
      // Espelha em memoria para leitura imediata mesmo se o Supabase cair depois.
      await memoria.salvar(usuario, r.valor);
      return { usuario, fila: r.valor, fonte: r.fonte, aviso: r.aviso || null };
    },
    async removerEnviadas(usuarioBruto, resultados) {
      const atual = await this.carregarFila(usuarioBruto);
      const reconciliada = reconciliarResultados(atual.fila, resultados);
      const salva = await this.salvarFila(atual.usuario, reconciliada.fila);
      return {
        usuario: atual.usuario,
        fila: salva.fila,
        removidas: reconciliada.removidas.map(tituloDoItem),
        fonte: salva.fonte
      };
    }
  };
}

const servico = criarServicoFila();

module.exports = {
  LIMITE_ITENS,
  USUARIO_LEGADO,
  normalizarUsuario,
  tituloDoItem,
  estadoDoItem,
  idDoItem,
  limparFila,
  reconciliarResultados,
  pertenceAoUsuario,
  carregarFila: (usuario) => servico.carregarFila(usuario),
  salvarFila: (usuario, itens) => servico.salvarFila(usuario, itens),
  removerEnviadas: (usuario, resultados) => servico.removerEnviadas(usuario, resultados),
  __test: { criarRepositorioMemoria, criarRepositorioSupabase, criarServicoFila }
};
