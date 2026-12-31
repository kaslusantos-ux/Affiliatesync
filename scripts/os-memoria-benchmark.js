'use strict';
/* Benchmark isolado de memoria (transporte simulado, sem rede real):
   antes = ler corpo inteiro e cortar depois; depois = fluxo com teto.
   4 operadores simultaneos, ciclos repetidos. Imprime RSS/heap/externa. */
const { lerTextoLimitado } = require('../respostaLimitada');
const { CacheLimitado } = require('../cacheLimitado');
const MB = 1048576;
function foto() {
  const m = process.memoryUsage();
  return { rss: m.rss / MB, heap: m.heapUsed / MB, externa: m.external / MB };
}
function respFluxo(bytes) {
  let enviado = 0;
  return { headers: { get: () => null }, body: { getReader: () => ({
    read: async () => {
      if (enviado >= bytes) return { done: true };
      const n = Math.min(64 * 1024, bytes - enviado); enviado += n;
      return { done: false, value: new Uint8Array(n).fill(97) };
    },
    cancel: async () => {}, releaseLock: () => {},
  }) } };
}
async function cenario(nome, ler) {
  if (global.gc) global.gc();
  const antes = foto();
  let pico = antes;
  for (let ciclo = 0; ciclo < 20; ciclo++) {
    await Promise.all([0, 1, 2, 3].map(async (op) => {
      const html = await ler(op);
      if (html.length < 1000) throw new Error('leitura curta');
    }));
    const agora = foto();
    pico = { rss: Math.max(pico.rss, agora.rss), heap: Math.max(pico.heap, agora.heap), externa: Math.max(pico.externa, agora.externa) };
  }
  if (global.gc) global.gc();
  const depois = foto();
  console.log(nome, JSON.stringify({
    deltaPicoRssMB: +(pico.rss - antes.rss).toFixed(1),
    deltaPicoHeapMB: +(pico.heap - antes.heap).toFixed(1),
    deltaPicoExternaMB: +(pico.externa - antes.externa).toFixed(1),
    deltaFinalRssMB: +(depois.rss - antes.rss).toFixed(1),
  }));
}
(async () => {
  await cenario('antes-corpo-inteiro-3MBx4', async () => {
    const buf = Buffer.alloc(3 * MB, 97); // resp.text() inteiro
    return buf.toString('utf8').slice(0, 400000);
  });
  await cenario('depois-fluxo-teto-512KBx4', async () =>
    lerTextoLimitado(respFluxo(3 * MB), 512 * 1024));
  const cache = new CacheLimitado(50, { ttlMs: 600000 });
  if (global.gc) global.gc();
  const a = foto();
  for (let i = 0; i < 2000; i++) cache.set('hub-' + i, { p: 'x'.repeat(10000) });
  if (global.gc) global.gc();
  const d = foto();
  console.log('cache-hub-teto50-2000-buscas', JSON.stringify({
    tamanho: cache.size, deltaHeapMB: +(d.heap - a.heap).toFixed(1),
  }));
})();
