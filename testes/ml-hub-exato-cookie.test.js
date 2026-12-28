const test = require('node:test');
const assert = require('node:assert/strict');
const ml = require('../mercadolivreApi');

function fetchRedirect(destino) {
  return async (url, init) => {
    if (init && init.redirect === 'manual') {
      return { status: 302, headers: { get: (h) => (h === 'location' ? destino : null) }, text: async () => '' };
    }
    return { status: 403, ok: false, url: destino, headers: { get: () => null }, text: async () => '<html>bloqueado</html>', json: async () => ({}) };
  };
}

test('hub cookie: forno exato pelo nome do polycard, sem semelhante', async () => {
  const destino = 'https://www.mercadolivre.com.br/p/MLB28529446?pdp_filters=item_id%3AMLB3545061637';
  const buscarHub = async () => ({ produtos: [
    { id: 'MLB9999999999', nome: 'Forno semelhante', preco: 399, imagem: 'x' },
    { id: 'MLB3545061637', nome: 'Forno Elétrico Philco 50L PFE52P', preco: 443.8, precoAntigo: 529, imagem: 'https://http2.mlstatic.com/forno.jpg', urlOriginal: destino },
  ] });
  const r = await ml.produtoPorLinkMl('https://meli.la/2MPPX8X', { etiqueta: 'tag', cookie: 'ssid=x', buscarHub, fetch: fetchRedirect(destino) });
  assert.equal(r.produto.itemId, 'MLB3545061637');
  assert.equal(r.produto.catalogoId, 'MLB28529446');
  assert.equal(r.produto.titulo, 'Forno Elétrico Philco 50L PFE52P');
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

test('hub cookie: catalogo sozinho nao aceita buy-box de outro item', () => {
  const p = ml.__candidatoHubExatoMlParaTeste(
    [{ id: 'MLB1111111111', nome: 'Kit outro vendedor', preco: 50, catalogoId: 'MLBU6333669670' }],
    { itemIds: ['MLB8150797590'], catalogoId: 'MLBU6333669670' }
  );
  assert.equal(p, null);
});

test('hub cookie: lixeira e kit exatos', async () => {
  for (const [link, item, nome, preco] of [
    ['https://meli.la/2Un9M2b', 'MLB7021317370', 'Lixeira Automática 15L Branca', 89.9],
    ['https://meli.la/2d12BzZ', 'MLB8150797590', 'Kit Bolsa de Praia e Chapéu', 59.9],
  ]) {
    const destino = 'https://www.mercadolivre.com.br/up/MLBU6333669670?wid=' + item;
    const buscarHub = async () => ({ produtos: [{ id: item, nome, preco, imagem: 'img' }] });
    const r = await ml.produtoPorLinkMl(link, { etiqueta: 'tag', cookie: 'ssid=x', buscarHub, fetch: fetchRedirect(destino) });
    assert.equal(r.produto.itemId, item);
    assert.equal(r.produto.preco, preco);
  }
});

test('hub cookie expirado: mensagem clara de recoletar', async () => {
  const destino = 'https://www.mercadolivre.com.br/p/MLB28529446?pdp_filters=item_id%3AMLB3545061637';
  const buscarHub = async () => { throw new Error('Sessao do Mercado Livre expirada ou bloqueada.'); };
  await assert.rejects(
    ml.produtoPorLinkMl('https://meli.la/2MPPX8X', { etiqueta: 'tag', cookie: 'ssid=x', buscarHub, fetch: fetchRedirect(destino) }),
    /expirada ou bloqueada.*Recolete o cookie/
  );
});
