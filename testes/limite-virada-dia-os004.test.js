'use strict';
// Final4 adaptado a OS-004: 15 cenarios comportamentais equivalentes
// (reserva individual por operador/dia, limite ate 400) + concorrencia.
const test = require('node:test');
const assert = require('node:assert');
const loteEstado = require('../loteEstado.js');

const D1 = '2026-12-30', D2 = '2026-12-31', D3 = '2027-01-01';
// 23:59:30 / 00:00:30 em Brasilia (UTC-3)
const T = (dia, hora) => new Date(dia + 'T' + hora + '-03:00');

function cenario(opcoes) {
  const o = opcoes || {};
  const contadores = Object.assign({}, o.contadores || {}); // 'usuario|dia' -> n
  const reservas = new Map();
  const usuario = o.usuario || 'mariana';
  const limite = o.limite || 100;
  let relogio = o.inicio || T(D1, '12:00:00');
  let fila = Promise.resolve();
  const serial = (fn) => { const r = fila.then(fn, fn); fila = r.catch(() => {}); return r; };
  const itensEstado = new Map();
  const repo = {
    async garantirItens(itens) {
      return itens.map((i) => ({ id: i.id, status: itensEstado.get(i.id) || 'pendente', usuario }));
    },
    async reivindicar(id) { itensEstado.set(id, 'enviando'); return true; },
    async atualizarItem(id, status) { itensEstado.set(id, status); },
    async contador(dia) {
      if (o.falhaContadorDia === dia) throw new Error('contador indisponivel');
      return contadores[usuario + '|' + dia] || 0;
    },
    async incrementarContador(dia) {
      contadores[usuario + '|' + dia] = (contadores[usuario + '|' + dia] || 0) + 1;
      return contadores[usuario + '|' + dia];
    }
  };
  async function reservarContador(item, diaAlvo) {
    return serial(async () => {
      if (o.aoReservar) await o.aoReservar(diaAlvo);
      const dia = diaAlvo || loteEstado.diaSaoPaulo(relogio);
      if (dia !== loteEstado.diaSaoPaulo(relogio)) {
        const e = new Error('dia anterior'); e.codigo = 'dia_desatualizado'; throw e;
      }
      const chave = usuario + '|' + dia;
      if ((contadores[chave] || 0) >= limite) return null;
      contadores[chave] = (contadores[chave] || 0) + 1;
      const reserva = { id: item.id + '|' + dia, usuario, dia, contador: contadores[chave] };
      reservas.set(reserva.id, reserva);
      return reserva;
    });
  }
  async function liberarContador(reserva) {
    return serial(async () => {
      if (!reservas.has(reserva.id)) return null;
      reservas.delete(reserva.id);
      const chave = reserva.usuario + '|' + reserva.dia;
      contadores[chave] -= 1;
      return { usuario: reserva.usuario, dia: reserva.dia, contador: contadores[chave] };
    });
  }
  return {
    contadores, reservas, repo, reservarContador, liberarContador, itensEstado,
    agora: () => relogio,
    virar: (dia, hora) => { relogio = T(dia, hora || '00:00:30'); },
    processar(itens, extra) {
      return loteEstado.processarLote(Object.assign({
        itens, repositorio: repo, limiteDiario: limite, intervaloMs: 0,
        agora: () => relogio, reservarContador, liberarContador,
        aoTerminarItem: async (item, desfecho) => ({
          estadoReserva: desfecho.status === 'enviada' ? 'enviada'
            : desfecho.status === 'duvidosa' ? 'duvidosa' : 'cancelada'
        })
      }, extra || {}));
    }
  };
}
const item = (id, usuario) => ({ id, oferta: { _usuario: usuario || 'mariana', titulo: id } });
const enviarConfirmando = (c, protecoes) => async (it, confirmar) => {
  await confirmar(protecoes || {});
  return { text: 'ok', key: { id: 'm-' + it.id } };
};

test('1 lote ativo cruza meia-noite entre envios, novo dia preservado', async () => {
  const c = cenario({ contadores: { 'mariana|2026-12-30': 99 }, inicio: T(D1, '23:59:00') });
  let n = 0;
  const saida = await c.processar([item('a'), item('b')], {
    enviar: async (it, confirmar) => { await confirmar({}); n++; if (n === 1) c.virar(D2); return { text: 'x' }; }
  });
  assert.strictEqual(saida.resultados.filter((r) => r.status === 'enviada').length, 2);
  assert.strictEqual(c.contadores['mariana|2026-12-30'], 100);
  assert.strictEqual(c.contadores['mariana|2026-12-31'], 1);
  assert.strictEqual(saida.dia, D2);
});

test('2 reinicio le contador do dia atual, nao o anterior', async () => {
  const c = cenario({ contadores: { 'mariana|2026-12-30': 100, 'mariana|2026-12-31': 0 }, inicio: T(D2, '08:00:00') });
  const saida = await c.processar([item('a')], { enviar: enviarConfirmando(c) });
  assert.strictEqual(saida.resultados[0].status, 'enviada');
  assert.strictEqual(c.contadores['mariana|2026-12-31'], 1);
});

test('3 duplicidade nao reenvia nem consome limite', async () => {
  const c = cenario({ contadores: { 'mariana|2026-12-30': 5 } });
  c.itensEstado.set('a', 'enviada');
  const saida = await c.processar([item('a')], { enviar: enviarConfirmando(c) });
  assert.strictEqual(saida.resultados[0].pulada, true);
  assert.strictEqual(c.contadores['mariana|2026-12-30'], 5);
  assert.strictEqual(c.reservas.size, 0);
});

test('4 meia-noite entre inicio e confirmacao: conta uma vez no dia de inicio', async () => {
  const c = cenario({ contadores: { 'mariana|2026-12-30': 99 }, inicio: T(D1, '23:59:59') });
  const saida = await c.processar([item('a')], {
    enviar: async (it, confirmar) => { await confirmar({}); c.virar(D2); return { text: 'x' }; }
  });
  assert.strictEqual(saida.resultados[0].status, 'enviada');
  assert.strictEqual(c.contadores['mariana|2026-12-30'], 100);
  assert.strictEqual(c.contadores['mariana|2026-12-31'] || 0, 0);
});

test('5 cota atingida encerra sem aguardar virada; retomada apos renovacao envia', async () => {
  const c = cenario({ contadores: { 'mariana|2026-12-30': 100 }, inicio: T(D1, '20:00:00') });
  let saida = await c.processar([item('a'), item('b')], { enviar: enviarConfirmando(c) });
  assert.strictEqual(saida.resultados.filter((r) => r.codigo === 'limite_diario').length, 2);
  c.virar(D2, '09:00:00');
  saida = await c.processar([item('a'), item('b')], { enviar: enviarConfirmando(c) });
  assert.strictEqual(saida.resultados.filter((r) => r.status === 'enviada').length, 2);
  assert.strictEqual(c.contadores['mariana|2026-12-31'], 2);
});

test('6 revalidacao antes, transporte depois: cota cheia no novo dia impede', async () => {
  const c = cenario({ contadores: { 'mariana|2026-12-30': 99, 'mariana|2026-12-31': 100 }, inicio: T(D1, '23:59:30') });
  let transportes = 0;
  const saida = await c.processar([item('a')], {
    antesDeEnviar: async () => { c.virar(D2); return { ok: true }; },
    enviar: async (it, confirmar) => { await confirmar({}); transportes++; return { text: 'x' }; }
  });
  assert.strictEqual(transportes, 0);
  assert.strictEqual(saida.resultados[0].status, 'pendente');
  assert.strictEqual(saida.resultados[0].codigo, 'limite_diario');
  assert.strictEqual(saida.resultados[0].estadoReserva, 'cancelada');
  assert.strictEqual(c.contadores['mariana|2026-12-30'], 99);
  assert.strictEqual(c.contadores['mariana|2026-12-31'], 100);
});

test('7 revalidacao antes, transporte depois: conta uma vez no novo dia', async () => {
  const c = cenario({ contadores: { 'mariana|2026-12-30': 99, 'mariana|2026-12-31': 2 }, inicio: T(D1, '23:59:30') });
  const saida = await c.processar([item('a')], {
    antesDeEnviar: async () => { c.virar(D2); return { ok: true }; },
    enviar: enviarConfirmando(c)
  });
  assert.strictEqual(saida.resultados[0].status, 'enviada');
  assert.strictEqual(c.contadores['mariana|2026-12-30'], 99);
  assert.strictEqual(c.contadores['mariana|2026-12-31'], 3);
});

test('8 falha ao consultar contador do novo dia: fail-closed sem transporte', async () => {
  const c = cenario({ contadores: { 'mariana|2026-12-30': 99 }, inicio: T(D1, '23:59:30'), falhaContadorDia: D2 });
  let transportes = 0;
  const saida = await c.processar([item('a'), item('b')], {
    aguardar: async () => {},
    enviar: async (it, confirmar) => {
      if (it.id === 'a') { await confirmar({}); transportes++; c.virar(D2); return { text: 'x' }; }
      await confirmar({}); transportes++; return { text: 'x' };
    }
  });
  assert.strictEqual(transportes, 1);
  assert.strictEqual(saida.resultados[1].status, 'pendente');
  assert.strictEqual(saida.resultados[1].codigo, 'contador_diario_indisponivel');
  assert.strictEqual(c.contadores['mariana|2026-12-31'] || 0, 0);
});

test('9 preparatoria interna cruza meia-noite: reconfirmacao colada bloqueia', async () => {
  const c = cenario({ contadores: { 'mariana|2026-12-30': 99, 'mariana|2026-12-31': 100 }, inicio: T(D1, '23:59:30') });
  let transportes = 0;
  const saida = await c.processar([item('a')], {
    enviar: async (it, confirmar) => {
      c.virar(D2); // thumbnail/preview cruzou a virada
      await confirmar({});
      transportes++; return { text: 'x' };
    }
  });
  assert.strictEqual(transportes, 0);
  assert.strictEqual(saida.resultados[0].codigo, 'limite_diario');
  assert.strictEqual(c.reservas.size, 0);
});

test('10 pausa durante consulta/reserva impede transporte e libera cota', async () => {
  let pausado = false;
  const c = cenario({ contadores: { 'mariana|2026-12-30': 10 },
    aoReservar: async () => { pausado = true; } });
  let transportes = 0;
  const saida = await c.processar([item('a')], {
    deveParar: () => (pausado ? 'pausado' : null),
    enviar: async (it, confirmar) => {
      await confirmar({ sincrona: () => {
        if (pausado) { const e = new Error('pausado'); e.codigo = 'PAUSADO_ANTES_DO_ENVIO'; e.transporteIniciado = false; throw e; }
      } });
      transportes++; return { text: 'x' };
    }
  });
  assert.strictEqual(transportes, 0);
  assert.strictEqual(saida.resultados[0].status, 'pendente');
  assert.strictEqual(c.contadores['mariana|2026-12-30'], 10);
  assert.strictEqual(c.reservas.size, 0);
});

test('11 cancelamento durante consulta impede transporte e libera cota', async () => {
  let cancelado = false;
  const c = cenario({ contadores: { 'mariana|2026-12-30': 10 },
    aoReservar: async () => { cancelado = true; } });
  let transportes = 0;
  const saida = await c.processar([item('a')], {
    deveParar: () => (cancelado ? 'cancelado' : null),
    enviar: async (it, confirmar) => {
      await confirmar({ sincrona: () => {
        if (cancelado) { const e = new Error('cancelado'); e.codigo = 'CANCELADO_ANTES_DO_ENVIO'; e.transporteIniciado = false; throw e; }
      } });
      transportes++; return { text: 'x' };
    }
  });
  assert.strictEqual(transportes, 0);
  assert.strictEqual(saida.resultados[0].status, 'cancelado');
  assert.strictEqual(c.contadores['mariana|2026-12-30'], 10);
});

test('12 lote simulado nunca toca contador real', async () => {
  const c = cenario({ contadores: { 'mariana|2026-12-30': 86 } });
  const saida = await c.processar([item('a'), item('b')], {
    simulacao: true, reservarContador: null,
    enviar: async () => ({ text: 'sim' })
  });
  assert.strictEqual(saida.resultados.filter((r) => r.status === 'simulada').length, 2);
  assert.strictEqual(c.contadores['mariana|2026-12-30'], 86);
  assert.strictEqual(c.reservas.size, 0);
});

test('13 virada durante bloqueio global: cota cheia no novo dia impede', async () => {
  const c = cenario({ contadores: { 'mariana|2026-12-30': 99, 'mariana|2026-12-31': 100 }, inicio: T(D1, '23:59:30') });
  let transportes = 0, consultas = 0;
  const saida = await c.processar([item('a')], {
    enviar: async (it, confirmar) => {
      await confirmar({ assincrona: async () => { consultas++; c.virar(D2); } });
      transportes++; return { text: 'x' };
    }
  });
  assert.strictEqual(transportes, 0);
  assert.strictEqual(saida.resultados[0].status, 'pendente');
  assert.strictEqual(saida.resultados[0].codigo, 'limite_diario');
  assert.strictEqual(saida.resultados[0].estadoReserva, 'cancelada');
  // reserva de ontem liberada, nenhum contador alterado
  assert.strictEqual(c.contadores['mariana|2026-12-30'], 99);
  assert.strictEqual(c.contadores['mariana|2026-12-31'], 100);
  assert.strictEqual(c.reservas.size, 0);
  assert.ok(consultas >= 1);
});

test('14 virada durante bloqueio global: cota livre repete e conta no novo dia', async () => {
  const c = cenario({ contadores: { 'mariana|2026-12-30': 99, 'mariana|2026-12-31': 2 }, inicio: T(D1, '23:59:30') });
  let consultas = 0;
  const saida = await c.processar([item('a')], {
    enviar: async (it, confirmar) => {
      const auth = await confirmar({ assincrona: async () => { consultas++; if (consultas === 1) c.virar(D2); } });
      assert.strictEqual(auth.dia, D2);
      return { text: 'x' };
    }
  });
  assert.strictEqual(consultas, 2);
  assert.strictEqual(saida.resultados[0].status, 'enviada');
  assert.strictEqual(c.contadores['mariana|2026-12-30'], 99);
  assert.strictEqual(c.contadores['mariana|2026-12-31'], 3);
  assert.strictEqual(c.reservas.size, 1);
  assert.strictEqual([...c.reservas.values()][0].dia, D2);
});

test('15 segunda virada na validacao repetida: fail-closed sem transporte', async () => {
  const c = cenario({ contadores: { 'mariana|2026-12-30': 99, 'mariana|2026-12-31': 2 }, inicio: T(D1, '23:59:30') });
  let transportes = 0, consultas = 0;
  const saida = await c.processar([item('a')], {
    enviar: async (it, confirmar) => {
      await confirmar({ assincrona: async () => {
        consultas++;
        if (consultas === 1) c.virar(D2);
        else c.virar(D3);
      } });
      transportes++; return { text: 'x' };
    }
  });
  assert.strictEqual(transportes, 0);
  assert.strictEqual(saida.resultados[0].status, 'pendente');
  assert.strictEqual(saida.resultados[0].estadoReserva, 'cancelada');
  assert.strictEqual(c.contadores['mariana|2026-12-30'], 99);
  assert.strictEqual(c.contadores['mariana|2026-12-31'], 2);
  assert.strictEqual(c.reservas.size, 0);
});

test('16 concorrencia entre operadores: isolamento e teto por pessoa (400)', async () => {
  // Servico compartilhado serializado, dois operadores simultaneos.
  const contadores = { 'mariana|2026-12-30': 398, 'rafael|2026-12-30': 0 };
  let fila = Promise.resolve();
  const serial = (fn) => { const r = fila.then(fn, fn); fila = r.catch(() => {}); return r; };
  const mk = (usuario, limite) => {
    const c = cenario({ usuario, limite });
    c.reservarContador = (it, dia) => serial(async () => {
      const chave = usuario + '|' + dia;
      if ((contadores[chave] || 0) >= limite) return null;
      contadores[chave]++;
      return { id: it.id + '|' + dia, usuario, dia, contador: contadores[chave] };
    });
    c.repo.contador = async (dia) => contadores[usuario + '|' + dia] || 0;
    return c;
  };
  const m = mk('mariana', 400), r = mk('rafael', 400);
  const itensM = [1, 2, 3, 4].map((n) => item('m' + n, 'mariana'));
  const itensR = [1, 2, 3].map((n) => item('r' + n, 'rafael'));
  const [sm, sr] = await Promise.all([
    m.processar(itensM, { enviar: enviarConfirmando(m), reservarContador: m.reservarContador }),
    r.processar(itensR, { enviar: enviarConfirmando(r), reservarContador: r.reservarContador })
  ]);
  assert.strictEqual(sm.resultados.filter((x) => x.status === 'enviada').length, 2);
  assert.strictEqual(sm.resultados.filter((x) => x.codigo === 'limite_diario').length, 2);
  assert.strictEqual(sr.resultados.filter((x) => x.status === 'enviada').length, 3);
  assert.strictEqual(contadores['mariana|2026-12-30'], 400);
  assert.strictEqual(contadores['rafael|2026-12-30'], 3);
});

test('17 reserva do dia anterior nao autoriza: liberada e refeita no novo dia', async () => {
  const c = cenario({ contadores: { 'mariana|2026-12-30': 50, 'mariana|2026-12-31': 0 }, inicio: T(D1, '23:59:30') });
  const saida = await c.processar([item('a')], {
    enviar: async (it, confirmar) => {
      await confirmar({ assincrona: async () => c.virar(D2) });
      return { text: 'x' };
    }
  });
  assert.strictEqual(saida.resultados[0].status, 'enviada');
  assert.strictEqual(c.contadores['mariana|2026-12-30'], 50);
  assert.strictEqual(c.contadores['mariana|2026-12-31'], 1);
});

// --- Envio individual (whatsappUsuario.enviar): cenarios CTO ---
const fs = require('fs');
const path = require('path');
const whatsappUsuario = require('../whatsappUsuario.js');
const whatsappAuto = require('../whatsappAuto.js');
const envioSeguro = require('../envioSeguro.js');

async function cenarioIndividual(comportamento) {
  const arquivoEstado = path.join(__dirname, '..', 'whatsapp-usuario-estado.json');
  const anterior = fs.existsSync(arquivoEstado) ? fs.readFileSync(arquivoEstado, 'utf8') : null;
  const originais = {
    reservar: whatsappAuto.reservarContadorDiario,
    liberar: whatsappAuto.liberarReservaContador,
    limite: whatsappAuto.limiteEfetivo,
    hoje: whatsappAuto.hojeLocal,
    autorizar: envioSeguro.autorizarEnvio,
    bloqueio: envioSeguro.garantirBloqueioGlobal,
    finalizar: envioSeguro.finalizarReserva
  };
  const chamadas = { reservar: [], liberar: [], finalizar: [], transporte: 0 };
  let diaAtual = D1;
  whatsappUsuario.limparCacheRegistros();
  whatsappUsuario.gravar('mariana', { aceiteRisco: true });
  const e = whatsappUsuario.estado('mariana');
  e.conectado = true;
  e.grupos = [{ id: '999@g.us', nome: 'Grupo Mariana' }];
  e.sock = { sendMessage: async () => { chamadas.transporte++; return { key: { id: 'm1' } }; } };
  envioSeguro.garantirBloqueioGlobal = async () => true;
  envioSeguro.autorizarEnvio = async () => ({ ok: true, mensagem: 'oferta aprovada', chaveIdempotencia: 'mariana|aprov1|999@g.us' });
  envioSeguro.finalizarReserva = async (chave, estado, detalhe) => {
    chamadas.finalizar.push({ chave, estado, detalhe });
    if (comportamento.falhaFinalizar) throw new Error('idempotencia indisponivel');
    return { chave, estado };
  };
  whatsappAuto.limiteEfetivo = () => 100;
  whatsappAuto.hojeLocal = () => diaAtual;
  whatsappAuto.reservarContadorDiario = async (usuario, limite, opts) => {
    chamadas.reservar.push({ usuario, dia: diaAtual, chave: opts && opts.chave });
    if (chamadas.reservar.length === 1) {
      // Reserva feita as 23:59:30; a virada cai antes do transporte.
      const reserva = { id: 'reserva-ontem', usuario, dia: D1, contador: 50 };
      diaAtual = D2;
      return reserva;
    }
    if (comportamento.falhaReservarNovoDia) throw new Error('timeout ao reservar (persistencia incerta)');
    return { id: 'reserva-hoje', usuario, dia: D2, contador: 1 };
  };
  whatsappAuto.liberarReservaContador = async (reserva) => {
    chamadas.liberar.push(reserva.id);
    if (comportamento.falhaLiberar) throw new Error('liberacao indisponivel');
    return { usuario: reserva.usuario, dia: reserva.dia, contador: 49 };
  };
  try {
    const oferta = { mensagemAprovada: 'oferta aprovada', _usuario: 'mariana' };
    let erro = null, resultado = null;
    try {
      resultado = await whatsappUsuario.enviar('mariana', 'operador', '999@g.us', oferta.mensagemAprovada, true, { oferta });
    } catch (err) { erro = err; }
    const pendencias = (whatsappUsuario.registroCache('mariana').pendenciasReconciliacaoReserva || []);
    return { chamadas, erro, resultado, pendencias };
  } finally {
    whatsappAuto.reservarContadorDiario = originais.reservar;
    whatsappAuto.liberarReservaContador = originais.liberar;
    whatsappAuto.limiteEfetivo = originais.limite;
    whatsappAuto.hojeLocal = originais.hoje;
    envioSeguro.autorizarEnvio = originais.autorizar;
    envioSeguro.garantirBloqueioGlobal = originais.bloqueio;
    envioSeguro.finalizarReserva = originais.finalizar;
    whatsappUsuario.limparCacheRegistros();
    if (anterior == null) { try { fs.unlinkSync(arquivoEstado); } catch (err) {} }
    else fs.writeFileSync(arquivoEstado, anterior);
  }
}

test('18 individual: falha ao liberar reserva de ontem impede transporte e nova reserva', async () => {
  const c = await cenarioIndividual({ falhaLiberar: true });
  assert.ok(c.erro);
  assert.strictEqual(c.erro.codigo, 'liberacao_reserva_falhou');
  assert.strictEqual(c.erro.transporteIniciado, false);
  assert.strictEqual(c.erro.reconciliacaoPendente, true);
  assert.strictEqual(c.chamadas.transporte, 0);
  assert.strictEqual(c.chamadas.reservar.length, 1); // nenhuma cota nova consumida
  assert.deepStrictEqual(c.chamadas.liberar, ['reserva-ontem']);
  assert.deepStrictEqual(c.chamadas.finalizar.map((f) => f.estado), ['cancelada']); // oferta volta a pendente
  assert.strictEqual(c.pendencias.length, 1);
  assert.strictEqual(c.pendencias[0].motivo, 'liberacao_reserva_dia_anterior_falhou');
  assert.strictEqual(c.pendencias[0].reservaId, 'reserva-ontem');
  assert.strictEqual(c.pendencias[0].diaReserva, D1);
});

test('19 individual: falha ao reservar no novo dia finaliza idempotencia e preserva pendente', async () => {
  const c = await cenarioIndividual({ falhaReservarNovoDia: true });
  assert.ok(c.erro);
  assert.strictEqual(c.erro.codigo, 'reserva_contador_falhou');
  assert.strictEqual(c.erro.transporteIniciado, false);
  assert.strictEqual(c.erro.reconciliacaoPendente, true);
  assert.strictEqual(c.chamadas.transporte, 0);
  assert.strictEqual(c.chamadas.reservar.length, 2); // ontem liberada, hoje tentada 1x
  assert.deepStrictEqual(c.chamadas.liberar, ['reserva-ontem']);
  assert.deepStrictEqual(c.chamadas.finalizar.map((f) => f.estado), ['cancelada']);
  assert.strictEqual(c.pendencias.length, 1);
  assert.strictEqual(c.pendencias[0].motivo, 'reserva_novo_dia_falhou');
  assert.strictEqual(c.pendencias[0].diaReserva, D2);
});

test('20 individual: falha ao finalizar idempotencia apos reserva incerta registra pendencia', async () => {
  const c = await cenarioIndividual({ falhaReservarNovoDia: true, falhaFinalizar: true });
  assert.ok(c.erro);
  assert.strictEqual(c.erro.transporteIniciado, false);
  assert.strictEqual(c.erro.idempotenciaPendente, true);
  assert.strictEqual(c.chamadas.transporte, 0);
  assert.strictEqual(c.pendencias.length, 2);
  assert.ok(c.pendencias.some((p) => p.motivo === 'finalizar_idempotencia_falhou:reserva_novo_dia_falhou'));
});
