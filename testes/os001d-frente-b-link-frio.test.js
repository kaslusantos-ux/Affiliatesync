'use strict';
/* Frente B (local, 28/12): link colado frio, sem keyword previa e
   sem cache como pre-requisito. Caso real: AIWA catalogo
   MLBU3483269912 + item MLB4371251851. Identidade tipada (item x
   catalogo), titulos slug/catalogo/og:title tentados um a um no
   Hub, paginacao limitada filtrando o item exato, nenhuma
   associacao ambigua, MLBU so-catalogo nao vira preco do item.
   Keyword preservada e convergente; legado de reconfirmacao idem.
   Mocks, sem rede/segredo/banco/disparo. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.REGISTRO_OPERACIONAL_ARQUIVO = path.join(os.tmpdir(),
  'registro-frente-b-' + process.pid + '.json');
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
const ml = require('../mercadolivreApi');

const CAT = 'MLBU3483269912';
const ITEM = 'MLB4371251851';
const DESTINO = 'https://www.mercadolivre.com.br/up/' + CAT +
  '?pdp_filters=item_id%3A' + ITEM + '&wid=' + ITEM;
const TIT_CAT = 'Fone De Ouvido Bluetooth Aiwa Eb05';
const TIT_OG = 'Fone Bluetooth AIWA AWS-EB-05-B Preto';
const EXATO = { id: ITEM, itemId: ITEM, catalogoId: CAT, nome: TIT_OG,
  titulo: TIT_OG, preco: 129.9, precoAntigo: 199.9,
  imagem: 'https://img/aiwa.jpg',
  urlOriginal: 'https://www.mercadolivre.com.br/p/' + CAT +
    '?pdp_filters=item_id:' + ITEM };
let seq = 0;

function resp(o) {
  return Object.assign({ ok: true, status: 200, url: DESTINO,
    headers: { get: () => null }, text: async () => '',
    json: async () => ({}) }, o || {});
}
// Pagina exata com identidade + og:title, sem preco estruturado:
// preco so pode vir do Hub (nunca inventado da pagina).
function fetchFake(extra) {
  extra = extra || {};
  return async (url, init) => {
    const u = String(url);
    if (init && init.redirect === 'manual' && u.includes('meli.la')) {
      return resp({ status: 302, headers: { get: (h) =>
        h === 'location' ? (extra.destino || DESTINO) : null } });
    }
    if (u.includes('api.mercadolibre.com/products/')) {
      if (extra.catalogoRecusa) return resp({ ok: false, status: 403 });
      return resp({ json: async () => ({ id: CAT, name: TIT_CAT }) });
    }
    if (u.includes('api.mercadolibre.com/items/')) {
      return resp({ ok: false, status: 403 });
    }
    if (u.includes('/up/') || u.includes('/p/') ||
        u.includes('produto.mercadolivre')) {
      return resp({ text: async () =>
        '<html><head><meta property="og:title" content="' + TIT_OG +
        ' | Mercado Livre"></head><body>' + ITEM + ' ' + CAT +
        '</body></html>' });
    }
    return resp({ ok: false, status: 403, text: async () => 'bloqueado' });
  };
}
function opcoes(buscarHub, extra) {
  return Object.assign({ etiqueta: 'tag-frente-b-' + (++seq),
    cookie: 'ssid=ficticio; _csrf=ficticio', usuario: 'lucas-barbara',
    buscarHub, fetch: fetchFake(extra) }, extra && extra.opcoes || {});
}
async function linkFrio(buscarHub, extra) {
  ml.__limparCacheMlParaTeste(); // frio: cache nao e pre-requisito
  return ml.produtoPorLinkMl('https://meli.la/AiwaFrioB', opcoes(buscarHub, extra));
}

test('FrenteB: identidade tipada separa item MLB de catalogo MLBU', () => {
  const idt = ml.__identidadeTipadaMlParaTeste(EXATO);
  assert.deepEqual(idt.itemIds, [ITEM]);
  assert.deepEqual(idt.catalogoIds, [CAT]);
  const soCatalogo = ml.__identidadeTipadaMlParaTeste(
    { id: CAT, urlOriginal: 'https://www.mercadolivre.com.br/up/' + CAT });
  assert.deepEqual(soCatalogo.itemIds, []);
  assert.deepEqual(soCatalogo.catalogoIds, [CAT]);
  const catalogoMlb = ml.__identidadeTipadaMlParaTeste(
    { id: 'MLB28529446',
      urlOriginal: 'https://www.mercadolivre.com.br/p/MLB28529446' });
  assert.deepEqual(catalogoMlb.itemIds, []);
  assert.deepEqual(catalogoMlb.catalogoIds, ['MLB28529446']);
});

test('FrenteB: link frio MLBU+item resolve pelo og:title (catalogo nao acha)', async () => {
  const termos = [];
  const r = await linkFrio(async (termo) => {
    termos.push(termo);
    return { produtos: termo === TIT_OG ? [EXATO] : [] };
  });
  assert.ok(termos.includes(TIT_CAT), 'tentou titulo do catalogo');
  assert.ok(termos.includes(TIT_OG), 'tentou og:title depois');
  assert.equal(r.produto.itemId, ITEM);
  assert.equal(r.produto.catalogoId, CAT);
  assert.equal(r.produto.preco, 129.9);
  assert.equal(r.produto.precoAntigo, 199.9);
  assert.equal(r.produto.fontePreco, 'hub-ml-titulo-exato');
  // Sem createLink atestado neste mock, titularidade nao e fingida.
  assert.equal(r.produto.titularidadeComprovada, false);
  assert.equal(r.produto.linkAfiliado || '', '');
});

test('FrenteB: titulo alternativo do catalogo acha sem og:title', async () => {
  const r = await linkFrio(async (termo) =>
    ({ produtos: termo === TIT_CAT ? [EXATO] : [] }));
  assert.equal(r.produto.itemId, ITEM);
  assert.equal(r.produto.preco, 129.9);
  assert.equal(r.produto.titulo, TIT_CAT);
});

test('FrenteB: slug do destino tambem e tentado no Hub', async () => {
  const destinoSlug = 'https://www.mercadolivre.com.br/' +
    'fone-bluetooth-aiwa-aws-eb-05-b-preto/up/' + CAT + '?wid=' + ITEM;
  const termos = [];
  ml.__limparCacheMlParaTeste();
  const r = await ml.produtoPorLinkMl('https://meli.la/AiwaSlugB',
    opcoes(async (termo) => {
      termos.push(termo);
      return { produtos: /aiwa aws eb 05/.test(termo) ? [EXATO] : [] };
    }, { destino: destinoSlug }));
  assert.equal(r.produto.itemId, ITEM);
  assert.equal(r.produto.preco, 129.9);
});

test('FrenteB: item exato na 2a pagina do Hub (paginacao limitada)', async () => {
  const offsets = [];
  const r = await linkFrio(async (termo, limite, op, f, offset) => {
    if (termo !== TIT_CAT) return { produtos: [] };
    offsets.push(offset || 0);
    if (!offset) {
      return { produtos: Array.from({ length: limite }, (_, i) => ({
        id: 'MLB90000000' + i, itemId: 'MLB90000000' + i,
        nome: 'outro vendedor', preco: 10 + i })) };
    }
    return { produtos: [EXATO] };
  });
  assert.deepEqual(offsets, [0, 18]);
  assert.equal(r.produto.itemId, ITEM);
  assert.equal(r.produto.preco, 129.9);
});

test('FrenteB: paginacao para no limite e falha sem preco inventado', async () => {
  let paginas = 0;
  await assert.rejects(linkFrio(async (termo, limite) => {
    if (termo === TIT_CAT) paginas++;
    return { produtos: Array.from({ length: limite }, (_, i) => ({
      id: 'MLB90000000' + i, itemId: 'MLB90000000' + i,
      nome: 'semelhante', preco: 10 + i })) };
  }), (e) => {
    assert.equal(e.codigo, 'produto_exato_nao_recuperado_hub');
    assert.equal(e.itemId, ITEM);
    assert.equal(e.catalogoId, CAT);
    return true;
  });
  assert.equal(paginas, 3, 'no maximo 3 paginas por titulo');
});

test('FrenteB: so catalogo (sem item) e item divergente rejeitam', async () => {
  for (const candidato of [
    { id: CAT, catalogoId: CAT, nome: TIT_OG, preco: 99.9 },
    { id: 'MLB1111111111', itemId: 'MLB1111111111', catalogoId: CAT,
      nome: TIT_OG, preco: 99.9 },
    Object.assign({}, EXATO, { catalogoId: 'MLBU9999999999',
      urlOriginal: 'https://www.mercadolivre.com.br/p/MLBU9999999999' +
        '?pdp_filters=item_id:' + ITEM }),
  ]) {
    await assert.rejects(
      linkFrio(async () => ({ produtos: [candidato] })),
      (e) => e.codigo === 'produto_exato_nao_recuperado_hub');
  }
});

test('FrenteB: mesmo item com precos divergentes e ambiguo, nao escolhe', async () => {
  await assert.rejects(linkFrio(async (termo) => ({
    produtos: termo === TIT_CAT
      ? [EXATO, Object.assign({}, EXATO, { preco: 149.9 })] : [],
  })), (e) => e.codigo === 'produto_exato_nao_recuperado_hub');
  // Duplicata convergente (mesmo item/preco) associa normalmente.
  const r = await linkFrio(async (termo) => ({
    produtos: termo === TIT_CAT ? [EXATO, Object.assign({}, EXATO)] : [],
  }));
  assert.equal(r.produto.preco, 129.9);
});

test('FrenteB: link so MLBU (sem item) casa catalogo tipado no Hub', async () => {
  ml.__limparCacheMlParaTeste();
  const r = await ml.produtoPorLinkMl(
    'https://www.mercadolivre.com.br/up/' + CAT,
    opcoes(async (termo) => ({ produtos: termo === CAT
      ? [{ id: CAT, catalogoId: CAT, nome: TIT_OG, preco: 129.9 }] : [] })));
  assert.equal(r.produto.catalogoId, CAT);
  assert.equal(r.produto.preco, 129.9);
});

test('FrenteB: keyword preservada e converge com o link frio', async () => {
  const card = { polycard_client_model: { polycards: [{
    metadata: { product_id: CAT },
    components: [
      { type: 'title', title: { text: TIT_OG } },
      { type: 'price', price: { current_price: { value: 129.9 },
        original_price: { value: 199.9 } } },
      { type: 'picture', pictures: [{ id: '123-MLB456_1' }] },
      { type: 'link', target: '/p/' + CAT +
        '?pdp_filters=item_id:' + ITEM + '&wid=' + ITEM },
    ] }] } };
  const fetchKw = async (url, init) => {
    const u = String(url);
    if (u.includes('/affiliate-program/api/hub/search')) {
      return resp({ json: async () => card });
    }
    if (u.includes('createLink')) {
      const urls = JSON.parse(init.body).urls;
      return resp({ json: async () => ({ urls: urls.map((x) =>
        ({ url: x, short_url: 'https://meli.la/AiwaKwB' })) }) });
    }
    return resp({ ok: false, status: 403 });
  };
  const lista = await ml.buscarProdutosMercadoLivre('AIWA AWS-EB-05-B', 20, {
    etiqueta: 'tag-frente-b-kw', cookie: 'ssid=ficticio; _csrf=ficticio',
    usuario: 'lucas-barbara', fetchFn: fetchKw });
  assert.equal(lista.length, 1);
  assert.equal(lista[0].itemId, ITEM);
  assert.equal(lista[0].catalogoId, CAT);
  assert.equal(lista[0].preco, 129.9);
  const frio = await linkFrio(async (termo) =>
    ({ produtos: termo === TIT_OG ? [EXATO] : [] }));
  assert.equal(frio.produto.itemId, lista[0].itemId);
  assert.equal(frio.produto.catalogoId, lista[0].catalogoId);
  assert.equal(frio.produto.preco, lista[0].preco);
});

test('FrenteB: legado reconfirmacao mantem link duravel e preco exato', async () => {
  ml.__limparCacheMlParaTeste();
  const r = await ml.produtoPorLinkMl('https://meli.la/AiwaLegadoB',
    opcoes(async (termo) => ({ produtos: termo === TIT_OG ? [EXATO] : [] }),
      { opcoes: { __titularidadeDuravelInterna: true } }));
  assert.equal(r.produto.itemId, ITEM);
  assert.equal(r.produto.preco, 129.9);
  assert.equal(r.produto.linkAfiliado, 'https://meli.la/AiwaLegadoB');
  assert.equal(r.produto.titularidadeComprovada, true);
});

test('FrenteB: falha total nao inventa preco nem semelhante', async () => {
  await assert.rejects(
    linkFrio(async () => ({ produtos: [] })),
    (e) => {
      assert.equal(e.codigo, 'produto_exato_nao_recuperado_hub');
      assert.match(e.message, /Nenhum semelhante foi usado/);
      assert.ok(e.fontesMl, 'fontes sanitizadas no erro');
      return true;
    });
});
