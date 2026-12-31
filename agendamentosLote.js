'use strict';
const crypto=require('crypto');
const {normalizarUrlSupabase}=require('./supabaseUrl');
const OPERADORES=['lucas-barbara','patricia','mariana','rafael','lucas-teste'];
const TOLERANCIA_MS=10*60*1000;
const DESTINO_SIMULADO='homologacao-simulacao';
function limpar(u){return String(u||'').toLowerCase().replace(/[^a-z0-9_-]/g,'').slice(0,40);}
function parseHorario(v){
  const s=String(v||'').trim(); if(!s) return null;
  // datetime-local sem offset = America/Sao_Paulo (UTC-3, sem horário de verão atual)
  const local=s.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}(?::\d{2})?)$/);
  const d=local?new Date(local[1]+'T'+local[2]+'-03:00'):new Date(s);
  return Number.isFinite(d.getTime())?d:null;
}
function criarRepositorioMemoria(){
  const dados=new Map();
  return {
    async inserir(r){dados.set(r.id,structuredClone(r));return structuredClone(r);},
    async listar(usuario){return [...dados.values()].filter(r=>r.usuario===usuario).sort((a,b)=>a.executar_em.localeCompare(b.executar_em)).map(r=>structuredClone(r));},
    async obter(id){const r=dados.get(id);return r?structuredClone(r):null;},
    async devidos(agora){return [...dados.values()].filter(r=>r.estado==='agendado'&&Date.parse(r.executar_em)<=agora).map(r=>structuredClone(r));},
    async executandoExpirados(agora){return [...dados.values()].filter(r=>r.estado==='executando'&&Date.parse(r.lease_ate||0)<=agora).map(r=>structuredClone(r));},
    async atualizarSe(id,estados,patch){const r=dados.get(id);if(!r||!estados.includes(r.estado))return null;if(patch.estado==='executando'&&[...dados.values()].some(x=>x.id!==id&&x.usuario===r.usuario&&x.estado==='executando')){const e=new Error('Ja existe lote ativo para usuario');e.codigoSupabase='23505';throw e;}Object.assign(r,patch,{atualizado_em:new Date().toISOString()});return structuredClone(r);},
    async atualizarExecutor(id,token,patch){const r=dados.get(id);if(!r||r.estado!=='executando'||r.executor_token!==token)return null;Object.assign(r,patch,{atualizado_em:new Date().toISOString()});return structuredClone(r);},
    async atualizarResultado(id,token,ofertas){const r=dados.get(id);if(!r||r.executor_token!==token||!['executando','pausado','cancelado'].includes(r.estado))return null;r.ofertas=structuredClone(ofertas);r.atualizado_em=new Date().toISOString();return structuredClone(r);}
  };
}
function criarRepositorioSupabase(opcoes){
  const o=opcoes||{};const url=normalizarUrlSupabase((o.env||process.env).SUPABASE_URL);const chave=String((o.env||process.env).SUPABASE_SERVICE_ROLE_KEY||'').trim();const fetchImpl=o.fetch||globalThis.fetch;
  if(!url||!chave)return null;
  async function chamar(caminho,metodo,corpo){
    const r=await fetchImpl(url+'/rest/v1/'+caminho,{method:metodo||'GET',headers:{apikey:chave,Authorization:'Bearer '+chave,'Content-Type':'application/json',Prefer:'return=representation'},body:corpo===undefined?undefined:JSON.stringify(corpo)});
    const t=await r.text();let d=null;try{d=t?JSON.parse(t):null;}catch{}
    if(!r.ok){const codigoSupabase=String((d&&d.code)||'').replace(/[^A-Za-z0-9_]/g,'').slice(0,32);const textoErro=[d&&d.message,d&&d.details,d&&d.hint].filter(Boolean).join(' ');const achou=textoErro.match(/constraint "([A-Za-z0-9_]+)"/);const constraintSupabase=achou?achou[1].slice(0,80):'';const e=new Error('Agendamentos indisponíveis no banco (HTTP '+r.status+(codigoSupabase?', '+codigoSupabase:'')+(constraintSupabase?', '+constraintSupabase:'')+').');e.codigo='agendamentos_banco';e.status=503;e.httpStatus=r.status;e.codigoSupabase=codigoSupabase||undefined;e.constraintSupabase=constraintSupabase||undefined;console.error('[agendamentos-banco] http='+r.status+' codigo='+(codigoSupabase||'sem-codigo')+' constraint='+(constraintSupabase||'sem-constraint'));throw e;}
    return d;
  }
  const enc=encodeURIComponent;
  return {
    async inserir(r){const d=await chamar('agendamentos_lote','POST',r);return d&&d[0];},
    async listar(usuario){return chamar('agendamentos_lote?usuario=eq.'+enc(usuario)+'&order=executar_em.asc&select=*');},
    async obter(id){const d=await chamar('agendamentos_lote?id=eq.'+enc(id)+'&select=*&limit=1');return d&&d[0]||null;},
    async devidos(agora){return chamar('agendamentos_lote?estado=eq.agendado&executar_em=lte.'+enc(new Date(agora).toISOString())+'&order=executar_em.asc&select=*');},
    async executandoExpirados(agora){return chamar('agendamentos_lote?estado=eq.executando&lease_ate=lte.'+enc(new Date(agora).toISOString())+'&select=*');},
    async atualizarSe(id,estados,patch){
      const filtro=estados.map(enc).join(',');
      const d=await chamar('agendamentos_lote?id=eq.'+enc(id)+'&estado=in.('+filtro+')','PATCH',Object.assign({},patch,{atualizado_em:new Date().toISOString()}));
      return d&&d[0]||null;
    },
    async atualizarExecutor(id,token,patch){const d=await chamar('agendamentos_lote?id=eq.'+enc(id)+'&estado=eq.executando&executor_token=eq.'+enc(token),'PATCH',Object.assign({},patch,{atualizado_em:new Date().toISOString()}));return d&&d[0]||null;},
    async atualizarResultado(id,token,ofertas){const d=await chamar('agendamentos_lote?id=eq.'+enc(id)+'&executor_token=eq.'+enc(token)+'&estado=in.(executando,pausado,cancelado)','PATCH',{ofertas,atualizado_em:new Date().toISOString()});return d&&d[0]||null;}
  };
}
function validarNovo(usuario,corpo,agora,opcoes){
  usuario=limpar(usuario); if(!OPERADORES.includes(usuario))throw Object.assign(new Error('Usuário sem permissão para agendar.'),{status:403});
  const destinoJid=String(corpo.destinoJid||corpo.grupoJid||''); const simulado=destinoJid===DESTINO_SIMULADO; const homologacao=Boolean(opcoes&&opcoes.homologacao)||String(process.env.HOMOLOGACAO||'')==='1'; if(simulado&&!homologacao)throw Object.assign(new Error('Destino simulado existe somente em homologação.'),{status:403}); if(!simulado&&!/@g\.us$/.test(destinoJid))throw Object.assign(new Error('Selecione um grupo de destino válido.'),{status:400});
  const quando=parseHorario(corpo.executarEm||corpo.horario||corpo.dataHora); if(!quando||quando.getTime()<=agora)throw Object.assign(new Error('Escolha data e horário futuros (America/Sao_Paulo).'),{status:400});
  const ofertas=Array.isArray(corpo.ofertas)?corpo.ofertas.filter(Boolean):[];
  if(!ofertas.length||ofertas.some(o=>!String(o.mensagemAprovada||'').trim()))throw Object.assign(new Error('Agende somente ofertas aprovadas coletivamente.'),{status:400,codigo:'oferta_nao_aprovada'});
  return {id:crypto.randomUUID(),usuario,destino_jid:destinoJid,destino_nome:String(corpo.destinoNome||(simulado?'Destino simulado (homologação)':'')).slice(0,160)||null,executar_em:quando.toISOString(),intervalo_segundos:Math.min(600,Math.max(5,Math.round(Number(corpo.intervaloSegundos)||120))),estado:'agendado',ofertas:ofertas.map(o=>{const copia=structuredClone(o);copia._usuario=usuario;copia.usuario=usuario;copia.login=usuario;if(copia.p&&typeof copia.p==='object'){copia.p._usuario=usuario;copia.p.usuario=usuario;}return{oferta:copia,status:'pendente'};}),tentativas:0,executor_token:null,lease_ate:null,iniciado_em:null,erro:null,criado_em:new Date(agora).toISOString(),atualizado_em:new Date(agora).toISOString()};
}
function criarServico(deps){
  deps=deps||{};const repo=deps.repositorio||criarRepositorioSupabase(deps)||criarRepositorioMemoria();
  const agoraFn=deps.agora||(()=>Date.now());const esperar=deps.esperar||(ms=>new Promise(r=>setTimeout(r,ms)));
  const bloqueio=deps.bloqueioGlobalAtivo||(()=>require('./registroOperacional').bloqueioGlobalAtivo());
  const conciliarUsuario=deps.conciliarUsuario||(async(usuario,agendamento)=>{
    // Fila + Meus Links duraveis no servidor, por operador, sem
    // navegador, a partir do registro duravel do agendamento
    // (agendamentos_lote.ofertas) + lote_itens.
    return require('./whatsappAuto').conciliarEnviadasServidor(usuario,agendamento);
  });
  const enviarItem=deps.enviarItem||(async(ag,item)=>{
    if(String(process.env.HOMOLOGACAO||'')==='1')return{status:'simulada'};
    const papel=ag.usuario==='lucas-barbara'?'admin':'operador';
    // Motor existente: reconfirma preço/link/titularidade, idempotência e auditoria.
    return require('./whatsappUsuario').enviar(ag.usuario,papel,ag.destino_jid,'',true,{oferta:item.oferta});
  });
  async function criar(usuario,corpo){
    const registro=validarNovo(usuario,corpo,agoraFn(),{homologacao:deps.homologacao});
    if(registro.usuario==='lucas-teste'&&!(deps.homologacao||String(process.env.HOMOLOGACAO||'')==='1'))throw Object.assign(new Error('lucas-teste existe somente em homologação.'),{status:403});
    if(registro.destino_jid!==DESTINO_SIMULADO&&deps.destinoAutorizado&&!(await deps.destinoAutorizado(registro.usuario,registro.destino_jid)))throw Object.assign(new Error('Destino fora dos grupos deste usuário.'),{status:403});
    const validar=deps.validarAprovacao||(async(u,o)=>require('./registroOperacional').buscarAprovacao(o.aprovacaoId));
    for(const item of registro.ofertas){
      const o=item.oferta;const fixture=(deps.homologacao||String(process.env.HOMOLOGACAO||'')==='1')&&String(o.aprovacaoId||'').startsWith('simulacao-homologacao-');
      if(fixture){item.aprovacao={id:o.aprovacaoId,mensagem:o.mensagemAprovada,simulada:true};continue;}
      if(!o.aprovacaoId)throw Object.assign(new Error('Oferta sem aprovação durável.'),{status:400,codigo:'oferta_nao_aprovada'});
      const reg=await validar(registro.usuario,o);
      if(!reg||reg.usuario!==registro.usuario||reg.mensagem!==o.mensagemAprovada)throw Object.assign(new Error('Aprovação durável divergente ou de outro usuário.'),{status:403,codigo:'aprovacao_divergente'});
      item.aprovacao={id:reg.id,mensagem:reg.mensagem,snapshot:reg.snapshot||null,versao:reg.versao||null,aprovadoEm:reg.aprovadoEm||null};
      o.mensagemAprovada=reg.mensagem;o.aprovacaoVersao=reg.versao||o.aprovacaoVersao;
    }
    return repo.inserir(registro);
  }
  async function listar(usuario){return repo.listar(limpar(usuario));}
  async function controlar(usuario,id,acao){
    usuario=limpar(usuario);const atual=await repo.obter(id);
    if(!atual||atual.usuario!==usuario)throw Object.assign(new Error('Agendamento não encontrado.'),{status:404});
    if(acao==='cancelar'){
      const r=await repo.atualizarSe(id,['agendado','pausado','executando'],{estado:'cancelado'});
      if(!r)throw Object.assign(new Error('Agendamento já encerrado.'),{status:409});return r;
    }
    if(acao==='pausar'){
      const r=await repo.atualizarSe(id,['agendado','executando'],{estado:'pausado'});
      if(!r)throw Object.assign(new Error('Agendamento não pode ser pausado agora.'),{status:409});return r;
    }
    if(acao==='retomar'){
      // Retomada pela interface: concilia enviadas confirmadas do
      // registro duravel (fila/Meus Links) antes de reagendar; so
      // pendentes/erro retomam, enviada/duvidosa nunca reenviam.
      // Falha de conciliacao entra em recuperacao automatica no
      // servidor (whatsappAuto), inclusive se ja estiver concluido.
      await conciliarUsuario(usuario,atual).catch(()=>{});
      // Dois pedidos simultaneos: a transicao e CAS; quem perde nao
      // interfere na execucao ativa nem retorna null — relê e devolve
      // o estado ja retomado (idempotente).
      const jaRetomado=async()=>{
        const fresco=await repo.obter(id);
        if(fresco&&fresco.usuario===usuario&&['agendado','executando'].includes(fresco.estado))return fresco;
        throw Object.assign(new Error('Agendamento não está pausado.'),{status:409});
      };
      if(atual.estado==='concluido_com_erros'){
        const retomaveis=(atual.ofertas||[]).some(i=>['pendente','erro'].includes(i.status));
        if(!retomaveis)throw Object.assign(new Error('Agendamento sem itens retomáveis.'),{status:409});
        return (await repo.atualizarSe(id,['concluido_com_erros'],{estado:'agendado',executar_em:new Date(agoraFn()).toISOString(),erro:null}))||jaRetomado();
      }
      if(atual.estado!=='pausado')return jaRetomado();
      if(!atual.iniciado_em&&agoraFn()-Date.parse(atual.executar_em)>TOLERANCIA_MS){
        return (await repo.atualizarSe(id,['pausado'],{estado:'nao_executado',erro:'Horário perdido além da tolerância de 10 minutos; crie novo agendamento.'}))||jaRetomado();
      }
      return (await repo.atualizarSe(id,['pausado'],{estado:'agendado',executar_em:atual.iniciado_em?new Date(agoraFn()).toISOString():atual.executar_em,erro:null}))||jaRetomado();
    }
    throw Object.assign(new Error('Ação inválida.'),{status:400});
  }
  async function reconciliar(){
    const expirados=await repo.executandoExpirados(agoraFn());let total=0;
    for(const ag of expirados){
      const ofertas=ag.ofertas.map(i=>i.status==='enviando'?{...i,status:'duvidosa'}:i);
      const r=await repo.atualizarSe(ag.id,['executando'],{estado:'pausado',ofertas,lease_ate:null,erro:'Execução interrompida reconciliada; confirmados/incertos não serão reenviados. Retome para continuar os pendentes.'});
      if(r){total++;await conciliarUsuario(ag.usuario,r).catch(()=>{});}
    }return total;
  }
  async function executarUm(ag){
    const agora=agoraFn();
    if(!ag.iniciado_em&&agora-Date.parse(ag.executar_em)>TOLERANCIA_MS)return repo.atualizarSe(ag.id,['agendado'],{estado:'nao_executado',erro:'Não executado: atraso além de 10 minutos. Crie novo agendamento.'});
    if(await bloqueio())return repo.atualizarSe(ag.id,['agendado'],{estado:'impedido_bloqueio',erro:'Bloqueio global ativo no horário; não disparará depois automaticamente.'});
    const simulado=ag.destino_jid===DESTINO_SIMULADO||deps.homologacao||String(process.env.HOMOLOGACAO||'')==='1';
    if(!simulado&&deps.conectadoUsuario&&!(await deps.conectadoUsuario(ag.usuario))){
      if(deps.tentarReconectar)await deps.tentarReconectar(ag.usuario).catch(()=>false);
      if(!(await deps.conectadoUsuario(ag.usuario))){
        if(deps.avisarOperador)await deps.avisarOperador(ag.usuario,'WhatsApp desconectado; lote não consumido. Reconecte dentro da tolerância.').catch(()=>{});
        return repo.atualizarSe(ag.id,['agendado'],{erro:'WhatsApp desconectado; lote não consumido. Reconecte dentro da tolerância de 10 minutos.'});
      }
    }
    const token=crypto.randomUUID();const leaseMs=Math.max(5*60*1000,(ag.intervalo_segundos+120)*1000);
    let atual;
    try{atual=await repo.atualizarSe(ag.id,['agendado'],{estado:'executando',executor_token:token,iniciado_em:ag.iniciado_em||new Date(agora).toISOString(),tentativas:(ag.tentativas||0)+1,lease_ate:new Date(agora+leaseMs).toISOString(),erro:null});}
    catch(e){if(e.codigoSupabase==='23505')return repo.obter(ag.id);throw e;}
    if(!atual)return null;
    // Retomada: enviadas de execucao anterior conciliam do registro
    // duravel antes de qualquer novo envio.
    await conciliarUsuario(atual.usuario,atual).catch(()=>{});
    const renovar=setInterval(()=>{repo.atualizarExecutor(atual.id,token,{lease_ate:new Date(agoraFn()+leaseMs).toISOString()}).catch(()=>{});},deps.leaseRenovarMs||60000);if(renovar.unref)renovar.unref();
    try{
    for(let i=0;i<atual.ofertas.length;i++){
      const fresco=await repo.obter(atual.id);
      if(!fresco||fresco.estado!=='executando'||fresco.executor_token!==token)return fresco;
      atual=fresco;
      if(['enviada','simulada','duvidosa'].includes(atual.ofertas[i].status))continue;
      if(await bloqueio())return repo.atualizarExecutor(atual.id,token,{estado:'impedido_bloqueio',lease_ate:null,executor_token:null,erro:'Bloqueio global ativado durante o lote; itens restantes não dispararão automaticamente.'});
      atual.ofertas[i]={...atual.ofertas[i],status:'enviando'};
      atual=await repo.atualizarExecutor(atual.id,token,{ofertas:atual.ofertas,lease_ate:new Date(agoraFn()+leaseMs).toISOString()});
      if(!atual)return null;
      let confirmada=false;
      try{const resultado=await enviarItem(atual,atual.ofertas[i]);confirmada=!(resultado&&resultado.status==='simulada');atual.ofertas[i]={...atual.ofertas[i],status:confirmada?'enviada':'simulada',enviadoEm:confirmada?new Date(agoraFn()).toISOString():undefined,resultado:resultado&&resultado.mensagemId?{mensagemId:resultado.mensagemId}:undefined,aviso:resultado&&resultado.aviso?resultado.aviso:undefined};}
      catch(e){
        // So pre-transporte comprovado volta a pendente; transporte
        // iniciado/desconhecido = duvidosa, nunca pendente automatico.
        const preTransporte=require('./conciliacaoLote').classificarFalhaEnvio(e)==='pre_transporte';
        atual.ofertas[i]={...atual.ofertas[i],status:preTransporte?'pendente':'duvidosa',erro:String(e.message||e).slice(0,200),codigo:e.codigo||undefined};
        if(e.codigo==='limite_diario'){
          const gravadoLimite=await repo.atualizarResultado(atual.id,token,atual.ofertas);
          if(!gravadoLimite)return null;
          return repo.atualizarExecutor(atual.id,token,{estado:'pausado',lease_ate:null,executor_token:null,erro:'Limite diário atingido; pendentes preservados. Retome após elevar o limite ou no próximo dia.'});
        }
      }
      const gravado=await repo.atualizarResultado(atual.id,token,atual.ofertas);
      if(!gravado)return null;atual=gravado;
      // Concilia DEPOIS de gravar o resultado duravel, a partir dele:
      // enviada sai da fila e entra em Meus Links sem duplicar.
      if(confirmada)await conciliarUsuario(atual.usuario,atual).catch(()=>{});
      if(atual.estado!=='executando')return atual;
      if(i<atual.ofertas.length-1)await esperar(atual.intervalo_segundos*1000);
    }
    const pendentes=atual.ofertas.some(i=>i.status==='pendente');
    if(pendentes)return repo.atualizarExecutor(atual.id,token,{estado:'pausado',lease_ate:null,executor_token:null,erro:'Itens pendentes preservados (bloqueio antes do transporte). Retome após corrigir.'});
    const erros=atual.ofertas.some(i=>['erro','duvidosa'].includes(i.status));
    return repo.atualizarExecutor(atual.id,token,{estado:erros?'concluido_com_erros':'concluido',lease_ate:null,executor_token:null});
    }finally{clearInterval(renovar);}
  }
  async function tick(){
    await reconciliar();
    const devidos=await repo.devidos(agoraFn());const resultados=[];
    // Um por usuário por tick; usuários diferentes não se bloqueiam entre si.
    const porUsuario=new Map();for(const ag of devidos)if(!porUsuario.has(ag.usuario))porUsuario.set(ag.usuario,ag);
    await Promise.all([...porUsuario.values()].map(async ag=>{resultados.push(await executarUm(ag));}));
    return resultados;
  }
  let timer=null;
  function iniciar(intervaloMs){if(timer)return timer;const rodar=()=>tick().catch(e=>console.error('[agendamentos]',String(e.message||e).slice(0,160)));rodar();timer=setInterval(rodar,intervaloMs||30000);if(timer.unref)timer.unref();return timer;}
  function parar(){if(timer)clearInterval(timer);timer=null;}
  return {criar,listar,controlar,tick,reconciliar,iniciar,parar,repositorio:repo};
}
function registrarRotas(app,deps){
  const servico=deps.servico||criarServico(deps);
  const guard=(req,res)=>{if(!deps.sessaoValida(req)){res.status(401).json({erro:'Sessao invalida'});return null;}const u=deps.usuarioDaSessao(req);if(!u||!OPERADORES.includes(limpar(u.usuario||u.id))){res.status(403).json({erro:'Usuário sem permissão.'});return null;}return limpar(u.usuario||u.id);};
  const tratar=(res,e)=>res.status(e.status||500).json({ok:false,codigo:e.codigo,erro:e.message});
  app.post('/api/agendamentos',async(req,res)=>{const u=guard(req,res);if(!u)return;try{res.status(201).json({ok:true,agendamento:await servico.criar(u,req.body||{})});}catch(e){tratar(res,e);}});
  app.get('/api/agendamentos',async(req,res)=>{const u=guard(req,res);if(!u)return;try{res.json({ok:true,agendamentos:await servico.listar(u)});}catch(e){tratar(res,e);}});
  for(const acao of ['pausar','retomar','cancelar']){
    app.post('/api/agendamentos/:id/'+acao,async(req,res)=>{const u=guard(req,res);if(!u)return;try{res.json({ok:true,agendamento:await servico.controlar(u,req.params.id,acao)});}catch(e){tratar(res,e);}});
  }
  return servico;
}
module.exports={OPERADORES,TOLERANCIA_MS,DESTINO_SIMULADO,parseHorario,validarNovo,criarRepositorioMemoria,criarRepositorioSupabase,criarServico,registrarRotas};
