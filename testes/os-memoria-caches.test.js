'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { CacheLimitado, limitarCacheObjeto } = require('../cacheLimitado');
const historico = require('../supabaseHistorico');

test('LRU: teto respeitado em ciclos repetidos de garimpo/lote', () => {
  const c = new CacheLimitado(50, { ttlMs: 600000 });
  for (let ciclo = 0; ciclo < 20; ciclo++) {
    for (let i = 0; i < 40; i++) c.set('termo-' + ciclo + '-' + i, { t: Date.now(), p: [i] });
    assert.ok(c.size <= 50, 'ciclo ' + ciclo + ' size=' + c.size);
  }
  assert.equal(c.size, 50);
});

test('LRU: acesso renova; menos recente sai primeiro', () => {
  const c = new CacheLimitado(3);
  c.set('a', 1); c.set('b', 2); c.set('c', 3);
  assert.equal(c.get('a'), 1);
  c.set('d', 4);
  assert.equal(c.has('b'), false);
  assert.equal(c.get('a'), 1);
});

test('expiração: expiraEm vencido não volta no get e é podado no set', () => {
  const c = new CacheLimitado(2);
  c.set('velho', { expiraEm: Date.now() - 1, valor: 1 });
  assert.equal(c.get('velho'), undefined);
  c.set('x', { expiraEm: Date.now() - 1 });
  c.set('y', { expiraEm: Date.now() + 60000 });
  c.set('z', { expiraEm: Date.now() + 60000 });
  assert.equal(c.has('x'), false);
  assert.equal(c.size, 2);
});

test('cache-objeto legado: poda expirados e limita pelo expiraEm', () => {
  const o = {};
  for (let i = 0; i < 600; i++) o['k' + i] = { expiraEm: Date.now() + i * 1000, link: 'l' + i };
  o.expirado = { expiraEm: Date.now() - 5 };
  limitarCacheObjeto(o, 500);
  assert.equal(Object.keys(o).length, 500);
  assert.equal(o.expirado, undefined);
  assert.ok(o.k599, 'mais recente preservado');
});

function fetchFake(respostas, chamadas) {
  return async (url, init) => {
    chamadas.push(url);
    const r = respostas.shift();
    return { ok: r.ok, status: r.status, text: async () => JSON.stringify(r.corpo) };
  };
}
const envFake = { SUPABASE_URL: 'https://exemplo.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'chave-teste' };

test('42P10: fallback grava sem on_conflict de chave e não repete o erro', async () => {
  const chamadas = [];
  const fetch = fetchFake([
    { ok: false, status: 400, corpo: { code: '42P10', message: 'there is no unique or exclusion constraint matching the ON CONFLICT specification' } },
    { ok: true, status: 200, corpo: [] },
    { ok: true, status: 201, corpo: [{ id: 'e1' }] },
    { ok: true, status: 200, corpo: [] },
    { ok: true, status: 201, corpo: [{ id: 'e2' }] },
  ], chamadas);
  const r1 = await historico.registrar(
    { id: 'e1', chaveIdempotencia: 'k1', tipo: 'whatsapp_auto_log', detalhe: {} },
    { env: envFake, fetch });
  assert.equal(r1.ok, true);
  assert.match(chamadas[0], /on_conflict=chave_idempotencia/);
  assert.match(chamadas[1], /chave_idempotencia=eq\.k1/, 'pre-checagem de idempotencia');
  assert.match(chamadas[2], /on_conflict=id/);
  await historico.registrar(
    { id: 'e2', chaveIdempotencia: 'k2', tipo: 'whatsapp_auto_log', detalhe: {} },
    { env: envFake, fetch });
  assert.match(chamadas[4], /on_conflict=id/, 'segundo envio não tenta a chave de novo');
});
