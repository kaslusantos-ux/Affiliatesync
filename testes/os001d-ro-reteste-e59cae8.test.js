'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const garimpo = require('../garimpoPlataformas');
const relevancia = require('../garimpoRelevancia');
const ml = require('../mercadolivreApi');

test('Shopee servidor normaliza Por e faixa, offerLink manda', () => {
  const por = garimpo.norm({ itemId: 1, shopId: 2, productName: 'Fone',
    price: '24.87', priceMin: '24.87', priceMax: '24.87',
    imageUrl: 'https://x/foto.jpg', offerLink: 'https://s.shopee.com.br/a',
    productLink: 'https://shopee.com.br/product/2/1' }, 'shopee');
  assert.equal(por.linkAfiliado, 'https://s.shopee.com.br/a');
  assert.equal(por.rotuloPreco, 'Por R$ 24,87');
  assert.equal(por.dadosComerciais.precoCentavos, 2487);
  const faixa = garimpo.norm({ itemId: 3, shopId: 2, productName: 'Relógio',
    priceMin: '13.99', priceMax: '28.99', imageUrl: 'https://x/foto.jpg',
    offerLink: 'https://s.shopee.com.br/b' }, 'shopee');
  assert.equal(faixa.rotuloPreco, 'A partir de R$ 13,99');
  assert.deepEqual(faixa.dadosComerciais.faixaCentavos, { min: 1399, max: 2899 });
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(server, /garimpoPlataformas\.norm\(n, 'shopee'\)/);
});

test('ML relativo/http autorizado não é fora; sem meli é titularidade', () => {
  const rel = garimpo.norm({ titulo: 'Galaxy A17', preco: 1317.65,
    imagem: 'https://x/foto.jpg', link: '/p/MLB123456789' }, 'mercadolivre');
  assert.match(rel.motivoBloqueio, /link de afiliado da conta não gerado/);
  assert.doesNotMatch(rel.motivoBloqueio, /fora do Mercado Livre/);
  const ok = garimpo.norm({ titulo: 'Galaxy A17', preco: 1317.65,
    imagem: 'https://x/foto.jpg', linkAfiliado: 'https://meli.la/abc' },
    'mercadolivre');
  assert.equal(ok.selecionavel, true);
});

test('polycard captura item, catálogo, Pix e parcelas estruturados', () => {
  const dados = { polycard_client_model: { polycards: [{
    metadata: { product_id: 'MLBU123456' },
    components: [
      { type: 'title', title: { text: 'Samsung Galaxy A17 5G Preto' } },
      { type: 'price', price: { current_price: { value: 920.55 },
        original_price: { value: 1499 } },
        installments: { quantity: 10, amount: 96.9, interest_free: true },
        payment: { text: 'R$ 920,55 no Pix' } },
      { type: 'picture', pictures: [{ id: '123-MLB456_1' }] },
      { type: 'link', target: '/p/MLBU123456?pdp_filters=item_id:MLB1234567890&wid=MLB1234567890' }
    ] }] } };
  const [p] = ml.extrairPolycardsMl(dados, 'tag', 5);
  assert.equal(p.itemId, 'MLB1234567890');
  assert.equal(p.catalogoId, 'MLBU123456');
  assert.equal(p.condicaoPagamento.tipo, 'pix');
  assert.equal(p.precoAlternativo, 969);
  assert.deepEqual(p.parcelas, { quantidade: 10, valor: 96.9, semJuros: true });
  const norm = garimpo.norm(Object.assign({}, p,
    { linkAfiliado: 'https://meli.la/galaxy' }), 'mercadolivre');
  assert.match(norm.rotuloPreco, /920,55.*no Pix/);
  assert.equal(norm.dadosComerciais.precoAlternativoCentavos, 96900);
});

test('createLink aceita catálogo e regenera individual se lote falha', async () => {
  const chamadas = [];
  const fetchFn = async (url, op) => {
    const body = JSON.parse(op.body);
    chamadas.push(body.urls);
    if (body.urls.length > 1) {
      return { ok: true, status: 200, json: async () => ({ urls: [] }) };
    }
    return { ok: true, status: 200, json: async () => ({ urls: [{
      url: body.urls[0], short_url: 'https://meli.la/catalogo-ok' }] }) };
  };
  const mapa = await ml.__criarLinksAfiliadosMlParaTeste([
    'https://www.mercadolivre.com.br/p/MLBU123456',
    'https://produto.mercadolivre.com.br/MLB-1234567890-_JM'
  ], { etiqueta: 'tag-teste', cookie: 'ssid=ficticio; _csrf=ficticio', usuario: 'teste-ro' },
  fetchFn);
  assert.equal(mapa['https://www.mercadolivre.com.br/p/MLBU123456'],
    'https://meli.la/catalogo-ok');
  assert.ok(chamadas.length >= 3);
});

test('relevância modelo exato AIWA e Galaxy, sem Echo/TV/S25', () => {
  const aiwa = relevancia.filtrarERanquear([
    { titulo: 'Echo Dot 5ª geração' }, { titulo: 'Smart TV 43' },
    { titulo: 'Fone AIWA AWS-EB-05-B Bluetooth' }
  ], 'AIWA AWS-EB-05-B', 20);
  assert.deepEqual(aiwa.map((p) => p.titulo),
    ['Fone AIWA AWS-EB-05-B Bluetooth']);
  const galaxy = relevancia.filtrarERanquear([
    { titulo: 'Galaxy S25 FE' }, { titulo: 'Galaxy S26 FE' }
  ], 'Galaxy S26 FE', 20);
  assert.deepEqual(galaxy.map((p) => p.titulo), ['Galaxy S26 FE']);
  assert.deepEqual(relevancia.filtrarERanquear(
    [{ titulo: 'Echo Dot 5' }], 'AIWA AWS-EB-05-B', 20), []);
});
