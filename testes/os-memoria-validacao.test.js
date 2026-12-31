'use strict';
const test = require('node:test'); const assert = require('node:assert');
const fs = require('fs'); const path = require('path');
const { lerBufferCompletoLimitado, imagemIntegra, TETO_IMAGEM } = require('../respostaLimitada');

function respFluxo(partes, declarado) {
  let i = 0;
  return { headers: { get: (h) => h === 'content-length' && declarado != null ? String(declarado) : null },
    body: { getReader: () => ({
      read: async () => i >= partes.length ? { done: true } : { done: false, value: partes[i++] },
      cancel: async () => { i = partes.length; }, releaseLock: () => {} }) } };
}
const jpeg = (n) => { const b = Buffer.alloc(n, 0x11); b[0]=0xff;b[1]=0xd8;b[n-2]=0xff;b[n-1]=0xd9; return b; };

test('imagem acima do teto e descartada inteira, nunca truncada', async () => {
  const grande = jpeg(300 * 1024);
  const r = await lerBufferCompletoLimitado(respFluxo([grande.subarray(0,200*1024), grande.subarray(200*1024)]), 256*1024);
  assert.strictEqual(r, null);
  const declarado = await lerBufferCompletoLimitado(respFluxo([jpeg(1000)], 9*1024*1024), TETO_IMAGEM);
  assert.strictEqual(declarado, null, 'content-length acima do teto nem baixa');
});

test('imagem dentro do teto volta integra e valida assinatura/terminador', async () => {
  const ok = jpeg(50 * 1024);
  const r = await lerBufferCompletoLimitado(respFluxo([ok]), 256*1024);
  assert.ok(r.equals(ok) && imagemIntegra(r));
  assert.strictEqual(imagemIntegra(ok.subarray(0, 40*1024)), false, 'JPEG truncado rejeitado');
  assert.strictEqual(imagemIntegra(Buffer.from('<html>erro</html>..........')), false, 'HTML de erro rejeitado');
  const png = Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]), Buffer.alloc(20), Buffer.from('....IEND....','latin1')]);
  assert.ok(imagemIntegra(png));
});

test('server.js limita os dois downloads de imagem, sem arrayBuffer inteiro', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.ok(!/arrayBuffer\(\)/.test(src), 'sem arrayBuffer em server.js');
  assert.strictEqual((src.match(/lerBufferCompletoLimitado\(/g) || []).length, 2);
  assert.match(src, /limitInputPixels/);
});

test('whatsappAuto descarta thumbnail grande/truncado em vez de cortar', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'whatsappAuto.js'), 'utf8');
  assert.ok(!/thumbnailBuffer\.subarray/.test(src), 'sem truncamento de JPEG');
  assert.match(src, /imagemIntegra\(pre\)/);
  assert.match(src, /imagemIntegra\(baixado\)/);
});
