'use strict';
/* CTO-03/04/05 (revisao 9944bef): evidencia incompleta, cache de
   produto e criterio final compartilhado keyword/link. Mocks. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.REGISTRO_OPERACIONAL_ARQUIVO = path.join(os.tmpdir(),
  'registro-cto345-' + process.pid + '.json');
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
const ml = require('../mercadolivreApi');
const envioSeguro = require('../envioSeguro');

const ITEM = 'MLB3855497273';
const CAT = 'MLB15458887';
const PERMALINK = 'https://produto.mercadolivre.com.br/MLB-3855497273-produto-exato-_JM';
const CATALOGO = 'https://www.mercadolivre.com.br/p/' + CAT;
let seq = 0;
function registroTmp() {
  return { arquivo: path.join(os.tmpdir(),
    'registro-cto345-' + process.pid + '-' + (++seq) + '.json'), env: {} };
}
function resp(status, json, location) {
  return { ok: status >= 200 && status < 300, status, url: '',
    headers: { get: (n) => n.toLowerCase() === 'location' ? (location || null) : null },
    json: async () => json, text: async () => '' };
}
function evidencia(extra) {
  return Object.assign({ usuario: 'lucas-barbara', etiqueta: 'tag-atual',
    itemId: ITEM, catalogoId: CAT, linkGerado: 'https://meli.la/Cto345',
    alvoPedido: PERMALINK,
    origemVerificada: 'createLink_origem_declarada',
    credencialHash: envioSeguro.hashCredencialMl('tag-atual', 'cookie-atual'),
    verificadoEm: new Date().toISOString() }, extra || {});
}
const ESP = { usuario: 'lucas-barbara', link: 'https://meli.la/Cto345',
  itemId: ITEM, catalogoId: CAT, etiqueta: 'tag-atual',
  credencialHash: envioSeguro.hashCredencialMl('tag-atual', 'cookie-atual') };

test('CTO03: catalogo sozinho nao prova item esperado conhecido', () => {
  assert.equal(envioSeguro.validarEvidenciaTitularidade(
    evidencia({ itemId: null, alvoPedido: CATALOGO }), ESP), false);
  assert.equal(envioSeguro.validarEvidenciaTitularidade(
    evidencia({ itemId: null }), ESP), false);
  // Item exato provado, catalogo nao declarado: nao completa, mas prova.
  assert.equal(envioSeguro.validarEvidenciaTitularidade(
    evidencia({ catalogoId: null }), ESP), true);
});

test('CTO03: alvoPedido precisa corresponder a identidade comprovada', () => {
  assert.equal(envioSeguro.validarEvidenciaTitularidade(evidencia({
    alvoPedido: 'https://produto.mercadolivre.com.br/MLB-9999999999-outro-_JM' }),
    ESP), false, 'alvo de outro item');
  assert.equal(envioSeguro.validarEvidenciaTitularidade(evidencia({
    alvoPedido: CATALOGO }), ESP), true,
    'alvo catalogo do par conhecido corresponde ao item comprovado');
  assert.equal(envioSeguro.validarEvidenciaTitularidade(evidencia({
    alvoPedido: 'https://www.mercadolivre.com.br/p/MLB99999999' }), ESP), false,
    'alvo catalogo divergente nao corresponde');
  assert.equal(envioSeguro.validarEvidenciaTitularidade(evidencia({
    alvoPedido: 'https://www.mercadolivre.com.br/social/conta' }), ESP), false,
    'alvo sem identidade nao corresponde');
  assert.equal(envioSeguro.validarEvidenciaTitularidade(evidencia({
    alvoPedido: CATALOGO + '?pdp_filters=item_id:' + ITEM }), ESP), true);
});

test('CTO03: sem etiqueta esperada atual nao aceita evidencia', () => {
  const sem = Object.assign({}, ESP); delete sem.etiqueta;
  assert.equal(envioSeguro.validarEvidenciaTitularidade(evidencia(), sem), false);
  assert.equal(envioSeguro.validarEvidenciaTitularidade(evidencia(),
    Object.assign({}, ESP, { etiqueta: '' })), false);
  assert.equal(envioSeguro.validarEvidenciaTitularidade(evidencia(),
    Object.assign({}, ESP, { etiqueta: 'tag-trocada' })), false);
});

test('CTO03: createLink declarando so catalogo nao atesta item esperado', async () => {
  const reg = registroTmp(); const diag = [];
  const fetchFn = async () => resp(200, { urls: [{ url: CATALOGO,
    short_url: 'https://meli.la/Cto03Catalogo' }] });
  await ml.__criarLinksAfiliadosMlParaTeste([PERMALINK], {
    usuario: 'lucas-barbara', etiqueta: 'tag-cto03-' + (++seq),
    cookie: 'ssid=ficticio; _csrf=ficticio',
    identidadeEsperada: { itemId: ITEM, catalogoId: CAT },
    diagnosticoTitularidade: diag, registroOpcoes: reg }, fetchFn);
  assert.ok(!diag.some((d) => d.origemAtestada === true),
    'catalogo declarado nao vira prova do item: ' + JSON.stringify(diag));
  assert.equal(await envioSeguro.titularidadeLinkDuravel(
    'https://meli.la/Cto03Catalogo', 'lucas-barbara', 'mercadolivre',
    { itemId: ITEM, catalogoId: CAT, etiqueta: 'tag-qualquer' }, reg), false);
});

/* Central por link com redirect regenerado conferindo (como CTO-02). */
function cenarioCentral(etiqueta) {
  const destino = CATALOGO + '?pdp_filters=item_id%3A' + ITEM;
  const html = '<html><head><meta property="og:title" content="Produto Exato Teste | Mercado Livre">' +
    '<meta property="og:image" content="https://http2.mlstatic.com/foto.jpg"></head><body>' +
    '<div class="ui-pdp-price"><span class="andes-money-amount">' +
    '<span class="andes-money-amount__fraction">100</span>' +
    '<span class="andes-money-amount__cents">00</span></span></div> ' + ITEM + '</body></html>';
  const respC = (status, url, body, location) => ({ status,
    ok: status >= 200 && status < 300, url,
    headers: { get: (h) => h === 'location' ? location || null : null },
    text: async () => body || '',
    json: async () => { try { return JSON.parse(body || '{}'); } catch (e) { return {}; } } });
  let createCalls = 0;
  const fetchFn = async (url, op) => {
    op = op || {}; const u = String(url);
    if (u.includes('/affiliate-program/api/v2/affiliates/createLink')) {
      createCalls++;
      return respC(200, u, JSON.stringify(
        { urls: [{ short_url: 'https://meli.la/Cto04Central' }] }));
    }
    if (u.includes('/affiliate-program/api/hub/search'))
      return respC(200, u, JSON.stringify({ polycard_client_model: { polycards: [] } }));
    if (u.includes('api.mercadolibre.com/items/')) return respC(403, u, '{}');
    if (u.includes('api.mercadolibre.com/products/'))
      return respC(200, u, JSON.stringify({ id: CAT, name: 'Produto Exato Teste',
        pictures: [{ url: 'https://http2.mlstatic.com/foto.jpg' }] }));
    if (op.redirect === 'manual') {
      if (u.includes('meli.la/Cto04Central')) return respC(302, u, '', destino);
      if (u.includes('meli.la/'))
        return respC(302, u, '', 'https://www.mercadolivre.com.br/social/conta-teste?matt_word=tag');
      if (u.includes('/social/conta-teste?matt_word'))
        return respC(302, u, '', 'https://www.mercadolivre.com.br/account-verification?go=' +
          encodeURIComponent(destino));
      if (u.includes('/social/')) return respC(200, u, '<html>perfil social</html>');
      if (u.includes('account-verification')) return respC(302, u, '', destino);
      return respC(200, destino, html);
    }
    return respC(200, destino, html);
  };
  const opcoes = { etiqueta, cookie: 'ssid=sessao-1; _csrf=csrf-1',
    usuario: 'lucas-barbara', oauthUsuario: 'lucas-barbara', fetch: fetchFn,
    registroOpcoes: registroTmp() };
  return { opcoes, createCalls: () => createCalls };
}

test('CTO04: cacheProduto nao devolve titularidade sem duravel/sessao', async () => {
  ml.__limparCacheMlParaTeste();
  const c = cenarioCentral('tag-cto04-' + (++seq));
  const r1 = await ml.produtoPorLinkMl('https://meli.la/23SSafv', c.opcoes);
  assert.equal((r1.produto || r1.produtos[0]).titularidadeComprovada, true);
  const chamadas1 = c.createCalls();
  assert.ok(chamadas1 >= 1);
  // Remove o registro duravel e troca a sessao: cache nao pode
  // devolver titularidadeComprovada sem nova verificacao.
  fs.rmSync(c.opcoes.registroOpcoes.arquivo, { force: true });
  const r2 = await ml.produtoPorLinkMl('https://meli.la/23SSafv',
    Object.assign({}, c.opcoes, { cookie: 'ssid=sessao-2; _csrf=csrf-2' }));
  assert.ok(c.createCalls() > chamadas1,
    'segunda sessao sem duravel exige nova chamada ao createLink');
  // A nova verificacao (redirect confere) re-registra e comprova.
  assert.equal((r2.produto || r2.produtos[0]).titularidadeComprovada, true);
  // Mesma sessao, duravel removido de novo: releitura obrigatoria.
  const chamadas2 = c.createCalls();
  fs.rmSync(c.opcoes.registroOpcoes.arquivo, { force: true });
  const r3 = await ml.produtoPorLinkMl('https://meli.la/23SSafv',
    Object.assign({}, c.opcoes, { cookie: 'ssid=sessao-2; _csrf=csrf-2' }));
  assert.ok(c.createCalls() > chamadas2,
    'cache hit sem registro duravel nao comprova: reverifica');
  assert.equal((r3.produto || r3.produtos[0]).titularidadeComprovada, true);
});

test('CTO05: keyword so comprova candidato com atestacao do proprio link/alvo', async () => {
  ml.__limparCacheMlParaTeste();
  const card = (item, cat, titulo) => ({
    metadata: { product_id: cat },
    components: [
      { type: 'title', title: { text: titulo } },
      { type: 'price', price: { current_price: { value: 100 },
        original_price: { value: 150 } } },
      { type: 'picture', pictures: [{ id: '123-MLB456_1' }] },
      { type: 'link', target: '/p/' + cat +
        '?pdp_filters=item_id:' + item + '&wid=' + item },
    ] });
  const dados = { polycard_client_model: { polycards: [
    card(ITEM, CAT, 'Produto Keyword Atestado'),
    card('MLB9999999999', 'MLB88888888', 'Produto Keyword Sem Origem'),
  ] } };
  const fetchKw = async (url, init) => {
    const u = String(url);
    if (u.includes('/affiliate-program/api/hub/search'))
      return resp(200, dados);
    if (u.includes('createLink')) {
      const urls = JSON.parse(init.body).urls;
      return resp(200, { urls: urls.map((x) => x.includes(ITEM)
        ? { url: x, short_url: 'https://meli.la/KwAtestado' }
        : { short_url: 'https://meli.la/KwSemOrigem' }) });
    }
    return resp(403, {});
  };
  const lista = await ml.buscarProdutosMercadoLivre('produto keyword', 20, {
    etiqueta: 'tag-cto05-' + (++seq),
    cookie: 'ssid=ficticio; _csrf=ficticio', usuario: 'lucas-barbara',
    registroOpcoes: registroTmp(), fetchFn: fetchKw });
  assert.equal(lista.length, 2);
  const atestado = lista.find((p) => p.itemId === ITEM);
  const semOrigem = lista.find((p) => p.itemId === 'MLB9999999999');
  assert.equal(atestado.titularidadeComprovada, true);
  assert.equal(atestado.linkAfiliado, 'https://meli.la/KwAtestado');
  assert.equal(semOrigem.titularidadeComprovada, false,
    'diagnostico positivo do candidato A nao prova o candidato B');
  assert.ok(semOrigem.motivoTitularidade);
});
