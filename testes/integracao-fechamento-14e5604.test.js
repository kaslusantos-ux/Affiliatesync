'use strict';
/* Fechamento 14e5604 (CTO): recuperacao automatica da conciliacao
   (fila/Meus Links, inclusive agendamento concluido) e dois pedidos
   simultaneos de retomada do mesmo operador sem interferir na
   execucao ativa. Integrado: modulos reais; transporte simulado
   apenas na borda do WhatsApp. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'integ-14e5604-'));
process.env.LINKS_DIR = path.join(dir, 'links');
process.env.REGISTRO_OPERACIONAL_ARQUIVO = path.join(dir, 'registro.json');
process.env.SUPABASE_URL = '';
process.env.SUPABASE_SERVICE_ROLE_KEY = '';

const agendamentos = require('../agendamentosLote');
const filaU = require('../filaUsuario');
const links = require('../linksUsuario');
const registro = require('../registroOperacional');
const { conciliarEnviadas } = require('../conciliacaoLote');
const wa = require('../whatsappAuto');
wa.__definirAtrasosRecuperacaoConciliacaoParaTeste([10, 10, 10]);

const snap = (id) => ({ marketplace: 'shopee', titulo: 'Produto ' + id,
  precoCentavos: 1000, precoOriginalCentavos: null,
  linkAfiliado: 'https://exemplo/' + id, fonte: 'shopee-api',
  consultadoEm: '2026-12-31T10:00:00Z' });

async function semearFila(usuario, ids) {
  const itens = [];
  for (const id of ids) {
    await registro.salvarAprovacao({ id, usuario, marketplace: 'shopee',
      itemId: 'i-' + id, snapshot: snap(id), mensagem: 'msg ' + id,
      aprovadoEm: '2026-12-31T10:00:00Z' });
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
const esperarAte = async (condicao, rotulo) => {
  const limite = Date.now() + 3000;
  while (Date.now() < limite) {
    if (await condicao()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.fail('tempo esgotado esperando: ' + rotulo);
};
function servicoAgendamento(enviarItem, agoraRef) {
  return agendamentos.criarServico({
    repositorio: agendamentos.criarRepositorioMemoria(),
    agora: () => agoraRef.valor, esperar: async () => {},
    bloqueioGlobalAtivo: async () => false,
    conectadoUsuario: async () => true,
    destinoAutorizado: async () => true,
    validarAprovacao: async (u, o) => ({ id: o.aprovacaoId, usuario: u,
      mensagem: o.mensagemAprovada }),
    enviarItem
  });
}

test('conciliarEnviadas: falha de fila nao bloqueia Meus Links e vice-versa', async () => {
  const itens = ['c-ap1', 'c-ap2'].map((id) => ({
    status: 'enviada', usuario: 'mariana',
    oferta: { _usuario: 'mariana', _modo: 'real', aprovacaoId: id,
      titulo: 'Produto ' + id, linkAfiliado: 'https://exemplo/' + id }
  }));
  const registrados = [];
  const r1 = await conciliarEnviadas('mariana', {
    itens,
    removerEnviadas: async () => { throw new Error('fila fora'); },
    registrarLink: async (u, item) => {
      if (item.aprovacaoId === 'c-ap2') throw new Error('links fora');
      registrados.push(item.aprovacaoId);
      return { registrado: true };
    }
  });
  assert.equal(r1.completa, false);
  assert.deepEqual(r1.falhas.map((f) => f.etapa).sort(),
    ['fila', 'meus_links']);
  assert.deepEqual(registrados, ['c-ap1'],
    'link do outro item registrou apesar das falhas');
  const r2 = await conciliarEnviadas('mariana', {
    itens,
    removerEnviadas: async () => ({ removidas: ['a', 'b'] }),
    registrarLink: async () => ({ registrado: true })
  });
  assert.equal(r2.completa, true);
  assert.equal(r2.removidasDaFila, 2);
  assert.equal(r2.linksRegistrados, 2);
});

test('agendamento concluido: falha da fila recupera sozinha, sem duplicar', async () => {
  const usuario = 'mariana';
  const ids = ['rec-ap1', 'rec-ap2'];
  await semearFila(usuario, ids);
  const agoraRef = { valor: Date.parse('2026-12-31T12:00:00-03:00') };
  const transportados = [];
  const servico = servicoAgendamento(async (ag, item) => {
    transportados.push(item.oferta.aprovacaoId);
    return { status: 'enviada', mensagemId: 'm-' + item.oferta.aprovacaoId };
  }, agoraRef);
  const ag = await servico.criar(usuario, { destinoJid: '111@g.us',
    executarEm: '2026-12-31T12:01', intervaloSegundos: 5,
    ofertas: ids.map(ofertaAg) });
  // Fila fora durante toda a execucao: concilia por item e no fim.
  const removerOriginal = filaU.removerEnviadas;
  let falhasRestantes = 99;
  filaU.removerEnviadas = async (...args) => {
    if (falhasRestantes > 0) {
      falhasRestantes -= 1;
      throw new Error('fila indisponivel (transitorio)');
    }
    return removerOriginal(...args);
  };
  try {
    agoraRef.valor += 61000;
    await servico.tick();
    const atual = (await servico.listar(usuario))[0];
    assert.equal(atual.estado, 'concluido',
      'agendamento concluiu mesmo com a fila fora');
    assert.deepEqual(transportados, ids);
    let fila = (await filaU.carregarFila(usuario)).fila;
    assert.equal(fila.filter((i) => ids.includes(i.aprovacaoId)).length, 2,
      'enviadas ainda na fila apos a falha');
    assert.equal(links.listar({ id: usuario })
      .filter((x) => ids.includes(x.aprovacaoId)).length, 2,
      'Meus Links registrou apesar da falha da fila');
    assert.ok(wa.__conciliacoesPendentesParaTeste()
      .some((c) => c.includes(ag.id)),
      'recuperacao automatica agendada para o agendamento concluido');
    // Fila volta: NENHUM gatilho manual (sem tick/retomar/reinicio).
    falhasRestantes = 0;
    await esperarAte(async () => {
      fila = (await filaU.carregarFila(usuario)).fila;
      return fila.filter((i) => ids.includes(i.aprovacaoId)).length === 0;
    }, 'fila conciliada pela recuperacao automatica');
    await esperarAte(async () =>
      wa.__conciliacoesPendentesParaTeste()
        .every((c) => !c.includes(ag.id)),
      'pendencia de conciliacao encerrada');
    assert.equal(links.listar({ id: usuario })
      .filter((x) => ids.includes(x.aprovacaoId)).length, 2,
      'repeticao nao duplicou Meus Links');
    assert.deepEqual(transportados, ids, 'zero reenvio na recuperacao');
  } finally {
    filaU.removerEnviadas = removerOriginal;
  }
});

test('agendamento concluido: falha de Meus Links recupera sozinha', async () => {
  const usuario = 'patricia';
  const ids = ['rec-ap3'];
  await semearFila(usuario, ids);
  const agoraRef = { valor: Date.parse('2026-12-31T13:00:00-03:00') };
  const servico = servicoAgendamento(async (ag, item) =>
    ({ status: 'enviada', mensagemId: 'm-' + item.oferta.aprovacaoId }),
    agoraRef);
  await servico.criar(usuario, { destinoJid: '333@g.us',
    executarEm: '2026-12-31T13:01', intervaloSegundos: 5,
    ofertas: ids.map(ofertaAg) });
  const registrarOriginal = links.registrarEnviadaAsync;
  let falhasRestantes = 99;
  links.registrarEnviadaAsync = async (...args) => {
    if (falhasRestantes > 0) {
      falhasRestantes -= 1;
      throw new Error('meus links indisponivel (transitorio)');
    }
    return registrarOriginal(...args);
  };
  try {
    agoraRef.valor += 61000;
    await servico.tick();
    const atual = (await servico.listar(usuario))[0];
    assert.equal(atual.estado, 'concluido');
    const fila = (await filaU.carregarFila(usuario)).fila;
    assert.equal(fila.filter((i) => ids.includes(i.aprovacaoId)).length, 0,
      'fila removeu apesar da falha de Meus Links');
    assert.equal(links.listar({ id: usuario })
      .filter((x) => ids.includes(x.aprovacaoId)).length, 0);
    falhasRestantes = 0;
    await esperarAte(async () =>
      links.listar({ id: usuario })
        .filter((x) => ids.includes(x.aprovacaoId)).length === 1,
      'Meus Links conciliado pela recuperacao automatica');
    await esperarAte(async () =>
      wa.__conciliacoesPendentesParaTeste()
        .every((c) => !c.startsWith(usuario + '|')),
      'pendencia encerrada');
  } finally {
    links.registrarEnviadaAsync = registrarOriginal;
  }
});

test('dois retomarLote simultaneos: segundo nao interfere na execucao ativa', async () => {
  const banco = new Map([
    ['s1', { id: 's1', status: 'enviando', usuario: 'rafael', posicao: 0,
      oferta: { _usuario: 'rafael', _loteId: 'rafael:A', _modo: 'real',
        _destinoJid: '222@g.us', aprovacaoId: 'ap-s1', titulo: 'S1' } }],
    ['s2', { id: 's2', status: 'pendente', usuario: 'rafael', posicao: 1,
      oferta: { _usuario: 'rafael', _loteId: 'rafael:A', _modo: 'real',
        _destinoJid: '222@g.us', aprovacaoId: 'ap-s2', titulo: 'S2' } }],
    ['s3', { id: 's3', status: 'pendente', usuario: 'rafael', posicao: 2,
      oferta: { _usuario: 'rafael', _loteId: 'rafael:A', _modo: 'real',
        _destinoJid: '222@g.us', aprovacaoId: 'ap-s3', titulo: 'S3' } }]
  ]);
  let marcarChamadas = 0;
  const repo = {
    async reivindicar(id) { const r = banco.get(id);
      if (r.status !== 'pendente') return false;
      r.status = 'enviando'; return true; },
    async atualizarItem(id, status) { banco.get(id).status = status; },
    async marcarDuvidosas(escopo) {
      marcarChamadas += 1;
      assert.deepEqual(escopo.ids, ['s1']);
      banco.get('s1').status = 'duvidosa'; return 1;
    }
  };
  let liberarTransporte;
  const transportePreso = new Promise((r) => { liberarTransporte = r; });
  const transportados = [];
  const opcoes = {
    __repoTeste: repo,
    __itensTeste: [...banco.values()],
    __conciliarTeste: async () => {},
    __intervaloMsTeste: 0,
    __enviarOperadorTeste: async (item) => {
      transportados.push(item.id);
      if (item.id === 's2') await transportePreso;
      return { mensagemId: 'mm-' + item.id };
    },
    aguardarConclusao: true
  };
  // Simultaneos na preparacao: o segundo nem seleciona nem marca.
  const p1 = wa.retomarLote('rafael', opcoes);
  const p2 = wa.retomarLote('rafael', opcoes);
  const r2 = await p2;
  assert.equal(r2.retomada.jaEmAndamento, true);
  assert.equal(r2.retomada.iniciada, false);
  // Durante a execucao ativa (s2 enviando): terceiro pedido idem,
  // e o item em envio NAO vira duvidosa.
  await esperarAte(async () => transportados.includes('s2'),
    'transporte do primeiro pendente');
  assert.equal(banco.get('s2').status, 'enviando');
  const r3 = await wa.retomarLote('rafael', opcoes);
  assert.equal(r3.retomada.jaEmAndamento, true);
  assert.equal(banco.get('s2').status, 'enviando',
    'execucao ativa intocada pelo pedido simultaneo');
  liberarTransporte();
  const r1 = await p1;
  assert.equal(r1.retomada.iniciada, true);
  assert.equal(r1.retomada.resultado.enviadas, 2);
  assert.deepEqual(transportados, ['s2', 's3'],
    'cada pendente transportado uma unica vez');
  assert.equal(marcarChamadas, 1, 'marcarDuvidosas so da primeira retomada');
  assert.equal(banco.get('s1').status, 'duvidosa');
  assert.equal(banco.get('s2').status, 'enviada');
  assert.equal(banco.get('s3').status, 'enviada');
  // Reserva liberada: novo pedido nao fica preso em jaEmAndamento.
  const r4 = await wa.retomarLote('rafael', {
    __repoTeste: repo, __itensTeste: [...banco.values()],
    __conciliarTeste: async () => {},
    __enviarOperadorTeste: async () => ({ mensagemId: 'x' }),
    aguardarConclusao: true
  });
  assert.equal(r4.retomada.jaEmAndamento, undefined);
  assert.equal(r4.retomada.pendentes, 0);
});

test('dois controlar retomar simultaneos: idempotente, sem duplicar', async () => {
  const usuario = 'mariana';
  const ids = ['sim-ap1', 'sim-ap2'];
  await semearFila(usuario, ids);
  const agoraRef = { valor: Date.parse('2026-12-31T14:00:00-03:00') };
  const transportados = [];
  let limiteUmaVez = true;
  const servico = servicoAgendamento(async (ag, item) => {
    if (item.oferta.aprovacaoId === 'sim-ap2' && limiteUmaVez) {
      limiteUmaVez = false;
      const e = new Error('Limite diario'); e.codigo = 'limite_diario';
      e.transporteIniciado = false; throw e;
    }
    transportados.push(item.oferta.aprovacaoId);
    return { status: 'enviada', mensagemId: 'm-' + item.oferta.aprovacaoId };
  }, agoraRef);
  const ag = await servico.criar(usuario, { destinoJid: '111@g.us',
    executarEm: '2026-12-31T14:01', intervaloSegundos: 5,
    ofertas: ids.map(ofertaAg) });
  agoraRef.valor += 61000;
  await servico.tick();
  assert.equal((await servico.listar(usuario))[0].estado, 'pausado');
  const [a, b] = await Promise.all([
    servico.controlar(usuario, ag.id, 'retomar'),
    servico.controlar(usuario, ag.id, 'retomar')
  ]);
  assert.ok(a && b, 'nenhum pedido simultaneo retorna null');
  assert.equal(a.estado, 'agendado');
  assert.equal(b.estado, 'agendado');
  await servico.tick();
  const atual = (await servico.listar(usuario))[0];
  assert.equal(atual.estado, 'concluido');
  assert.deepEqual(transportados, ids, 'zero duplicidade no transporte');
  const fila = (await filaU.carregarFila(usuario)).fila;
  assert.equal(fila.filter((i) => ids.includes(i.aprovacaoId)).length, 0);
  assert.equal(links.listar({ id: usuario })
    .filter((x) => ids.includes(x.aprovacaoId)).length, 2);
});
