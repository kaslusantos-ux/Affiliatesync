'use strict';
/* RO-002 titularidade createLink (base 80dc99d): mocks, sem rede/segredo.
   Prova = geracao cookie+etiqueta p/ item/catalogo exatos com origem
   declarada atestada + registro duravel relido. Codigo regenerado nao
   precisa ser igual ao colado. Keyword e por-link usam o mesmo
   criarLinksAfiliadosMl central; sem caminho paralelo. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ml = require('../mercadolivreApi');

const ITEM = 'MLB3855497273';
const CAT = 'MLB15458887';
const ALVO = 'https://www.mercadolivre.com.br/p/' + CAT +
  '?pdp_filters=' + encodeURIComponent('item_id:' + ITEM);
const COOKIE = 'ssid=sessao-ficticia; _csrf=csrf-ficticio';
let seq = 0;
function registroTmp() {
  return { arquivo: path.join(os.tmpdir(),
    'registro-ro002-' + process.pid + '-' + (++seq) + '.json'), env: {} };
}
function resp(status, json, location) {
  return { ok: status >= 200 && status < 300, status,
    headers: { get: (n) => n.toLowerCase() === 'location' ? (location || null) : null },
    json: async () => json, text: async () => '' };
}
function opcoesBase(extra) {
  return Object.assign({ usuario: 'lucas-barbara', etiqueta: 'tag-babi',
    cookie: COOKIE, registroOpcoes: registroTmp(),
    identidadeEsperada: { itemId: ITEM, catalogoId: CAT } }, extra || {});
}

test('createLink atestado: curto diferente do colado, origem canonicalizada', async () => {
  const diag = []; const pedidos = [];
  const fetchFn = async (url, init) => {
    pedidos.push({ url: String(url), init });
    return resp(200, { urls: [{
      url: 'https://www.mercadolivre.com.br/produto-slug/p/' + CAT +
        '?pdp_filters=item_id%3A' + ITEM,
      short_url: 'https://meli.la/NovoCod1' }] });
  };
  const mapa = await ml.__criarLinksAfiliadosMlParaTeste([ALVO],
    opcoesBase({ diagnosticoTitularidade: diag,
      linkColado: 'https://meli.la/Colado99' }), fetchFn);
  assert.equal(mapa[ALVO], 'https://meli.la/NovoCod1');
  const atestado = diag.find((d) => d.codigo === 'createLink_origem_atestada');
  assert.ok(atestado && atestado.origemAtestada === true);
  assert.equal(atestado.mesmoCodigoColado, false);
  assert.equal(atestado.alvoTipo, 'catalogo_pdp');
  // Contrato real sem segredos no diagnostico; OAuth fora do request.
  const corpo = JSON.parse(pedidos[0].init.body);
  assert.deepEqual(Object.keys(corpo).sort(), ['tag', 'urls']);
  assert.equal(corpo.tag, 'tag-babi');
  assert.ok(!/authorization/i.test(JSON.stringify(pedidos[0].init.headers)));
  assert.ok(!JSON.stringify(diag).includes('sessao-ficticia'));
  assert.ok(!JSON.stringify(diag).includes('tag-babi'));
});

test('createLink atestado: curto igual ao colado tambem comprova', async () => {
  const diag = [];
  const fetchFn = async () => resp(200, { urls: [{ url: ALVO,
    short_url: 'https://meli.la/Colado99' }] });
  const mapa = await ml.__criarLinksAfiliadosMlParaTeste([ALVO],
    opcoesBase({ diagnosticoTitularidade: diag,
      linkColado: 'https://meli.la/Colado99' }), fetchFn);
  assert.equal(mapa[ALVO], 'https://meli.la/Colado99');
  assert.ok(diag.some((d) => d.mesmoCodigoColado === true &&
    d.origemAtestada === true));
});

test('origem declarada de outro item bloqueia, sem semelhante', async () => {
  const diag = [];
  const fetchFn = async () => resp(200, { urls: [{
    url: 'https://www.mercadolivre.com.br/p/MLB99999999?pdp_filters=item_id%3AMLB8888888888',
    short_url: 'https://meli.la/OutroCod' }] });
  const mapa = await ml.__criarLinksAfiliadosMlParaTeste([ALVO],
    opcoesBase({ diagnosticoTitularidade: diag }), fetchFn);
  assert.deepEqual(mapa, {});
  assert.ok(diag.some((d) => /divergente|sem_origem/.test(d.codigo)));
});

test('lista 2x1 canonicalizada casa por identidade; equivalente aceita primeiro', async () => {
  const diag = [];
  const origemCanon = 'https://www.mercadolivre.com.br/slug/p/' + CAT +
    '?pdp_filters=item_id%3A' + ITEM;
  let mapa = await ml.__criarLinksAfiliadosMlParaTeste([ALVO],
    opcoesBase({ diagnosticoTitularidade: diag }),
    async () => resp(200, { urls: [
      { url: origemCanon, short_url: 'https://meli.la/CodUnico' },
      { url: origemCanon, short_url: 'https://meli.la/CodUnico' }] }));
  assert.equal(mapa[ALVO], 'https://meli.la/CodUnico');
  mapa = await ml.__criarLinksAfiliadosMlParaTeste([ALVO],
    opcoesBase({ diagnosticoTitularidade: diag }),
    async () => resp(200, { urls: [
      { url: origemCanon, short_url: 'https://meli.la/CodA' },
      { url: origemCanon, short_url: 'https://meli.la/CodB' }] }));
  assert.equal(mapa[ALVO], 'https://meli.la/CodA');
  assert.ok(diag.some((d) => d.codigo === 'createLink_equivalente_ignorado'));
});

test('401/403 preserva codigo, sem afirmar expiracao', async () => {
  const diag = [];
  const mapa = await ml.__criarLinksAfiliadosMlParaTeste([ALVO],
    opcoesBase({ diagnosticoTitularidade: diag }),
    async () => resp(403, { code: 'forbidden' }));
  assert.deepEqual(mapa, {});
  assert.ok(diag.some((d) => d.codigo === 'createLink_http_403' &&
    d.httpStatus === 403));
});

test('troca de cookie nao reutiliza cache da sessao anterior', async () => {
  let chamadas = 0;
  const fetchFn = async () => { chamadas++;
    return resp(200, { urls: [{ url: ALVO,
      short_url: 'https://meli.la/Cod' + chamadas }] }); };
  const reg = registroTmp();
  const a = await ml.__criarLinksAfiliadosMlParaTeste([ALVO],
    opcoesBase({ registroOpcoes: reg }), fetchFn);
  const b = await ml.__criarLinksAfiliadosMlParaTeste([ALVO],
    opcoesBase({ registroOpcoes: reg,
      cookie: 'ssid=outra-sessao; _csrf=outro-csrf' }), fetchFn);
  assert.equal(chamadas, 2);
  assert.notEqual(a[ALVO], b[ALVO]);
});

test('alvo social nunca chama createLink', async () => {
  const diag = []; let chamou = false;
  const mapa = await ml.__criarLinksAfiliadosMlParaTeste(
    ['https://www.mercadolivre.com.br/social/handle'],
    opcoesBase({ diagnosticoTitularidade: diag }),
    async () => { chamou = true; return resp(200, {}); });
  assert.deepEqual(mapa, {}); assert.equal(chamou, false);
  assert.ok(diag.some((d) => d.codigo === 'alvo_social_nao_e_anuncio'));
});

/* Central por link: mesmo produto que o garimpo por palavra-chave
   entregaria; redirect do regenerado pousa social sem identidade. */
function cenarioCentral({ origemDeclarada, curto, pousoRegenerado }) {
  const fetchFn = async (url, init) => {
    url = String(url);
    if (url.includes('createLink')) {
      const alvo = JSON.parse(init.body).urls[0];
      const entrada = { short_url: curto };
      if (origemDeclarada) entrada.url = origemDeclarada(alvo);
      return resp(200, { urls: [entrada] });
    }
    if (url === 'https://meli.la/Colado99') {
      return resp(302, {}, 'https://www.mercadolivre.com.br/p/' + CAT +
        '?pdp_filters=item_id%3A' + ITEM);
    }
    if (url === curto) return resp(302, {}, pousoRegenerado);
    return resp(404, {});
  };
  const buscarHub = async () => ({ produtos: [{
    nome: 'Produto Exato', titulo: 'Produto Exato', preco: 100,
    itemId: ITEM, catalogoId: CAT, marketplace: 'mercadolivre',
    urlOriginal: ALVO, link: ALVO, linkAfiliado: ALVO }] });
  return { fetchFn, buscarHub,
    oauthServico: { buscarItemExato: async () => null } };
}
async function porLink(cenario) {
  ml.__limparCacheMlParaTeste();
  return ml.produtoPorLinkMl('https://meli.la/Colado99', Object.assign(
    opcoesBase(), cenario, { fetch: cenario.fetchFn }));
}

test('central: atestado + pouso social sem identidade = titularidade, link novo', async () => {
  const r = await porLink(cenarioCentral({
    origemDeclarada: () => 'https://www.mercadolivre.com.br/slug/p/' + CAT +
      '?pdp_filters=item_id%3A' + ITEM,
    curto: 'https://meli.la/NovoCod1',
    pousoRegenerado: 'https://www.mercadolivre.com.br/social/handle' }));
  const p = r.produtos[0];
  assert.equal(p.titularidadeComprovada, true);
  assert.equal(p.linkAfiliado, 'https://meli.la/NovoCod1');
  assert.ok(p.diagnosticoTitularidade
    .includes('redirect_sem_identidade_origem_atestada_aceito'));
  const detalhe = p.diagnosticoTitularidadeDetalhe
    .find((d) => d.codigo === 'redirect_sem_identidade_origem_atestada_aceito');
  assert.equal(detalhe.redirectDestinoTipo, 'social');
  assert.equal(detalhe.origemAtestada, true);
  assert.equal(p.integracaoOperacionalMl.createLink, 'comprovado');
  assert.equal(p.integracaoOperacionalMl.codigoRegeneradoDiferenteDoColado, true);
});

test('central: sem origem declarada + redirect sem identidade bloqueia', async () => {
  const r = await porLink(cenarioCentral({
    origemDeclarada: null, curto: 'https://meli.la/SemOrigem',
    pousoRegenerado: 'https://www.mercadolivre.com.br/social/handle' }));
  const p = r.produtos[0];
  assert.equal(p.titularidadeComprovada, false);
  assert.ok(p.diagnosticoTitularidade
    .includes('redirect_regenerado_sem_identidade'));
  assert.doesNotMatch(p.motivoTitularidade, /Recolete o cookie no tablet/);
  assert.ok(!/meli\.la/.test(p.linkAfiliado||'')); // previa bloqueada sem link colado
  assert.equal(p.integracaoOperacionalMl.createLink, 'nao_comprovado');
});

test('central: sem origem + redirect com identidade exata aceita', async () => {
  const r = await porLink(cenarioCentral({
    origemDeclarada: null, curto: 'https://meli.la/ComRedirect',
    pousoRegenerado: 'https://www.mercadolivre.com.br/p/' + CAT +
      '?pdp_filters=item_id%3A' + ITEM }));
  assert.equal(r.produtos[0].titularidadeComprovada, true);
  assert.equal(r.produtos[0].linkAfiliado, 'https://meli.la/ComRedirect');
});

test('central: redirect divergente bloqueia mesmo atestado', async () => {
  const r = await porLink(cenarioCentral({
    origemDeclarada: (alvo) => alvo, curto: 'https://meli.la/Divergente',
    pousoRegenerado: 'https://www.mercadolivre.com.br/p/MLB99999999' +
      '?pdp_filters=item_id%3AMLB8888888888' }));
  const p = r.produtos[0];
  assert.equal(p.titularidadeComprovada, false);
  assert.ok(p.diagnosticoTitularidade
    .includes('redirect_regenerado_divergente'));
});

test('antigos: fontes falham sem cookie expirado -> fontesMl, sem recoletar', async () => {
  ml.__limparCacheMlParaTeste();
  const fetchFn = async (url) => {
    url = String(url);
    if (url === 'https://meli.la/23SSafv') return resp(302, {},
      'https://www.mercadolivre.com.br/p/' + CAT +
      '?pdp_filters=item_id%3A' + ITEM);
    return resp(404, {});
  };
  await assert.rejects(() => ml.produtoPorLinkMl('https://meli.la/23SSafv',
    Object.assign(opcoesBase(), { fetch: fetchFn,
      buscarHub: async () => { const e = new Error('hub vazio');
        e.codigo = 'HUB_VAZIO_200'; throw e; },
      oauthServico: { buscarItemExato: async () => null } })),
    (e) => {
      assert.ok(e.fontesMl && /hub-item/.test(e.fontesMl));
      assert.equal(e.itemId, ITEM); assert.equal(e.catalogoId, CAT);
      assert.ok(!/^.*Recolete a sessão/m.test(e.message));
      assert.match(e.message, /não é causa comprovada/);
      return true;
    });
});
