'use strict';
// OS-001C saneamento: comportamento no motor central, sem travas legadas.

const assert=require('assert');const wa=require('../whatsappAuto');
assert.strictEqual(wa.__inserirDeReal,undefined);
let t=wa.normalizarTextoOferta('Micro-ondas\nPor R$ 460,06\nhttps://meli.la/micro',{titulo:'Micro-ondas',preco:460.06,linkAfiliado:'https://meli.la/micro'});
assert.ok(!/De R\$/.test(t),t);
t=wa.normalizarTextoOferta('X\nPor R$ 10,00\nhttps://meli.la/x',{titulo:'X',preco:10,precoAntigo:9, marketplace: 'mercadolivre', itemId: 'MLB123456', fonteDe: 'hub-ml-card',linkAfiliado:'https://meli.la/x'});
assert.ok(!/De R\$/.test(t),t);
console.log('pr2 central ok');
