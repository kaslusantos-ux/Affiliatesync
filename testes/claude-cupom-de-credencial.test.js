'use strict';
// Regressao 2026-12-25 (revisao Claude 2): cupom, De calculado Shopee, credencial.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ml = require('../mercadolivreApi');
const cred = require('../credenciaisUsuario');
const usuariosConsultados = [];
cred.obterAsync = async (usuario) => { usuariosConsultados.push(usuario); return {}; };
ml.produtoPorLinkMl = async () => ({ produto: { preco: 67.6, precoAntigo: 145 } });
const wa = require('../whatsappAuto');
const uniq = Date.now().toString(36);

const motorTeste = require('../precoMotor');
const cupomInfoTeste = { codigo: 'CASA10', marketplace: 'mercadolivre', usuario: 'lucas-barbara', validade: '2099-12-31' };
async function mensagemAposReconfirmar(oferta) {
  await wa.__reconfirmarMlParaTeste(oferta, async () => ({
    titulo: 'Fone Inova', itemId: 'MLB123456', preco: 67.6, precoAntigo: 145,
    fonteDe: 'hub-ml-item-exato',
    cupom: oferta.cupom && !/nenhum|sem cupom/i.test(oferta.cupom) ? oferta.cupom : null,
    cupomInfo: oferta.cupomInfo || null
  }), 'lucas-barbara');
  return oferta.mensagemPronta;
}
function ofertaBase(extra) {
  const base = Object.assign({
    titulo: 'Fone Inova', marketplace: 'mercadolivre', itemId: 'MLB123456',
    fonteDe: 'hub-ml-item-exato', preco: 67.6, precoAntigo: 145,
    link: 'https://meli.la/1CqM2Hn', linkAfiliado: 'https://meli.la/1CqM2Hn',
    _usuario: 'lucas-barbara',
    mensagemPronta: 'Fone Inova\n\nPor R$ 67,60\n\nhttps://meli.la/1CqM2Hn',
  }, extra || {});
  if (base.cupom && !/nenhum|sem cupom/i.test(base.cupom) && !base.cupomInfo) {
    base.cupomInfo = cupomInfoTeste;
  }
  base.precoSnapshot = motorTeste.normalizarOferta(base);
  return base;
}

test('1a. cupom do campo da oferta e preservado uma vez', async () => {
  const msg = await mensagemAposReconfirmar(ofertaBase({ cupom: 'CASA10' }));
  assert.equal((msg.match(/CASA10/g) || []).length, 1, msg);
  assert.match(msg, /Cupom: CASA10/);
});

test('1b. frase "Use o cupom no anuncio" nao vira cupom', async () => {
  const msg = await mensagemAposReconfirmar(ofertaBase({
    mensagemPronta: 'Fone Inova\n\nUse o cupom no anúncio\n\nPor R$ 67,60\n\nhttps://meli.la/1CqM2Hn',
  }));
  assert.doesNotMatch(msg, /Cupom:/, msg);
});

test('1c. "Cupom de R$ 10 OFF: CASA10" nao extrai codigo de frase', async () => {
  const msg = await mensagemAposReconfirmar(ofertaBase({
    mensagemPronta: 'Fone Inova\n\nCupom de R$ 10 OFF: CASA10\n\nPor R$ 67,60\n\nhttps://meli.la/1CqM2Hn',
  }));
  assert.doesNotMatch(msg, /Cupom:/, msg);
});

test('1d. campo Nenhum / Sem cupom / vazio e ignorado', async () => {
  for (const cupom of ['Nenhum', 'Sem cupom', 'sem cupom', 'nenhum', '']) {
    const msg = await mensagemAposReconfirmar(ofertaBase({ cupom }));
    assert.doesNotMatch(msg, /Cupom:/, cupom + ' -> ' + msg);
  }
});

test('1e. linha "Cupom: CODIGO" so no texto nao e prova (OS-001D)', async () => {
  const msg = await mensagemAposReconfirmar(ofertaBase({
    mensagemPronta: 'Fone Inova\n\nPor R$ 67,60\n\nCupom: CASA10\n\nhttps://meli.la/1CqM2Hn',
  }));
  assert.doesNotMatch(msg, /Cupom:/, msg);
});

test('2. sem De calculado da Shopee (tela, fase1 e whatsapp)', () => {
  const raiz = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(raiz, 'public', 'index.html'), 'utf8');
  assert.doesNotMatch(html, /priceDiscountRate\/100/);
  const core = fs.readFileSync(path.join(raiz, 'public', 'js', 'app', 'core.js'), 'utf8');
  assert.doesNotMatch(core, /centavosDe|valorCentavos/); assert.match(core, /dados comerciais normalizados pelo/);
  const waSrc = fs.readFileSync(path.join(raiz, 'whatsappAuto.js'), 'utf8');
  assert.doesNotMatch(waSrc, /priceDiscountRate\/100/);
});

test('3. camadas antigas nunca consultam lucas-barbara p/ outra conta', async () => {
  usuariosConsultados.length = 0;
  const ofertas = [{
    titulo: 'Fone Inova', preco: 67.6, link: 'https://meli.la/fone3' + uniq,
    imagem: 'https://http2.mlstatic.com/b.jpg',
    mensagemPronta: 'Fone Inova\n\nPor R$ 67,60\n\nhttps://meli.la/fone3' + uniq,
  }];
  await wa.enviarLote(ofertas, { simulacao: true, usuario: 'mariana', pularVerificacaoPreco: true });
  assert.ok(!usuariosConsultados.includes('lucas-barbara'),
    'consultou: ' + usuariosConsultados.join(','));
  const waSrc = fs.readFileSync(path.join(__dirname, '..', 'whatsappAuto.js'), 'utf8');
  assert.doesNotMatch(waSrc, /\|\|\s*'lucas-barbara'/, 'nenhum fallback lucas-barbara no whatsappAuto');
});
