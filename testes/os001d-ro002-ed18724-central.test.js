'use strict';
/* RO-002 pos-ed18724: keyword selecionavel x link bloqueado/>60s e
   preco exato falhando. Causas centrais corrigidas sem caminho
   paralelo: (1) lote de formas equivalentes nao e o mecanismo da
   keyword (permalink unico) -- lote sem utilizavel tenta o primario
   individual; (2) registrar cada equivalente no registro duravel era
   latencia sequencial -- primeiro comprovado encerra; (3) preco
   exato sem busca Hub por titulo/slug quando so ha item/catalogo do
   redirect. Simulacao: timeout na primeira, repetida reaproveita a
   reconfirmacao em voo/cache e nao rebaixa aprovacao. Mocks, sem
   rede/segredo/disparo. */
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
const COOKIE = 'ssid=sessao-ficticia; _csrf=csrf-ficticio';
let seq = 0;
function registroTmp() {
  return { arquivo: path.join(os.tmpdir(),
    'registro-ro002-ed18724-' + process.pid + '-' + (++seq) + '.json'), env: {} };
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

test('primario individual primeiro (keyword); sem utilizavel, lote equivalentes', async () => {
  // Reteste 5f517bd: lote de equivalentes primeiro seguia 0/4 e
  // >30-60s; keyword (permalink unico) funciona. Primario sozinho
  // primeiro; equivalentes so se ele nao render utilizavel.
  const diag = []; const pedidos = [];
  const fetchFn = async (url, init) => {
    const alvos = JSON.parse(init.body).urls;
    pedidos.push(alvos);
    if (alvos.length === 1 && alvos[0] === PERMALINK) {
      return resp(200, { urls: [{
        url: 'https://www.mercadolivre.com.br/p/MLB99999999?pdp_filters=item_id%3AMLB8888888888',
        short_url: 'https://meli.la/OutroCod' }] });
    }
    return resp(200, { urls: alvos.map((u) => ({ url: u,
      short_url: 'https://meli.la/Equivalente1' })) });
  };
  const mapa = await ml.__criarLinksAfiliadosMlParaTeste(
    [PERMALINK, CATALOGO], opcoes({ diagnosticoTitularidade: diag }), fetchFn);
  assert.deepEqual(pedidos[0], [PERMALINK]);
  assert.deepEqual(pedidos[1], [CATALOGO]);
  assert.equal(mapa[CATALOGO], 'https://meli.la/Equivalente1');
  assert.ok(diag.some((d) => d.codigo === 'createLink_primario_individual'));
  assert.ok(diag.some((d) => d.codigo === 'createLink_equivalentes_lote'));
  assert.ok(!JSON.stringify(diag).includes('sessao-ficticia'));
  assert.ok(!JSON.stringify(diag).includes('tag-babi'));
});

test('primario com timeout tenta lote de equivalentes uma vez', async () => {
  let n = 0;
  const fetchFn = async (url, init) => {
    n++;
    if (n === 1) throw Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' });
    const alvo = JSON.parse(init.body).urls[0];
    return resp(200, { urls: [{ url: alvo,
      short_url: 'https://meli.la/AposTimeout' }] });
  };
  const mapa = await ml.__criarLinksAfiliadosMlParaTeste(
    [PERMALINK, CATALOGO], opcoes(), fetchFn);
  assert.equal(mapa[CATALOGO], 'https://meli.la/AposTimeout');
  assert.equal(n, 2);
});

test('403 nao repete individual (auth nao muda por forma)', async () => {
  let n = 0;
  const mapa = await ml.__criarLinksAfiliadosMlParaTeste(
    [PERMALINK, CATALOGO], opcoes(),
    async () => { n++; return resp(403, { code: 'forbidden' }); });
  assert.deepEqual(mapa, {});
  assert.equal(n, 1);
});

test('equivalentes: so primeiro registra no duravel', async () => {
  const reg = registroTmp();
  const fetchFn = async () => resp(200, { urls: [
    { url: PERMALINK, short_url: 'https://meli.la/EquivA1' },
    { url: CATALOGO, short_url: 'https://meli.la/EquivB1' },
    { url: CATALOGO + '?item_id=' + ITEM, short_url: 'https://meli.la/EquivC1' }] });
  const mapa = await ml.__criarLinksAfiliadosMlParaTeste(
    [PERMALINK, CATALOGO, CATALOGO + '?item_id=' + ITEM],
    opcoes({ registroOpcoes: reg }), fetchFn);
  assert.deepEqual(mapa, { [PERMALINK]: 'https://meli.la/EquivA1' });
  const salvo = JSON.parse(fs.readFileSync(reg.arquivo, 'utf8'));
  assert.equal(Object.keys(salvo.links || {}).length, 1);
});

test('keyword: mesmo curto mesma identidade nao registra duas vezes; conflito bloqueia', async () => {
  const reg = registroTmp();
  const outro = 'https://produto.mercadolivre.com.br/MLB-9999999999-outro-_JM';
  const permalink2 = 'https://produto.mercadolivre.com.br/MLB-3855497273-outro-slug-_JM';
  const fetchFn = async () => resp(200, { urls: [
    { url: PERMALINK, short_url: 'https://meli.la/MesmoCod' },
    { url: permalink2, short_url: 'https://meli.la/MesmoCod' },
    { url: outro, short_url: 'https://meli.la/MesmoCod' }] });
  const mapa = await ml.__criarLinksAfiliadosMlParaTeste(
    [PERMALINK, permalink2, outro],
    { usuario: 'lucas-barbara', etiqueta: 'tag-babi', cookie: COOKIE,
      registroOpcoes: reg }, fetchFn);
  assert.equal(mapa[PERMALINK], 'https://meli.la/MesmoCod');
  assert.equal(mapa[permalink2], 'https://meli.la/MesmoCod');
  assert.equal(mapa[outro], undefined);
  const salvo = JSON.parse(fs.readFileSync(reg.arquivo, 'utf8'));
  assert.equal(Object.keys(salvo.links || {}).length, 1);
});

test('tituloSlugMl extrai titulo do destino e ignora catalogo puro', () => {
  assert.equal(ml.__tituloSlugMlParaTeste(
    'https://www.mercadolivre.com.br/produto-exato-teste/p/' + CAT +
    '?pdp_filters=item_id%3A' + ITEM), 'produto exato teste');
  assert.equal(ml.__tituloSlugMlParaTeste(CATALOGO), '');
  assert.equal(ml.__tituloSlugMlParaTeste(PERMALINK), 'produto exato');
});

test('preco exato: slug do redirect busca Hub e aceita so identidade exata', async () => {
  ml.__limparCacheMlParaTeste();
  const destino = 'https://www.mercadolivre.com.br/produto-exato-teste/p/' +
    CAT + '?pdp_filters=item_id%3A' + ITEM;
  const fetchFn = async (url, init) => {
    url = String(url);
    if (url.includes('createLink')) {
      const alvo = JSON.parse(init.body).urls[0];
      return resp(200, { urls: [{ url: alvo,
        short_url: 'https://meli.la/Regenerado1' }] });
    }
    if (url === 'https://meli.la/23SSafv') return resp(302, {}, destino);
    if (url === 'https://meli.la/Regenerado1') return resp(302, {}, destino);
    return resp(404, {});
  };
  const buscarHub = async (termo) => {
    if (String(termo).includes('produto exato teste')) {
      return { produtos: [
        { nome: 'Semelhante', preco: 50, itemId: 'MLB1111111111',
          catalogoId: 'MLB22222222', urlOriginal: CATALOGO },
        { nome: 'Produto Exato Teste', titulo: 'Produto Exato Teste',
          preco: 123.45, precoOriginal: 200, itemId: ITEM,
          catalogoId: CAT, marketplace: 'mercadolivre',
          urlOriginal: PERMALINK, imagem: 'https://img.example/p.jpg' }] };
    }
    const e = new Error('hub vazio'); e.codigo = 'HUB_VAZIO_200'; throw e;
  };
  const r = await ml.produtoPorLinkMl('https://meli.la/23SSafv',
    Object.assign(opcoes(), { fetch: fetchFn, buscarHub,
      oauthServico: { buscarItemExato: async () => null } }));
  const p = r.produtos[0];
  assert.equal(p.preco, 123.45);
  assert.equal(p.itemId, ITEM);
  assert.equal(p.titularidadeComprovada, true);
  assert.equal(p.linkAfiliado, 'https://meli.la/Regenerado1');
});

test('simulacao: timeout primeira, repetida reaproveita e nao rebaixa', async () => {
  const { criarVerificadorOperacional } = require('../verificarOperacional');
  let chamadas = 0;
  const verificar = criarVerificadorOperacional({
    env: { HOMOLOGACAO: '1' }, timeoutMsSimulacao: 20,
    registrar: () => {},
    reconfirmarMl: async () => {
      chamadas++;
      await new Promise((r) => setTimeout(r, 35));
      return { __snapshotReconfirmado: { precoCentavos: 1000 } };
    }
  });
  const oferta = { __simulacaoHomologacao: true,
    aprovacaoId: 'ap-ro002-ed18724-' + process.pid,
    _usuario: 'lucas-barbara', mensagemAprovada: 'msg aprovada',
    precoSnapshot: { linkAfiliado: 'https://meli.la/Simulacao1',
      precoCentavos: 1000 } };
  const primeira = await verificar(oferta);
  assert.equal(primeira.ok, false);
  assert.equal(primeira.codigo, 'reconfirmacao_timeout_simulacao');
  const repetida = await verificar(oferta);
  assert.equal(repetida.ok, true);
  const terceira = await verificar(oferta);
  assert.equal(terceira.ok, true);
  assert.equal(chamadas, 1);
  const fila = require('../filaUsuario');
  const item = { aprovacaoId: oferta.aprovacaoId, estado: 'aprovada',
    mensagemAprovada: 'msg aprovada',
    produto: { aprovacaoId: oferta.aprovacaoId,
      mensagemAprovada: 'msg aprovada' } };
  const r = fila.rebaixarAprovacoesReconfirmacao([item],
    [{ aprovacaoId: oferta.aprovacaoId,
       codigo: 'reconfirmacao_timeout_simulacao',
       exigeNovaAprovacao: true }]);
  assert.deepEqual(r.rebaixadas, []);
  assert.equal(r.fila[0].mensagemAprovada, 'msg aprovada');
});

test('marcador integral-29', () => {
  assert.ok(fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'),
    'utf8').includes('os001d-integral-29'));
});
