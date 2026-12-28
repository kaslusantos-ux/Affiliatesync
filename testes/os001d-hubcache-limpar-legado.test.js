'use strict';
/* Residuais CTO: hubCache e rotina legada limpar. Mocks, sem rede. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.REGISTRO_OPERACIONAL_ARQUIVO = path.join(os.tmpdir(),
  'registro-hubcache-' + process.pid + '.json');
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
const ml = require('../mercadolivreApi');

const ITEM = 'MLB3855497273';
const CAT = 'MLB15458887';
let seq = 0;
function registroTmp() {
  return { arquivo: path.join(os.tmpdir(),
    'registro-hubcache-' + process.pid + '-' + (++seq) + '.json'), env: {} };
}
function resp(status, json) {
  return { ok: status >= 200 && status < 300, status, url: '',
    headers: { get: () => null },
    json: async () => json, text: async () => '' };
}
function cenarioKeyword(etiqueta, termo) {
  const dados = { polycard_client_model: { polycards: [{
    metadata: { product_id: CAT },
    components: [
      { type: 'title', title: { text: 'Produto HubCache Teste' } },
      { type: 'price', price: { current_price: { value: 100 },
        original_price: { value: 150 } } },
      { type: 'picture', pictures: [{ id: '123-MLB456_1' }] },
      { type: 'link', target: '/p/' + CAT +
        '?pdp_filters=item_id:' + ITEM + '&wid=' + ITEM },
    ] }] } };
  let hubCalls = 0; let createCalls = 0;
  const fetchFn = async (url, init) => {
    const u = String(url);
    if (u.includes('/affiliate-program/api/hub/search')) {
      hubCalls++; return resp(200, dados);
    }
    if (u.includes('createLink')) {
      createCalls++;
      const urls = JSON.parse(init.body).urls;
      return resp(200, { urls: urls.map((x) => ({
        url: x, short_url: 'https://meli.la/HubCacheOk' })) });
    }
    return resp(403, {});
  };
  const opcoes = { etiqueta, cookie: 'ssid=sessao-hub; _csrf=csrf-hub',
    usuario: 'lucas-barbara', oauthUsuario: 'lucas-barbara',
    registroOpcoes: registroTmp(), fetchFn };
  return { termo, opcoes, hubCalls: () => hubCalls,
    createCalls: () => createCalls };
}

test('hubCache: hit sem registro duravel nao devolve titularidade', async () => {
  ml.__limparCacheMlParaTeste();
  const etiqueta = 'tag-hubcache-' + (++seq);
  const c = cenarioKeyword(etiqueta, 'produto hubcache ' + seq);
  const lista1 = await ml.buscarProdutosMercadoLivre(c.termo, 20, c.opcoes);
  assert.equal(lista1[0].titularidadeComprovada, true);
  const hub1 = c.hubCalls(); const create1 = c.createCalls();
  assert.ok(hub1 >= 1 && create1 >= 1);
  // Remove o duravel: o cache do Hub nao pode fabricar a prova.
  fs.rmSync(c.opcoes.registroOpcoes.arquivo, { force: true });
  const lista2 = await ml.buscarProdutosMercadoLivre(c.termo, 20, c.opcoes);
  assert.ok(c.createCalls() > create1,
    'segunda busca sem duravel exige nova verificacao/createLink');
  assert.equal(lista2[0].titularidadeComprovada, true,
    'nova verificacao com origem declarada comprova de novo');
});

test('hubCache: outra conta/etiqueta nao reutiliza resultado', async () => {
  ml.__limparCacheMlParaTeste();
  const c = cenarioKeyword('tag-hubcache-a-' + (++seq),
    'produto hubcache conta ' + seq);
  const lista1 = await ml.buscarProdutosMercadoLivre(c.termo, 20, c.opcoes);
  assert.equal(lista1[0].titularidadeComprovada, true);
  const hub1 = c.hubCalls();
  const lista2 = await ml.buscarProdutosMercadoLivre(c.termo, 20,
    Object.assign({}, c.opcoes, { etiqueta: 'tag-hubcache-b-' + seq,
      cookie: 'ssid=outra-sessao; _csrf=outro',
      registroOpcoes: registroTmp() }));
  assert.ok(c.hubCalls() > hub1, 'troca de etiqueta/sessao e miss');
  assert.equal(lista2[0].titularidadeComprovada, true);
});

test('limpar legado: meli.la sem prova nao marca pronto nem reescreve msg', async () => {
  ml.__limparCacheMlParaTeste();
  // Keyword em que o createLink devolve curto SEM origem declarada:
  // o limpar legado marcava prontoParaEnviar=true e mensagem antiga.
  const dados = { polycard_client_model: { polycards: [{
    metadata: { product_id: CAT },
    components: [
      { type: 'title', title: { text: 'Produto Limpar Legado' } },
      { type: 'price', price: { current_price: { value: 100 },
        original_price: { value: 150 } } },
      { type: 'picture', pictures: [{ id: '123-MLB456_1' }] },
      { type: 'link', target: '/p/' + CAT +
        '?pdp_filters=item_id:' + ITEM + '&wid=' + ITEM },
    ] }] } };
  const fetchFn = async (url) => {
    const u = String(url);
    if (u.includes('/affiliate-program/api/hub/search'))
      return resp(200, dados);
    if (u.includes('createLink'))
      return resp(200, { urls: [{ short_url: 'https://meli.la/SemOrigem' }] });
    return resp(403, {});
  };
  const lista = await ml.buscarProdutosMercadoLivre(
    'produto limpar legado ' + (++seq), 20, {
      etiqueta: 'tag-limpar-' + seq,
      cookie: 'ssid=sessao-limpar; _csrf=csrf-limpar',
      usuario: 'lucas-barbara', oauthUsuario: 'lucas-barbara',
      registroOpcoes: registroTmp(), fetchFn });
  assert.equal(lista.length, 1);
  assert.equal(lista[0].titularidadeComprovada, false);
  assert.notEqual(lista[0].prontoParaEnviar, true,
    'meli.la sem prova nao pode ficar pronto para enviar');
  const msg = String(lista[0].mensagemPreview || '');
  assert.ok(!msg.includes('Por apenas') && !msg.includes('🔥'),
    'mensagem legada nao pode sobrescrever o formato aprovado: ' + msg);
});
