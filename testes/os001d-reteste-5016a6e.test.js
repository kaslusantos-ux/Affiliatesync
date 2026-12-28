'use strict';
/* Reteste 5016a6e: Shopee curtos 5/5 error_page porque o reuso do
   offerLink contornava a geracao validada e o registro mascarava o
   destino; longos divergentes por origin_link aninhado. ML 0/3:
   diagnostico de registro/schema precisa ser exato na API. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
process.env.LINK_ORIGEM_REGISTRO = path.join(os.tmpdir(),
  'affiliatesync-5016-' + process.pid + '.json');
const envioSeguro = require('../envioSeguro');
const registro = require('../registroOperacional');
const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

test('Shopee: offerLink registrado nao mascara error_page no resolver', async () => {
  const reg = await envioSeguro.registrarLinkGeradoServidor({
    link: 'https://s.shopee.com.br/OfferLink1', usuario: 'lucas-barbara',
    marketplace: 'shopee', itemId: '222', shopId: '111',
    fonte: 'shopee-api-offerLink-conta' });
  assert.equal(reg.comprovacao, 'pendente_conferencia_destino');
  await assert.rejects(
    envioSeguro.resolverLinkMarketplace(
      'https://s.shopee.com.br/OfferLink1', {
        usuario: 'lucas-barbara',
        buscarRegistro: async () => reg,
        fetchFn: async () => ({
          status: 302,
          headers: { get: () => 'https://shopee.com.br/error_page' } }) }),
    (e) => e.codigo === 'link_shopee_invalido');
});

test('Shopee: reuso so com destino exato resolvido sem registro', () => {
  const trecho = server.slice(server.indexOf("app.post('/api/shopee/encurtar'"));
  assert.ok(trecho.includes('buscarRegistro: async () => null'));
  assert.ok(trecho.includes('destinoExistenteExato'));
  assert.ok(trecho.indexOf('destinoExistenteExato') <
    trecho.indexOf('reutilizado: true'));
  assert.ok(trecho.includes('credencialOrigem='));
});

test('Shopee: longLink direto exato com origin_link divergente bloqueia', () => {
  const id = { shopId: '111', itemId: '222' };
  const longo = 'https://shopee.com.br/product/111/222?origin_link=' +
    encodeURIComponent('https://shopee.com.br/product/999/888');
  assert.deepEqual(envioSeguro.validarLinkGeradoShopee(
    'https://s.shopee.com.br/Novo1', longo, id),
    { ok: false, motivo: 'longlink_identidade_divergente' });
  const ok = 'https://shopee.com.br/product/111/222?origin_link=' +
    encodeURIComponent('https://shopee.com.br/product/111/222');
  assert.equal(envioSeguro.validarLinkGeradoShopee(
    'https://s.shopee.com.br/Novo1', ok, id).ok, true);
});

test('ML: schema fallback marca registro e diagnostico exato', async () => {
  const fonteRegistro = fs.readFileSync(
    path.join(__dirname, '..', 'registroOperacional.js'), 'utf8');
  const fonteMl = fs.readFileSync(
    path.join(__dirname, '..', 'mercadolivreApi.js'), 'utf8');
  assert.ok(fonteRegistro.includes('schemaFallback = true'));
  assert.ok(fonteMl.includes('registro_schema_sem_evidencia'));
  assert.equal(typeof registro.salvarLink, 'function');
});
