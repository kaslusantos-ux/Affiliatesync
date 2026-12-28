'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const ml = require('../mercadolivreApi');
const registroOperacional = require('../registroOperacional');

// Forma real do card Hub: permalink so-catalogo (/p/MLB<cat>, sem
// pdp_filters) e item exato em campo proprio do card. createLink
// short-only (sem origem declarada) e redirect do candidato gerado
// resolvendo so para o item (produto). A prova e o redirect exato;
// o registro precisa receber o par esperado (item+catalogo do card)
// para a correspondencia alvo-catalogo, sem completar a evidencia
// (que continua so com o item observado).
function fetchKw(destinoRedirect) {
  return async (url) => {
    url = String(url);
    if (url.includes('/hub/search')) return { ok: true, status: 200,
      headers: { get: () => null },
      json: async () => ({ polycard_client_model: { polycards: [{
        title: { text: 'Garrafa Termica Exemplo 1L' },
        current_price: { value: 50 },
        permalink: 'https://www.mercadolivre.com.br/garrafa/p/MLB11111111',
        item_id: 'MLB22222222',
        pictures: [{ url: 'https://http2.mlstatic.com/x.jpg' }]
      }] } }) };
    if (url.includes('createLink')) return { ok: true, status: 200,
      headers: { get: () => null },
      json: async () => ({ urls: [{ short_url: 'https://meli.la/abc123' }] }) };
    if (url.includes('meli.la')) return { status: 302,
      headers: { get: (h) => h === 'location' ? destinoRedirect : null },
      text: async () => '', url };
    return { ok: true, status: 200, headers: { get: () => null },
      json: async () => ({}), text: async () => '', url };
  };
}
const OPCOES = (registro) => ({ etiqueta: 'tag-babi',
  cookie: 'ssid=x; _csrf=y', usuario: 'lucas-barbara',
  registroOpcoes: registro });

test('ML keyword alvo so-catalogo + redirect so-item exato comprova', async () => {
  ml.__limparCacheMlParaTeste();
  const registro = { arquivo: '/tmp/os001d-kw-cat-' + Date.now() + '.json' };
  const fetchFn = fetchKw(
    'https://produto.mercadolivre.com.br/MLB-22222222-garrafa-_JM?matt_word=tag-babi');
  const lista = await ml.buscarProdutosMercadoLivre('garrafa', 5,
    { ...OPCOES(registro), fetchFn }, fetchFn);
  const p = lista[0];
  assert.equal(p.itemId, 'MLB22222222');
  assert.equal(p.catalogoId, 'MLB11111111');
  assert.equal(p.titularidadeComprovada, true, JSON.stringify(p));
  assert.ok(!p.erroLink, p.erroLink);
});

test('ML keyword redirect confere mas registro falha: diag verdadeiro, bloqueado', async () => {
  ml.__limparCacheMlParaTeste();
  const registro = { arquivo: '/tmp/os001d-kw-cat2-' + Date.now() + '.json' };
  // Mesmo curto ja registrado para outra conta: conflito duravel.
  await registroOperacional.salvarLink({
    link: 'https://meli.la/abc123', usuario: 'outra-conta',
    marketplace: 'mercadolivre', itemId: 'MLB22222222',
    catalogoId: 'MLB11111111', etiqueta: 'outra-tag',
    evidencia: null, comprovacao: 'sem_comprovacao',
    fonte: 'teste', geradoEm: new Date().toISOString()
  }, registro);
  const fetchFn = fetchKw(
    'https://produto.mercadolivre.com.br/MLB-22222222-garrafa-_JM?matt_word=tag-babi');
  const lista = await ml.buscarProdutosMercadoLivre('garrafa', 5,
    { ...OPCOES(registro), fetchFn }, fetchFn);
  const p = lista[0];
  assert.equal(p.titularidadeComprovada, false, JSON.stringify(p));
  assert.equal(p.diagnosticoTitularidadeDetalhe[0].codigo,
    'redirect_confere_registro_falhou', JSON.stringify(p.diagnosticoTitularidadeDetalhe));
  assert.equal(p.diagnosticoTitularidadeDetalhe[0].origemAtestada, false);
});
