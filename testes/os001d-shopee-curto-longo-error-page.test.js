'use strict';
/* Longo Shopee valido resolve exato, mas curto gerado 5q5Wc9gL8r
   pousava em error_page; curto do garimpo valido era preservado.
   Causa: geracao conferia so o longLink declarado, nao o destino
   real do shortLink, e descartava o slug longo exato trocando pela
   canonica product/shop/item. Reuso do offerLink pendente tambem
   dependia de oferta.offerLink, que a fila nao enviava. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const envioSeguro = require('../envioSeguro');
const shopeeApi = require('../shopeeApi');
const CRED = { appId: 'app-teste', secret: 'segredo-teste' };
const ID = { shopId: '111', itemId: '222' };
const SLUG = 'https://shopee.com.br/produto-exato-i.111.222';
const CANONICA = 'https://shopee.com.br/product/111/222';

function respRedirect(location) {
  return { status: 302, ok: false,
    headers: { get: (n) => n.toLowerCase() === 'location' ? location : null },
    text: async () => '' };
}

test('origem longa exata preserva slug limpo e oferece canonica alternativa', () => {
  const r = envioSeguro.origemGeracaoShopee(
    SLUG + '?utm_source=an_999&uls_trackid=x', ID);
  assert.equal(r.ok, true);
  assert.equal(r.url, SLUG);
  assert.equal(r.alternativa, CANONICA);
  assert.equal(r.forma, 'slug-exato');
  const c = envioSeguro.origemGeracaoShopee(CANONICA, ID);
  assert.equal(c.url, CANONICA);
  assert.equal(c.alternativa, null);
});

test('geracao valida destino real: error_page tenta alternativa, nunca devolve invalido', async () => {
  const antes = global.fetch;
  const origens = [];
  let chamada = 0;
  global.fetch = async (url, init) => {
    if (init && init.body) {
      const query = JSON.parse(init.body).query;
      origens.push(query);
      chamada++;
      const shortLink = chamada === 1
        ? 'https://s.shopee.com.br/5q5Wc9gL8r'
        : 'https://s.shopee.com.br/Valido123';
      return { status: 200, ok: true, json: async () => ({ data: {
        generateShortLink: { shortLink, longLink: SLUG } } }) };
    }
    return String(url).includes('5q5Wc9gL8r')
      ? respRedirect('https://shopee.com.br/error_page?from=shortlink')
      : respRedirect(SLUG);
  };
  try {
    const r = await shopeeApi.gerarLinkCurtoShopee(SLUG, [], CRED,
      { identidade: ID });
    assert.equal(r.dados.shortLink, 'https://s.shopee.com.br/Valido123');
    assert.equal(origens.length, 2);
    assert.ok(origens[0].includes(JSON.stringify(SLUG)), origens[0]);
    assert.ok(origens[1].includes(JSON.stringify(CANONICA)), origens[1]);
  } finally { global.fetch = antes; }
});

test('geracao bloqueia se todos os curtos pousam error_page/divergente', async () => {
  const antes = global.fetch;
  global.fetch = async (url, init) => {
    if (init && init.body) {
      return { status: 200, ok: true, json: async () => ({ data: {
        generateShortLink: {
          shortLink: 'https://s.shopee.com.br/Invalido1', longLink: SLUG } } }) };
    }
    return respRedirect('https://shopee.com.br/error_page?from=shortlink');
  };
  try {
    await assert.rejects(
      () => shopeeApi.gerarLinkCurtoShopee(SLUG, [], CRED, { identidade: ID }),
      (e) => e.codigo === 'SHOPEE_LINK_INVALIDO' &&
        /^destino_curto_/.test(e.motivo || ''));
  } finally { global.fetch = antes; }
});

test('titularidade duravel Shopee exige geracao servidor, pendente nao basta', async () => {
  const buscar = (reg) => async () => reg;
  const base = { usuario: 'lucas-barbara', marketplace: 'shopee',
    itemId: '222', shopId: '111' };
  assert.equal(await envioSeguro.titularidadeLinkDuravel(
    'https://s.shopee.com.br/GarimpoOk', 'lucas-barbara', 'shopee', ID,
    { buscarRegistro: buscar(Object.assign({}, base, {
      comprovacao: 'pendente_conferencia_destino',
      fonte: 'shopee-api-offerLink-conta' })) }), false);
  assert.equal(await envioSeguro.titularidadeLinkDuravel(
    'https://s.shopee.com.br/GarimpoOk', 'lucas-barbara', 'shopee', ID,
    { buscarRegistro: buscar(Object.assign({}, base, {
      comprovacao: 'geracao_servidor',
      fonte: 'generateShortLink-conta-autenticada' })) }), true);
});

test('rota encurtar reutiliza registro pendente da conta apos destino exato e valida gerado', () => {
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const trecho = server.slice(server.indexOf("app.post('/api/shopee/encurtar'"));
  assert.ok(trecho.includes('registroLinkShopeeConta'));
  assert.ok(trecho.includes('validarDestino: true'));
  const operacao = fs.readFileSync(
    path.join(__dirname, '..', 'public/js/app/operacao.js'), 'utf8');
  assert.ok(operacao.includes('offerLink: p.offerLink || null'));
});
