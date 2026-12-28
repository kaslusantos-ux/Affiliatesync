'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ml = require('../mercadolivreApi');
const motor = require('../precoMotor');
const filaUsuario = require('../filaUsuario');

const raiz = path.join(__dirname, '..');
const ler = (f) => fs.readFileSync(path.join(raiz, f), 'utf8');

function snapEdge() {
  return motor.normalizarOferta({
    titulo: 'Motorola Edge 60 Fusion', marketplace: 'mercadolivre',
    itemId: 'MLB1234567890', preco: 1799.10, precoAntigo: 3299,
    fonteDe: 'hub-ml-card', fontePreco: 'hub-ml-card',
    linkAfiliado: 'https://meli.la/edge'
  });
}

test('legado: snapshot sem Pix manda, dados velhos nao ressuscitam Pix/centavos', async () => {
  const snap = snapEdge();
  assert.equal(snap.precoCentavos, 179910);
  assert.equal(snap.condicaoPagamento, null);
  const item = {
    selecionada: true, estado: 'pendente', precoSnapshot: snap,
    p: {
      titulo: snap.titulo, marketplace: 'mercadolivre',
      itemId: 'MLB1234567890', preco: 1799.00, precoCentavos: 179900,
      condicaoPagamento: { tipo: 'pix', fonte: 'pagina-ml' },
      precoSnapshot: snap,
      dadosComerciais: {
        precoCentavos: 179900,
        condicaoPagamento: { tipo: 'pix', rotulo: 'Pix' }
      },
      rotuloPreco: 'Por R$ 1.799,00 no Pix'
    }
  };
  const [saneado] = await filaUsuario.sanearAprovacoes([item], 'lucas-barbara');
  assert.equal(saneado.p.precoCentavos, 179910);
  assert.equal(saneado.p.condicaoPagamento, null);
  assert.equal(saneado.p.dadosComerciais.condicaoPagamento, null);
  assert.equal(saneado.p.dadosComerciais.precoCentavos, 179910);
  assert.ok(!/Pix/.test(saneado.p.rotuloPreco));
  assert.equal(saneado.exigeNovaAprovacao, true);
  assert.equal(saneado.motivoNovaAprovacao, 'snapshot_legado_divergente');
});

test('enriquecer: pagina inteira nao trunca centavos do snapshot', async () => {
  const html = '<div class="ui-pdp-price">' +
    '<span class="andes-money-amount"><span class="andes-money-amount__fraction">1.799</span>' +
    '<span class="andes-money-amount__cents">00</span></span>' +
    '<p class="ui-pdp-price__subtitles"><span>no Pix</span></p></div>' +
    '<span>MLB1234567890</span>';
  const fetchFn = async () => ({
    ok: true, status: 200,
    url: 'https://www.mercadolivre.com.br/produto/p/MLB12345678?pdp_filters=item_id:MLB1234567890',
    headers: { get: () => null }, text: async () => html
  });
  const oferta = {
    titulo: 'Motorola Edge 60 Fusion', marketplace: 'mercadolivre',
    itemId: 'MLB1234567890', catalogoId: 'MLB12345678',
    preco: 1799.10, precoAntigo: 3299, fonteDe: 'hub-ml-card',
    fontePreco: 'hub-ml-card', linkAfiliado: 'https://meli.la/edge',
    link: 'https://meli.la/edge', titularidadeComprovada: true,
    precoSnapshot: snapEdge()
  };
  const enriquecida = await ml.enriquecerOfertaMl(oferta, {}, fetchFn);
  assert.equal(enriquecida.precoSnapshot.precoCentavos, 179910);
  assert.ok(enriquecida.mensagemProposta.includes('R$ 1.799,10'));
});

test('fonte unica e fluxos atomicos (contratos)', () => {
  const core = ler('public/js/app/core.js');
  assert.ok(core.includes('temSnap ? (snap.condicaoPagamento || null)'));
  const server = ler('server.js');
  assert.ok(server.includes('incondicionalComprovado'));
  assert.ok(server.includes('shopee-api-offerLink-conta'));
  assert.ok(server.includes('linkExistente'));
  assert.ok(server.includes('reutilizado: true'));
  const operacao = ler('public/js/app/operacao.js');
  assert.ok(!operacao.includes('toque em Aprovar selecionadas novamente'));
  assert.ok(operacao.includes('Aprovacao explicita da previa JA exibida'));
  assert.ok(operacao.includes('linkExistente: p.offerLink'));
  const css = ler('public/css/prototipo.css');
  assert.ok(css.includes('.thumb{overflow:hidden'));
  const index = ler('public/index.html');
  assert.ok(index.includes('os001d-integral-25'));
});
