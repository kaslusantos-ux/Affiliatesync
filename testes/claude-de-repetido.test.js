'use strict';
// OS-001C saneamento: comportamento no motor central, sem travas legadas.

const test=require('node:test');const assert=require('node:assert/strict');const wa=require('../whatsappAuto');
const msg=(link,por)=>`*Produto*\n\n~De R$ 145,00~\nPor R$ ${por}\n\n${link}\n\n_Esta oferta pode acabar a qualquer momento!_`;
test('dois produtos ML diferentes com mesmo De real mantem o De',()=>{
 for(const [link,por] of [['https://meli.la/AAAA111','67,60'],['https://meli.la/BBBB222','89,90']]){
  const t=wa.normalizarTextoOferta(msg(link,por),{titulo:'Produto',marketplace:'mercadolivre',itemId:'MLB123456',fonteDe:'hub-ml-card',preco:Number(por.replace(',','.')),precoAntigo:145,linkAfiliado:link});
  assert.match(t,/~De R\$ 145,00~/,t);
 }});
test('Shopee sem De comprovado continua so Por',()=>{
 const t=wa.normalizarTextoOferta('*Produto Shopee*\n\n~De R$ 145,00~\nPor R$ 67,60\n\nhttps://s.shopee.com.br/xyz',{titulo:'Produto Shopee',preco:67.6,linkAfiliado:'https://s.shopee.com.br/xyz'});
 assert.doesNotMatch(t,/De R\$/,t);assert.match(t,/Por \*R\$ 67,60\*/,t);});
test('nenhuma trava legada exportada',()=>{for(const n of ['__protegerDePr28','__protegerDePr29','__semDePr35'])assert.equal(wa[n],undefined,n);});
