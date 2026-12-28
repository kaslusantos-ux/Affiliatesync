'use strict';
/* RO-002 reteste 92c2cc1: createLink nao retornou URL, keyword ML
   indisponivel, latencia >60s. Mocks, sem rede/segredo.
   Correcao central: permalink real primeiro, lote unico de alvos,
   parser de resposta amplo sem presumir titularidade, timeouts por
   etapa e sem fila serial global. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ml = require('../mercadolivreApi');

const ITEM = 'MLB5523722395';
const CAT = 'MLB29736240';
const PERMALINK = 'https://produto.mercadolivre.com.br/MLB-5523722395-moto-g34-_JM';
const COOKIE = 'ssid=sessao-ficticia; _csrf=csrf-ficticio';
let seq = 0;
function registroTmp() {
  return { arquivo: path.join(os.tmpdir(),
    'registro-ro002-92c-' + process.pid + '-' + (++seq) + '.json'), env: {} };
}
function resp(status, json, location) {
  return { ok: status >= 200 && status < 300, status, url: '',
    headers: { get: (n) => n.toLowerCase() === 'location' ? (location || null) : null },
    json: async () => json, text: async () => '' };
}
function opcoes(extra) {
  return Object.assign({ usuario: 'lucas-barbara', etiqueta: 'tag-babi',
    cookie: COOKIE, registroOpcoes: registroTmp(),
    identidadeEsperada: { itemId: ITEM, catalogoId: CAT } }, extra || {});
}

test('createLink parser: urls como mapa origem->curto atesta identidade', async () => {
  const diag = [];
  const fetchFn = async () => resp(200, { urls: { [PERMALINK]: 'https://meli.la/MapaCod1' } });
  const mapa = await ml.__criarLinksAfiliadosMlParaTeste([PERMALINK],
    opcoes({ diagnosticoTitularidade: diag }), fetchFn);
  assert.equal(mapa[PERMALINK], 'https://meli.la/MapaCod1');
  assert.ok(diag.some((d) => d.codigo === 'createLink_origem_atestada' && d.alvoIndice === 0));
});

test('createLink parser: generated_url + source_url', async () => {
  const fetchFn = async () => resp(200, { data: { urls: [{
    source_url: PERMALINK, generated_url: 'https://meli.la/GeradoCod' }] } });
  const mapa = await ml.__criarLinksAfiliadosMlParaTeste([PERMALINK], opcoes(), fetchFn);
  assert.equal(mapa[PERMALINK], 'https://meli.la/GeradoCod');
});

test('createLink parser: string curta sem origem nao atesta sozinha', async () => {
  const diag = [];
  const fetchFn = async () => resp(200, { urls: ['https://meli.la/SoCurto1'] });
  const mapa = await ml.__criarLinksAfiliadosMlParaTeste([PERMALINK],
    opcoes({ diagnosticoTitularidade: diag }), fetchFn);
  // Indice 1x1 resolve o alvo, mas sem origem declarada nao ha
  // atestacao: a central ainda exige redirect com identidade.
  assert.equal(mapa[PERMALINK], 'https://meli.la/SoCurto1');
  assert.ok(diag.some((d) => d.codigo === 'createLink_sem_atestacao_origem' &&
    d.origemAtestada === false));
});

test('createLink pede primario unico com timeout (mecanismo keyword)', async () => {
  const pedidos = [];
  const alvos = [PERMALINK, 'https://www.mercadolivre.com.br/p/' + CAT];
  const fetchFn = async (url, init) => {
    pedidos.push({ url: String(url), init });
    return resp(200, { urls: alvos.map((u, i) => ({
      url: u, short_url: 'https://meli.la/LoteCod' + i })) });
  };
  const mapa = await ml.__criarLinksAfiliadosMlParaTeste(alvos, opcoes(), fetchFn);
  assert.equal(pedidos.length, 1);
  assert.ok(pedidos[0].init.signal, 'timeout signal presente');
  assert.deepEqual(JSON.parse(pedidos[0].init.body).urls, [PERMALINK]);
  assert.equal(mapa[PERMALINK], 'https://meli.la/LoteCod0');
});

test('central: permalink primeiro e uma chamada createLink em lote', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'mercadolivreApi.js'), 'utf8');
  const iPermalink = src.indexOf('[produto.permalink, produto.urlFinal, preInfo.urlFinal,');
  const iCatalogo = src.indexOf('if (produto.catalogoId) {', iPermalink);
  assert.ok(iPermalink > 0 && iCatalogo > iPermalink);
  assert.ok(src.includes('mapaLote = await criar(alvos, opcoesCriar, fetchFn)'));
  assert.ok(!src.includes('await criar([alvos[i]], opcoesCriar, fetchFn)'));
  // Sem fila serial global e deadline de preco menor que 20s.
  assert.ok(!src.includes('filaLinksMl=tarefa.catch'));
  assert.ok(src.includes('}, 12000);'));
  assert.ok(fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8')
    .includes('os001d-integral-29'));
});
