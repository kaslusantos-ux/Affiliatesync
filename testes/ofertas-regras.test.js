const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../public/js/ofertas-regras.js');

const oferta = { id: 'p1', produto: 'Fone X', preco: 80, precoCheio: 100, link: 'https://exemplo.test/p1', loja: 'Loja A', lojaOficial: true, cupom: 'OFICIAL10', cupomOficialRegistrado: true };
const tpl = '{produto}\nDe: {precoCheio}\nPor: {precoComDesconto} ({desconto})\nCupom: {cupom}\nLoja: {lojaOficial}\n{link}';

test('variáveis: preço cheio x com desconto, desconto, cupom e loja oficial', () => {
  const msg = R.aplicarTemplate(tpl, oferta);
  assert.match(msg, /De: R\$ 100,00/); assert.match(msg, /Por: R\$ 80,00 \(20% OFF\)/);
  assert.match(msg, /Cupom: OFICIAL10/); assert.match(msg, /Loja A \(Loja Oficial\)/);
});
test('variáveis ligáveis: desligar some a linha, sem resíduo', () => {
  const msg = R.aplicarTemplate(tpl, oferta, { mostrarPrecoCheio: false, mostrarCupom: false, mostrarLojaOficial: false });
  assert.doesNotMatch(msg, /De:|Cupom:|Loja:|100,00|OFICIAL10/); assert.match(msg, /R\$ 80,00/);
});
test('cupom não oficial/registrado ou expirado nunca entra (não inventar Shopee)', () => {
  assert.equal(R.cupomOficialRegistrado({ cupom: 'SHOPEE10' }), '');
  assert.equal(R.cupomOficialRegistrado({ cupom: 'X', cupomOficial: true }), '');
  assert.equal(R.cupomOficialRegistrado({ cupom: 'X', cupomOficialRegistrado: true, cupomValidade: '2020-01-01' }), '');
  assert.doesNotMatch(R.aplicarTemplate(tpl, { ...oferta, cupomOficialRegistrado: false }), /OFICIAL10|Cupom:/);
});
test('loja oficial só quando marcada; preço cheio inválido some', () => {
  assert.equal(R.variaveisOferta({ ...oferta, lojaOficial: false }).lojaOficial, '');
  assert.equal(R.variaveisOferta({ preco: 100, precoCheio: 90 }).precoCheio, '');
  assert.match(R.aplicarTemplate('{{produto}} {{preco}}', oferta), /Fone X R\$ 80,00/);
});
test('foto oficial reenquadrada sem cortar e sem alterar o produto', () => {
  const r = R.reenquadrarImagem({ largura: 1600, altura: 900 });
  assert.equal(r.semCorte, true); assert.equal(r.produtoAlterado, false);
  assert.equal(r.desenho.largura, 1080); assert.equal(r.desenho.altura, 608);
  assert.ok(r.desenho.y > 0);
  const v = R.reenquadrarImagem({ largura: 600, altura: 1200 }, { margem: 40 });
  assert.equal(v.desenho.altura, 1000); assert.ok(v.desenho.x > 0);
  assert.equal(R.reenquadrarImagem({}), null);
});
test('vários grupos: intervalo entre grupos, sem duplicar, envio bloqueado', () => {
  const plano = R.planejarDisparoGrupos({ ofertas: [oferta, oferta], grupos: [{ id: 'g1' }, { id: 'g2' }], intervaloEntreGruposSeg: 300, intervaloEntreOfertasSeg: 60, inicio: '2026-12-14T12:00:00Z' });
  assert.equal(plano.itens.length, 2); assert.equal(plano.duplicadosDescartados, 2);
  assert.equal(plano.itens[0].agendadoPara, '2026-12-14T12:00:00.000Z');
  assert.equal(plano.itens[1].agendadoPara, '2026-12-14T12:05:00.000Z');
  assert.equal(plano.envioRealBloqueado, true);
  assert.ok(plano.itens.every(i => i.revalidarPreco && i.status === 'aguardando-revalidacao'));
  const ja = R.planejarDisparoGrupos({ ofertas: [oferta], grupos: [{ id: 'g1' }], jaEnviadas: ['p1|g1'] });
  assert.equal(ja.itens.length, 0);
});
test('automático: só monitoradas/aprovadas, cupom só oficial registrado', () => {
  const plano = R.prepararModoAutomatico({ monitoradas: [{ ...oferta, monitorada: true }, { id: 'p2', produto: 'Y', preco: 10 }, { id: 'p3', produto: 'Z', preco: 5, aprovada: true, cupom: 'INVENTADO' }], grupos: [{ id: 'g1' }] });
  assert.equal(plano.itens.length, 2); assert.equal(plano.ignoradasNaoMonitoradas, 1);
  assert.equal(plano.itens.find(i => i.oferta.id === 'p3').cupom, '');
  assert.equal(plano.modo, 'automatico-preparado');
});
test('antes do envio: revalida preço e mantém bloqueio real', () => {
  const item = R.planejarDisparoGrupos({ ofertas: [oferta], grupos: [{ id: 'g1' }] }).itens[0];
  assert.deepEqual(R.validarAntesDoEnvio(item, {}).bloqueios, ['preco-nao-revalidado', 'envio-real-bloqueado']);
  assert.ok(R.validarAntesDoEnvio(item, { precoAtual: 90 }).bloqueios.includes('preco-mudou'));
  const ok = R.validarAntesDoEnvio(item, { precoAtual: 80 });
  assert.equal(ok.podeEnviar, false); assert.deepEqual(ok.bloqueios, ['envio-real-bloqueado']);
});
