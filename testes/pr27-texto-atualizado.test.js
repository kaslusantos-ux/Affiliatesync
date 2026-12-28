'use strict';
// OS-001C saneamento: comportamento no motor central, sem travas legadas.

const test=require('node:test');const assert=require('node:assert/strict');const fmt=require('../ofertaFormato');
test('sem loja urgencia uma vez cupom preservado',()=>{const out=fmt.formatarMensagemOferta('*Kit Creamy*\n\nLoja Oficial Creamy na Shopee!\n\nPor apenas: *R$ 103,48!*\n\nCupom: BABI10\n\nhttps://s.shopee.com.br/xxx',{titulo:'Kit Creamy',preco:103.48,link:'https://s.shopee.com.br/xxx',marketplace:'shopee',_usuario:'lucas-barbara',cupom:'BABI10',cupomInfo:{codigo:'BABI10',marketplace:'shopee',usuario:'lucas-barbara',validade:'2099-12-31'}});
assert.ok(!/loja oficial|por apenas/i.test(out),out);assert.equal((out.match(/Por \*/g)||[]).length,1);assert.ok(out.includes('Cupom: BABI10'));assert.ok(out.endsWith('_Esta oferta pode acabar a qualquer momento!_'));});
