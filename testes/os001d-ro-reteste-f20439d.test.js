'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const motor = require('../precoMotor');
const formato = require('../ofertaFormato');
const garimpo = require('../garimpoPlataformas');
const ml = require('../mercadolivreApi');
const envioSeguro = require('../envioSeguro');

test('Motorola: texto legado nao vence preco estruturado 179910', () => {
  const o = { titulo: 'Motorola Edge 60 Fusion', marketplace: 'mercadolivre',
    itemId: 'MLB1234567890', preco: 1799.10, precoCentavos: 179910,
    precoAntigo: 3299, fonteDe: 'hub-ml-card',
    linkAfiliado: 'https://meli.la/motorola',
    msg: '*Motorola Edge 60 Fusion*\n\n~De R$ 3.299,00~\n\nPor *R$ 1.799,00* (45% OFF) no Pix\n\nhttps://meli.la/motorola' };
  formato.aplicarFormatoOferta(o);
  assert.equal(o.precoSnapshot.precoCentavos, 179910);
  assert.match(o.mensagemProposta, /Por \*R\$ 1\.799,10\*/);
});

test('A17: percentual oficial 39 nao arredonda acima do floor 38', () => {
  const snap = motor.normalizarOferta({ titulo: 'Galaxy A17', marketplace: 'mercadolivre',
    itemId: 'MLB1234567890', preco: 920.55, precoAntigo: 1499,
    fonteDe: 'pagina-ml-bloco', percentualOff: 39, fontePercentual: 'pagina-ml',
    linkAfiliado: 'https://meli.la/a17' });
  assert.equal(snap.percentualOff, 38);
  const r = garimpo.norm({ titulo: 'Galaxy A17', itemId: 'MLB1234567890',
    preco: 920.55, precoAntigo: 1499, fonteDe: 'pagina-ml-bloco',
    percentualOff: 39, fontePercentual: 'pagina-ml',
    linkAfiliado: 'https://meli.la/a17', imagem: 'https://img/x.jpg' }, 'mercadolivre');
  assert.equal(r.percentualOff, 38);
  assert.equal(r.dadosComerciais.percentualOff, 38);
});

test('A17 extrator: alternativo sem centavos e parcelas', () => {
  const html = '<div class="ui-pdp-price"><s><span class="andes-money-amount--previous">' +
    '<span class="andes-money-amount__fraction">1.499</span>' +
    '<span class="andes-money-amount__cents">00</span></span></s>' +
    '<span class="andes-money-amount__fraction">920</span>' +
    '<span class="andes-money-amount__cents">55</span><p>38% OFF no Pix</p>' +
    '<p>ou R$ 969 em 10x de R$ 96,90 sem juros</p></div>';
  const d = ml.extrairPrecosMlHtml(html);
  assert.equal(d.preco, 920.55);
  assert.equal(d.precoAlternativo, 969);
  assert.deepEqual(d.parcelas, { quantidade: 10, valor: 96.9, semJuros: true });
});

test('reconfirmacao: titulo Hub x pagina mesmo item nao bloqueia', () => {
  const base = { marketplace: 'mercadolivre', itemId: 'MLB1234567890',
    preco: 920.55, precoAntigo: 1499, fonteDe: 'pagina-ml-bloco',
    condicaoPagamento: { tipo: 'pix', fonte: 'pagina-ml', precoAlternativo: 969,
      parcelas: { quantidade: 10, valor: 96.9, semJuros: true } },
    precoAlternativo: 969, linkAfiliado: 'https://meli.la/a17' };
  const aprovado = motor.normalizarOferta({ ...base, titulo: 'Samsung Galaxy A17 5G Preto' });
  const atual = motor.normalizarOferta({ ...base,
    titulo: 'Celular Samsung Galaxy A17, 128GB, 4GB RAM - Preto' });
  assert.equal(motor.compararAprovado(aprovado, atual).ok, true);
  const semItem = motor.normalizarOferta({ ...base, itemId: null, titulo: 'Outro' });
  assert.ok(motor.compararAprovado(aprovado, semItem).divergencias.includes('titulo'));
});

test('Shopee: deep link aninhado allowlisted resolve identidade exata', async () => {
  const destino = 'https://shopee.com.br/produto-i.123456.789012';
  const fetchFn = async () => ({ status: 302, headers: { get: (n) =>
    n === 'location' ? 'https://shopee.com.br/verify?af_android_url=' +
      encodeURIComponent(destino) : null } });
  const r = await envioSeguro.resolverLinkMarketplace(
    'https://s.shopee.com.br/4LDXy5I5u5', { fetchFn, usuario: 'lucas-barbara' });
  assert.equal(r.shopId, '123456');
  assert.equal(r.itemId, '789012');
});

test('UI: erro fila renderiza, botao todas abas, gerador preserva link', () => {
  const core = fs.readFileSync(path.join(__dirname, '..', 'public/js/app/core.js'), 'utf8');
  const op = fs.readFileSync(path.join(__dirname, '..', 'public/js/app/operacao.js'), 'utf8');
  assert.match(core, /filaErroPersistencia = erro\.message[\s\S]{0,120}render\(\)/);
  assert.match(op, /abrirGerador\(null, \{ link: link \}\)/);
  assert.match(op, /value="' \+ esc\(E\.geradorLink/);
  assert.ok(op.indexOf('fila-salvar-novamente') > op.indexOf("E.lotTab, 'lotes-aba'"));
});
