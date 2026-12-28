'use strict';
const assert = require('assert');
const { parsePreco, precoDaOferta, confirmarPreco } = require('../precoReconfirmacao');
assert.strictEqual(parsePreco('R$ 1.234,56'), 1234.56);
assert.strictEqual(parsePreco(49.9), 49.9);
assert.strictEqual(precoDaOferta({ titulo: 'Produto', msg: 'De R$ 99,90 por R$ 49,90' }), 49.9);
assert.strictEqual(precoDaOferta({ preco: 'R$ 49,90', msg: 'R$ 10,00' }), 49.9);
const oferta = { titulo: 'Produto Teste Longo Para Oferta', preco: 49.9, itemId: 123, shopId: 9 };
assert.strictEqual(confirmarPreco(oferta, [{ itemId: 999, shopId: 9, productName: oferta.titulo, priceMin: 49.9 }]), false);
assert.strictEqual(confirmarPreco(oferta, [{ itemId: 123, shopId: 9, productName: 'Outro', priceMin: 49.9 }]), true);
assert.strictEqual(confirmarPreco({ titulo: oferta.titulo, msg: 'R$ 49,90' }, [{ productName: oferta.titulo, priceMin: 49.9 }]), false); /* OS-001A titulo nao comprova */
assert.strictEqual(confirmarPreco(oferta, [{ itemId: 123, shopId: 9, priceMin: 59.9 }]), false);
console.log('preco-reconfirmacao: ok');
assert.strictEqual(confirmarPreco(oferta, { dados: { data: { productOfferV2: { nodes: [{ itemId: 123, shopId: 9, priceMin: 49.9 }] } } } }), true);
