const test=require('node:test');const assert=require('node:assert');const fs=require('fs');
const ag=require('../agendamentosLote');const wa=require('../whatsappUsuario');
const oferta=()=>({aprovacaoId:'ap1',mensagemAprovada:'*Oferta*\nPor: R$ 10,00\nhttps://exemplo.invalid/x'});
function servico(extra){let agora=Date.parse('2026-12-30T12:00:00-03:00');const enviados=[];const s=ag.criarServico(Object.assign({repositorio:ag.criarRepositorioMemoria(),agora:()=>agora,esperar:async()=>{},bloqueioGlobalAtivo:async()=>false,validarAprovacao:async(u,o)=>({id:o.aprovacaoId,usuario:u,mensagem:o.mensagemAprovada,versao:1}),enviarItem:async(a,i)=>{enviados.push([a.usuario,i.oferta.mensagemAprovada]);return{status:'simulada'};}},extra||{}));return{s,enviados,setAgora:v=>agora=v,getAgora:()=>agora};}
test('A autonomia equivalente e sem admin padrao',()=>{
  for(const u of ['patricia','mariana','rafael'])assert.equal(wa.podeOficial(u,'operador'),true);
  assert.equal(wa.podeOficial('desconhecido','admin'),false);
  const server=fs.readFileSync('server.js','utf8');
  assert.ok(!server.includes("req.sessaoLegada ||"));
  assert.ok(!server.includes("papel:(req.session&&req.session.papel)||'admin'"));
  assert.ok(server.includes('return Boolean(req.conta);'));
});
test('B migracao lista fechada sem cascade',()=>{
  const sql=fs.readFileSync('supabase-os002-operacao-familia.sql','utf8');
  assert.ok(sql.includes('homologacao-usuario-patricia'));assert.ok(!/drop[^;]*cascade/i.test(sql));
  assert.ok(sql.includes('agendamentos_lote'));assert.ok(sql.includes('revoke all'));
});
test('C dois operadores independentes e isolamento controle',async()=>{
  const {s,enviados,setAgora,getAgora}=servico();
  const a=await s.criar('mariana',{destinoJid:'1@g.us',executarEm:'2026-12-30T12:01',intervaloSegundos:5,ofertas:[oferta()]});
  const b=await s.criar('rafael',{destinoJid:'2@g.us',executarEm:'2026-12-30T12:01',intervaloSegundos:5,ofertas:[oferta()]});
  await assert.rejects(()=>s.controlar('rafael',a.id,'cancelar'),/não encontrado/);
  setAgora(getAgora()+61000);await s.tick();
  assert.deepEqual(enviados.map(x=>x[0]).sort(),['mariana','rafael']);
  assert.equal((await s.listar('mariana'))[0].estado,'concluido');
  assert.equal((await s.listar('rafael'))[0].id,b.id);
});
test('C tolerancia 10min, bloqueio global e cancelamento nao disparam depois',async()=>{
  let bloqueado=false;const {s,enviados,setAgora,getAgora}=servico({bloqueioGlobalAtivo:async()=>bloqueado});
  const tarde=await s.criar('patricia',{destinoJid:'1@g.us',executarEm:'2026-12-30T12:01',ofertas:[oferta()]});
  setAgora(getAgora()+12*60000);await s.tick();assert.equal((await s.listar('patricia')).find(x=>x.id===tarde.id).estado,'nao_executado');
  const b=await s.criar('patricia',{destinoJid:'1@g.us',executarEm:'2026-12-30T12:13',ofertas:[oferta()]});
  bloqueado=true;setAgora(getAgora()+61000);await s.tick();assert.equal((await s.listar('patricia')).find(x=>x.id===b.id).estado,'impedido_bloqueio');
  bloqueado=false;await s.tick();assert.equal(enviados.length,0);
  const c=await s.criar('patricia',{destinoJid:'1@g.us',executarEm:'2026-12-30T12:20',ofertas:[oferta()]});
  await s.controlar('patricia',c.id,'cancelar');setAgora(getAgora()+10*60000);await s.tick();assert.equal(enviados.length,0);
});
test('C restart reconcilia sem reenviar confirmado/incerto',async()=>{
  const repo=ag.criarRepositorioMemoria();let agora=Date.parse('2026-12-30T12:00:00-03:00');const enviados=[];
  const s=ag.criarServico({repositorio:repo,agora:()=>agora,esperar:async()=>{},bloqueioGlobalAtivo:async()=>false,validarAprovacao:async(u,o)=>({id:o.aprovacaoId,usuario:u,mensagem:o.mensagemAprovada,versao:1}),enviarItem:async(a,i)=>{enviados.push(i.oferta.id);return{status:'simulada'};}});
  const a=await s.criar('mariana',{destinoJid:'1@g.us',executarEm:'2026-12-30T12:01',ofertas:[{...oferta(),id:1},{...oferta(),id:2},{...oferta(),id:3}]});
  const r=await repo.obter(a.id);r.estado='executando';r.iniciado_em=new Date(agora).toISOString();r.lease_ate=new Date(agora-1000).toISOString();r.ofertas[0].status='enviada';r.ofertas[1].status='enviando';
  await repo.atualizarSe(a.id,['agendado'],r);
  assert.equal(await s.reconciliar(),1);
  let atual=(await s.listar('mariana'))[0];assert.equal(atual.estado,'pausado');assert.equal(atual.ofertas[1].status,'duvidosa');
  await s.controlar('mariana',a.id,'retomar');await s.tick();
  assert.deepEqual(enviados,[3]);atual=(await s.listar('mariana'))[0];assert.equal(atual.estado,'concluido_com_erros');
});
test('C horario local America/Sao_Paulo',()=>{assert.equal(ag.parseHorario('2026-12-30T16:00').toISOString(),'2026-12-30T19:00:00.000Z');});
test('C homologacao destino simulado sem WhatsApp e fora de homologacao recusado',async()=>{
  const {s,setAgora,getAgora,enviados}=servico({homologacao:true,destinoAutorizado:async()=>false});
  const a=await s.criar('mariana',{destinoJid:ag.DESTINO_SIMULADO,executarEm:'2026-12-30T12:01',ofertas:[oferta()]});
  assert.equal(a.destino_nome,'Destino simulado (homologação)');
  assert.equal((await s.listar('mariana')).length,1);
  assert.equal((await s.listar('rafael')).length,0);
  setAgora(getAgora()+61000);await s.tick();
  assert.equal(enviados.length,1);
  const prod=servico({homologacao:false});
  await assert.rejects(()=>prod.s.criar('mariana',{destinoJid:ag.DESTINO_SIMULADO,executarEm:'2026-12-30T12:01',ofertas:[oferta()]}),/somente em homologação/);
});
test('UI agendados lista servidor e pausa operador isolada do principal',()=>{
  const core=fs.readFileSync('public/js/app/core.js','utf8');
  const op=fs.readFileSync('public/js/app/operacao.js','utf8');
  assert.ok(core.includes("apiOpcional('/api/agendamentos')"));
  assert.ok(op.includes('E.agendamentosServidor'));
  assert.ok(op.includes("data-action=\"agendamento-controlar\""));
  assert.ok(op.includes('destinoSimulacao()'));
  const trecho=op.slice(op.indexOf('async function controlarLotePainel'));
  assert.ok(trecho.includes("if (A.ehAdmin())"));
  assert.ok(trecho.includes("'/api/agendamentos/'"));
  assert.ok(!op.includes("Somente Lucas e Bárbara podem pausar"));
});
test('homologacao HTTP400 destino simulado, fixture e botao criar',async()=>{
  const sql=fs.readFileSync('supabase-os002-operacao-familia.sql','utf8');
  assert.ok(sql.includes("destino_jid='homologacao-simulacao'"));
  // Reconciliacao de checks divergentes pre-existentes (23514 com payload valido)
  assert.ok(sql.includes("conrelid='public.agendamentos_lote'::regclass and contype='c'"));
  for(const nome of ['usuario','destino_jid','intervalo_segundos','estado','ofertas','tentativas'])
    assert.ok(sql.includes('add constraint agendamentos_lote_'+nome+'_check'),nome);
  assert.ok(sql.includes("usuario in ('lucas-barbara','patricia','mariana','rafael','lucas-teste')"));
  // usuario_check explicito: logins reais, sem apelidos de teste antigos
  assert.ok(sql.includes('drop constraint if exists agendamentos_lote_usuario_check'));
  assert.ok(sql.includes("add constraint agendamentos_lote_usuario_check check (usuario in ('lucas-barbara','patricia','mariana','rafael','lucas-teste'))"));
  assert.ok(!/'kaslu'|'fabi'/.test(sql));
  assert.deepEqual(ag.OPERADORES,['lucas-barbara','patricia','mariana','rafael','lucas-teste']);
  // Tabela pre-existente SEM coluna ofertas e com estado_check antigo sem
  // agendado/pausado: migracao garante todas as colunas e remove os checks
  // antigos antes do backfill (senao a transacao reverte inteira).
  for(const col of ['usuario text','destino_jid text','executar_em timestamptz',
    "estado text not null default 'agendado'","ofertas jsonb not null default '[]'::jsonb"])
    assert.ok(sql.includes('add column if not exists '+col),col);
  assert.ok(sql.indexOf("contype='c'")<sql.indexOf("set estado='agendado'"));
  assert.ok(sql.includes("estado in ('agendado','pausado'"));
  // Payload exato da UI homologacao satisfaz todos os checks canonicos
  const payload=ag.validarNovo('lucas-barbara',{destinoJid:ag.DESTINO_SIMULADO,executarEm:'2026-12-30T10:00',intervaloSegundos:120.4,ofertas:[oferta(),oferta()]},Date.parse('2026-12-29T15:00:00-03:00'),{homologacao:true});
  assert.equal(payload.usuario,'lucas-barbara');assert.equal(payload.destino_jid,'homologacao-simulacao');
  assert.equal(payload.intervalo_segundos,120);assert.equal(payload.estado,'agendado');
  assert.ok(Array.isArray(payload.ofertas)&&payload.ofertas.length===2);assert.equal(payload.tentativas,0);
  const server=fs.readFileSync('server.js','utf8');
  assert.ok(server.includes('ofertaSimuladaHomologacao(ofertaBruta)'));
  assert.ok(server.includes("aprovacaoId: 'simulacao-homologacao-'"));
  assert.ok(server.includes('simuladaHomologacao: true, simulado: true'));
  const op=fs.readFileSync('public/js/app/operacao.js','utf8');
  assert.ok(op.includes('data-action="lote-criar-agendamento">Criar agendamento'));
  assert.ok(op.includes("'lote-criar-agendamento'"));
  assert.ok(!op.includes("'change:lote-data': async function"));
  const repo=ag.criarRepositorioSupabase({env:{SUPABASE_URL:'https://homologacao.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'teste'},fetch:async()=>({ok:false,status:400,text:async()=>JSON.stringify({code:'23514',message:'new row for relation "agendamentos_lote" violates check constraint "agendamentos_lote_usuario_check"'})})});
  await assert.rejects(()=>repo.inserir({}),e=>e.status===503&&e.codigoSupabase==='23514'&&e.constraintSupabase==='agendamentos_lote_usuario_check'&&/agendamentos_lote_usuario_check/.test(e.message));
});
test('fixture aprovada persiste ao salvar/recarregar fila em homologacao',async()=>{
  const fila=require('../filaUsuario');const amb=require('../ambienteHomologacao');
  const sims=amb.ofertasSimuladas().slice(0,2);
  assert.ok(amb.ofertasSimuladas().every(o=>o.simulado===true&&o.simuladaHomologacao===true));
  const itens=sims.map(o=>({p:o,oferta:o,titulo:o.titulo,msg:o.mensagemPronta,
    mensagemAprovada:o.mensagemPronta,aprovacaoId:'simulacao-homologacao-'+o.id,
    estado:'aprovada',selecionada:true}));
  const servico=fila.__test.criarServicoFila({env:{HOMOLOGACAO:'1'},registroOpcoes:{env:{HOMOLOGACAO:'1'}}});
  const salva=await servico.salvarFila('mariana',itens);
  assert.equal(salva.resumo.aprovadas,2);
  assert.ok(salva.fila.every(i=>i.estado==='aprovada'&&i.mensagemAprovada&&i.aprovacaoId&&i.p.mensagemAprovada));
  assert.ok(salva.fila.every(i=>i.simulado===true&&i.p.simulado===true));
  const lida=await servico.carregarFila('mariana');
  assert.equal(lida.resumo.aprovadas,2);
  assert.ok(lida.fila.every(i=>i.estado==='aprovada'&&i.mensagemAprovada));
  const fabricada=await fila.sanearAprovacoes([{...itens[0],mensagemAprovada:'fabricada'}],'mariana',{env:{HOMOLOGACAO:'1'}});
  assert.equal(fabricada[0].estado,'pendente');assert.equal(fabricada[0].mensagemAprovada,undefined);
  const semPreco=amb.ofertasSimuladas()[2];
  const bloqueada=await fila.sanearAprovacoes([{p:semPreco,oferta:semPreco,mensagemAprovada:semPreco.mensagemPronta,aprovacaoId:'simulacao-homologacao-'+semPreco.id,estado:'aprovada'}],'mariana',{env:{HOMOLOGACAO:'1'}});
  assert.equal(bloqueada[0].estado,'pendente');
  const fora=await fila.sanearAprovacoes(itens,'mariana',{env:{}});
  assert.ok(fora.every(i=>i.estado==='pendente'&&!i.mensagemAprovada));
});

test('M3 identidade sobrescrita, aprovacao duravel e lucas-teste homologacao',async()=>{
  const {s}=servico({homologacao:true});
  const a=await s.criar('lucas-teste',{destinoJid:ag.DESTINO_SIMULADO,executarEm:'2026-12-30T12:01',ofertas:[{...oferta(),_usuario:'lucas-barbara',usuario:'lucas-barbara'}]});
  assert.equal(a.ofertas[0].oferta._usuario,'lucas-teste');assert.equal(a.ofertas[0].aprovacao.mensagem,oferta().mensagemAprovada);
  await assert.rejects(()=>s.criar('mariana',{destinoJid:'1@g.us',executarEm:'2026-12-30T12:02',ofertas:[{mensagemAprovada:'x'}]}),/aprovação durável/);
  const sql=fs.readFileSync('supabase-os002-operacao-familia.sql','utf8');
  assert.ok(sql.includes('agendamentos_lote_um_ativo_por_usuario_idx'));assert.ok(sql.includes('executor_token'));
  assert.ok(sql.includes("id like 'credenciais:%'"));
  assert.ok(fs.readFileSync('server.js','utf8').includes("'agendamentos_lote'"));
});
test('M3 pausa durante envio preserva resultado e nao reenvia',async()=>{
  let liberar;const {s,setAgora,getAgora,enviados}=servico({enviarItem:async(a,i)=>{enviados.push(i.oferta.mensagemAprovada);if(enviados.length===1)await new Promise(r=>liberar=r);return{status:'simulada'};}});
  const a=await s.criar('mariana',{destinoJid:'1@g.us',executarEm:'2026-12-30T12:01',ofertas:[oferta(),oferta()]});
  setAgora(getAgora()+61000);const p=s.tick();await new Promise(r=>setTimeout(r,10));
  await s.controlar('mariana',a.id,'pausar');liberar();await p;
  let atual=(await s.listar('mariana'))[0];assert.equal(atual.estado,'pausado');assert.equal(atual.ofertas[0].status,'simulada');
  await s.controlar('mariana',a.id,'retomar');await s.tick();
  assert.equal(enviados.length,2);assert.equal((await s.listar('mariana'))[0].estado,'concluido');
});
test('M3 sem WhatsApp nao consome e um ativo por usuario',async()=>{
  let conectado=false;const {s,setAgora,getAgora,enviados}=servico({conectadoUsuario:async()=>conectado,tentarReconectar:async()=>false});
  const a=await s.criar('rafael',{destinoJid:'1@g.us',executarEm:'2026-12-30T12:01',ofertas:[oferta()]});
  setAgora(getAgora()+61000);await s.tick();
  let atual=(await s.listar('rafael'))[0];assert.equal(atual.estado,'agendado');assert.match(atual.erro,/não consumido/);assert.equal(enviados.length,0);
  conectado=true;await s.tick();assert.equal((await s.listar('rafael'))[0].estado,'concluido');
});
test('M4 convite visivel ao admin e primeiro acesso operador sem admin',()=>{
  const ui=fs.readFileSync('public/js/app/configuracoes.js','utf8');
  const server=fs.readFileSync('server.js','utf8');
  assert.ok(ui.includes('x.primeiroAcessoPendente && !x.admin'));
  assert.ok(ui.includes('data-action="conta-convidar"'));
  assert.ok(ui.includes('>Gerar convite</button>'));
  assert.ok(ui.includes('data-action="conta-resetar"'));
  assert.ok(ui.includes('>Resetar senha</button>'));
  assert.ok(ui.includes("A.api('/api/contas/convite', 'POST'"));
  assert.ok(!ui.slice(ui.indexOf("'conta-convidar'"),ui.indexOf("'conta-resetar'")).includes('/api/contas/resetar'));
  assert.ok(server.includes("app.post('/api/contas/convite'"));
  assert.ok(server.includes("if (!sessaoValida(req) || !ehAdmin(req)) return res.status(403)"));
  const os=require('os');const path=require('path');const {execFileSync}=require('child_process');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'os002-convite-'));
  const arquivo=path.join(dir,'contas.json');
  const script=`
    const fs=require('fs');const contas=require('./contas');
    (async()=>{
      const convite=await contas.gerarConvite('lucas-teste');
      if(convite.validadeDias!==7||!/^[0-9A-F]{8}$/.test(convite.codigoConvite))throw new Error('convite invalido');
      let dados=JSON.parse(fs.readFileSync(process.env.CONTAS_ARQUIVO,'utf8'));
      const registro=dados['lucas-teste'];
      if(!registro.conviteHash||registro.conviteHash===convite.codigoConvite)throw new Error('codigo nao guardado como hash');
      const dias=(registro.conviteExpiraEm-Date.now())/(24*60*60*1000);
      if(dias<6.99||dias>7.01)throw new Error('validade diferente de 7 dias');
      await contas.cadastrarPrimeiroAcesso('lucas-teste','INVALIDO','senha-teste-123').then(
        ()=>{throw new Error('codigo invalido aceito')},e=>{if(e.status!==401)throw e});
      const conta=await contas.cadastrarPrimeiroAcesso('lucas-teste',convite.codigoConvite,'senha-teste-123');
      if(conta.admin!==false||conta.papel!=='operador'||conta.primeiroAcessoPendente!==false)throw new Error('perfil incorreto');
      const auth=await contas.autenticar('lucas-teste','senha-teste-123');
      if(!auth||auth.admin!==false)throw new Error('autenticacao operador falhou');
      dados=JSON.parse(fs.readFileSync(process.env.CONTAS_ARQUIVO,'utf8'));
      if(dados['lucas-teste'].conviteHash)throw new Error('convite nao consumido');
    })().catch(e=>{console.error(e);process.exit(1)});
  `;
  try{
    execFileSync(process.execPath,['-e',script],{cwd:process.cwd(),stdio:'pipe',env:{...process.env,HOMOLOGACAO:'1',CONTAS_ARQUIVO:arquivo,SUPABASE_URL:'',SUPABASE_SERVICE_ROLE_KEY:''}});
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('M4 QR homologacao somente piloto lucas-teste apos aceite',async()=>{
  const ui=fs.readFileSync('public/js/app/configuracoes.js','utf8');
  const waSrc=fs.readFileSync('whatsappUsuario.js','utf8');
  assert.ok(ui.includes("E.conta.login === 'lucas-teste'"));
  assert.ok(ui.includes('meu.aceiteRisco'));
  assert.ok(ui.includes('exceção temporária para conectar o WhatsApp individual'));
  assert.ok(ui.includes('excecaoConexaoPermitida'));
  assert.ok(ui.includes('Disparos reais continuam bloqueados'));
  assert.ok(ui.includes("(E.homologacao && !pilotoQr ? ' disabled' : '')"));
  // WhatsApp principal segue bloqueado em homologacao
  assert.ok(ui.includes("data-action=\"wa-conectar\""));
  assert.ok(waSrc.includes("process.env.HOMOLOGACAO==='1'&&u!=='lucas-teste'"));
  assert.ok(waSrc.includes("avaliarExcecaoTransporte"));
  const anterior=process.env.HOMOLOGACAO;process.env.HOMOLOGACAO='1';
  try{
    await assert.rejects(()=>wa.conectar('mariana'),/envio real bloqueado/);
    await assert.rejects(()=>wa.enviar('lucas-teste','operador','1@g.us','x',false,{}),/envio real bloqueado/);
  }finally{if(anterior===undefined)delete process.env.HOMOLOGACAO;else process.env.HOMOLOGACAO=anterior;}
});

test('M4 ciclo QR: rotacao, limpeza, socket unico, eventos antigos, polling',async()=>{
  const {EventEmitter}=require('events');
  const ui=fs.readFileSync('public/js/app/configuracoes.js','utf8');
  // Interface: polling imediato, 2s, teto 120s, estados claros, parada.
  assert.ok(ui.indexOf('iniciarConsultaQr();')<ui.indexOf("A.api('/api/meu-whatsapp/conectar'"));
  assert.ok(ui.includes('setInterval(consultar, 2000)'));
  assert.ok(ui.includes('Date.now() + 120000'));
  assert.ok(ui.includes('pararConsultaQr()'));
  for(const t of ['Aguardando QR','Escaneie o QR','Tentativa encerrada'])assert.ok(ui.includes(t),t);
  assert.ok(ui.includes("meu.fase === 'qr'"));
  const anterior=process.env.HOMOLOGACAO;process.env.HOMOLOGACAO='1';
  const arquivoEstado='whatsapp-usuario-estado.json';
  const existia=fs.existsSync(arquivoEstado);
  let criados=0;const sockets=[];
  const deps={gerarQr:async(q)=>'data:image/png;base64,'+q,criarSocket:async()=>{
    criados++;await new Promise(r=>setTimeout(r,10));
    const sock={ev:new EventEmitter(),groupFetchAllParticipating:async()=>({}),end(){this.encerrado=true;}};
    sockets.push(sock);return{sock};
  }};
  const tick=()=>new Promise(r=>setTimeout(r,5));
  try{
    wa.gravar('lucas-teste',{aceiteRisco:true});
    // Cliques simultaneos: um socket so; fase aguardando antes do 1o QR.
    const p1=wa.conectar('lucas-teste',deps);const p2=wa.conectar('lucas-teste',deps);
    assert.equal(wa.estadoPublico('lucas-teste').fase,'desconectado');
    await Promise.all([p1,p2]);assert.equal(criados,1);
    assert.equal(wa.estadoPublico('lucas-teste').fase,'aguardando-qr');
    assert.equal(wa.estadoPublico('lucas-teste').qr,null);
    await wa.conectar('lucas-teste',deps);assert.equal(criados,1);
    // Rotacao substitui o QR.
    sockets[0].ev.emit('connection.update',{qr:'QR1'});await tick();
    assert.ok(wa.estadoPublico('lucas-teste').qr.endsWith('QR1'));
    sockets[0].ev.emit('connection.update',{qr:'QR2'});await tick();
    assert.ok(wa.estadoPublico('lucas-teste').qr.endsWith('QR2'));
    assert.equal(wa.estadoPublico('lucas-teste').fase,'qr');
    // Fechamento limpa QR e registra codigo sanitizado.
    sockets[0].ev.emit('connection.update',{connection:'close',lastDisconnect:{error:{output:{statusCode:515}}}});
    await tick();
    await tick();await tick();
    let pub=wa.estadoPublico('lucas-teste');
    // 515 continua o pareamento com um unico socket novo, sem encerrar.
    assert.equal(pub.qr,null);assert.equal(pub.fase,'aguardando-qr');assert.equal(pub.codigoDesconexao,515);assert.equal(criados,2);
    assert.equal(await wa.reconectarControlado('lucas-teste'),false);assert.equal(criados,2);
    // Eventos do socket antigo ignorados.
    sockets[0].ev.emit('connection.update',{qr:'VELHO'});
    sockets[0].ev.emit('connection.update',{connection:'open'});
    await tick();
    pub=wa.estadoPublico('lucas-teste');
    assert.equal(pub.qr,null);assert.equal(pub.conectado,false);assert.equal(pub.fase,'aguardando-qr');
    sockets[1].ev.emit('connection.update',{qr:'QR3'});await tick();
    assert.ok(wa.estadoPublico('lucas-teste').qr.endsWith('QR3'));
    // Segundo 515 na mesma tentativa: limite de uma recriacao nao reinicia,
    // encerra sem criar terceiro socket nem reconectar automaticamente.
    sockets[1].ev.emit('connection.update',{connection:'close',lastDisconnect:{error:{output:{statusCode:515}}}});
    await tick();await tick();await tick();
    pub=wa.estadoPublico('lucas-teste');
    assert.equal(pub.qr,null);assert.equal(pub.fase,'encerrada');assert.equal(pub.codigoDesconexao,515);assert.equal(criados,2);
    assert.equal(await wa.reconectarControlado('lucas-teste'),false);assert.equal(criados,2);
    // Encerrar manual mantem encerrada e impede QR tardio.
    pub=wa.encerrarTentativa('lucas-teste');
    assert.equal(pub.qr,null);assert.equal(pub.fase,'encerrada');
    sockets[1].ev.emit('connection.update',{qr:'TARDE'});await tick();
    assert.equal(wa.estadoPublico('lucas-teste').qr,null);
    // Transporte real segue bloqueado; outro usuario segue bloqueado.
    await assert.rejects(()=>wa.enviar('lucas-teste','operador','1@g.us','x',false,{}),/envio real bloqueado/);
    await assert.rejects(()=>wa.conectar('mariana',deps),/envio real bloqueado/);
  }finally{
    wa.encerrarTentativa('lucas-teste');
    if(anterior===undefined)delete process.env.HOMOLOGACAO;else process.env.HOMOLOGACAO=anterior;
    if(!existia&&fs.existsSync(arquivoEstado))fs.rmSync(arquivoEstado);
  }
});

test('M4 observabilidade sessao piloto sanitizada',async()=>{
  const {EventEmitter}=require('events');
  const anterior=process.env.HOMOLOGACAO;process.env.HOMOLOGACAO='1';
  const arquivoEstado='whatsapp-usuario-estado.json';const existia=fs.existsSync(arquivoEstado);
  const logs=[];const warnOriginal=console.warn;console.warn=(...a)=>logs.push(a.join(' '));
  let salvos=0;const sockets=[];
  const deps={gerarQr:async(q)=>'data:image/png;base64,'+q,criarSocket:async()=>{
    const sock={ev:new EventEmitter(),groupFetchAllParticipating:async()=>({}),end(){}};
    sockets.push(sock);return{sock,restaurada:true,saveCreds:async()=>{salvos++;}};
  }};
  const tick=()=>new Promise(r=>setTimeout(r,5));
  try{
    wa.gravar('lucas-teste',{aceiteRisco:true});
    await wa.conectar('lucas-teste',deps);
    sockets[0].ev.emit('connection.update',{connection:'connecting'});
    sockets[0].ev.emit('connection.update',{qr:'SEGREDO-QR-1'});await tick();
    sockets[0].ev.emit('creds.update',{creds:{me:{id:'5511999999999@s.whatsapp.net'}}});await tick();
    sockets[0].ev.emit('connection.update',{connection:'close',lastDisconnect:{error:{output:{statusCode:401}}}});await tick();
    const texto=logs.join('\n');
    for(const ev of ['tentativa-iniciada','sessao-restaurada','conectando','qr-atualizado','credenciais-registradas','encerrado'])assert.ok(texto.includes('"evento":"'+ev+'"'),ev);
    assert.ok(texto.includes('"sessaoRestaurada":true'));
    assert.ok(texto.includes('"qrsEmitidos":1'));
    assert.ok(texto.includes('"credenciaisRegistradas":1'));
    assert.ok(texto.includes('"codigo":401'));
    assert.equal(salvos,1);
    // Sanitizacao: nenhum QR, telefone ou credencial nos logs.
    assert.ok(!texto.includes('SEGREDO-QR'));
    assert.ok(!texto.includes('5511999999999'));
    assert.ok(!texto.includes('whatsapp.net'));
    // Evento atrasado do socket encerrado nao registra credenciais.
    sockets[0].ev.emit('creds.update',{});await tick();assert.equal(salvos,1);
  }finally{
    console.warn=warnOriginal;wa.encerrarTentativa('lucas-teste');
    if(anterior===undefined)delete process.env.HOMOLOGACAO;else process.env.HOMOLOGACAO=anterior;
    if(!existia&&fs.existsSync(arquivoEstado))fs.rmSync(arquivoEstado);
  }
});

test('M4 redefinicao manual sessao piloto isolada e disparo real bloqueado',async()=>{
  const anterior=process.env.HOMOLOGACAO;process.env.HOMOLOGACAO='1';
  let apagou=0;const deps={repositorio:{apagar:async()=>{apagou++;}}};
  try{
    const pub=await wa.redefinirSessao('lucas-teste',deps);
    assert.equal(apagou,1);assert.equal(pub.fase,'encerrada');assert.equal(pub.precisaNovoQr,true);
    await assert.rejects(()=>wa.enviar('lucas-teste','operador','1@g.us','x',true,{}),/envio real bloqueado/);
  }finally{if(anterior===undefined)delete process.env.HOMOLOGACAO;else process.env.HOMOLOGACAO=anterior;}
});

test('M4 515 aguarda persistencia lenta/falha, 401 bloqueia ate redefinir, timeout pareamento',async()=>{
  const {EventEmitter}=require('events');
  const ui=fs.readFileSync('public/js/app/configuracoes.js','utf8');
  assert.ok(ui.includes('consultaQrPareamentoIniciado'));
  assert.ok(ui.includes('600000'));
  assert.ok(ui.includes('meu-wa-redefinir'));
  assert.ok(ui.includes("confirmacao: true"));
  const anterior=process.env.HOMOLOGACAO;process.env.HOMOLOGACAO='1';
  const arquivoEstado='whatsapp-usuario-estado.json';const existia=fs.existsSync(arquivoEstado);
  const tick=(ms)=>new Promise(r=>setTimeout(r,ms||5));
  try{
    wa.gravar('lucas-teste',{aceiteRisco:true});
    await wa.redefinirSessao('lucas-teste',{repositorio:{apagar:async()=>{}}});
    wa.estado('lucas-teste').reinicios515=0; // isolamento do cenario de teste
    // Persistencia lenta >=100ms: 515 nao recria antes de concluir.
    let criados=0;const sockets=[];let persistiu=false;
    const deps={gerarQr:async(q)=>'data:,'+q,criarSocket:async()=>{criados++;const sock={ev:new EventEmitter(),groupFetchAllParticipating:async()=>({}),end(){}};sockets.push(sock);return{sock,saveCreds:async()=>{await tick(120);persistiu=true;}};}};
    await wa.conectar('lucas-teste',deps);
    sockets[0].ev.emit('creds.update',{});
    sockets[0].ev.emit('connection.update',{connection:'close',lastDisconnect:{error:{output:{statusCode:515}}}});
    await tick(40);assert.equal(criados,1);assert.equal(persistiu,false);
    await tick(160);assert.equal(persistiu,true);assert.equal(criados,2);
    // 401 bloqueia nova conexao ate redefinicao explicita.
    sockets[1].ev.emit('connection.update',{connection:'close',lastDisconnect:{error:{output:{statusCode:401}}}});
    await tick();
    assert.equal(wa.estadoPublico('lucas-teste').bloqueado401,true);
    assert.equal(wa.estadoPublico('lucas-teste').motivoFechamento,'sessao-invalida');
    await assert.rejects(()=>wa.conectar('lucas-teste',deps),/redefina manualmente/);
    assert.equal(criados,2);
    // Rota: redefinir so a propria sessao, com confirmacao; corpo com outro usuario ignorado.
    const rotas={};const app={get:(p,f)=>rotas['GET '+p]=f,post:(p,f)=>rotas['POST '+p]=f};
    wa.registrarRotas(app,{sessaoValida:()=>true,usuarioDaSessao:()=>({usuario:'lucas-teste',papel:'operador'}),repositorioSessao:{apagar:async()=>{}}});
    let status=0,corpo=null;const res={status(c){status=c;return this;},json(b){corpo=b;return this;}};
    await rotas['POST /api/meu-whatsapp/redefinir-sessao']({body:{usuario:'mariana'}},res);
    assert.equal(status,400);
    await rotas['POST /api/meu-whatsapp/redefinir-sessao']({body:{confirmacao:true,usuario:'mariana'}},res);
    assert.equal(corpo.ok,true);assert.equal(wa.estadoPublico('lucas-teste').bloqueado401,false);
    // Evento atrasado apos redefinicao nao recria credenciais.
    sockets[1].ev.emit('creds.update',{});await tick(140);
    // Falha de persistencia no 515: encerra sem novo socket.
    wa.estado('lucas-teste').reinicios515=0;
    let criados2=0;const sockets2=[];
    const deps2={gerarQr:async(q)=>'data:,'+q,criarSocket:async()=>{criados2++;const sock={ev:new EventEmitter(),groupFetchAllParticipating:async()=>({}),end(){}};sockets2.push(sock);return{sock,saveCreds:async()=>{await tick(110);throw new Error('falha');}};}};
    await wa.conectar('lucas-teste',deps2);
    sockets2[0].ev.emit('creds.update',{});
    sockets2[0].ev.emit('connection.update',{connection:'close',lastDisconnect:{error:{output:{statusCode:515}}}});
    await tick(180);
    assert.equal(criados2,1);assert.equal(wa.estadoPublico('lucas-teste').fase,'encerrada');
    // Transporte real integralmente bloqueado em homologacao.
    await assert.rejects(()=>wa.enviar('lucas-teste','operador','1@g.us','x',true,{}),/envio real bloqueado/);
    await assert.rejects(()=>wa.iniciarLoteMulti('lucas-teste','operador',{ofertas:[{mensagemAprovada:'x'}]}),/envio real bloqueado/);
  }finally{
    wa.encerrarTentativa('lucas-teste');
    if(anterior===undefined)delete process.env.HOMOLOGACAO;else process.env.HOMOLOGACAO=anterior;
    if(!existia&&fs.existsSync(arquivoEstado))fs.rmSync(arquivoEstado);
  }
});

test('M4 revisao final: API 401 persistido, concorrencia, limite manual, adaptador real',async()=>{
  const {EventEmitter}=require('events');
  const anterior=process.env.HOMOLOGACAO;process.env.HOMOLOGACAO='1';
  const tick=(ms)=>new Promise(r=>setTimeout(r,ms||5));
  try{
    wa.gravar('lucas-teste',{aceiteRisco:true,bloqueado401:false});
    await wa.redefinirSessao('lucas-teste',{repositorio:{apagar:async()=>{}}});
    wa.estado('lucas-teste').reinicios515=0;
    // Adaptador real com armazenamento simulado e latencia controlada.
    const {criarAuthStateCriptografado,criarRepositorioSessao}=require('../sessaoCriptografada');
    const baileys=require('@whiskeysockets/baileys');
    let pacote=null;const env={HOMOLOGACAO:'1',SUPABASE_URL:'https://exemplo.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'chave-teste',WHATSAPP_SESSION_KEY:'a'.repeat(64)};
    const fetchMock=async(url,opts)=>{await tick(110);const metodo=(opts&&opts.method)||'GET';
      if(metodo==='POST'){pacote=JSON.parse(opts.body).pacote;}
      if(metodo==='DELETE'){pacote=null;}
      return{ok:true,status:200,text:async()=>JSON.stringify(metodo==='GET'?(pacote?[{pacote}]:[]):[])};};
    const auth=await criarAuthStateCriptografado({baileys,env,fetch:fetchMock,id:'usuario-lucas-teste'});
    const salvando=auth.saveCreds();let aguardou=false;auth.aguardarPersistencia().then(()=>{aguardou=true;});
    await tick(30);assert.equal(aguardou,false);await salvando;assert.equal(aguardou,true);assert.ok(pacote);
    // Gravacao pendente invalidada nao recria sessao apos exclusao.
    const pendente=auth.saveCreds();auth.invalidarPersistencia();
    await criarRepositorioSessao({env,fetch:fetchMock,id:'usuario-lucas-teste'}).apagar();
    await pendente;await tick(130);assert.equal(pacote,null);
    // 515: concorrencia durante persistencia/recriacao + limite em nova tentativa manual.
    let criados=0;const sockets=[];
    const deps={gerarQr:async(q)=>'data:,'+q,criarSocket:async()=>{criados++;const sock={ev:new EventEmitter(),groupFetchAllParticipating:async()=>({}),end(){}};sockets.push(sock);
      return{sock,saveCreds:async()=>{await tick(120);},aguardarPersistencia:async()=>{await tick(120);}};}};
    await wa.conectar('lucas-teste',deps);
    // Redefinicao rejeitada com conexao ativa e para outro usuario em homologacao.
    await assert.rejects(()=>wa.redefinirSessao('lucas-teste',{repositorio:{apagar:async()=>{}}}),/conexao\/operacao ativa/);
    await assert.rejects(()=>wa.redefinirSessao('mariana',{repositorio:{apagar:async()=>{}}}),/restrita ao operador piloto/);
    sockets[0].ev.emit('creds.update',{});
    sockets[0].ev.emit('connection.update',{connection:'close',lastDisconnect:{error:{output:{statusCode:515}}}});
    await assert.rejects(()=>wa.conectar('lucas-teste',deps),/Operacao de sessao em andamento/);
    await tick(300);assert.equal(criados,2);
    sockets[1].ev.emit('connection.update',{connection:'close',lastDisconnect:{error:{output:{statusCode:515}}}});
    await tick(20);assert.equal(criados,2);assert.equal(wa.estadoPublico('lucas-teste').fase,'encerrada');
    // Nova tentativa MANUAL: ganha uma unica recriacao 515 de novo.
    await wa.conectar('lucas-teste',deps);assert.equal(criados,3);
    sockets[2].ev.emit('connection.update',{connection:'close',lastDisconnect:{error:{output:{statusCode:515}}}});
    await tick(300);assert.equal(criados,4);assert.equal(wa.estadoPublico('lucas-teste').fase,'aguardando-qr');
    // Segundo 515 na mesma tentativa manual: limite nao reinicia na continuacao.
    sockets[3].ev.emit('connection.update',{connection:'close',lastDisconnect:{error:{output:{statusCode:515}}}});
    await tick(20);assert.equal(criados,4);assert.equal(wa.estadoPublico('lucas-teste').fase,'encerrada');
    // 401 persiste no registro (sobrevive reinicio) e API expoe campos p/ botao.
    await wa.conectar('lucas-teste',deps);
    sockets[4].ev.emit('connection.update',{connection:'close',lastDisconnect:{error:{output:{statusCode:401}}}});
    await tick(20);
    assert.equal(wa.registro('lucas-teste').bloqueado401,true);
    const rotas={};const app={get:(p,f)=>rotas['GET '+p]=f,post:(p,f)=>rotas['POST '+p]=f};
    wa.registrarRotas(app,{sessaoValida:()=>true,usuarioDaSessao:()=>({usuario:'lucas-teste',papel:'operador'}),repositorioSessao:{apagar:async()=>{}}});
    let corpo=null;const res={status(){return this;},json(b){corpo=b;return this;}};
    await rotas['GET /api/meu-whatsapp']({},res);
    assert.equal(corpo.bloqueado401,true);assert.equal(corpo.motivoFechamento,'sessao-invalida');
    const ui=fs.readFileSync('public/js/app/configuracoes.js','utf8');
    assert.ok(ui.includes('meu.bloqueado401'));assert.ok(ui.includes('Redefinir minha sessão'));
    await rotas['POST /api/meu-whatsapp/redefinir-sessao']({body:{confirmacao:true}},res);
    assert.equal(corpo.ok,true);assert.equal(wa.registro('lucas-teste').bloqueado401,false);
  }finally{
    wa.encerrarTentativa('lucas-teste');
    if(anterior===undefined)delete process.env.HOMOLOGACAO;else process.env.HOMOLOGACAO=anterior;
  }
});

test('M4 continuidade: falha persistencia 401 visivel, socket antigo nao sobrescreve',async()=>{
  const {EventEmitter}=require('events');
  const anterior=process.env.HOMOLOGACAO;process.env.HOMOLOGACAO='1';
  const tick=(ms)=>new Promise(r=>setTimeout(r,ms||5));
  const logs=[];const warnOriginal=console.warn;console.warn=(...a)=>logs.push(a.join(' '));
  try{
    wa.gravar('lucas-teste',{aceiteRisco:true,bloqueado401:false});
    await wa.redefinirSessao('lucas-teste',{repositorio:{apagar:async()=>{}}});
    // Armazenamento falhando: bloqueio 401 nao e silencioso.
    let tentativasGravar=0;const sockets=[];
    const deps={gerarQr:async(q)=>'data:,'+q,tentativasPersistencia401:2,esperaPersistencia401:async()=>{},
      gravarRegistro:async()=>{tentativasGravar++;throw new Error('armazenamento indisponivel');},
      criarSocket:async()=>{const sock={ev:new EventEmitter(),groupFetchAllParticipating:async()=>({}),end(){}};sockets.push(sock);return{sock};}};
    await wa.conectar('lucas-teste',deps);
    sockets[0].ev.emit('connection.update',{connection:'close',lastDisconnect:{error:{output:{statusCode:401}}}});
    await tick(30);
    const pub=wa.estadoPublico('lucas-teste');
    assert.equal(pub.bloqueado401,true);assert.equal(pub.bloqueio401PersistenciaFalhou,true);
    assert.equal(pub.bloqueio401PersistenciaPendente,false);assert.equal(tentativasGravar,2);
    assert.ok(logs.join('\n').includes('bloqueio401-persistencia-falha'));
    assert.ok(!logs.join('\n').includes('armazenamento indisponivel'));
    // Bloqueio em memoria impede reconectar mesmo sem persistir.
    await assert.rejects(()=>wa.conectar('lucas-teste',deps),/redefina manualmente/);
    // Redefinir com armazenamento falhando: erro explicito, bloqueio mantido.
    await assert.rejects(()=>wa.redefinirSessao('lucas-teste',{repositorio:{apagar:async()=>{}},gravarRegistro:deps.gravarRegistro,tentativasPersistencia401:1,esperaPersistencia401:async()=>{}}),/falhou ao gravar a liberacao/);
    assert.equal(wa.estadoPublico('lucas-teste').bloqueado401,true);
    // Armazenamento volta: redefinir limpa e flag some.
    await wa.redefinirSessao('lucas-teste',{repositorio:{apagar:async()=>{}}});
    assert.equal(wa.estadoPublico('lucas-teste').bloqueado401,false);
    assert.equal(wa.estadoPublico('lucas-teste').bloqueio401PersistenciaFalhou,false);
    // Reinicio simulado: bloqueio gravado no registro impede conectar.
    wa.gravar('lucas-teste',{aceiteRisco:true,bloqueado401:true});
    wa.estado('lucas-teste').bloqueado401=false;wa.limparCacheRegistros(); // memoria "nova" pos-reinicio
    await assert.rejects(()=>wa.conectar('lucas-teste',deps),/redefina manualmente/);
    await wa.redefinirSessao('lucas-teste',{repositorio:{apagar:async()=>{}}});
    // Instancia antiga do adaptador nao sobrescreve sessao mais recente.
    const {criarAuthStateCriptografado}=require('../sessaoCriptografada');
    const baileys=require('@whiskeysockets/baileys');
    let posts=0;const env={HOMOLOGACAO:'1',SUPABASE_URL:'https://exemplo.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'chave-teste',WHATSAPP_SESSION_KEY:'b'.repeat(64)};
    const fetchMock=async(url,opts)=>{const m=(opts&&opts.method)||'GET';if(m==='POST')posts++;
      return{ok:true,status:200,text:async()=>JSON.stringify([])};};
    const authAntiga=await criarAuthStateCriptografado({baileys,env,fetch:fetchMock,id:'usuario-lucas-teste'});
    const authNova=await criarAuthStateCriptografado({baileys,env,fetch:fetchMock,id:'usuario-lucas-teste'});
    await authAntiga.saveCreds();assert.equal(posts,0);
    await authNova.saveCreds();assert.equal(posts,1);
    // Concorrencia: cliques simultaneos seguem um socket so.
    let criados=0;const deps2={gerarQr:async(q)=>'data:,'+q,criarSocket:async()=>{criados++;await tick(20);
      const sock={ev:new EventEmitter(),groupFetchAllParticipating:async()=>({}),end(){}};return{sock};}};
    await Promise.all([wa.conectar('lucas-teste',deps2),wa.conectar('lucas-teste',deps2)]);
    assert.equal(criados,1);
  }finally{
    console.warn=warnOriginal;wa.encerrarTentativa('lucas-teste');
    if(anterior===undefined)delete process.env.HOMOLOGACAO;else process.env.HOMOLOGACAO=anterior;
  }
});
