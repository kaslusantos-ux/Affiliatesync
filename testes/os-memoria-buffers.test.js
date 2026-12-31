'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { lerTextoLimitado, lerBufferLimitado } = require('../respostaLimitada');
const historico = require('../supabaseHistorico');

function respFluxo(bytes, pedaco) {
  let enviado = 0; let cancelado = false;
  return {
    headers: { get: () => null },
    body: { getReader: () => ({
      read: async () => {
        if (enviado >= bytes) return { done: true };
        const n = Math.min(pedaco, bytes - enviado);
        enviado += n;
        return { done: false, value: new Uint8Array(n).fill(97) };
      },
      cancel: async () => { cancelado = true; },
      releaseLock: () => {},
    }) },
    get cancelado() { return cancelado; },
  };
}

test('resposta externa: teto em fluxo cancela e nao materializa tudo', async () => {
  const r = respFluxo(10 * 1024 * 1024, 64 * 1024);
  const texto = await lerTextoLimitado(r, 400000);
  assert.equal(texto.length, 400000);
  assert.equal(r.cancelado, true);
});

test('resposta externa: corpo pequeno passa inteiro; fallback text limitado', async () => {
  assert.equal((await lerBufferLimitado(respFluxo(1000, 100), 5000)).length, 1000);
  const semFluxo = { headers: { get: () => null }, text: async () => 'x'.repeat(99999) };
  assert.equal((await lerTextoLimitado(semFluxo, 2000)).length, 2000);
});

test('quatro operadores simulados: leituras limitadas concorrentes sem reter', async () => {
  const antes = process.memoryUsage();
  for (let ciclo = 0; ciclo < 10; ciclo++) {
    const textos = await Promise.all([0, 1, 2, 3].map(async () =>
      (await lerTextoLimitado(respFluxo(3 * 1024 * 1024, 64 * 1024), 512 * 1024)).length));
    assert.deepEqual(textos, [524288, 524288, 524288, 524288]);
  }
  const depois = process.memoryUsage();
  assert.ok(depois.rss - antes.rss < 80 * 1024 * 1024,
    'rss delta MB=' + ((depois.rss - antes.rss) / 1048576).toFixed(1));
});

const envFake = { SUPABASE_URL: 'https://exemplo.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'chave-teste' };
function fetchFake(respostas, chamadas) {
  return async (url) => {
    chamadas.push(url);
    const r = respostas.shift();
    return { ok: r.ok, status: r.status, text: async () => JSON.stringify(r.corpo) };
  };
}

test('42P10: retry com outro id e mesma chave nao duplica (pre-checagem)', async () => {
  const chamadas = [];
  const fetch = fetchFake([
    { ok: false, status: 400, corpo: { code: '42P10', message: 'no unique or exclusion constraint matching the ON CONFLICT specification' } },
    { ok: true, status: 200, corpo: [] },
    { ok: true, status: 201, corpo: [{ id: 'e1' }] },
    { ok: true, status: 200, corpo: [{ id: 'e1' }] },
  ], chamadas);
  const r1 = await historico.registrar(
    { id: 'e1', chaveIdempotencia: 'k-retry', tipo: 'whatsapp_auto_log', detalhe: {} },
    { env: envFake, fetch });
  assert.equal(r1.ok, true);
  const r2 = await historico.registrar(
    { id: 'e2-outro-id', chaveIdempotencia: 'k-retry', tipo: 'whatsapp_auto_log', detalhe: {} },
    { env: envFake, fetch });
  assert.equal(r2.duplicado, true);
  assert.equal(chamadas.filter((u) => u.includes('on_conflict=id')).length, 1,
    'segunda gravacao nao aconteceu');
});
