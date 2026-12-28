'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const ml = require('../mercadolivreApi');
const cand = ml.__candidatoHubTituloMlParaTeste;

// Logs >15min: Hub titulo match preco 698.40 IDs exatos, cadeia
// captcha/401/enriquecer preco 0 bloqueava 44s. Snapshot aprovado
// so-catalogo + card Hub provando par catalogo+item reconfirma.
test('reconfirmacao: snapshot so-catalogo aceita par item+catalogo do card Hub', () => {
  const c = cand([{
    id: 'MLB29736240', itemId: 'MLB5523722395', catalogoId: 'MLB29736240',
    titulo: 'Moto G34 5G 128GB', preco: 698.40,
    urlOriginal: 'https://www.mercadolivre.com.br/p/MLB29736240?pdp_filters=item_id:MLB5523722395'
  }], { itemId: '', catalogoId: 'MLB29736240' }, 'Moto G34 5G 128GB');
  assert.ok(c);
  assert.equal(c.itemId, 'MLB5523722395');
  assert.equal(c.catalogoId, 'MLB29736240');
  assert.equal(c.preco, 698.40);
});

test('reconfirmacao: catalogo sozinho sem item do card nao inventa item', () => {
  const c = cand([{
    id: 'MLB29736240', titulo: 'Moto G34 5G 128GB', preco: 698.40,
    urlOriginal: 'https://www.mercadolivre.com.br/p/MLB29736240'
  }], { itemId: '', catalogoId: 'MLB29736240' }, 'Moto G34 5G 128GB');
  assert.equal(c, null);
});

test('reconfirmacao: dois itens divergentes no card bloqueiam', () => {
  const c = cand([{
    id: 'MLB1111111111', itemId: 'MLB2222222222', catalogoId: 'MLB29736240',
    titulo: 'Moto G34 5G 128GB', preco: 698.40,
    urlOriginal: 'https://www.mercadolivre.com.br/p/MLB29736240?pdp_filters=item_id:MLB2222222222'
  }], { itemId: '', catalogoId: 'MLB29736240' }, 'Moto G34 5G 128GB');
  assert.equal(c, null);
});

test('reconfirmacao: titulo divergente com catalogo nao aceita semelhante', () => {
  const c = cand([{
    id: 'MLB29736240', itemId: 'MLB5523722395', catalogoId: 'MLB29736240',
    titulo: 'Capinha Moto G34 Transparente', preco: 29.90,
    urlOriginal: 'https://www.mercadolivre.com.br/p/MLB29736240?pdp_filters=item_id:MLB5523722395'
  }], { itemId: '', catalogoId: 'MLB29736240' }, 'Moto G34 5G 128GB');
  assert.equal(c, null);
});

test('reconfirmacao producao: identidade conhecida sem cadeia captcha/produtoPorLink', () => {
  const wa = fs.readFileSync(path.join(__dirname, '..', 'whatsappAuto.js'), 'utf8');
  assert.match(wa, /validarEvidenciaTitularidade\(ev/);
  assert.match(wa, /hubSemDe\|\|hubSemCondicao/);
  assert.match(wa, /Pagina captcha\/401\/preco 0 nao invalida Hub exato/);
  // Bloco identidade conhecida nao chama produtoPorLinkMl.
  const trecho = wa.slice(wa.indexOf('Identidade aprovada conhecida'),
    wa.indexOf('else{\n        var ml=require'));
  assert.ok(!trecho.includes('produtoPorLinkMl(link'), trecho.slice(0, 400));
});
