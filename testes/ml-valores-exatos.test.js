'use strict';
// Regressao 2026-12-25 (Lucas): valores errados no lote ML.
// Geladeira real De 4.230 / Por 3.725,90 saiu sem De e Por 3.725;
// fone real De 145 / Por 67,60 saiu De 169 (semelhante/antigo);
// Midea real Por 1.189 saiu 1.129 (valor guardado); Oster Por 729 sem De.
const test = require('node:test');
const assert = require('node:assert/strict');
const ml = require('../mercadolivreApi');
const wa = require('../whatsappAuto');
const motorTeste = require('../precoMotor');
function comSnapshot(o){ o.linkAfiliado=o.linkAfiliado||o.link; o.marketplace=o.marketplace||'mercadolivre'; o.precoSnapshot=motorTeste.normalizarOferta(o); o.mensagemAprovada=motorTeste.montarMensagem(o.precoSnapshot); return o; }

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

test('reconfirmacao do lote limpa De/Por antigos; centavo diferente exige nova aprovacao', async () => {
  // OS-001A ajuste CTO: sem tolerancia. Aprovado 3.725,00 x atual 3.725,90
  // nao troca em silencio: exige nova aprovacao.
  await assert.rejects(() => wa.__reconfirmarMlParaTeste(comSnapshot({
    titulo: 'Geladeira Electrolux Frost Free 400l Inverter Inox (if44s)',
    preco: 3725, precoAntigo: 0, marketplace: 'mercadolivre', itemId: 'MLB123456', fonteDe: 'hub-ml-card', link: 'https://meli.la/2dtfgh7',
  }), async () => ({ titulo: 'Geladeira Electrolux Frost Free 400l Inverter Inox (if44s)', itemId: 'MLB123456', fonteDe: 'pagina-ml-bloco', preco: 3725.9, precoAntigo: 4230 })), /nova aprovação/);
  const oferta = comSnapshot({
    titulo: 'Geladeira Electrolux Frost Free 400l Inverter Inox (if44s)',
    preco: 3725.9, precoAntigo: 4230, itemId: 'MLB123456', fonteDe: 'pagina-ml-bloco',
    link: 'https://meli.la/2dtfgh7',
    mensagemPronta: 'Geladeira Electrolux\n\nPor R$ 3.725,00!\n\nhttps://meli.la/2dtfgh7\n\nEsta oferta pode acabar a qualquer momento!',
  });
  await wa.__reconfirmarMlParaTeste(oferta, async () => ({ titulo: oferta.titulo, itemId: 'MLB123456', fonteDe: 'pagina-ml-bloco', preco: 3725.9, precoAntigo: 4230 }));
  assert.equal(oferta.preco, 3725.9);
  assert.equal(oferta.precoAntigo, 4230);
  assert.doesNotMatch(oferta.mensagemPronta, /Por R\$/);
  const p = wa.montarPayloadOferta(Object.assign({}, oferta, {
    imagem: 'https://http2.mlstatic.com/D_NQ_NP_geladeira.jpg',
  }), { textoPuro: true });
  const t = p.text || p.caption || '';
  assert.match(t, /~De R\$ 4\.230,00~\n\nPor \*R\$ 3\.725,90\* \(11% OFF\)/);
  assert.equal((t.match(/Por \*R\$/g) || []).length, 1);
});

test('OS-001A: De/Por mudou apos aprovacao exige nova aprovacao', async () => {
  const fone = comSnapshot({ titulo: 'Fone Inova', preco: 67.6, precoAntigo: 169, marketplace: 'mercadolivre', itemId: 'MLB123456', fonteDe: 'hub-ml-card', link: 'https://meli.la/1CqM2Hn' });
  await assert.rejects(() => wa.__reconfirmarMlParaTeste(fone, async () => ({ titulo: 'Fone Inova', itemId: 'MLB123456', fonteDe: 'hub-ml-item-exato', preco: 67.6, precoAntigo: 145 })), /nova aprovação/);
  const midea = comSnapshot({ titulo: 'Climatizador Midea AKAF1', preco: 1129, precoAntigo: 0, marketplace: 'mercadolivre', itemId: 'MLB123456', fonteDe: 'hub-ml-card', link: 'https://meli.la/18jNT34' });
  await assert.rejects(() => wa.__reconfirmarMlParaTeste(midea, async () => ({ titulo: 'Climatizador Midea AKAF1', itemId: 'MLB123456', preco: 1189, precoAntigo: null })), /nova aprovação/);
});

test('sem confirmacao do preco exato, bloqueia em vez de enviar errado', async () => {
  const oferta = comSnapshot({ titulo: 'Climatizador Oster', preco: 729, itemId: 'MLB123456', link: 'https://meli.la/2fZmwGU' });
  await assert.rejects(
    () => wa.__reconfirmarMlParaTeste(oferta, async () => null),
    /não confirmado.*bloqueado/i,
  );
});
