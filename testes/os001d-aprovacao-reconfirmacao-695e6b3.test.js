'use strict';
/* Reteste 695e6b3: aprovacao coletiva 60 parcial com
   "Cannot set properties of undefined (setting 'p')" e
   simulacao 12/60; ML >15min identidade sem evidencia Hub. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ml = require('../mercadolivreApi');
const raiz = path.join(__dirname, '..');
const ler = (rel) => fs.readFileSync(path.join(raiz, rel), 'utf8');

test('aprovacao coletiva nao usa indice obsoleto da fila', () => {
  const op = ler('public/js/app/operacao.js');
  assert.ok(!op.includes('var item = E.fila[entrada.indice];'),
    'indice antigo quebra quando sync substitui a fila');
  assert.match(op, /chaveItemRevisao\(atual\) === chaveEntrada/);
  assert.match(op, /E\.fila\.indexOf\(item\) < 0/);
});

test('reconfirmacao Hub pagina titulo e tenta termo curto', () => {
  const wa = ler('whatsappAuto.js');
  assert.match(wa, /offset:18/);
  assert.match(wa, /offset:36/);
  assert.match(wa, /palavrasHub\.slice\(0,3\)/);
  assert.match(wa, /\[ml-reconfirmacao-hub\]/);
  // Candidato continua exato: semelhante nao entra.
  const cand = ml.__candidatoHubTituloMlParaTeste;
  assert.equal(cand([{
    id: 'MLB1111111111', itemId: 'MLB1111111111',
    titulo: 'Smartphone Motorola Moto G06 64GB', preco: 698.40,
    urlOriginal: 'https://produto.mercadolivre.com.br/MLB-1111111111-_JM'
  }], { itemId: 'MLB7706950600', catalogoId: 'MLB79484492' },
  'Smartphone Motorola Moto G06 64GB'), null);
  const exato = cand([{
    id: 'MLB79484492', itemId: 'MLB7706950600',
    catalogoId: 'MLB79484492',
    titulo: 'Smartphone Motorola Moto G06 64GB', preco: 698.40,
    urlOriginal: 'https://www.mercadolivre.com.br/p/MLB79484492?pdp_filters=item_id:MLB7706950600'
  }], { itemId: 'MLB7706950600', catalogoId: 'MLB79484492' },
  'Smartphone Motorola Moto G06 64GB');
  assert.ok(exato);
  assert.equal(exato.preco, 698.40);
});
