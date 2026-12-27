'use strict';
// Regressao 2026-12-25 (print Teste Robo): preco repetido no titulo, Por com
// "!" e De real do ML sumindo. Formato aprovado: titulo sem preco em
// negrito, De real riscado quando existe, Por uma unica vez.
const test = require('node:test');
const assert = require('node:assert/strict');
const fmt = require('../ofertaFormato');

const ML = 'https://meli.la/18jNT34';
const URGENCIA = 'Esta oferta pode acabar a qualquer momento!';

test('ML titulo com preco: preco sai do titulo e Por aparece uma vez', () => {
  const t = fmt.formatarMensagemOferta(
    'Climatizador portátil frio Midea AKAF1 branco - R$ 1.129\n\nPor R$ 1.129,00!\n\n' + ML + '\n\n' + URGENCIA
  );
  assert.equal(t, '*Climatizador portátil frio Midea AKAF1 branco*\n\nPor *R$ 1.129,00*\n\n' + ML + '\n\n_' + URGENCIA + '_');
  assert.equal((t.match(/R\$/g) || []).length, 1);
});

test('ML com De real no texto: De preservado, Por uma vez', () => {
  const t = fmt.formatarMensagemOferta(
    'Fone Bluetooth Inova Clip-ear Roxo - R$ 67,60\n~De R$ 169,00~\nPor apenas R$ 67,60!\nhttps://meli.la/1CqM2Hn\n' + URGENCIA,
    { marketplace: 'mercadolivre', itemId: 'MLB123456', fonteDe: 'hub-ml-card', preco: 67.6, precoAntigo: 169 }
  );
  assert.match(t, /^\*Fone Bluetooth Inova Clip-ear Roxo\*\n\n~De R\$ 169,00~\n\nPor \*R\$ 67,60\* \(60% OFF\)\n\nhttps:\/\/meli\.la\/1CqM2Hn\n\n_/);
  assert.equal((t.match(/Por \*R\$/g) || []).length, 1);
  assert.doesNotMatch(t, /Por apenas/);
});

test('ML De real dos campos da oferta entra quando o texto perdeu o De', () => {
  const o = fmt.aplicarFormatoOferta({
    titulo: 'Geladeira Electrolux Frost Free 400l Inverter Inox (if44s) - R$ 3.725',
    preco: 3725,
    precoAntigo: 4459, marketplace: 'mercadolivre', itemId: 'MLB123456', fonteDe: 'hub-ml-card',
    link: 'https://meli.la/2dtfgh7',
    mensagemPronta: 'Geladeira Electrolux Frost Free 400l Inverter Inox (if44s) - R$ 3.725\n\nPor R$ 3.725,00!\n\nhttps://meli.la/2dtfgh7\n\n' + URGENCIA,
  });
  assert.equal(o.titulo, 'Geladeira Electrolux Frost Free 400l Inverter Inox (if44s)');
  assert.match(o.mensagemPronta, /\n\n~De R\$ 4\.459,00~\n\nPor \*R\$ 3\.725,00\* \(16% OFF\)\n\n/);
  assert.equal((o.mensagemPronta.match(/Por \*R\$/g) || []).length, 1);
});

test('ML sem De real nao inventa De e De menor ou igual ao Por sai', () => {
  const semDe = fmt.aplicarFormatoOferta({
    preco: 729, precoAntigo: 0, marketplace: 'mercadolivre', itemId: 'MLB123456', fonteDe: 'hub-ml-card', link: 'https://meli.la/2fZmwGU',
    mensagemPronta: 'Climatizador Oster Portátil 4 em 1 Branco - R$ 729\nPor R$ 729,00!\nhttps://meli.la/2fZmwGU\n' + URGENCIA,
  });
  assert.doesNotMatch(semDe.mensagemPronta, /De R\$/);
  const deErrado = fmt.formatarMensagemOferta('Produto ML\nDe R$ 50,00\nPor R$ 80,00\n' + ML + '\n' + URGENCIA);
  assert.doesNotMatch(deErrado, /De R\$/);
  assert.match(deErrado, /Por \*R\$ 80,00\*/);
});

test('Shopee nao ganha De dos campos (regra Shopee so Por)', () => {
  const o = fmt.aplicarFormatoOferta({
    preco: 39.9, precoAntigo: 79.9, link: 'https://s.shopee.com.br/abc123',
    mensagemPronta: 'Kit Panos de Copa\nPor R$ 39,90\nhttps://s.shopee.com.br/abc123\n' + URGENCIA,
  });
  assert.doesNotMatch(o.mensagemPronta, /De R\$/);
});

test('Por duplicado e preco solto nao repetem', () => {
  const t = fmt.formatarMensagemOferta('Produto ML\nR$ 10,00\nPor R$ 10,00\nPor R$ 10,00!\n' + ML + '\n' + URGENCIA);
  assert.equal((t.match(/R\$/g) || []).length, 1);
  assert.match(t, /Por \*R\$ 10,00\*/);
});

test('preco so no titulo sem centavos vira Por com milhar certo', () => {
  const t = fmt.formatarMensagemOferta('Climatizador Midea AKAF1 - R$ 1.129\n' + ML + '\n' + URGENCIA);
  assert.match(t, /Por \*R\$ 1\.129,00\*/);
  assert.equal((t.match(/R\$/g) || []).length, 1);
});

test('idempotente no formato aprovado', () => {
  const uma = fmt.formatarMensagemOferta('Produto ML - R$ 10\n~De R$ 20,00~\nPor R$ 10,00!\n' + ML + '\n' + URGENCIA);
  assert.equal(fmt.formatarMensagemOferta(uma), uma);
});
