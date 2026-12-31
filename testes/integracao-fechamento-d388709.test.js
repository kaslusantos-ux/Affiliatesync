'use strict';
/* Fechamento integracao d388709: operadores, reservas, RAM, suite. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const monitor = require('../monitorMemoria');
const loteEstado = require('../loteEstado');
const agendamentos = require('../agendamentosLote');

test('RAM: preventivo 80, critico 90, cooldown e recuperacao', async () => {
  let rss = 300 * 1024 * 1024;
  let agora = Date.parse('2026-12-30T20:00:00Z');
  const alertas = [];
  const m = monitor.criarMonitor({
    limiteMb: 512, cooldownMs: 60000,
    agora: () => agora,
    memoryUsage: () => ({ rss, heapUsed: rss / 2, heapTotal: rss, external: 1024 }),
    registrar: async (a) => alertas.push(a)
  });
  assert.equal((await m.amostrar()).alerta, null); // 58%
  rss = 420 * 1024 * 1024; // 82%
  assert.equal((await m.amostrar()).alerta.nivel, 'preventivo');
  assert.equal((await m.amostrar()).alerta, null); // cooldown
  agora += 61000;
  assert.equal((await m.amostrar()).alerta.nivel, 'preventivo'); // repeticao
  rss = 480 * 1024 * 1024; // 93,75%
  assert.equal((await m.amostrar()).alerta.nivel, 'critico');
  rss = 200 * 1024 * 1024;
  assert.equal((await m.amostrar()).medicao.faixa, 'normal');
  assert.equal(alertas.length, 3);
  assert.equal(monitor.limiteMb({}), 512);
  assert.equal(monitor.limiteMb({ MEMORIA_LIMITE_MB: '1024' }), 1024);
});

function repoFake(itens) {
  const banco = new Map(itens.map((i) => [i.id, { ...i }]));
  return {
    banco,
    async garantirItens(lista) {
      return lista.map((i) => ({ id: i.id, status: (banco.get(i.id) || {}).status || 'pendente',
        usuario: i.oferta._usuario }));
    },
    async reivindicar(id) {
      const it = banco.get(id);
      if (!it || !['pendente', 'erro'].includes(it.status)) return false;
      it.status = 'enviando'; return true;
    },
    async atualizarItem(id, status) { banco.get(id).status = status; },
    async contador() { return 0; },
    async incrementarContador() { return 1; }
  };
}

test('reserva: falha ao reservar nao trava item nem orfana idempotencia', async () => {
  const itens = [{ id: 'a1', oferta: { _usuario: 'mariana', titulo: 'X' } }];
  const repo = repoFake([{ id: 'a1', status: 'pendente', oferta: itens[0].oferta }]);
  const fins = [];
  const saida = await loteEstado.processarLote({
    itens, repositorio: repo, limiteDiario: 100,
    reservarContador: async () => { throw new Error('banco fora'); },
    liberarContador: async () => null,
    enviar: async () => { throw new Error('nao deveria enviar'); },
    aoTerminarItem: async (item, desfecho) => { fins.push(desfecho.status); return {}; }
  });
  assert.equal(saida.resultados[0].status, 'pendente');
  assert.equal(saida.resultados[0].codigo, 'reserva_contador_falhou');
  assert.equal(repo.banco.get('a1').status, 'pendente');
  assert.deepEqual(fins, ['pendente']); // aoTerminar cancela a reserva
});

test('reserva: limite atingido preserva pendente; liberacao pre-transporte devolve', async () => {
  const itens = [
    { id: 'b1', oferta: { _usuario: 'rafael', titulo: 'Y' } },
    { id: 'b2', oferta: { _usuario: 'rafael', titulo: 'Z' } }
  ];
  const repo = repoFake(itens.map((i) => ({ id: i.id, status: 'pendente', oferta: i.oferta })));
  let liberacoes = 0;
  const saida = await loteEstado.processarLote({
    itens, repositorio: repo, limiteDiario: 100,
    reservarContador: async (item) => item.id === 'b1' ? null : { id: 'r-b2', contador: 5 },
    liberarContador: async () => { liberacoes++; return { contador: 4 }; },
    enviar: async () => { const e = new Error('pausado'); e.codigo = 'PAUSADO_ANTES_DO_ENVIO'; throw e; }
  });
  assert.equal(saida.resultados[0].codigo, 'limite_diario');
  assert.equal(repo.banco.get('b1').status, 'pendente');
  assert.equal(liberacoes, 1);
  assert.equal(repo.banco.get('b2').status, 'pendente');
});

test('agendamento operador: limite pausa sem consumir, concilia e retoma', async () => {
  let agora = Date.parse('2026-12-30T12:00:00-03:00');
  const conciliados = [];
  let tentativas = 0;
  const servico = agendamentos.criarServico({
    agora: () => agora, esperar: async () => {},
    bloqueioGlobalAtivo: async () => false,
    conectadoUsuario: async () => true,
    destinoAutorizado: async () => true,
    validarAprovacao: async (u, o) => ({ id: o.aprovacaoId, usuario: u, mensagem: o.mensagemAprovada }),
    conciliarUsuario: async (u) => { conciliados.push(u); },
    enviarItem: async (ag, item) => {
      tentativas++;
      if (item.oferta.aprovacaoId === 'ap2' && tentativas <= 2) {
        const e = new Error('Limite diario atingido'); e.codigo = 'limite_diario'; throw e;
      }
      return { status: 'enviada', mensagemId: 'm-' + item.oferta.aprovacaoId };
    }
  });
  const ofertas = ['ap1', 'ap2', 'ap3'].map((id) => ({
    aprovacaoId: id, titulo: id, mensagemAprovada: 'msg ' + id
  }));
  const ag = await servico.criar('mariana', {
    destinoJid: '111@g.us', executarEm: '2026-12-30T12:01',
    intervaloSegundos: 5, ofertas
  });
  agora += 61000;
  await servico.tick();
  let atual = (await servico.listar('mariana'))[0];
  assert.equal(atual.estado, 'pausado');
  assert.deepEqual(atual.ofertas.map((i) => i.status), ['enviada', 'pendente', 'pendente']);
  assert.ok(conciliados.length >= 1 && conciliados.every((u) => u === 'mariana'), 'conciliacao so do operador');
  // Isolamento: outro operador nao ve nem controla.
  assert.equal((await servico.listar('rafael')).length, 0);
  await assert.rejects(() => servico.controlar('rafael', ag.id, 'retomar'), /não encontrado/);
  await servico.controlar('mariana', ag.id, 'retomar');
  await servico.tick();
  atual = (await servico.listar('mariana'))[0];
  assert.equal(atual.estado, 'concluido');
  assert.deepEqual(atual.ofertas.map((i) => i.status), ['enviada', 'enviada', 'enviada']);
});

test('retomada operador: so pendentes proprios, limite preserva restante', async () => {
  const wa = require('../whatsappAuto');
  const pendentes = [1, 2, 3].map((n) => ({
    id: 'op' + n, status: 'pendente',
    oferta: { _usuario: 'patricia', aprovacaoId: 'p' + n, titulo: 'P' + n }
  }));
  const repo = repoFake(pendentes.map((i) => ({ ...i })));
  let conciliacoes = 0;
  const r = await wa.__executarRetomadaOperadorParaTeste(
    'patricia', pendentes, '222@g.us', repo, {
      __intervaloMsTeste: 0,
      __conciliarTeste: async () => { conciliacoes++; },
      __enviarOperadorTeste: async (item) => {
        if (item.id === 'op2') {
          const e = new Error('Limite diario'); e.codigo = 'limite_diario'; throw e;
        }
        return { mensagemId: 'mm-' + item.id };
      }
    });
  assert.equal(r.enviadas, 1);
  assert.equal(r.limiteAtingido, true);
  assert.equal(repo.banco.get('op1').status, 'enviada');
  assert.equal(repo.banco.get('op2').status, 'pendente');
  assert.equal(repo.banco.get('op3').status, 'pendente');
  assert.equal(conciliacoes, 1);
});

test('rotas: retomar por sessao (operador proprio), monitor no servidor', () => {
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(server, /app\.post\('\/api\/whatsapp-auto\/retomar', async/);
  assert.doesNotMatch(server, /retomar', exigirAdmin/);
  assert.match(server, /monitorMemoria\.globalMonitor\(\)\.iniciar\(60000\)/);
  assert.match(server, /memoria:monitorMemoria/);
});
