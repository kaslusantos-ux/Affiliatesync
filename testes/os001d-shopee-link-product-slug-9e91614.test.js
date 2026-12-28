'use strict';
/* Reteste 9e91614: links Shopee product/slug falhavam no anuncio
   exato embora ML/lote estivessem 60/60. A consulta itemId pode
   voltar vazia; slug/loja sao apoio de descoberta, aceitando so
   itemId+shopId exatos e descartando semelhantes. */
const test = require('node:test');
const assert = require('node:assert/strict');
const envio = require('../envioSeguro');
const shopee = require('../shopeeApi');
const cred = { appId: 'app-teste', secret: 'secret-teste' };
const vazio = { dados: { data: { productOfferV2: { nodes: [] } } } };
function mock(respostas) {
  const queries = []; const original = global.fetch;
  global.fetch = async (url, init) => {
    queries.push(JSON.parse(init.body).query.replace(/\s+/g, ' '));
    const r = respostas[Math.min(queries.length - 1, respostas.length - 1)];
    return { status: 200, json: async () => JSON.parse(JSON.stringify(r.dados)) };
  };
  return { queries, restaurar: () => { global.fetch = original; } };
}
test('resolver slug/product: identidade exata e termo de apoio', async () => {
  const slug = await envio.resolverLinkMarketplace(
    'https://shopee.com.br/Kit-Potes-Hermeticos-i.111.222?sp_atk=x',
    { buscarRegistro: async () => null });
  assert.deepEqual([slug.shopId, slug.itemId, slug.termoBusca],
    ['111', '222', 'Kit Potes Hermeticos']);
  const product = await envio.resolverLinkMarketplace(
    'https://shopee.com.br/product/111/222',
    { buscarRegistro: async () => null });
  assert.deepEqual([product.shopId, product.itemId, product.termoBusca],
    ['111', '222', '']);
});
test('exato vazio: keyword da loja acha so par exato, semelhante fora', async () => {
  shopee.__limparCacheShopeeParaTeste();
  const misto = { dados: { data: { productOfferV2: { nodes: [
    { itemId: 999, shopId: 111, productName: 'Semelhante' },
    { itemId: 222, shopId: 999, productName: 'Outra loja' },
    { itemId: 222, shopId: 111, productName: 'Exato' }] } } } };
  const m = mock([vazio, misto]);
  try {
    const r = await shopee.buscarOfertasShopee({ credenciais: cred,
      itemId: 222, shopId: 111, keyword: 'Kit Potes Hermeticos', limit: 5 });
    assert.deepEqual(r.dados.data.productOfferV2.nodes.map((n) => n.productName), ['Exato']);
    assert.match(m.queries[0], /keyword: "Kit Potes Hermeticos" itemId: 222 shopId: 111/);
    assert.doesNotMatch(m.queries[1], /itemId:/);
    assert.match(m.queries[1], /shopId: 111/);
  } finally { m.restaurar(); }
});
test('product sem slug: paginacao da loja filtra exato', async () => {
  shopee.__limparCacheShopeeParaTeste();
  const exato = { dados: { data: { productOfferV2: { nodes: [
    { itemId: 222, shopId: 111, productName: 'Exato' }] } } } };
  const m = mock([vazio, vazio, vazio, vazio, exato]);
  try {
    const r = await shopee.buscarOfertasShopee({ credenciais: cred,
      itemId: 222, shopId: 111, limit: 5 });
    assert.equal(r.dados.data.productOfferV2.nodes[0].productName, 'Exato');
    assert.match(m.queries[4], /shopId: 111 page: 2 limit: 50/);
  } finally { m.restaurar(); }
});
