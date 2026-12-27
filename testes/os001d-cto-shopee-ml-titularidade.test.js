'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const garimpo = require('../garimpoPlataformas');
const motor = require('../precoMotor');
const filaUsuario = require('../filaUsuario');
const { snapshotAtualShopee } = require('../verificarOperacional');
const { evidenciaAtualDoNode } = require('../precoReconfirmacao');

const bolsa = (over) => Object.assign({
  productName: 'Bolsa Térmica de Grande Capacidade',
  shopName: 'Luxor Comercial', itemId: 111, shopId: 222,
  imageUrl: 'https://exemplo.invalid/bolsa.jpg',
  offerLink: 'https://s.shopee.com.br/bolsa-luxor',
  productLink: 'https://shopee.com.br/product/222/111',
  price: 22.99, priceMin: 22.99, priceMax: 75, priceDiscountRate: 69
}, over || {});

test('RO-001 Shopee Bolsa Luxor: De/Por/% sem faixa indevida', () => {
  for (const node of [
    bolsa(),
    bolsa({ priceMax: 22.99, priceBeforeDiscount: 75 }),
    bolsa({ priceMax: 22.99, priceMinBeforeDiscount: 75, priceMaxBeforeDiscount: 75 })
  ]) {
    const r = garimpo.norm(node, 'shopee');
    assert.equal(r.tipoPreco, 'por');
    assert.equal(r.rotuloDe, 'De R$ 75,00');
    assert.equal(r.rotuloPreco, 'Por R$ 22,99 (69% OFF)');
    assert.equal(r.precoSnapshot.precoCentavos, 2299);
    assert.equal(r.precoSnapshot.precoOriginalCentavos, 7500);
    assert.equal(r.precoSnapshot.percentualOff, 69);
    assert.match(r.mensagemPronta, /~De R\$ 75,00~/);
    assert.match(r.mensagemPronta, /Por \*R\$ 22,99\* \(69% OFF\)/);
    assert.doesNotMatch(r.mensagemPronta, /A partir de/);
  }
});

test('Shopee preco unico com desconto sem original: Por+% sem De fabricado', () => {
  const r = garimpo.norm(bolsa({ priceMax: 22.99 }), 'shopee');
  assert.equal(r.tipoPreco, 'por');
  assert.equal(r.rotuloDe, null);
  assert.equal(r.rotuloPreco, 'Por R$ 22,99 (69% OFF)');
});

test('Shopee faixa real e sem desconto preservadas', () => {
  const faixa = garimpo.norm(bolsa({
    productName: 'Relógio digital', price: 13.99,
    priceMin: 13.99, priceMax: 28.99, priceDiscountRate: 0
  }), 'shopee');
  assert.equal(faixa.tipoPreco, 'a_partir_de');
  assert.equal(faixa.rotuloPreco, 'A partir de R$ 13,99');
  assert.equal(faixa.rotuloDe, null);
  const sem = garimpo.norm(bolsa({ priceMax: 22.99, priceDiscountRate: 0 }), 'shopee');
  assert.equal(sem.rotuloPreco, 'Por R$ 22,99');
  assert.equal(sem.rotuloDe, null);
  assert.equal(sem.percentualOff, null);
});

test('Bolsa Luxor Garimpo->Gerador/fila->reconfirmacao mesmo snapshot', () => {
  const r = garimpo.norm(bolsa(), 'shopee');
  const proposta = garimpo.propostaComLinkShopee(
    r, 'https://s.shopee.com.br/bolsa-curta',
    'https://shopee.com.br/product/222/111',
    { itemId: '111', shopId: '222' });
  assert.match(proposta.mensagemProposta, /~De R\$ 75,00~/);
  assert.match(proposta.mensagemProposta, /Por \*R\$ 22,99\* \(69% OFF\)/);
  assert.equal(proposta.precoSnapshot.precoOriginalCentavos, 7500);
  const evidencia = evidenciaAtualDoNode(bolsa());
  const atual = snapshotAtualShopee(
    { _usuario: 'lucas-barbara', precoSnapshot: proposta.precoSnapshot },
    { evidenciaAtual: evidencia, itemId: '111', shopId: '222' });
  assert.equal(atual.tipoPreco, 'por');
  assert.equal(atual.precoCentavos, 2299);
  assert.equal(atual.precoOriginalCentavos, 7500);
  assert.equal(atual.percentualOff, 69);
  assert.equal(motor.compararAprovado(proposta.precoSnapshot, atual).ok, true);
});

test('motor direto Shopee nao classifica De comprovado como faixa', () => {
  const snap = motor.normalizarOferta({
    marketplace: 'shopee', titulo: 'Bolsa Térmica de Grande Capacidade',
    itemId: 111, shopId: 222, price: 22.99,
    priceMin: 22.99, priceMax: 75, priceDiscountRate: 69,
    linkAfiliado: 'https://s.shopee.com.br/bolsa-luxor'
  });
  assert.equal(snap.tipoPreco, 'por');
  assert.equal(snap.precoOriginalCentavos, 7500);
  assert.equal(snap.percentualOff, 69);
});

test('servidor desmarca bloqueado sem titularidade e resumo nao conta', async () => {
  const item = {
    selecionada: true, estado: 'pendente',
    p: {
      titulo: 'Galaxy A08', marketplace: 'mercadolivre',
      titularidadeComprovada: false, selecionavel: false,
      motivoBloqueio: 'Não selecionável: titularidade não comprovada.',
      linkAfiliado: 'https://meli.la/1CF8EGX', preco: 977.8
    }
  };
  const saneada = await filaUsuario.sanearAprovacoes([item], 'lucas-barbara');
  assert.equal(saneada[0].selecionada, false);
  assert.equal(filaUsuario.resumoFila(saneada).selecionadas, 0);
  assert.equal(filaUsuario.resumoFila([item]).selecionadas, 0);
});

test('UI bloqueado: Gerador/Lotes/selecao/contador/botoes so elegiveis', () => {
  const src = fs.readFileSync(
    path.join(__dirname, '..', 'public/js/app/operacao.js'), 'utf8');
  assert.match(src, /function itemBloqueadoFila/);
  assert.match(src, /data-action="produto-gerador"[\s\S]{0,160}!elegivel \? ' disabled'/);
  assert.match(src, /data-action="fila-gerador"[\s\S]{0,180}itemBloqueadoFila\(item\) \? ' disabled'/);
  assert.match(src, /itemBloqueadoFila\(item\) \? ' disabled' : ''\) \+\s*' aria-label="Selecionar oferta">/);
  assert.match(src, /campo\.checked && itemBloqueadoFila\(item\)/);
  assert.match(src, /item\.selecionada = campo\.checked && !itemBloqueadoFila\(item\)/);
  assert.match(src, /!itemBloqueadoFila\(x\.item\)/);
  assert.match(src, /data-action="lote-aprovar"' \+\s*\(sel\.length \? '' : ' disabled'\)/);
});

test('ML Perfil Social nao e alvo de createLink nem prova', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'mercadolivreApi.js'), 'utf8');
  assert.match(src, /alvo_social_nao_e_anuncio/);
  assert.match(src, /Perfil Social\/sec\/perfil nunca e alvo nem prova/);
  assert.match(src, /recolete o cookie no tablet em Configurações \(homologação, sem senha\)/);
  assert.doesNotMatch(src, /return \/\^\\\/\(\?:sec\|social\)\\\//);
});
