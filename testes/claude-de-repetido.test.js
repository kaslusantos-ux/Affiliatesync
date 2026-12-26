'use strict';
// Regressao 2026-12-25 (revisao Claude): De real repetido em outro link
// nao pode ser apagado pelas travas pr28/pr29/pr35. Shopee continua sem De.
const test = require('node:test');
const assert = require('node:assert/strict');

const wa = require('../whatsappAuto');

const msgMl = (link, por) =>
  `*Produto*\n\n~De R$ 145,00~\nPor R$ ${por}\n\n${link}\n\n_Esta oferta pode acabar a qualquer momento!_`;

test('pr28: dois produtos ML diferentes com mesmo De real mantem o De', () => {
  const a = wa.__protegerDePr28(msgMl('https://meli.la/AAAA111', '67,60'));
  const b = wa.__protegerDePr28(msgMl('https://meli.la/BBBB222', '89,90'));
  assert.match(a, /~De R\$ 145,00~/, a);
  assert.match(b, /~De R\$ 145,00~/, b);
});

test('pr29: dois produtos ML diferentes com mesmo De real mantem o De', () => {
  const a = wa.__protegerDePr29(msgMl('https://meli.la/CCCC333', '67,60'));
  const b = wa.__protegerDePr29(msgMl('https://meli.la/DDDD444', '89,90'));
  assert.match(a, /~De R\$ 145,00~/, a);
  assert.match(b, /~De R\$ 145,00~/, b);
});

test('pr35: ML mantem De repetido; Shopee continua sem De', () => {
  assert.equal(typeof wa.__semDePr35, 'function', 'pr35 precisa exportar p/ teste');
  const a = wa.__semDePr35(msgMl('https://meli.la/EEEE555', '67,60'));
  const b = wa.__semDePr35(msgMl('https://meli.la/FFFF666', '89,90'));
  assert.match(a, /~De R\$ 145,00~/, a);
  assert.match(b, /~De R\$ 145,00~/, b);
  const shopee = wa.__semDePr35(
    '*Produto Shopee*\n\n~De R$ 145,00~\nPor R$ 67,60\n\nhttps://s.shopee.com.br/xyz'
  );
  assert.doesNotMatch(shopee, /De R\$/, shopee);
  assert.match(shopee, /Por R\$ 67,60/, shopee);
});
