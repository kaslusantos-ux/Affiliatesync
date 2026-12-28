'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ml = require('../mercadolivreApi');
const motor = require('../precoMotor');
const envioSeguro = require('../envioSeguro');

function pagina({ de, por, cents, subtitulos = [], extra = '' }) {
  const [frac, cent] = String(por).split('.');
  return `<div class="ui-pdp-price">` +
    (de ? `<s><span class="andes-money-amount--previous"><span class="andes-money-amount__fraction">${de}</span><span class="andes-money-amount__cents">00</span></span></s>` : '') +
    `<span class="andes-money-amount"><span class="andes-money-amount__fraction">${frac}</span>` +
    (cents === null ? '' : `<span class="andes-money-amount__cents">${cent || '00'}</span>`) +
    `</span>` + subtitulos.map((t) =>
      `<p class="ui-pdp-price__subtitles"><span>${t}</span></p>`).join('') +
    extra + `</div>`;
}
function ofertaBase(extra) {
  return Object.assign({
    titulo: 'Produto teste', itemId: 'MLB1234567890',
    catalogoId: 'MLB12345678', marketplace: 'mercadolivre',
    linkAfiliado: 'https://meli.la/teste', link: 'https://meli.la/teste',
    titularidadeComprovada: true
  }, extra || {});
}
function fetchPagina(html) {
  return async () => ({
    ok: true, status: 200,
    url: 'https://www.mercadolivre.com.br/produto/p/MLB12345678?pdp_filters=item_id:MLB1234567890',
    headers: { get: () => null },
    text: async () => html
  });
}

test('extrator: alternativo invertido/absurdo e ou solto sao omitidos', () => {
  const aiwa = ml.extrairPrecosMlHtml(pagina({
    por: '249.00', subtitulos: ['no Pix', 'ou R$ 229,00']
  }));
  assert.equal(aiwa.condicaoPagamento.tipo, 'pix');
  assert.equal(aiwa.precoAlternativo, null);
  const boombox = ml.extrairPrecosMlHtml(pagina({
    por: '1298.61', subtitulos: ['no Pix', 'ou R$ 472,00']
  }));
  assert.equal(boombox.preco, 1298.61);
  assert.equal(boombox.precoAlternativo, null);
  const s26 = ml.extrairPrecosMlHtml(pagina({
    por: '3499.20', subtitulos: ['no Pix', 'ou R$ 3.888,00']
  }));
  assert.equal(s26.preco, 3499.20);
  assert.equal(s26.precoAlternativo, null);
  const a17 = ml.extrairPrecosMlHtml(pagina({
    de: '1.499', por: '920.55',
    subtitulos: ['no Pix', 'ou R$ 969,00', 'em 10x de R$ 96,90 sem juros']
  }));
  assert.equal(a17.precoAlternativo, 969);
  assert.equal(a17.parcelas.quantidade, 10);
});

test('extrator: ou de recomendacao fora dos subtitulos nao entra', () => {
  const d = ml.extrairPrecosMlHtml(pagina({
    por: '1276.00', subtitulos: ['no Pix'],
    extra: '<div class="ui-pdp-recommendations">ou R$ 1.888,00 em 10x de R$ 188,80</div>'
  }));
  assert.equal(d.precoAlternativo, null);
  assert.equal(d.parcelas, null);
});

test('motor: alternativo menor que Pix nunca entra no snapshot/mensagem', () => {
  const snap = motor.normalizarOferta(ofertaBase({
    preco: 249, condicaoPagamento: {
      tipo: 'pix', fonte: 'pagina-ml', precoAlternativo: 229
    }, precoAlternativo: 229
  }));
  assert.equal(snap.precoAlternativoCentavos, null);
  assert.doesNotMatch(motor.montarMensagem(snap), /229/);
});

test('enriquecer: centavos do snapshot nao truncam (Motorola/S26)', async () => {
  const entrada = ofertaBase({
    titulo: 'Motorola Edge 60 Fusion', preco: 1799.10,
    precoOriginal: 3299, fonteDe: 'hub-ml-item-exato'
  });
  const e = await ml.enriquecerOfertaMl(entrada, {},
    fetchPagina(pagina({ de: '3.299', por: '1799', cents: null,
      subtitulos: ['no Pix'] })));
  assert.equal(e.precoSnapshot.precoCentavos, 179910);
  assert.match(e.mensagemProposta, /1\.799,10/);
});

test('enriquecer: preco divergente mantem Garimpo e avisa (A17 azul)', async () => {
  const entrada = ofertaBase({
    titulo: 'Galaxy A17 azul', preco: 1387,
    precoOriginal: 1987, fonteDe: 'hub-ml-item-exato'
  });
  const e = await ml.enriquecerOfertaMl(entrada, {},
    fetchPagina(pagina({ de: '1.987', por: '1276.00',
      subtitulos: ['no Pix', 'ou R$ 1.888,00'] })));
  assert.equal(e.precoSnapshot.precoCentavos, 138700);
  assert.equal(e.precoSnapshot.precoAlternativoCentavos, null);
  assert.match(e.divergenciaLeitura, /1\.387,00.*1\.276,00/);
  assert.equal(e.exigeNovaAprovacao, true);
  assert.doesNotMatch(e.mensagemProposta, /1\.276|1\.888/);
});

test('Shopee: deep link aninhado af_dp resolve identidade exata', async () => {
  const destino = 'https://shopee.com.br/produto-i.123.456';
  const aninhado = 'https://shope.ee/redir?af_dp=' +
    encodeURIComponent('https://s.shopee.com.br/redir?next=' +
      encodeURIComponent(destino));
  const fetchFn = async (url) => ({
    status: 302, headers: { get: () => aninhado }, text: async () => ''
  });
  const r = await envioSeguro.resolverLinkMarketplace(
    'https://s.shopee.com.br/4LDXy5I5u5', { fetchFn });
  assert.equal(r.shopId, '123');
  assert.equal(r.itemId, '456');
});

test('interface: Gerador abre oferta real do card e da fila', () => {
  const operacao = fs.readFileSync(
    path.join(__dirname, '..', 'public/js/app/operacao.js'), 'utf8');
  assert.match(operacao, /produto-gerador/);
  assert.match(operacao, /fila-gerador/);
  assert.match(operacao, /Oferta real do Garimpo/);
  assert.match(operacao, /Oferta real da fila/);
});

test('simulacao: codigo especifico por item nao vira generico', () => {
  const ambiente = fs.readFileSync(
    path.join(__dirname, '..', 'ambienteHomologacao.js'), 'utf8');
  assert.match(ambiente, /status: r\.pulada \? \(r\.codigo \|\| 'bloqueada'\)/);
});
