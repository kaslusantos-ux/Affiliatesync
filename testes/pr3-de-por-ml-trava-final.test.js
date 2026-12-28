'use strict';
// OS-001C saneamento: comportamento no motor central, sem travas legadas.

const assert=require('assert');const wa=require('../whatsappAuto');
assert.strictEqual(wa.__completarDeMlFinal,undefined);
const t=wa.normalizarTextoOferta('Produto Shopee\nPor R$ 10,00\nhttps://s.shopee.com.br/p',{titulo:'Produto Shopee',preco:10,linkAfiliado:'https://s.shopee.com.br/p'});
assert.ok(!/De R\$/.test(t),t);console.log('pr3 central ok');
