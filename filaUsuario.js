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
  return String(p.productName || p.titulo || p.nome || item.titulo || '').trim();
}

function estadoDoItem(item) {
  return String((item && (item.estado || item.status)) || 'pendente').trim().toLowerCase();
}

function chaveDoItem(item) {
  const p = produtoDoItem(item);
  const snap = (item && item.precoSnapshot) || p.precoSnapshot || {};
  const base = String(p.id || snap.anuncioId || p.itemId || p.productLink || p.offerLink ||
    snap.linkAfiliado || p.link || p.url || p.linkOriginal || tituloDoItem(item) || '').trim();
  // Aprovacao e variacao distintas do mesmo produto sao itens distintos.
  const aprovacaoId = aprovacaoDoItem(item);
  const variacao = snap.variacaoId || p.variacaoId || p.modelId || p.variationId || '';
  const shop = snap.shopId || p.shopId || '';
  return [base, shop ? 'loja:' + shop : '', variacao ? 'variacao:' + variacao : '',
    aprovacaoId ? 'aprovacao:' + aprovacaoId : ''].filter(Boolean).join('|');
}

function idDoItem(item) {
  return crypto.createHash('sha256').update(chaveDoItem(item)).digest('hex').slice(0, 32);
}

function limparFilaComRelatorio(itens) {
  const saida = [];
  let descartados = 0;
  if (!Array.isArray(itens)) return { fila: saida, descartados, limiteAtingido: false };
  const vistos = new Set();
  for (const bruto of itens) {
    if (!bruto || typeof bruto !== 'object') { descartados++; continue; }
    if (estadoDoItem(bruto) === 'enviada') { descartados++; continue; }
    if (!chaveDoItem(bruto)) { descartados++; continue; }
    const id = idDoItem(bruto);
    if (vistos.has(id)) { descartados++; continue; }
    if (saida.length >= LIMITE_ITENS) { descartados++; continue; }
    vistos.add(id);
    let item;
    try { item = JSON.parse(JSON.stringify(bruto)); } catch (e) { descartados++; continue; }
    item.estado = estadoDoItem(bruto);
    item.selecionada = !!bruto.selecionada;
    item.idFila = id;
    saida.push(item);
  }
  return { fila: saida, descartados, limiteAtingido: saida.length >= LIMITE_ITENS && descartados > 0 };
}
function limparFila(itens) { return limparFilaComRelatorio(itens).fila; }

function aprovacaoDoItem(item) {
  if (!item || typeof item !== 'object') return null;
  const p = item.p || item.oferta || {};
  return item.aprovacaoId || p.aprovacaoId || null;
}

function reconciliarResultados(fila, resultados) {
  let restante = Array.isArray(fila) ? fila.slice() : [];
  const removidas = [];
  const mantidas = [];
  for (const resultado of Array.isArray(resultados) ? resultados : []) {
    if (!resultado || estadoDoItem(resultado) !== 'enviada') {
      if (resultado) mantidas.push(resultado);
      continue;
    }
    // Remove exatamente a aprovacao enviada; titulo repetido de outra
    // oferta/aprovacao nunca sai da fila por engano. Titulo so e
    // reserva para resultado legado sem aprovacaoId.
    const aprovacaoId = resultado.aprovacaoId || null;
    const titulo = String(resultado.titulo || '').trim();
    const indice = aprovacaoId
      ? restante.findIndex((item) => aprovacaoDoItem(item) === aprovacaoId)
      : restante.findIndex((item) => tituloDoItem(item) === titulo);
    if (indice >= 0) removidas.push(restante.splice(indice, 1)[0]);
  }
  return { fila: limparFila(restante), removidas, mantidas };
}

function pertenceAoUsuario(item, usuario) {
  const dono = normalizarUsuario(item && item.oferta && item.oferta._usuario);
  const quem = normalizarUsuario(usuario);
  if (!quem) return false;
  return dono ? dono === quem : quem === USUARIO_LEGADO;
}


function snapshotsIguaisFila(a, b) {
  try { return require('./envioSeguro').snapshotsIguais(a, b); }
  catch (e) { return JSON.stringify(a) === JSON.stringify(b); }
}
async function sanearAprovacoes(itens, usuario, opcoes) {
  const registro = require('./registroOperacional');
  const ambiente = require('./ambienteHomologacao');
  const saida = [];
  for (const bruto of Array.isArray(itens) ? itens : []) {
    if (!bruto || typeof bruto !== 'object') { saida.push(bruto); continue; }
    const item = JSON.parse(JSON.stringify(bruto));
    const p = produtoDoItem(item);
    const alvos = [item, p].filter((x, i, arr) => x && typeof x === 'object' && arr.indexOf(x) === i);
    // Flag de simulacao fabricada nao sobrevive ao salvamento.
    if (!ambiente.ehOfertaSimulada(p) && !ambiente.ehOfertaSimulada(item)) {
      for (const alvo of alvos) {
        if (alvo.simuladaHomologacao === true) delete alvo.simuladaHomologacao;
        if (alvo.origem === 'simulacao-homologacao') delete alvo.origem;
      }
    }
    const aprovacaoId = aprovacaoDoItem(item);
    const snapshot = item.precoSnapshot || p.precoSnapshot || null;
    const mensagem = item.mensagemAprovada || p.mensagemAprovada || null;
    if (aprovacaoId || mensagem || (snapshot && item.etapaOferta === 'aprovada')) {
      let comprovada = false;
      if (aprovacaoId && snapshot && mensagem) {
        try {
          const reg = await registro.buscarAprovacao(aprovacaoId, opcoes);
          comprovada = Boolean(reg && reg.usuario === usuario &&
            reg.mensagem === mensagem && snapshotsIguaisFila(reg.snapshot, snapshot));
        } catch (e) { comprovada = false; }
      }
      if (!comprovada) {
        for (const alvo of alvos) {
          delete alvo.aprovacaoId;
          delete alvo.mensagemAprovada;
          delete alvo.aprovadoEm;
          delete alvo.aprovadoPor;
          if (alvo.etapaOferta === 'aprovada') alvo.etapaOferta = 'coletada';
          if (alvo.estado === 'aprovada') alvo.estado = 'pendente';
          alvo.exigeNovaAprovacao = true;
          alvo.motivoNovaAprovacao = 'aprovacao_nao_comprovada';
        }
      }
    }
    saida.push(item);
  }
  return saida;
}
function criarRepositorioMemoria() {
  const porUsuario = new Map();
  return {
    fonte: 'memoria',
    async carregar(usuario) {
      const registro = porUsuario.get(usuario);
      return {
        fila: limparFila(registro ? registro.fila : []),
        atualizadoEm: registro ? registro.atualizadoEm : null
      };
    },
    async salvar(usuario, itens) {
      const fila = limparFila(itens);
      const atualizadoEm = new Date().toISOString();
      porUsuario.set(usuario, { fila, atualizadoEm });
      return { fila, atualizadoEm };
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
        '&select=item,atualizado_em&order=posicao.asc';
      const resposta = await chamar(url, { method: 'GET' });
      const linhas = await resposta.json();
      const lista = Array.isArray(linhas) ? linhas : [];
      const atualizadoEm = lista.reduce(
        (maior, linha) => (!maior || linha.atualizado_em > maior ? linha.atualizado_em : maior),
        null
      );
      return { fila: limparFila(lista.map((linha) => linha.item)), atualizadoEm };
    },
    async salvar(usuario, itens) {
      const fila = limparFila(itens);
      const atualizadoEm = new Date().toISOString();
      const linhas = fila.map((item, posicao) => ({
        usuario, id: idDoItem(item), posicao, item, atualizado_em: atualizadoEm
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
      return { fila, atualizadoEm };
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
  const servico = {
    async carregarFila(usuarioBruto) {
      const usuario = normalizarUsuario(usuarioBruto);
      if (!usuario) throw new Error('usuario invalido');
      const r = await comFallback((repo) => repo.carregar(usuario));
      return {
        usuario,
        fila: r.valor.fila,
        atualizadoEm: r.valor.atualizadoEm || null,
        fonte: r.fonte,
        aviso: r.aviso || null
      };
    },
    async salvarFila(usuarioBruto, itens, opcoesSalvar) {
      const usuario = normalizarUsuario(usuarioBruto);
      if (!usuario) throw new Error('usuario invalido');
      const base = opcoesSalvar && opcoesSalvar.baseAtualizadoEm;
      if (base) {
        const atual = await servico.carregarFila(usuario);
        if (atual.atualizadoEm && atual.atualizadoEm > base) {
          const erro = new Error('fila atualizada em outro aparelho');
          erro.codigo = 'FILA_DESATUALIZADA';
          erro.atual = atual;
          throw erro;
        }
      }
      // OS-001A ajuste CTO: _usuario vem da sessao (parametro do servidor), nunca do navegador.
      const itensCarimbados = (Array.isArray(itens) ? itens : []).map((item) => {
        if (!item || typeof item !== 'object') return item;
        const copia = Object.assign({}, item, { _usuario: usuario, usuario });
        if (copia.oferta && typeof copia.oferta === 'object') copia.oferta = Object.assign({}, copia.oferta, { _usuario: usuario, usuario });
        return copia;
      });
      const saneados = await sanearAprovacoes(itensCarimbados, usuario, opcoesSalvar);
      const relatorio = limparFilaComRelatorio(saneados);
      const r = await comFallback((repo) => repo.salvar(usuario, relatorio.fila));
      await memoria.salvar(usuario, r.valor.fila);
      const duravel = r.fonte !== 'memoria';
      return {
        usuario,
        fila: r.valor.fila,
        idsConfirmados: r.valor.fila.map((i) => i.idFila || idDoItem(i)),
        descartados: relatorio.descartados,
        limiteAtingido: relatorio.limiteAtingido,
        limiteItens: LIMITE_ITENS,
        duravel,
        atualizadoEm: r.valor.atualizadoEm || null,
        fonte: r.fonte,
        aviso: r.aviso || (duravel ? null : 'memoria_nao_duravel')
      };
    },
    async removerEnviadas(usuarioBruto, resultados) {
      const atual = await servico.carregarFila(usuarioBruto);
      const reconciliada = reconciliarResultados(atual.fila, resultados);
      const salva = await servico.salvarFila(atual.usuario, reconciliada.fila);
      return {
        usuario: atual.usuario,
        fila: salva.fila,
        atualizadoEm: salva.atualizadoEm,
        removidas: reconciliada.removidas.map(tituloDoItem),
        fonte: salva.fonte
      };
    }
  };
  return servico;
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
  limparFilaComRelatorio,
  sanearAprovacoes,
  reconciliarResultados,
  pertenceAoUsuario,
  carregarFila: (usuario) => servico.carregarFila(usuario),
  salvarFila: (usuario, itens, opcoes) => servico.salvarFila(usuario, itens, opcoes),
  removerEnviadas: (usuario, resultados) => servico.removerEnviadas(usuario, resultados),
  __test: { criarRepositorioMemoria, criarRepositorioSupabase, criarServicoFila }
};
