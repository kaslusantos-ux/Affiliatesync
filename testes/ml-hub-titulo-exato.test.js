const test = require('node:test');
const assert = require('node:assert/strict');
const ml = require('../mercadolivreApi');

const TITULO = 'Forno Elétrico Philco 50L Dupla Resistência PFE52P';
const DESTINO = 'https://www.mercadolivre.com.br/p/MLB28529446?pdp_filters=item_id%3AMLB3545061637';

function fetchFake({ catalogoOk = true, og = '' } = {}) {
  return async (url, init) => {
    const u = String(url);
    if (init && init.redirect === 'manual' && u.includes('meli.la')) {
      return { status: 302, headers: { get: (h) => (h === 'location' ? DESTINO : null) }, text: async () => '' };
    }
    if (u.includes('api.mercadolibre.com/products/')) {
      if (!catalogoOk) return { status: 403, ok: false, headers: { get: () => null }, text: async () => '{}', json: async () => ({}) };
      return { status: 200, ok: true, headers: { get: () => null }, text: async () => '{}',
        json: async () => ({ id: 'MLB28529446', name: TITULO, pictures: [{ url: 'https://http2.mlstatic.com/forno.jpg' }] }) };
    }
    if (og && u.includes('mercadolivre.com.br/p/')) {
      return { status: 200, ok: true, url: DESTINO, headers: { get: () => null },
        text: async () => '<html><head><meta property="og:title" content="' + og + ' | Mercado Livre"></head></html>',
        json: async () => ({}) };
    }
    return { status: 403, ok: false, url: DESTINO, headers: { get: () => null }, text: async () => '<html>bloqueado</html>', json: async () => ({}) };
  };
}

test('hub titulo exato do catalogo: aceita so o mesmo MLB, rejeita semelhante', async () => {
  const termos = [];
  const buscarHub = async (termo) => {
    termos.push(termo);
    if (termo !== TITULO) return { produtos: [] };
    return { produtos: [
      { id: 'MLB9999999999', nome: TITULO, preco: 399, imagem: 'x' },
      { id: 'MLB3545061637', nome: TITULO, preco: 443.8, precoAntigo: 529, imagem: 'https://http2.mlstatic.com/forno.jpg' },
    ] };
  };
  const r = await ml.produtoPorLinkMl('https://meli.la/2MPPX8X',
    { etiqueta: 'tag', cookie: 'ssid=x', buscarHub, fetch: fetchFake() });
  assert.ok(termos.includes(TITULO), 'buscou no Hub pelo titulo exato do catalogo');
  assert.equal(r.produto.itemId, 'MLB3545061637');
  assert.equal(r.produto.catalogoId, 'MLB28529446');
  assert.equal(r.produto.titulo, TITULO);
  assert.equal(r.produto.preco, 443.8);
  assert.equal(r.produto.precoAntigo, 529);
  // Sem createLink/titularidade comprovada neste mock, o link
  // colado nao e apresentado como da conta (identidade exata
  // sozinha nao prova titularidade; codigo diferente regenerado
  // seria valido, ver ml-indicadores-sessao-oauth-operacional).
  assert.equal(r.produto.titularidadeComprovada, false);
  assert.ok(!r.produto.link);
  assert.equal(r.produto.linkAfiliado || '', '');
});

test('hub titulo exato do og:title quando catalogo recusa', async () => {
  const buscarHub = async (termo) => termo === TITULO
    ? { produtos: [{ id: 'MLB3545061637', nome: TITULO, preco: 443.8, imagem: 'img' }] }
    : { produtos: [] };
  const r = await ml.produtoPorLinkMl('https://meli.la/2MPPX8X',
    { etiqueta: 'tag', cookie: 'ssid=x', buscarHub, fetch: fetchFake({ catalogoOk: false, og: TITULO }) });
  assert.equal(r.produto.itemId, 'MLB3545061637');
  assert.equal(r.produto.preco, 443.8);
});

test('hub titulo exato: sem mesmo MLB nao aceita nada', async () => {
  const buscarHub = async (termo) => termo === TITULO ? { produtos: [
    { id: 'MLB9999999999', nome: TITULO, preco: 399, imagem: 'x', catalogoId: 'MLB28529446' },
  ] } : { produtos: [] };
  await assert.rejects(
    ml.produtoPorLinkMl('https://meli.la/2MPPX8X',
      { etiqueta: 'tag', cookie: 'ssid=x', buscarHub, fetch: fetchFake() }),
    /pediu verificação na página deste anúncio exato \(item MLB3545061637\)/
  );
});
