'use strict';
/* Shopee links gerados pousando em error_page: causa reproduzida com
   mocks — generateShortLink recebia link curto de afiliado/offerLink,
   finalUrl rastreado de outra conta ou wrapper, e o longLink
   retornado (error_page/outro anuncio) era aceito e registrado sem
   conferencia. Correcao fail-closed, sem flexibilizar identidade:
   origem canonica limpa do anuncio exato, curto sem identidade
   bloqueado sem chamar a Shopee, longLink conferido antes de
   devolver/registrar, resolver so aproveita next exato allowlist. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const envioSeguro = require('../envioSeguro');
const shopeeApi = require('../shopeeApi');
const CRED = { appId: 'app-teste', secret: 'segredo-teste' };
const CANONICA = 'https://shopee.com.br/product/111/222';

function comFetch(respostas, fn) {
  const antes = global.fetch;
  const queries = [];
  let i = 0;
  global.fetch = async (url, init) => {
    if (!init || !init.body) {
      // Destino real do curto gerado: pousa no anuncio exato.
      return { status: 302, ok: false,
        headers: { get: (n) => n.toLowerCase() === 'location'
          ? 'https://shopee.com.br/produto-i.111.222' : null },
        text: async () => '' };
    }
    queries.push(JSON.parse(init.body).query);
    const corpo = respostas[Math.min(i++, respostas.length - 1)];
    return { status: 200, ok: true, json: async () => corpo };
  };
  return Promise.resolve().then(() => fn(queries))
    .finally(() => { global.fetch = antes; });
}
const linkOk = (shortLink, longLink) => ({
  data: { generateShortLink: { shortLink, longLink } }
});

test('origemGeracaoShopee: canonica limpa, curto/rastreio/wrapper fora', () => {
  const casos = [
    'https://shopee.com.br/produto-i.111.222?utm_source=an_999&uls_trackid=x&sp_atk=y',
    'https://www.shopee.com.br/universal-link/product/111/222?x=1',
    'https://shopee.com.br/opaanlp/111/222',
    'https://shopee.com.br/product/111/222',
    'https://s.shopee.com.br/an_redir?origin_link=' +
      encodeURIComponent('https://shopee.com.br/produto-i.111.222') +
      '&affiliate_id=999&sub_id=a-b'
  ];
  for (const origem of casos) {
    const r = envioSeguro.origemGeracaoShopee(origem);
    assert.equal(r.ok, true, origem);
    // Slug longo exato preservado limpo; wrapper/canonica canonizam.
    assert.equal(r.url, origem.includes('-i.111.222') &&
      !origem.includes('an_redir')
      ? 'https://shopee.com.br/produto-i.111.222' : CANONICA, origem);
    assert.deepEqual(r.identidade, { shopId: '111', itemId: '222' });
  }
  // Curto sem identidade desembrulhavel: encurtar de novo = error_page.
  for (const curto of ['https://s.shopee.com.br/AbC123',
      'https://br.shp.ee/AbC123', 'https://shp.ee/AbC123']) {
    assert.deepEqual(envioSeguro.origemGeracaoShopee(curto),
      { ok: false, motivo: 'origem_curta_sem_identidade' }, curto);
  }
  assert.equal(envioSeguro.origemGeracaoShopee(
    'https://shopee.com.br/error_page?from=x').motivo, 'origem_error_page');
  assert.equal(envioSeguro.origemGeracaoShopee(
    'https://evil.example/product/111/222').motivo, 'host_nao_autorizado');
  // Identidade esperada divergente bloqueia; igual canoniza.
  assert.equal(envioSeguro.origemGeracaoShopee(
    'https://shopee.com.br/product/999/888',
    { shopId: '111', itemId: '222' }).motivo, 'identidade_divergente');
  assert.equal(envioSeguro.origemGeracaoShopee(
    'https://s.shopee.com.br/AbC123',
    { shopId: '111', itemId: '222' }).url, CANONICA);
  // Pagina generica sem identidade: rastreio removido, resto intacto.
  const pagina = envioSeguro.origemGeracaoShopee(
    'https://shopee.com.br/loja-x?utm_source=an_9&categoria=1#topo');
  assert.equal(pagina.url, 'https://shopee.com.br/loja-x?categoria=1');
  assert.equal(pagina.identidade, null);
});

test('validarLinkGeradoShopee: longLink exato ou bloqueio', () => {
  const id = { shopId: '111', itemId: '222' };
  assert.equal(envioSeguro.validarLinkGeradoShopee(
    'https://s.shopee.com.br/Novo1',
    'https://shopee.com.br/produto-i.111.222?utm_source=an_1', id).ok, true);
  assert.equal(envioSeguro.validarLinkGeradoShopee(
    'https://s.shopee.com.br/Novo1',
    'https://s.shopee.com.br/an_redir?origin_link=' +
      encodeURIComponent(CANONICA) + '&affiliate_id=1', id).ok, true);
  assert.equal(envioSeguro.validarLinkGeradoShopee(
    'https://s.shopee.com.br/Novo1',
    'https://shopee.com.br/error_page?from=an_redir', id).motivo,
    'longlink_error_page');
  assert.equal(envioSeguro.validarLinkGeradoShopee(
    'https://s.shopee.com.br/Novo1',
    'https://shopee.com.br/outro-i.999.888', id).motivo,
    'longlink_identidade_divergente');
  assert.equal(envioSeguro.validarLinkGeradoShopee(
    'https://s.shopee.com.br/Novo1',
    'https://shopee.com.br/pagina-sem-identidade', id).motivo,
    'longlink_identidade_divergente');
  assert.equal(envioSeguro.validarLinkGeradoShopee(
    'https://evil.example/Novo1', CANONICA, id).motivo,
    'shortlink_host_invalido');
  // Sem identidade esperada (pagina generica) continua aceito.
  assert.equal(envioSeguro.validarLinkGeradoShopee(
    'https://s.shopee.com.br/teste',
    'https://shopee.com.br/produto-teste', null).ok, true);
});

test('gerarLinkCurtoShopee: mutation so com origem slug exata limpa', async () => {
  await comFetch([linkOk('https://s.shopee.com.br/Novo1',
    'https://shopee.com.br/produto-i.111.222?utm_source=an_1')], async (queries) => {
    const r = await shopeeApi.gerarLinkCurtoShopee(
      'https://shopee.com.br/produto-i.111.222?utm_source=an_999&uls_trackid=x',
      ['affiliatesync', 'whatsapp'], CRED);
    assert.equal(r.dados.shortLink, 'https://s.shopee.com.br/Novo1');
    assert.equal(r.origem, 'https://shopee.com.br/produto-i.111.222');
    assert.ok(queries[0].includes(
      JSON.stringify('https://shopee.com.br/produto-i.111.222')), queries[0]);
    assert.ok(!queries[0].includes('an_999'));
    assert.ok(!queries[0].includes('uls_trackid'));
  });
});

test('gerarLinkCurtoShopee: curto sem identidade bloqueia sem chamar Shopee', async () => {
  await comFetch([linkOk('https://s.shopee.com.br/Novo1', CANONICA)],
    async (queries) => {
      await assert.rejects(
        () => shopeeApi.gerarLinkCurtoShopee(
          'https://s.shopee.com.br/OfferLinkDaConta', ['affiliatesync'], CRED),
        (e) => e.codigo === 'SHOPEE_LINK_INVALIDO' &&
          e.motivo === 'origem_curta_sem_identidade');
      assert.equal(queries.length, 0);
    });
});

test('gerarLinkCurtoShopee: longLink error_page/outro anuncio nao devolve link', async () => {
  await comFetch([linkOk('https://s.shopee.com.br/Novo1',
    'https://shopee.com.br/error_page?from=an_redir')], async () => {
    await assert.rejects(
      () => shopeeApi.gerarLinkCurtoShopee(CANONICA, [], CRED),
      (e) => e.codigo === 'SHOPEE_LINK_INVALIDO' &&
        e.motivo === 'longlink_error_page');
  });
  await comFetch([linkOk('https://s.shopee.com.br/Novo1',
    'https://shopee.com.br/outro-i.999.888')], async () => {
    await assert.rejects(
      () => shopeeApi.gerarLinkCurtoShopee(CANONICA, [], CRED,
        { identidade: { shopId: '111', itemId: '222' } }),
      (e) => e.motivo === 'longlink_identidade_divergente');
  });
});

test('testarCredenciaisShopee: nunca encurta offerLink curto', async () => {
  const busca = { data: { productOfferV2: { nodes: [{
    itemId: 222, shopId: 111,
    offerLink: 'https://s.shopee.com.br/OfferCurto',
    productLink: 'https://shopee.com.br/produto-i.111.222?utm_source=an_9'
  }] } } };
  await comFetch([busca, linkOk('https://s.shopee.com.br/Novo1',
    'https://shopee.com.br/produto-i.111.222')], async (queries) => {
    assert.deepEqual(await shopeeApi.testarCredenciaisShopee(CRED), { ok: true });
    assert.ok(queries[1].includes(
      JSON.stringify('https://shopee.com.br/produto-i.111.222')), queries[1]);
    assert.ok(!queries[1].includes('OfferCurto'));
  });
});

function respRedirect(location) {
  return {
    status: 302, ok: false,
    headers: { get: (n) => (n.toLowerCase() === 'location' ? location : null) },
    text: async () => ''
  };
}

test('resolver: error_page com next exato comprova anuncio, sem titularidade', async () => {
  const r = await envioSeguro.resolverLinkMarketplace(
    'https://br.shp.ee/abc123',
    { usuario: 'lucas-barbara', buscarRegistro: async () => null,
      fetchFn: async () => respRedirect(
        'https://shopee.com.br/error_page?next=' +
        encodeURIComponent(CANONICA)) });
  assert.equal(r.shopId, '111');
  assert.equal(r.itemId, '222');
  assert.equal(r.finalUrl, CANONICA);
  assert.equal(r.titularidadeComprovada, false);
  assert.equal(r.linkAfiliado, null);
  assert.equal(r.fonteIdentidade, 'error-page-next-exato');
});

test('resolver: error_page sem next exato e invalido, nao expirado', async () => {
  for (const destino of [
    'https://shopee.com.br/error_page?from=shortlink',
    'https://shopee.com.br/error_page?next=' +
      encodeURIComponent('https://evil.example/product/111/222')
  ]) {
    await assert.rejects(
      envioSeguro.resolverLinkMarketplace('https://br.shp.ee/abc123',
        { usuario: 'lucas-barbara', buscarRegistro: async () => null,
          fetchFn: async () => respRedirect(destino) }),
      (e) => e.codigo === 'link_shopee_invalido' && e.status === 422 &&
        !/expir/i.test(e.message),
      destino);
  }
});

test('rota encurtar: slug preservado + destino conferido na geracao', () => {
  const server = fs.readFileSync(
    path.join(__dirname, '..', 'server.js'), 'utf8');
  const trecho = server.slice(server.indexOf("app.post('/api/shopee/encurtar'"));
  assert.ok(trecho.includes('registroLinkShopeeConta'));
  assert.ok(trecho.includes('{ identidade, validarDestino: true }'));
  // Registro de titularidade so depois da geracao validada.
  assert.ok(trecho.indexOf('gerarLinkCurtoShopee') <
    trecho.lastIndexOf('registrarLinkGeradoServidor'));
});
