'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const ml = require('../mercadolivreApi');

// Logs a01969d: createLink 605 sucesso/149 erro codigo 100;
// titularidade redirect_social 597 pendentes, sem_curto 149;
// reconfirmacao timeout 45s 3/3. Causa: card so-catalogo gerava
// link do catalogo (nao prova item, CTO-03) e o redirect caia em
// /social sem identidade; reconfirmacao passava pela cadeia lenta
// produtoPorLinkMl mesmo com identidade aprovada conhecida.
const ITEM = 'MLB22222222';
const CAT = 'MLB11111111';
const PERMALINK_CAT = 'https://www.mercadolivre.com.br/garrafa/p/' + CAT;
let seq = 0;
const novoRegistro = () => ({ arquivo: '/tmp/os001d-social-' + Date.now() + '-' + (++seq) + '.json' });

function fetchKw(op) {
  const o = op || {};
  const pedidos = [];
  const fetchFn = async (url, init) => {
    url = String(url);
    if (url.includes('/hub/search')) return { ok: true, status: 200,
      headers: { get: () => null },
      json: async () => ({ polycard_client_model: { polycards: [{
        title: { text: 'Garrafa Termica Exemplo 1L' },
        current_price: { value: 50 }, permalink: PERMALINK_CAT,
        item_id: ITEM, pictures: [{ url: 'https://http2.mlstatic.com/x.jpg' }]
      }] } }) };
    if (url.includes('createLink')) {
      const corpo = JSON.parse(init.body);
      pedidos.push(corpo.urls);
      return { ok: true, status: 200, headers: { get: () => null },
        json: async () => ({ total_success: corpo.urls.length, total_error: 0,
          urls: corpo.urls.map((u) => o.respostaCreateLink
            ? o.respostaCreateLink(u)
            : { origin_url: u, short_url: 'https://mercadolivre.com/sec/abc123',
                long_url: 'https://www.mercadolivre.com.br/social/tag-babi?matt_word=tag-babi&ref=xyz' }) }) };
    }
    if (url.includes('meli.la')) return { status: 302,
      headers: { get: (h) => h === 'location'
        ? 'https://www.mercadolivre.com.br/social/tag-babi?matt_word=tag-babi&ref=xyz' : null },
      text: async () => '', url };
    if (url.includes('/social/')) return { ok: true, status: 200,
      headers: { get: () => null }, url,
      text: async () => o.htmlSocial || '<html><head><title>Perfil</title></head></html>' };
    return { ok: true, status: 200, headers: { get: () => null },
      json: async () => ({}), text: async () => '', url };
  };
  fetchFn.pedidos = pedidos;
  return fetchFn;
}
const buscar = async (fetchFn, registro) => {
  ml.__limparCacheMlParaTeste();
  return ml.buscarProdutosMercadoLivre('garrafa', 5,
    { etiqueta: 'tag-babi', cookie: 'ssid=x; _csrf=y',
      usuario: 'lucas-barbara', registroOpcoes: registro, fetchFn }, fetchFn);
};

test('keyword card so-catalogo pede createLink do item exato e atesta', async () => {
  const fetchFn = fetchKw();
  const lista = await buscar(fetchFn, novoRegistro());
  assert.deepEqual(fetchFn.pedidos[0],
    ['https://produto.mercadolivre.com.br/MLB-22222222-_JM'],
    'alvo e o anuncio exato, nao o catalogo');
  assert.equal(lista[0].titularidadeComprovada, true, JSON.stringify(lista[0]));
  assert.equal(lista[0].linkAfiliado, 'https://meli.la/abc123');
  assert.equal(lista[0].__alvoCreateLink, undefined, 'campo interno nao vaza');
});

test('createLink long_url com item exato atesta mesmo origin so-catalogo', async () => {
  const criar = ml.__criarLinksAfiliadosMlParaTeste;
  const diag = [];
  ml.__limparCacheMlParaTeste();
  const mapa = await criar([PERMALINK_CAT],
    { usuario: 'lucas-barbara', etiqueta: 'tag-babi', cookie: 'ssid=x; _csrf=y',
      identidadesEsperadasPorUrl: { [PERMALINK_CAT]: { itemId: ITEM, catalogoId: CAT } },
      diagnosticoTitularidade: diag, registroOpcoes: novoRegistro() },
    async () => ({ ok: true, status: 200, headers: { get: () => null },
      json: async () => ({ total_success: 1, total_error: 0, urls: [{
        origin_url: PERMALINK_CAT,
        short_url: 'https://mercadolivre.com/sec/long123',
        long_url: PERMALINK_CAT + '?pdp_filters=item_id:' + ITEM + '&matt_word=tag' }] }) }));
  assert.equal(mapa[PERMALINK_CAT], 'https://meli.la/long123');
  assert.ok(diag.some((d) => d.origemAtestada === true), JSON.stringify(diag));
});

test('createLink campos declarados divergentes bloqueiam', async () => {
  const criar = ml.__criarLinksAfiliadosMlParaTeste;
  const diag = [];
  ml.__limparCacheMlParaTeste();
  const mapa = await criar([PERMALINK_CAT],
    { usuario: 'lucas-barbara', etiqueta: 'tag-babi', cookie: 'ssid=x; _csrf=y',
      identidadesEsperadasPorUrl: { [PERMALINK_CAT]: { itemId: ITEM, catalogoId: CAT } },
      diagnosticoTitularidade: diag, registroOpcoes: novoRegistro() },
    async () => ({ ok: true, status: 200, headers: { get: () => null },
      json: async () => ({ urls: [{
        origin_url: PERMALINK_CAT + '?pdp_filters=item_id:' + ITEM,
        short_url: 'https://meli.la/div999',
        long_url: PERMALINK_CAT + '?pdp_filters=item_id:MLB99999999' }] }) }));
  assert.deepEqual(mapa, {});
  assert.ok(diag.some((d) => d.codigo === 'createLink_origem_conflitante'),
    JSON.stringify(diag));
});

test('redirect social 200 le identidade do canonical, nao de recomendacao', async () => {
  const fetchFn = fetchKw({
    respostaCreateLink: (u) => ({ origin_url: PERMALINK_CAT,
      short_url: 'https://mercadolivre.com/sec/soc123',
      long_url: 'https://www.mercadolivre.com.br/social/tag-babi?matt_word=tag-babi&ref=xyz' }),
    htmlSocial: '<html><head><link rel="canonical" href="' +
      PERMALINK_CAT + '?pdp_filters=item_id:' + ITEM + '"></head>' +
      '<body>MLB99999999 recomendacao</body></html>' });
  const lista = await buscar(fetchFn, novoRegistro());
  assert.equal(lista[0].titularidadeComprovada, true, JSON.stringify(lista[0]));
  assert.equal(lista[0].diagnosticoTitularidadeDetalhe[0].redirectDestinoTipo, 'social');
});

test('redirect social sem canonical continua bloqueado', async () => {
  const fetchFn = fetchKw({
    respostaCreateLink: (u) => ({ origin_url: PERMALINK_CAT,
      short_url: 'https://mercadolivre.com/sec/soc124',
      long_url: 'https://www.mercadolivre.com.br/social/tag-babi?matt_word=tag-babi&ref=xyz' }),
    htmlSocial: '<html><body>produto ' + ITEM + ' em recomendacao</body></html>' });
  const lista = await buscar(fetchFn, novoRegistro());
  assert.equal(lista[0].titularidadeComprovada, false, JSON.stringify(lista[0]));
});

test('reconfirmacao com identidade aprovada usa Hub/pagina exatos, sem cadeia produtoPorLink', async () => {
  const wa = require('../whatsappAuto');
  const motor = require('../precoMotor');
  const oferta = { titulo: 'Garrafa Termica Exemplo 1L', itemId: ITEM,
    catalogoId: CAT, preco: 50, linkAfiliado: 'https://meli.la/abc123',
    _usuario: 'lucas-barbara', usuario: 'lucas-barbara' };
  oferta.precoSnapshot = motor.normalizarOferta({
    _usuario: 'lucas-barbara', marketplace: 'mercadolivre',
    titulo: oferta.titulo, itemId: ITEM, catalogoId: CAT, preco: 50,
    fontePreco: 'hub-ml-card', linkAfiliado: 'https://meli.la/abc123' });
  oferta.mensagemAprovada = motor.montarMensagem(oferta.precoSnapshot);
  const chamadas = [];
  const fetchOriginal = global.fetch;
  global.fetch = async (url) => {
    url = String(url); chamadas.push(url);
    if (url.includes('/hub/search')) return { ok: true, status: 200,
      headers: { get: () => null },
      json: async () => ({ polycard_client_model: { polycards: [{
        title: { text: oferta.titulo }, current_price: { value: 50 },
        permalink: PERMALINK_CAT, item_id: ITEM,
        pictures: [{ url: 'https://http2.mlstatic.com/x.jpg' }] }] } }) };
    return { ok: true, status: 200, headers: { get: () => null }, url,
      text: async () => '<html></html>', json: async () => ({}) };
  };
  try {
    const r = await wa.__reconfirmarMlParaTeste(oferta, null, 'lucas-barbara');
    assert.equal(r.etapaOferta, 'reconfirmada');
    assert.ok(chamadas.some((u) => u.includes('/hub/search')), chamadas.join(','));
    assert.ok(!chamadas.some((u) => u.includes('meli.la')),
      'sem redirect social da cadeia lenta: ' + chamadas.join(','));
  } finally { global.fetch = fetchOriginal; }
});
