'use strict';
// OS-001C saneamento: comportamento no motor central, sem travas legadas.

const test=require('node:test');const assert=require('node:assert/strict');const wa=require('../whatsappAuto');
test('mensagem no formato aprovado nao e reescrita',()=>{const msg='*Geladeira Electrolux*\n\n~De R$ 3.559,00~\n\nPor *R$ 2.999,00* (15% OFF)\n\nhttps://meli.la/2dtfgh7\n\n_Esta oferta pode acabar a qualquer momento!_';
assert.equal(wa.normalizarTextoOferta(msg,{titulo:'Geladeira Electrolux',marketplace:'mercadolivre',itemId:'MLB123456',fonteDe:'hub-ml-card',preco:2999,precoAntigo:3559,linkAfiliado:'https://meli.la/2dtfgh7'}),msg);});
