'use strict';
// Regressao 2026-12-25 (Lucas): valores errados no lote ML.
// Geladeira real De 4.230 / Por 3.725,90 saiu sem De e Por 3.725;
// fone real De 145 / Por 67,60 saiu De 169 (semelhante/antigo);
// Midea real Por 1.189 saiu 1.129 (valor guardado); Oster Por 729 sem De.
const test = require('node:test');
const assert = require('node:assert/strict');
const ml = require('../mercadolivreApi');
const wa = require('../whatsappAuto');

test('De nunca vem de busca por titulo/semelhante', async () => {
  assert.equal(await ml.buscarPrecoAntigoReal('Fone Inova Clip-ear Roxo', 67.6, 'lucas-barbara'), 0);
});

test('pagina exata: De inteiro sem centavos e Por com centavos', () => {
  const html = '<div class="ui-pdp-price"><s class="andes-money-amount andes-money-amount--previous">'
    + '<span class="andes-money-amount__fraction">4.230</span></s>'
    + '<span class="andes-money-amount"><span class="andes-money-amount__fraction">3.725</span>'
    + '<span class="andes-money-amount__cents">90</span></span></div>';
  const r = ml.extrairPrecosMlHtml(html);
  assert.equal(r.precoAntigo, 4230);
  assert.equal(r.preco, 3725.9);
});

test('reconfirmacao do lote troca valor guardado pelo exato e limpa De/Por antigos', async () => {
  const oferta = {
    titulo: 'Geladeira Electrolux Frost Free 400l Inverter Inox (if44s)',
    preco: 3725, precoAntigo: 0,
    link: 'https://meli.la/2dtfgh7',
    mensagemPronta: 'Geladeira Electrolux\n\nPor R$ 3.725,00!\n\nhttps://meli.la/2dtfgh7\n\nEsta oferta pode acabar a qualquer momento!',
  };
  await wa.__reconfirmarMlParaTeste(oferta, async () => ({ preco: 3725.9, precoAntigo: 4230 }));
  assert.equal(oferta.preco, 3725.9);
  assert.equal(oferta.precoAntigo, 4230);
  assert.doesNotMatch(oferta.mensagemPronta, /Por R\$/);
  const p = wa.montarPayloadOferta(Object.assign({}, oferta, {
    imagem: 'https://http2.mlstatic.com/D_NQ_NP_geladeira.jpg',
  }), { textoPuro: true });
  const t = p.text || p.caption || '';
  assert.match(t, /~De R\$ 4\.230,00~\nPor R\$ 3\.725,90/);
  assert.equal((t.match(/Por R\$/g) || []).length, 1);
});

test('fone: De exato 145 substitui 169 guardado; sem De exato sai so Por', async () => {
  const fone = { titulo: 'Fone Inova', preco: 67.6, precoAntigo: 169, link: 'https://meli.la/1CqM2Hn' };
  await wa.__reconfirmarMlParaTeste(fone, async () => ({ preco: 67.6, precoAntigo: 145 }));
  assert.equal(fone.precoAntigo, 145);
  const midea = { titulo: 'Climatizador Midea AKAF1', preco: 1129, precoAntigo: 0, link: 'https://meli.la/18jNT34' };
  await wa.__reconfirmarMlParaTeste(midea, async () => ({ preco: 1189, precoAntigo: null }));
  assert.equal(midea.preco, 1189);
  assert.equal(midea.precoAntigo, null);
});

test('sem confirmacao do preco exato, bloqueia em vez de enviar errado', async () => {
  const oferta = { titulo: 'Climatizador Oster', preco: 729, link: 'https://meli.la/2fZmwGU' };
  await assert.rejects(
    () => wa.__reconfirmarMlParaTeste(oferta, async () => null),
    /não confirmado.*bloqueado/i,
  );
});
