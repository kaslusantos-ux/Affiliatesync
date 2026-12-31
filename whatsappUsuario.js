// WhatsApp por usuario: QR/sessao cifrada isolada, aceite de risco e prova em teste antes do oficial.
const fs = require("fs");
const path = require("path");
const { criarAuthStateCriptografado, criarRepositorioSessao } = require("./sessaoCriptografada");
const ambienteHomologacao = require("./ambienteHomologacao");
let verificarOfertaUsuario = null;
function definirVerificador(fn) { verificarOfertaUsuario = fn; }
const estados = new Map();
const arquivo = path.join(__dirname, "whatsapp-usuario-estado.json");
function limpar(u) { return String(u || "").toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 40); }
function sessaoId(u) { return "usuario-" + limpar(u); }
function podeOficial(u, papel) { u = limpar(u); return ["lucas-barbara","patricia","mariana","rafael"].includes(u)||(u==="lucas-teste"&&process.env.HOMOLOGACAO==="1"); }
function destinoValido(grupos, jid) { return /@g\.us$/.test(String(jid || "")) && (grupos || []).some((g) => g.id === jid); }
function lerRegistros() { try { return JSON.parse(fs.readFileSync(arquivo, "utf8")); } catch { return {}; } }
function salvarRegistros(r) { try { fs.writeFileSync(arquivo, JSON.stringify(r)); } catch {} }
function registro(u) { const r = lerRegistros(); return r[limpar(u)] || {}; }
function gravar(u, patch) { const r = lerRegistros(); r[limpar(u)] = { ...(r[limpar(u)] || {}), ...patch }; salvarRegistros(r); return r[limpar(u)]; }
const cacheRegistros=new Map();const {normalizarUrlSupabase}=require("./supabaseUrl");
function supabaseCfg(){const url=normalizarUrlSupabase(process.env.SUPABASE_URL);const chave=String(process.env.SUPABASE_SERVICE_ROLE_KEY||"").trim();return url&&chave?{url,chave}:null;}
async function supabaseRegistro(caminho,metodo,corpo){const cfg=supabaseCfg();if(!cfg)return null;const r=await fetch(cfg.url+"/rest/v1/"+caminho,{method:metodo||"GET",headers:{apikey:cfg.chave,Authorization:"Bearer "+cfg.chave,"Content-Type":"application/json",Prefer:"resolution=merge-duplicates,return=representation"},body:corpo===undefined?undefined:JSON.stringify(corpo)});const t=await r.text();if(!r.ok)throw new Error("Estado WhatsApp individual indisponivel no banco (HTTP "+r.status+").");return t?JSON.parse(t):null;}
async function carregarRegistro(u){u=limpar(u);if(cacheRegistros.has(u))return cacheRegistros.get(u);let reg=registro(u);if(supabaseCfg()){const linhas=await supabaseRegistro("lote_estado?id=eq."+encodeURIComponent("whatsapp-usuario:"+u)+"&select=config");const cfg=linhas&&linhas[0]&&linhas[0].config;if(cfg&&cfg.tipo==="whatsapp-usuario"&&cfg.registro)reg=cfg.registro;}cacheRegistros.set(u,reg);return reg;}
async function gravarRegistro(u,patch){u=limpar(u);const atual=await carregarRegistro(u);const reg={...atual,...patch};cacheRegistros.set(u,reg);gravar(u,patch);if(supabaseCfg())await supabaseRegistro("lote_estado?on_conflict=id","POST",[{id:"whatsapp-usuario:"+u,config:{tipo:"whatsapp-usuario",registro:reg},atualizado_em:new Date().toISOString()}]);return reg;}
function limparCacheRegistros(){cacheRegistros.clear();}
function registroCache(u){u=limpar(u);return cacheRegistros.get(u)||registro(u);}

function estado(u) { u = limpar(u); if (!estados.has(u)) estados.set(u, { sock: null, qr: null, conectado: false, grupos: [], fase: "desconectado", tentativa: 0, conectando: null, codigoDesconexao: null, precisaNovoQr: false, ultimoErro: null, reinicios515: 0, bloqueado401: false, geracaoSessao: 0, motivoFechamento: null, persistencia: Promise.resolve(), persistenciaFalhou: false, bloqueio401PersistenciaFalhou: false, bloqueio401PersistenciaPendente: false }); return estados.get(u); }
function estadoPublico(u) { const e = estado(u); return { conectado: !!e.conectado, qr: e.fase === "qr" && !e.conectado ? e.qr : null, fase: e.fase, tentativa: e.tentativa, codigoDesconexao: e.codigoDesconexao || null, precisaNovoQr: !!e.precisaNovoQr, bloqueado401: !!e.bloqueado401, bloqueio401PersistenciaFalhou: !!e.bloqueio401PersistenciaFalhou, bloqueio401PersistenciaPendente: !!e.bloqueio401PersistenciaPendente, motivoFechamento: e.motivoFechamento || null, ultimoErro: e.ultimoErro || null, grupos: e.grupos || [] }; }
function logQr(u, evento, codigo, extras) { const e=estado(u); const seguro={}; for(const k of ["sessaoRestaurada","credenciaisRegistradas","qrsEmitidos","fase","tentativa","motivoFechamento"]) if(extras&&k in extras) seguro[k]=extras[k]; console.warn("[whatsapp-usuario]", JSON.stringify({ usuario: limpar(u), evento, codigo: Number.isFinite(codigo) ? codigo : null, tentativa:e.tentativa, fase:e.fase, qrsEmitidos:e.qrsEmitidos||0, credenciaisRegistradas:e.credenciaisRegistradas||0, sessaoRestaurada:!!e.sessaoRestaurada, ...seguro })); }

async function persistirBloqueio401(u, valor, deps) {
  // Nunca silencioso: retry limitado, flag visivel na API e log sanitizado.
  // O bloqueio em memoria vale mesmo se o armazenamento falhar; a flag
  // avisa que ele pode nao sobreviver a reinicio ate persistir.
  const e = estado(u);
  const gravarFn = (deps && deps.gravarRegistro) || gravarRegistro;
  const tentativas = Math.max(1, (deps && deps.tentativasPersistencia401) || 3);
  const espera = (deps && deps.esperaPersistencia401) || ((ms) => new Promise((r) => setTimeout(r, ms)));
  e.bloqueio401PersistenciaPendente = true;
  let ultimoErro = null;
  for (let i = 1; i <= tentativas; i++) {
    try {
      await gravarFn(u, valor ? { bloqueado401: true, bloqueado401Em: new Date().toISOString() } : { bloqueado401: false });
      e.bloqueio401PersistenciaPendente = false; e.bloqueio401PersistenciaFalhou = false;
      logQr(u, valor ? "bloqueio401-persistido" : "bloqueio401-limpo", valor ? 401 : null);
      return true;
    } catch (err) { ultimoErro = err; if (i < tentativas) await espera(50 * i); }
  }
  e.bloqueio401PersistenciaPendente = false; e.bloqueio401PersistenciaFalhou = true;
  e.ultimoErro = valor
    ? "Sessao invalida (401). Bloqueio ativo, mas falhou ao gravar no armazenamento; redefina manualmente a sua sessao."
    : "Falha ao gravar a liberacao do bloqueio 401 no armazenamento.";
  logQr(u, "bloqueio401-persistencia-falha", valor ? 401 : null, { motivoFechamento: "falha-persistencia" });
  return false;
}
async function criarSocketPadrao(u) {
  const baileys = await import("@whiskeysockets/baileys");
  const auth = await criarAuthStateCriptografado({ baileys, id: sessaoId(u) });
  const sock = baileys.default({ auth: auth.state, printQRInTerminal: false });
  return { sock, saveCreds: auth.saveCreds, aguardarPersistencia: auth.aguardarPersistencia, invalidarPersistencia: auth.invalidarPersistencia, restaurada: !!auth.restaurada };
}
function conectar(u, deps, opcoesInternas) {
  u = limpar(u);
  const e = estado(u);
  if (e.sock) return Promise.resolve(e);
  if (e.conectando) return e.conectando;
  if (e.operacao) return Promise.reject(new Error("Operacao de sessao em andamento ("+e.operacao+"); aguarde concluir."));
  const promessa = (async () => {
    if(process.env.HOMOLOGACAO==='1'&&u!=='lucas-teste'&&!ambienteHomologacao.avaliarExcecaoConexao({usuario:u}).permitida)ambienteHomologacao.bloquearEnvioRealSeHomologacao('meu-whatsapp/conectar');
    const regAtual = await carregarRegistro(u);
    if (!regAtual.aceiteRisco) throw new Error("Aceite explicito do risco e obrigatorio antes de conectar o WhatsApp.");
    if (regAtual.bloqueado401) { e.bloqueado401 = true; e.motivoFechamento = e.motivoFechamento || "sessao-invalida"; }
    if (e.bloqueado401) throw new Error("Sessao invalida (401): redefina manualmente a sua sessao antes de conectar novamente.");
    if (e.sock) return e;
    e.tentativa += 1;
    const tentativa = e.tentativa;
    const continuacao515 = !!(opcoesInternas && opcoesInternas.continuacao515);
    // Nova tentativa MANUAL ganha uma unica recriacao 515; a continuacao
    // automatica do pareamento preserva o contador (limite nao reinicia).
    if (!continuacao515) e.reinicios515 = 0; e.fase = "aguardando-qr"; e.qr = null; e.conectado = false; if (!continuacao515) e.codigoDesconexao = null; e.ultimoErro = null; e.motivoFechamento = null; e.qrsEmitidos = 0; e.credenciaisRegistradas = 0; e.sessaoRestaurada = false; e.persistenciaFalhou = false; 
    logQr(u, "tentativa-iniciada", null);
    const criar = (deps && deps.criarSocket) || criarSocketPadrao;
    const gerado = await criar(u);
    const sock = gerado && gerado.sock ? gerado.sock : gerado;
    // Outra tentativa/manual encerrou enquanto o socket era criado:
    // nao adota socket orfao nem sobrescreve o estado vigente.
    if (e.tentativa !== tentativa || e.sock) { try { sock.end && sock.end(); } catch {} return e; }
    e.sock = sock;
    e.sessaoRestaurada = !!(gerado && gerado.restaurada); e.aguardarPersistencia = gerado && gerado.aguardarPersistencia; e.invalidarPersistencia = gerado && gerado.invalidarPersistencia;
    logQr(u, e.sessaoRestaurada ? "sessao-restaurada" : "sessao-nova", null);
    const geracao = e.geracaoSessao || 0;
    if (gerado && gerado.saveCreds) sock.ev.on("creds.update", (...args) => { if (e.sock !== sock || e.tentativa !== tentativa || (e.geracaoSessao || 0) !== geracao) return; e.credenciaisRegistradas = (e.credenciaisRegistradas || 0) + 1; e.persistencia = Promise.resolve(e.persistencia).then(async () => { if (e.tentativa !== tentativa || (e.geracaoSessao || 0) !== geracao) return; await gerado.saveCreds(...args); logQr(u, "credenciais-registradas", null); }).catch(() => { e.persistenciaFalhou = true; logQr(u, "credenciais-falha-persistencia", null); }); });
    const vigente = () => e.sock === sock && e.tentativa === tentativa && (e.geracaoSessao || 0) === geracao;
    sock.ev.on("connection.update", async (up) => {
      if (!vigente()) return;
      if (up.qr) {
        e.qrsEmitidos = (e.qrsEmitidos || 0) + 1;
        e.qrSeq = (e.qrSeq || 0) + 1; const seq = e.qrSeq;
        let qr = null;
        try { qr = deps && deps.gerarQr ? await deps.gerarQr(up.qr) : await require("qrcode").toDataURL(up.qr); } catch { qr = null; }
        if (!vigente() || e.qrSeq !== seq || e.fase === "encerrada" || e.conectado) return;
        e.qr = qr; e.fase = qr ? "qr" : "aguardando-qr";
        logQr(u, "qr-atualizado", null);
      }
      if (up.connection === "connecting") { logQr(u, "conectando", null); }
      if (up.connection === "open") { e.conectado = true; e.qr = null; e.fase = "conectado"; e.precisaNovoQr = false; e.bloqueado401 = false; e.reinicios515 = 0; persistirBloqueio401(u, false, deps); logQr(u, "conectado", null); await atualizarGrupos(u).catch(() => {}); }
      if (up.connection === "close") {
        const bruto = up.lastDisconnect && up.lastDisconnect.error && up.lastDisconnect.error.output && up.lastDisconnect.error.output.statusCode;
        const codigo = Number.isFinite(Number(bruto)) && bruto != null ? Number(bruto) : null;
        e.conectado = false; e.sock = null; e.qr = null; e.codigoDesconexao = codigo;
        // 515 (restartRequired) e etapa normal do pareamento: continua
        // com no maximo uma recriacao por tentativa; o contador nao e
        // reiniciado na continuacao (continuacao515), entao um segundo
        // 515 encerra sem reconexao automatica.
        e.motivoFechamento = codigo === 515 ? "reinicio-pareamento" : codigo === 401 ? "sessao-invalida" : codigo ? "desconexao" : "desconhecido";
        if (codigo === 515 && (e.reinicios515 || 0) < 1) {
          e.reinicios515 = (e.reinicios515 || 0) + 1; e.fase = "aguardando-qr"; e.operacao = "recriando515";
          logQr(u, "reinicio-515", codigo, { motivoFechamento: e.motivoFechamento });
          // Aguarda persistencia concluir; falha interrompe sem novo socket.
          Promise.all([Promise.resolve(e.persistencia), e.aguardarPersistencia ? e.aguardarPersistencia() : null]).then(() => {
            e.operacao = null;
            if (e.persistenciaFalhou) { e.fase = "encerrada"; e.ultimoErro = "Falha ao persistir credenciais. Tentativa encerrada sem reconectar."; logQr(u, "encerrado-persistencia", codigo, { motivoFechamento: "falha-persistencia" }); return; }
            if (!e.sock && e.fase === "aguardando-qr" && (e.geracaoSessao || 0) === geracao) conectar(u, deps, { continuacao515: true }).catch(() => {});
          }).catch(() => { e.operacao = null; e.persistenciaFalhou = true; e.fase = "encerrada"; e.ultimoErro = "Falha ao persistir credenciais. Tentativa encerrada sem reconectar."; logQr(u, "encerrado-persistencia", codigo, { motivoFechamento: "falha-persistencia" }); });
          return;
        }
        e.fase = "encerrada";
        e.precisaNovoQr = codigo === 401;
        if (codigo === 401) { e.bloqueado401 = true; persistirBloqueio401(u, true, deps); }
        e.ultimoErro = e.precisaNovoQr ? "Sessao invalida (401): redefina manualmente a sua sessao antes de conectar novamente." : "Tentativa encerrada. Toque em Conectar para tentar novamente.";
        logQr(u, "encerrado", codigo, { motivoFechamento: e.motivoFechamento });
      }
    });
    return e;
  })();
  e.conectando = promessa;
  promessa.catch(() => { if (e.fase === "aguardando-qr" && !e.sock) { e.fase = "encerrada"; e.qr = null; } }).finally(() => { if (e.conectando === promessa) e.conectando = null; });
  return promessa;
}
async function redefinirSessao(u, deps) {
  // Redefinicao manual exclusiva da sessao deste operador; nao toca
  // principal nem outros usuarios. Exige acao explicita de quem chama.
  u = limpar(u);
  if (process.env.HOMOLOGACAO === "1" && u !== "lucas-teste" && !ambienteHomologacao.avaliarExcecaoConexao({usuario:u}).permitida) throw new Error("Redefinicao em homologacao restrita ao operador piloto lucas-teste ou a excecao de conexao vigente.");
  const antes = estado(u);
  if (antes.conectado || antes.sock || antes.conectando || antes.operacao) throw new Error("Redefinicao rejeitada: ha conexao/operacao ativa desta sessao.");
  antes.operacao = "redefinindo";
  try {
    antes.geracaoSessao = (antes.geracaoSessao || 0) + 1;
    if (antes.invalidarPersistencia) antes.invalidarPersistencia();
    await Promise.allSettled([Promise.resolve(antes.persistencia), antes.aguardarPersistencia ? antes.aguardarPersistencia() : null]);
    const repo = (deps && deps.repositorio) || criarRepositorioSessao({ id: sessaoId(u) });
    await repo.apagar();
    const limpou = await persistirBloqueio401(u, false, deps);
    if (!limpou) throw new Error("Sessao apagada, mas falhou ao gravar a liberacao do bloqueio 401; tente redefinir novamente.");
  } finally { antes.operacao = null; }
  const e = estado(u); e.fase = "encerrada"; e.qr = null; e.precisaNovoQr = true; e.bloqueado401 = false; e.motivoFechamento = null; e.sessaoRestaurada = false; e.persistencia = Promise.resolve(); e.persistenciaFalhou = false; e.aguardarPersistencia = null; e.invalidarPersistencia = null;
  logQr(u, "sessao-redefinida-manual", null);
  return estadoPublico(u);
}
function encerrarTentativa(u) {
  u = limpar(u); const e = estado(u);
  if (e.conectado) return estadoPublico(u);
  e.tentativa += 1; const sock = e.sock; e.sock = null; e.qr = null; e.conectado = false; e.fase = "encerrada";
  e.ultimoErro = "Tentativa encerrada. Toque em Conectar para tentar novamente.";
  if (sock) { try { sock.end && sock.end(); } catch {} try { sock.ws && sock.ws.close && sock.ws.close(); } catch {} }
  logQr(u, "encerrado-manual", e.codigoDesconexao);
  return estadoPublico(u);
}
const ultimaReconexao=new Map();
async function reconectarControlado(u){u=limpar(u);if(process.env.HOMOLOGACAO==='1')return false;const e=estado(u);if(e.conectado&&e.sock)return true;if(e.precisaNovoQr)return false;const agora=Date.now();if(agora-(ultimaReconexao.get(u)||0)<5*60*1000)return false;ultimaReconexao.set(u,agora);try{await conectar(u);return estado(u).conectado;}catch{return false;}}
function conectado(u){const e=estado(u);return Boolean(e.sock&&e.conectado);}
async function atualizarGrupos(u) {
  const e = estado(u);
  if (!e.sock) return [];
  const todos = await e.sock.groupFetchAllParticipating();
  e.grupos = Object.values(todos).map((g) => ({ id: g.id, nome: g.subject, participantes: (g.participants || []).length || g.id }));
  return e.grupos;
}
async function enviarInterno(u, papel, jid, texto, oficial, opcoes, ctxExcecao) {
  // Bloqueio global vale para TODO transporte real, inclusive teste
  // com texto nao-oferta e lote multi-grupo (que passa por aqui).
  await require("./envioSeguro").garantirBloqueioGlobal(opcoes || {});
  u = limpar(u);
  const op = opcoes || {};
  const oferta = op.oferta || (texto && typeof texto === 'object' ? texto : null);
  let textoFinal = oferta ? String(oferta.mensagemAprovada || '') : String(texto || "");
  const pareceOferta = true; // texto livre nunca contorna aprovacao
  let chaveReserva = null; let mensagemId = null;
  // Falhas ate o sendMessage sao pre-transporte comprovadas:
  // codigo explicito + transporteIniciado=false (podem voltar a
  // pendente). Depois do transporte, nunca pendente automatico.
  const erroPre = (mensagem, codigo) => {
    const erro = new Error(mensagem);
    erro.codigo = codigo; erro.transporteIniciado = false;
    return erro;
  };
  if (oficial && !podeOficial(u, papel)) throw erroPre("Operador nao oficial para este envio.", 'operador_nao_oficial');
  const reg = await carregarRegistro(u);
  if (!reg.aceiteRisco) throw erroPre("Sem aceite de risco registrado.", 'aceite_risco_ausente');
  const e = estado(u);
  if (!e.sock || !e.conectado) throw erroPre("WhatsApp deste usuario nao conectado.", 'whatsapp_desconectado');
  if (!e.grupos.length) await atualizarGrupos(u);
  if (!destinoValido(e.grupos, jid)) throw erroPre("Destino fora dos grupos deste usuario.", 'destino_invalido');
  if (pareceOferta) {
    // Camada obrigatoria unica: sem oferta aprovada/reconfirmada nao sai.
    if (!oferta) { const erro = new Error("Envio de oferta exige oferta aprovada registrada; texto solto bloqueado."); erro.codigo = 'oferta_nao_aprovada'; erro.transporteIniciado = false; throw erro; }
    const envioSeguro = require("./envioSeguro");
    const verificar = async (o) => {
      const link = String((o.precoSnapshot && o.precoSnapshot.linkAfiliado) || o.linkAfiliado || o.link || '');
      if (envioSeguro.urlMlAutorizada(link)) {
        const rec = await require("./whatsappAuto").__reconfirmarMlParaTeste(o, op.buscarMl || null, u);
        const atual = rec && rec.__snapshotReconfirmado;
        if (!atual) return { ok: false, codigo: 'reconfirmacao_sem_evidencia', motivo: 'Reconfirmacao ML sem dados comparaveis; envio bloqueado.' };
        return { ok: true, codigo: 'ml_reconfirmado', snapshotAtual: atual };
      }
      const base = op.verificarOferta || verificarOfertaUsuario;
      if (!base) return { ok: false, codigo: 'sem_verificador', motivo: 'Reconfirmacao operacional indisponivel; envio bloqueado.' };
      return base(o);
    };
    const autorizacao = await envioSeguro.autorizarEnvio({
      usuario: u, oferta, destinoJid: jid, destinosValidos: e.grupos.map((g) => g.id),
      verificar, comprovarLink: op.comprovarLink, registro: op.registroLink,
      reservar: true, payloadTexto: textoFinal || undefined
    });
    if (!autorizacao.ok) { const erro = new Error(autorizacao.motivo); erro.codigo = autorizacao.codigo; erro.transporteIniciado = false; throw erro; }
    textoFinal = autorizacao.mensagem;
    chaveReserva = autorizacao.chaveIdempotencia;
    oferta.etapaOferta = 'reconfirmada';
  }
  // Auditoria/idempotencia: registra 'enviando' antes; falha de
  // transporte vira 'duvidosa' (sem retentativa automatica).
  // Reserva atomica ja feita em autorizarEnvio (estado 'enviando'),
  // com a chave canonica usuario|aprovacao|destino da autorizacao.
  let reservaLimite = null;
  if (oficial && !op.semReservaLimite) {
    const wa = require('./whatsappAuto');
    try {
      // Id estavel por aprovacao/destino: retomada apos liberacao
      // reativa a mesma reserva (liquido 1), nunca conta 2x.
      reservaLimite = await wa.reservarContadorDiario(u, wa.limiteEfetivo(null, u),
        chaveReserva ? { chave: chaveReserva } : undefined);
    } catch (erroReserva) {
      // Nada chegou ao transporte: cancela a reserva de idempotencia
      // para a oferta poder ser retomada, sem consumir limite.
      if (chaveReserva) await require("./envioSeguro").finalizarReserva(chaveReserva, 'cancelada',
        { erro: String(erroReserva && erroReserva.message || erroReserva).slice(0, 160) }).catch(() => {});
      erroReserva.codigo = erroReserva.codigo || 'reserva_contador_falhou'; erroReserva.transporteIniciado = false;
      throw erroReserva;
    }
    if (!reservaLimite) {
      if (chaveReserva) await require("./envioSeguro").finalizarReserva(chaveReserva, 'cancelada',
        { erro: 'limite_diario' }).catch(() => {});
      const erro = new Error('Limite diario atingido para este operador.');
      erro.codigo = 'limite_diario'; erro.transporteIniciado = false; throw erro;
    }
  }
  // Final4 x OS-004 (individual): bloqueio global reconfirmado apos a
  // reserva e dia sincrono colado no transporte; virada libera a
  // reserva de ontem e repete uma vez no novo dia, senao fail-closed.
  for (let tentativaFinal = 0; ; tentativaFinal++) {
    try {
      await require("./envioSeguro").garantirBloqueioGlobal(opcoes || {});
    } catch (erroBloqueio) {
      if (reservaLimite) await require('./whatsappAuto').liberarReservaContador(reservaLimite).catch(() => {});
      if (chaveReserva) await require("./envioSeguro").finalizarReserva(chaveReserva, 'cancelada', { erro: 'bloqueio_global' }).catch(() => {});
      erroBloqueio.transporteIniciado = false;
      throw erroBloqueio;
    }
    const waFinal = require('./whatsappAuto');
    if (!reservaLimite || reservaLimite.dia === waFinal.hojeLocal()) break;
    // Pendencia de reconciliacao registrada no registro do operador
    // (sem segredos): reserva/cota incerta nunca some em silencio.
    const registrarPendenciaReserva = async (motivo, reserva) => {
      const pendencia = { motivo, usuario: u, diaReserva: reserva && reserva.dia || null,
        reservaId: reserva && reserva.id || null, chaveIdempotencia: chaveReserva || null,
        em: new Date().toISOString() };
      console.warn('[whatsapp-usuario] pendencia-reconciliacao-reserva',
        JSON.stringify({ usuario: u, motivo, diaReserva: pendencia.diaReserva }));
      try {
        const atuais = registroCache(u).pendenciasReconciliacaoReserva || [];
        await gravarRegistro(u, { pendenciasReconciliacaoReserva: atuais.concat(pendencia).slice(-20) });
      } catch (ePendencia) { /* log acima preserva o rastro */ }
      return pendencia;
    };
    const cancelarIdempotencia = async (motivo, reserva) => {
      if (!chaveReserva) return true;
      try {
        await require("./envioSeguro").finalizarReserva(chaveReserva, 'cancelada', { erro: motivo });
        return true;
      } catch (eFinalizar) {
        await registrarPendenciaReserva('finalizar_idempotencia_falhou:' + motivo, reserva || reservaLimite);
        return false;
      }
    };
    try {
      await waFinal.liberarReservaContador(reservaLimite);
    } catch (erroLiberacao) {
      // Liberacao do dia anterior incerta: fail-closed. Sem nova
      // reserva (nao consome cota duplicada) e sem transporte; a
      // reserva antiga segue registrada para reconciliacao e a
      // oferta volta a pendente (idempotencia cancelada).
      await registrarPendenciaReserva('liberacao_reserva_dia_anterior_falhou', reservaLimite);
      const idempotenciaOk = await cancelarIdempotencia('liberacao_reserva_falhou', reservaLimite);
      const erro = erroPre('Falha ao liberar a reserva do dia anterior; envio nao realizado.', 'liberacao_reserva_falhou');
      erro.reconciliacaoPendente = true;
      if (!idempotenciaOk) erro.idempotenciaPendente = true;
      throw erro;
    }
    reservaLimite = null;
    if (tentativaFinal >= 1 || !oficial || op.semReservaLimite) {
      if (chaveReserva) await require("./envioSeguro").finalizarReserva(chaveReserva, 'cancelada', { erro: 'virada_dia' }).catch(() => {});
      throw erroPre('Virada do dia durante a autorizacao final; envio nao realizado.', 'contador_diario_indisponivel');
    }
    try {
      reservaLimite = await waFinal.reservarContadorDiario(u, waFinal.limiteEfetivo(null, u),
        chaveReserva ? { chave: chaveReserva } : undefined);
    } catch (erroReservaNovoDia) {
      // Persistencia incerta (ex.: timeout apos gravar): a reserva
      // tem id deterministico por usuario|dia|chave, entao a
      // retomada reativa a MESMA reserva (liquido 1), nunca conta
      // 2x. Idempotencia cancelada preserva a oferta pendente e a
      // pendencia fica registrada para reconciliacao da cota.
      await registrarPendenciaReserva('reserva_novo_dia_falhou', { dia: waFinal.hojeLocal() });
      const idempotenciaOk = await cancelarIdempotencia('reserva_novo_dia_falhou', { dia: waFinal.hojeLocal() });
      const erro = erroPre('Falha ao reservar cota no novo dia; envio nao realizado.',
        erroReservaNovoDia.codigo || 'reserva_contador_falhou');
      erro.reconciliacaoPendente = true;
      if (!idempotenciaOk) erro.idempotenciaPendente = true;
      throw erro;
    }
    if (!reservaLimite) {
      if (chaveReserva) await require("./envioSeguro").finalizarReserva(chaveReserva, 'cancelada', { erro: 'limite_diario' }).catch(() => {});
      throw erroPre('Limite diario atingido para este operador.', 'limite_diario');
    }
  }
  if (ctxExcecao && ctxExcecao.config) {
    // Reconfirmacao sincrona da excecao imediatamente antes do
    // transporte, sem await entre a checagem e o sendMessage:
    // expiracao/revogacao durante as consultas assincronas bloqueia.
    const reavaliacao = ambienteHomologacao.avaliarExcecaoTransporte({
      usuario: u, destinoJid: jid,
      aprovacaoId: oferta && oferta.aprovacaoId,
      rota: (opcoes || {}).origemOperacao });
    if (!reavaliacao.permitida || reavaliacao.config.id !== ctxExcecao.config.id) {
      if (reservaLimite) await require('./whatsappAuto').liberarReservaContador(reservaLimite).catch(() => {});
      if (chaveReserva) await require("./envioSeguro").finalizarReserva(chaveReserva, 'cancelada', { erro: 'excecao_revogada_antes_transporte' }).catch(() => {});
      throw ambienteHomologacao.erroExcecaoNegada(reavaliacao.motivo || 'excecao_revogada');
    }
  }
  try {
    const respostaEnvio = await e.sock.sendMessage(jid, { text: textoFinal });
    mensagemId = respostaEnvio && ((respostaEnvio.key && respostaEnvio.key.id) || respostaEnvio.id) || null;
  } catch (erroEnvio) {
    if (chaveReserva) {
      await require("./envioSeguro").finalizarReserva(chaveReserva, 'duvidosa',
        { erro: String(erroEnvio && erroEnvio.message || erroEnvio).slice(0, 160) }).catch(() => {});
    }
    erroEnvio.codigo = erroEnvio.codigo || 'envio_duvidoso';
    erroEnvio.status = 'duvidosa';
    erroEnvio.transporteIniciado = true;
    throw erroEnvio;
  }
  let aviso = null;
  if (chaveReserva) {
    try {
      await require("./envioSeguro").finalizarReserva(chaveReserva, 'enviada', mensagemId ? { mensagemId: String(mensagemId) } : {});
    } catch (e) { aviso = 'auditoria_pendente'; }
  }
  if (!oficial) {
    try {
      await gravarRegistro(u, { testeOk: true, testeEm: new Date().toISOString(), testeGrupo: jid, testeGrupos: [...new Set([...(reg.testeGrupos || []), jid])] });
    } catch (eRegistro) { aviso = aviso || 'auditoria_pendente'; }
  }
  const grupo = e.grupos.find((g) => g.id === jid);
  return { ok: true, enviada: true, status: 'enviada', oficial: !!oficial,
    jid, destinoJid: jid, grupoNome: grupo ? grupo.nome : null, aviso, mensagemId: mensagemId ? String(mensagemId) : undefined };
}

async function enviar(u, papel, jid, texto, oficial, opcoes) {
  u = limpar(u);
  const op = opcoes || {};
  // Transporte real (individual/excecao/producao): oferta ficticia do
  // Laboratorio nunca envia, mesmo aprovada/na allowlist.
  const ofertaReal = op.oferta || (texto && typeof texto === 'object' ? texto : null);
  if (ambienteHomologacao.ehOfertaFicticiaLaboratorio(ofertaReal)) {
    throw ambienteHomologacao.erroOfertaFicticiaLaboratorio();
  }
  if (!ambienteHomologacao.ehHomologacao()) {
    return enviarInterno(u, papel, jid, texto, oficial, opcoes, null);
  }
  // Homologacao: bloqueio integral, exceto a excecao controlada
  // vigente. Usuario vem da sessao autenticada (quem chama), destino
  // e aprovacao sao conferidos contra a configuracao do servidor e a
  // origem e fixada pelo servidor (individual-manual); parametro do
  // navegador nao autoriza nada. Socket e sempre o individual dela.
  const oferta = op.oferta || (texto && typeof texto === 'object' ? texto : null);
  const avaliacao = ambienteHomologacao.avaliarExcecaoTransporte({
    usuario: u, destinoJid: jid,
    aprovacaoId: oferta && oferta.aprovacaoId, rota: op.origemOperacao });
  if (!avaliacao.permitida || !oficial) {
    if (avaliacao.motivo !== 'excecao_inexistente_ou_expirada') {
      throw ambienteHomologacao.erroExcecaoNegada(
        !oficial ? 'rota_fora_da_excecao' : avaliacao.motivo);
    }
    ambienteHomologacao.bloquearEnvioRealSeHomologacao(
      oficial ? 'meu-whatsapp/oficial' : 'meu-whatsapp/teste');
  }
  const cfg = avaliacao.config;
  // Vaga duravel e atomica reaproveitando a idempotencia do Supabase
  // (insert ignore-duplicates por id deterministico): reinicio,
  // repeticao de clique ou mudanca de data nao renovam a vaga;
  // enviada/duvidosa consomem, cancelada reativa so a mesma aprovacao.
  // A lista de aprovacoes (<= limite <= 3) limita o total.
  const chaveExcecao = 'homologacao-excecao|' + cfg.id + '|' + u + '|' +
    String(oferta.aprovacaoId);
  const registroOperacional = require('./registroOperacional');
  // Sem fallback local: a vaga so existe no Supabase duravel. Opcoes
  // de teste podem injetar env/fetch do Supabase, nunca arquivo local.
  const registroOpcoes = Object.assign({}, op.registroOpcoes || {},
    { exigirSupabase: true });
  delete registroOpcoes.arquivo;
  const vaga = await registroOperacional.reservarEnvio({
    usuario: u, aprovacaoId: oferta.aprovacaoId, destino: jid,
    chaveIdempotencia: chaveExcecao,
    detalhe: { excecaoId: cfg.id, rota: 'individual-manual' }
  }, registroOpcoes);
  if (!vaga.reservado) {
    throw ambienteHomologacao.erroExcecaoNegada('vaga_excecao_consumida');
  }
  console.log('[homologacao] excecao_vaga_reservada usuario=' + u);
  try {
    const resultado = await enviarInterno(u, papel, jid, texto, oficial, opcoes, { config: cfg });
    await registroOperacional.atualizarReserva(chaveExcecao, 'enviada',
      { excecaoId: cfg.id, mensagemId: resultado.mensagemId || null }, registroOpcoes)
      .catch(() => { resultado.aviso = resultado.aviso || 'auditoria_pendente'; });
    return resultado;
  } catch (erro) {
    const estadoVaga = erro && erro.transporteIniciado ? 'duvidosa' : 'cancelada';
    await registroOperacional.atualizarReserva(chaveExcecao, estadoVaga,
      { excecaoId: cfg.id, erro: String((erro && erro.codigo) || 'falha').slice(0, 80) },
      registroOpcoes).catch(() => {});
    throw erro;
  }
}
function encerrarConexao(u) {
  // Revogacao da excecao: encerra a conexao temporaria preservando as
  // credenciais da operadora (nao apaga sessao; reconectar exige nova
  // autorizacao vigente em homologacao).
  u = limpar(u); const e = estado(u);
  const sock = e.sock; e.sock = null; e.qr = null; e.conectado = false;
  e.fase = "encerrada"; e.tentativa += 1;
  e.ultimoErro = "Conexao temporaria encerrada.";
  if (sock) { try { sock.end && sock.end(); } catch {} try { sock.ws && sock.ws.close && sock.ws.close(); } catch {} }
  logQr(u, "conexao-temporaria-encerrada", e.codigoDesconexao);
  return estadoPublico(u);
}

const jobsLoteMulti = new Map(); async function destinosValidos(u, jids) {   const e = estado(u);   if (!e.grupos.length) await atualizarGrupos(u);   const unicos = [...new Set((jids || []).map(String))];   const validos = unicos.filter((jid) => destinoValido(e.grupos, jid));   if (!validos.length) throw new Error("Selecione ao menos um grupo seu.");   if (validos.length !== unicos.length) throw new Error("Destino fora dos grupos deste usuario.");   return validos.map((jid) => { const g = e.grupos.find((x) => x.id === jid); return { jid, nome: (g && g.nome) || jid }; }); } async function salvarDestinos(u, jids) {   const destinos = await destinosValidos(u, jids);   await gravarRegistro(u, { destinos, destinosEm: new Date().toISOString() });   return destinos; } function loteMultiAtual(u) { return registro(u).loteMulti || null; } function gravarLoteMulti(u, lote) { gravar(u, { loteMulti: lote }); } function esperar(ms) { return new Promise((r) => setTimeout(r, ms)); } async function aguardarSePausado(u, jid) {   for (;;) {     const lote = loteMultiAtual(u);     if (!lote || lote.estado === "cancelado") return false;     const g = (lote.grupos || []).find((x) => x.jid === jid);     if (!g || g.estado !== "pausado") return true;     await esperar(2000);   } } async function executarLoteMulti(u, papel, lote, textos, intervaloSegundos, limiteDiario, ofertasLote, opcoesLote) {   try {     for (const grupo of lote.grupos) {       grupo.estado = "enviando";       gravarLoteMulti(u, lote);       for (let i = 0; i < textos.length; i++) {         if (!(await aguardarSePausado(u, grupo.jid))) { lote.estado = "cancelado"; grupo.estado = "cancelado"; gravarLoteMulti(u, lote); return; }         const reservaLimite = await require('./whatsappAuto').reservarContadorDiario(u, limiteDiario, { chave: 'multi|' + grupo.jid + '|' + (((ofertasLote || [])[i] || {}).aprovacaoId || i) });         if (!reservaLimite) { grupo.estado = "limite"; grupo.ultimoErro = "Limite diario atingido (" + limiteDiario + ")."; lote.estado = "limite"; gravarLoteMulti(u, lote); return; }         try {           await enviar(u, papel, grupo.jid, textos[i], true, Object.assign({}, opcoesLote || {}, { oferta: (ofertasLote || [])[i], semReservaLimite: true }));           grupo.enviadas++; grupo.processadas++;           lote.log.push({ em: new Date().toISOString(), jid: grupo.jid, nome: grupo.nome, indice: i + 1, total: textos.length, ok: true });         } catch (err) {           if (err.codigo === 'limite_diario') { grupo.estado = "limite"; grupo.ultimoErro = "Limite diario atingido (" + limiteDiario + ")."; lote.estado = "limite"; gravarLoteMulti(u, lote); return; }           grupo.erros++; grupo.processadas++; grupo.ultimoErro = err.message; grupo.estado = "erro";           lote.log.push({ em: new Date().toISOString(), jid: grupo.jid, nome: grupo.nome, indice: i + 1, total: textos.length, ok: false, erro: err.message });           lote.log = lote.log.slice(-200); lote.atualizadoEm = new Date().toISOString(); gravarLoteMulti(u, lote);           break;         }         lote.log = lote.log.slice(-200); lote.atualizadoEm = new Date().toISOString(); gravarLoteMulti(u, lote);         const ultimoGrupo = grupo === lote.grupos[lote.grupos.length - 1];         if (!(ultimoGrupo && i === textos.length - 1)) await esperar(intervaloSegundos * 1000);       }       if (grupo.estado === "enviando") grupo.estado = "concluido";       gravarLoteMulti(u, lote);     }     if (lote.estado === "enviando") lote.estado = lote.grupos.some((g) => g.estado === "erro") ? "concluido_com_erros" : "concluido";     lote.atualizadoEm = new Date().toISOString(); gravarLoteMulti(u, lote);   } finally { jobsLoteMulti.delete(limpar(u)); } } async function iniciarLoteMulti(u, papel, opcoes) {   ambienteHomologacao.bloquearEnvioRealSeHomologacao('meu-whatsapp/lote-multi');   opcoes = opcoes || {};   if (jobsLoteMulti.has(limpar(u))) throw new Error("Ja existe um lote multiplo em andamento para este usuario.");   if (!podeOficial(u, papel)) throw new Error("Operador nao oficial para envio em varios grupos.");   const ofertasLote = Array.isArray(opcoes.ofertas) ? opcoes.ofertas.filter(Boolean) : []; if (!ofertasLote.length) { const erro = new Error("Lote multi-grupo exige ofertas aprovadas registradas; textos soltos nao sao aceitos."); erro.codigo = 'oferta_nao_aprovada'; erro.transporteIniciado = false; throw erro; } const textos = ofertasLote.map((o) => String(o.mensagemAprovada || "").trim()); if (textos.some((t) => !t)) { const erro = new Error("Oferta sem mensagem aprovada no lote multi-grupo."); erro.codigo = 'oferta_nao_aprovada'; erro.transporteIniciado = false; throw erro; }   const destinos = await salvarDestinos(u, opcoes.jids || (registro(u).destinos || []).map((d) => d.jid));   const reg = registro(u);   const semTeste = destinos.filter((d) => !(reg.testeGrupo === d.jid || (reg.testeGrupos || []).includes(d.jid)));   if (semTeste.length) throw new Error("Faca a prova em teste nestes grupos antes do oficial: " + semTeste.map((d) => d.nome).join(", "));   const intervaloSegundos = Math.min(600, Math.max(5, Number(opcoes.intervaloSegundos) || 120));   const limiteDiario = require('./whatsappAuto').limiteEfetivo(null, u); /* OS-004: servidor decide (1..400), cliente nao amplia */   const lote = { estado: "enviando", iniciadoEm: new Date().toISOString(), atualizadoEm: new Date().toISOString(), intervaloSegundos, limiteDiario, totalOfertas: textos.length, grupos: destinos.map((d) => ({ jid: d.jid, nome: d.nome, total: textos.length, enviadas: 0, processadas: 0, erros: 0, duplicados: 0, estado: "aguardando", ultimoErro: null })), log: [] };   gravarLoteMulti(u, lote);   const job = executarLoteMulti(u, papel, lote, textos, intervaloSegundos, limiteDiario, ofertasLote, opcoes);   jobsLoteMulti.set(limpar(u), job);   job.catch(() => {});   return lote; } function controlarLoteMulti(u, jid, acao) {   const lote = loteMultiAtual(u);   if (!lote) throw new Error("Nenhum lote multiplo registrado.");   if (acao === "cancelar") { lote.estado = "cancelado"; lote.grupos.forEach((g) => { if (["enviando", "aguardando", "pausado"].includes(g.estado)) g.estado = "cancelado"; }); }   else { const g = lote.grupos.find((x) => x.jid === jid); if (!g) throw new Error("Grupo fora do lote atual."); g.estado = acao === "pausar" ? "pausado" : "enviando"; }   lote.atualizadoEm = new Date().toISOString(); gravarLoteMulti(u, lote); return lote; } function registrarRotas(app, deps) {   registrarRotasBase(app, deps);   const guard = (req, res) => { if (!deps.sessaoValida(req)) { res.status(401).json({ erro: "Sessao invalida" }); return null; } return deps.usuarioDaSessao(req); };   app.post("/api/meu-whatsapp/destinos", async (req, res) => { const u = guard(req, res); if (!u) return; try { res.json({ ok: true, destinos: await salvarDestinos(u.usuario || u, req.body.jids || []) }); } catch (err) { res.status(400).json({ erro: err.message }); } });   app.get("/api/meu-whatsapp/lote-multi", (req, res) => { const u = guard(req, res); if (!u) return; res.json({ ok: true, loteMulti: loteMultiAtual(u.usuario || u), destinos: registro(u.usuario || u).destinos || [] }); });   app.post("/api/meu-whatsapp/lote-multi", (req, res) => res.status(403).json({ ok: false, codigo: "rota_desativada_mvp", erro: "Multi-grupo desativado no MVP; use envio individual/lote para um destino autorizado." }));   app.post("/api/meu-whatsapp/lote-multi/controle", (req, res) => { const u = guard(req, res); if (!u) return; try { res.json({ ok: true, loteMulti: controlarLoteMulti(u.usuario || u, req.body.jid, req.body.acao) }); } catch (err) { res.status(400).json({ erro: err.message }); } }); } function registrarRotasBase(app, { sessaoValida, usuarioDaSessao, repositorioSessao }) {
  const guard = (req, res) => { if (!sessaoValida(req)) { res.status(401).json({ erro: "Sessao invalida" }); return null; } return usuarioDaSessao(req); };
  app.get("/api/meu-whatsapp", async (req, res) => { const u = guard(req, res); if (!u) return; const e = estado(u.usuario || u); const reg = await carregarRegistro(u.usuario || u).catch(()=>registro(u.usuario || u)); const pub=estadoPublico(u.usuario || u); if(reg.bloqueado401){pub.bloqueado401=true;pub.motivoFechamento=pub.motivoFechamento||"sessao-invalida";} res.json({ conectado: pub.conectado, qr: pub.qr, fase: pub.fase, tentativa: pub.tentativa, codigoDesconexao: pub.codigoDesconexao, precisaNovoQr: pub.precisaNovoQr, bloqueado401: pub.bloqueado401, bloqueio401PersistenciaFalhou: pub.bloqueio401PersistenciaFalhou, bloqueio401PersistenciaPendente: pub.bloqueio401PersistenciaPendente, motivoFechamento: pub.motivoFechamento, ultimoErro: pub.ultimoErro, grupos: e.grupos, aceiteRisco: !!reg.aceiteRisco, testeOk: !!reg.testeOk, podeOficial: podeOficial(u.usuario || u, u.papel), destinos: reg.destinos || [], testeGrupos: reg.testeGrupos || (reg.testeGrupo ? [reg.testeGrupo] : []), loteMulti: reg.loteMulti || null, excecaoConexaoPermitida: ambienteHomologacao.avaliarExcecaoConexao({usuario:u.usuario||u}).permitida }); });
  app.post("/api/meu-whatsapp/aceite", (req, res) => { const u = guard(req, res); if (!u) return; if (!req.body || req.body.aceite !== true) return res.status(400).json({ erro: "Aceite explicito obrigatorio" }); gravarRegistro(u.usuario || u, { aceiteRisco: true, aceiteEm: new Date().toISOString() }).then(()=>res.json({ ok: true })).catch(err=>res.status(500).json({erro:err.message})); });
  app.post("/api/meu-whatsapp/conectar", async (req, res) => { const u = guard(req, res); if (!u) return; try { await conectar(u.usuario || u); res.json({ ok: true }); } catch (err) { res.status(400).json({ erro: err.message }); } });
  app.post("/api/meu-whatsapp/redefinir-sessao", async (req, res) => { const u = guard(req, res); if (!u) return; if (!req.body || req.body.confirmacao !== true) return res.status(400).json({ erro: "Confirmacao explicita obrigatoria" }); try { res.json({ ok: true, ...(await redefinirSessao(u.usuario || u, repositorioSessao ? { repositorio: repositorioSessao } : undefined)) }); } catch (err) { res.status(400).json({ erro: err.message }); } });
  app.post("/api/meu-whatsapp/encerrar-conexao", (req, res) => { const u = guard(req, res); if (!u) return; const login = u.usuario || u; if (process.env.HOMOLOGACAO !== "1" || (login !== "lucas-teste" && !ambienteHomologacao.avaliarExcecaoConexao({usuario:login}).permitida)) return res.status(403).json({ erro: "Encerramento temporario restrito a homologacao autorizada." }); res.json({ ok: true, ...encerrarConexao(login) }); });
  app.post("/api/meu-whatsapp/encerrar", (req, res) => { const u = guard(req, res); if (!u) return; res.json({ ok: true, ...encerrarTentativa(u.usuario || u) }); });
  app.get("/api/meu-whatsapp/grupos", async (req, res) => { const u = guard(req, res); if (!u) return; try { res.json({ grupos: await atualizarGrupos(u.usuario || u) }); } catch (err) { res.status(400).json({ erro: err.message }); } });
  app.post("/api/meu-whatsapp/teste", (req, res) => res.status(403).json({ ok: false, codigo: "rota_desativada_mvp", erro: "Rota alternativa desativada no MVP; use o motor unico individual/lote." }));
  app.post("/api/meu-whatsapp/oficial", (req, res) => res.status(403).json({ ok: false, codigo: "rota_desativada_mvp", erro: "Rota alternativa desativada no MVP; use o motor unico individual/lote." }));
}
function destinosAutorizadosUsuario(u) {
  const reg = registroCache(u);
  const salvos = (reg.destinos || []).map((d) => d && d.jid).filter((j) => /@g\.us$/.test(String(j || '')));
  const proprios = (estado(u).grupos || []).map((g) => g && g.id).filter((j) => /@g\.us$/.test(String(j || '')));
  return Array.from(new Set(salvos.concat(proprios)));
}
module.exports = { persistirBloqueio401, limparCacheRegistros, limpar, sessaoId, podeOficial, destinoValido, registro, registroCache, carregarRegistro, gravarRegistro, gravar, estado, estadoPublico, encerrarTentativa, encerrarConexao, redefinirSessao, conectar, atualizarGrupos, enviar, registrarRotas, salvarDestinos, iniciarLoteMulti, controlarLoteMulti, loteMultiAtual, definirVerificador, destinosAutorizadosUsuario, reconectarControlado, conectado };
