'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fila = require('../filaUsuario');

function item(titulo, estado, selecionada) {
  return {
    p: { titulo, link: 'https://exemplo.test/' + titulo.toLowerCase().replace(/\s+/g, '-') },
    msg: 'oferta ' + titulo,
    estado: estado || 'pendente',
    selecionada: !!selecionada
  };
}

test('enviada confirmada sai da fila; pendente/erro/duvidosa/nao ticada fica', () => {
  const itemA = item('A', 'pendente', true); itemA.aprovacaoId = 'ap-a';
  const atual = [
    itemA,
    item('B', 'pendente', true),
    item('C', 'pendente', true),
    item('D', 'pendente', true),
    item('E', 'pendente', false)
  ];
  const r = fila.reconciliarResultados(atual, [
    { titulo: 'A', estado: 'enviada', aprovacaoId: 'ap-a' },
    { titulo: 'B', estado: 'erro' },
    { titulo: 'C', estado: 'duvidosa' },
    { titulo: 'D', estado: 'pendente' }
  ]);
  assert.deepEqual(r.removidas.map((i) => i.p.titulo), ['A']);
  assert.deepEqual(r.fila.map((i) => i.p.titulo), ['B', 'C', 'D', 'E']);
  assert.equal(r.fila[3].selecionada, false);
});

test('limparFila descarta enviada antiga e duplicado, mantem ordem', () => {
  const limpa = fila.limparFila([
    item('Antiga', 'enviada', true),
    item('Nova', 'pendente', true),
    item('Nova', 'pendente', true),
    item('Outra', 'erro', false)
  ]);
  assert.deepEqual(limpa.map((i) => i.p.titulo), ['Nova', 'Outra']);
});

test('fila no servidor e isolada por usuario e sincroniza na mesma conta', async () => {
  const servico = fila.__test.criarServicoFila({ env: {} });
  const itemLucas = item('Do Lucas', 'pendente', true); itemLucas.p.aprovacaoId = 'ap-lucas';
  await servico.salvarFila('lucas-barbara', [itemLucas]);
  await servico.salvarFila('patricia', [item('Da Patricia', 'pendente', true)]);
  const lucas = await servico.carregarFila('lucas-barbara');
  const patricia = await servico.carregarFila('patricia');
  assert.deepEqual(lucas.fila.map((i) => i.p.titulo), ['Do Lucas']);
  assert.deepEqual(patricia.fila.map((i) => i.p.titulo), ['Da Patricia']);
  const outroAparelho = await servico.carregarFila('lucas-barbara');
  assert.deepEqual(outroAparelho.fila.map((i) => i.p.titulo), ['Do Lucas']);
  // Sem aprovacaoId inequivoco na fila persistida, titulo nao remove.
  const depois = await servico.removerEnviadas('lucas-barbara', [
    { titulo: 'Do Lucas', estado: 'enviada' }
  ]);
  assert.deepEqual(depois.fila.map((i) => i.p.titulo), ['Do Lucas']);
  assert.deepEqual(depois.removidas, []);
  const patriciaDepois = await servico.carregarFila('patricia');
  assert.deepEqual(patriciaDepois.fila.map((i) => i.p.titulo), ['Da Patricia']);
});

test('item de lote so pertence ao dono; legado so a conta principal', () => {
  assert.equal(fila.pertenceAoUsuario({ oferta: { _usuario: 'patricia' } }, 'patricia'), true);
  assert.equal(fila.pertenceAoUsuario({ oferta: { _usuario: 'patricia' } }, 'lucas-barbara'), false);
  assert.equal(fila.pertenceAoUsuario({ oferta: {} }, 'lucas-barbara'), true);
  assert.equal(fila.pertenceAoUsuario({ oferta: {} }, 'patricia'), false);
  assert.equal(fila.normalizarUsuario(' Lucas-Barbara '), 'lucas-barbara');
  assert.equal(fila.normalizarUsuario('a/b'), '');
});

test('supabase: salvar filtra por usuario e apaga so itens obsoletos do dono', async () => {
  const chamadas = [];
  const fetchFalso = async (url, init) => {
    chamadas.push({ url, metodo: init.method, corpo: init.body || null });
    return { ok: true, status: 200, json: async () => [] };
  };
  const servico = fila.__test.criarServicoFila({
    env: { SUPABASE_URL: 'https://projeto.exemplo.test', SUPABASE_SERVICE_ROLE_KEY: 'chave-de-teste' },
    fetch: fetchFalso
  });
  const salva = await servico.salvarFila('patricia', [item('X', 'pendente', true)]);
  assert.equal(salva.fonte, 'supabase');
  // OS-003: marcador de versao (tombstone) gravado junto e
  // preservado no delete de obsoletos.
  assert.equal(chamadas.length, 2);
  assert.match(chamadas[0].url, /on_conflict=usuario,id/);
  assert.match(chamadas[0].corpo, /"usuario":"patricia"/);
  assert.match(chamadas[0].corpo, /__versao_fila__/);
  assert.match(chamadas[1].url, /usuario=eq\.patricia/);
  assert.match(chamadas[1].url, /id=not\.in\./);
  assert.match(chamadas[1].url, /__versao_fila__/);
});
