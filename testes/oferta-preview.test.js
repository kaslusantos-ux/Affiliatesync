const test = require('node:test');
const assert = require('node:assert/strict');
const ofertaPreview = require('../ofertaPreview');
const whatsappAuto = require('../whatsappAuto');

const dados = {
  titulo: 'Fone Bluetooth X55',
  descricao: 'Shopee - R$ 20,37',
  link: 'https://s.shopee.com.br/abc123',
  imagem: 'https://down-br.img.susercontent.com/file/br-123',
};

test('token OG vai e volta com link de afiliado intacto', () => {
  const url = ofertaPreview.montarUrlPreview('https://affiliatesync.onrender.com', dados);
  assert.match(url, /^https:\/\/affiliatesync\.onrender\.com\/oferta\/[A-Za-z0-9_-]+$/);
  const token = url.split('/oferta/')[1];
  assert.deepEqual(ofertaPreview.decodificar(token), {...dados, titulo: 'Toque para abrir', descricao: ''});
});

test('HTML OG tem foto, titulo e redireciona para o afiliado', () => {
  const html = ofertaPreview.htmlPreviewOferta(dados, 'https://affiliatesync.onrender.com/oferta/x');
  assert.match(html, /property="og:title" content="Toque para abrir"/);
  assert.match(html, /property="og:image" content="https:\/\/down-br\.img\.susercontent\.com\/file\/br-123"/);
  assert.match(html, /location\.replace\("https:\/\/s\.shopee\.com\.br\/abc123"\)/);
});

test('preview ML meli.la foto grande clicavel um link so urgencia final', () => { const ml = { titulo: 'Fone ML', descricao: 'Mercado Livre - R$ 59,90', link: 'https://meli.la/abc123', imagem: 'https://http2.mlstatic.com/D_NQ_NP_123.jpg' }; const url = ofertaPreview.montarUrlPreview('https://affiliatesync.onrender.com', ml); assert.match(url, /\/oferta\//); const html = ofertaPreview.htmlPreviewOferta(ml, url); assert.match(html, /og:image" content="https:\/\/http2\.mlstatic\.com/); assert.match(html, /location\.replace\("https:\/\/meli\.la\/abc123"\)/); const payload = whatsappAuto.montarPayloadOferta({ titulo: ml.titulo, loja: 'Mercado Livre', texto: [ml.titulo, 'R$ 59,90', ml.link].join(String.fromCharCode(10)), link: ml.link, imagem: ml.imagem }, 'https://affiliatesync.onrender.com'); assert.equal((payload.text.match(/https?:\/\/\S+/g) || []).length, 1); assert.match(payload.text, /meli\.la\/abc123/); assert.ok(payload.linkPreviewInfo); assert.match(payload.text.trim().split(String.fromCharCode(10)).pop(), /acabar a qualquer momento/i); }); test('rejeita open redirect para fora da Shopee', () => {
  assert.equal(ofertaPreview.codificar({ ...dados, link: 'https://exemplo.test/x' }), null);
  assert.equal(ofertaPreview.codificar({ ...dados, imagem: 'https://exemplo.test/x.jpg' }), null);
  assert.equal(ofertaPreview.decodificar('token-invalido!!'), null);
});

test('payload texto puro mantem unico link Shopee visivel e OG oculto para foto HQ', () => {
  const oferta = {
    titulo: dados.titulo,
    loja: 'Shopee', texto: ['Fone Bluetooth X55', 'Shopee', 'R$ 20,37', 'https://s.shopee.com.br/abc123', '_Esta oferta pode acabar a qualquer momento!_'].join(String.fromCharCode(10)),
    preco: 'R$ 20,37',
    link: dados.link,
    imagem: dados.imagem,
    thumbnailBuffer: Buffer.from([0xff, 0xd8, 0xff]),
  };
  const payload = whatsappAuto.montarPayloadOferta(oferta, { textoPuro: true });
  assert.ok(payload.text.includes(dados.link)); assert.ok(!payload.text.includes('affiliatesync.onrender.com')); assert.equal(payload.linkPreviewInfo['matched-text'], dados.link); assert.match(payload.linkPreviewInfo['canonical-url'], /\/oferta\//);
  assert.equal(payload.linkPreview, undefined, 'linkPreview manual sem highQualityThumbnail bloqueia a foto HQ clicavel');
  assert.equal(payload.image, undefined);
  assert.ok(payload.text.includes(dados.link));
  assert.match(payload.text, /_Esta oferta pode acabar a qualquer momento!_$/);
});
