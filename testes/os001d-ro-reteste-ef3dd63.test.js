'use strict';
// RO-001/RO-002 reteste ef3dd63: Pix oculto na aprovacao e links
// exatos meli.la. Causa raiz do Pix: cookie ML como array virava
// header "ssid,abc,_csrf,xyz", a pagina autenticada falhava, o
// enriquecimento marcava condicaoIndeterminada oculta e a previa
// continuava identica ao Garimpo sem Pix/parcelas.
process.env.REGISTRO_OPERACIONAL_ARQUIVO = require('node:path').join(
  require('node:os').tmpdir(),
  'affiliatesync-registro-ef3dd63-' + process.pid + '.json');
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
const test = require('node:test');
const assert = require('node:assert/strict');
const ml = require('../mercadolivreApi');
const garimpo = require('../garimpoPlataformas');
const motor = require('../precoMotor');
const envioSeguro = require('../envioSeguro');

const COOKIE = 'ssid=abc; _csrf=xyz';
const galaxyHtml = `
<html><head>
<meta property="og:title" content="Celular Samsung Galaxy A17, 128GB, 4GB RAM - Preto | Mercado Livre">
<meta property="og:image" content="https://http2.mlstatic.com/galaxy.jpg">
</head><body>
<div class="ui-pdp-price">
  <span class="andes-money-amount andes-money-amount--previous">
    <span class="andes-money-amount__fraction">1.499</span>
    <span class="andes-money-amount__cents">00</span></span>
  <span class="andes-money-amount">
    <span class="andes-money-amount__fraction">920</span>
    <span class="andes-money-amount__cents">55</span></span>
  <span class="ui-pdp-price__discount">38% OFF</span>
  <p class="ui-pdp-price__subtitles"><span>no Pix</span></p>
  <p class="ui-pdp-price__subtitles"><span>ou R$ 969,00</span></p>
  <p class="ui-pdp-price__subtitles"><span>em 10x de R$ 96,90 sem juros</span></p>
</div>
</body></html>`;

test('A17: cookie header correto, Pix/alternativo/parcelas exibidos e aprovavel', async () => {
  const cookiesVistos = [];
  const fetchFn = async (url, op) => {
    cookiesVistos.push(op.headers.Cookie || null);
    return { status: 200, ok: true,
      url: 'https://www.mercadolivre.com.br/p/MLB12345678?pdp_filters=item_id:MLB1234567890',
      headers: { get: () => null },
      text: async () => galaxyHtml + ' MLB1234567890' };
  };
  // Entrada do Garimpo sem Pix estruturado (Hub nao trouxe): o
  // enriquecimento da pagina e a prova, exibida em tudo.
  const entrada = garimpo.norm({
    titulo: 'Celular Samsung Galaxy A17, 128GB, 4GB RAM - Preto',
    preco: 920.55, precoAntigo: 1499, fonteDe: 'hub-ml-card',
    itemId: 'MLB1234567890', catalogoId: 'MLB12345678',
    imagem: 'https://http2.mlstatic.com/galaxy.jpg',
    linkAfiliado: 'https://meli.la/galaxy-a17'
  }, 'mercadolivre');
  assert.equal(entrada.condicaoPagamento, null);
  assert.doesNotMatch(entrada.rotuloPreco, /Pix/);

  const e = await ml.enriquecerOfertaMl(entrada, { cookie: COOKIE }, fetchFn);
  assert.deepEqual(cookiesVistos, [COOKIE]);
  assert.equal(e.precoSnapshot.condicaoPagamento.tipo, 'pix');
  assert.equal(e.precoSnapshot.condicaoPagamento.fonte, 'pagina-ml');
  assert.equal(e.precoSnapshot.precoAlternativoCentavos, 96900);
  assert.deepEqual(e.precoSnapshot.condicaoPagamento.parcelas,
    { quantidade: 10, valorCentavos: 9690, semJuros: true });
  assert.equal(e.rotuloPreco, 'Por R$ 920,55 (38% OFF) no Pix');
  assert.equal(e.rotuloDe, 'De R$ 1.499,00');
  assert.equal(e.rotuloAlternativo, 'Ou R$ 969,00 em 10x de R$ 96,90 sem juros');
  assert.equal(e.dadosComerciais.condicaoPagamento.tipo, 'pix');
  assert.equal(e.dadosComerciais.rotuloAlternativo, e.rotuloAlternativo);
  assert.match(e.mensagemProposta, /Por \*R\$ 920,55\* \(38% OFF\) no Pix/);
  assert.match(e.mensagemProposta, /Ou R\$ 969,00 em 10x sem juros\./);
  assert.equal(e.dadosComerciais.mensagem, e.mensagemProposta);
  assert.equal(e.erroPreco, null);
  // Aprovacao (sem titularidade aqui) nao bloqueia mais oculto.
  const aprovada = envioSeguro.aprovarOferta(
    Object.assign({}, e, { marketplace: 'mercadolivre' }), 'lucas-barbara');
  assert.equal(aprovada.mensagemAprovada, e.mensagemProposta);
});

test('A17 azul/preto: De/Por do Garimpo preservados, sem inventar Pix', () => {
  for (const [de, por] of [[1987, 1317.65], [1499, 920.55]]) {
    const n = garimpo.norm({
      titulo: 'Galaxy A17', preco: por, precoAntigo: de,
      fonteDe: 'hub-ml-card', itemId: 'MLB1234567890',
      imagem: 'https://x/foto.jpg', linkAfiliado: 'https://meli.la/a17'
    }, 'mercadolivre');
    assert.equal(n.precoSnapshot.precoOriginalCentavos, de * 100);
    assert.equal(n.precoSnapshot.precoCentavos, Math.round(por * 100));
    assert.equal(n.condicaoPagamento, null);
    assert.equal(n.selecionavel, true);
    assert.equal(n.motivoBloqueio, null);
  }
});

test('condicionado sem prova nao nasce oculto: bloqueio visivel no Garimpo/fila', () => {
  const n = garimpo.norm({
    titulo: 'Fone AIWA AWS-EB-05-B', preco: 165, precoAntigo: 299,
    fonteDe: 'hub-ml-card', itemId: 'MLB1111111111',
    imagem: 'https://x/foto.jpg', linkAfiliado: 'https://meli.la/aiwa',
    condicaoIndeterminada: true, enriquecimentoErro: 'preco_nao_encontrado'
  }, 'mercadolivre');
  assert.equal(n.selecionavel, false);
  assert.match(n.motivoBloqueio, /preço condicionado sem condição comprovada/);
  assert.equal(n.erroPreco, 'condicao_pagamento_indeterminada');
  assert.equal(n.dadosComerciais.erroPreco, 'condicao_pagamento_indeterminada');
  assert.equal(n.dadosComerciais.condicaoIndeterminada, true);
  // Sem indicacao de condicionado, nada de flag oculta.
  const limpa = garimpo.norm({
    titulo: 'Fone AIWA AWS-EB-05-B', preco: 165,
    itemId: 'MLB1111111111', imagem: 'https://x/foto.jpg',
    linkAfiliado: 'https://meli.la/aiwa'
  }, 'mercadolivre');
  assert.equal(limpa.condicaoIndeterminada, false);
  assert.equal(limpa.erroPreco, null);
  assert.equal(limpa.selecionavel, true);
});

test('polycard: subtitle Pix, alternativo sem centavos, catalogo x item', () => {
  const dados = { polycard_client_model: { polycards: [{
    metadata: { product_id: 'MLB15458887' },
    components: [
      { type: 'title', title: { text: 'Samsung Galaxy A17 5G Preto' } },
      { type: 'price', price: { current_price: { value: 920.55 },
        original_price: { value: 1499 } },
        installments: { quantity: 10, amount: { value: 96.9 },
          interest_free: true } },
      { type: 'subtitle', subtitle: { text: 'no Pix' } },
      { type: 'subtitle', subtitle: { text: 'ou R$ 969 em 10x de R$ 96,90 sem juros' } },
      { type: 'picture', pictures: [{ id: '123-MLB456_1' }] },
      { type: 'link',
        target: '/p/MLB15458887?pdp_filters=item_id:MLB3855497273&wid=MLB3855497273' }
    ] }] } };
  const [p] = ml.extrairPolycardsMl(dados, 'tag', 5);
  assert.equal(p.catalogoId, 'MLB15458887');
  assert.equal(p.itemId, 'MLB3855497273');
  assert.equal(p.condicaoPagamento.tipo, 'pix');
  assert.equal(p.condicaoPagamento.fonte, 'hub-ml-card');
  assert.equal(p.precoAlternativo, 969);
  assert.deepEqual(p.parcelas, { quantidade: 10, valor: 96.9, semJuros: true });
  const n = garimpo.norm(Object.assign({}, p,
    { linkAfiliado: 'https://meli.la/galaxy' }), 'mercadolivre');
  assert.equal(n.itemId, 'MLB3855497273');
  assert.equal(n.rotuloPreco, 'Por R$ 920,55 (38% OFF) no Pix');
  assert.equal(n.rotuloAlternativo, 'Ou R$ 969,00 em 10x de R$ 96,90 sem juros');
  assert.equal(n.selecionavel, true);
});

// Mock fiel do redirect meli.la -> social -> account-verification
// (go= destino) -> /p/CATALOGO?pdp_filters=item_id:ITEM, pagina
// autenticada com bloco de preco, Hub vazio, API item 403 e
// createLink da conta.
function fetchLinkExato({ catalogo, item, titulo, criarOk = true, chamadas }) {
  const destino = 'https://www.mercadolivre.com.br/p/' + catalogo +
    '?pdp_filters=item_id%3A' + item;
  const html = galaxyHtml.replace(/Galaxy A17[^<]*/g, titulo) + ' ' + item;
  const resp = (status, url, body, location) => ({
    status, ok: status >= 200 && status < 300, url,
    headers: { get: (h) => (h === 'location' ? location || null : null) },
    text: async () => body || '',
    json: async () => { try { return JSON.parse(body || '{}'); } catch (e) { return {}; } }
  });
  return async (url, op) => {
    op = op || {};
    const u = String(url);
    chamadas.push({ url: u, metodo: op.method || 'GET',
      redirect: op.redirect || 'follow',
      cookie: (op.headers && (op.headers.Cookie || op.headers.cookie)) || null });
    if (u.includes('/affiliate-program/api/v2/affiliates/createLink')) {
      const body = JSON.parse(op.body);
      return resp(200, u, JSON.stringify({ urls: criarOk
        ? body.urls.map((origem) => ({ url: origem,
            short_url: 'https://meli.la/gerado-' + item.slice(-4) }))
        : [] }));
    }
    if (u.includes('/affiliate-program/api/hub/search')) {
      return resp(200, u, JSON.stringify(
        { polycard_client_model: { polycards: [] } }));
    }
    if (u.includes('api.mercadolibre.com/items/')) {
      return resp(403, u, '{}');
    }
    if (u.includes('api.mercadolibre.com/products/')) {
      return resp(200, u, JSON.stringify({ id: catalogo, name: titulo,
        pictures: [{ url: 'https://http2.mlstatic.com/foto.jpg' }] }));
    }
    if (op.redirect === 'manual') {
      if (u.includes('meli.la/')) {
        return resp(302, u, '',
          'https://www.mercadolivre.com.br/social/conta-teste?matt_word=tag');
      }
      if (u.includes('/social/')) {
        return resp(302, u, '',
          'https://www.mercadolivre.com.br/account-verification?go=' +
          encodeURIComponent(destino));
      }
      if (u.includes('account-verification')) return resp(302, u, '', destino);
      return resp(200, destino, html);
    }
    return resp(200, destino, html);
  };
}

for (const [codigo, catalogo, item] of [
  ['23SSafv', 'MLB15458887', 'MLB3855497273'],
  ['2KyBSeH', 'MLB29736240', 'MLB5523722395']
]) {
  test('link exato meli.la/' + codigo + ': produto exato + titularidade regenerada', async () => {
    const chamadas = [];
    const titulo = 'Produto Exato ' + codigo;
    const r = await ml.produtoPorLinkMl('https://meli.la/' + codigo, {
      etiqueta: 'tag-teste', cookie: COOKIE, usuario: 'lucas-barbara',
      oauthUsuario: 'lucas-barbara',
      fetch: fetchLinkExato({ catalogo, item, titulo, chamadas })
    });
    const p = r.produto;
    assert.equal(p.itemId, item);
    assert.equal(p.catalogoId, catalogo);
    assert.equal(p.titularidadeComprovada, true, JSON.stringify(p.diagnosticoTitularidadeDetalhe||p.diagnosticoTitularidade));
    assert.match(p.linkAfiliado, /^https:\/\/meli\.la\/gerado-/);
    assert.notEqual(p.linkAfiliado, 'https://meli.la/' + codigo);
    // Cookie sempre no formato header, nunca "ssid,abc".
    for (const c of chamadas) {
      if (c.cookie) assert.equal(c.cookie, COOKIE);
    }
    const n = garimpo.norm(p, 'mercadolivre');
    assert.equal(n.selecionavel, true, n.motivoBloqueio || '');
    assert.equal(n.itemId, item);
    assert.equal(
      await envioSeguro.titularidadeLinkDuravel(
        p.linkAfiliado, 'lucas-barbara', 'mercadolivre',
        { itemId: item, catalogoId: catalogo },
        { etiqueta: 'tag-teste',
          credencialHash: envioSeguro.hashCredencialMl(
            'tag-teste', COOKIE) }), true);
  });
}

test('link exato sem createLink: produto visivel, nao selecionavel, motivo verdadeiro', async () => {
  const chamadas = [];
  const r = await ml.produtoPorLinkMl('https://meli.la/23SSafv', {
    etiqueta: 'tag-outra-conta', cookie: COOKIE, usuario: 'outra-conta',
    oauthUsuario: 'outra-conta',
    fetch: fetchLinkExato({ catalogo: 'MLB15458887',
      item: 'MLB3855497273', titulo: 'Produto Exato 23SSafv',
      criarOk: false, chamadas })
  });
  assert.equal(r.produto.itemId, 'MLB3855497273');
  assert.equal(r.produto.titularidadeComprovada, false);
  assert.match(r.produto.motivoTitularidade, /Titularidade do link não comprovada/);
  const n = garimpo.norm(r.produto, 'mercadolivre');
  assert.equal(n.selecionavel, false);
  assert.match(n.motivoBloqueio, /Titularidade do link não comprovada/);
});

test('redirect externo: hop bloqueado, cookie nao vai ao destino', async () => {
  const chamadas = [];
  const fetchFn = async (url, op) => {
    chamadas.push({ url: String(url),
      cookie: (op.headers && op.headers.Cookie) || null });
    return { status: 302, ok: false, url: String(url),
      headers: { get: () => 'https://evil.example/roubar' },
      text: async () => '', json: async () => ({}) };
  };
  await assert.rejects(
    ml.produtoPorLinkMl('https://meli.la/23SSafv',
      { etiqueta: 'tag', cookie: COOKIE, fetch: fetchFn }),
    (e) => e.codigo === 'url_nao_autorizada');
  assert.equal(chamadas.length, 1);
  assert.equal(chamadas[0].url, 'https://meli.la/23SSafv');
});

test('createLink catalogo+item registra item exato, nao o catalogo', async () => {
  const origem = 'https://www.mercadolivre.com.br/p/MLB29736240' +
    '?pdp_filters=item_id:MLB5523722395&wid=MLB5523722395';
  const fetchFn = async (url, op) => {
    const body = JSON.parse(op.body);
    return { status: 200, ok: true,
      json: async () => ({ urls: body.urls.map((u) => (
        { url: u, short_url: 'https://meli.la/gerado-catalogo-item' })) }) };
  };
  const mapa = await ml.__criarLinksAfiliadosMlParaTeste([origem],
    { etiqueta: 'tag-teste', cookie: COOKIE, usuario: 'lucas-barbara' },
    fetchFn);
  assert.equal(mapa[origem], 'https://meli.la/gerado-catalogo-item');
  const reg = await require('../registroOperacional')
    .buscarLink('https://meli.la/gerado-catalogo-item');
  assert.equal(reg.itemId, 'MLB5523722395');
  assert.equal(motor.normalizarOferta({
    titulo: 'X', preco: 10, marketplace: 'mercadolivre',
    itemId: 'MLB5523722395', linkAfiliado: mapa[origem]
  }).erroPreco, null);
});

test('Motorola Edge 60 Fusion: De 329900 centavos em todas as etapas, sem Pix inventado', () => {
  // Contrato HTTP -> card: marketplace entrega reais (numero, texto
  // pt-BR ou fraction/cents); snapshot/dadosComerciais/*Centavos
  // sao centavos; rotuloDe/mensagem nascem do mesmo snapshot.
  const variantes = [
    { current_price: { value: 1799.10 }, original_price: { value: 3299 } },
    { current_price: { value: '1.799,10' }, original_price: { value: '3.299,00' } },
    { current_price: { fraction: 1799, cents: 10 },
      original_price: { fraction: 3299, cents: 0 } },
    { current_price: { value: 1799.10 }, previous_price: '3.299' }
  ];
  for (const price of variantes) {
    const dados = { polycard_client_model: { polycards: [{
      metadata: { product_id: 'MLB12345678' },
      components: [
        { type: 'title', title: { text: 'Motorola Edge 60 Fusion 256GB' } },
        { type: 'price', price },
        { type: 'picture', pictures: [{ id: '1-MLB2_1' }] },
        { type: 'link',
          target: '/p/MLB12345678?pdp_filters=item_id:MLB1234567890' }
      ] }] } };
    const [p] = ml.extrairPolycardsMl(dados, 'tag', 5);
    assert.equal(p.preco, 1799.10);
    assert.equal(p.precoAntigo, 3299);
    const n = garimpo.norm({ ...p, linkAfiliado: 'https://meli.la/moto' },
      'mercadolivre');
    assert.equal(n.precoCentavos, 179910);
    assert.equal(n.precoOriginalCentavos, 329900);
    assert.equal(n.dadosComerciais.precoOriginalCentavos, 329900);
    assert.equal(n.precoSnapshot.precoOriginalCentavos, 329900);
    assert.equal(n.rotuloDe, 'De R$ 3.299,00');
    assert.equal(n.dadosComerciais.rotuloDe, 'De R$ 3.299,00');
    assert.equal(n.rotuloPreco, 'Por R$ 1.799,10 (45% OFF)');
    // Sem condicao comprovada: nada de Pix/alternativo/parcelas.
    assert.equal(n.rotuloAlternativo, null);
    assert.equal(n.condicaoPagamento, null);
    assert.match(n.mensagemPronta, /~De R\$ 3\.299,00~/);
    assert.match(n.mensagemPronta, /Por \*R\$ 1\.799,10\* \(45% OFF\)/);
    assert.doesNotMatch(n.mensagemPronta, /Pix|Ou R\$/);
    assert.equal(n.selecionavel, true);
  }
  // Card (Garimpo/Gerador/Lotes usam precoInfo): string velha
  // divergente "De R$ 32,99" nunca vence os 329900 centavos.
  const vm = require('node:vm');
  const fs = require('node:fs');
  const path = require('node:path');
  const armazenamento = new Map();
  const contexto = {
    console, setTimeout, clearTimeout,
    localStorage: {
      getItem: (k) => armazenamento.get(k) || null,
      setItem: (k, v) => armazenamento.set(k, String(v)),
      removeItem: (k) => armazenamento.delete(k)
    },
    document: {
      documentElement: { dataset: {}, style: { setProperty() {} } },
      addEventListener() {}, getElementById: () => null,
      querySelector: () => null, querySelectorAll: () => []
    },
    location: { hash: '', pathname: '/', search: '' },
    history: { replaceState() {} },
    navigator: {}, addEventListener() {},
    fetch: () => Promise.reject(new Error('sem rede'))
  };
  contexto.window = contexto;
  vm.createContext(contexto);
  vm.runInContext(fs.readFileSync(
    path.join(__dirname, '..', 'public/js/app/core.js'), 'utf8'), contexto);
  const precoInfo = contexto.window.AffiliateSyncApp.precoInfo;
  const info = precoInfo({
    rotuloDe: 'De R$ 32,99', rotuloPreco: 'Por R$ 17,99',
    dadosComerciais: { rotuloDe: 'De R$ 32,99' },
    precoSnapshot: { precoCentavos: 179910, precoOriginalCentavos: 329900,
      percentualOff: 45, tipoPreco: 'por', condicaoPagamento: null,
      precoAlternativoCentavos: null }
  });
  assert.equal(info.deCentavos, 329900);
  assert.equal(info.rotuloDe, 'De R$ 3.299,00');
  assert.equal(info.rotulo, 'Por R$ 1.799,10 (45% OFF)');
  assert.equal(info.rotuloAlternativo, '');
  assert.equal(info.pix, false);
  // Snapshot velho com reais no campo de centavos: sem De falso.
  assert.equal(motor.rotulosSnapshot(
    { precoCentavos: 179910, precoOriginalCentavos: 3299 }).rotuloDe, null);
  const errado = garimpo.norm({
    titulo: 'Motorola Edge 60 Fusion 256GB', preco: 1799.10,
    precoOriginalCentavos: 3299, fonteDe: 'hub-ml-card',
    itemId: 'MLB1234567890', imagem: 'https://x/foto.jpg',
    linkAfiliado: 'https://meli.la/moto'
  }, 'mercadolivre');
  assert.equal(errado.rotuloDe, null);
  assert.equal(errado.selecionavel, false);
  assert.match(errado.motivoBloqueio, /De menor que o Por/);
});
