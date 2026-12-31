'use strict';
const test=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs');const os=require('node:os');const path=require('node:path');
process.env.LINKS_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'os003-links-'));
const {processarLote}=require('../loteEstado');const filaU=require('../filaUsuario');const links=require('../linksUsuario');
function repoFake(){const banco=new Map();return{banco,
 async garantirItens(itens){itens.forEach((it,i)=>{if(!banco.has(it.id))banco.set(it.id,{id:it.id,posicao:i,status:'pendente',oferta:it.oferta,usuario:it.oferta._usuario});});return itens.map(it=>banco.get(it.id));},
 async reivindicar(id){const r=banco.get(id);if(!['pendente','erro','simulada'].includes(r.status))return false;r.status='enviando';return true;},
 async atualizarItem(id,status){banco.get(id).status=status;},
 async marcarDuvidosas(){let n=0;banco.forEach(r=>{if(r.status==='enviando'){r.status='duvidosa';n++;}});return n;},
 async contador(){return this._c||0;},async incrementarContador(){return ++this._c;}};}
test('integrado 40: interrompe apos 27, retoma 13, sem duplicar, fila limpa, Meus Links idempotente',async()=>{
 const itens=Array.from({length:40},(_,i)=>({id:'item-'+i,oferta:{_usuario:'lucas-barbara',aprovacaoId:'ap'+i,titulo:'Produto '+i,linkAfiliado:'https://exemplo/'+i,preco:10+i}}));
 const repo=repoFake();let enviados=[];
 const r1=await processarLote({itens,repositorio:repo,limiteDiario:100,dia:'2026-12-30',
   deveParar:()=>enviados.length>=27?'pausado':null,
   enviar:async(it)=>{enviados.push(it.id);return{key:{id:'m-'+it.id}};},
   registrar:async(it,status)=>{if(status==='enviada')links.registrarEnviada({id:'lucas-barbara'},{titulo:it.oferta.titulo,link:it.oferta.linkAfiliado,aprovacaoId:it.oferta.aprovacaoId});}});
 assert.equal(enviados.length,27);
 // reinicio: novo processarLote sobre mesmo repo persistido
 const r2=await processarLote({itens,repositorio:repo,limiteDiario:100,dia:'2026-12-30',
   enviar:async(it)=>{enviados.push(it.id);return{key:{id:'m-'+it.id}};},
   registrar:async(it,status)=>{if(status==='enviada')links.registrarEnviada({id:'lucas-barbara'},{titulo:it.oferta.titulo,link:it.oferta.linkAfiliado,aprovacaoId:it.oferta.aprovacaoId});}});
 assert.equal(enviados.length,40);assert.equal(new Set(enviados).size,40);
 assert.equal(r2.resultados.filter(r=>r.pulada&&r.status==='enviada').length,27);
 // fila: 40 aprovadas -> enviadas saem
 const fila=itens.map(it=>({aprovacaoId:it.oferta.aprovacaoId,selecionada:true,p:{titulo:it.oferta.titulo,aprovacaoId:it.oferta.aprovacaoId}}));
 const rec=filaU.reconciliarResultados(fila,itens.map(it=>({status:'enviada',aprovacaoId:it.oferta.aprovacaoId})));
 assert.equal(rec.fila.length,0);assert.equal(rec.removidas.length,40);
 // Meus Links: 40, sem duplicidade ao registrar de novo, isolado por operador
 assert.equal(links.listar({id:'lucas-barbara'}).length,40);
 links.registrarEnviada({id:'lucas-barbara'},{link:'https://exemplo/0',aprovacaoId:'ap0'});
 assert.equal(links.listar({id:'lucas-barbara'}).length,40);
 assert.equal(links.listar({id:'mariana'}).length,0);
});
test('duvidosa preservada sem reenvio; isolamento entre operadores',async()=>{
 const itens=[{id:'d1',oferta:{_usuario:'lucas-barbara',aprovacaoId:'apD',titulo:'D'}},
              {id:'d2',oferta:{_usuario:'mariana',aprovacaoId:'apE',titulo:'E'}}];
 const repo=repoFake();let tentativas=0;
 const erro=Object.assign(new Error('queda'),{transporteIniciado:true});
 await processarLote({itens:[itens[0]],repositorio:repo,limiteDiario:100,enviar:async()=>{tentativas++;throw erro;}});
 assert.equal(repo.banco.get('d1').status,'duvidosa');
 await processarLote({itens,repositorio:repo,limiteDiario:100,enviar:async(it)=>{tentativas++;return{key:{id:'x'}};}});
 assert.equal(tentativas,2); // so d2; duvidosa nao reenviada
 assert.equal(repo.banco.get('d2').status,'enviada');
 // item de outro operador nao processa
 const repo2=repoFake();await repo2.garantirItens([{id:'z1',oferta:{_usuario:'mariana',aprovacaoId:'apZ'}}]);
 const r=await processarLote({itens:[{id:'z1',oferta:{_usuario:'rafael',aprovacaoId:'apZ'}}],repositorio:repo2,limiteDiario:100,enviar:async()=>{throw new Error('nao deveria enviar');}});
 assert.equal(r.resultados[0].codigo,'isolamento_usuario');
});
test('indicadores polling e hook Meus Links no envio confirmado',()=>{
 const core=fs.readFileSync(path.join(__dirname,'..','public/js/app/core.js'),'utf8');
 assert.match(core,/setInterval\(atualizarIndicadores, 10000\)/);
 const wa=fs.readFileSync(path.join(__dirname,'..','whatsappAuto.js'),'utf8');
 assert.match(wa,/registrarEnviada/);assert.match(wa,/statusFinal === 'enviada'/);
});
