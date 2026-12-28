'use strict';
/* Reteste 45a157e: link exato Shopee ainda falhava.
   Causas reproduzidas: host de compartilhamento br.shp.ee (e
   subdominio OneLink) fora da allowlist no cliente e no resolver;
   redirect intent/meta-refresh/403 sem seguir/ler destino legitimo;
   productOfferV2 exato sempre com keyword:"" (variacoes com
   sortType=1 sem keyword) e erro GraphQL repetindo a MESMA consulta
   sem rodar variacao; cache guardando resultado vazio por 60s.
   Identidade continua exata shop/item; semelhante nunca entra. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const envio = require('../envioSeguro');
const shopee = require('../shopeeApi');
const motor = require('../precoMotor');

const resp = (status, location, html) => ({
  status,
  headers: { get: (h) => (String(h).toLowerCase() === 'location' ? location : null) },
  text: async () => html || ''
});

test('hosts: br.shp.ee e subdominio onelink legitimos; parecidos bloqueados', () => {
  assert.equal(envio.hostResolucaoAutorizado('br.shp.ee'), true);
  assert.equal(envio.hostResolucaoAutorizado('shopee.onelink.me'), true);
  assert.equal(envio.urlShopeeAutorizada('https://br.shp.ee/KhEKRCTt'), true);
  assert.equal(envio.linkCurtoShopeeValido('https://br.shp.ee/KhEKRCTt'), true);
  assert.equal(motor.ehLinkCurtoConta('https://br.shp.ee/KhEKRCTt'), true);
  for (const mau of ['br.shp.ee.evil.example', 'xbr.shp.ee', 'fakeshop.ee',
    'onelink.me.evil.example', 'evilshopee.com.br']) {
    assert.equal(envio.hostResolucaoAutorizado(mau), false, mau);
  }
  assert.equal(envio.linkCurtoShopeeValido('https://br.shp.ee.evil.example/x'), false);
  // Cliente aceita os mesmos hosts que o servidor resolve (sem layout).
  const op = fs.readFileSync(path.join(__dirname, '..', 'public/js/app/operacao.js'), 'utf8');
  assert.match(op, /\(\[a-z\]\{2\}\\\.\)\?\(shp\|shope\)\\\.ee/);
  assert.match(op, /\(\^\|\\\.\)onelink\\\.me/);
});

test('resolver: br.shp.ee direto e como hop, identidade exata', async () => {
  const direto = await envio.resolverLinkMarketplace('https://br.shp.ee/KhEKRCTt', {
    buscarRegistro: async () => null,
    fetchFn: async () => resp(302, 'https://shopee.com.br/product/111/222')
  });
  assert.deepEqual([direto.shopId, direto.itemId], ['111', '222']);
  const hop = await envio.resolverLinkMarketplace('https://s.shopee.com.br/abc', {
    buscarRegistro: async () => null,
    fetchFn: async (url) => url.includes('s.shopee')
      ? resp(302, 'https://br.shp.ee/xyz')
      : resp(302, 'https://shopee.com.br/produto-i.111.222')
  });
  assert.deepEqual([hop.shopId, hop.itemId], ['111', '222']);
});

test('resolver: onelink subdominio, intent fallback e meta-refresh curto', async () => {
  const onelink = await envio.resolverLinkMarketplace(
    'https://s.shopee.com.br/abc', {
      buscarRegistro: async () => null,
      fetchFn: async (url) => url.includes('s.shopee')
        ? resp(302, 'https://shopee.onelink.me/xyz?af_dp=' +
            encodeURIComponent('shopee://product/111/222'))
        : resp(200, null, '<html>app</html>')
    });
  assert.deepEqual([onelink.shopId, onelink.itemId], ['111', '222']);

  const intent = await envio.resolverLinkMarketplace(
    'https://s.shopee.com.br/abc', {
      buscarRegistro: async () => null,
      fetchFn: async () => resp(302,
        'intent://shopee.com.br/#Intent;scheme=shopee;S.browser_fallback_url=' +
        encodeURIComponent('https://shopee.com.br/product/111/222') + ';end')
    });
  assert.deepEqual([intent.shopId, intent.itemId], ['111', '222']);

  const refresh = await envio.resolverLinkMarketplace(
    'https://s.shopee.com.br/abc', {
      buscarRegistro: async () => null,
      fetchFn: async (url) => url.includes('s.shopee')
        ? resp(200, null, '<meta http-equiv="refresh" content="0;url=https://br.shp.ee/xyz">')
        : resp(302, 'https://shopee.com.br/product/111/222')
    });
  assert.deepEqual([refresh.shopId, refresh.itemId], ['111', '222']);
});

test('resolver: canonical relativo e pagina 403; canonical de outro host nao prova', async () => {
  const relativo = await envio.resolverLinkMarketplace('https://s.shopee.com.br/abc', {
    buscarRegistro: async () => null,
    fetchFn: async () => resp(200, null,
      '<link rel="canonical" href="/product/111/222">')
  });
  assert.deepEqual([relativo.shopId, relativo.itemId], ['111', '222']);

  const bloqueada = await envio.resolverLinkMarketplace('https://s.shopee.com.br/abc', {
    buscarRegistro: async () => null,
    fetchFn: async () => resp(403, null,
      '<link rel="canonical" href="https://shopee.com.br/product/111/222">')
  });
  assert.deepEqual([bloqueada.shopId, bloqueada.itemId], ['111', '222']);

  await assert.rejects(
    envio.resolverLinkMarketplace('https://s.shopee.com.br/abc', {
      buscarRegistro: async () => null,
      fetchFn: async () => resp(200, null,
        '<link rel="canonical" href="https://evil.example/produto-i.999.888">')
    }),
    (e) => e.codigo === 'identidade_nao_comprovada');
});

const cred = { appId: 'app-teste', secret: 'secret-teste' };
function mockShopee(respostas) {
  const queries = [];
  const original = global.fetch;
  global.fetch = async (url, init) => {
    queries.push(JSON.parse(init.body).query.replace(/\s+/g, ' '));
    const r = respostas[Math.min(queries.length - 1, respostas.length - 1)];
    return { status: r.status || 200, json: async () => r.dados };
  };
  return { queries, restaurar: () => { global.fetch = original; } };
}
const vazio = { dados: { data: { productOfferV2: { nodes: [] } } } };
const exato = { dados: { data: { productOfferV2: { nodes: [
  { itemId: 222, shopId: 111, productName: 'Produto Exato' }] } } } };
const erroApi = { dados: { errors: [
  { message: 'System Error', extensions: { code: 10000 } }] } };

test('productOfferV2 exato: sem keyword vazia/sort1, variacao sem shop acha exato', async () => {
  shopee.__limparCacheShopeeParaTeste();
  const m = mockShopee([vazio, exato]);
  try {
    const r = await shopee.buscarOfertasShopee(
      { credenciais: cred, itemId: 222, shopId: 111, limit: 5 });
    assert.equal(r.dados.data.productOfferV2.nodes[0].itemId, 222);
    assert.equal(m.queries.length, 2);
    for (const q of m.queries) {
      assert.doesNotMatch(q, /keyword:/, q);
      assert.doesNotMatch(q, /sortType: 1/, q);
      assert.match(q, /itemId: 222/, q);
    }
    assert.match(m.queries[0], /shopId: 111/);
    assert.doesNotMatch(m.queries[0], /sortType:|listType:/);
    assert.doesNotMatch(m.queries[1], /shopId:/);
  } finally { m.restaurar(); }
});

test('productOfferV2 exato: erro GraphQL roda variacao, nao repete a mesma', async () => {
  const m = mockShopee([erroApi, exato]);
  try {
    const r = await shopee.buscarOfertasShopee(
      { credenciais: cred, itemId: 222, shopId: 111, limit: 5 });
    assert.equal(r.dados.data.productOfferV2.nodes[0].itemId, 222);
    assert.equal(m.queries.length, 2);
    assert.notEqual(m.queries[0], m.queries[1]);
  } finally { m.restaurar(); }
});

test('productOfferV2 exato vazio em todas: codigo registrado, formas exatas/loja', async () => {
  const m = mockShopee([vazio, vazio, vazio]);
  try {
    const r = await shopee.buscarOfertasShopee(
      { credenciais: cred, itemId: 222, shopId: 111, limit: 5 });
    assert.equal(r.codigoExato, 'produto_exato_sem_oferta_afiliada');
    assert.equal(m.queries.length, 6);
    for (const q of m.queries) assert.doesNotMatch(q, /keyword:|sortType: 1/, q);
  } finally { m.restaurar(); }
});

test('cache: resultado vazio nao cacheia; com produto cacheia', async () => {
  shopee.__limparCacheShopeeParaTeste();
  const m = mockShopee([vazio, exato]);
  try {
    const a = await shopee.buscarOfertasShopee({ credenciais: cred, keyword: 'bolsa luxor' });
    assert.equal(a.dados.data.productOfferV2.nodes.length, 0);
    const b = await shopee.buscarOfertasShopee({ credenciais: cred, keyword: 'bolsa luxor' });
    assert.equal(b.dados.data.productOfferV2.nodes.length, 1);
    assert.equal(m.queries.length, 2, 'vazio nao pode vir do cache');
    const c = await shopee.buscarOfertasShopee({ credenciais: cred, keyword: 'bolsa luxor' });
    assert.equal(c.dados.data.productOfferV2.nodes.length, 1);
    assert.equal(m.queries.length, 2, 'resultado com produto segue cacheado');
  } finally { m.restaurar(); shopee.__limparCacheShopeeParaTeste(); }
});
