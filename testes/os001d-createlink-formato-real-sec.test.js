'use strict';
/* Formato real anonimizado do createLink (logs Render fc06316:
   status 200, alvos=18, lista=18, createLink_sem_curto=18).
   Resposta em massa: total_success/total_error + urls[] com
   origin_url, short_url=https://mercadolivre.com/sec/<codigo> e
   long_url. O parser so aceitava host meli.la e rejeitava todos.
   Correcao exclusiva de extracao/associacao: mesmo codigo /sec/
   normalizado para meli.la/<codigo>, origin_url como origem
   declarada, error_code individual diagnosticado. Sem flexibilizar:
   origem divergente e sec sem codigo continuam bloqueados. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ml = require('../mercadolivreApi');

let seq = 0;
function registroTmp() {
  return { arquivo: path.join(os.tmpdir(),
    'registro-sec-' + process.pid + '-' + (++seq) + '.json'), env: {} };
}
function resp(json) {
  return { ok: true, status: 200, url: '',
    headers: { get: () => 'application/json' },
    json: async () => json, text: async () => '' };
}
function opcoes(extra) {
  return Object.assign({ usuario: 'lucas-barbara',
    etiqueta: 'tag-sec-' + (++seq),
    cookie: 'ssid=sessao-ficticia; _csrf=csrf-ficticio',
    identidadeEsperada: {},
    registroOpcoes: registroTmp() }, extra || {});
}
const A = 'https://produto.mercadolivre.com.br/MLB-1111111111-produto-a-_JM';
const B = 'https://www.mercadolivre.com.br/produto-b/p/MLB22222222?pdp_filters=item_id%3AMLB2222222222';

test('formato real: origin_url + short_url /sec/ + long_url extrai e atesta item exato', async () => {
  const diag = [];
  const fetchFn = async () => resp({
    total_success: 2, total_error: 0,
    urls: [
      { origin_url: A,
        short_url: 'https://mercadolivre.com/sec/1AbC2dE',
        long_url: A + '?matt_word=tag' },
      { origin_url: B,
        short_url: 'https://www.mercadolivre.com.br/sec/3FgH4jK',
        long_url: B },
    ] });
  const mapa = await ml.__criarLinksAfiliadosMlParaTeste([A, B],
    opcoes({ diagnosticoTitularidade: diag,
      identidadesEsperadasPorUrl: {
        [A]: { itemId: 'MLB1111111111', catalogoId: null },
        [B]: { itemId: 'MLB2222222222', catalogoId: 'MLB22222222' } } }),
    fetchFn);
  assert.equal(mapa[A], 'https://meli.la/1AbC2dE');
  assert.equal(mapa[B], 'https://meli.la/3FgH4jK');
  assert.equal(diag.filter((d) =>
    d.codigo === 'createLink_origem_atestada' &&
    d.origemAtestada === true).length, 2);
});

test('formato real: error_code 111 individual nao gera curto nem associa', async () => {
  const diag = [];
  const fetchFn = async () => resp({
    total_success: 0, total_error: 1,
    urls: [{ error_code: 111,
      message: 'URL not allowed in affiliates program' }] });
  const mapa = await ml.__criarLinksAfiliadosMlParaTeste([A],
    opcoes({ diagnosticoTitularidade: diag }), fetchFn);
  assert.deepEqual(mapa, {});
  assert.ok(diag.some((d) =>
    d.codigo === 'createLink_erro_individual' &&
    String(d.codigoResposta) === '111'));
});

test('formato real: /sec/ com origem divergente continua bloqueado', async () => {
  const fora = 'https://produto.mercadolivre.com.br/MLB-9999999999-outro-_JM';
  const fetchFn = async () => resp({
    total_success: 1, total_error: 0,
    urls: [{ origin_url: fora,
      short_url: 'https://mercadolivre.com/sec/9ZzY8xW',
      long_url: fora }] });
  const mapa = await ml.__criarLinksAfiliadosMlParaTeste([A],
    opcoes({}), fetchFn);
  assert.deepEqual(mapa, {});
});

test('formato real: /sec/ sem codigo ou host parecido continua bloqueado', async () => {
  for (const curto of [
    'https://mercadolivre.com/sec/',
    'https://mercadolivre.com.evil.example/sec/1AbC2dE',
    'https://mercadolivre.com/social/perfil',
  ]) {
    const fetchFn = async () => resp({
      total_success: 1, total_error: 0,
      urls: [{ origin_url: A, short_url: curto, long_url: A }] });
    const mapa = await ml.__criarLinksAfiliadosMlParaTeste([A],
      opcoes({}), fetchFn);
    assert.deepEqual(mapa, {}, curto);
  }
});
