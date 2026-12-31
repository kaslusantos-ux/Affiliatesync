const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const cd = require('../contadoresDiarios.js');
const DIA = '2026-12-30';

test('retomada liberada respeita limite e nao consome indevido', async () => {
  const svc = cd.criarServico(cd.criarAdaptadorMemoria({}));
  const id = crypto.randomUUID();
  const a = await svc.reservar({ usuario: 'mariana', dia: DIA, limite: 1, reservaId: id });
  assert.strictEqual(a.contador, 1);
  assert.strictEqual((await svc.liberar(id)).contador, 0);
  // Outro envio ocupa a vaga; retomada com limite cheio fica liberada.
  await svc.reservar({ usuario: 'mariana', dia: DIA, limite: 1, reservaId: crypto.randomUUID() });
  assert.strictEqual(await svc.reservar({ usuario: 'mariana', dia: DIA, limite: 1, reservaId: id }), null);
  // Administrador sobe o limite: retomada consome exatamente 1.
  const r = await svc.reservar({ usuario: 'mariana', dia: DIA, limite: 400, reservaId: id });
  assert.strictEqual(r.retomada, true);
  assert.strictEqual(r.contador, 2);
  // Repetir a retomada nao conta de novo (duplicada).
  const dup = await svc.reservar({ usuario: 'mariana', dia: DIA, limite: 400, reservaId: id });
  assert.strictEqual(dup.duplicada, true);
  assert.strictEqual((await svc.consultar(DIA)).mariana, 2);
});

test('reserva de outro usuario/dia e rejeitada', async () => {
  const svc = cd.criarServico(cd.criarAdaptadorMemoria({}));
  const id = crypto.randomUUID();
  await svc.reservar({ usuario: 'mariana', dia: DIA, limite: 100, reservaId: id });
  await assert.rejects(() => svc.reservar({ usuario: 'rafael', dia: DIA, limite: 100, reservaId: id }), /outro usuario/);
  await svc.liberar(id);
  await assert.rejects(() => svc.reservar({ usuario: 'rafael', dia: DIA, limite: 100, reservaId: id }), /outro usuario/);
});

test('semeadura atomica na reserva; espelho desatualizado nao sobrescreve apos reinicio', async () => {
  const estado = {};
  const svc1 = cd.criarServico(cd.criarAdaptadorMemoria(estado));
  // Primeira reserva: legado 80 preservado atomicamente -> 81.
  const r1 = await svc1.reservar({ usuario: 'lucas-barbara', dia: DIA, limite: 200, reservaId: crypto.randomUUID(), enviadosExistentes: 80 });
  assert.strictEqual(r1.contador, 81);
  assert.strictEqual(r1.restantes, 119);
  // Liberacao valida baixa para 80; reinicio com espelho velho (300)
  // nao infla a contagem definitiva do banco.
  await svc1.liberar(r1.id);
  const svc2 = cd.criarServico(cd.criarAdaptadorMemoria(estado));
  const r2 = await svc2.reservar({ usuario: 'lucas-barbara', dia: DIA, limite: 200, reservaId: crypto.randomUUID(), enviadosExistentes: 300 });
  assert.strictEqual(r2.contador, 81);
  // Consultar distingue sem-linha (null) de zero definitivo.
  const mapa = await svc2.consultar(DIA);
  assert.strictEqual(mapa['lucas-barbara'], 81);
  assert.strictEqual(mapa.patricia, null);
});

test('integracao: item liberado antes do transporte retoma manualmente sem duplicar', async () => {
  process.env.WHATSAPP_AUTO_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'os004r-'));
  delete require.cache[require.resolve('../whatsappAuto.js')];
  const wa = require('../whatsappAuto.js');
  const estado = {};
  wa.__definirAdaptadorContadoresParaTeste(cd.criarAdaptadorMemoria(estado));
  const r1 = await wa.reservarContadorDiario('mariana', 100, { chave: 'oferta-x' });
  assert.strictEqual(r1.contador, 1);
  // Falha antes do transporte libera; retomada manual do mesmo item.
  assert.strictEqual((await wa.liberarReservaContador(r1)).contador, 0);
  assert.strictEqual(wa.contadorUsuario('mariana'), 0);
  const r2 = await wa.reservarContadorDiario('mariana', 100, { chave: 'oferta-x' });
  assert.strictEqual(r2.retomada, true);
  assert.strictEqual(r2.contador, 1);
  assert.strictEqual(wa.contadorUsuario('mariana'), 1);
  // Espelho relido do banco apos "reinicio" (novo servico, mesmo estado):
  // valor definitivo vence o espelho local adulterado/desatualizado.
  wa.__definirAdaptadorContadoresParaTeste(cd.criarAdaptadorMemoria(estado));
  const mapa = await wa.atualizarContadoresRemotos();
  assert.strictEqual(mapa.mariana, 1);
});
