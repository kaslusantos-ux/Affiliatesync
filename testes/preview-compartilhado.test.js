const test = require('node:test');
const assert = require('node:assert/strict');
const { aplicarPreviewCompartilhado, montarPayloadOferta } = require('../whatsappAuto');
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
    assert.match(r.payload.text, /https:\/\/affiliatesync\.onrender\.com\/oferta\/[A-Za-z0-9_-]+/, rota);
    assert.ok(!r.payload.text.includes(LINK), rota);
    assert.ok(r.payload.text.includes('Kit Colmeia Organizadora 6 Pecas'), rota);
    assert.ok(r.payload.text.includes('R$ 20,37'), rota);
    assert.ok(r.payload.text.includes('pode acabar a qualquer momento'), rota);
    assert.equal(r.payload.linkPreviewInfo.title, 'Kit Colmeia Organizadora 6 Pecas', rota);
    assert.match(r.payload.linkPreviewInfo.description, /Shopee - R\$ 20,37/, rota);
    const token = r.urlOg.split('/oferta/')[1];
    const dados = ofertaPreview.decodificarToken(token);
    assert.equal(dados.destino, LINK, rota);
    assert.equal(dados.imagem, IMAGEM, rota);
  }
});

test('lote automatico sem textoPuro tambem usa preview', function () {
  const payload = montarPayloadOferta(oferta());
  assert.equal(payload.image, undefined);
  assert.match(payload.text, /\/oferta\//);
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

test('outro link do texto e preservado e so o afiliado vira preview', function () {
  const texto = oferta().texto + '\nCupom: https://exemplo.test/cupom';
  const r = aplicarPreviewCompartilhado(oferta({ texto }), { rota: 'publicar-rapido' });
  assert.equal(r.preview, true);
  assert.ok(r.payload.text.includes('https://exemplo.test/cupom'));
  assert.ok(!r.payload.text.includes(LINK));
});

test('front do gerador monta pedido e usa fallback sem quebrar', function () {
  const pedido = front.montarPedido({ texto: 'Produto\n' + LINK, imagem: IMAGEM });
  assert.equal(pedido.rota, 'gerador-rapido');
  assert.equal(pedido.oferta.link, LINK);
  assert.deepEqual(front.aplicarResposta('original', null), { texto: 'original', preview: false, motivo: 'fallback' });
  assert.equal(front.aplicarResposta('original', { preview: true, texto: 'com /o/abc', url: 'https://affiliatesync.onrender.com/o/abc' }).preview, true);
});
