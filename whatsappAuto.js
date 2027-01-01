const { registrarErro, mensagemQrNaoGerado } = require("./supabaseErro");
// Envio automatico em lote no WhatsApp (modelo NAO OFICIAL, via Baileys).
// Desligado por padrao. A sessao fica somente neste servidor, em .whatsapp-auto/
// (pasta ignorada pelo Git). Nunca registre senha, codigo ou QR em log/chat.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const OfertasRegras = require('./ofertasRegras.js');
const supabaseHistorico = require('./supabaseHistorico');
const loteEstado = require('./loteEstado'); const filaUsuario = require('./filaUsuario');const ofertaPreview = require('./ofertaPreview'); const linkCurto = require('./linkCurto');
const sessaoCriptografada = require('./sessaoCriptografada');
const ofertaFormato = require('./ofertaFormato');
const alertasAcesso = require('./alertasAcesso');
const ambienteHomologacao = require('./ambienteHomologacao');
const contadoresDiarios = require('./contadoresDiarios');
const { lerBufferCompletoLimitado, imagemIntegra } = require('./respostaLimitada');
const TETO_THUMBNAIL = 256 * 1024;

const DIR = process.env.WHATSAPP_AUTO_DIR || path.join(__dirname, '.whatsapp-auto');
const DIR_SESSAO = path.join(DIR, 'session');
const ARQ_CONFIG = path.join(DIR, 'config.json');
const ARQ_LOG = path.join(DIR, 'log.json');
const INTERVALO_MINIMO = 30;
const LINHA_FINAL_OFERTA = '_Esta oferta pode acabar a qualquer momento!_';

let sock = null; let baileysLib = null;
let estadoConexao = 'desconectado'; // desconectado | aguardando_qr | conectado | erro
let qrDataUrl = null;
let ultimoErro = '';
let sessaoInfo = { fonte: 'local', precisaNovoQr: false, aviso: null }; let qrPendente = false; let desconexaoManual = false;
let processando = false;
const processandoUsuarios = new Set(); // lote principal e operadores nao se bloqueiam
// Reivindicacao SINCRONA de processamento por operador (ressalva
// 14e5604): retomarLote/enviarLote reservam o operador antes de
// qualquer await. Dois pedidos simultaneos de retomada do mesmo
// operador: o segundo enxerga a reserva e retorna jaEmAndamento sem
// selecionar pendentes, sem marcar duvidosas e sem conciliar por
// cima da execucao ativa. Token distingue o dono da reserva do
// enviarLote interno da retomada (mesma execucao, nao libera).
const reivindicacoesProcessamento = new Map(); // usuario -> token
function reivindicarProcessamento(usuario, tokenExistente) {
  const atual = reivindicacoesProcessamento.get(usuario);
  if (atual) {
    return tokenExistente && atual === tokenExistente
      ? { token: atual, proprio: false } : null;
  }
  const token = tokenExistente || crypto.randomUUID();
  reivindicacoesProcessamento.set(usuario, token);
  processandoUsuarios.add(usuario);
  if (usuario === filaUsuario.USUARIO_LEGADO) processando = true;
  return { token, proprio: true };
}
function liberarProcessamento(usuario, reivindicacao) {
  if (!reivindicacao || !reivindicacao.proprio) return;
  if (reivindicacoesProcessamento.get(usuario) !== reivindicacao.token) return;
  reivindicacoesProcessamento.delete(usuario);
  processandoUsuarios.delete(usuario);
  if (usuario === filaUsuario.USUARIO_LEGADO) processando = false;
}
let pararFila = false; let canceladoFila = false; let cacheGrupos = { quando: 0, grupos: [] };

function garantirDir() { fs.mkdirSync(DIR_SESSAO, { recursive: true }); }
function lerJson(arq, padrao) { try { return JSON.parse(fs.readFileSync(arq, 'utf8')); } catch (e) { return padrao; } }
function gravarJson(arq, valor) { garantirDir(); fs.writeFileSync(arq, JSON.stringify(valor, null, 2), { mode: 0o600 }); }

function configPadrao() {
  return { enabled: false, pausado: false, grupoJid:'',grupoNome:'',gruposJids:[],gruposNomes:[], intervaloSegundos: 50, limiteDiario: 100, limitesPorOperador: {}, contadoresDiarios: {}, auditoriaLimite: [], agendamento: { ativo: false, horarios: [], fuso: 'America/Sao_Paulo', proximoLoteEm: null, ultimoLoteEm: null, ultimoResultado: null } };
}
const LIMITE_DIARIO_MAX = 400; // OS-004 retificacao CEO: faixa 1..400/conta, padrao 100
function validarLimiteDiario(v) { const n = Number(v); if (!Number.isInteger(n) || n < 1 || n > LIMITE_DIARIO_MAX) throw new Error('Limite diario invalido: informe um numero inteiro entre 1 e 400.'); return n; }
// Motor central: limite efetivo do operador (individual se configurado, senao geral).
// Snapshot no inicio do lote: alterar durante lote ativo nao muda o lote em curso
// (sem inconsistencia); vale do proximo lote. Contador do dia nunca e zerado aqui.
function limiteEfetivo(cfg, usuario) { const c = cfg || lerConfig(); const ind = usuario && c.limitesPorOperador ? c.limitesPorOperador[usuario] : null; const bruto = ind != null ? ind : c.limiteDiario; try { return validarLimiteDiario(bruto); } catch (e) { return 100; } }
function restantesDoDia(limite, enviados) { return Math.max(0, limite - Math.max(0, Number(enviados) || 0)); }

// OS-004: contadores persistentes por usuario+data (Brasilia), na config
// (local + Supabase via lote_estado principal; sem migracao). Reserva
// serializada em processo: check+incremento+persistencia atomicos entre
// operadores simultaneos; liberar so se o transporte nao foi acionado.
const CONTAS_LIMITE = ['lucas-barbara', 'patricia', 'mariana', 'rafael'];
// OS-004 fechamento: fila UNICA para toda mutacao da config (alteracao
// administrativa, reserva e liberacao). Sem isso, salvarConfig com snapshot
// antigo sobrescrevia contador incrementado durante o await remoto
// (perda de contador) e vice-versa. Fonte de verdade: config persistida
// (local + Supabase lote_estado principal), relida dentro da fila.
let filaContador = Promise.resolve();
function serializarContador(fn) { const r = filaContador.then(fn, fn); filaContador = r.catch(() => {}); return r; }
const reservasLiberadas = new Set(); // ids ja liberados: liberacao idempotente
function contadorUsuario(usuario, dia, cfg) {
  const c = cfg || lerConfig(); const d = dia || hojeLocal();
  const mapa = (c.contadoresDiarios && c.contadoresDiarios[d]) || {};
  if (mapa[usuario] != null) return Math.max(0, Number(mapa[usuario]) || 0);
  // Preserva contador existente: legado global pertence a lucas-barbara.
  if (usuario === 'lucas-barbara' && d === hojeLocal()) {
    // Final4: contador carregado em dia anterior nao renova sozinho;
    // so vale se foi lido/espelhado hoje. Novo dia comeca do log de
    // hoje (fuso Brasilia) / espelho do novo dia, nunca do ontem.
    const remotoHoje = estadoRemoto.diaContador === d ? Number(estadoRemoto.contadorDiario) || 0 : 0;
    return Math.max(enviadosHoje(), remotoHoje);
  }
  return 0;
}
function contadoresHoje(cfg) {
  const out = {};
  for (const u of CONTAS_LIMITE) out[u] = contadorUsuario(u, hojeLocal(), cfg);
  return out;
}
// OS-004 consolidacao: fonte unica persistente no Supabase (RPC atomica,
// contadoresDiarios.js + supabase-os004-contadores.sql). A config guarda
// apenas espelho de exibicao; quem decide e o banco. Sem Supabase
// configurado (dev/teste isolado), adaptador simulado em memoria semeado
// do espelho. Falha do Supabase propaga (fail-closed, sem envio no escuro).
let servicoContadores = null;
let adaptadorContadoresInjetado = null;
function obterServicoContadores() {
  if (servicoContadores) return servicoContadores;
  if (adaptadorContadoresInjetado) {
    servicoContadores = contadoresDiarios.criarServico(adaptadorContadoresInjetado);
  } else if (contadoresDiarios.configuracao().configurado) {
    servicoContadores = contadoresDiarios.criarServico(contadoresDiarios.criarAdaptadorSupabase());
  } else {
    const estado = { contadores: {}, reservas: {} };
    const cfg = lerConfig(); const dia = hojeLocal();
    for (const u of contadoresDiarios.USUARIOS_APROVADOS) {
      const n = contadorUsuario(u, dia, cfg);
      if (n > 0) estado.contadores[u + '|' + dia] = n;
    }
    servicoContadores = contadoresDiarios.criarServico(contadoresDiarios.criarAdaptadorMemoria(estado));
  }
  return servicoContadores;
}
function fonteContadores() { return obterServicoContadores().fonte; }
function espelharContador(usuario, dia, contador) {
  const cfg = lerConfig();
  cfg.contadoresDiarios = cfg.contadoresDiarios || {};
  for (const d of Object.keys(cfg.contadoresDiarios)) {
    if (d < new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10)) delete cfg.contadoresDiarios[d];
  }
  cfg.contadoresDiarios[dia] = Object.assign({}, cfg.contadoresDiarios[dia], { [usuario]: contador });
  gravarJson(ARQ_CONFIG, cfg);
  if (dia === hojeLocal()) {
    estadoRemoto.contadorDiario = contadorUsuario('lucas-barbara', dia, cfg);
    estadoRemoto.diaContador = dia;
  } else if (estadoRemoto.diaContador !== hojeLocal()) {
    // Liberacao de reserva de ontem apos a virada nao sobrescreve hoje.
    estadoRemoto.contadorDiario = contadorUsuario('lucas-barbara', hojeLocal(), cfg);
    estadoRemoto.diaContador = hojeLocal();
  }
  return cfg;
}
function uuidDeterministico(chave) {
  const h = crypto.createHash('sha256').update(String(chave)).digest('hex');
  return h.slice(0,8)+'-'+h.slice(8,12)+'-4'+h.slice(13,16)+'-a'+h.slice(17,20)+'-'+h.slice(20,32);
}
async function reservarContadorDiario(usuario, limite, opcoes) {
  // Sem fallback para a conta principal: reserva exige operador explicito.
  const u = contadoresDiarios.validarUsuario(String(usuario || ''));
  const lim = validarLimiteDiario(limite == null ? limiteEfetivo(null, u) : limite);
  const opts = opcoes || {};
  const dia = opts.dia || hojeLocal();
  // Id estavel por item do lote: retry/reinicio do mesmo item nao conta 2x.
  const reservaId = opts.reservaId || (opts.chave ? uuidDeterministico(u + '|' + dia + '|' + opts.chave) : crypto.randomUUID());
  return serializarContador(async () => {
    // Reserva de dia anterior nunca autoriza transporte no novo dia:
    // se a virada caiu na fila/consulta, quem chama repete no novo dia.
    if (dia !== hojeLocal()) {
      const erro = new Error('Reserva solicitada para dia anterior; repetir no dia atual.');
      erro.codigo = 'dia_desatualizado'; erro.transporteIniciado = false;
      throw erro;
    }
    const servico = obterServicoContadores();
    // Semeadura atomica dentro da reserva: legado/espelho so vale na
    // criacao da linha no banco; depois o banco e a fonte definitiva e
    // valor desatualizado nunca sobrescreve a contagem valida.
    const existente = contadorUsuario(u, dia, lerConfig());
    const reserva = await servico.reservar({ usuario: u, dia, limite: lim, reservaId, enviadosExistentes: existente });
    if (!reserva) return null;
    const cfg = espelharContador(u, dia, reserva.contador);
    try { await salvarConfigRemota(cfg); } catch (e) { /* espelho apenas; banco ja decidiu */ }
    return reserva;
  });
}
async function liberarReservaContador(reserva) {
  if (!reserva || !reserva.id) return null;
  return serializarContador(async () => {
    // Idempotente no banco: liberar 2x / apos reinicio decrementa 1x.
    // Retry limitado: falha transitoria nao pode consumir limite de
    // envio que nunca chegou ao transporte.
    let liberada = null; let ultimoErro = null;
    for (let tentativa = 1; tentativa <= 3; tentativa++) {
      try { liberada = await obterServicoContadores().liberar(reserva.id); ultimoErro = null; break; }
      catch (e) { ultimoErro = e; if (tentativa < 3) await new Promise((r) => setTimeout(r, 50 * tentativa)); }
    }
    if (ultimoErro) throw ultimoErro;
    if (!liberada) return null;
    const cfg = espelharContador(liberada.usuario, liberada.dia, liberada.contador);
    try { await salvarConfigRemota(cfg); } catch (e) { /* espelho apenas */ }
    return liberada;
  });
}
async function atualizarContadoresRemotos() {
  const dia = hojeLocal();
  const mapa = await obterServicoContadores().consultar(dia);
  return serializarContador(async () => {
    let cfg = lerConfig();
    // Banco definitivo onde ha linha (inclusive 0); null = sem linha,
    // preserva legado/espelho para a semeadura atomica da 1a reserva.
    for (const u of CONTAS_LIMITE) if (mapa[u] != null) cfg = espelharContador(u, dia, mapa[u]);
    return contadoresHoje(cfg);
  });
}
function lerConfig() { return Object.assign(configPadrao(), lerJson(ARQ_CONFIG, {})); } function gruposDestino(cfg){var lista=[];var vistos={};[cfg&&cfg.grupoJid].concat((cfg&&cfg.gruposJids)||[]).forEach(function(j){if(j&&/@g\.us$/.test(j)&&!vistos[j]){vistos[j]=1;lista.push(j);}});return lista;} // destinos autorizados; cada lote dispara para UM destino escolhido (multi-grupo desabilitado)
function lerLog() { const l = lerJson(ARQ_LOG, []); return Array.isArray(l) ? l : []; }
function registrarLog(entrada) {
  const log = lerLog();
  const chave = entrada && entrada.chaveEvento;
  if (chave && log.some((e) => e.chaveEvento === chave)) return log.find((e) => e.chaveEvento === chave);
  const completo = Object.assign({ eventoId: require('crypto').randomUUID(), em: new Date().toISOString() }, entrada);
  log.unshift(completo);
  gravarJson(ARQ_LOG, log.slice(0, 500));
  supabaseHistorico.registrar({ id: completo.eventoId, chaveIdempotencia: chave || completo.eventoId, tipo: 'whatsapp_auto_log', status: completo.status, usuario: completo.usuario || null, ofertaId: completo.ofertaId, grupoJid: completo.grupoJid, detalhe: completo }).catch((e) => registrarErro("histórico Supabase (whatsapp_auto_log)", e));
  return completo;
}
function hojeLocal(agora) { return new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(agora ? new Date(agora) : new Date()); }
function enviadosHoje() {
  // Contador pelo desfecho final de cada item (ultimo estado por chave),
  // nao por cada linha do log: bloqueado/falha previa nao consome limite.
  const ultimoPorChave = {};
  lerLog().forEach(function (e) {
    if (e.modo !== 'real' || !e.chave) return;
    if (!(e.chave in ultimoPorChave)) ultimoPorChave[e.chave] = e;
  });
  return Object.values(ultimoPorChave).filter(function (e) {
    return e.status === 'enviada' &&
      hojeLocal(e.em) === hojeLocal();
  }).length;
}
function mensagemLimpa(msg) {
  const texto = String(msg || '').replace(/Vem[ ]*Descontinho[ ]*A./gi, 'Descontinhos da Babi').split('\n').map(function (l) { return l.trim(); }).filter(Boolean).join('\n\n');
  if (!/https?:\/\//i.test(texto)) return texto;
  const semLinhaFinal = texto.split('\n').filter(function (l) { return l.trim() !== LINHA_FINAL_OFERTA; }).join('\n');
  return semLinhaFinal.replace(/\n+$/, '') + '\n\n' + LINHA_FINAL_OFERTA;
}
// Idempotencia do item do lote: usuario + aprovacao + destino efetivo,
// em namespace novo (os001c:) para nenhuma chave legada titulo/link
// bloquear aprovacao nova, outro destino ou outra conta. Sem aprovacao
// o item nasce bloqueavel pela autorizacao, sem colidir com enviados.
function chaveItemLote(modo, usuario, destinoJid, oferta) {
  const o = oferta || {};
  const identidade = o.aprovacaoId
    ? 'aprovacao:' + o.aprovacaoId
    : 'sem-aprovacao:' + String((o.precoSnapshot && o.precoSnapshot.linkAfiliado) || o.linkAfiliado || o.link || '') +
      '|' + String(o.titulo || '');
  return 'os001c:' + crypto.createHash('sha256')
    .update([modo, usuario || '', destinoJid || '', identidade].join('|')).digest('hex');
}
// Escopo obrigatorio: operador e/ou ids da execucao interrompida.
// A chamada de inicializacao e a recuperacao pos-reinicio do processo
// (nenhum lote ativo ainda neste processo), explicitada no escopo.
function marcarDuvidosas(escopo){const e=escopo||{};const ids=Array.isArray(e.ids)?e.ids.map(String):null;const log=lerLog();let mudou=false;let total=0;log.forEach(function(r){if(r.status!=='enviando')return;if(!e.execucaoInterrompida){if(e.usuario&&r.usuario!==e.usuario)return;if(ids&&!ids.includes(String(r.chave)))return;if(!e.usuario&&!ids)return;}r.status='duvidosa';mudou=true;total++;});if(mudou)gravarJson(ARQ_LOG,log);return total;}
marcarDuvidosas({execucaoInterrompida:true});
let verificarOferta=null;function definirVerificador(fn){verificarOferta=fn;}
// Camada obrigatoria unica (envioSeguro.autorizarEnvio) para lote e
// individual/manual: usuario, destino, aprovacao imutavel, titularidade
// do link, reconfirmacao ML/Shopee imediatamente antes e compararAprovado.
async function autorizarEnvioOferta(oferta, opcoes) {
  const op = opcoes || {};
  const envioSeguro = require('./envioSeguro');
  const usuario = op.usuario || (oferta && (oferta._usuario || oferta.usuario));
  const verificadorBase = op.verificarOferta || verificarOferta;
  const verificar = async (o) => {
    const link = String((o && o.precoSnapshot && o.precoSnapshot.linkAfiliado) || (o && (o.linkAfiliado || o.link)) || '');
    if (envioSeguro.urlMlAutorizada(link) && typeof module.exports.__reconfirmarMlParaTeste === 'function') {
      const rec = await module.exports.__reconfirmarMlParaTeste(o, op.buscarMl || null, usuario);
      const atual = (rec && rec.__snapshotReconfirmado) || null;
      if (!atual) return { ok: false, codigo: 'reconfirmacao_sem_evidencia', motivo: 'Reconfirmacao ML sem dados comparaveis; envio bloqueado.' };
      return { ok: true, codigo: 'ml_reconfirmado', snapshotAtual: atual };
    }
    if (!verificadorBase) return { ok: false, codigo: 'sem_verificador', motivo: 'Reconfirmacao de preco indisponivel; envio bloqueado.' };
    return verificadorBase(o);
  };
  return envioSeguro.autorizarEnvio({
    usuario, oferta, destinoJid: op.destinoJid, destinosValidos: op.destinosValidos,
    verificar, comprovarLink: op.comprovarLink, registro: op.registroLink,
    simulacao: op.simulacao === true
  });
}
function normalizarNomeGrupo(nome){return String(nome||'').replace(/\s*\(\d+\s+participantes?\)\s*$/i,'').trim();} function destinoTesteValido(statusAtual,grupos){if(!statusAtual||normalizarNomeGrupo(statusAtual.grupoNome)!=='AffiliateSync_TESTE')return false; if(!Array.isArray(grupos)||!grupos.length)return true; return grupos.some(function(grupo){return grupo&&grupo.jid&&grupo.jid===statusAtual.grupoJid&&normalizarNomeGrupo(grupo.nome)==='AffiliateSync_TESTE';});} function nomeVisivel(nome) {   return String(nome || '').replace(/\s*\(\d+\s+participantes?\)\s*$/i, '').trim(); } function destinoTesteValido(statusAtual, grupos) {   if (!statusAtual || normalizarNomeGrupo(statusAtual.grupoNome) !== 'AffiliateSync_TESTE') return false;   if (!Array.isArray(grupos) || !grupos.length) return true;   return grupos.some(function (grupo) {     return grupo && grupo.jid && grupo.jid === statusAtual.grupoJid && normalizarNomeGrupo(grupo.nome) === 'AffiliateSync_TESTE';   }); } function nomeVisivel(nome) {
  return String(nome || "").replace(/Vem[ ]*Descontinho[ ]*A./gi, "Descontinhos da Babi");
}
function textoOferta(oferta) {
  if (oferta && typeof oferta === 'object' && oferta.mensagemAprovada && oferta.precoSnapshot) {
    return ofertaFormato.aplicarFormatoPayload({ text: oferta.mensagemAprovada }, oferta).text;
  }
  if (typeof oferta === "string") return mensagemLimpa(oferta);
  if (!oferta || typeof oferta !== "object") return "";
  const bruto = [oferta.msg, oferta.mensagem, oferta.mensagemPronta, oferta.texto].find(function (v) { return typeof v === "string" && v.trim(); });
  return bruto ? mensagemLimpa(bruto) : "";
}
function imagemOferta(oferta) {
  if (!oferta || typeof oferta !== "object") return "";
  const bruto = [oferta.imagem, oferta.imageUrl, oferta.foto, oferta.image].find(function (v) { return typeof v === "string" && new RegExp("^https?://", "i").test(v.trim()); });
  return bruto ? bruto.trim() : "";
}
function normalizarTextoUmLinkShopee(textoBruto, linkBruto) { const link = String(linkBruto || '').trim(); const NL = String.fromCharCode(10); let texto = String(textoBruto || ''); if (!link) return texto; let inserido = false; const hostsConvite = ['chat.whatsapp.com','whatsapp.com','instagram.com','facebook.com','youtube.com','youtu.be','tiktok.com','threads.net','x.com','twitter.com','kwai.com']; texto = texto.replace(/https?:\/\/[^\s]+/gi, function (u) { let host = ''; try { host = new URL(u).hostname.toLowerCase(); } catch (e) {} if (hostsConvite.some(function (h) { return host === h || host.endsWith('.' + h); })) return u; if (inserido) return ''; inserido = true; return link; }); if (!inserido) { texto = texto.includes(LINHA_FINAL_OFERTA) ? texto.replace(LINHA_FINAL_OFERTA, link + NL + NL + LINHA_FINAL_OFERTA) : (texto ? texto + NL + NL + link : link); } return texto.split(NL).filter(function (l) { return l.trim() === '' || /[\p{L}\p{N}]/u.test(l); }).map(function (l) { return l.trimEnd(); }).join(NL).replace(new RegExp(NL + '{3,}', 'g'), NL + NL).trim(); } function montarLinkPreviewHq(payload, info, urlOgOculta) { const carrier = (payload && payload.linkPreviewInfo) || {}; const texto = String((payload && payload.text) || ''); const link = carrier['matched-text'] && texto.includes(carrier['matched-text']) ? carrier['matched-text'] : ((texto.match(/https:\/\/[^\s]+/gi) || []).find(function (u) { return /(shopee|meli\.la|mercadolivre)/i.test(u); }) || ''); if (!link || !info || !info.title) return { text: texto }; return { text: texto, linkPreview: Object.assign({}, info, { 'canonical-url': urlOgOculta || info['canonical-url'] || link, 'matched-text': link, previewType: 0, jpegThumbnail: info.hqThumbnail || info.jpegThumbnail || carrier.jpegThumbnail }) }; } async function prepararPreviewHq(payload, deps) { deps = deps || {}; if (!payload || typeof payload.text !== 'string') return payload; const carrier = payload.linkPreviewInfo || {}; const ogBruta = carrier['canonical-url'] || ''; const sintetico = deps.urlPreview ? null : (ogBruta ? await linkCurto.substituirUrlTokenPorCurta({ text: ogBruta, linkPreviewInfo: carrier }, process.env.PUBLIC_BASE_URL) : null); const url = deps.urlPreview || (sintetico && sintetico.urlPreview) || ogBruta; let resultado = { text: payload.text }; if (!url) { console.log('[preview] getUrlInfo resultado=sem_url_curta'); return resultado; } const getUrlInfoFn = deps.getUrlInfo || (baileysLib && baileysLib.getUrlInfo); const sockAtual = deps.sock || sock; if (typeof getUrlInfoFn !== 'function' || !sockAtual) { console.log('[preview] getUrlInfo resultado=baileys_indisponivel'); return resultado; } try { const info = await getUrlInfoFn(url, { fetchOpts: { timeout: 8000, headers: { 'user-agent': 'facebookexternalhit/1.1' } }, logger: { debug: (obj, msg) => console.log(`[preview] baileys_debug msg=${String(msg || '').slice(0, 80)} erro=${obj && obj.err ? String(obj.err.message || obj.err).slice(0, 160) : 'nao'}`) }, uploadImage: async (...args) => { const resultadoUpload = await sockAtual.waUploadToServer(...args); console.log('[preview] upload_hq resultado=ok'); return resultadoUpload; } }); const hq = Boolean(info && info.highQualityThumbnail); const jpegBytes = info && info.jpegThumbnail ? Buffer.byteLength(info.jpegThumbnail) : 0; console.log(`[preview] getUrlInfo resultado=${info ? 'ok' : 'vazio'} titulo=${info && info.title ? 'sim' : 'nao'} descricao=${info && info.description ? 'sim' : 'nao'} imagem=${info && info.originalThumbnailUrl ? 'sim' : 'nao'} jpegThumbnailBytes=${jpegBytes} hq=${hq ? 'sim' : 'nao'}`); if (info && info.title) { resultado = montarLinkPreviewHq(payload, info, url); const lp = resultado.linkPreview || {}; const hqt = lp.highQualityThumbnail || {}; console.log('[preview] payload-final linksTexto=' + ((resultado.text.match(/https?:\/\/[^\s]+/gi) || []).length) + ' matchedNoTexto=' + (lp['matched-text'] && resultado.text.includes(lp['matched-text']) ? 'sim' : 'nao') + ' matchedShopee=' + (/shopee/i.test(lp['matched-text'] || '') ? 'sim' : 'nao') + ' canonicalOculto=' + (lp['canonical-url'] && !resultado.text.includes(lp['canonical-url']) ? 'sim' : 'nao') + ' previewType=' + (lp.previewType == null ? 'padrao0' : lp.previewType) + ' hqDirectPath=' + (hqt.directPath ? 'sim' : 'nao') + ' hqMediaKey=' + (hqt.mediaKey ? 'sim' : 'nao') + ' hqSha256=' + (hqt.fileSha256 ? 'sim' : 'nao') + ' hqEncSha256=' + (hqt.fileEncSha256 ? 'sim' : 'nao') + ' hqWidth=' + (hqt.width || 0) + ' hqHeight=' + (hqt.height || 0) + ' jpegThumbnailBytes=' + (lp.jpegThumbnail ? Buffer.byteLength(lp.jpegThumbnail) : 0)); } } catch (erro) { console.log(`[preview] getUrlInfo resultado=falhou erro=${erro && erro.message ? String(erro.message).slice(0, 160) : 'erro'}`); } return resultado; } function aplicarPreviewCompartilhado(oferta, opcoes) {
  if (oferta && typeof oferta === 'object') {
    const linkBruto = String(oferta.linkAfiliado || oferta.link || oferta.url || '');
    if (/mercadolivre\.com\.br/i.test(linkBruto) && !/meli\.la/i.test(linkBruto)) {
      throw new Error('Link longo do Mercado Livre bloqueado: o meli.la da Bárbara não foi gerado para esta oferta; gere o link de afiliado antes de enviar.');
    }
    ofertaFormato.aplicarFormatoOferta(oferta);
  }
  const texto = textoOferta(oferta);
  if (!texto || texto === "[object Object]") throw new Error("Oferta sem texto da mensagem: envio bloqueado para nao mandar [object Object].");
  const rota = String((opcoes && opcoes.rota) || (opcoes && opcoes.textoPuro ? 'texto-puro' : 'whatsapp')).replace(/[^a-z0-9_-]/gi, '').slice(0, 40) || 'whatsapp'; const imagem = imagemOferta(oferta); let motivoPreview = 'link-ou-imagem-invalido'; const dados = (oferta && typeof oferta === 'object') ? oferta : {}; const link = String((dados.precoSnapshot && dados.precoSnapshot.linkAfiliado) || dados.linkAfiliado || dados.link || dados.url || dados.offerLink || dados.affiliateLink || ((texto.match(/https:\/\/[^\s]+/gi) || []).find(function (u) { return /(shopee|meli\.la|mercadolivre)/i.test(u); }) || '')).trim(); const titulo = String(dados.titulo || dados.nome || dados.productName || dados.title || '').trim() || (texto.split(String.fromCharCode(10)).map(function (l) { return l.replace(/^[^A-Za-z0-9À-ÿ]+/, '').replace(/\*+$/, '').trim(); }).find(function (l) { return l.length >= 8 && !/https?:/i.test(l) && !/^R[^0-9]{0,2}\d/i.test(l) && !/^(loja|cupom|esta oferta|corre|aproveita|por apenas|de:|por:)/i.test(l); }) || ''); const precoBruto = dados.precoAtual || dados.preco || dados.precoPor || dados.price; const preco = (typeof precoBruto === 'number' && isFinite(precoBruto) ? 'R' + String.fromCharCode(36) + ' ' + precoBruto.toFixed(2).replace('.', ',') : String(precoBruto || '').trim()) || ((texto.match(/R[^0-9]{0,2}\d{1,3}(?:\.\d{3})*,\d{2}/) || [''])[0]); const loja = String(dados.loja || dados.mercado || dados.marketplace || dados.lojaNome || dados.store || '').trim() || ((texto.match(/Loja(?: Oficial)?:[ ]*([A-Za-z0-9À-ÿ .&-]+)/i) || [])[1] || '').trim() || (/meli\.la|mercadolivre/i.test(link) ? 'Mercado Livre' : (/shopee/i.test(link) ? 'Shopee' : '')); const urgencia = String(dados.urgencia || dados.urgency || '').trim(); let descricao = [loja, preco, urgencia].filter(Boolean).join(' - '); if (!link) motivoPreview = 'sem-link'; else if (!imagem) motivoPreview = 'sem-imagem'; else if (!titulo) motivoPreview = 'sem-titulo'; else if (!descricao) descricao = 'Oferta ' + (loja || 'Mercado Livre') + ' - toque para ver'; const urlOg = (!link || !imagem || !titulo || !descricao) ? null : ofertaPreview.montarUrlPreview('https://affiliatesync.onrender.com', { titulo: 'Toque para abrir', descricao: '', destino: link, link, imagem }); if (urlOg) { const textoFinal = (dados.mensagemAprovada && dados.precoSnapshot) ? texto : normalizarTextoUmLinkShopee(texto, link); console.log('[preview-compartilhado] rota=' + rota + ' aplicado=sim motivo=ok'); return { payload: { text: textoFinal, linkPreviewInfo: { 'canonical-url': urlOg, 'matched-text': link, title: 'Toque para abrir', description: '', previewType: 0, jpegThumbnail: Buffer.isBuffer(dados.thumbnailBuffer) ? dados.thumbnailBuffer : undefined } }, preview: true, motivo: 'ok', urlOg, link, titulo: 'Toque para abrir', descricao: '' }; } console.log('[preview-compartilhado] rota=' + rota + ' aplicado=nao motivo=' + motivoPreview); if (opcoes && opcoes.textoPuro) return { payload: { text: normalizarTextoUmLinkShopee(texto, link) }, preview: false, motivo: motivoPreview }; 
  const textoUmLink = (dados.mensagemAprovada && dados.precoSnapshot) ? texto : normalizarTextoUmLinkShopee(texto, link); return { payload: imagem ? { image: { url: imagem }, caption: textoUmLink } : { text: textoUmLink }, preview: false, motivo: motivoPreview }; } function montarPayloadOferta(oferta, opcoes) {
  // Fila/lote chama esta funcao LOCAL, nao a exportada com wrappers: sem o
  // formatador central aqui, o lote mandava titulo com preco e sem o De real
  // enquanto o Gerador (rota exportada) saia correto (2026-12-25).
  if (oferta && typeof oferta === 'object') ofertaFormato.aplicarFormatoOferta(oferta);
  return ofertaFormato.aplicarFormatoPayload(aplicarPreviewCompartilhado(oferta, opcoes).payload, oferta);
}

function status() {
  const cfg = lerConfig();
  return {
    enabled: !!cfg.enabled,
    estado: cfg.pausado && estadoConexao === 'conectado' ? 'pausado' : estadoConexao,
    conectado: estadoConexao === 'conectado',
    pausado: !!cfg.pausado, cancelado: canceladoFila,
    processando: processando,
    qr: estadoConexao === 'aguardando_qr' ? qrDataUrl : null,
    ultimoErro: ultimoErro,
    grupoJid: cfg.grupoJid, gruposJids: gruposDestino(cfg), gruposNomes: cfg.gruposNomes || [], grupoNome: nomeVisivel(normalizarNomeGrupo(cfg.grupoNome)),
    intervaloSegundos: cfg.intervaloSegundos, limiteDiario: cfg.limiteDiario, limitesPorOperador: cfg.limitesPorOperador || {}, contadoresDiarios: contadoresHoje(cfg), fonteContadoresDiarios: fonteContadores(), contasLimite: CONTAS_LIMITE, limiteValeProximoLote: processando, auditoriaLimite: cfg.auditoriaLimite || [],
    enviadosHoje: enviadosHoje(), contadorDiario: contadorUsuario('lucas-barbara', hojeLocal(), cfg), restantesHoje: Math.max(0, cfg.limiteDiario - contadorUsuario('lucas-barbara', hojeLocal(), cfg)), limiteAtingido: contadorUsuario('lucas-barbara', hojeLocal(), cfg) >= cfg.limiteDiario, historicoSupabase: supabaseHistorico.status(), estadoLote: estadoRemoto, sessao: sessaoInfo, alertasAcesso: alertasAcesso.central().listar(), alertaAcessoRecente: alertasAcesso.central().ultimo(), agendamento: cfg.agendamento,
    aviso: 'Modelo nao oficial: o numero conectado pode ser banido pela Meta. Use numero separado, nunca o principal sem decisao explicita.'
  };
}
async function salvarConfigInterno(parcial) {
  const cfgAnterior = lerConfig();
  const cfg = lerConfig();
  if (typeof parcial.enabled === 'boolean') cfg.enabled = parcial.enabled;
  if (typeof parcial.pausado === 'boolean') cfg.pausado = parcial.pausado;
  if (typeof parcial.grupoJid === 'string') {
    if (parcial.grupoJid && !/@g\.us$/.test(parcial.grupoJid)) throw new Error('Grupo de destino invalido: escolha um grupo da lista.');
    cfg.grupoJid = parcial.grupoJid;
  }
  if (typeof parcial.grupoNome === 'string') cfg.grupoNome = normalizarNomeGrupo(parcial.grupoNome).slice(0, 120);
  if (typeof parcial.grupoJid === 'string' || typeof parcial.grupoNome === 'string') {
    cfg.gruposJids = cfg.grupoJid ? [cfg.grupoJid] : [];
    cfg.gruposNomes = cfg.grupoJid ? [cfg.grupoNome || ''] : [];
  }
  if (parcial.intervaloSegundos != null) {
    cfg.intervaloSegundos = Math.min(600, Math.max(INTERVALO_MINIMO, parseInt(parcial.intervaloSegundos, 10) || 50));
  }
  const validarLimite = validarLimiteDiario;
  const auditar = (campo, anterior, novo) => { cfg.auditoriaLimite = (Array.isArray(cfg.auditoriaLimite) ? cfg.auditoriaLimite : []).concat([{ em: new Date().toISOString(), ator: String(parcial._ator || 'admin'), campo, anterior, novo }]).slice(-50); };
  if (parcial.limiteDiario != null) { const novo = validarLimite(parcial.limiteDiario); if (novo !== cfg.limiteDiario) auditar('limiteDiario', cfg.limiteDiario, novo); cfg.limiteDiario = novo; }
  if (parcial.limitesPorOperador != null) {
    if (typeof parcial.limitesPorOperador !== 'object' || Array.isArray(parcial.limitesPorOperador)) throw new Error('limitesPorOperador invalido.');
    const mapa = Object.assign({}, cfg.limitesPorOperador || {});
    for (const [op, v] of Object.entries(parcial.limitesPorOperador)) {
      if (!/^[a-z0-9_-]{1,64}$/i.test(op)) throw new Error('Operador invalido: ' + op);
      if (v == null) { if (op in mapa) { auditar('limite:' + op, mapa[op], null); delete mapa[op]; } }
      else { const novo = validarLimite(v); if (mapa[op] !== novo) auditar('limite:' + op, mapa[op] == null ? null : mapa[op], novo); mapa[op] = novo; }
    }
    cfg.limitesPorOperador = mapa;
  }
  if (parcial.agendamento && typeof parcial.agendamento === "object") {
    const ag = parcial.agendamento;
    const horarios = ag.horarios && ag.horarios.length ? require('./fase2').validarHorarios(ag.horarios) : [];
    cfg.agendamento = {
      ativo: Boolean(ag.ativo),
      horarios,
      fuso: "America/Sao_Paulo",
      proximoLoteEm: ag.proximoLoteEm || null,
      ultimoLoteEm: ag.ultimoLoteEm || null,
      ultimoResultado: ag.ultimoResultado || null
    };
  }
  gravarJson(ARQ_CONFIG, cfg);
  try { await salvarConfigRemota(cfg); } catch (e) { gravarJson(ARQ_CONFIG, cfgAnterior); throw e; } // falha armazenamento: reverte local, sem divergencia silenciosa
  if (!cfg.enabled) { pararFila = true; desconectarSocket(); }
  if (cfg.pausado) pararFila = true;
  else if (cfg.enabled) { pararFila = false; canceladoFila = false; }
  return status();
}
// Alteracao administrativa entra na MESMA fila das reservas: le a config
// mais recente dentro da fila, nunca sobrescreve contador com snapshot velho.
function salvarConfig(parcial) { return serializarContador(() => salvarConfigInterno(parcial || {})); }
function desconectarSocket() {
  if (sock) { try { sock.end(undefined); } catch (e) {} sock = null; }
  if (estadoConexao !== 'erro') estadoConexao = 'desconectado';
  qrDataUrl = null;
}
async function conectar() {
  ambienteHomologacao.bloquearEnvioRealSeHomologacao('whatsapp-auto/conectar');
  const cfg = lerConfig();
  if (!cfg.enabled) throw new Error('Envio automatico desligado. Ligue a chave primeiro, ciente do risco de banimento.');
  if (sock && (estadoConexao === 'conectado' || estadoConexao === 'aguardando_qr')) return status();
  garantirDir();
  ultimoErro = '';
  const baileys = await import('@whiskeysockets/baileys'); baileysLib = baileys;
  const QRCode = require('qrcode');
  const makeWASocket = baileys.default;
  desconexaoManual = false; const usarSessaoCriptografada = sessaoCriptografada.configurado(); sessaoInfo.fonte = usarSessaoCriptografada ? 'supabase-criptografada' : 'local'; let auth; try { auth = usarSessaoCriptografada ? await sessaoCriptografada.criarAuthStateCriptografado() : await baileys.useMultiFileAuthState(DIR_SESSAO); } catch (e) { estadoConexao = "desconectado"; qrPendente = false; qrDataUrl = null; ultimoErro = mensagemQrNaoGerado("sessão do WhatsApp", e); registrarErro("whatsapp-auto/conectar antes do QR", ultimoErro); throw new Error(ultimoErro); }
  estadoConexao = 'aguardando_qr'; qrPendente = true;
  sock = makeWASocket({ generateHighQualityLinkPreview: true, auth: auth.state, printQRInTerminal: false, browser: ['AffiliateSync', 'Chrome', '1.0'] });
  sock.ev.on('creds.update', auth.saveCreds);
  sock.ev.on('connection.update', async function (update) {
    const connection = update.connection; const qr = update.qr; const lastDisconnect = update.lastDisconnect;
    if (qr) { estadoConexao = 'aguardando_qr'; qrPendente = true; try { qrDataUrl = await QRCode.toDataURL(qr); } catch (e) { qrDataUrl = null; } }
    if (connection === 'open') { estadoConexao = 'conectado'; qrDataUrl = null; ultimoErro = ''; sessaoInfo.precisaNovoQr = false; sessaoInfo.aviso = null; if (qrPendente) { qrPendente = false; alertasAcesso.central().novoQrConectado(); } }
    if (connection === 'close') {
      const codigo = lastDisconnect && lastDisconnect.error && lastDisconnect.error.output && lastDisconnect.error.output.statusCode;
      pararFila = true; sock = null; qrDataUrl = null;
      if (desconexaoManual === false) alertasAcesso.central().sessaoWhatsAppCaiu({ codigo, loggedOut: codigo === baileys.DisconnectReason.loggedOut }); if (codigo === baileys.DisconnectReason.loggedOut) { sessaoInfo.precisaNovoQr = true; sessaoInfo.aviso = 'Sessao do WhatsApp caiu. Escaneie um novo QR no painel para reconectar; nao vou reconectar em loop.';
        estadoConexao = 'erro';
        ultimoErro = 'Sessao encerrada no aparelho. Apague a sessao e conecte de novo pelo QR.';
      } else {
        estadoConexao = 'desconectado';
        ultimoErro = 'Conexao caiu (codigo ' + (codigo || '?') + '). Fila parada; nada mais foi enviado.';
      }
    }
  });
  return status();
}
async function desconectar(apagarSessao) { desconexaoManual = true;
  pararFila = true;
  if (sock && apagarSessao) { try { await sock.logout(); } catch (e) {} }
  desconectarSocket();
  estadoConexao = 'desconectado'; ultimoErro = '';
  if (apagarSessao) { try { fs.rmSync(DIR_SESSAO, { recursive: true, force: true }); if (sessaoCriptografada.configurado()) { try { await sessaoCriptografada.criarRepositorioSessao().apagar(); } catch (e) { ultimoErro = 'Falha ao apagar a sessao criptografada.'; } } sessaoInfo.precisaNovoQr = true; sessaoInfo.aviso = 'Sessao apagada. Escaneie um novo QR no painel para conectar.'; } catch (e) {} garantirDir(); }
  return status();
}
async function listarGrupos() {
  if (!sock || estadoConexao !== 'conectado') throw new Error('WhatsApp nao conectado. Conecte pelo QR primeiro.');
  if (cacheGrupos.grupos.length && Date.now() - cacheGrupos.quando < 5 * 60 * 1000) return cacheGrupos.grupos; const grupos = await sock.groupFetchAllParticipating();
  const lista = Object.values(grupos).map(function (g) {
    return { jid: g.id, nome: nomeVisivel(g.subject || '(sem nome)'), participantes: (g.participants || []).length };
  }).sort(function (a, b) { return a.nome.localeCompare(b.nome); }); cacheGrupos = { quando: Date.now(), grupos: lista }; return lista;
}
function esperar(ms) {
  return new Promise(function (resolve) {
    let restante = ms;
    const t = setInterval(function () {
      restante -= 500;
      if (restante <= 0 || pararFila || lerConfig().pausado) { clearInterval(t); resolve(); }
    }, 500);
  });
}
// --- Etapa 2 item 1: estado do lote no Supabase ---
// Com SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY, config/agendamento, itens
// e contador diario sao do Supabase. Sem as variaveis, cai para o estado
// local (config.json/log.json), util so para desenvolvimento.
let promessaEstadoRemoto = null;
let estadoRemoto = { fonte: "local", carregado: false, erro: null, duvidosasRecuperadas: 0, contadorDiario: null, diaContador: null };

function repositorio() {
  const repo = loteEstado.criarRepositorioSupabase();
  return repo.configurado ? repo : null;
}

async function inicializarEstadoRemoto() {
  const repo = repositorio();
  if (!repo) { estadoRemoto = { fonte: "local", carregado: true, erro: null, duvidosasRecuperadas: 0, contadorDiario: null, diaContador: hojeLocal() }; return estadoRemoto; }
  if (!promessaEstadoRemoto) {
    promessaEstadoRemoto = (async () => {
      // Recuperacao pos-reinicio, por operador: nenhum lote ativo
      // neste processo ainda; escopo nunca e varredura global.
      let duvidosas = 0;
      for (const operador of ['lucas-barbara', 'patricia', 'mariana', 'rafael', 'lucas-teste']) {
        duvidosas += await repo.marcarDuvidosas({ usuario: operador });
      }
      const configRemota = await repo.carregarConfig();
      if (configRemota) gravarJson(ARQ_CONFIG, Object.assign({}, configPadrao(), configRemota));
      else await repo.salvarConfig(lerConfig());
      const contador = await repo.contador(loteEstado.diaSaoPaulo());
      // OS-004: espelho de exibicao relido do banco (fonte definitiva)
      // apos reinicio; falha aqui nao bloqueia (reserva e fail-closed).
      if (fonteContadores() === 'supabase-rpc') {
        try { await atualizarContadoresRemotos(); } catch (e) { registrarErro('contadores diarios (atualizar espelho)', e); }
      }
      estadoRemoto = { fonte: "supabase", carregado: true, erro: null, duvidosasRecuperadas: duvidosas, contadorDiario: contador, diaContador: loteEstado.diaSaoPaulo() };
      // Recuperacao apos reinicio: concilia enviadas de todos os
      // operadores no servidor (fila + Meus Links), sem navegador.
      // Nao bloqueia a inicializacao; falha fica registrada.
      (async () => {
        try {
          const usuarios = new Set();
          for (let deslocamento = 0; ; deslocamento += 500) {
            const pagina = await repo.listarEnviadasPagina({ limite: 500, deslocamento });
            pagina.forEach((item) => {
              const dono = item.usuario || (item.oferta && item.oferta._usuario);
              if (dono) usuarios.add(dono);
            });
            if (pagina.length < 500) break;
          }
          for (const dono of usuarios) {
            await conciliarEnviadasServidor(dono).catch(() => {});
          }
          // Agendamentos ja concluidos (ou pausados/cancelados) com
          // enviadas confirmadas tambem conciliam na recuperacao:
          // falha de fila/Meus Links anterior ao reinicio nao fica
          // orfa so porque o agendamento nao sera mais executado.
          // Falha aqui entra na recuperacao automatica repetida.
          const repoAg = require('./agendamentosLote')
            .criarRepositorioSupabase();
          if (repoAg) {
            for (const operador of ['lucas-barbara', 'patricia',
              'mariana', 'rafael', 'lucas-teste']) {
              try {
                const agendamentos = await repoAg.listar(operador);
                for (const ag of agendamentos || []) {
                  const temEnviada = (ag.ofertas || []).some((i) =>
                    String(i && i.status || '').toLowerCase() === 'enviada');
                  if (temEnviada) {
                    await conciliarEnviadasServidor(operador, ag)
                      .catch(() => {});
                  }
                }
              } catch (e) {
                registrarErro('conciliacao inicial agendamentos ' +
                  operador, e);
              }
            }
          }
        } catch (e) { registrarErro('conciliacao inicial pos-reinicio', e); }
      })();
      return estadoRemoto;
    })().catch((erro) => {
      promessaEstadoRemoto = null;
      estadoRemoto = { fonte: "supabase", carregado: false, erro: mensagemQrNaoGerado("estado do lote", erro), duvidosasRecuperadas: 0, contadorDiario: null, diaContador: null };
      return estadoRemoto;
    });
  }
  return promessaEstadoRemoto;
}

async function salvarConfigRemota(cfg) {
  const repo = repositorio();
  if (!repo) return;
  await inicializarEstadoRemoto();
  try { await repo.salvarConfig(cfg); } catch (e) { ultimoErro = mensagemQrNaoGerado("salvar configuração do lote", e); registrarErro("whatsapp-auto/config antes do QR", ultimoErro); throw new Error(ultimoErro); }
}

// Reserva local: mesma interface, sobre log.json. So sem Supabase.
// Estado do item e o ULTIMO registro da chave; destino registrado e o
// destino efetivo escolhido, nunca o grupo padrao da configuracao.
function repositorioLocal(cfg, modo, itens, destino) {
  const porId = {};
  itens.forEach((item) => { porId[item.id] = item; });
  function ultimoStatus(id) {
    const entrada = lerLog().find((r) => r.chave === id);
    return entrada ? entrada.status : null;
  }
  function registrarItem(id, status, detalhe) {
    registrarLog({
      usuario: porId[id].oferta._usuario || null,
      titulo: porId[id].oferta.titulo,
      aprovacaoId: porId[id].oferta.aprovacaoId || null,
      grupoJid: destino ? destino.jid : null,
      grupoNome: destino ? destino.nome : null,
      status, modo, chave: id, detalhe: detalhe || undefined
    });
  }
  return {
    fonte: "local",
    async garantirItens(lista) {
      return lista.map((item) => {
        const ultimo = ultimoStatus(item.id);
        const status = ultimo === "enviada" || ultimo === "enviando" || ultimo === "duvidosa"
          ? ultimo : "pendente";
        return { id: item.id, status, usuario: item.oferta._usuario || null };
      });
    },
    async reivindicar(id) {
      const ultimo = ultimoStatus(id);
      if (ultimo === "enviada" || ultimo === "enviando" || ultimo === "duvidosa") return false;
      if (modo === "real") registrarItem(id, "enviando");
      return true;
    },
    async atualizarItem(id, status, detalhe) {
      registrarItem(id, status, detalhe);
    },
    async marcarDuvidosas(escopo) { return marcarDuvidosas(escopo); },
    async contador() { return enviadosHoje(); },
    async incrementarContador() { return enviadosHoje(); }
  };
}

// Sucesso so existe quando o resultado individual comprova o envio.
// Bloqueada, duvidosa, erro e pendente sao desfechos distintos e nunca
// entram na conta de enviadas nem geram mensagem de sucesso.
function resumoFeedbackLote(e) {
  const r = e.resultados || [];
  const contar = (status) => r.filter((x) => x.status === status).length;
  const enviadas = contar('enviada');
  const simuladas = contar('simulada');
  const duvidosas = contar('duvidosa');
  const erros = contar('erro');
  const bloqueadas = r.filter((x) => x.pulada &&
    !['pendente', 'pausado'].includes(x.status)).length;
  const pendentes = r.filter((x) => x.status === 'pendente' || x.status === 'pausado').length;
  const restantesHoje = Math.max(0, e.limiteDiario - e.contadorDiario);
  const destinoTxt = e.grupoNome ? ' Destino: ' + e.grupoNome + '.' : '';
  let mensagem;
  if (e.simulacao) {
    mensagem = 'Simulacao concluida (nada foi enviado): ' + simuladas + ' simulada(s), ' +
      bloqueadas + ' bloqueada(s), ' + pendentes + ' pendente(s) e ' + erros +
      ' erro(s), de ' + e.selecionadas + ' selecionada(s).' + destinoTxt;
  } else if (!enviadas && restantesHoje === 0 && pendentes) {
    mensagem = 'Nada foi enviado: limite diario atingido. ' + e.selecionadas +
      ' selecionada(s), limite de ' + e.limiteDiario + ' por dia, contador diario do servidor em ' +
      e.contadorDiario + ' e 0 restantes hoje. Nenhuma oferta foi disparada agora.';
  } else if (!enviadas) {
    mensagem = 'Nada foi enviado: 0 enviada(s), ' + bloqueadas + ' bloqueada(s), ' +
      duvidosas + ' duvidosa(s), ' + erros + ' erro(s) e ' + pendentes +
      ' pendente(s), de ' + e.selecionadas + ' selecionada(s).' + destinoTxt;
  } else {
    mensagem = 'Lote concluido: ' + enviadas + ' enviada(s), ' + bloqueadas +
      ' bloqueada(s), ' + duvidosas + ' duvidosa(s), ' + erros + ' erro(s) e ' +
      pendentes + ' pendente(s), de ' + e.selecionadas + ' selecionada(s).' + destinoTxt +
      ' Limite diario: ' + e.limiteDiario + '; contador diario: ' + e.contadorDiario +
      '; restantes hoje: ' + restantesHoje + '.';
  }
  return {
    selecionadas: e.selecionadas, enviadas, simuladas, bloqueadas,
    duvidosas, erros, pendentes,
    puladas: bloqueadas + pendentes,
    limiteDiario: e.limiteDiario, contadorDiario: e.contadorDiario,
    restantesHoje, mensagem
  };
}

async function enviarOfertaPreview(oferta, opcoes) {
  // Motor unico: individual delega ao mesmo enviarLote (autorizacao,
  // reconfirmacao, idempotencia e transporte). Sem rota alternativa.
  opcoes = opcoes || {};
  if (!opcoes.simulacao) {
    ambienteHomologacao.bloquearEnvioRealSeHomologacao('enviar-manual-preview');
    await require('./envioSeguro').garantirBloqueioGlobal(opcoes);
    if (ambienteHomologacao.ehOfertaFicticiaLaboratorio(oferta)) throw ambienteHomologacao.erroOfertaFicticiaLaboratorio();
    if (!opcoes.__sockTeste && (estadoConexao !== 'conectado' || !sock)) throw new Error('WhatsApp desconectado: reconecte antes de enviar a oferta.');
  }
  const resultado = await enviarLote([oferta], {
    usuario: (oferta && (oferta._usuario || oferta.usuario)) || opcoes.usuario,
    simulacao: Boolean(opcoes.simulacao), rota: 'individual', textoPuro: true,
    destinoJid: opcoes.destinoJid || opcoes.grupoJid || null,
    __sockTeste: opcoes.__sockTeste, __cfgTeste: opcoes.__cfgTeste,
    verificarOferta: opcoes.verificarOferta, comprovarLink: opcoes.comprovarLink,
    registroLink: opcoes.registroLink, buscarMl: opcoes.buscarMl
  });
  const item = (resultado.resultados || [])[0] || {};
  // ok do individual e o desfecho do item, nunca o lote "processou".
  const sucesso = opcoes.simulacao ? item.status === 'simulada' : item.status === 'enviada';
  return Object.assign({}, resultado, {
    ok: sucesso,
    enviada: item.status === 'enviada',
    simulada: Boolean(opcoes.simulacao) && item.status === 'simulada',
    status: item.status || null,
    codigo: item.codigo || null,
    motivo: item.motivoDetalhe || item.motivo || null,
    texto: (item.payload && item.payload.text) || ''
  });
}

// Resolve o destino escolhido UMA vez, no servidor: pedido explicito
// precisa estar entre os grupos autorizados da conta; sem pedido usa o
// unico destino do MVP. Nome vem da configuracao do servidor (nunca do
// cliente) e acompanha autorizacao, transporte, auditoria e resposta.
function resolverDestino(cfg, opcoes) {
  const pedido = opcoes && (opcoes.destinoJid || opcoes.grupoJid);
  // Simulacao de homologacao tem destino proprio, nunca grupo real.
  if (opcoes && opcoes.simulacao && String(pedido || '') === 'homologacao-simulacao') {
    return { jid: 'homologacao-simulacao', nome: 'Destino simulado (homologação)',
      validos: ['homologacao-simulacao'] };
  }
  const validos = gruposDestino(cfg);
  if (pedido && !validos.includes(String(pedido))) {
    const erro = new Error('Destino selecionado nao esta entre os grupos autorizados desta conta; envio bloqueado.');
    erro.codigo = 'destino_invalido';
    throw erro;
  }
  const jid = pedido ? String(pedido) : (validos[0] || null);
  let nome = null;
  if (jid) {
    const indice = validos.indexOf(jid);
    const nomes = Array.isArray(cfg.gruposNomes) ? cfg.gruposNomes : [];
    nome = nomeVisivel(normalizarNomeGrupo(nomes[indice] ||
      (cfg.grupoJid === jid ? cfg.grupoNome : '') || '')) || null;
  }
  return { jid, nome, validos };
}
function destinoSelecionado(cfg, opcoes) {
  const destino = resolverDestino(cfg, opcoes);
  return destino.jid ? [destino.jid] : [];
}
function destinosAutorizados() {
  return gruposDestino(lerConfig());
}

async function enviarLote(ofertas, opcoes) {
  const cfg = (opcoes && opcoes.__cfgTeste) || lerConfig();
  const pausadoAgora = () => (opcoes && opcoes.__cfgTeste) ? Boolean(cfg.pausado) : Boolean(lerConfig().pausado);
  const simulacao = Boolean(opcoes && opcoes.simulacao);
  opcoes = Object.assign({}, opcoes || {}, {
    rota: (opcoes && opcoes.rota) || 'lote-automatico'
  });
  const modo = simulacao ? 'simulacao' : 'real';
  // Destino escolhido resolvido e validado antes de qualquer item:
  // o mesmo destino vai para autorizacao, transporte, auditoria e
  // resposta. Pedido fora dos autorizados bloqueia sem tocar reserva.
  const destino = resolverDestino(cfg, opcoes);
  const usuarioLotePre = filaUsuario.normalizarUsuario(opcoes.usuario) ||
    filaUsuario.USUARIO_LEGADO;
  // Reserva sincrona antes de qualquer await: pedido simultaneo do
  // mesmo operador (outro lote ou retomada) nao entra na preparacao
  // nem interfere na execucao ativa. Token da retomada = mesma
  // execucao, nao libera aqui.
  const reivindicacao = reivindicarProcessamento(
    usuarioLotePre, opcoes.__tokenProcessamento);
  if (!reivindicacao) {
    throw new Error('Ja existe um lote em andamento para este operador.');
  }
  try {
    if (!simulacao) {
      ambienteHomologacao.bloquearEnvioRealSeHomologacao('enviar-lote');
      await require('./envioSeguro').garantirBloqueioGlobal(opcoes);
    }
    if (!simulacao && (ofertas || []).some((o) =>
      ambienteHomologacao.ehOfertaFicticiaLaboratorio(o))) {
      throw ambienteHomologacao.erroOfertaFicticiaLaboratorio();
    }
    if (!simulacao) {
      if (process.env.WHATSAPP_AUTO_REAL_LIBERADO !== '1') {
        throw new Error('Envio real bloqueado nesta etapa. Use a simulacao.');
      }
      if (!cfg.enabled) throw new Error('Envio automatico desativado.');
      if (cfg.pausado && !opcoes.ignorarPausa) throw new Error('Envio automatico pausado.');
      if (!opcoes.__sockTeste && (estadoConexao !== 'conectado' || !sock)) {
        throw new Error('WhatsApp nao conectado.');
      }
      if (!destino.jid) throw new Error('Grupo de destino nao selecionado.');
    }
    await inicializarEstadoRemoto();
    if (repositorio() && !estadoRemoto.carregado) {
      throw new Error('Estado do lote no Supabase indisponivel: ' + estadoRemoto.erro);
    }
  } catch (e) {
    liberarProcessamento(usuarioLotePre, reivindicacao);
    throw e;
  }
  const usuarioLote = usuarioLotePre;
  if (usuarioLote === filaUsuario.USUARIO_LEGADO) {
    pararFila = false; canceladoFila = false;
  }
  try {
    const loteIdNovo = usuarioLote + ':' + new Date().toISOString().slice(0, 16);
    const itens = (ofertas || []).map((oferta) => ({
      id: chaveItemLote(modo, usuarioLote, destino.jid, oferta),
      oferta: Object.assign({}, oferta, {
        _usuario: usuarioLote,
        // Retomada preserva o lote e o destino originais: o progresso
        // nao reinicia e nada muda de grupo em silencio.
        _loteId: oferta._loteId || loteIdNovo,
        _modo: modo, _simulacao: simulacao,
        _destinoJid: destino.jid,
        _destinoNome: destino.nome
      })
    }));
    const repoBase = repositorio() || repositorioLocal(cfg, modo, itens, destino);
    const repo = Object.assign({}, repoBase, {
      contador: async () => contadorUsuario(usuarioLote),
      incrementarContador: async () => contadorUsuario(usuarioLote)
    });
    const saida = await loteEstado.processarLote({
      itens, repositorio: repo, simulacao,
      limiteDiario: limiteEfetivo(cfg, usuarioLote),
      reservarContador: simulacao ? null : (item, diaAlvo) => reservarContadorDiario(usuarioLote, limiteEfetivo(cfg, usuarioLote), { chave: item && item.id, dia: diaAlvo }),
      liberarContador: (r) => liberarReservaContador(r),
      intervaloMs: (cfg.intervaloSegundos || 0) * 1000,
      aguardar: esperar,
      deveParar: () => {
        if (simulacao) return null;
        if (canceladoFila) return 'cancelado';
        if (pararFila || (!opcoes.ignorarPausa && pausadoAgora())) return 'pausado';
        return null;
      },
      antesDeEnviar: async (item) => {
        if (ambienteHomologacao.ehOfertaSimulada(item.oferta)) {
          return Number(item.oferta.preco) > 0
            ? { ok: true, codigo: 'simulacao_identificada' }
            : { ok: false, codigo: 'simulacao_sem_preco',
                motivo: '[SIMULAÇÃO] oferta sem preço confirmado; pulada sem interromper o lote.' };
        }
        const verificador = opcoes.verificarOferta || verificarOferta;
        // Mesmas regras na simulacao e no real (destino, aprovacao,
        // titularidade, reconfirmacao); so muda o transporte.
        const autorizacao = await autorizarEnvioOferta(item.oferta, {
          usuario: usuarioLote,
          destinoJid: destino.jid,
          destinosValidos: destino.validos,
          simulacao,
          verificarOferta: verificador,
          comprovarLink: opcoes.comprovarLink,
          registroLink: opcoes.registroLink,
          buscarMl: opcoes.buscarMl
        });
        if (!autorizacao.ok) {
          return { ok: false, codigo: autorizacao.codigo,
            motivo: autorizacao.codigo, motivoDetalhe: autorizacao.motivo,
            novaVersaoSomentePor: autorizacao.novaVersaoSomentePor || null };
        }
        item._autorizacao = autorizacao;
        if (!simulacao) item.oferta.etapaOferta = 'reconfirmada';
        return { ok: true, codigo: simulacao ? 'autorizado_simulacao' : 'autorizado_envio_seguro' };
      },
      enviar: async (item, confirmarDiaECota) => {
        // Thumbnail e transitorio do envio: nunca reter na oferta do
        // lote (acumulava um buffer por item ate o fim do processo).
        let thumbnail = null;
        if (item.oferta && typeof item.oferta === 'object') {
          if (Buffer.isBuffer(item.oferta.thumbnailBuffer)) {
            // Acima do teto ou truncado: descartar inteiro, nunca
            // cortar (prefixo de JPEG corrompe o preview).
            const pre = item.oferta.thumbnailBuffer;
            thumbnail = (pre.length <= TETO_THUMBNAIL && imagemIntegra(pre)) ? pre : null;
            delete item.oferta.thumbnailBuffer;
          } else {
            const imagem = imagemOferta(item.oferta);
            if (imagem) {
              try {
                let resposta = await fetch(imagem.includes('susercontent.com') &&
                  !imagem.endsWith('_tn') && !imagem.includes('?') ? imagem + '_tn' : imagem);
                if (!resposta.ok && imagem.includes('susercontent.com')) resposta = await fetch(imagem);
                if (resposta.ok) {
                  const baixado = await lerBufferCompletoLimitado(resposta, TETO_THUMBNAIL);
                  thumbnail = (baixado && imagemIntegra(baixado)) ? baixado : null;
                }
              } catch (e) {
                console.error('[WhatsApp auto] thumbnail preview:', e && e.message);
              }
            }
          }
        }
        let payload = montarPayloadOferta(
          thumbnail ? Object.assign({}, item.oferta, { thumbnailBuffer: thumbnail }) : item.oferta, {
          textoPuro: Boolean(opcoes.textoPuro)
        });
        thumbnail = null;
        if (simulacao) {
          payload = await prepararPreviewHq(payload);
          return payload;
        }
        // Falhas antes do transporte e no transporte sao distinguidas
        // para o ciclo unico finalizar item e reserva no mesmo estado.
        try {
          if (canceladoFila) {
            const erroCancel = new Error('Envio cancelado antes de enviar esta oferta.');
            erroCancel.codigo = 'CANCELADO_ANTES_DO_ENVIO';
            throw erroCancel;
          }
          if (pararFila || (!opcoes.ignorarPausa && pausadoAgora())) {
            const erroPausa = new Error('Envio pausado antes de enviar esta oferta.');
            erroPausa.codigo = 'PAUSADO_ANTES_DO_ENVIO';
            throw erroPausa;
          }
          payload = await prepararPreviewHq(payload);
          if (item.oferta.mensagemAprovada &&
              (payload.text || payload.caption) !== item.oferta.mensagemAprovada) {
            const erro = new Error('Payload final diverge da mensagem aprovada; envio bloqueado.');
            erro.codigo = 'payload_divergente';
            throw erro;
          }
          if (!destino.jid) {
            const erro = new Error('Destino nao identificado; envio bloqueado.');
            erro.codigo = 'destino_invalido';
            throw erro;
          }
          // Fluxo unico final4 x OS-004 colado no sendMessage: reserva
          // do dia + bloqueio global assincrono + confirmacao sincrona
          // de parada/dia; virada repete uma vez no novo dia.
          await confirmarDiaECota({
            assincrona: () => require('./envioSeguro').garantirBloqueioGlobal(opcoes),
            sincrona: () => {
              if (canceladoFila || pararFila || (!opcoes.ignorarPausa && pausadoAgora())) {
                const erroParada = new Error(canceladoFila ? 'Envio cancelado antes de enviar esta oferta.' : 'Envio pausado antes de enviar esta oferta.');
                erroParada.codigo = canceladoFila ? 'CANCELADO_ANTES_DO_ENVIO' : 'PAUSADO_ANTES_DO_ENVIO';
                erroParada.transporteIniciado = false;
                throw erroParada;
              }
            }
          });
        } catch (erro) {
          if (erro.transporteIniciado == null) erro.transporteIniciado = false;
          throw erro;
        }
        try {
          const respostaEnvio = await (opcoes.__sockTeste || sock).sendMessage(destino.jid, payload);
          const mensagemId = respostaEnvio && ((respostaEnvio.key && respostaEnvio.key.id) || respostaEnvio.id);
          if (mensagemId) payload.mensagemId = String(mensagemId);
        } catch (erro) {
          erro.transporteIniciado = true;
          throw erro;
        }
        return payload;
      },
      // Finalizacao unica da reserva conforme o desfecho do item.
      aoTerminarItem: async (item, desfecho) => {
        const chaveReserva = item._autorizacao && item._autorizacao.chaveIdempotencia;
        if (simulacao || !chaveReserva) return {};
        const estadoReserva = desfecho.status === 'enviada' ? 'enviada'
          : desfecho.status === 'duvidosa' ? 'duvidosa'
          : 'cancelada';
        try {
          await require('./envioSeguro').finalizarReserva(
            chaveReserva, estadoReserva,
            Object.assign(desfecho.motivo ? { erro: String(desfecho.motivo).slice(0, 160) } : {}, desfecho.mensagemId ? { mensagemId: desfecho.mensagemId } : {}, desfecho.aviso ? { aviso: desfecho.aviso } : {}),
            opcoes);
          return { estadoReserva };
        } catch (e) {
          // Reserva permanece 'enviando' e bloqueia repeticao ate
          // reconciliar; o desfecho do item nao e mascarado.
          return { aviso: 'auditoria_pendente' };
        }
      },
      registrar: async (item, statusFinal, desfecho) => {
        if (statusFinal === 'enviada') {
          // Conciliacao duravel no servidor, item a item, sem depender
          // do navegador aberto: Meus Links idempotente + sai da fila
          // de aprovadas. Falha aqui nao mascara o envio confirmado e
          // entra em recuperacao automatica (repete relendo as fontes
          // duraveis ate completar), sem depender de reinicio/retomada.
          try {
            const conciliacaoItem = await conciliarEnviadasServidor(
              usuarioLote, null,
              [{ status: 'enviada', usuario: usuarioLote,
                enviado_em: new Date().toISOString(),
                oferta: Object.assign({}, item.oferta, { _destinoJid: destino.jid }) }],
              { somenteExtras: true });
            if (!conciliacaoItem.completa) {
              throw new Error('conciliacao incompleta: ' +
                conciliacaoItem.falhas.map((f) => f.etapa).join(', '));
            }
          } catch (e) {
            registrarLog({ usuario: usuarioLote, modo, status: 'auditoria_pendente',
              titulo: item.oferta.titulo, aprovacaoId: item.oferta.aprovacaoId || null,
              grupoNome: destino.nome, grupoJid: destino.jid, chave: item.id,
              motivo: 'conciliacao_pos_envio_falhou' });
          }
        }
        registrarLog({
          usuario: item.oferta._usuario || null, modo, status: statusFinal,
          titulo: item.oferta.titulo,
          aprovacaoId: item.oferta.aprovacaoId || null,
          grupoNome: destino.nome, grupoJid: destino.jid, chave: item.id,
          codigo: (desfecho && desfecho.codigo) || null,
          motivo: (desfecho && (desfecho.motivoDetalhe || desfecho.motivo)) || null
        });
      }
    });
    if (!simulacao && saida.dia === hojeLocal()) {
      estadoRemoto.contadorDiario = saida.contadorDiario;
      estadoRemoto.diaContador = saida.dia;
    }
    const porId = {};
    itens.forEach((item) => { porId[item.id] = item; });
    const resultados = saida.resultados.map((r) => {
      const item = porId[r.id] || {};
      const oferta = item.oferta || {};
      let status = r.status;
      if (r.pulada && r.status === 'pendente' &&
          !['limite_diario', 'pausado'].includes(r.codigo)) {
        status = /preco|reconfirm|exige_nova|condicao|identidade/.test(String(r.codigo || ''))
          ? 'preco_nao_confirmado' : 'bloqueada';
      }
      if (r.pulada && r.status === 'enviada') status = 'duplicada';
      return {
        titulo: oferta.titulo,
        aprovacaoId: oferta.aprovacaoId || null,
        destinoJid: destino.jid,
        grupoNome: destino.nome,
        status,
        codigo: r.codigo || undefined,
        motivo: r.motivo || undefined,
        motivoDetalhe: r.motivoDetalhe || undefined,
        pulada: Boolean(r.pulada),
        bloqueada: Boolean(r.pulada && status !== 'pendente' && status !== 'pausado'),
        estadoReserva: r.estadoReserva || undefined,
        mensagemId: r.mensagemId || undefined,
        aviso: r.aviso || undefined,
        payload: r.payload ? {
          text: r.payload.text,
          linkPreview: r.payload.linkPreview
            ? Object.assign({}, r.payload.linkPreview,
                { jpegThumbnail: Boolean(r.payload.linkPreview.jpegThumbnail) })
            : null
        } : null
      };
    });
    const resumo = resumoFeedbackLote({
      selecionadas: itens.length, limiteDiario: limiteEfetivo(cfg, usuarioLote),
      contadorDiario: saida.contadorDiario, resultados,
      simulacao, grupoNome: destino.nome
    });
    let filaAposEnvio = null;
    if (!simulacao) {
      try {
        filaAposEnvio = await filaUsuario.removerEnviadas(usuarioLote,
          resultados.map((r) => ({
            titulo: r.titulo, aprovacaoId: r.aprovacaoId, estado: r.status
          })));
      } catch (e) { filaAposEnvio = null; }
    }
    const sucessoTotal = itens.length > 0 &&
      resultados.every((r) => r.status === (simulacao ? 'simulada' : 'enviada'));
    return {
      ok: sucessoTotal,
      parcial: !sucessoTotal && (resumo.enviadas > 0 || resumo.simuladas > 0),
      usuario: usuarioLote,
      destinoJid: destino.jid,
      grupoJid: destino.jid,
      grupoNome: destino.nome,
      filaRestante: filaAposEnvio ? filaAposEnvio.fila : null,
      removidasDaFila: filaAposEnvio ? filaAposEnvio.removidas : [],
      modo, fonteEstado: repo.fonte,
      contadorDiario: saida.contadorDiario,
      resumo, mensagem: resumo.mensagem,
      resultados
    };
  } finally {
    liberarProcessamento(usuarioLote, reivindicacao);
  }
}

async function enviarLoteGrupos() { return { enviado: false, bloqueado: true, motivo: OfertasRegras.MOTIVO_BLOQUEIO }; }
async function pausar(){pararFila=true;return salvarConfig({pausado:true});}
async function listarEnviadasUsuario(usuario) {
  const repo = repositorio();
  if (!repo) return [];
  const todos = [];
  for (let deslocamento = 0; ; deslocamento += 500) {
    const pagina = await repo.listarItensUsuarioPagina(usuario,
      { status: 'enviada', limite: 500, deslocamento });
    todos.push(...pagina);
    if (pagina.length < 500) break;
  }
  return todos;
}
// Recuperacao apos reinicio/interrupcao: enviadas confirmadas saem
// da fila e entram em Meus Links no servidor, sem navegador.
// Ressalva 14e5604: falha ao atualizar fila ou Meus Links nao pode
// ficar orfa (antes era catch silencioso e agendamento concluido
// nunca mais era revisitado). Conciliacao incompleta entra em
// recuperacao automatica: repeticao dedupada por operador/
// agendamento/item confirmado, com espera crescente, relendo as
// fontes duraveis a cada tentativa ate completar (idempotente).
// Serializada por operador: conciliacoes simultaneas do mesmo dono
// nao se atropelam; operadores diferentes nao se bloqueiam.
const conciliacoesPendentes = new Map(); // chave -> registro
const filaConciliacaoPorUsuario = new Map(); // dono -> promessa
let atrasosRecuperacaoConciliacao = [30000, 120000, 300000];
function chaveConciliacao(dono, agendamento, itensExtras) {
  const extras = (Array.isArray(itensExtras) ? itensExtras : [])
    .map((i) => (i && i.oferta && i.oferta.aprovacaoId) || '')
    .filter(Boolean).sort().join(',');
  return dono + '|' + ((agendamento && agendamento.id) || '') + '|' + extras;
}
function agendarRecuperacaoConciliacao(chave, dados) {
  let registro = conciliacoesPendentes.get(chave);
  if (!registro) {
    registro = { chave, dados, tentativas: 0, timer: null };
    conciliacoesPendentes.set(chave, registro);
  }
  registro.dados = dados;
  if (registro.timer) return registro;
  const atraso = atrasosRecuperacaoConciliacao[
    Math.min(registro.tentativas, atrasosRecuperacaoConciliacao.length - 1)];
  registro.tentativas += 1;
  registro.timer = setTimeout(() => {
    registro.timer = null;
    // Dados mais recentes do registro: conciliacao posterior (ex.:
    // segundo item do mesmo agendamento) atualiza o retrato; usar o
    // retrato da primeira falha deixaria enviadas novas de fora.
    const recentes = registro.dados;
    conciliarEnviadasServidor(recentes.usuario, recentes.agendamento,
      recentes.itensExtras).catch(() => {});
  }, atraso);
  if (registro.timer.unref) registro.timer.unref();
  return registro;
}
function concluirRecuperacaoConciliacao(chave) {
  const registro = conciliacoesPendentes.get(chave);
  if (registro && registro.timer) clearTimeout(registro.timer);
  conciliacoesPendentes.delete(chave);
}
async function executarConciliacaoServidor(dono, agendamento, itensExtras, opcoes) {
  const conciliacao = require('./conciliacaoLote');
  const falhasFonte = [];
  // Fontes duraveis corretas: lote_itens enviadas + itens enviados do
  // agendamento (agendamentos_lote.ofertas) + item confirmado cuja
  // persistencia no lote falhou (nunca volta a pendente).
  // somenteExtras: caminho quente item a item do motor de lote nao
  // relista o historico; a repeticao de recuperacao relê tudo.
  let doLote = [];
  if (repositorio() && !(opcoes && opcoes.somenteExtras)) {
    try {
      doLote = await listarEnviadasUsuario(dono);
    } catch (e) {
      registrarErro('conciliacao lote_itens', e);
      falhasFonte.push({ etapa: 'fonte_lote_itens',
        erro: String((e && e.message) || e).slice(0, 200) });
    }
  }
  // Agendamento relido do banco quando possivel (concluido incluido):
  // a repeticao nao depende do retrato antigo. Sem banco local, o
  // retrato recebido ja traz as enviadas duraveis.
  let agAtual = agendamento || null;
  if (agAtual && agAtual.id) {
    try {
      const repoAg = require('./agendamentosLote')
        .criarRepositorioSupabase();
      if (repoAg) {
        const fresco = await repoAg.obter(agAtual.id);
        if (fresco && fresco.usuario === dono) agAtual = fresco;
      }
    } catch (e) {
      registrarErro('conciliacao agendamento (releitura)', e);
    }
  }
  const itens = doLote
    .concat(conciliacao.itensEnviadosDoAgendamento(agAtual))
    .concat(Array.isArray(itensExtras) ? itensExtras : []);
  const resultado = await conciliacao.conciliarEnviadas(dono, {
    itens,
    removerEnviadas: (u, r) => filaUsuario.removerEnviadas(u, r),
    registrarLink: (u, r) => require('./linksUsuario').registrarEnviadaAsync(u, r)
  });
  if (falhasFonte.length) {
    resultado.falhas = falhasFonte.concat(resultado.falhas || []);
    resultado.completa = false;
  }
  return resultado;
}
async function conciliarEnviadasServidor(usuario, agendamento, itensExtras, opcoes) {
  const dono = filaUsuario.normalizarUsuario(usuario) || filaUsuario.USUARIO_LEGADO;
  const chave = chaveConciliacao(dono, agendamento, itensExtras);
  const anterior = filaConciliacaoPorUsuario.get(dono) || Promise.resolve();
  const execucao = anterior.then(() =>
    executarConciliacaoServidor(dono, agendamento, itensExtras, opcoes));
  filaConciliacaoPorUsuario.set(dono, execucao.catch(() => {}));
  let resultado;
  try {
    resultado = await execucao;
  } catch (e) {
    // executarConciliacaoServidor isola as etapas; erro inesperado
    // aqui tambem entra em recuperacao, nunca some em silencio.
    registrarErro('conciliacao enviadas servidor', e);
    resultado = { usuario: dono, enviadas: 0, removidasDaFila: 0,
      linksRegistrados: 0, completa: false,
      falhas: [{ etapa: 'conciliacao',
        erro: String((e && e.message) || e).slice(0, 200) }] };
  }
  if (resultado.completa) {
    concluirRecuperacaoConciliacao(chave);
  } else {
    registrarErro('conciliacao incompleta, recuperacao agendada (' +
      chave + ')', new Error(resultado.falhas
        .map((f) => f.etapa).join(', ')));
    agendarRecuperacaoConciliacao(chave,
      { usuario: dono, agendamento: agendamento || null,
        itensExtras: Array.isArray(itensExtras) ? itensExtras : null });
    resultado.recuperacaoAgendada = true;
  }
  return resultado;
}

// Retomada de operador individual: transporte e o WhatsApp do proprio
// operador (whatsappUsuario.enviar, com autorizacao/reconfirmacao/
// contador individual), nunca o socket/configuracao do principal.
// Reivindica cada pendente antes de enviar; enviada concilia fila +
// Meus Links; duvidosa preserva; limite/falha pre-transporte volta a
// pendente sem consumir a oferta.
async function executarRetomadaOperador(dono, pendentes, destinoJid, repo, op) {
  const o = op || {};
  const enviarOperador = o.__enviarOperadorTeste || ((item) =>
    require('./whatsappUsuario').enviar(dono, 'operador', destinoJid, '', true,
      { oferta: item.oferta, verificarOferta: o.verificarOferta }));
  const conciliar = o.__conciliarTeste ||
    ((itemConfirmado) => conciliarEnviadasServidor(dono, null,
      itemConfirmado ? [itemConfirmado] : null));
  const intervaloMs = o.__intervaloMsTeste != null ? o.__intervaloMsTeste
    : Math.max(0, (lerConfig().intervaloSegundos || 0) * 1000);
  const resultados = [];
  let limiteAtingido = false;
  for (let i = 0; i < pendentes.length; i++) {
    const item = pendentes[i];
    const reivindicado = await repo.reivindicar(item.id);
    if (!reivindicado) {
      resultados.push({ id: item.id, status: 'duvidosa', pulada: true, codigo: 'nao_reivindicado' });
      continue;
    }
    let r = null;
    try {
      r = await enviarOperador(item);
    } catch (e) {
      // So pre-transporte comprovado volta a pendente; transporte
      // iniciado/desconhecido = duvidosa, sem reenvio automatico.
      const duvidosa = require('./conciliacaoLote')
        .classificarFalhaEnvio(e) === 'duvidosa';
      if (duvidosa) {
        await repo.atualizarItem(item.id, 'duvidosa', String(e.message || e)).catch(() => {});
        resultados.push({ id: item.id, status: 'duvidosa', codigo: e.codigo || 'envio_duvidoso' });
      } else {
        await repo.atualizarItem(item.id, 'pendente', String((e && e.message) || e)).catch(() => {});
        resultados.push({ id: item.id, status: 'pendente', pulada: true,
          codigo: (e && e.codigo) || 'falha_antes_transporte' });
        if (e && e.codigo === 'limite_diario') { limiteAtingido = true; break; }
      }
    }
    if (r) {
    // Transporte confirmou: falha de persistencia depois disso nunca
    // retorna a pendente. Tenta enviada; se nao gravar, duvidosa com
    // aviso e conciliacao pelo item confirmado (fila/Meus Links).
    let persistiu = true;
    try {
      await repo.atualizarItem(item.id, 'enviada',
        r && r.mensagemId ? 'mensagem:' + r.mensagemId : null);
    } catch (ePersistencia) {
      persistiu = false;
      await repo.atualizarItem(item.id, 'duvidosa',
        'enviada sem persistencia confirmada').catch(() => {});
    }
    await conciliar({ status: 'enviada', usuario: dono,
      enviado_em: new Date().toISOString(),
      oferta: Object.assign({}, item.oferta, { _destinoJid: destinoJid }) })
      .catch(() => {});
    resultados.push({ id: item.id,
      status: persistiu ? 'enviada' : 'duvidosa',
      codigo: persistiu ? undefined : 'persistencia_pos_envio',
      aviso: persistiu ? ((r && r.aviso) || undefined) : 'auditoria_pendente',
      persistenciaPendente: !persistiu,
      mensagemId: (r && r.mensagemId) || undefined });
    }
    if (intervaloMs && i < pendentes.length - 1) {
      await new Promise((r) => setTimeout(r, intervaloMs));
    }
  }
  return { resultados, limiteAtingido,
    enviadas: resultados.filter((r) => r.status === 'enviada').length,
    pendentesRestantes: pendentes.length -
      resultados.filter((r) => r.status === 'enviada' || r.status === 'duvidosa').length };
}

// Retomar efetivo (OS-003 ajustes): alem de limpar a pausa, recupera
// do servidor exclusivamente os pendentes do lote atual do operador
// e reinicia o processamento, sem selecao manual. Enviada/duvidosa/
// erro nao reenviam. Destino original precisa estar comprovado
// (gravado no item ou chave identica com o destino configurado);
// sem prova, bloqueia com aviso claro em vez de arriscar duplicar
// ou mandar para outro grupo.
async function retomarLote(usuario, opcoes) {
  const op = opcoes || {};
  const dono = filaUsuario.normalizarUsuario(usuario) || filaUsuario.USUARIO_LEGADO;
  const principal = dono === filaUsuario.USUARIO_LEGADO;
  // Reserva SINCRONA do operador antes de qualquer await (ressalva
  // 14e5604): segundo pedido simultaneo do mesmo operador retorna
  // jaEmAndamento sem selecionar pendentes, sem marcar duvidosas e
  // sem conciliar por cima da execucao ativa. Principal com lote
  // ativo pausado: Retomar continua limpando a pausa (idempotente).
  const reivindicacao = reivindicarProcessamento(dono);
  if (!reivindicacao) {
    let stAtivo = {};
    if (principal) {
      pararFila = false; canceladoFila = false;
      stAtivo = await salvarConfig({ pausado: false });
    }
    return Object.assign({}, stAtivo, { retomada: {
      iniciada: false, jaEmAndamento: true, pendentes: null,
      mensagem: 'Lote ja em andamento para este operador.' } });
  }
  let execucaoEmSegundoPlano = false;
  try {
  // Operador retoma somente o proprio lote: nao limpa a pausa global
  // nem altera a configuracao do principal.
  let st = {};
  if (principal) {
    pararFila = false; canceladoFila = false;
    st = await salvarConfig({ pausado: false });
  }
  await inicializarEstadoRemoto();
  const repo = op.__repoTeste || repositorio();
  if (!repo) {
    return Object.assign({}, st, { retomada: {
      iniciada: false, pendentes: 0,
      mensagem: 'Estado do lote no servidor indisponivel; nada foi retomado.' } });
  }
  const itens = op.__itensTeste || await loteEstado.listarItensUsuario(dono);
  const modoRetomada = op.simulacao ? 'simulacao' : 'real';
  // Legado sem _modo/destino: so classifica com prova por chave
  // identica (real ou simulacao); sem prova fica fora das duas.
  for (const item of itens) {
    const oferta = item.oferta || (item.oferta = {});
    if (require('./conciliacaoLote').modoDoItem(item) !== 'desconhecido') continue;
    const cfgTmp = lerConfig(); const destTmp = resolverDestino(cfgTmp, {});
    if (destTmp.jid && chaveItemLote('real', dono, destTmp.jid, oferta) === item.id) oferta._modo = 'real';
    else if (chaveItemLote('simulacao', dono, 'homologacao-simulacao', oferta) === item.id) oferta._modo = 'simulacao';
  }
  const selecao = require('./conciliacaoLote')
    .selecionarPendentesRetomada(itens, dono, modoRetomada);
  // Item preso em enviando = duvidosa, mas SOMENTE o do lote atual
  // deste operador (execucao interrompida; ele nao esta processando,
  // verificado acima). Lote ativo de outro operador nunca e tocado.
  const idsEnviando = itens.filter((item) =>
    String(item.status || '').toLowerCase() === 'enviando' &&
    require('./conciliacaoLote').donoDoItem(item) === dono &&
    require('./conciliacaoLote').modoDoItem(item) === modoRetomada &&
    (!selecao.loteId ||
      String((item.oferta && item.oferta._loteId) || '') === selecao.loteId))
    .map((item) => item.id);
  if (idsEnviando.length) {
    try {
      await repo.marcarDuvidosas({ usuario: dono, loteId: selecao.loteId, ids: idsEnviando });
      selecao.duvidosasPreservadas += idsEnviando.length;
    } catch (e) {}
  }
  // Concilia enviadas antes de retomar (fila/Meus Links duraveis).
  try { await (op.__conciliarTeste || (() => conciliarEnviadasServidor(dono)))(); } catch (e) {}
  if (!selecao.pendentes.length) {
    return Object.assign({}, st, { retomada: {
      iniciada: false, pendentes: 0,
      duvidosasPreservadas: selecao.duvidosasPreservadas,
      mensagem: 'Nenhuma oferta pendente para retomar.' } });
  }
  const cfg = lerConfig();
  const destinoCfg = resolverDestino(cfg, {});
  const ofertas = [];
  let destinoJid = null;
  for (const item of selecao.pendentes) {
    const oferta = item.oferta || {};
    const destinoItem = oferta._destinoJid || null;
    if (destinoItem) {
      if (destinoJid && destinoJid !== destinoItem) {
        throw new Error('Pendentes com destinos diferentes; retomada bloqueada para nao misturar grupos.');
      }
      destinoJid = destinoItem;
    }
    ofertas.push(oferta);
  }
  if (!destinoJid) {
    // Lote legado sem destino gravado: so retoma se a chave de cada
    // pendente for identica com o destino configurado (prova de que
    // era esse o destino); senao, nada e enviado em silencio.
    const candidatosDestino = principal
      ? [destinoCfg.jid].filter(Boolean)
      : require('./whatsappUsuario').destinosAutorizadosUsuario(dono);
    const destinoComprovado = candidatosDestino.find((jid) =>
      selecao.pendentes.every((item) =>
        chaveItemLote('real', dono, jid, item.oferta || {}) === item.id));
    const comprovado = Boolean(destinoComprovado);
    if (!comprovado) {
      const erro = new Error('Destino original das ofertas pendentes nao comprovado; retomada bloqueada para nao duplicar nem trocar de grupo. Confira o grupo de destino e tente de novo.');
      erro.codigo = 'destino_retomada_nao_comprovado';
      throw erro;
    }
    destinoJid = destinoComprovado;
  }
  if (!principal && !op.simulacao) {
    const waUsuario = require('./whatsappUsuario');
    if (!op.__enviarOperadorTeste) {
      await waUsuario.carregarRegistro(dono).catch(() => {});
      if (!waUsuario.destinosAutorizadosUsuario(dono).includes(destinoJid)) {
        const erro = new Error('Destino pendente fora dos grupos deste operador; retomada bloqueada.');
        erro.codigo = 'destino_invalido'; erro.pendentes = selecao.pendentes.length;
        throw erro;
      }
      if (!waUsuario.conectado(dono)) {
        const erro = new Error('Seu WhatsApp nao esta conectado. Reconecte e toque em Retomar: as ' +
          selecao.pendentes.length + ' oferta(s) pendente(s) continuam salvas.');
        erro.codigo = 'whatsapp_desconectado'; erro.pendentes = selecao.pendentes.length;
        throw erro;
      }
    }
    const promessaOp = executarRetomadaOperador(dono, selecao.pendentes, destinoJid, repo, op)
      .finally(() => liberarProcessamento(dono, reivindicacao));
    if (op.aguardarConclusao) {
      const resultado = await promessaOp;
      return { ok: true, usuario: dono, retomada: {
        iniciada: true, pendentes: selecao.pendentes.length,
        duvidosasPreservadas: selecao.duvidosasPreservadas, resultado } };
    }
    execucaoEmSegundoPlano = true;
    promessaOp.catch((e) => registrarLog({ usuario: dono, modo: 'real',
      status: 'erro', titulo: 'Retomada do lote do operador',
      motivo: String(e && e.message || e) }));
    return { ok: true, usuario: dono, retomada: {
      iniciada: true, pendentes: selecao.pendentes.length,
      duvidosasPreservadas: selecao.duvidosasPreservadas,
      mensagem: 'Retomando ' + selecao.pendentes.length +
        ' oferta(s) pendente(s) do seu lote, sem reenviar as ja enviadas.' } };
  }
  if (!op.simulacao && !op.__sockTeste && (estadoConexao !== 'conectado' || !sock)) {
    const erro = new Error('WhatsApp nao conectado. Reconecte e toque em Retomar: as ' +
      selecao.pendentes.length + ' oferta(s) pendente(s) continuam salvas.');
    erro.codigo = 'whatsapp_desconectado';
    erro.pendentes = selecao.pendentes.length;
    throw erro;
  }
  const promessa = enviarLote(ofertas, {
    usuario: dono, destinoJid: op.simulacao ? 'homologacao-simulacao' : destinoJid,
    simulacao: Boolean(op.simulacao), rota: 'lote-retomada',
    __sockTeste: op.__sockTeste, __cfgTeste: op.__cfgTeste,
    __tokenProcessamento: reivindicacao.token,
    verificarOferta: op.verificarOferta
  }).finally(() => liberarProcessamento(dono, reivindicacao));
  if (op.aguardarConclusao) {
    const resultado = await promessa;
    return Object.assign({}, status(), { retomada: {
      iniciada: true, pendentes: selecao.pendentes.length,
      duvidosasPreservadas: selecao.duvidosasPreservadas,
      resultado } });
  }
  execucaoEmSegundoPlano = true;
  promessa.catch((e) => registrarLog({ usuario: dono, modo: 'real',
    status: 'erro', titulo: 'Retomada do lote', motivo: String(e && e.message || e) }));
  return Object.assign({}, status(), { retomada: {
    iniciada: true, pendentes: selecao.pendentes.length,
    duvidosasPreservadas: selecao.duvidosasPreservadas,
    mensagem: 'Retomando ' + selecao.pendentes.length +
      ' oferta(s) pendente(s), sem reenviar as ja enviadas.' } });
  } finally {
    // Segundo plano: a reserva vive ate a execucao terminar (finally
    // da promessa). Demais caminhos (sem pendentes, erro, aguardado):
    // libera aqui, sem vazar reserva para o proximo pedido.
    if (!execucaoEmSegundoPlano) liberarProcessamento(dono, reivindicacao);
  }
}
async function retomar(usuario, opcoes) { return retomarLote(usuario, opcoes); }
async function cancelar(){canceladoFila=true;pararFila=true;const st=await salvarConfig({pausado:true});return Object.assign({},st,{cancelado:true});}
module.exports = { registrarAtividade: registrarLog, gruposDestino, pausar, retomar, retomarLote, conciliarEnviadasServidor, cancelar, resumoFeedbackLote,
  planejarDisparoGrupos: OfertasRegras.planejarDisparoGrupos,
  prepararModoAutomatico: OfertasRegras.prepararModoAutomatico,
  validarAntesDoEnvio: OfertasRegras.validarAntesDoEnvio,
  enviarLoteGrupos, definirVerificador, status, limiteEfetivo, validarLimiteDiario, restantesDoDia, LIMITE_DIARIO_MAX, contadorUsuario, contadoresHoje, reservarContadorDiario, liberarReservaContador, atualizarContadoresRemotos, fonteContadores, hojeLocal, CONTAS_LIMITE, montarPayloadOferta, aplicarPreviewCompartilhado, montarLinkPreviewHq, prepararPreviewHq, normalizarTextoUmLinkShopee, normalizarNomeGrupo, destinoTesteValido, LINHA_FINAL_OFERTA, mensagemLimpa, nomeVisivel, salvarConfig, conectar, desconectar, listarGrupos, enviarLote, enviarOfertaPreview, inicializarEstadoRemoto, destinoSelecionado, resolverDestino, destinosAutorizados, chaveItemLote,
  __executarRetomadaOperadorParaTeste: executarRetomadaOperador, __definirAtrasosRecuperacaoConciliacaoParaTeste: function (atrasos) { atrasosRecuperacaoConciliacao = atrasos; }, __conciliacoesPendentesParaTeste: function () { return [...conciliacoesPendentes.keys()]; }, __definirAdaptadorContadoresParaTeste: function (adaptador) { adaptadorContadoresInjetado = adaptador; servicoContadores = null; }, __definirTransporteParaTeste: function (fake, cfg) { sock = fake; estadoConexao = fake ? 'conectado' : 'desconectado'; if (cfg) gravarJson(ARQ_CONFIG, Object.assign(configPadrao(), cfg)); }, log: function () { return lerLog().slice(0, 50); } };

/* Valores exatos ML 2026-12-25 (Lucas): reconfirmar pelo link exato antes
   de enviar lote/individual; De so do mesmo anuncio, centavos preservados.
   Sem confirmacao, bloqueia com aviso claro em vez de enviar valor antigo,
   arredondado ou de semelhante. */
;(function(){
  function num(v){var n=Number(v);return isFinite(n)&&n>0?Math.round(n*100)/100:0;}
  function linkMl(o){
    var msg=String((o&&(o.mensagemPronta||o.mensagem||o.mensagemPreview||o.texto))||'');
    var link=String((o&&(o.linkAfiliado||o.link||o.url))||'');
    if(!/meli\.la|mercadolivre/i.test(link)){
      var m=msg.match(/https?:\/\/(?:meli\.la|www\.mercadolivre\.com\.br)\/\S+/i);
      link=m?m[0].replace(/[),.]+$/,''):'';
    }
    return /meli\.la|mercadolivre/i.test(link)?link:'';
  }
  function limparPrecosTexto(t){
    return String(t||'').split('\n').filter(function(l){
      var limpa=l.replace(/[*_~]/g,'').trim();
      return !/^(De|Por)( apenas)?:?\s+R\$/i.test(limpa);
    }).join('\n').replace(/\n{3,}/g,'\n\n');
  }
  function erroCodigo(codigo,msg,extra){var e=new Error(msg);e.codigo=codigo;if(extra)Object.assign(e,extra);return e;}
  async function reconfirmarHubExato(o, link, usuarioOpcoes){
    var ml=require('./mercadolivreApi');
    if(typeof ml.buscarHubAfiliadosMl!=='function' ||
       typeof ml.__candidatoHubTituloMlParaTeste!=='function') return null;
    var snap=o.precoSnapshot||{};
    var itemId=String(snap.anuncioId||o.itemId||'').toUpperCase().replace('-','');
    var catalogoId=String(snap.catalogoId||o.catalogoId||'').toUpperCase().replace('-','');
    if(itemId && catalogoId && itemId===catalogoId) itemId='';
    var cred={};
    try{ cred=await require('./credenciaisUsuario').obterAsync(usuarioOpcoes||o.usuario||o._usuario)||{}; }catch(e){}
    // Identidade completa vem da evidencia duravel do link aprovado
    // (conta+etiqueta atual+item/catalogo+link): snapshot so-catalogo
    // nao pode cair nas cadeias de pagina/captcha por falta do item
    // que o registro ja provou. Evidencia divergente bloqueia.
    try{
      var reg=await require('./registroOperacional').buscarLink(link);
      var usuarioReg=String(usuarioOpcoes||o.usuario||o._usuario||'').toLowerCase();
      if(reg && reg.usuario===usuarioReg && reg.marketplace==='mercadolivre' &&
         reg.evidencia){
        var ev=reg.evidencia;
        var evItem=String(ev.itemId||'').toUpperCase().replace('-','');
        var evCatalogo=String(ev.catalogoId||'').toUpperCase().replace('-','');
        if((itemId && evItem && itemId!==evItem) ||
           (catalogoId && evCatalogo && catalogoId!==evCatalogo)){
          throw erroCodigo('identidade_divergente',
            'Evidencia duravel do link diverge do anuncio aprovado; reconfirmacao bloqueada.');
        }
        var etiquetaAtual=cred.mlEtiqueta||cred.mlLinkbuilderEtiqueta||null;
        // OS-006 V3 (CTO 1/3): hash das credenciais VIGENTES +
        // validade da evidencia; credencial indisponivel/desatualizada
        // nunca autoriza prova antiga (fail-closed).
        var envioSeg=require('./envioSeguro');
        if(!cred.__fonteIndisponivel &&
           envioSeg.validarEvidenciaTitularidade(ev,{
             usuario:usuarioReg, link:link,
             itemId:itemId||evItem||null,
             catalogoId:catalogoId||evCatalogo||null,
             etiqueta:etiquetaAtual,
             credencialHash:envioSeg.hashCredencialMl(etiquetaAtual,
               cred.mlCookie||cred.mlLinkbuilderCookie||null)}) &&
           envioSeg.evidenciaVigente(ev)){
          itemId=itemId||evItem; catalogoId=catalogoId||evCatalogo;
          if(itemId && catalogoId && itemId===catalogoId) itemId='';
        }
      }
    }catch(eReg){
      if(eReg && eReg.codigo==='identidade_divergente') throw eReg;
    }
    if(!itemId && !catalogoId) return null;
    // Titularidade ja comprovada na aprovacao (registro duravel):
    // reconfirmacao busca so identidade/preco no Hub, SEM repetir
    // createLink dos cards (latencia e regeneracao desnecessaria).
    var opcoesHub={cookie:cred.mlCookie||cred.mlLinkbuilderCookie,
      etiqueta:cred.mlEtiqueta||cred.mlLinkbuilderEtiqueta,
      usuario:usuarioOpcoes||o.usuario||o._usuario,
      oauthUsuario:usuarioOpcoes||o.usuario||o._usuario,
      semCriarLinks:true};
    var info={itemId:itemId,catalogoId:catalogoId};
    // Simplificacao CTO: UMA busca Hub por titulo (identidade exata
    // exigida no candidato); itemId so como fallback. Antes eram 3
    // buscas + pagina em paralelo repetindo a mesma evidencia.
    var tituloHub=snap.titulo||o.titulo||o.nome||'';
    var palavrasHub=String(tituloHub).split(/\s+/).filter(Boolean);
    // Reteste 695e6b3 (>15min): titulo completo so na 1a pagina do
    // Hub nao trazia o anuncio exato (relevancia muda) e a
    // identidade caia sem evidencia. Pagina o titulo (offset) e
    // tenta termo curto, sempre exigindo candidato exato; para na
    // primeira evidencia. Limite 50 = extracao, nao aceitacao.
    var tentativas=[];
    if(tituloHub){
      tentativas.push({termo:tituloHub,offset:0});
      tentativas.push({termo:tituloHub,offset:18});
      tentativas.push({termo:tituloHub,offset:36});
      if(palavrasHub.length>3){
        tentativas.push({termo:palavrasHub.slice(0,3).join(' '),offset:0});
        tentativas.push({termo:palavrasHub.slice(0,3).join(' '),offset:18});
      }
    }
    if(itemId) tentativas.push({termo:itemId,offset:0});
    if(catalogoId) tentativas.push({termo:catalogoId,offset:0});
    for(var i=0;i<tentativas.length;i++){
      var buscaHub;
      try{ buscaHub=await ml.buscarHubAfiliadosMl(
        tentativas[i].termo,50,opcoesHub,fetch,tentativas[i].offset); }
      catch(e){ continue; }
      var candidato=ml.__candidatoHubTituloMlParaTeste(
        buscaHub,info,tituloHub);
      console.log('[ml-reconfirmacao-hub] tentativa='+(i+1)+'/'+
        tentativas.length+' offset='+tentativas[i].offset+
        ' produtos='+(((buscaHub&&buscaHub.produtos)||[]).length)+
        ' exato='+(candidato?'sim':'nao'));
      if(candidato && Number(candidato.preco)>0){
        candidato.linkAfiliado=link; candidato.link=link;
        candidato.fontePreco='hub-ml-reconfirmacao';
        return candidato;
      }
      if(!((buscaHub&&buscaHub.produtos)||[]).length &&
         tentativas[i].offset>0) {
        // Pagina vazia: proximas paginas do mesmo termo tambem
        // vazias; pula direto para o termo seguinte.
        while(i+1<tentativas.length &&
              tentativas[i+1].termo===tentativas[i].termo) i++;
      }
    }
    return null;
  }
  async function reconfirmarPaginaExata(o, link, usuarioOpcoes){
    var mlRec=require('./mercadolivreApi');
    var credRec={};
    try{ credRec=await require('./credenciaisUsuario').obterAsync(usuarioOpcoes||o.usuario||o._usuario)||{}; }catch(e2){}
    var snapRec=o.precoSnapshot||{};
    var baseRec={
      titulo:snapRec.titulo||o.titulo||o.nome||'',
      itemId:snapRec.anuncioId||o.itemId||null,
      catalogoId:snapRec.catalogoId||o.catalogoId||null,
      marketplace:'mercadolivre',
      preco:snapRec.precoCentavos!=null?snapRec.precoCentavos/100:o.preco,
      precoCentavos:snapRec.precoCentavos||null,
      precoOriginal:snapRec.precoOriginalCentavos!=null?snapRec.precoOriginalCentavos/100:null,
      fonteDe:snapRec.fonteDe||o.fonteDe||null,
      condicaoPagamento:snapRec.condicaoPagamento||null,
      precoAlternativo:snapRec.precoAlternativoCentavos!=null?snapRec.precoAlternativoCentavos/100:null,
      // Pagina exata pelo anuncio, nao pelo meli.la (redirect
      // social sem identidade/lento): catalogo+item ou item direto.
      linkAfiliado:(snapRec.catalogoId||o.catalogoId)
        ? 'https://www.mercadolivre.com.br/p/'+(snapRec.catalogoId||o.catalogoId)+
          ((snapRec.anuncioId||o.itemId)?'?pdp_filters=item_id:'+(snapRec.anuncioId||o.itemId):'')
        : 'https://produto.mercadolivre.com.br/'+String(snapRec.anuncioId||o.itemId||'').replace(/^(MLB)(\d+)$/,'$1-$2')+'-_JM',
      link:link
    };
    var enriqRec=await mlRec.enriquecerOfertaMl(baseRec,{
      cookie:credRec.mlCookie||credRec.mlLinkbuilderCookie,
      etiqueta:credRec.mlEtiqueta||credRec.mlLinkbuilderEtiqueta,
      usuario:usuarioOpcoes||o.usuario||o._usuario
    },fetch);
    if(enriqRec&&enriqRec.precoSnapshot&&!enriqRec.divergenciaPrecoPagina){
      return {
        titulo:enriqRec.titulo||baseRec.titulo,
        itemId:enriqRec.itemId,
        catalogoId:enriqRec.catalogoId||null,
        preco:enriqRec.precoSnapshot.precoCentavos/100,
        precoAntigo:enriqRec.precoSnapshot.precoOriginalCentavos!=null?enriqRec.precoSnapshot.precoOriginalCentavos/100:null,
        precoOriginal:enriqRec.precoSnapshot.precoOriginalCentavos!=null?enriqRec.precoSnapshot.precoOriginalCentavos/100:null,
        fonteDe:enriqRec.fonteDe||null,
        condicaoPagamento:enriqRec.precoSnapshot.condicaoPagamento||null,
        precoAlternativo:enriqRec.precoSnapshot.precoAlternativoCentavos!=null?enriqRec.precoSnapshot.precoAlternativoCentavos/100:null,
        parcelas:enriqRec.parcelas||null,
        percentualOff:enriqRec.precoSnapshot.percentualOff||null,
        fontePercentual:enriqRec.fontePercentual||null,
        imagem:enriqRec.imagem||o.imagem||null
      };
    }
    if(enriqRec&&enriqRec.divergenciaLeitura){
      throw erroCodigo('preco_alterado',enriqRec.divergenciaLeitura+' Reconfirmação bloqueada; exige nova aprovação.',{divergencias:['preco']});
    }
    return null;
  }
  async function recuperarFallbackExato(o, link, usuarioOpcoes){
    // Simplificacao producao (logs >15min: Hub titulo match preco
    // exato/IDs exatos, mas cadeia captcha/401/enriquecer preco 0
    // bloqueava 44s): evidencia Hub exata (item/catalogo/preco) +
    // link duravel aprovado reconfirma. Pagina exata SO quando o
    // snapshot aprovado afirma De/condicao/alternativo que o card
    // Hub nao trouxe; falha da pagina nao apaga a evidencia Hub
    // (a comparacao decide divergencia/nova aprovacao). Sem Hub
    // exato, falha rapida transitoria: nada de cadeia
    // produtoPorLinkMl/captcha repetindo a mesma pergunta.
    var doHub=null;
    try{ doHub=await reconfirmarHubExato(o,link,usuarioOpcoes); }
    catch(eHub){
      if(eHub&&(eHub.codigo==='preco_alterado'||
         eHub.codigo==='identidade_divergente'))throw eHub;
    }
    if(!doHub) return null;
    var snapF=o.precoSnapshot||{};
    var afirmaDe=snapF.precoOriginalCentavos!=null;
    var afirmaCondicao=Boolean(snapF.condicaoPagamento||
      snapF.precoAlternativoCentavos!=null);
    var hubSemDe=afirmaDe&&!(Number(doHub.precoAntigo||doHub.precoOriginal)>0);
    var hubSemCondicao=afirmaCondicao&&!doHub.condicaoPagamento&&
      doHub.precoAlternativo==null;
    if(hubSemDe||hubSemCondicao){
      try{
        var daPagina=await reconfirmarPaginaExata(o,link,usuarioOpcoes);
        if(daPagina) return daPagina;
      }catch(ePagina){
        if(ePagina&&ePagina.codigo==='preco_alterado')throw ePagina;
        // Pagina captcha/401/preco 0 nao invalida Hub exato.
      }
    }
    return doHub;
  }
  async function reconfirmar(o, buscar, usuarioOpcoes){
    // Flag de simulacao fabricada nao contorna reconfirmacao; so a
    // oferta simulada gerada pelo servidor (example.invalid) passa.
    if(ambienteHomologacao.ehOfertaSimulada(o))return o;
    // Link exclusivamente do snapshot aprovado (nunca regex da mensagem).
    var link=String((o&&o.precoSnapshot&&o.precoSnapshot.linkAfiliado)||'');
    if(!link)throw erroCodigo('link_nao_reconfirmado','Link aprovado ausente no snapshot; reconfirmacao bloqueada.');
    if(!require('./envioSeguro').urlMlAutorizada(link))throw erroCodigo('link_afiliado_nao_comprovado','Link aprovado fora do Mercado Livre; reconfirmacao bloqueada.');
    var produto=null;
    try{
      if(buscar){ produto=await buscar(link,o); }
      else if((o.precoSnapshot&&(o.precoSnapshot.anuncioId||o.precoSnapshot.catalogoId))||o.itemId||o.catalogoId){
        // Identidade aprovada conhecida + titularidade duravel ja
        // comprovada: reconfirmar direto Hub exato + pagina exata em
        // paralelo. produtoPorLinkMl (cadeia de wrappers/hub por
        // titulo/redirect social) era a etapa lenta que estourava
        // 45s em 3/3 (logs a01969d); so entra se o caminho exato
        // nao trouxer evidencia.
        try{ produto=await recuperarFallbackExato(o,link,usuarioOpcoes); }
        catch(eRapido){
          if(eRapido&&(eRapido.codigo==='preco_alterado'||
             eRapido.codigo==='identidade_divergente'))throw eRapido;
          produto=null;
        }
        if(!produto){
          // Identidade conhecida sem evidencia Hub exata agora:
          // transitorio rapido, sem cadeia captcha/produtoPorLinkMl
          // (44s) e sem aceitar semelhante. Aprovacao preservada.
          throw erroCodigo('identidade_nao_confirmada',
            'Reconfirmacao do anuncio exato sem evidencia Hub agora para "'+
            String(o.titulo||o.nome||'oferta').slice(0,60)+
            '"; envio bloqueado sem inventar preco. Tente de novo em instantes.');
        }
      }
      else{
        var ml=require('./mercadolivreApi');
        var cred={};
        try{ cred=await require('./credenciaisUsuario').obterAsync(usuarioOpcoes||o.usuario||o._usuario)||{}; }catch(e){}
        var r=await ml.produtoPorLinkMl(link,{
          cookie:cred.mlCookie||cred.mlLinkbuilderCookie,
          etiqueta:cred.mlEtiqueta||cred.mlLinkbuilderEtiqueta,
          usuario:usuarioOpcoes||o.usuario||o._usuario,
          oauthUsuario:usuarioOpcoes||o.usuario||o._usuario,
          __titularidadeDuravelInterna:true
        },fetch);
        produto=r&&(r.produto||(r.produtos&&r.produtos[0]));
      }
    }catch(e){
      // Falha rapida ja diagnosticada no caminho exato nao repete
      // Hub/pagina/captcha: transitorio preserva a aprovacao.
      if(e&&['identidade_nao_confirmada','identidade_divergente',
          'preco_alterado'].includes(e.codigo))throw e;
      produto=null;
      // RO: link aprovado pode cair em verificacao no caminho
      // produtoPorLink; reconfirmar lendo a pagina do item exato
      // (enriquecimento com identidade) antes de bloquear.
      if(!buscar){
        try{
          produto=await recuperarFallbackExato(o,link,usuarioOpcoes);
        }catch(e3){
          if(e3&&e3.codigo==='preco_alterado')throw e3;
          produto=null;
          var erroRec=e3||e;
          throw erroCodigo((erroRec&&erroRec.codigo)||'preco_nao_encontrado',
            'Reconfirmação do item exato falhou para "'+String(o.titulo||o.nome||'oferta').slice(0,60)+'": '+String((erroRec&&erroRec.message)||'preço não confirmado')+' Envio bloqueado para não sair valor errado.');
        }
      }
    }
    if(!buscar && produto){
      var snapId=o.precoSnapshot||{};
      var aprovadoIds=[snapId.anuncioId,snapId.catalogoId,o.itemId,o.catalogoId]
        .filter(Boolean).map(function(x){return String(x).toUpperCase().replace('-','');});
      var atualIds=[produto.itemId,produto.id,produto.catalogoId]
        .filter(Boolean).map(function(x){return String(x).toUpperCase().replace('-','');});
      if(aprovadoIds.length && !atualIds.some(function(x){return aprovadoIds.indexOf(x)>=0;})){
        // Sucesso com preco mas sem identidade exata: Hub+pagina do
        // item aprovado em paralelo antes de bloquear; nunca aceita
        // semelhante pelo titulo/preco.
        try{
          var fallbackExato=await recuperarFallbackExato(o,link,usuarioOpcoes);
          if(fallbackExato) produto=fallbackExato;
        }catch(eFallback){
          if(eFallback&&eFallback.codigo==='preco_alterado')throw eFallback;
        }
      }
    }
    var por=num(produto&&(produto.preco!=null?produto.preco:produto.precoAtual));
    if(!por){
      throw erroCodigo('preco_nao_encontrado','Preço do Mercado Livre não confirmado (não encontrado) agora para "'+String(o.titulo||o.nome||'oferta').slice(0,60)+'". Envio bloqueado para não sair valor errado; tente de novo em instantes.');
    }
    var de=num(produto&&(produto.precoAntigo||produto.precoOriginal));
    var snapAprovado=o.precoSnapshot||null;
    if(!snapAprovado&&o.preco!=null){try{snapAprovado=require('./precoMotor').normalizarOferta(o);}catch(e){snapAprovado=null;}}
    var idAprovado=String((snapAprovado&&snapAprovado.anuncioId)||o.itemId||'').toUpperCase().replace('-','');
    var catalogoAprovado=String((snapAprovado&&snapAprovado.catalogoId)||o.catalogoId||'').toUpperCase().replace('-','');
    var idAtual=String((produto&&(produto.itemId||produto.id))||'').toUpperCase().replace('-','');
    var catalogoAtual=String((produto&&produto.catalogoId)||'').toUpperCase().replace('-','');
    var idsAprovados=[idAprovado,catalogoAprovado].filter(function(x){return x.indexOf('MLB')===0;});
    var idsAtuais=[idAtual,catalogoAtual].filter(function(x){return x.indexOf('MLB')===0;});
    if(idsAprovados.length&&!idsAtuais.length)throw erroCodigo('identidade_nao_confirmada','Identidade do anuncio nao confirmada na reconfirmacao (aprovado '+idsAprovados.join('/')+'); envio bloqueado.');
    if(idsAprovados.length&&!idsAtuais.some(function(x){return idsAprovados.indexOf(x)>=0;}))throw erroCodigo('identidade_divergente','O link do Mercado Livre aponta para outro anúncio ('+idsAtuais.join('/')+' x aprovado '+idsAprovados.join('/')+'); envio bloqueado.');
    if(!idAtual && catalogoAtual) idAtual=catalogoAtual;
    // Snapshot atual somente com evidencia atual do produto: nada de
    // herdar cupom/titulo/loja/variacao/identidade/extras aprovados.
    var motorCmp=require('./precoMotor');
    var atualSnap=motorCmp.normalizarOferta({
      _usuario:o._usuario||o.usuario,
      marketplace:'mercadolivre',
      titulo:produto.titulo||produto.nome||produto.productName||'',
      itemId:idAtual||null,
      catalogoId:catalogoAtual||catalogoAprovado||null,
      shopId:produto.shopId!=null?produto.shopId:null,
      vendedorId:produto.vendedorId||produto.sellerId||null,
      variacaoId:produto.variacaoId||produto.modelId||null,
      preco:por,
      precoAntigo:de>por?de:null,
      precoOriginal:de>por?de:null,
      fonteDe:produto.fonteDe||null,
      deVariacaoId:produto.deVariacaoId||null,
      priceMin:produto.priceMin!=null?produto.priceMin:null,
      priceMax:produto.priceMax!=null?produto.priceMax:null,
      condicaoPagamento:produto.condicaoPagamento||null,
      precoAlternativo:produto.precoAlternativo!=null?produto.precoAlternativo:null,
      parcelas:produto.parcelas||null,
      percentualOff:produto.percentualOff!=null?produto.percentualOff:null,
      fontePercentual:produto.fontePercentual||null,
      cupom:produto.cupom||null,
      cupomInfo:produto.cupomInfo||null,
      extras:Array.isArray(produto.extras)?produto.extras:[],
      imagem:produto.imagem||produto.imageUrl||null,
      linkAfiliado:link
    });
    if(snapAprovado&&(o.mensagemAprovada||o.precoSnapshot||o.preco!=null)){
      var cmpAprovado=motorCmp.compararAprovado(snapAprovado,atualSnap);
      if(!cmpAprovado.ok){
        var somentePor=cmpAprovado.divergencias.every(function(d){return d==='preco_original'||d==='percentual_off';})&&cmpAprovado.divergencias.includes('preco_original')&&snapAprovado.precoOriginalCentavos&&!atualSnap.precoOriginalCentavos;
        var codigoDivergencia=somentePor?'de_nao_reconfirmado'
          :cmpAprovado.divergencias.includes('preco_original')?'de_alterado'
          :cmpAprovado.divergencias.includes('preco')?'preco_alterado'
          :cmpAprovado.divergencias.includes('condicao_pagamento')?'condicao_nao_reconfirmada'
          :cmpAprovado.divergencias.includes('preco_alternativo')?'preco_alternativo_alterado'
          :cmpAprovado.divergencias.some(function(d){return /condicao|alternativo|parcelas/.test(d);})?'condicao_nao_reconfirmada'
          :'exige_nova_aprovacao';
        throw erroCodigo(codigoDivergencia,
          somentePor?'O preço De não foi reconfirmado na página do anúncio (não é prova de mudança); precisa de nova aprovação, podendo aprovar nova versão somente com o Por.'
            :'Dados reconfirmados divergem do aprovado ('+cmpAprovado.divergencias.join(', ')+'); precisa de nova aprovação.',
          {divergencias:cmpAprovado.divergencias,
           novaVersaoSomentePor:somentePor?{preco:por,condicaoPagamento:atualSnap.condicaoPagamento,precoAlternativo:atualSnap.precoAlternativoCentavos?atualSnap.precoAlternativoCentavos/100:null,parcelas:atualSnap.condicaoPagamento&&atualSnap.condicaoPagamento.parcelas}:null});
      }
      o.etapaOferta='reconfirmada'; o.__snapshotReconfirmado=atualSnap;
      o.mensagemPronta=motorCmp.montarMensagem(atualSnap); o.mensagemProposta=o.mensagemPronta;
      return o;
    }
    // Sem aprovacao registrada: atualiza somente com evidencia atual;
    // cupom afirmado sem prova atual bloqueia.
    if(o.cupom&&!/^(nenhum|sem cupom)$/i.test(String(o.cupom).trim())&&!atualSnap.cupom)throw erroCodigo('cupom_nao_reconfirmado','Cupom afirmado nao foi reconfirmado com vinculo atual; envio bloqueado.');
    o.titulo=atualSnap.titulo; o.nome=atualSnap.titulo;
    o.itemId=idAtual||o.itemId;
    o.preco=por; o.precoAtual=por; o.precoPor=por;
    o.precoAntigo=atualSnap.precoOriginalCentavos?atualSnap.precoOriginalCentavos/100:null;
    o.precoOriginal=o.precoAntigo;
    o.fonteDe=produto.fonteDe||null;
    o.condicaoPagamento=produto.condicaoPagamento||null;
    o.precoAlternativo=produto.precoAlternativo!=null?produto.precoAlternativo:null;
    o.parcelas=produto.parcelas||null;
    o.percentualOff=atualSnap.percentualOff;
    o.fontePercentual=atualSnap.percentualFonte;
    o.__snapshotReconfirmado=atualSnap;
    o.mensagemPronta=motorCmp.montarMensagem(atualSnap); o.mensagemProposta=o.mensagemPronta;
    console.log('[ml-valores-exatos] reconfirmado de='+(de>por?de:0)+' por='+por);
    return o;
  }
  module.exports.__reconfirmarMlParaTeste=reconfirmar;
  module.exports.__reconfirmarHubExatoParaTeste=reconfirmarHubExato;
})();

// Saneamento OS-001C: sem camadas legadas reescrevendo mensagem/payload.
;(function () {
  const formato = require('./ofertaFormato');
  function normalizarCentral(texto, oferta) {
    const o = Object.assign({}, oferta || {});
    if (!o.titulo && o.nome) o.titulo = o.nome;
    if (o.precoOriginal != null && o.precoAntigo == null) o.precoAntigo = o.precoOriginal;
    const link = o.linkAfiliado || o.link || '';
    // Link ML nao comprova De: motor exige fonte estruturada do anuncio.
    if (/shopee/i.test(link)) { delete o.precoAntigo; delete o.precoOriginal; o.deComprovado = false; }
    return formato.formatarMensagemOferta(texto, o);
  }
  module.exports.normalizarTextoOferta = normalizarCentral;
  module.exports.limparTextoOferta = normalizarCentral;
})();
