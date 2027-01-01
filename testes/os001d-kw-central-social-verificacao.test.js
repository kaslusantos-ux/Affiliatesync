'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const ml = require('../mercadolivreApi');
const envioSeguro = require('../envioSeguro');
const registroOperacional = require('../registroOperacional');

// ML keyword alinhado ao central, sem flexibilizar: pouso
// social/verificacao COM identidade observada exata (item exato +
// catalogo compativel) comprova via evidencia registrada e relida;
// sem identidade exata bloqueia. Evidencia duravel so-catalogo
// fortalece para item exato (mesmo usuario/etiqueta/link/catalogo),
// sem rebaixar nem trocar. item_id numerico parseia. Sem repetir
// createLink apos recusa de auth / sem diagnostico.
const ITEM = 'MLB22222222';
const CAT = 'MLB11111111';
const PERMALINK_CAT = 'https://www.mercadolivre.com.br/garrafa/p/' + CAT;
let seq = 0;
function novoRegistro() {
  return { arquivo: '/tmp/os001d-kw-central-' + Date.now() + '-' + (++seq) + '.json' };
}
function fetchKw(op) {
  const o = op || {};
  const contagem = { createLink: 0 };
  const fetchFn = async (url) => {
    url = String(url);
    if (url.includes('/hub/search')) return { ok: true, status: 200,
      headers: { get: () => null },
      json: async () => ({ polycard_client_model: { polycards:
        (o.cards || [{
          title: { text: 'Garrafa Termica Exemplo 1L' },
          current_price: { value: 50 },
          permalink: PERMALINK_CAT,
          item_id: ITEM,
          pictures: [{ url: 'https://http2.mlstatic.com/x.jpg' }]
        }]) } }) };
    if (url.includes('createLink')) {
      contagem.createLink++;
      if (o.createLinkStatus && o.createLinkStatus !== 200) {
        return { ok: false, status: o.createLinkStatus,
          headers: { get: () => null }, json: async () => ({}) };
      }
      return { ok: true, status: 200, headers: { get: () => null },
        json: async () => ({ urls: o.createLinkUrls !== undefined
          ? o.createLinkUrls
          : [{ short_url: 'https://meli.la/abc123' }] }) };
    }
    if (url.includes('meli.la')) return { status: 302,
      headers: { get: (h) => h === 'location' ? o.destinoRedirect : null },
      text: async () => '', url };
    return { ok: true, status: 200, headers: { get: () => null },
      json: async () => ({}), text: async () => '', url };
  };
  fetchFn.contagem = contagem;
  return fetchFn;
}
const OPCOES = (registro, fetchFn) => ({ etiqueta: 'tag-babi',
  cookie: 'ssid=x; _csrf=y', usuario: 'lucas-barbara',
  registroOpcoes: registro, fetchFn });
async function buscarKw(registro, fetchFn) {
  ml.__limparCacheMlParaTeste();
  return ml.buscarProdutosMercadoLivre('garrafa', 5,
    OPCOES(registro, fetchFn), fetchFn);
}
async function capturarLogs(fn) {
  const linhas = [];
  const original = console.log;
  console.log = (...args) => { linhas.push(args.join(' ')); };
  try { return { resultado: await fn(), linhas }; }
  finally { console.log = original; }
}

test('keyword social com item exato observado comprova (central)', async () => {
  const registro = novoRegistro();
  const fetchFn = fetchKw({ destinoRedirect:
    'https://www.mercadolivre.com.br/social/tag-babi?matt_word=tag-babi&wid=' + ITEM });
  const { resultado: lista, linhas } = await capturarLogs(
    () => buscarKw(registro, fetchFn));
  const p = lista[0];
  assert.equal(p.titularidadeComprovada, true, JSON.stringify(p));
  assert.equal(p.diagnosticoTitularidadeDetalhe[0].codigo,
    'redirect_regenerado_confere');
  assert.equal(p.diagnosticoTitularidadeDetalhe[0].redirectDestinoTipo, 'social');
  const agregado = linhas.find((l) => l.includes('[ml-keyword-titularidade]'));
  assert.ok(agregado, 'log agregado sanitizado: ' + linhas.join(' | '));
  assert.ok(agregado.includes('codigos=redirect_regenerado_confere:1'), agregado);
  assert.ok(agregado.includes('destinos=social:1'), agregado);
  assert.ok(agregado.includes('registroCodigos='), agregado);
  assert.ok(!agregado.includes('tag-babi'), 'log sem etiqueta: ' + agregado);
  assert.ok(!agregado.includes('meli.la'), 'log sem link: ' + agregado);
  assert.ok(!agregado.includes('ssid'), 'log sem cookie: ' + agregado);
});

test('keyword verificacao com item+catalogo exatos comprova (central)', async () => {
  const registro = novoRegistro();
  const go = encodeURIComponent('/p/' + CAT + '?pdp_filters=item_id:' + ITEM);
  const fetchFn = fetchKw({ destinoRedirect:
    'https://www.mercadolivre.com.br/gz/account-verification?go=' + go +
    '&wid=' + ITEM });
  const lista = await buscarKw(registro, fetchFn);
  const p = lista[0];
  assert.equal(p.titularidadeComprovada, true, JSON.stringify(p));
  assert.equal(p.diagnosticoTitularidadeDetalhe[0].redirectDestinoTipo,
    'verificacao');
});

test('keyword social sem identidade exata bloqueia', async () => {
  const registro = novoRegistro();
  const fetchFn = fetchKw({ destinoRedirect:
    'https://www.mercadolivre.com.br/social/tag-babi?matt_word=tag-babi' });
  const lista = await buscarKw(registro, fetchFn);
  const p = lista[0];
  assert.equal(p.titularidadeComprovada, false, JSON.stringify(p));
  assert.equal(p.diagnosticoTitularidadeDetalhe[0].codigo,
    'redirect_regenerado_sem_item_exato');
  assert.equal(p.diagnosticoTitularidadeDetalhe[0].origemAtestada, false);
});

test('keyword social item divergente bloqueia', async () => {
  const registro = novoRegistro();
  const fetchFn = fetchKw({ destinoRedirect:
    'https://www.mercadolivre.com.br/social/tag-babi?wid=MLB99999999' });
  const lista = await buscarKw(registro, fetchFn);
  assert.equal(lista[0].titularidadeComprovada, false, JSON.stringify(lista[0]));
});

test('keyword catalogo divergente no redirect bloqueia', async () => {
  const registro = novoRegistro();
  const fetchFn = fetchKw({ destinoRedirect:
    'https://www.mercadolivre.com.br/garrafa/p/MLB33333333' +
    '?pdp_filters=item_id:' + ITEM });
  const lista = await buscarKw(registro, fetchFn);
  assert.equal(lista[0].titularidadeComprovada, false, JSON.stringify(lista[0]));
});

test('evidencia duravel so-catalogo fortalece para item exato', async () => {
  const registro = novoRegistro();
  // Registro previo: mesmo usuario/etiqueta/link/catalogo, evidencia
  // so-catalogo (createLink declarou so o catalogo).
  await envioSeguro.registrarLinkGeradoServidor({
    link: 'https://meli.la/abc123', usuario: 'lucas-barbara',
    marketplace: 'mercadolivre', itemId: null, catalogoId: CAT,
    etiqueta: 'tag-babi',
    evidencia: { usuario: 'lucas-barbara', etiqueta: 'tag-babi',
      itemId: null, catalogoId: CAT, linkGerado: 'https://meli.la/abc123',
      alvoPedido: PERMALINK_CAT,
      origemVerificada: 'createLink_origem_declarada',
      credencialHash: envioSeguro.hashCredencialMl(
        'tag-babi', 'ssid=sessao; _csrf=csrf'),
      verificadoEm: new Date().toISOString(), versaoCodigo: 'os001d-cto02' },
    fonte: 'createLink-conta-autenticada' }, registro);
  const fetchFn = fetchKw({ destinoRedirect:
    'https://produto.mercadolivre.com.br/MLB-22222222-garrafa-_JM' });
  const lista = await buscarKw(registro, fetchFn);
  const p = lista[0];
  assert.equal(p.titularidadeComprovada, true, JSON.stringify(p));
  const reg = await registroOperacional.buscarLink(
    'https://meli.la/abc123', registro);
  assert.equal(reg.evidencia.itemId, ITEM, 'evidencia fortalecida');
  assert.equal(reg.evidencia.catalogoId, CAT);
  assert.equal(reg.evidencia.usuario, 'lucas-barbara');
  assert.equal(reg.evidencia.etiqueta, 'tag-babi');
  assert.equal(reg.evidencia.linkGerado, 'https://meli.la/abc123');
});

test('evidencia duravel nao rebaixa nem troca de item', async () => {
  const registro = novoRegistro();
  const evidenciaItem = { usuario: 'lucas-barbara', etiqueta: 'tag-babi',
    itemId: ITEM, catalogoId: CAT, linkGerado: 'https://meli.la/abc123',
    alvoPedido: PERMALINK_CAT + '?pdp_filters=item_id:' + ITEM,
    origemVerificada: 'redirect_regenerado_confere',
    credencialHash: envioSeguro.hashCredencialMl(
      'tag-babi', 'ssid=sessao; _csrf=csrf'),
    verificadoEm: new Date().toISOString(), versaoCodigo: 'os001d-cto02' };
  await envioSeguro.registrarLinkGeradoServidor({
    link: 'https://meli.la/abc123', usuario: 'lucas-barbara',
    marketplace: 'mercadolivre', itemId: ITEM, catalogoId: CAT,
    etiqueta: 'tag-babi', evidencia: evidenciaItem,
    fonte: 'createLink-conta-autenticada' }, registro);
  // Rebaixar: nova evidencia so-catalogo nao apaga o item provado.
  await envioSeguro.registrarLinkGeradoServidor({
    link: 'https://meli.la/abc123', usuario: 'lucas-barbara',
    marketplace: 'mercadolivre', itemId: null, catalogoId: CAT,
    etiqueta: 'tag-babi',
    evidencia: { ...evidenciaItem, itemId: null,
      origemVerificada: 'createLink_origem_declarada' },
    fonte: 'createLink-conta-autenticada' }, registro);
  let reg = await registroOperacional.buscarLink(
    'https://meli.la/abc123', registro);
  assert.equal(reg.evidencia.itemId, ITEM, 'sem rebaixar');
  // Trocar: item divergente no mesmo catalogo/link e conflito.
  await assert.rejects(
    envioSeguro.registrarLinkGeradoServidor({
      link: 'https://meli.la/abc123', usuario: 'lucas-barbara',
      marketplace: 'mercadolivre', itemId: 'MLB99999999', catalogoId: CAT,
      etiqueta: 'tag-babi',
      evidencia: { ...evidenciaItem, itemId: 'MLB99999999' },
      fonte: 'createLink-conta-autenticada' }, registro),
    (e) => e.codigo === 'conflito_titularidade_link');
  reg = await registroOperacional.buscarLink(
    'https://meli.la/abc123', registro);
  assert.equal(reg.evidencia.itemId, ITEM, 'sem trocar');
});

test('parser item_id numerico no card e no redirect', async () => {
  const registro = novoRegistro();
  const fetchFn = fetchKw({
    cards: [{ title: { text: 'Garrafa Termica Exemplo 1L' },
      current_price: { value: 50 }, permalink: PERMALINK_CAT,
      item_id: 22222222,
      pictures: [{ url: 'https://http2.mlstatic.com/x.jpg' }] }],
    destinoRedirect:
      'https://www.mercadolivre.com.br/garrafa/p/' + CAT +
      '?item_id=22222222' });
  const lista = await buscarKw(registro, fetchFn);
  const p = lista[0];
  assert.equal(p.itemId, ITEM, JSON.stringify(p));
  assert.equal(p.titularidadeComprovada, true, JSON.stringify(p));
});

test('parser item_id numerico na resposta do createLink', async () => {
  const registro = novoRegistro();
  const criar = ml.__criarLinksAfiliadosMlParaTeste;
  const opcoes = (diag) => ({ usuario: 'lucas-barbara', etiqueta: 'tag-babi',
    cookie: 'ssid=x; _csrf=y',
    identidadesEsperadasPorUrl: { [PERMALINK_CAT]:
      { itemId: ITEM, catalogoId: CAT } },
    diagnosticoTitularidade: diag, registroOpcoes: registro });
  const fetchDivergente = async () => ({ ok: true, status: 200,
    headers: { get: () => null },
    json: async () => ({ urls: [{ url: PERMALINK_CAT +
      '?pdp_filters=item_id:' + ITEM,
      short_url: 'https://meli.la/div123', item_id: 99999999 }] }) });
  const diag1 = [];
  ml.__limparCacheMlParaTeste();
  const mapaDiv = await criar([PERMALINK_CAT], opcoes(diag1), fetchDivergente);
  assert.deepEqual(mapaDiv, {}, 'item_id numerico divergente bloqueia');
  assert.ok(diag1.some((d) => d.codigo === 'createLink_item_divergente'),
    JSON.stringify(diag1));
  const fetchExato = async () => ({ ok: true, status: 200,
    headers: { get: () => null },
    json: async () => ({ urls: [{ url: PERMALINK_CAT +
      '?pdp_filters=item_id:' + ITEM,
      short_url: 'https://meli.la/exa123', item_id: 22222222 }] }) });
  const diag2 = [];
  ml.__limparCacheMlParaTeste();
  const mapaExato = await criar([PERMALINK_CAT], opcoes(diag2), fetchExato);
  assert.equal(mapaExato[PERMALINK_CAT], 'https://meli.la/exa123');
  assert.ok(diag2.some((d) => d.origemAtestada === true),
    JSON.stringify(diag2));
});

test('keyword nao repete createLink apos recusa de auth', async () => {
  const registro = novoRegistro();
  const card2 = { title: { text: 'Panela Exemplo Antiaderente 24cm' },
    current_price: { value: 80 },
    permalink: 'https://www.mercadolivre.com.br/panela/p/MLB44444444',
    item_id: 'MLB55555555',
    pictures: [{ url: 'https://http2.mlstatic.com/y.jpg' }] };
  const fetchFn = fetchKw({ createLinkStatus: 403,
    cards: [undefined, card2].map((c, i) => c || {
      title: { text: 'Garrafa Termica Exemplo 1L' },
      current_price: { value: 50 }, permalink: PERMALINK_CAT,
      item_id: ITEM, pictures: [{ url: 'https://http2.mlstatic.com/x.jpg' }] }),
    destinoRedirect: 'https://produto.mercadolivre.com.br/MLB-22222222-x-_JM' });
  const lista = await buscarKw(registro, fetchFn);
  assert.equal(fetchFn.contagem.createLink, 1,
    'uma chamada em lote, sem repeticao individual apos 403');
  assert.ok(lista.every((p) => p.titularidadeComprovada !== true));
});

test('keyword sem curto diagnostica sem repetir createLink', async () => {
  const registro = novoRegistro();
  const fetchFn = fetchKw({ createLinkUrls: [],
    destinoRedirect: 'https://produto.mercadolivre.com.br/MLB-22222222-x-_JM' });
  const lista = await buscarKw(registro, fetchFn);
  const p = lista[0];
  assert.equal(fetchFn.contagem.createLink, 1);
  assert.equal(p.titularidadeComprovada, false, JSON.stringify(p));
  assert.equal(p.diagnosticoTitularidadeDetalhe[0].codigo,
    'createLink_sem_curto', JSON.stringify(p.diagnosticoTitularidadeDetalhe));
});

test('keyword registro falhou expoe registroCodigo sanitizado', async () => {
  const registro = novoRegistro();
  await registroOperacional.salvarLink({
    link: 'https://meli.la/abc123', usuario: 'outra-conta',
    marketplace: 'mercadolivre', itemId: ITEM, catalogoId: CAT,
    etiqueta: 'outra-tag', evidencia: null,
    comprovacao: 'sem_comprovacao', fonte: 'teste',
    geradoEm: new Date().toISOString() }, registro);
  const fetchFn = fetchKw({ destinoRedirect:
    'https://produto.mercadolivre.com.br/MLB-22222222-garrafa-_JM' });
  const { resultado: lista, linhas } = await capturarLogs(
    () => buscarKw(registro, fetchFn));
  const p = lista[0];
  assert.equal(p.titularidadeComprovada, false, JSON.stringify(p));
  assert.equal(p.diagnosticoTitularidadeDetalhe[0].codigo,
    'redirect_confere_registro_falhou');
  assert.equal(p.diagnosticoTitularidadeDetalhe[0].registroCodigo,
    'conflito_titularidade_link',
    JSON.stringify(p.diagnosticoTitularidadeDetalhe));
  const agregado = linhas.find((l) => l.includes('[ml-keyword-titularidade]'));
  assert.ok(agregado &&
    agregado.includes('registroCodigos=conflito_titularidade_link:1'),
    'agregado com registroCodigo: ' + linhas.join(' | '));
});

test('fallback de schema do registro loga sanitizado', async () => {
  const chamadas = [];
  const fetchFake = async (url, init) => {
    const metodo = (init && init.method) || 'GET';
    chamadas.push(metodo);
    if (metodo === 'GET') return { ok: true, status: 200,
      text: async () => '[]' };
    const corpo = JSON.parse(init.body);
    if ('evidencia_titularidade' in corpo) {
      return { ok: false, status: 400,
        text: async () => '{"message":"column does not exist"}' };
    }
    return { ok: true, status: 201,
      text: async () => JSON.stringify([{ hash: 'h' }]) };
  };
  const opcoes = { env: { SUPABASE_URL: 'https://exemplo.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'chave-ficticia-nao-real' }, fetch: fetchFake };
  const { linhas } = await capturarLogs(() =>
    registroOperacional.salvarLink({
      link: 'https://meli.la/schema1', usuario: 'lucas-barbara',
      marketplace: 'mercadolivre', itemId: ITEM, catalogoId: CAT,
      etiqueta: 'tag-babi', evidencia: { itemId: ITEM },
      comprovacao: 'comprovada', fonte: 'teste',
      geradoEm: new Date().toISOString() }, opcoes));
  const linha = linhas.find((l) => l.includes('schema_fallback'));
  assert.ok(linha, 'log de fallback de schema: ' + linhas.join(' | '));
  assert.ok(linha.includes('schema_fallback=post'), linha);
  assert.ok(!linha.includes('chave-ficticia'), 'log sem segredo: ' + linha);
  assert.ok(!linha.includes('tag-babi'), 'log sem etiqueta: ' + linha);
});
