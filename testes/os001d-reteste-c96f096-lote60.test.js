'use strict';
const test=require('node:test'); const assert=require('node:assert/strict'); const fs=require('fs');
const {consultasDaOferta}=require('../recheckPreco');
const {criarVerificadorOperacional}=require('../verificarOperacional');
const motor=require('../precoMotor');
test('Shopee identidade exata: itemId + uma keyword de reserva',()=>{
 const c=consultasDaOferta({titulo:'Produto teste longo',itemId:'123',shopId:'456',preco:10});
 assert.equal(c.length,2); assert.equal(c[0].via,'itemId');
});
test('simulacao reutiliza evidencia fresca sem reconsultar',async()=>{
 let chamadas=0;
 const verificar=criarVerificadorOperacional({env:{HOMOLOGACAO:'1'},registrar:()=>{},
  verificarShopee:async()=>{chamadas++;return{ok:false};},reconfirmarMl:async()=>{chamadas++;}});
 const snap=motor.normalizarOferta({_usuario:'lucas-barbara',marketplace:'shopee',titulo:'Produto',itemId:'123',shopId:'456',preco:10,linkAfiliado:'https://s.shopee.com.br/abc',consultadoEm:new Date().toISOString(),fontePreco:'shopee-api'});
 const r=await verificar({_usuario:'lucas-barbara',aprovacaoId:'ap1',__simulacaoHomologacao:true,precoSnapshot:snap,mensagemAprovada:motor.montarMensagem(snap)});
 assert.equal(r.ok,true); assert.equal(chamadas,0);
});
test('evidencia velha reconsulta',async()=>{
 let chamadas=0;
 const verificar=criarVerificadorOperacional({env:{HOMOLOGACAO:'1'},registrar:()=>{},
  verificarShopee:async()=>{chamadas++;return{ok:false,codigo:'x'};}});
 const snap=motor.normalizarOferta({_usuario:'lucas-barbara',marketplace:'shopee',titulo:'Produto',itemId:'123',shopId:'456',preco:10,linkAfiliado:'https://s.shopee.com.br/abc',consultadoEm:new Date(Date.now()-3600000).toISOString(),fontePreco:'shopee-api'});
 const r=await verificar({_usuario:'lucas-barbara',aprovacaoId:'ap1',__simulacaoHomologacao:true,precoSnapshot:snap});
 assert.equal(r.ok,false); assert.equal(chamadas,1);
});
test('legado Shopee e reuso curto no servidor',()=>{
 const s=fs.readFileSync(require('path').join(__dirname,'..','server.js'),'utf8');
 assert.match(s,/Shopee antiga com De sem fonte estruturada/);
 assert.match(s,/preco_original.*percentual_off/s);
 assert.match(s,/Destino exato comprovado sem registro/);
});
