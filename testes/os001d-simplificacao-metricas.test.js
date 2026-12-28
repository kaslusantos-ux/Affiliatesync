'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { norm } = require('../garimpoPlataformas');

// CTO simplificacao: metricas comerciais e foto sao informativas;
// operador decide. Identidade/preco/link/titularidade seguem obrigatorios.
test('sem foto e metricas zeradas/ausentes nao bloqueia selecao', () => {
  const r = norm({
    titulo: 'Produto Teste', preco: 49.9, imagem: '',
    linkAfiliado: 'https://meli.la/abc123', titularidadeComprovada: true,
    itemId: 'MLB1234567890', vendas: 0, avaliacao: 0,
    comissaoPercentual: 0, percentualOff: 0
  }, 'mercadolivre');
  assert.equal(r.selecionavel, true, r.motivoBloqueio || '');
  assert.equal(r.motivoBloqueio, null);
});

test('obrigatorias preservadas: sem preco ou titularidade bloqueia', () => {
  const semPreco = norm({
    titulo: 'Produto Teste', preco: 0,
    linkAfiliado: 'https://meli.la/abc123', titularidadeComprovada: true
  }, 'mercadolivre');
  assert.equal(semPreco.selecionavel, false);
  const semTitularidade = norm({
    titulo: 'Produto Teste', preco: 49.9,
    linkAfiliado: 'https://meli.la/abc123', titularidadeComprovada: false
  }, 'mercadolivre');
  assert.equal(semTitularidade.selecionavel, false);
});

test('elegibilidade UI nao exige foto', () => {
  const ui = fs.readFileSync(path.join(__dirname, '..', 'public/js/app/operacao.js'), 'utf8');
  const trecho = ui.slice(ui.indexOf('function produtoElegivelGarimpo'),
    ui.indexOf('function itemBloqueadoFila'));
  assert.ok(!trecho.includes('imagemProduto'), trecho);
});
