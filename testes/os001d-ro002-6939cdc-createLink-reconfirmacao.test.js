'use strict';
const test=require('node:test');const assert=require('node:assert/strict');
const fs=require('fs');const path=require('path');
const ml=require('../mercadolivreApi');
const ITEM='MLB5523722395',CAT='MLB29736240';
const PERMALINK='https://produto.mercadolivre.com.br/MLB-5523722395-moto-g34-_JM';
const CATALOGO='https://www.mercadolivre.com.br/p/'+CAT;
function resp(status,json){return{ok:status<300,status,headers:{get:()=>null},json:async()=>json,text:async()=>''};}
function opcoes(diag){return{usuario:'lucas-barbara',etiqueta:'tag-babi',cookie:'ssid=x; _csrf=y',identidadeEsperada:{itemId:ITEM,catalogoId:CAT},diagnosticoTitularidade:diag};}
test('equivalentes canonicalizados curtos distintos aceita primeiro',async()=>{
 const diag=[];const fetchFn=async()=>resp(200,{urls:[
  {url:PERMALINK,short_url:'https://meli.la/Equiv1'},
  {url:PERMALINK,short_url:'https://meli.la/Equiv2'},
  {url:CATALOGO,short_url:'https://meli.la/Equiv3'}]});
 const mapa=await ml.__criarLinksAfiliadosMlParaTeste([PERMALINK,CATALOGO],opcoes(diag),fetchFn);
 assert.equal(mapa[PERMALINK],'https://meli.la/Equiv1');
 assert.ok(diag.some(d=>d.codigo==='createLink_equivalente_ignorado'));
 assert.ok(!diag.some(d=>d.codigo==='createLink_origem_conflitante'));
});
test('lote vazio identidade esperada retry individual primario',async()=>{
 let n=0;const fetchFn=async()=>{n++;return n===1?resp(400,{code:'bad'}):resp(200,{urls:[{url:PERMALINK,short_url:'https://meli.la/Retry1'}]});};
 const o=opcoes([]);o.etiqueta='tag-outra';o.cookie='ssid=z; _csrf=w';const mapa=await ml.__criarLinksAfiliadosMlParaTeste([PERMALINK,CATALOGO],o,fetchFn);
 // CTO-01: lote de equivalentes declara o permalink (fora daquele
 // pedido) com identidade exata: associa ao equivalente pedido
 // (CATALOGO), nunca ao alvo fora do pedido.
 assert.equal(n,2);assert.equal(mapa[PERMALINK],undefined);assert.equal(mapa[CATALOGO],'https://meli.la/Retry1');
});
test('timeout reconfirmacao nao rebaixa aprovacao',()=>{
 const fila=require('../filaUsuario');
 const item={aprovacaoId:'ap1',estado:'aprovada',mensagemAprovada:'msg',produto:{aprovacaoId:'ap1',mensagemAprovada:'msg'}};
 const r=fila.rebaixarAprovacoesReconfirmacao([item],[{aprovacaoId:'ap1',codigo:'reconfirmacao_timeout_simulacao',exigeNovaAprovacao:true}]);
 assert.deepEqual(r.rebaixadas,[]);assert.equal(r.fila[0].mensagemAprovada,'msg');
 const amb=fs.readFileSync(path.join(__dirname,'..','ambienteHomologacao.js'),'utf8');
 assert.ok(amb.includes("reconfirmacao_timeout_simulacao"));
});
