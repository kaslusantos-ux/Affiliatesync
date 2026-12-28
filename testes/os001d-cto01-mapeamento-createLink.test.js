'use strict';
/* CTO-01 (28/12, base 3836b85/dce78c3): mapeamento requisição->resposta
   do createLink. Entrada só pode ser associada a alvo efetivamente
   pedido NAQUELA requisição. Primário vazio + lote de equivalentes
   retornando só curto sem origem associava o curto ao primário
   (faltando[0]), que nem estava no pedido que o gerou. Mocks, sem
   rede/segredo. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ml = require('../mercadolivreApi');

const ITEM = 'MLB3855497273';
const CAT = 'MLB15458887';
const PERMALINK = 'https://produto.mercadolivre.com.br/MLB-3855497273-produto-exato-_JM';
const CATALOGO = 'https://www.mercadolivre.com.br/p/' + CAT;
const CATPDP = CATALOGO + '?pdp_filters=item_id%3A' + ITEM;
let seq = 0;
function registroTmp() {
  return { arquivo: path.join(os.tmpdir(),
    'registro-cto01-' + process.pid + '-' + (++seq) + '.json'), env: {} };
}
function resp(status, json) {
  return { ok: status >= 200 && status < 300, status, url: '',
    headers: { get: () => null },
    json: async () => json, text: async () => '' };
}
function opcoes(extra) {
  return Object.assign({ usuario: 'lucas-barbara',
    etiqueta: 'tag-cto01-' + (++seq),
    cookie: 'ssid=sessao-ficticia; _csrf=csrf-ficticio',
    identidadeEsperada: { itemId: ITEM, catalogoId: CAT },
    registroOpcoes: registroTmp() }, extra || {});
}

test('CTO01: primario vazio, equivalentes so curto sem origem nao associa ao primario', async () => {
  const diag = []; const pedidos = [];
  const fetchFn = async (url, init) => {
    const alvos = JSON.parse(init.body).urls; pedidos.push(alvos);
    if (alvos.length === 1 && alvos[0] === PERMALINK) return resp(200, { urls: [] });
    return resp(200, { urls: [{ short_url: 'https://meli.la/Cto01Curto' }] });
  };
  const mapa = await ml.__criarLinksAfiliadosMlParaTeste(
    [PERMALINK, CATALOGO, CATPDP],
    opcoes({ diagnosticoTitularidade: diag }), fetchFn);
  assert.deepEqual(pedidos, [[PERMALINK], [CATALOGO, CATPDP]]);
  assert.equal(mapa[PERMALINK], undefined,
    'curto do lote de equivalentes nunca e do primario fora do pedido');
  assert.equal(mapa[CATALOGO], 'https://meli.la/Cto01Curto',
    'identidade unica: representante e o primeiro alvo pedido no lote');
  const sem = diag.find((d) => d.codigo === 'createLink_sem_atestacao_origem');
  assert.ok(sem && sem.origemAtestada === false);
  assert.equal(sem.alvoIndice, 1);
  assert.equal(sem.alvoTipo, 'catalogo');
});

test('CTO01: keyword produtos distintos, 1 curto sem origem de 2 pedidos e ambiguo', async () => {
  const diag = [];
  const a = 'https://produto.mercadolivre.com.br/MLB-1111111111-produto-a-_JM';
  const b = 'https://produto.mercadolivre.com.br/MLB-2222222222-produto-b-_JM';
  const fetchFn = async (url, init) => {
    const alvos = JSON.parse(init.body).urls;
    if (alvos.length === 1) return resp(200, { urls: [] }); // retry individual vazio
    return resp(200, { urls: [{ short_url: 'https://meli.la/Cto01Ambiguo' }] });
  };
  const mapa = await ml.__criarLinksAfiliadosMlParaTeste([a, b],
    opcoes({ identidadeEsperada: {}, diagnosticoTitularidade: diag }), fetchFn);
  assert.deepEqual(mapa, {},
    'sem origem e produtos distintos: nao presume o primeiro alvo');
  assert.ok(diag.some((d) => d.codigo === 'createLink_origem_ambigua' ||
    d.codigo === 'createLink_sem_origem_ou_curto'));
});

test('CTO01: origem declarada fora do pedido nao associa a alvo pedido', async () => {
  const a = 'https://produto.mercadolivre.com.br/MLB-1111111111-produto-a-_JM';
  const fora = 'https://produto.mercadolivre.com.br/MLB-9999999999-outro-_JM';
  const fetchFn = async () => resp(200, { urls: [
    { url: fora, short_url: 'https://meli.la/Cto01Fora' }] });
  const mapa = await ml.__criarLinksAfiliadosMlParaTeste([a],
    opcoes({ identidadeEsperada: {} }), fetchFn);
  assert.deepEqual(mapa, {});
});

test('CTO01: equivalentes declarando permalink atestado associa ao equivalente pedido', async () => {
  const diag = [];
  const fetchFn = async (url, init) => {
    const alvos = JSON.parse(init.body).urls;
    if (alvos.length === 1 && alvos[0] === PERMALINK) return resp(200, { urls: [] });
    return resp(200, { urls: [{ url: PERMALINK,
      short_url: 'https://meli.la/Cto01Declarado' }] });
  };
  const mapa = await ml.__criarLinksAfiliadosMlParaTeste(
    [PERMALINK, CATALOGO],
    opcoes({ diagnosticoTitularidade: diag }), fetchFn);
  assert.equal(mapa[PERMALINK], undefined);
  assert.equal(mapa[CATALOGO], 'https://meli.la/Cto01Declarado');
  assert.ok(diag.some((d) => d.codigo === 'createLink_origem_atestada' &&
    d.origemAtestada === true && d.alvoIndice === 1));
});

test('CTO01: pedido individual so curto associa ao unico alvo, sem atestacao', async () => {
  const diag = [];
  const fetchFn = async () => resp(200,
    { urls: [{ short_url: 'https://meli.la/Cto01Individual' }] });
  const mapa = await ml.__criarLinksAfiliadosMlParaTeste([PERMALINK],
    opcoes({ diagnosticoTitularidade: diag }), fetchFn);
  assert.equal(mapa[PERMALINK], 'https://meli.la/Cto01Individual');
  assert.ok(diag.some((d) => d.codigo === 'createLink_sem_atestacao_origem' &&
    d.origemAtestada === false && d.alvoIndice === 0));
});

test('CTO01: keyword mesmo tamanho sem origem mapeia posicional dentro do pedido', async () => {
  const a = 'https://produto.mercadolivre.com.br/MLB-1111111111-produto-a-_JM';
  const b = 'https://produto.mercadolivre.com.br/MLB-2222222222-produto-b-_JM';
  const fetchFn = async (url, init) => {
    const alvos = JSON.parse(init.body).urls;
    if (alvos.length === 1) return resp(200, { urls: [] });
    return resp(200, { urls: [
      { short_url: 'https://meli.la/Cto01PosA' },
      { short_url: 'https://meli.la/Cto01PosB' }] });
  };
  const mapa = await ml.__criarLinksAfiliadosMlParaTeste([a, b],
    opcoes({ identidadeEsperada: {} }), fetchFn);
  assert.equal(mapa[a], 'https://meli.la/Cto01PosA');
  assert.equal(mapa[b], 'https://meli.la/Cto01PosB');
});
