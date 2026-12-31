const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const cd = require('../contadoresDiarios.js');
const DIA = '2026-12-30';

test('validacao usuarios aprovados e limite 1..400', () => {
  assert.strictEqual(cd.validarUsuario('mariana'), 'mariana');
  assert.throws(() => cd.validarUsuario('desconhecido'), /nao aprovado/);
  assert.strictEqual(cd.validarLimite(100), 100);
  assert.strictEqual(cd.validarLimite(400), 400);
  assert.throws(() => cd.validarLimite(401), /entre 1 e 400/);
  assert.throws(() => cd.validarLimite(0));
});

test('concorrencia dois operadores sem ultrapassar, isolados', async () => {
  const svc = cd.criarServico(cd.criarAdaptadorMemoria({}));
  const ops = [...Array(20)].map(() => svc.reservar({ usuario: 'mariana', dia: DIA, limite: 5, reservaId: crypto.randomUUID() }))
    .concat([...Array(20)].map(() => svc.reservar({ usuario: 'rafael', dia: DIA, limite: 3, reservaId: crypto.randomUUID() })));
  const rs = await Promise.all(ops);
  assert.strictEqual(rs.slice(0, 20).filter(Boolean).length, 5);
  assert.strictEqual(rs.slice(20).filter(Boolean).length, 3);
  const mapa = await svc.consultar(DIA);
  assert.strictEqual(mapa.mariana, 5);
  assert.strictEqual(mapa.rafael, 3);
  assert.strictEqual(mapa.patricia, null); // sem linha no banco
});

test('mesmo id nao conta duplicado; liberacao idempotente apos reinicio', async () => {
  const estado = {};
  const svc1 = cd.criarServico(cd.criarAdaptadorMemoria(estado));
  const id = crypto.randomUUID();
  const a = await svc1.reservar({ usuario: 'patricia', dia: DIA, limite: 100, reservaId: id });
  const b = await svc1.reservar({ usuario: 'patricia', dia: DIA, limite: 100, reservaId: id });
  assert.strictEqual(a.contador, 1);
  assert.strictEqual(b.duplicada, true);
  assert.strictEqual((await svc1.consultar(DIA)).patricia, 1);
  // Reinicio: novo servico sobre o mesmo estado persistido.
  const svc2 = cd.criarServico(cd.criarAdaptadorMemoria(estado));
  const lib = await svc2.liberar(id);
  assert.strictEqual(lib.contador, 0);
  assert.strictEqual(await svc2.liberar(id), null);
  assert.strictEqual((await svc2.consultar(DIA)).patricia, 0);
  // Retomada manual da mesma reserva liberada: reativa consumindo 1
  // (liquido 1, sem duplicidade nem consumo indevido).
  const retomada = await svc2.reservar({ usuario: 'patricia', dia: DIA, limite: 100, reservaId: id });
  assert.strictEqual(retomada.retomada, true);
  assert.strictEqual(retomada.contador, 1);
  assert.strictEqual((await svc2.consultar(DIA)).patricia, 1);
});

test('semeadura somente na criacao; legado desatualizado nao sobrescreve', async () => {
  const svc = cd.criarServico(cd.criarAdaptadorMemoria({}));
  assert.strictEqual(await svc.semear({ usuario: 'lucas-barbara', dia: DIA, enviados: 80 }), 80);
  assert.strictEqual(await svc.semear({ usuario: 'lucas-barbara', dia: DIA, enviados: 10 }), 80);
  // Nem para cima: espelho legado maior que a contagem valida nao infla.
  assert.strictEqual(await svc.semear({ usuario: 'lucas-barbara', dia: DIA, enviados: 300 }), 80);
  const r = await svc.reservar({ usuario: 'lucas-barbara', dia: DIA, limite: 200, reservaId: crypto.randomUUID() });
  assert.strictEqual(r.contador, 81);
  assert.strictEqual(r.restantes, 119);
});

test('limite atingido nao grava reserva; subir limite permite tentar', async () => {
  const svc = cd.criarServico(cd.criarAdaptadorMemoria({}));
  const id = crypto.randomUUID();
  await svc.reservar({ usuario: 'mariana', dia: DIA, limite: 1, reservaId: crypto.randomUUID() });
  assert.strictEqual(await svc.reservar({ usuario: 'mariana', dia: DIA, limite: 1, reservaId: id }), null);
  const r = await svc.reservar({ usuario: 'mariana', dia: DIA, limite: 400, reservaId: id });
  assert.strictEqual(r.contador, 2);
});

test('adaptador Supabase chama RPC com service_role e trata vazio', async () => {
  const chamadas = [];
  const fetchFake = async (url, opts) => {
    chamadas.push({ url, opts });
    return { ok: true, status: 200, text: async () => '[]' };
  };
  const adaptador = cd.criarAdaptadorSupabase({
    env: { SUPABASE_URL: 'https://exemplo.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'chave-servico' },
    fetch: fetchFake,
  });
  const svc = cd.criarServico(adaptador);
  assert.strictEqual(await svc.reservar({ usuario: 'rafael', dia: DIA, limite: 100, reservaId: crypto.randomUUID() }), null);
  assert.match(chamadas[0].url, /\/rest\/v1\/rpc\/reservar_envio_diario$/);
  assert.strictEqual(chamadas[0].opts.headers.Authorization, 'Bearer chave-servico');
  const corpo = JSON.parse(chamadas[0].opts.body);
  assert.strictEqual(corpo.p_usuario, 'rafael');
  assert.strictEqual(corpo.p_limite, 100);
});

test('falha Supabase propaga (fail-closed, sem contar local)', async () => {
  const adaptador = cd.criarAdaptadorSupabase({
    env: { SUPABASE_URL: 'https://exemplo.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'x' },
    fetch: async () => ({ ok: false, status: 500, text: async () => '{"message":"boom"}' }),
  });
  const svc = cd.criarServico(adaptador);
  await assert.rejects(() => svc.reservar({ usuario: 'rafael', dia: DIA, limite: 100, reservaId: crypto.randomUUID() }));
});

test('SQL: permissoes restritas, validacoes, atomico, idempotente', () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase-os004-contadores.sql'), 'utf8');
  assert.match(sql, /enable row level security/);
  assert.match(sql, /revoke all on public\.contadores_diarios_envio from public, anon, authenticated/);
  assert.match(sql, /revoke all on public\.reservas_envio_diario from public, anon, authenticated/);
  assert.match(sql, /grant execute on function public\.reservar_envio_diario\(text, date, integer, uuid, integer\) to service_role/);
  assert.match(sql, /security definer set search_path = public/);
  assert.match(sql, /for update/);
  assert.match(sql, /p_limite > 400/);
  assert.match(sql, /'lucas-barbara','patricia','mariana','rafael'/);
  assert.doesNotMatch(sql, /greatest\(public\.contadores_diarios_envio\.enviados, excluded\.enviados\)/);
  assert.match(sql, /retomada/);
  assert.match(sql, /on conflict \(usuario, dia\) do nothing/);
  assert.match(sql, /estado = 'reservada'/);
  assert.doesNotMatch(sql, /grant .* to (anon|authenticated)/);
});

test('integracao whatsappAuto com adaptador injetado (motor central)', async () => {
  process.env.WHATSAPP_AUTO_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'os004c-'));
  delete require.cache[require.resolve('../whatsappAuto.js')];
  const wa = require('../whatsappAuto.js');
  const estado = {};
  wa.__definirAdaptadorContadoresParaTeste(cd.criarAdaptadorMemoria(estado));
  assert.strictEqual(wa.fonteContadores(), 'memoria-simulada');
  const rs = await Promise.all([...Array(10)].map((_, i) =>
    wa.reservarContadorDiario('mariana', 4, { chave: 'item-' + i })));
  assert.strictEqual(rs.filter(Boolean).length, 4);
  assert.strictEqual(wa.contadorUsuario('mariana'), 4);
  // Retry do mesmo item nao conta de novo.
  const retry = await wa.reservarContadorDiario('mariana', 4, { chave: 'item-0' });
  assert.strictEqual(retry.duplicada, true);
  assert.strictEqual(wa.contadorUsuario('mariana'), 4);
  const lib = await wa.liberarReservaContador(rs[0]);
  assert.strictEqual(lib.contador, 3);
  assert.strictEqual(await wa.liberarReservaContador(rs[0]), null);
  assert.strictEqual(wa.contadorUsuario('mariana'), 3);
  const mapa = await wa.atualizarContadoresRemotos();
  assert.strictEqual(mapa.mariana, 3);
});
