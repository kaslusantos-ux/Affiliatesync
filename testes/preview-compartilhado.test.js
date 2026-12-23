const test = require('node:test');
const assert = require('node:assert/strict');
const { aplicarPreviewCompartilhado, montarPayloadOferta, montarLinkPreviewHq, prepararPreviewHq, normalizarTextoUmLinkShopee } = require('../whatsappAuto');
const ofertaPreview = require('../ofertaPreview');
const front = require('../public/js/preview-compartilhado');

const LINK = 'https://s.shopee.com.br/abc123';
const IMAGEM = 'https://down-br.img.susercontent.com/file/produto.webp';
function oferta(extra) {
  return Object.assign({
    titulo: 'Kit Colmeia Organizadora 6 Pecas',
    loja: 'Shopee',
    preco: 'R$ 20,37',
    link: LINK,
    imagem: IMAGEM,
    texto: ['Kit Colmeia Organizadora 6 Pecas', 'Loja Oficial: Shopee', 'Por apenas R$ 20,37', LINK, 'Esta oferta pode acabar a qualquer momento!'].join('\n')
  }, extra || {});
}

test('todas as rotas WhatsApp usam preview foto grande clicavel', function () {
  const rotas = ['lote-automatico', 'individual', 'gerador-rapido', 'publicar-rapido', 'teste-preview', 'rodar-manual'];
  for (const rota of rotas) {
    const r = aplicarPreviewCompartilhado(oferta(), { rota, textoPuro: rota === 'teste-preview' });
    assert.equal(r.preview, true, rota);
    assert.equal(r.payload.image, undefined, rota);
    assert.ok(r.payload.text.includes(LINK), rota);
    assert.ok(!r.payload.text.includes('affiliatesync.onrender.com'), rota); assert.equal(r.payload.linkPreviewInfo['matched-text'], LINK, rota); assert.equal((r.payload.text.match(/https:\/\//g) || []).length, 1, rota);
    assert.ok(r.payload.text.includes('Kit Colmeia Organizadora 6 Pecas'), rota);
    assert.ok(r.payload.text.includes('R$ 20,37'), rota);
    assert.ok(r.payload.text.includes('pode acabar a qualquer momento'), rota);
    assert.equal(r.payload.linkPreviewInfo.title, 'Kit Colmeia Organizadora 6 Pecas', rota);
    assert.match(r.payload.linkPreviewInfo.description, /Shopee - R\$ 20,37/, rota);
    const token = r.urlOg.split('/oferta/')[1];
    const dados = ofertaPreview.decodificar(token);
    assert.equal(dados.link, LINK, rota);
    assert.equal(dados.imagem, IMAGEM, rota);
  }
});

test('lote automatico sem textoPuro tambem usa preview', function () {
  const payload = montarPayloadOferta(oferta());
  assert.equal(payload.image, undefined);
  assert.ok(payload.text.includes(LINK)); assert.ok(!payload.text.includes('affiliatesync.onrender.com')); assert.equal(payload.linkPreviewInfo['matched-text'], LINK);
});

test('gerador rapido so com texto e imagem extrai titulo loja e preco do texto', function () {
  const r = aplicarPreviewCompartilhado({ texto: oferta().texto, imagem: IMAGEM }, { rota: 'gerador-rapido', textoPuro: true });
  assert.equal(r.preview, true);
  assert.equal(r.titulo, 'Kit Colmeia Organizadora 6 Pecas');
  assert.match(r.descricao, /Shopee - R\$ 20,37/);
});

test('fallback seguro com imagem invalida mantem foto e legenda no lote', function () {
  const r = aplicarPreviewCompartilhado(oferta({ imagem: 'https://exemplo.test/foto.jpg' }), { rota: 'lote-automatico' });
  assert.equal(r.preview, false);
  assert.equal(r.motivo, 'link-ou-imagem-invalido');
  assert.equal(r.payload.image.url, 'https://exemplo.test/foto.jpg');
  assert.ok(r.payload.caption.includes(LINK));
});

test('fallback seguro com link invalido nao inventa preview', function () {
  const r = aplicarPreviewCompartilhado(oferta({ link: 'https://exemplo.test/produto', texto: 'Produto Teste\nR$ 10,00\nhttps://exemplo.test/produto' }), { rota: 'individual' });
  assert.equal(r.preview, false);
  assert.equal(r.payload.linkPreviewInfo, undefined);
  assert.ok(r.payload.caption.includes('https://exemplo.test/produto'));
});

test('fallback texto puro sem titulo nao inventa titulo', function () {
  const r = aplicarPreviewCompartilhado({ texto: 'R$ 10,00\n' + LINK, link: LINK, imagem: IMAGEM }, { rota: 'gerador-rapido', textoPuro: true });
  assert.equal(r.preview, false);
  assert.equal(r.motivo, 'sem-titulo');
  assert.ok(r.payload.text.includes(LINK));
  assert.equal(r.payload.image, undefined);
});

test('segundo link do texto e removido: exatamente 1 Shopee visivel', function () {
  const texto = oferta().texto + '\nCupom: https://exemplo.test/cupom';
  const r = aplicarPreviewCompartilhado(oferta({ texto }), { rota: 'publicar-rapido' });
  assert.equal(r.preview, true);
  assert.ok(!r.payload.text.includes('exemplo.test')); assert.equal((r.payload.text.match(/https?:\/\/[^\s]+/g) || []).length, 1);
  assert.ok(r.payload.text.includes(LINK)); assert.ok(!r.payload.text.includes('affiliatesync.onrender.com')); 
});

test('front do gerador monta pedido e usa fallback sem quebrar', function () {
  const pedido = front.montarPedido({ texto: 'Produto\n' + LINK, imagem: IMAGEM });
  assert.equal(pedido.rota, 'gerador-rapido');
  assert.equal(pedido.oferta.link, LINK);
  assert.deepEqual(front.aplicarResposta('original', null), { texto: 'original', preview: false, motivo: 'fallback' });
  assert.equal(front.aplicarResposta('original', { preview: true, texto: 'com ' + LINK, url: LINK }).preview, true); }); test('linkPreview HQ usa matchedText Shopee sem segundo link', function () { const r = aplicarPreviewCompartilhado(oferta(), { rota: 'lote-automatico' }); const payload = montarLinkPreviewHq(r.payload, { title: r.titulo, description: r.descricao, 'canonical-url': 'https://affiliatesync.onrender.com/o/abc', 'matched-text': 'https://affiliatesync.onrender.com/o/abc', jpegThumbnail: Buffer.from('thumb'), highQualityThumbnail: { directPath: '/hq' } }, 'https://affiliatesync.onrender.com/o/abc'); assert.ok(payload.text.includes(LINK)); assert.ok(!payload.text.includes('affiliatesync')); assert.equal((payload.text.match(/https:\/\//g) || []).length, 1); assert.equal(payload.linkPreview['matched-text'], LINK); assert.equal(payload.linkPreview['canonical-url'], 'https://affiliatesync.onrender.com/o/abc'); assert.equal(payload.linkPreview.highQualityThumbnail.directPath, '/hq'); assert.equal(payload.linkPreviewInfo, undefined); });

test('garrafa 12:39: link diferente no texto nao anexa 2o link apos urgencia', function () { const NL = String.fromCharCode(10); const texto = ['Garrafa Termica 1L', 'R$ 39,90', 'https://s.shopee.com.br/garrafa-curta', 'Esta oferta pode acabar a qualquer momento.'].join(NL); const r = aplicarPreviewCompartilhado(oferta({ texto, linkAfiliado: LINK }), { rota: 'whatsapp' }); assert.equal(r.preview, true); assert.equal(r.payload.text, ['Garrafa Termica 1L', '', 'R$ 39,90', '', LINK, '', 'Esta oferta pode acabar a qualquer momento.', '⚠️ Link de afiliado — #publicidade. Preço e estoque podem mudar; confira no site.', '', '_Esta oferta pode acabar a qualquer momento!_'].join(NL)); assert.equal((r.payload.text.match(/https?:\/\/[^\s]+/g) || []).length, 1); assert.equal(r.payload.linkPreviewInfo['matched-text'], LINK); assert.ok(!r.payload.text.includes('affiliatesync.onrender.com')); });
test('payload final exato: matched Shopee visivel, canonical oculto e HQ completo', async function () { const NL = String.fromCharCode(10); const curto = 'https://affiliatesync.onrender.com/o/x4PpwpLc'; const hq = { directPath: '/v/t62.36145-24/foto.enc', mediaKey: Buffer.from('media-key'), fileSha256: Buffer.from('sha256'), fileEncSha256: Buffer.from('enc-sha256'), width: 800, height: 800 }; const payload = { text: ['Garrafa Termica 1L', LINK, 'Esta oferta pode acabar a qualquer momento.'].join(NL), linkPreviewInfo: { 'canonical-url': 'https://affiliatesync.onrender.com/og?token=segredo', 'matched-text': LINK, title: 'Garrafa Termica 1L', description: 'Shopee - R$ 39,90', previewType: 0 } }; const info = { 'canonical-url': curto, 'matched-text': curto, title: 'Garrafa Termica 1L', description: 'Shopee - R$ 39,90', jpegThumbnail: Buffer.from('jpeg'), highQualityThumbnail: hq }; const final = await prepararPreviewHq(payload, { urlPreview: curto, sock: { waUploadToServer: async function () { return {}; } }, getUrlInfo: async function (url) { assert.equal(url, curto); return info; } }); assert.deepEqual(final, { text: payload.text, linkPreview: { 'canonical-url': curto, 'matched-text': LINK, title: 'Garrafa Termica 1L', description: 'Shopee - R$ 39,90', jpegThumbnail: Buffer.from('jpeg'), highQualityThumbnail: hq, previewType: 0 } }); assert.equal((final.text.match(/https?:\/\/[^\s]+/g) || []).length, 1); assert.ok(final.text.includes(final.linkPreview['matched-text'])); assert.ok(!final.text.includes(final.linkPreview['canonical-url'])); });
test('normalizar remove AffiliateSync visivel e mantem urgencia por ultimo', function () { const NL = String.fromCharCode(10); const texto = ['Produto', 'https://affiliatesync.onrender.com/o/abc', 'Esta oferta pode acabar a qualquer momento.'].join(NL); assert.equal(normalizarTextoUmLinkShopee(texto, LINK), ['Produto', LINK, 'Esta oferta pode acabar a qualquer momento.'].join(NL)); });
