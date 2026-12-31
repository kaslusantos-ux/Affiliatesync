'use strict';
const test = require('node:test');
const assert = require('node:assert');
const loteEstado = require('../loteEstado');

function repoFake(contadores) {
  const itens = new Map();
  return {
    contadores,
    async garantirItens(lista) {
      return lista.map((i) => ({ id: i.id, status: itens.get(i.id) || 'pendente', usuario: 'lucas-barbara' }));
    },
    async reivindicar(id) { if (itens.get(id) === 'enviada') return false; itens.set(id, 'enviando'); return true; },
    async atualizarItem(id, status) { itens.set(id, status); },
    async contador(dia) { return contadores[dia] || 0; },
    async incrementarContador(dia) { contadores[dia] = (contadores[dia] || 0) + 1; return contadores[dia]; },
    marcarEnviada(id) { itens.set(id, 'enviada'); }
  };
}
const item = (id) => ({ id, oferta: { _usuario: 'lucas-barbara' } });

test('lote ativo cruza a meia-noite entre envios e preserva envios do novo dia', async () => {
  // Lote ativo (cota ainda nao atingida): 30/12 com 99; 31/12 ja com 2
  // envios reais. 'a' envia as 23:59 de Brasilia e fecha a cota de 30/12;
  // o intervalo entre itens cruza a meia-noite e 'b', ja no novo dia,
  // envia contando sobre os 2 existentes: 2+1=3.
  const repo = repoFake({ '2026-12-30': 99, '2026-12-31': 2 });
  let agora = '2026-12-31T02:59:00.000Z'; // 30/12 23:59 Brasilia
  const saida = await loteEstado.processarLote({
    itens: [item('a'), item('b')], repositorio: repo, limiteDiario: 100,
    intervaloMs: 1, agora: () => agora,
    aguardar: async () => { agora = '2026-12-31T03:01:00.000Z'; },
    enviar: async () => ({ key: { id: 'x' } })
  });
  assert.strictEqual(saida.resultados[0].status, 'enviada');
  assert.strictEqual(saida.resultados[1].status, 'enviada');
  assert.strictEqual(repo.contadores['2026-12-30'], 100);
  assert.strictEqual(repo.contadores['2026-12-31'], 3);
  assert.strictEqual(saida.dia, '2026-12-31');
  assert.strictEqual(saida.contadorDiario, 3);
});

test('reinicio rele o contador do dia atual, nao o do dia anterior', async () => {
  const repo = repoFake({ '2026-12-30': 86, '2026-12-31': 0 });
  const saida = await loteEstado.processarLote({
    itens: [item('c')], repositorio: repo, limiteDiario: 100, intervaloMs: 0,
    agora: () => '2026-12-31T13:47:00.000Z', // 31/12 10:47 Brasilia
    enviar: async () => ({ key: { id: 'y' } })
  });
  assert.strictEqual(saida.resultados[0].status, 'enviada');
  assert.strictEqual(saida.contadorDiario, 1);
});

test('duplicidade nao reenvia nem consome limite', async () => {
  const repo = repoFake({ '2026-12-31': 5 });
  repo.marcarEnviada('d');
  let envios = 0;
  const saida = await loteEstado.processarLote({
    itens: [item('d')], repositorio: repo, limiteDiario: 100, intervaloMs: 0,
    agora: () => '2026-12-31T13:47:00.000Z',
    enviar: async () => { envios++; return { key: { id: 'z' } }; }
  });
  assert.strictEqual(envios, 0);
  assert.strictEqual(saida.resultados[0].pulada, true);
  assert.strictEqual(repo.contadores['2026-12-31'], 5);
});

test('meia-noite entre inicio e confirmacao: conta uma vez, no dia de inicio', async () => {
  const repo = repoFake({ '2026-12-30': 99, '2026-12-31': 2 });
  let agora = '2026-12-31T02:59:30.000Z'; // 30/12 23:59:30 Brasilia
  const saida = await loteEstado.processarLote({
    itens: [item('e'), item('f')], repositorio: repo, limiteDiario: 100,
    intervaloMs: 0, agora: () => agora,
    enviar: async () => { agora = '2026-12-31T03:00:30.000Z'; return { key: { id: 'w' } }; }
  });
  // 'e' iniciou 30/12 e confirmou 31/12: 99->100 em 30/12, nada em 31/12.
  // 'f' ja e do novo dia: 2->3 em 31/12. Total incrementado = 2, sem dupla.
  assert.strictEqual(saida.resultados[0].status, 'enviada');
  assert.strictEqual(saida.resultados[1].status, 'enviada');
  assert.strictEqual(repo.contadores['2026-12-30'], 100);
  assert.strictEqual(repo.contadores['2026-12-31'], 3);
});

test('cota atingida encerra o lote sem aguardar a virada; retomada apos renovacao envia os pendentes', async () => {
  // Politica comercial: com a cota de 30/12 cheia as 23:58, o lote
  // encerra na hora (sem esperar a meia-noite), itens pendentes.
  const repo = repoFake({ '2026-12-30': 100, '2026-12-31': 0 });
  let esperas = 0;
  const primeira = await loteEstado.processarLote({
    itens: [item('g'), item('h')], repositorio: repo, limiteDiario: 100,
    intervaloMs: 1, agora: () => '2026-12-31T02:58:00.000Z', // 30/12 23:58
    aguardar: async () => { esperas++; },
    enviar: async () => ({ key: { id: 'v' } })
  });
  assert.strictEqual(primeira.resultados[0].codigo, 'limite_diario');
  assert.strictEqual(primeira.resultados[0].status, 'pendente');
  assert.strictEqual(primeira.resultados[1].codigo, 'limite_diario');
  assert.strictEqual(esperas, 0);
  assert.strictEqual(repo.contadores['2026-12-31'], 0);
  // Retomada autorizada ja em 31/12: os mesmos pendentes enviam e
  // contam no novo dia, sem reenviar nada de 30/12.
  const retomada = await loteEstado.processarLote({
    itens: [item('g'), item('h')], repositorio: repo, limiteDiario: 100,
    intervaloMs: 0, agora: () => '2026-12-31T03:02:00.000Z', // 31/12 00:02
    enviar: async () => ({ key: { id: 'v2' } })
  });
  assert.strictEqual(retomada.resultados[0].status, 'enviada');
  assert.strictEqual(retomada.resultados[1].status, 'enviada');
  assert.strictEqual(repo.contadores['2026-12-30'], 100);
  assert.strictEqual(repo.contadores['2026-12-31'], 2);
  assert.strictEqual(retomada.dia, '2026-12-31');
});

test('revalidacao antes da meia-noite e transporte depois: cota cheia no novo dia impede o envio', async () => {
  // 30/12 com 99 (cota livre no inicio do item) e 31/12 ja com 100.
  // A revalidacao (antesDeEnviar) comeca 23:59:30 de 30/12 e termina
  // 00:00:30 de 31/12: o transporte nao pode sair contando em 30/12
  // nem ultrapassar a cota de 31/12. Item pendente, reserva finalizada.
  const repo = repoFake({ '2026-12-30': 99, '2026-12-31': 100 });
  let agora = '2026-12-31T02:59:30.000Z'; // 30/12 23:59:30 Brasilia
  let transportes = 0;
  const fins = [];
  const saida = await loteEstado.processarLote({
    itens: [item('i')], repositorio: repo, limiteDiario: 100,
    intervaloMs: 0, agora: () => agora,
    antesDeEnviar: async () => { agora = '2026-12-31T03:00:30.000Z'; return { ok: true }; },
    aoTerminarItem: async (it, desfecho) => { fins.push(desfecho.status); return { estadoReserva: 'cancelada' }; },
    enviar: async () => { transportes++; return { key: { id: 't' } }; }
  });
  assert.strictEqual(transportes, 0);
  assert.strictEqual(saida.resultados[0].status, 'pendente');
  assert.strictEqual(saida.resultados[0].codigo, 'limite_diario');
  assert.strictEqual(saida.resultados[0].estadoReserva, 'cancelada');
  assert.deepStrictEqual(fins, ['pendente']);
  assert.strictEqual(repo.contadores['2026-12-30'], 99);
  assert.strictEqual(repo.contadores['2026-12-31'], 100);
  assert.strictEqual(saida.dia, '2026-12-31');
  assert.strictEqual(saida.contadorDiario, 100);
});

test('revalidacao antes da meia-noite e transporte depois: conta uma vez no novo dia', async () => {
  // Mesmo cruzamento, mas 31/12 com cota livre (2): envia e conta
  // 2->3 em 31/12; 30/12 permanece 99 (sem vazar para o dia anterior).
  const repo = repoFake({ '2026-12-30': 99, '2026-12-31': 2 });
  let agora = '2026-12-31T02:59:30.000Z'; // 30/12 23:59:30 Brasilia
  const saida = await loteEstado.processarLote({
    itens: [item('j')], repositorio: repo, limiteDiario: 100,
    intervaloMs: 0, agora: () => agora,
    antesDeEnviar: async () => { agora = '2026-12-31T03:00:30.000Z'; return { ok: true }; },
    enviar: async () => ({ key: { id: 'u' } })
  });
  assert.strictEqual(saida.resultados[0].status, 'enviada');
  assert.strictEqual(repo.contadores['2026-12-30'], 99);
  assert.strictEqual(repo.contadores['2026-12-31'], 3);
  assert.strictEqual(saida.dia, '2026-12-31');
  assert.strictEqual(saida.contadorDiario, 3);
});

test('falha ao consultar contador do novo dia apos revalidacao: fail-closed sem transporte', async () => {
  const repo = repoFake({ '2026-12-30': 99, '2026-12-31': 2 });
  const contadorOriginal = repo.contador.bind(repo);
  repo.contador = async (dia) => {
    if (dia === '2026-12-31') throw new Error('consulta indisponivel');
    return contadorOriginal(dia);
  };
  let agora = '2026-12-31T02:59:30.000Z';
  let transportes = 0;
  const saida = await loteEstado.processarLote({
    itens: [item('k')], repositorio: repo, limiteDiario: 100,
    intervaloMs: 0, agora: () => agora,
    antesDeEnviar: async () => { agora = '2026-12-31T03:00:30.000Z'; return { ok: true }; },
    aoTerminarItem: async () => ({ estadoReserva: 'cancelada' }),
    enviar: async () => { transportes++; return { key: { id: 's' } }; }
  });
  assert.strictEqual(transportes, 0);
  assert.strictEqual(saida.resultados[0].status, 'pendente');
  assert.strictEqual(saida.resultados[0].codigo, 'contador_diario_indisponivel');
  assert.strictEqual(saida.resultados[0].estadoReserva, 'cancelada');
  assert.strictEqual(repo.contadores['2026-12-30'], 99);
  assert.strictEqual(repo.contadores['2026-12-31'], 2);
});

test('preparatoria interna do transporte cruza a meia-noite: reconfirmacao colada no transporte bloqueia', async () => {
  // A confirmacao inicial (antes de enviar) ainda e 30/12; a preparacao
  // interna do transporte (thumbnail/preview no caminho real) cruza a
  // meia-noite e a reconfirmacao imediatamente antes do sendMessage
  // encontra 31/12 com cota cheia: nada sai.
  const repo = repoFake({ '2026-12-30': 99, '2026-12-31': 100 });
  let agora = '2026-12-31T02:59:50.000Z'; // 30/12 23:59:50 Brasilia
  let transportes = 0;
  const saida = await loteEstado.processarLote({
    itens: [item('l')], repositorio: repo, limiteDiario: 100,
    intervaloMs: 0, agora: () => agora,
    antesDeEnviar: async () => ({ ok: true }),
    aoTerminarItem: async () => ({ estadoReserva: 'cancelada' }),
    enviar: async (it, confirmarDiaECotaAntesTransporte) => {
      agora = '2026-12-31T03:00:10.000Z'; // preparacao cruzou 00:00
      await confirmarDiaECotaAntesTransporte();
      transportes++; // sendMessage ficticio: nunca alcancado
      return { key: { id: 'r' } };
    }
  });
  assert.strictEqual(transportes, 0);
  assert.strictEqual(saida.resultados[0].status, 'pendente');
  assert.strictEqual(saida.resultados[0].codigo, 'limite_diario');
  assert.strictEqual(saida.resultados[0].estadoReserva, 'cancelada');
  assert.strictEqual(repo.contadores['2026-12-30'], 99);
  assert.strictEqual(repo.contadores['2026-12-31'], 100);
});

test('pausa durante a consulta do contador impede o transporte', async () => {
  // Revalidacao cruza a meia-noite; durante repo.contador(novo dia) o
  // operador pausa. A reconfirmacao apos a consulta bloqueia: nada sai,
  // item pendente, reserva cancelada, contadores intactos.
  const repo = repoFake({ '2026-12-30': 99, '2026-12-31': 2 });
  let parada = null;
  const contadorOriginal = repo.contador.bind(repo);
  repo.contador = async (dia) => {
    const v = await contadorOriginal(dia);
    if (dia === '2026-12-31') parada = 'pausado';
    return v;
  };
  let agora = '2026-12-31T02:59:30.000Z';
  let transportes = 0;
  const saida = await loteEstado.processarLote({
    itens: [item('m')], repositorio: repo, limiteDiario: 100,
    intervaloMs: 0, agora: () => agora,
    deveParar: () => parada,
    antesDeEnviar: async () => { agora = '2026-12-31T03:00:30.000Z'; return { ok: true }; },
    aoTerminarItem: async () => ({ estadoReserva: 'cancelada' }),
    enviar: async () => { transportes++; return { key: { id: 'p' } }; }
  });
  assert.strictEqual(transportes, 0);
  assert.strictEqual(saida.resultados[0].status, 'pendente');
  assert.strictEqual(saida.resultados[0].codigo, 'pausado');
  assert.strictEqual(saida.resultados[0].estadoReserva, 'cancelada');
  assert.deepStrictEqual(repo.contadores, { '2026-12-30': 99, '2026-12-31': 2 });
});

test('cancelamento durante a consulta do contador impede o transporte', async () => {
  const repo = repoFake({ '2026-12-30': 99, '2026-12-31': 2 });
  let parada = null;
  const contadorOriginal = repo.contador.bind(repo);
  repo.contador = async (dia) => {
    const v = await contadorOriginal(dia);
    if (dia === '2026-12-31') parada = 'cancelado';
    return v;
  };
  let agora = '2026-12-31T02:59:30.000Z';
  let transportes = 0;
  const saida = await loteEstado.processarLote({
    itens: [item('n'), item('o')], repositorio: repo, limiteDiario: 100,
    intervaloMs: 0, agora: () => agora,
    deveParar: () => parada,
    antesDeEnviar: async () => { agora = '2026-12-31T03:00:30.000Z'; return { ok: true }; },
    aoTerminarItem: async () => ({ estadoReserva: 'cancelada' }),
    enviar: async () => { transportes++; return { key: { id: 'q' } }; }
  });
  assert.strictEqual(transportes, 0);
  assert.strictEqual(saida.resultados[0].status, 'cancelado');
  assert.strictEqual(saida.resultados[0].codigo, 'cancelado');
  assert.strictEqual(saida.resultados[0].estadoReserva, 'cancelada');
  assert.strictEqual(saida.resultados[1].status, 'cancelado');
  assert.deepStrictEqual(repo.contadores, { '2026-12-30': 99, '2026-12-31': 2 });
});

test('lote simulado nunca toca o contador de envios reais', async () => {
  const repo = repoFake({ '2026-12-31': 86 });
  let consultas = 0;
  const contadorOriginal = repo.contador.bind(repo);
  repo.contador = async (dia) => { consultas++; return contadorOriginal(dia); };
  const saida = await loteEstado.processarLote({
    itens: [item('s1'), item('s2')], repositorio: repo, limiteDiario: 100,
    simulacao: true, intervaloMs: 0,
    agora: () => '2026-12-31T13:47:00.000Z',
    enviar: async () => ({ text: 'simulada' })
  });
  assert.strictEqual(saida.resultados[0].status, 'simulada');
  assert.strictEqual(saida.resultados[1].status, 'simulada');
  assert.strictEqual(consultas, 0);
  assert.deepStrictEqual(repo.contadores, { '2026-12-31': 86 });
});

test('virada durante a consulta ao bloqueio global: cota cheia no novo dia impede o envio', async () => {
  // Comportamental: dia/cota autorizados ainda em 30/12; a protecao
  // final assincrona (consulta ao bloqueio global) cruza a meia-noite.
  // A confirmacao sincrona detecta a virada, repete a validacao com o
  // contador de 31/12 (100, cheio) e nada sai: item pendente, reserva
  // cancelada, nenhum contador consumido.
  const repo = repoFake({ '2026-12-30': 99, '2026-12-31': 100 });
  let agora = '2026-12-31T02:59:50.000Z'; // 30/12 23:59:50 Brasilia
  let transportes = 0;
  let consultasBloqueio = 0;
  const saida = await loteEstado.processarLote({
    itens: [item('bg1')], repositorio: repo, limiteDiario: 100,
    intervaloMs: 0, agora: () => agora,
    antesDeEnviar: async () => ({ ok: true }),
    aoTerminarItem: async () => ({ estadoReserva: 'cancelada' }),
    enviar: async (it, confirmar) => {
      await confirmar({
        assincrona: async () => {
          consultasBloqueio++;
          agora = '2026-12-31T03:00:10.000Z'; // consulta cruzou 00:00
        },
        sincrona: () => {}
      });
      transportes++; // sendMessage ficticio: nunca alcancado
      return { key: { id: 'bg1' } };
    }
  });
  assert.strictEqual(transportes, 0);
  assert.strictEqual(consultasBloqueio, 1);
  assert.strictEqual(saida.resultados[0].status, 'pendente');
  assert.strictEqual(saida.resultados[0].codigo, 'limite_diario');
  assert.strictEqual(saida.resultados[0].estadoReserva, 'cancelada');
  assert.deepStrictEqual(repo.contadores, { '2026-12-30': 99, '2026-12-31': 100 });
  assert.strictEqual(saida.dia, '2026-12-31');
  assert.strictEqual(saida.contadorDiario, 100);
});

test('virada durante a consulta ao bloqueio global: cota livre repete validacao e conta no novo dia', async () => {
  // Mesmo cruzamento, 31/12 com 2: a validacao repetida consulta o
  // contador e a protecao de novo, envia e conta 2->3 em 31/12;
  // 30/12 intacto, contagem uma unica vez.
  const repo = repoFake({ '2026-12-30': 99, '2026-12-31': 2 });
  let agora = '2026-12-31T02:59:50.000Z';
  let transportes = 0;
  let consultasBloqueio = 0;
  const saida = await loteEstado.processarLote({
    itens: [item('bg2')], repositorio: repo, limiteDiario: 100,
    intervaloMs: 0, agora: () => agora,
    antesDeEnviar: async () => ({ ok: true }),
    enviar: async (it, confirmar) => {
      const diaAutorizado = await confirmar({
        assincrona: async () => {
          consultasBloqueio++;
          agora = '2026-12-31T03:00:10.000Z';
        },
        sincrona: () => {}
      });
      assert.strictEqual(diaAutorizado, '2026-12-31');
      transportes++;
      return { key: { id: 'bg2' } };
    }
  });
  assert.strictEqual(transportes, 1);
  assert.strictEqual(consultasBloqueio, 2); // validacao repetida uma vez
  assert.strictEqual(saida.resultados[0].status, 'enviada');
  assert.deepStrictEqual(repo.contadores, { '2026-12-30': 99, '2026-12-31': 3 });
  assert.strictEqual(saida.dia, '2026-12-31');
  assert.strictEqual(saida.contadorDiario, 3);
});

test('segunda virada durante a validacao repetida: fail-closed sem transporte', async () => {
  // A protecao assincrona cruza a meia-noite nas duas tentativas
  // (30/12 -> 31/12 -> 01/01): sem confirmacao segura, nada sai,
  // item pendente, reserva cancelada, contadores intactos.
  const repo = repoFake({ '2026-12-30': 99, '2026-12-31': 2, '2027-01-01': 0 });
  let agora = '2026-12-31T02:59:50.000Z';
  let transportes = 0;
  const saida = await loteEstado.processarLote({
    itens: [item('bg3')], repositorio: repo, limiteDiario: 100,
    intervaloMs: 0, agora: () => agora,
    antesDeEnviar: async () => ({ ok: true }),
    aoTerminarItem: async () => ({ estadoReserva: 'cancelada' }),
    enviar: async (it, confirmar) => {
      await confirmar({
        assincrona: async () => {
          agora = agora.startsWith('2026-12-31T02')
            ? '2026-12-31T03:00:10.000Z' : '2027-01-01T03:00:10.000Z';
        },
        sincrona: () => {}
      });
      transportes++;
      return { key: { id: 'bg3' } };
    }
  });
  assert.strictEqual(transportes, 0);
  assert.strictEqual(saida.resultados[0].status, 'pendente');
  assert.strictEqual(saida.resultados[0].codigo, 'contador_diario_indisponivel');
  assert.strictEqual(saida.resultados[0].estadoReserva, 'cancelada');
  assert.deepStrictEqual(repo.contadores,
    { '2026-12-30': 99, '2026-12-31': 2, '2027-01-01': 0 });
});
