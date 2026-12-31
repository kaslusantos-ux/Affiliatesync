const test=require('node:test');const assert=require('node:assert');const fs=require('node:fs');const os=require('node:os');const path=require('node:path');
process.env.WHATSAPP_AUTO_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'os004-'));
const wa=require('../whatsappAuto.js');
const srv=fs.readFileSync('server.js','utf8');
test('padrao 100, faixa 1..400, 401 recusado sem clamp',()=>{assert.strictEqual(wa.LIMITE_DIARIO_MAX,400);assert.strictEqual(wa.validarLimiteDiario(400),400);assert.throws(()=>wa.validarLimiteDiario(401),/entre 1 e 400/);assert.throws(()=>wa.validarLimiteDiario(0));assert.throws(()=>wa.validarLimiteDiario(1.5));});
test('exemplo obrigatorio: 80 enviados, limite 100->200, restantes 120',async()=>{await wa.salvarConfig({limiteDiario:100,_ator:'admin'});assert.strictEqual(wa.restantesDoDia(100,80),20);await wa.salvarConfig({limiteDiario:200,_ator:'admin'});assert.strictEqual(wa.status().limiteDiario,200);assert.strictEqual(wa.restantesDoDia(wa.status().limiteDiario,80),120);});
test('limite individual operador no motor central, isolado',async()=>{await wa.salvarConfig({limitesPorOperador:{mariana:50,rafael:400},_ator:'admin'});assert.strictEqual(wa.limiteEfetivo(null,'mariana'),50);assert.strictEqual(wa.limiteEfetivo(null,'rafael'),400);assert.strictEqual(wa.limiteEfetivo(null,'patricia'),200);await assert.rejects(()=>wa.salvarConfig({limitesPorOperador:{mariana:401}}),/400/);});
test('persistencia apos reinicio (releitura do arquivo) e auditoria',()=>{const cfg=JSON.parse(fs.readFileSync(path.join(process.env.WHATSAPP_AUTO_DIR,'config.json'),'utf8'));assert.strictEqual(cfg.limiteDiario,200);assert.strictEqual(cfg.limitesPorOperador.mariana,50);assert.ok(cfg.auditoriaLimite.length>=2);assert.strictEqual(cfg.auditoriaLimite.at(-1).ator,'admin');});
test('somente admin (rota) e bloqueio global independente',()=>{assert.match(srv,/whatsapp-auto\/config', exigirAdmin/);assert.match(fs.readFileSync('whatsappAuto.js','utf8'),/garantirBloqueioGlobal/);});
test('lote ativo: snapshot do limite no inicio (alteracao vale proximo lote)',()=>{const src=fs.readFileSync('whatsappAuto.js','utf8');assert.match(src,/limiteDiario: limiteEfetivo\(cfg, usuarioLote\)/);assert.match(fs.readFileSync('whatsappUsuario.js','utf8'),/limiteEfetivo\(null, u\)/);});
test('falha armazenamento reverte local',()=>{assert.match(fs.readFileSync('whatsappAuto.js','utf8'),/gravarJson\(ARQ_CONFIG, cfgAnterior\); throw e/);});
test('whatsappUsuario carrega e registra rotas (comentario linha 115 corrigido)',()=>{const wu=require('../whatsappUsuario.js');const rotas=[];const app={get:(r)=>rotas.push('GET '+r),post:(r)=>rotas.push('POST '+r),put:(r)=>rotas.push('PUT '+r),delete:(r)=>rotas.push('DELETE '+r)};wu.registrarRotas(app,{sessaoValida:()=>false,usuarioDaSessao:()=>null});assert.ok(rotas.length>=5,rotas.join(','));assert.ok(rotas.some(r=>r.includes('/api/meu-whatsapp')));assert.strictEqual(typeof wu.iniciarLoteMulti,'function');assert.strictEqual(typeof wu.destinosValidos,'undefined');});
test('data Brasilia',()=>{assert.strictEqual(wa.hojeLocal('2026-12-31T02:30:00Z'),'2026-12-30');assert.strictEqual(wa.hojeLocal('2026-12-31T03:30:00Z'),'2026-12-31');});
test('contadores isolados, concorrencia sem ultrapassar, persistencia',async()=>{
  await wa.salvarConfig({limitesPorOperador:{mariana:3,rafael:2},_ator:'admin'});
  const rs=await Promise.all([...Array(6)].map(()=>wa.reservarContadorDiario('mariana',3)).concat([...Array(4)].map(()=>wa.reservarContadorDiario('rafael',2))));
  assert.strictEqual(rs.slice(0,6).filter(Boolean).length,3);
  assert.strictEqual(rs.slice(6).filter(Boolean).length,2);
  assert.strictEqual(wa.contadorUsuario('mariana'),3);
  assert.strictEqual(wa.contadorUsuario('rafael'),2);
  assert.strictEqual(wa.contadorUsuario('patricia'),0);
  const cfg=JSON.parse(fs.readFileSync(path.join(process.env.WHATSAPP_AUTO_DIR,'config.json'),'utf8'));
  assert.strictEqual(cfg.contadoresDiarios[wa.hojeLocal()].mariana,3);
  // liberar devolve vaga; alterar limite preserva contador
  await wa.liberarReservaContador(rs[0]);
  assert.strictEqual(wa.contadorUsuario('mariana'),2);
  await wa.salvarConfig({limitesPorOperador:{mariana:200},_ator:'admin'});
  assert.strictEqual(wa.contadorUsuario('mariana'),2);
  assert.strictEqual(wa.restantesDoDia(200,wa.contadorUsuario('mariana')),198);
});
test('processarLote rejeita acima do limite via reserva',async()=>{
  const loteEstado=require('../loteEstado.js');
  let enviados=0;
  const repo={async garantirItens(itens){return itens.map(i=>({id:i.id,status:'pendente',usuario:'patricia'}));},async reivindicar(){return true;},async atualizarItem(){},async contador(){return wa.contadorUsuario('patricia');},async incrementarContador(){return 0;}};
  const itens=[1,2,3].map(n=>({id:'os004-'+n,oferta:{_usuario:'patricia',titulo:'t'+n}}));
  const saida=await loteEstado.processarLote({itens,repositorio:repo,limiteDiario:2,intervaloMs:0,
    reservarContador:()=>wa.reservarContadorDiario('patricia',2),
    liberarContador:(r)=>wa.liberarReservaContador(r),
    enviar:async()=>{enviados++;return{text:'x'};}});
  assert.strictEqual(enviados,2);
  assert.strictEqual(saida.resultados.filter(r=>r.codigo==='limite_diario').length,1);
  assert.strictEqual(wa.contadorUsuario('patricia'),2);
});
test('fechamento: admin alterando durante reservas nao perde contador',async()=>{
  await wa.salvarConfig({limitesPorOperador:{rafael:400},_ator:'admin'});
  const antes=wa.contadorUsuario('rafael');
  const ops=[];
  for(let i=0;i<20;i++){ops.push(wa.reservarContadorDiario('rafael',400));if(i%4===0)ops.push(wa.salvarConfig({limitesPorOperador:{rafael:400-i},_ator:'admin'}));}
  const rs=await Promise.all(ops);
  assert.strictEqual(rs.filter(r=>r&&r.contador!=null).length,20);
  assert.strictEqual(wa.contadorUsuario('rafael'),antes+20);
  const cfg=JSON.parse(fs.readFileSync(path.join(process.env.WHATSAPP_AUTO_DIR,'config.json'),'utf8'));
  assert.strictEqual(cfg.contadoresDiarios[wa.hojeLocal()].rafael,antes+20);
});
test('fechamento: liberacao duplicada nao decrementa duas vezes',async()=>{
  const r=await wa.reservarContadorDiario('rafael',400);const c=wa.contadorUsuario('rafael');
  const a=await wa.liberarReservaContador(r);assert.ok(a);assert.strictEqual(wa.contadorUsuario('rafael'),c-1);
  const b=await wa.liberarReservaContador(r);assert.strictEqual(b,null);assert.strictEqual(wa.contadorUsuario('rafael'),c-1);
});
test('fechamento: dois operadores simultaneos + admin, sem ultrapassar',async()=>{
  await wa.salvarConfig({limitesPorOperador:{mariana:5,patricia:5},_ator:'admin'});
  // mariana ja tem 2, patricia 2 (testes anteriores): restam 3 cada
  const ops=[...Array(10)].map(()=>wa.reservarContadorDiario('mariana',5))
    .concat([...Array(10)].map(()=>wa.reservarContadorDiario('patricia',5)))
    .concat([wa.salvarConfig({limiteDiario:150,_ator:'admin'})]);
  const rs=await Promise.all(ops);
  assert.strictEqual(wa.contadorUsuario('mariana'),5);
  assert.strictEqual(wa.contadorUsuario('patricia'),5);
  assert.strictEqual(await wa.reservarContadorDiario('mariana',5),null);
});
