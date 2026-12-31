'use strict';
// OS-003 (31/12): fila/sincronizacao/recuperacao de lotes.
// Reproduz: excluidos ressuscitando de aparelho desatualizado,
// skip sem motivo visivel, dashboard contando nao confirmadas.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const fila = require('../filaUsuario');
const loteEstado = require('../loteEstado');
const loteAtual = require('../loteAtual');

global.window = {};
delete require.cache[require.resolve('../public/js/fila-usuario.js')];
require('../public/js/fila-usuario.js');
const cliente = global.window.FilaUsuario;

function item(titulo, aprovadoEm) {
  return { p: { titulo, link: 'https://exemplo.test/' + titulo },
    msg: 'oferta ' + titulo, estado: 'pendente', selecionada: true,
    aprovacaoId: 'ap-' + titulo, aprovadoEm: aprovadoEm || null };
}

test('servidor vazio com tombstone: local antigo nao ressuscita', () => {
  const local = [item('A', '2026-12-31T10:00:00Z'), item('B', null)];
  const mesclada = cliente.mesclar([], local, '2026-12-31T15:00:00Z');
  assert.deepEqual(mesclada, []);
});

test('aprovado offline depois da versao do servidor entra', () => {
  const local = [item('Nova', '2026-12-31T16:00:00Z'), item('Velha', '2026-12-31T10:00:00Z')];
  const mesclada = cliente.mesclar([item('Servidor')], local, '2026-12-31T15:00:00Z');
  assert.deepEqual(mesclada.map((i) => i.p.titulo), ['Servidor', 'Nova']);
});

test('dois aparelhos: exclusao num nao volta pelo outro', async () => {
  const servico = fila.__test.criarServicoFila({ env: {} });
  const s1 = await servico.salvarFila('lucas-barbara', [item('A'), item('B')]);
  // Aparelho 1 esvazia a fila com a base atual.
  const s2 = await servico.salvarFila('lucas-barbara', [],
    { baseAtualizadoEm: s1.atualizadoEm });
  assert.deepEqual(s2.fila, []);
  assert.ok(s2.atualizadoEm, 'fila vazia mantem versao (tombstone)');
  // Aparelho 2 desatualizado tenta salvar a fila antiga: conflito.
  await assert.rejects(
    servico.salvarFila('lucas-barbara', [item('A'), item('B')],
      { baseAtualizadoEm: s1.atualizadoEm }),
    (e) => e.codigo === 'FILA_DESATUALIZADA');
  // Sem base tambem nao sobrescreve versao existente.
  await assert.rejects(
    servico.salvarFila('lucas-barbara', [item('A')], { exigirBase: true }),
    (e) => e.codigo === 'FILA_DESATUALIZADA');
  const atual = await servico.carregarFila('lucas-barbara');
  assert.deepEqual(atual.fila, []);
  assert.equal(atual.atualizadoEm, s2.atualizadoEm);
});

test('tombstone supabase: marcador gravado, filtrado na leitura', async () => {
  const linhas = [];
  const fetchFalso = async (url, init) => {
    if (init.method === 'GET') return { ok: true, status: 200, json: async () => linhas.slice() };
    if (init.method === 'POST') {
      JSON.parse(init.body).forEach((l) => {
        const i = linhas.findIndex((x) => x.id === l.id);
        if (i >= 0) linhas[i] = l; else linhas.push(l);
      });
      return { ok: true, status: 201, json: async () => [] };
    }
    if (init.method === 'DELETE') {
      const manter = decodeURIComponent(url);
      for (let i = linhas.length - 1; i >= 0; i--) {
        if (!manter.includes('"' + linhas[i].id + '"')) linhas.splice(i, 1);
      }
      return { ok: true, status: 204, json: async () => [] };
    }
    return { ok: true, status: 200, json: async () => [] };
  };
  const servico = fila.__test.criarServicoFila({
    env: { SUPABASE_URL: 'https://projeto.exemplo.test', SUPABASE_SERVICE_ROLE_KEY: 'chave-de-teste' },
    fetch: fetchFalso
  });
  const s1 = await servico.salvarFila('mariana', [item('A')]);
  const s2 = await servico.salvarFila('mariana', [], { baseAtualizadoEm: s1.atualizadoEm });
  assert.deepEqual(s2.fila, []);
  const lida = await servico.carregarFila('mariana'); // "reinicio": relê do banco
  assert.deepEqual(lida.fila, []);
  assert.ok(lida.atualizadoEm, 'versao sobrevive a fila vazia e ao reinicio');
});

test('skip na autorizacao: pendente com detalhe e motivo no log', async () => {
  const itens = [
    { id: 'i1', oferta: { titulo: 'Bloqueada', aprovacaoId: 'ap-1', _usuario: 'lucas-barbara' } },
    { id: 'i2', oferta: { titulo: 'Boa', aprovacaoId: 'ap-2', _usuario: 'lucas-barbara' } }
  ];
  const status = {}; const detalhes = {}; const logs = [];
  const repo = {
    garantirItens: async () => itens.map((i) => ({ id: i.id, status: 'pendente', oferta: i.oferta })),
    contador: async () => 0,
    reivindicar: async () => true,
    atualizarItem: async (id, st, det) => { status[id] = st; detalhes[id] = det; },
    incrementarContador: async () => 1
  };
  const saida = await loteEstado.processarLote({
    itens, repositorio: repo, limiteDiario: 100, intervaloMs: 0,
    antesDeEnviar: async (item) => item.id === 'i1'
      ? { ok: false, codigo: 'preco_nao_confirmado', motivo: 'preco_nao_confirmado',
          motivoDetalhe: 'Preço não confirmado agora; oferta não enviada.' }
      : { ok: true },
    enviar: async () => ({ key: { id: 'msg-2' } }),
    registrar: async (item, st, desfecho) => logs.push({ id: item.id, st, codigo: desfecho && desfecho.codigo, motivo: desfecho && (desfecho.motivoDetalhe || desfecho.motivo) })
  });
  assert.equal(status.i1, 'pendente');
  assert.match(detalhes.i1, /Preço não confirmado/);
  assert.equal(status.i2, 'enviada');
  assert.equal(logs[0].codigo, 'preco_nao_confirmado');
  assert.match(logs[0].motivo, /Preço não confirmado/);
  assert.equal(saida.resultados.filter((r) => r.status === 'enviada').length, 1);
});

test('retomada: enviada/duvidosa nao repete, pendente tenta', async () => {
  const itens = ['enviada', 'duvidosa', 'pendente'].map((st, i) => ({
    id: 'r' + i, oferta: { titulo: 'T' + i, aprovacaoId: 'ap-r' + i, _usuario: 'lucas-barbara' }
  }));
  let transportes = 0;
  const repo = {
    garantirItens: async () => itens.map((i, idx) => ({ id: i.id, status: ['enviada', 'duvidosa', 'pendente'][idx], oferta: i.oferta })),
    contador: async () => 1, reivindicar: async () => true,
    atualizarItem: async () => {}, incrementarContador: async () => 2
  };
  await loteEstado.processarLote({
    itens, repositorio: repo, limiteDiario: 100, intervaloMs: 0,
    antesDeEnviar: async () => ({ ok: true }),
    enviar: async () => { transportes++; return { key: { id: 'm' } }; }
  });
  assert.equal(transportes, 1);
});

test('dashboard: enviadasHoje so confirmadas de hoje (Brasilia)', () => {
  const resumo = loteAtual.resumirLoteAtual({
    agora: '2026-12-31T18:00:00Z', fila: [],
    itens: [
      { posicao: 0, status: 'enviada', enviado_em: '2026-12-31T15:00:00Z', oferta: { _loteId: 'L1', titulo: 'Hoje' } },
      { posicao: 1, status: 'pendente', detalhe: 'Preço não confirmado', oferta: { _loteId: 'L1', titulo: 'Pendente' } },
      { posicao: 2, status: 'duvidosa', enviado_em: '2026-12-31T15:00:00Z', oferta: { _loteId: 'L1', titulo: 'Duvidosa' } }
    ]
  });
  assert.equal(resumo.enviadosHoje, 1);
  assert.equal(resumo.enviadas, 1);
  assert.equal(resumo.itens[1].detalhe, 'Preço não confirmado');
  const operacao = fs.readFileSync(path.join(__dirname, '..', 'public/js/app/operacao.js'), 'utf8');
  assert.match(operacao, /i\.detalhe && i\.status !== 'enviada'/);
  assert.match(operacao, /lote\.enviadosHoje/);
});

// --- Revisao CTO 31/12 16:00: itens 3-6 ---
function supabaseFalso(opcoes) {
  const linhas = (opcoes && opcoes.linhas) || [];
  const fetchFalso = async (url, init) => {
    if (init.method === 'GET') return { ok: true, status: 200, json: async () => linhas.slice() };
    if (init.method === 'POST') {
      JSON.parse(init.body).forEach((l) => {
        const i = linhas.findIndex((x) => x.id === l.id && x.usuario === l.usuario);
        if (i >= 0) linhas[i] = l; else linhas.push(l);
      });
      return { ok: true, status: 201, json: async () => [] };
    }
    if (init.method === 'DELETE') {
      if (opcoes && opcoes.falharDelete) throw new Error('reinicio simulado');
      const manter = decodeURIComponent(url);
      for (let i = linhas.length - 1; i >= 0; i--) {
        if (!manter.includes('"' + linhas[i].id + '"')) linhas.splice(i, 1);
      }
      return { ok: true, status: 204, json: async () => [] };
    }
    return { ok: true, status: 200, json: async () => [] };
  };
  return { linhas, fetchFalso };
}
const envSupa = { SUPABASE_URL: 'https://projeto.exemplo.test', SUPABASE_SERVICE_ROLE_KEY: 'chave-de-teste' };

test('legado vazio sem marcador: aprovado antigo nao volta, legado sem aprovacao migra', async () => {
  const { fetchFalso } = supabaseFalso();
  const servico = fila.__test.criarServicoFila({ env: envSupa, fetch: fetchFalso });
  const lida = await servico.carregarFila('lucas-barbara');
  assert.deepEqual(lida.fila, []);
  assert.equal(lida.atualizadoEm, null);
  assert.equal(lida.semMarcador, true);
  // Aparelho com ofertas ja aprovadas/sincronizadas: fila foi esvaziada
  // em outro aparelho antes do tombstone; nao ressuscita.
  const localAntigo = [item('A', '2026-12-31T10:00:00Z'), item('B', null)];
  assert.deepEqual(cliente.mesclar(lida.fila, localAntigo, lida.atualizadoEm,
    { nuncaSincronizado: false }), []);
  // Legado pre-sincronizacao (sem aprovacaoId, dono comprovado na UI):
  // migra uma unica vez e o salvamento cria o marcador.
  const legado = [{ p: { titulo: 'Legada', link: 'https://exemplo.test/L' },
    estado: 'pendente', selecionada: true }];
  const migrada = cliente.mesclar(lida.fila, legado, lida.atualizadoEm,
    { nuncaSincronizado: true });
  assert.equal(migrada.length, 1);
  const salva = await servico.salvarFila('lucas-barbara', migrada,
    { exigirBase: true });
  assert.ok(salva.atualizadoEm);
  const relida = await servico.carregarFila('lucas-barbara');
  assert.equal(relida.semMarcador, false);
  assert.equal(relida.fila.length, 1);
});

test('relogio adiantado nao ressuscita excluido; atrasado nao perde offline', () => {
  const limite = '2026-12-31T15:00:00Z';
  // Aparelho 2h adiantado: aprovadoEm 16:00 no relogio dele = 14:00 real,
  // antes da exclusao (15:00 servidor). Sem correcao entraria.
  const adiantado = [item('Excluida', '2026-12-31T16:00:00Z')];
  assert.deepEqual(cliente.mesclar([], adiantado, limite,
    { deslocamentoMs: -2 * 3600 * 1000 }), []);
  // Aparelho 2h atrasado aprovou offline as 14:30 dele = 16:30 real,
  // depois da versao do servidor: entra.
  const atrasado = [item('Nova', '2026-12-31T14:30:00Z')];
  assert.deepEqual(cliente.mesclar([], atrasado, limite,
    { deslocamentoMs: 2 * 3600 * 1000 }).map((i) => i.p.titulo), ['Nova']);
});

test('reinicio entre upsert e delete: obsoleto nao reaparece, nada se perde', async () => {
  const opcoes = { falharDelete: false };
  const { linhas, fetchFalso } = supabaseFalso(opcoes);
  const servico = fila.__test.criarServicoFila({ env: envSupa, fetch: fetchFalso });
  const s1 = await servico.salvarFila('mariana', [item('A'), item('B')]);
  opcoes.falharDelete = true; // servidor cai apos o POST, antes do DELETE
  await assert.rejects(servico.salvarFila('mariana', [item('A')],
    { baseAtualizadoEm: s1.atualizadoEm }));
  assert.ok(linhas.some((l) => l.item && l.item.p && l.item.p.titulo === 'B'),
    'linha obsoleta ainda esta no banco (delete nao rodou)');
  const lida = await servico.carregarFila('mariana'); // apos reinicio
  assert.deepEqual(lida.fila.map((i) => i.p.titulo), ['A'],
    'marcador com ids vigentes filtra o obsoleto');
  // Proximo salvamento limpa a linha obsoleta de vez.
  opcoes.falharDelete = false;
  await servico.salvarFila('mariana', lida.fila, { baseAtualizadoEm: lida.atualizadoEm });
  assert.ok(!linhas.some((l) => l.item && l.item.p && l.item.p.titulo === 'B'));
});

test('conflitos simultaneos: adicao e exclusao legitimas coexistem', async () => {
  const servico = fila.__test.criarServicoFila({ env: {} });
  const s1 = await servico.salvarFila('lucas-barbara', [item('A'), item('B')]);
  const idsBase = s1.fila.map((i) => cliente.chaveFila(i));
  // Aparelho 1 adiciona C; aparelho 2 (mesma base) exclui B e adiciona D.
  const resultados = await Promise.allSettled([
    servico.salvarFila('lucas-barbara', [item('A'), item('B'), item('C')],
      { baseAtualizadoEm: s1.atualizadoEm }),
    servico.salvarFila('lucas-barbara', [item('A'), item('D')],
      { baseAtualizadoEm: s1.atualizadoEm })
  ]);
  assert.equal(resultados.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(resultados.filter((r) => r.status === 'rejected' &&
    r.reason.codigo === 'FILA_DESATUALIZADA').length, 1);
  const atual = await servico.carregarFila('lucas-barbara');
  const localPerdedor = resultados[0].status === 'rejected'
    ? [item('A'), item('B'), item('C')] : [item('A'), item('D')];
  const mesclada = cliente.mesclar(atual.fila, localPerdedor,
    atual.atualizadoEm, { baseIds: idsBase });
  const titulos = mesclada.map((i) => i.p.titulo).sort();
  assert.deepEqual(titulos, ['A', 'C', 'D'],
    'adicoes preservadas e exclusao de B respeitada');
  const salva = await servico.salvarFila('lucas-barbara', mesclada,
    { baseAtualizadoEm: atual.atualizadoEm });
  assert.deepEqual(salva.fila.map((i) => i.p.titulo).sort(), ['A', 'C', 'D']);
});

test('mescla tres vias: exclusao local vence, adicao remota permanece', () => {
  const servidor = [item('A'), item('B'), item('C')]; // C entrou em outro aparelho
  const local = [item('A')]; // B excluido neste aparelho
  // chaves internas derivadas de itens identicos da base [A,B]
  const base = [item('A'), item('B')];
  const idsBase = base.map((i) => cliente.chaveFila(i));
  const mesclada = cliente.mesclar(servidor, local, '2026-12-31T15:00:00Z',
    { baseIds: idsBase });
  assert.deepEqual(mesclada.map((i) => i.p.titulo), ['A', 'C']);
});

// --- Revisao CTO V3: 3 falhas ---
test('V3 iniciar: legado bloqueado sem aprovacaoId nao restaura nem faz PUT', async () => {
  cliente.encerrarSessaoLocal();
  const metodos = [];
  global.document = { hidden: false };
  global.window.localStorage = { getItem: () => null, setItem: () => {} };
  global.fetch = async (url, init) => {
    metodos.push(init.method);
    return { ok: true, json: async () => ({ usuario: 'lucas-barbara', fila: [],
      atualizadoEm: null, semMarcador: true }) };
  };
  const legado = [{ p: { titulo: 'Bloqueada antiga', link: 'https://exemplo.test/X' },
    estado: 'pendente', selecionada: true, exigeNovaAprovacao: true,
    motivoNovaAprovacao: 'titularidade_nao_comprovada' }];
  let aplicada = null;
  await cliente.iniciar({ usuario: 'lucas-barbara',
    lerLocal: () => legado, aplicar: (f) => { aplicada = f; } });
  assert.deepEqual(aplicada, [], 'servidor vazio sem marcador manda');
  assert.deepEqual(metodos, ['GET'], 'sem PUT automatico de legado');
  cliente.encerrarSessaoLocal();
});

test('V3 dashboard renderiza enviadosHoje sem NaN', () => {
  const paginas = {};
  const estado = { fila: [], loteAtual: { enviadosHoje: 3, limiteDiario: 100,
      contadorDiario: 3 },
    waStatus: { enviadosHoje: 3, limiteDiario: 100 }, credenciais: {}, log: [] };
  const base = { estado, esc: (s) => String(s == null ? '' : s),
    aprovada: () => false, precisaNovaAprovacao: () => false,
    mlIndicadores: () => ({ operacionalOk: false, resumo: '' }),
    nomeConta: () => 'Lucas', cabecalhoPagina: (a, b, c) => a + b + c,
    metrica: (rotulo, valor) => rotulo + ':' + valor + ';',
    statusHtml: () => '', vazio: () => '', dataHora: () => '',
    registrarPagina: (nome, fn) => { paginas[nome] = fn; },
    registrarAcoes: () => {} };
  global.window.AffiliateSyncApp = new Proxy(base, {
    get: (alvo, prop) => prop in alvo ? alvo[prop] : (() => '') });
  delete require.cache[require.resolve('../public/js/app/operacao.js')];
  require('../public/js/app/operacao.js');
  const html = paginas.inicio();
  assert.match(html, /Enviadas:3;/);
  assert.doesNotMatch(html, /NaN/);
});

test('V3 enviadosHoje soma todos os lotes do dia (3 em 2 lotes)', () => {
  const agora = '2026-12-31T18:00:00Z';
  const mk = (loteId, pos, status, enviado) => ({ posicao: pos, status,
    enviado_em: enviado, oferta: { _loteId: loteId, titulo: loteId + pos } });
  const itens = [
    mk('lote-1', 0, 'enviada', '2026-12-31T13:00:00Z'),
    mk('lote-1', 1, 'enviada', '2026-12-31T13:05:00Z'),
    mk('lote-2', 0, 'enviada', '2026-12-31T15:00:00Z'),
    mk('lote-2', 1, 'pendente', null),
    mk('lote-0', 0, 'enviada', '2026-12-30T15:00:00Z')];
  const resumo = loteAtual.resumirLoteAtual({ itens, agora });
  assert.equal(resumo.enviadosHoje, 3);
});

test('V4 troca de usuario durante confirmacao nao aplica nem salva legado', async () => {
  cliente.encerrarSessaoLocal();
  const metodos = [];
  global.document = { hidden: false };
  global.window.localStorage = { getItem: () => null, setItem: () => {} };
  let usuarioServidorMock = 'lucas-barbara';
  global.fetch = async (url, init) => {
    metodos.push(init.method);
    if (usuarioServidorMock === 'mariana') {
      return { ok: true, json: async () => ({ usuario: 'mariana',
        fila: [item('DaMariana')], atualizadoEm: '2026-12-31T16:00:00Z' }) };
    }
    return { ok: true, json: async () => ({ usuario: 'lucas-barbara',
      fila: [], atualizadoEm: null, semMarcador: true }) };
  };
  const legado = [{ p: { titulo: 'Legado do Lucas', link: 'https://exemplo.test/L' },
    estado: 'pendente', selecionada: true }];
  let resolverConfirmacao;
  let confirmacaoChamada;
  const chamou = new Promise((r) => { confirmacaoChamada = r; });
  let aplicadaA = null;
  const inicioA = cliente.iniciar({ usuario: 'lucas-barbara',
    lerLocal: () => legado, aplicar: (f) => { aplicadaA = f; },
    confirmarRecuperacaoLegado: () => {
      confirmacaoChamada();
      return new Promise((r) => { resolverConfirmacao = r; });
    } });
  await chamou; // modal de confirmacao aberto para o usuario A
  // Troca de usuario com a confirmacao ainda pendente.
  usuarioServidorMock = 'mariana';
  let aplicadaB = null;
  await cliente.iniciar({ usuario: 'mariana',
    lerLocal: () => [], aplicar: (f) => { aplicadaB = f; } });
  assert.deepEqual(aplicadaB.map((i) => i.p.titulo), ['DaMariana']);
  // Usuario confirma tarde demais: legado de A nao entra em B.
  resolverConfirmacao(true);
  assert.equal(await inicioA, null);
  assert.equal(aplicadaA, null, 'legado de A nunca aplicado');
  assert.deepEqual(metodos, ['GET', 'GET'], 'nenhum PUT na conta nova');
  assert.equal(cliente.usuario(), 'mariana');
  assert.deepEqual(aplicadaB.map((i) => i.p.titulo), ['DaMariana']);
  cliente.encerrarSessaoLocal();
});
