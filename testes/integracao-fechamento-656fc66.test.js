'use strict';
/* Fechamento 656fc66 (CTO): marcarDuvidosas com escopo, conciliacao
   de agendamentos do registro duravel e persistencia pos-envio.
   Integrado: modulos reais (loteEstado, agendamentosLote,
   conciliacaoLote, filaUsuario, linksUsuario, whatsappAuto);
   transporte simulado apenas na borda do WhatsApp. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'integ-656fc66-'));
process.env.LINKS_DIR = path.join(dir, 'links');
process.env.REGISTRO_OPERACIONAL_ARQUIVO = path.join(dir, 'registro.json');
process.env.SUPABASE_URL = '';
process.env.SUPABASE_SERVICE_ROLE_KEY = '';

const loteEstado = require('../loteEstado');
const agendamentos = require('../agendamentosLote');
const filaU = require('../filaUsuario');
const links = require('../linksUsuario');
const registro = require('../registroOperacional');
const { classificarFalhaEnvio } = require('../conciliacaoLote');

const snap = (id) => ({ marketplace: 'shopee', titulo: 'Produto ' + id,
  precoCentavos: 1000, precoOriginalCentavos: null,
  linkAfiliado: 'https://exemplo/' + id, fonte: 'shopee-api',
  consultadoEm: '2026-12-30T10:00:00Z' });

async function semearFila(usuario, ids) {
  const itens = [];
  for (const id of ids) {
    await registro.salvarAprovacao({ id, usuario, marketplace: 'shopee',
      itemId: 'i-' + id, snapshot: snap(id), mensagem: 'msg ' + id,
      aprovadoEm: '2026-12-30T10:00:00Z' });
    itens.push({ selecionada: true, aprovacaoId: id,
      precoSnapshot: snap(id), mensagemAprovada: 'msg ' + id,
      p: { id: 'i-' + id, titulo: 'Produto ' + id, aprovacaoId: id,
        precoSnapshot: snap(id), mensagemAprovada: 'msg ' + id } });
  }
  await filaU.salvarFila(usuario, itens);
}
const ofertaAg = (id) => ({ aprovacaoId: id, titulo: 'Produto ' + id,
  mensagemAprovada: 'msg ' + id, linkAfiliado: 'https://exemplo/' + id,
  preco: 10 });

test('marcarDuvidosas: escopo operador+lote, outro lote ativo intocado', async () => {
  const banco = new Map([
    ['m-a1', { id: 'm-a1', status: 'enviando', usuario: 'mariana',
      oferta: { _usuario: 'mariana', _loteId: 'mariana:A' } }],
    ['m-b1', { id: 'm-b1', status: 'enviando', usuario: 'mariana',
      oferta: { _usuario: 'mariana', _loteId: 'mariana:B' } }],
    ['r-a1', { id: 'r-a1', status: 'enviando', usuario: 'rafael',
      oferta: { _usuario: 'rafael', _loteId: 'rafael:A' } }]
  ]);
  const fetchFake = async (url, opcoes) => {
    const caminho = String(url).split('/rest/v1/')[1];
    const [tabela, consulta] = caminho.split('?');
    const params = new URLSearchParams(consulta || '');
    const responder = (dados) => ({ ok: true, status: 200,
      text: async () => JSON.stringify(dados) });
    assert.equal(tabela, 'lote_itens');
    if ((opcoes.method || 'GET') === 'GET') {
      return responder([...banco.values()].filter((i) => i.status === 'enviando'));
    }
    const ids = params.get('id').replace('in.(', '').replace(')', '')
      .split(',').map(decodeURIComponent);
    const corpo = JSON.parse(opcoes.body);
    const afetados = [];
    for (const id of ids) {
      const linha = banco.get(id);
      if (linha && linha.status === 'enviando') {
        linha.status = corpo.status; afetados.push({ ...linha });
      }
    }
    return responder(afetados);
  };
  const repo = loteEstado.criarRepositorioSupabase({
    env: { SUPABASE_URL: 'https://fake.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'x' }, fetch: fetchFake });
  await assert.rejects(() => repo.marcarDuvidosas(), /exige escopo/);
  const total = await repo.marcarDuvidosas(
    { usuario: 'mariana', loteId: 'mariana:A' });
  assert.equal(total, 1);
  assert.equal(banco.get('m-a1').status, 'duvidosa');
  assert.equal(banco.get('m-b1').status, 'enviando',
    'outra execucao do mesmo operador intocada');
  assert.equal(banco.get('r-a1').status, 'enviando',
    'lote ativo de outro operador intocado');
});

test('retomarLote: duvidosa so do lote atual do dono; pendente retoma', async () => {
  const wa = require('../whatsappAuto');
  const banco = new Map([
    ['m1', { id: 'm1', status: 'enviando', usuario: 'mariana', posicao: 0,
      oferta: { _usuario: 'mariana', _loteId: 'mariana:A', _modo: 'real',
        _destinoJid: '111@g.us', aprovacaoId: 'ap-m1', titulo: 'M1' } }],
    ['m2', { id: 'm2', status: 'pendente', usuario: 'mariana', posicao: 1,
      oferta: { _usuario: 'mariana', _loteId: 'mariana:A', _modo: 'real',
        _destinoJid: '111@g.us', aprovacaoId: 'ap-m2', titulo: 'M2' } }],
    ['r1', { id: 'r1', status: 'enviando', usuario: 'rafael', posicao: 0,
      oferta: { _usuario: 'rafael', _loteId: 'rafael:A', _modo: 'real',
        _destinoJid: '222@g.us', aprovacaoId: 'ap-r1', titulo: 'R1' } }]
  ]);
  const repo = {
    async reivindicar(id) { const r = banco.get(id);
      if (r.status !== 'pendente') return false; r.status = 'enviando'; return true; },
    async atualizarItem(id, status) { banco.get(id).status = status; },
    async marcarDuvidosas(escopo) {
      assert.equal(escopo.usuario, 'mariana');
      assert.deepEqual(escopo.ids, ['m1']);
      banco.get('m1').status = 'duvidosa'; return 1;
    }
  };
  const itensMariana = [...banco.values()].filter((i) => i.usuario === 'mariana');
  const saida = await wa.retomarLote('mariana', {
    __repoTeste: repo, __itensTeste: itensMariana,
    __conciliarTeste: async () => {},
    __enviarOperadorTeste: async () => ({ mensagemId: 'mm-m2' }),
    aguardarConclusao: true
  });
  assert.equal(saida.retomada.iniciada, true);
  assert.equal(banco.get('m1').status, 'duvidosa');
  assert.equal(banco.get('m2').status, 'enviada');
  assert.equal(banco.get('r1').status, 'enviando',
    'operador ativo nao foi marcado duvidosa pela retomada alheia');
});

test('agendamento: concilia do registro duravel, fila/Meus Links, retoma interface', async () => {
  const usuario = 'mariana';
  const ids = ['ag-ap1', 'ag-ap2', 'ag-ap3'];
  await semearFila(usuario, ids);
  let agora = Date.parse('2026-12-30T12:00:00-03:00');
  const transportados = [];
  let limiteUmaVez = true;
  // Sem conciliarUsuario injetado: usa o padrao real
  // (whatsappAuto.conciliarEnviadasServidor com o agendamento).
  const servico = agendamentos.criarServico({
    repositorio: agendamentos.criarRepositorioMemoria(),
    agora: () => agora, esperar: async () => {},
    bloqueioGlobalAtivo: async () => false,
    conectadoUsuario: async () => true,
    destinoAutorizado: async () => true,
    validarAprovacao: async (u, o) => ({ id: o.aprovacaoId, usuario: u,
      mensagem: o.mensagemAprovada }),
    enviarItem: async (ag, item) => {
      if (item.oferta.aprovacaoId === 'ag-ap2' && limiteUmaVez) {
        limiteUmaVez = false;
        const e = new Error('Limite diario'); e.codigo = 'limite_diario';
        e.transporteIniciado = false; throw e;
      }
      transportados.push(item.oferta.aprovacaoId);
      return { status: 'enviada', mensagemId: 'm-' + item.oferta.aprovacaoId };
    }
  });
  const ag = await servico.criar(usuario, { destinoJid: '111@g.us',
    executarEm: '2026-12-30T12:01', intervaloSegundos: 5,
    ofertas: ids.map(ofertaAg) });
  agora += 61000;
  await servico.tick();
  let atual = (await servico.listar(usuario))[0];
  assert.equal(atual.estado, 'pausado');
  assert.deepEqual(atual.ofertas.map((i) => i.status),
    ['enviada', 'pendente', 'pendente']);
  assert.ok(atual.ofertas[0].enviadoEm, 'enviadoEm duravel gravado');
  let fila = (await filaU.carregarFila(usuario)).fila;
  assert.deepEqual(fila.map((i) => i.aprovacaoId).sort(),
    ['ag-ap2', 'ag-ap3'], 'enviada do agendamento saiu da fila');
  assert.deepEqual(links.listar({ id: usuario })
    .filter((x) => ids.includes(x.aprovacaoId)).map((x) => x.aprovacaoId),
    ['ag-ap1'], 'enviada do agendamento entrou em Meus Links');

  // Botao Retomar da interface -> controlar('retomar'): concilia de
  // novo sem duplicar e reagenda; tick retoma so os pendentes.
  const operacao = fs.readFileSync(
    path.join(__dirname, '..', 'public/js/app/operacao.js'), 'utf8');
  assert.match(operacao, /agendamento-controlar[^>]*data-acao="retomar"/);
  await servico.controlar(usuario, ag.id, 'retomar');
  assert.equal(links.listar({ id: usuario })
    .filter((x) => x.aprovacaoId === 'ag-ap1').length, 1,
    'conciliacao repetida nao duplica Meus Links');
  await servico.tick();
  atual = (await servico.listar(usuario))[0];
  assert.equal(atual.estado, 'concluido');
  assert.deepEqual(atual.ofertas.map((i) => i.status),
    ['enviada', 'enviada', 'enviada']);
  assert.deepEqual(transportados, ids, 'zero duplicidade no transporte');
  fila = (await filaU.carregarFila(usuario)).fila;
  assert.equal(fila.filter((i) => ids.includes(i.aprovacaoId)).length, 0);
  assert.equal(links.listar({ id: usuario })
    .filter((x) => ids.includes(x.aprovacaoId)).length, 3);
});

test('persistencia pos-envio: nunca pendente; pre-transporte volta pendente', async () => {
  assert.equal(classificarFalhaEnvio(
    Object.assign(new Error('x'), { codigo: 'limite_diario' })), 'pre_transporte');
  assert.equal(classificarFalhaEnvio(new Error('desconhecido')), 'duvidosa');
  assert.equal(classificarFalhaEnvio(
    Object.assign(new Error('x'), { transporteIniciado: false })), 'pre_transporte');
  assert.equal(classificarFalhaEnvio(
    Object.assign(new Error('x'), { persistenciaAposEnvio: true })), 'duvidosa');

  // Retomada operador: transporte confirmou, gravar enviada falhou.
  const wa = require('../whatsappAuto');
  await semearFila('patricia', ['pos-ap1']);
  const banco = new Map([['p1', { id: 'p1', status: 'pendente',
    oferta: { _usuario: 'patricia', aprovacaoId: 'pos-ap1',
      titulo: 'Produto pos-ap1', linkAfiliado: 'https://exemplo/pos-ap1' } }]]);
  const repo = {
    async reivindicar(id) { banco.get(id).status = 'enviando'; return true; },
    async atualizarItem(id, status) {
      if (status === 'enviada') throw new Error('banco fora pos-envio');
      banco.get(id).status = status;
    }
  };
  const r = await wa.__executarRetomadaOperadorParaTeste(
    'patricia', [...banco.values()], '333@g.us', repo, {
      __intervaloMsTeste: 0,
      __enviarOperadorTeste: async () => ({ mensagemId: 'mm-pos' })
    });
  assert.equal(r.resultados[0].status, 'duvidosa');
  assert.equal(r.resultados[0].codigo, 'persistencia_pos_envio');
  assert.equal(banco.get('p1').status, 'duvidosa',
    'confirmada sem persistencia nunca volta a pendente');
  const fila = (await filaU.carregarFila('patricia')).fila;
  assert.equal(fila.filter((i) => i.aprovacaoId === 'pos-ap1').length, 0,
    'conciliacao pelo item confirmado removeu da fila');
  assert.equal(links.listar({ id: 'patricia' })
    .filter((x) => x.aprovacaoId === 'pos-ap1').length, 1);

  // Agendamento: erro desconhecido do transporte = duvidosa.
  let agora = Date.parse('2026-12-30T13:00:00-03:00');
  const servico = agendamentos.criarServico({
    repositorio: agendamentos.criarRepositorioMemoria(),
    agora: () => agora, esperar: async () => {},
    bloqueioGlobalAtivo: async () => false,
    conectadoUsuario: async () => true,
    destinoAutorizado: async () => true,
    validarAprovacao: async (u, o) => ({ id: o.aprovacaoId, usuario: u,
      mensagem: o.mensagemAprovada }),
    enviarItem: async () => { throw new Error('socket caiu sem detalhe'); }
  });
  const ag = await servico.criar('rafael', { destinoJid: '444@g.us',
    executarEm: '2026-12-30T13:01', intervaloSegundos: 5,
    ofertas: [ofertaAg('pos-ap2')] });
  agora += 61000;
  await servico.tick();
  const atual = (await servico.listar('rafael'))[0];
  assert.equal(atual.ofertas[0].status, 'duvidosa');
  assert.equal(atual.estado, 'concluido_com_erros');
  await assert.rejects(() => servico.controlar('rafael', ag.id, 'retomar'),
    /sem itens retomáveis/, 'duvidosa nao retoma automaticamente');

  // Motor de lote: desconhecido duvidosa; pre comprovado pendente.
  const mkRepo = () => {
    const b = new Map([['x1', { id: 'x1', status: 'pendente' }]]);
    return { banco: b,
      async garantirItens(itens) { return itens.map((i) =>
        ({ id: i.id, status: b.get(i.id).status, usuario: 'mariana' })); },
      async reivindicar(id) { b.get(id).status = 'enviando'; return true; },
      async atualizarItem(id, status) { b.get(id).status = status; },
      async contador() { return 0; },
      async incrementarContador() { return 1; } };
  };
  const itemX = [{ id: 'x1', oferta: { _usuario: 'mariana', titulo: 'X' } }];
  const repo1 = mkRepo();
  const s1 = await loteEstado.processarLote({ itens: itemX,
    repositorio: repo1, limiteDiario: 100,
    enviar: async () => { throw new Error('falha sem detalhe'); } });
  assert.equal(s1.resultados[0].status, 'duvidosa');
  assert.equal(repo1.banco.get('x1').status, 'duvidosa');
  const repo2 = mkRepo();
  const s2 = await loteEstado.processarLote({ itens: itemX,
    repositorio: repo2, limiteDiario: 100,
    enviar: async () => {
      const e = new Error('pausado'); e.codigo = 'PAUSADO_ANTES_DO_ENVIO';
      e.transporteIniciado = false; throw e;
    } });
  assert.equal(s2.resultados[0].status, 'pendente');
  assert.equal(repo2.banco.get('x1').status, 'pendente');
});
