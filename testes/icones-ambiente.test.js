const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { manifesto, arquivoIcone, logoAmbiente, ativoIcone, lerAtivoB64 } = require('../iconesAmbiente');
// Variante text-only: bytes aprovados do candidato 4e06f28 (SHA-256).
const HASHES_APROVADOS = {"favicon.ico": "b9cd603b8b2dd3f61c54e7c912733c0fcb4f3dd79919695aeeb1c65fc5dc2538", "apple-touch-icon-homologacao.png": "40b741d544f229bcdfbb2d02a3b9e1b8ff25019fe1bd590d54daaae30b325b4b", "apple-touch-icon.png": "6b404936d4e99caede62be34ac3c63f674f55742054bf99b810aabb9a5da9389", "favicon-16.png": "ab098e21fd47354cd9d45a2513a2384cfd5aa74030d6bb721cc5df363466a1f3", "favicon-32.png": "2bc2328365b36a4b748841f230ff808e753ee783b3d43def80eb3af0626b2e7d", "favicon-homologacao-32.png": "020a2b701bc3c037301a819e9123c9ac219ddf6a812b014a7368eaec844a648b", "icon-192.png": "4c03b5aa9e73e1bab9b2f44ffd4fce85995ab21b99cee535f8248fa355b321ca", "icon-512.png": "aa4bbb9a740ce628925b10c9a05359f73bc2f3005404cd20a186be58a520437f", "icon-homologacao-192.png": "f236ccbe6dc852bcea180510b1f5a163cf9efabc9484056dfc8971c06dfe6d53", "icon-homologacao-512.png": "49d43034568142d12352c9b75bafda842b2895422fc2044593b04f545e8efc03", "icon-homologacao-maskable-512.png": "02d0d3ef5d177961df8266da72a20108aa2586df4441c3f64e12b0f9e4e379ac", "icon-maskable-512.png": "7bc171543615bc71aceaaae68966528eafbe46a8fe56f8be097c138c10425bee", "logo-affiliatesync-homologacao.png": "fdf90434459af99f5a876522ab804aaafacaaf7ea0be6415bfeefd1e90309918"};
function lerAtivo(nome){ const a=lerAtivoB64(nome); assert.ok(a, nome); return a.buffer; }

function dimensoesPng(rel) {
  const buf = lerAtivo(path.basename(rel));
  assert.deepEqual([...buf.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], rel + ' deve ser PNG valido');
  return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
}

test('icones producao e homologacao sao PNG validos 192/512', () => {
  assert.deepEqual(dimensoesPng('icons/icon-192.png'), [192, 192]);
  assert.deepEqual(dimensoesPng('icons/icon-512.png'), [512, 512]);
  assert.deepEqual(dimensoesPng('icons/icon-maskable-512.png'), [512, 512]);
  assert.deepEqual(dimensoesPng('icons/icon-homologacao-192.png'), [192, 192]);
  assert.deepEqual(dimensoesPng('icons/icon-homologacao-512.png'), [512, 512]);
  assert.deepEqual(dimensoesPng('icons/icon-homologacao-maskable-512.png'), [512, 512]);
  assert.deepEqual(dimensoesPng('icons/apple-touch-icon.png'), [180, 180]);
  assert.deepEqual(dimensoesPng('icons/favicon-32.png'), [32, 32]);
  const ico = lerAtivo('favicon.ico');
  assert.equal(ico.readUInt16LE(2), 1, 'favicon.ico valido');
});

test('manifesto producao logo roxa/azul; homologacao laranja sem faixa', () => {
  const prod = manifesto({});
  assert.equal(prod.name, 'AffiliateSync');
  assert.ok(prod.icons.some((i) => i.src === '/icons/icon-192.png' && i.sizes === '192x192'));
  assert.ok(prod.icons.some((i) => i.src === '/icons/icon-512.png' && i.sizes === '512x512'));
  const hom = manifesto({ HOMOLOGACAO: '1' });
  assert.equal(hom.name, 'AffiliateSync TESTE');
  assert.equal(hom.short_name, 'AffiliateSync TESTE');
  assert.ok(hom.icons.every((i) => i.src.includes('homologacao')));
  const buf = lerAtivo('icon-homologacao-192.png');
  assert.ok(buf.length > 5000);
  // sem faixa TESTE: o gerador nao desenha faixa/texto sobre a logo laranja
  const gerador = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'gerar-icones.py'), 'utf8');
  assert.ok(!gerador.includes('ImageDraw') && !gerador.includes("d.text"));
  assert.ok(gerador.includes('SEM faixa TESTE'));
});

test('caminhos padrao servem identidade laranja so em homologacao', () => {
  assert.equal(arquivoIcone('/icons/icon-192.png', {}), null);
  assert.equal(arquivoIcone('/icons/icon-192.png', { HOMOLOGACAO: '1' }), 'icons/icon-homologacao-192.png');
  assert.equal(arquivoIcone('/favicon.ico', { HOMOLOGACAO: '1' }), 'icons/favicon-homologacao-32.png');
  // logo das telas (login/pagina inicial/cabecalho): laranja em homologacao
  assert.equal(arquivoIcone('/logo-affiliatesync.png', {}), null);
  assert.equal(arquivoIcone('/logo-affiliatesync.png', { HOMOLOGACAO: '1' }), 'logo-affiliatesync-homologacao.png');
  assert.equal(logoAmbiente({}), '/logo-affiliatesync.png');
  assert.equal(logoAmbiente({ HOMOLOGACAO: '1' }), '/logo-affiliatesync-homologacao.png');
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.ok(server.includes("app.get('/manifest.webmanifest'"));
  const index = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  assert.ok(index.includes('rel="manifest"') && index.includes('favicon-32.png') && index.includes('apple-touch-icon'));
  // login (server.js), cabecalho/pagina inicial (core.js) usam o caminho
  // padrao da logo, mapeado por ambiente sem alterar layout
  assert.ok(server.includes('<img src="/logo-affiliatesync.png" alt="AffiliateSync">'));
  const core = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'app', 'core.js'), 'utf8');
  assert.ok(core.includes('/logo-affiliatesync.png'));
});

test('ativos text-only byte-identicos ao candidato aprovado', () => {
  for (const [nome, hash] of Object.entries(HASHES_APROVADOS)) {
    const buf = lerAtivo(nome);
    assert.equal(crypto.createHash('sha256').update(buf).digest('hex'), hash, nome);
    const texto = fs.readFileSync(path.join(__dirname, '..', 'public', 'ativos', nome + '.b64'), 'utf8');
    assert.ok(/^[A-Za-z0-9+/=\s]+$/.test(texto), nome + ' .b64 deve ser texto UTF-8');
  }
  // padrao: producao roxa, homologacao laranja, mesmo caminho
  assert.equal(crypto.createHash('sha256').update(ativoIcone('/icons/icon-512.png', {}).buffer).digest('hex'), HASHES_APROVADOS['icon-512.png']);
  assert.equal(crypto.createHash('sha256').update(ativoIcone('/icons/icon-512.png', { HOMOLOGACAO: '1' }).buffer).digest('hex'), HASHES_APROVADOS['icon-homologacao-512.png']);
  assert.equal(ativoIcone('/logo-affiliatesync.png', {}), null);
  assert.equal(crypto.createHash('sha256').update(ativoIcone('/logo-affiliatesync.png', { HOMOLOGACAO: '1' }).buffer).digest('hex'), HASHES_APROVADOS['logo-affiliatesync-homologacao.png']);
  assert.equal(ativoIcone('/favicon.ico', {}).tipo, 'image/x-icon');
  assert.equal(ativoIcone('/favicon.ico', { HOMOLOGACAO: '1' }).tipo, 'image/png');
  assert.equal(ativoIcone('/icons/../server.js', {}), null);
});
