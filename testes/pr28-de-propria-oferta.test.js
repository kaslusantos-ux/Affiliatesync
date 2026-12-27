'use strict';
// OS-001C saneamento: comportamento no motor central, sem travas legadas.

const test=require('node:test');const assert=require('node:assert/strict');const wa=require('../whatsappAuto');
test('De proprio mantido; Shopee sem De comprovado so Por',()=>{
 const a=wa.normalizarTextoOferta('*Micro*\n\n~De R$ 659,00~\nPor *R$ 460,06!*\n\nhttps://meli.la/micro',{titulo:'Micro',marketplace:'mercadolivre',itemId:'MLB123456',fonteDe:'hub-ml-card',preco:460.06,precoAntigo:659,linkAfiliado:'https://meli.la/micro'});
 assert.match(a,/De R\$ 659/);
 const kit=wa.normalizarTextoOferta('*Kit*\n\n~De R$ 659,00~\nPor *R$ 103,48!*\n\nhttps://s.shopee.com.br/kit',{titulo:'Kit',preco:103.48,linkAfiliado:'https://s.shopee.com.br/kit'});
 assert.doesNotMatch(kit,/De R\$ 659/);assert.match(kit,/Por \*R\$ 103,48/);});
