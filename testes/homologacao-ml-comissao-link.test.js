'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const ml = require('../mercadolivreApi');
const h = ml.__homologacaoMl;

test('comissao real sai do polycard do Hub, desconto nao vira comissao', () => {
  assert.equal(h.comissaoDoObjeto({components:[{text:'10% de comissao'}]}), 10);
  assert.equal(h.comissaoDoObjeto({affiliate:{commission_percentage:7.5}}), 7.5);
  assert.equal(h.comissaoDoObjeto({text:'50% OFF'}), null);
  assert.equal(h.comissaoDoObjeto({text:'sem comissao informada'}), null);
});

test('ids do multivitaminico: catalogo e item do wid', () => {
  const ids = h.extrairIdsMl('https://www.mercadolivre.com.br/p/MLB21555776?pdp_filters=item_id%3AMLB5872061294&wid=MLB5872061294');
  assert.equal(ids.catalogoId, 'MLB21555776');
  assert.equal(ids.itemId, 'MLB5872061294');
});

test('bolsa: escolhe produto do Hub por titulo e preco, rejeita outro', () => {
  const bolsa = {titulo:'Kit 3 Pecas Bolsa Feminina Transversal Alca Removivel', preco:75.39};
  const lista = [
    {titulo:'Tenis Masculino Corrida', preco:75.39, comissaoPercentual:5},
    {titulo:'Kit 3 Pecas Bolsa Feminina Transversal', preco:76.9, comissaoPercentual:12}
  ];
  const escolhido = h.escolherProdutoHub(lista, bolsa);
  assert.equal(escolhido.comissaoPercentual, 12);
  assert.equal(h.escolherProdutoHub([lista[0]], bolsa), null);
});

test('mensagem leva o link afiliado proprio, nunca o longo', () => {
  const msg = h.mensagemComLink({titulo:'Bolsa Feminina', preco:75.39, linkAfiliado:'https://meli.la/abc123'});
  assert.match(msg, /meli\.la\/abc123/);
  assert.match(msg, /75,39/);
  const sem = h.mensagemComLink({titulo:'Bolsa Feminina', preco:75.39, linkAfiliado:null});
  assert.doesNotMatch(sem, /mercadolivre\.com\.br/);
});

test('multivitaminico: expande titulo, preco e foto do destino', async () => {
  const destino = 'https://www.mercadolivre.com.br/p/MLB21555776?wid=MLB5872061294';
  const html = '<meta property="og:title" content="Multivitaminico Growth Supplements 120 capsulas">'
    + '<meta property="og:image" content="https://http2.mlstatic.com/foto.jpg">'
    + '<meta property="product:price:amount" content="59.90">';
  const fetchFn = async () => ({url: destino, text: async () => html});
  const p = await h.expandirDestino('https://meli.la/1iak3w1', {}, fetchFn);
  assert.match(p.titulo, /Multivitaminico Growth/);
  assert.equal(p.preco, 59.9);
  assert.match(p.imagem, /foto\.jpg/);
  assert.equal(p.comissaoPercentual, null);
  assert.equal(p.linkAfiliado, null);
});
