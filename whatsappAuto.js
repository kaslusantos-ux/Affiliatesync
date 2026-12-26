const { registrarErro, mensagemQrNaoGerado } = require("./supabaseErro");
// Envio automatico em lote no WhatsApp (modelo NAO OFICIAL, via Baileys).
// Desligado por padrao. A sessao fica somente neste servidor, em .whatsapp-auto/
// (pasta ignorada pelo Git). Nunca registre senha, codigo ou QR em log/chat.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const OfertasRegras = require('./public/js/ofertas-regras.js');
const supabaseHistorico = require('./supabaseHistorico');
const loteEstado = require('./loteEstado'); const filaUsuario = require('./filaUsuario');const ofertaPreview = require('./ofertaPreview'); const linkCurto = require('./linkCurto');
const sessaoCriptografada = require('./sessaoCriptografada');
const ofertaFormato = require('./ofertaFormato');
const alertasAcesso = require('./alertasAcesso');
const ambienteHomologacao = require('./ambienteHomologacao');

const DIR = path.join(__dirname, '.whatsapp-auto');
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
let pararFila = false; let cacheGrupos = { quando: 0, grupos: [] };

function garantirDir() { fs.mkdirSync(DIR_SESSAO, { recursive: true }); }
function lerJson(arq, padrao) { try { return JSON.parse(fs.readFileSync(arq, 'utf8')); } catch (e) { return padrao; } }
function gravarJson(arq, valor) { garantirDir(); fs.writeFileSync(arq, JSON.stringify(valor, null, 2), { mode: 0o600 }); }

function configPadrao() {
  return { enabled: false, pausado: false, grupoJid:'',grupoNome:'',gruposJids:[],gruposNomes:[], intervaloSegundos: 50, limiteDiario: 30, agendamento: { ativo: false, horarios: [], fuso: 'America/Sao_Paulo', proximoLoteEm: null, ultimoLoteEm: null, ultimoResultado: null } };
}
function lerConfig() { return Object.assign(configPadrao(), lerJson(ARQ_CONFIG, {})); } function gruposDestino(cfg){const lista=Array.isArray(cfg&&cfg.gruposJids)?cfg.gruposJids.filter(function(j){return typeof j==='string'&&j.endsWith('@g.us');}):[];if(lista.length)return Array.from(new Set(lista));return cfg&&cfg.grupoJid?[cfg.grupoJid]:[];}
function lerLog() { const l = lerJson(ARQ_LOG, []); return Array.isArray(l) ? l : []; }
function registrarLog(entrada) {
  const log = lerLog();
  log.unshift(Object.assign({ em: new Date().toISOString() }, entrada));
  gravarJson(ARQ_LOG, log.slice(0, 500));
  // Etapa 2: espelha no Supabase quando configurado; sem chave, segue só local.
  supabaseHistorico.registrar({ tipo: 'whatsapp_auto_log', status: entrada && entrada.status, ofertaId: entrada && entrada.ofertaId, grupoJid: entrada && entrada.grupoJid, detalhe: entrada || {} }).catch((e) => registrarErro("histórico Supabase (whatsapp_auto_log)", e));
}
function hojeLocal() { return new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()); }
function enviadosHoje() {
  return lerLog().filter(function (e) { return e.modo === 'real' && (e.status === 'enviada' || e.status === 'enviando' || e.status === 'duvidosa') && String(e.em).slice(0, 10) === hojeLocal(); }).length;
}
function mensagemLimpa(msg) {
  const texto = String(msg || '').replace(/Vem[ ]*Descontinho[ ]*A./gi, 'Descontinhos da Babi').split('\n').map(function (l) { return l.trim(); }).filter(Boolean).join('\n\n');
  if (!/https?:\/\//i.test(texto)) return texto;
  const semLinhaFinal = texto.split('\n').filter(function (l) { return l.trim() !== LINHA_FINAL_OFERTA; }).join('\n');
  return semLinhaFinal.replace(/\n+$/, '') + '\n\n' + LINHA_FINAL_OFERTA;
}
function chaveDedupe(modo, grupoJid, oferta) {
  return crypto.createHash('sha256').update([modo, grupoJid, oferta.titulo || '', oferta.link || ''].join('|')).digest('hex');
}
function marcarDuvidosas(){const log=lerLog();let mudou=false;log.forEach(function(e){if(e.status==='enviando'){e.status='duvidosa';mudou=true;}});if(mudou)gravarJson(ARQ_LOG,log);}
marcarDuvidosas();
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
    exigirTitularidadeLink: op.exigirTitularidadeLink,
    reservar: op.reservar !== false
  });
}
function normalizarNomeGrupo(nome){return String(nome||'').replace(/\s*\(\d+\s+participantes?\)\s*$/i,'').trim();} function destinoTesteValido(statusAtual,grupos){if(!statusAtual||normalizarNomeGrupo(statusAtual.grupoNome)!=='AffiliateSync_TESTE')return false; if(!Array.isArray(grupos)||!grupos.length)return true; return grupos.some(function(grupo){return grupo&&grupo.jid&&grupo.jid===statusAtual.grupoJid&&normalizarNomeGrupo(grupo.nome)==='AffiliateSync_TESTE';});} function nomeVisivel(nome) {   return String(nome || '').replace(/\s*\(\d+\s+participantes?\)\s*$/i, '').trim(); } function destinoTesteValido(statusAtual, grupos) {   if (!statusAtual || normalizarNomeGrupo(statusAtual.grupoNome) !== 'AffiliateSync_TESTE') return false;   if (!Array.isArray(grupos) || !grupos.length) return true;   return grupos.some(function (grupo) {     return grupo && grupo.jid && grupo.jid === statusAtual.grupoJid && normalizarNomeGrupo(grupo.nome) === 'AffiliateSync_TESTE';   }); } function nomeVisivel(nome) {
  return String(nome || "").replace(/Vem[ ]*Descontinho[ ]*A./gi, "Descontinhos da Babi");
}
function textoOferta(oferta) {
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
function normalizarTextoUmLinkShopee(textoBruto, linkBruto) { const link = String(linkBruto || '').trim(); const NL = String.fromCharCode(10); let texto = String(textoBruto || ''); if (!link) return texto; let inserido = false; texto = texto.replace(/https?:\/\/[^\s]+/gi, function () { if (inserido) return ''; inserido = true; return link; }); if (!inserido) { texto = texto.includes(LINHA_FINAL_OFERTA) ? texto.replace(LINHA_FINAL_OFERTA, link + NL + NL + LINHA_FINAL_OFERTA) : (texto ? texto + NL + NL + link : link); } return texto.split(NL).filter(function (l) { return l.trim() === '' || /[\p{L}\p{N}]/u.test(l); }).map(function (l) { return l.trimEnd(); }).join(NL).replace(new RegExp(NL + '{3,}', 'g'), NL + NL).trim(); } function montarLinkPreviewHq(payload, info, urlOgOculta) { const carrier = (payload && payload.linkPreviewInfo) || {}; const texto = String((payload && payload.text) || ''); const link = carrier['matched-text'] && texto.includes(carrier['matched-text']) ? carrier['matched-text'] : ((texto.match(/https:\/\/[^\s]+/gi) || []).find(function (u) { return /(shopee|meli\.la|mercadolivre)/i.test(u); }) || ''); if (!link || !info || !info.title) return { text: texto }; return { text: texto, linkPreview: Object.assign({}, info, { 'canonical-url': urlOgOculta || info['canonical-url'] || link, 'matched-text': link, previewType: 0, jpegThumbnail: info.hqThumbnail || info.jpegThumbnail || carrier.jpegThumbnail }) }; } async function prepararPreviewHq(payload, deps) { deps = deps || {}; if (!payload || typeof payload.text !== 'string') return payload; const carrier = payload.linkPreviewInfo || {}; const ogBruta = carrier['canonical-url'] || ''; const sintetico = deps.urlPreview ? null : (ogBruta ? await linkCurto.substituirUrlTokenPorCurta({ text: ogBruta, linkPreviewInfo: carrier }, process.env.PUBLIC_BASE_URL) : null); const url = deps.urlPreview || (sintetico && sintetico.urlPreview) || ogBruta; let resultado = { text: payload.text }; if (!url) { console.log('[preview] getUrlInfo resultado=sem_url_curta'); return resultado; } const getUrlInfoFn = deps.getUrlInfo || (baileysLib && baileysLib.getUrlInfo); const sockAtual = deps.sock || sock; if (typeof getUrlInfoFn !== 'function' || !sockAtual) { console.log('[preview] getUrlInfo resultado=baileys_indisponivel'); return resultado; } try { const info = await getUrlInfoFn(url, { fetchOpts: { timeout: 8000, headers: { 'user-agent': 'facebookexternalhit/1.1' } }, logger: { debug: (obj, msg) => console.log(`[preview] baileys_debug msg=${String(msg || '').slice(0, 80)} erro=${obj && obj.err ? String(obj.err.message || obj.err).slice(0, 160) : 'nao'}`) }, uploadImage: async (...args) => { const resultadoUpload = await sockAtual.waUploadToServer(...args); console.log('[preview] upload_hq resultado=ok'); return resultadoUpload; } }); const hq = Boolean(info && info.highQualityThumbnail); const jpegBytes = info && info.jpegThumbnail ? Buffer.byteLength(info.jpegThumbnail) : 0; console.log(`[preview] getUrlInfo resultado=${info ? 'ok' : 'vazio'} titulo=${info && info.title ? 'sim' : 'nao'} descricao=${info && info.description ? 'sim' : 'nao'} imagem=${info && info.originalThumbnailUrl ? 'sim' : 'nao'} jpegThumbnailBytes=${jpegBytes} hq=${hq ? 'sim' : 'nao'}`); if (info && info.title) { resultado = montarLinkPreviewHq(payload, info, url); const lp = resultado.linkPreview || {}; const hqt = lp.highQualityThumbnail || {}; console.log('[preview] payload-final linksTexto=' + ((resultado.text.match(/https?:\/\/[^\s]+/gi) || []).length) + ' matchedNoTexto=' + (lp['matched-text'] && resultado.text.includes(lp['matched-text']) ? 'sim' : 'nao') + ' matchedShopee=' + (/shopee/i.test(lp['matched-text'] || '') ? 'sim' : 'nao') + ' canonicalOculto=' + (lp['canonical-url'] && !resultado.text.includes(lp['canonical-url']) ? 'sim' : 'nao') + ' previewType=' + (lp.previewType == null ? 'padrao0' : lp.previewType) + ' hqDirectPath=' + (hqt.directPath ? 'sim' : 'nao') + ' hqMediaKey=' + (hqt.mediaKey ? 'sim' : 'nao') + ' hqSha256=' + (hqt.fileSha256 ? 'sim' : 'nao') + ' hqEncSha256=' + (hqt.fileEncSha256 ? 'sim' : 'nao') + ' hqWidth=' + (hqt.width || 0) + ' hqHeight=' + (hqt.height || 0) + ' jpegThumbnailBytes=' + (lp.jpegThumbnail ? Buffer.byteLength(lp.jpegThumbnail) : 0)); } } catch (erro) { console.log(`[preview] getUrlInfo resultado=falhou erro=${erro && erro.message ? String(erro.message).slice(0, 160) : 'erro'}`); } return resultado; } function aplicarPreviewCompartilhado(oferta, opcoes) {
  const texto = textoOferta(oferta);
  if (!texto || texto === "[object Object]") throw new Error("Oferta sem texto da mensagem: envio bloqueado para nao mandar [object Object].");
  const rota = String((opcoes && opcoes.rota) || (opcoes && opcoes.textoPuro ? 'texto-puro' : 'whatsapp')).replace(/[^a-z0-9_-]/gi, '').slice(0, 40) || 'whatsapp'; const imagem = imagemOferta(oferta); let motivoPreview = 'link-ou-imagem-invalido'; const dados = (oferta && typeof oferta === 'object') ? oferta : {}; const link = String(dados.linkAfiliado || dados.link || dados.url || dados.offerLink || dados.affiliateLink || ((texto.match(/https:\/\/[^\s]+/gi) || []).find(function (u) { return /(shopee|meli\.la|mercadolivre)/i.test(u); }) || '')).trim(); const titulo = String(dados.titulo || dados.nome || dados.productName || dados.title || '').trim() || (texto.split(String.fromCharCode(10)).map(function (l) { return l.replace(/^[^A-Za-z0-9À-ÿ]+/, '').replace(/\*+$/, '').trim(); }).find(function (l) { return l.length >= 8 && !/https?:/i.test(l) && !/^R[^0-9]{0,2}\d/i.test(l) && !/^(loja|cupom|esta oferta|corre|aproveita|por apenas|de:|por:)/i.test(l); }) || ''); const precoBruto = dados.precoAtual || dados.preco || dados.precoPor || dados.price; const preco = (typeof precoBruto === 'number' && isFinite(precoBruto) ? 'R' + String.fromCharCode(36) + ' ' + precoBruto.toFixed(2).replace('.', ',') : String(precoBruto || '').trim()) || ((texto.match(/R[^0-9]{0,2}\d{1,3}(?:\.\d{3})*,\d{2}/) || [''])[0]); const loja = String(dados.loja || dados.mercado || dados.marketplace || dados.lojaNome || dados.store || '').trim() || ((texto.match(/Loja(?: Oficial)?:[ ]*([A-Za-z0-9À-ÿ .&-]+)/i) || [])[1] || '').trim() || (/meli\.la|mercadolivre/i.test(link) ? 'Mercado Livre' : (/shopee/i.test(link) ? 'Shopee' : '')); const urgencia = String(dados.urgencia || dados.urgency || '').trim(); let descricao = [loja, preco, urgencia].filter(Boolean).join(' - '); if (!link) motivoPreview = 'sem-link'; else if (!imagem) motivoPreview = 'sem-imagem'; else if (!titulo) motivoPreview = 'sem-titulo'; else if (!descricao) descricao = 'Oferta ' + (loja || 'Mercado Livre') + ' - toque para ver'; const urlOg = (!link || !imagem || !titulo || !descricao) ? null : ofertaPreview.montarUrlPreview('https://affiliatesync.onrender.com', { titulo, descricao, destino: link, link, imagem }); if (urlOg) { const textoFinal = normalizarTextoUmLinkShopee(texto, link); console.log('[preview-compartilhado] rota=' + rota + ' aplicado=sim motivo=ok'); return { payload: { text: textoFinal, linkPreviewInfo: { 'canonical-url': urlOg, 'matched-text': link, title: titulo, description: descricao, previewType: 0, jpegThumbnail: Buffer.isBuffer(dados.thumbnailBuffer) ? dados.thumbnailBuffer : undefined } }, preview: true, motivo: 'ok', urlOg, link, titulo, descricao }; } console.log('[preview-compartilhado] rota=' + rota + ' aplicado=nao motivo=' + motivoPreview); if (opcoes && opcoes.textoPuro) return { payload: { text: normalizarTextoUmLinkShopee(texto, link) }, preview: false, motivo: motivoPreview }; 
  const textoUmLink = normalizarTextoUmLinkShopee(texto, link); return { payload: imagem ? { image: { url: imagem }, caption: textoUmLink } : { text: textoUmLink }, preview: false, motivo: motivoPreview }; } function montarPayloadOferta(oferta, opcoes) {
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
    pausado: !!cfg.pausado,
    processando: processando,
    qr: estadoConexao === 'aguardando_qr' ? qrDataUrl : null,
    ultimoErro: ultimoErro,
    grupoJid: cfg.grupoJid, gruposJids: gruposDestino(cfg), gruposNomes: cfg.gruposNomes || [], grupoNome: nomeVisivel(normalizarNomeGrupo(cfg.grupoNome)),
    intervaloSegundos: cfg.intervaloSegundos, limiteDiario: cfg.limiteDiario,
    enviadosHoje: enviadosHoje(), contadorDiario: estadoRemoto.contadorDiario == null ? enviadosHoje() : estadoRemoto.contadorDiario, restantesHoje: Math.max(0, cfg.limiteDiario - (estadoRemoto.contadorDiario == null ? enviadosHoje() : estadoRemoto.contadorDiario)), limiteAtingido: (estadoRemoto.contadorDiario == null ? enviadosHoje() : estadoRemoto.contadorDiario) >= cfg.limiteDiario, historicoSupabase: supabaseHistorico.status(), estadoLote: estadoRemoto, sessao: sessaoInfo, alertasAcesso: alertasAcesso.central().listar(), alertaAcessoRecente: alertasAcesso.central().ultimo(), agendamento: cfg.agendamento,
    aviso: 'Modelo nao oficial: o numero conectado pode ser banido pela Meta. Use numero separado, nunca o principal sem decisao explicita.'
  };
}
async function salvarConfig(parcial) {
  const cfg = lerConfig();
  if (typeof parcial.enabled === 'boolean') cfg.enabled = parcial.enabled;
  if (typeof parcial.pausado === 'boolean') cfg.pausado = parcial.pausado;
  if (typeof parcial.grupoJid === 'string') {
    if (parcial.grupoJid && !/@g\.us$/.test(parcial.grupoJid)) throw new Error('Grupo de destino invalido: escolha um grupo da lista.');
    cfg.grupoJid = parcial.grupoJid;
  }
  if (typeof parcial.grupoNome === 'string') cfg.grupoNome = normalizarNomeGrupo(parcial.grupoNome).slice(0, 120);
  if (parcial.intervaloSegundos != null) {
    cfg.intervaloSegundos = Math.min(600, Math.max(INTERVALO_MINIMO, parseInt(parcial.intervaloSegundos, 10) || 50));
  }
  if (parcial.limiteDiario != null) {
    cfg.limiteDiario = Math.min(100, Math.max(1, parseInt(parcial.limiteDiario, 10) || 30));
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
  await salvarConfigRemota(cfg);
  if (!cfg.enabled) { pararFila = true; desconectarSocket(); }
  if (cfg.pausado) pararFila = true;
  return status();
}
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
let estadoRemoto = { fonte: "local", carregado: false, erro: null, duvidosasRecuperadas: 0, contadorDiario: null };

function repositorio() {
  const repo = loteEstado.criarRepositorioSupabase();
  return repo.configurado ? repo : null;
}

async function inicializarEstadoRemoto() {
  const repo = repositorio();
  if (!repo) { estadoRemoto = { fonte: "local", carregado: true, erro: null, duvidosasRecuperadas: 0, contadorDiario: null }; return estadoRemoto; }
  if (!promessaEstadoRemoto) {
    promessaEstadoRemoto = (async () => {
      const duvidosas = await repo.marcarDuvidosas();
      const configRemota = await repo.carregarConfig();
      if (configRemota) gravarJson(ARQ_CONFIG, Object.assign({}, configPadrao(), configRemota));
      else await repo.salvarConfig(lerConfig());
      const contador = await repo.contador(loteEstado.diaSaoPaulo());
      estadoRemoto = { fonte: "supabase", carregado: true, erro: null, duvidosasRecuperadas: duvidosas, contadorDiario: contador };
      return estadoRemoto;
    })().catch((erro) => {
      promessaEstadoRemoto = null;
      estadoRemoto = { fonte: "supabase", carregado: false, erro: mensagemQrNaoGerado("estado do lote", erro), duvidosasRecuperadas: 0, contadorDiario: null };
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
function repositorioLocal(cfg, modo, itens) {
  const porId = {};
  itens.forEach((item) => { porId[item.id] = item; });
  return {
    fonte: "local",
    async garantirItens(lista) {
      return lista.map((item) => ({ id: item.id, status: lerLog().some((r) => r.chave === item.id && (r.status === "enviada" || r.status === "enviando" || r.status === "duvidosa" || (modo !== "simulacao" && r.status === "simulada"))) ? "enviada" : "pendente" }));
    },
    async reivindicar(id) {
      if (lerLog().some((r) => r.chave === id && (r.status === "enviada" || r.status === "enviando" || r.status === "duvidosa"))) return false;
      if (modo === "real") registrarLog({ usuario: porId[id].oferta._usuario || null, titulo: porId[id].oferta.titulo, grupo: cfg.grupoNome, status: "enviando", modo, chave: id });
      return true;
    },
    async atualizarItem(id, status, detalhe) {
      registrarLog({ usuario: porId[id].oferta._usuario || null, titulo: porId[id].oferta.titulo, grupo: cfg.grupoNome, status, modo, chave: id, detalhe: detalhe || undefined });
    },
    async marcarDuvidosas() { marcarDuvidosas(); return 0; },
    async contador() { return enviadosHoje(); },
    async incrementarContador() { return enviadosHoje(); }
  };
}

function resumoFeedbackLote(e){var r=e.resultados||[];var enviadas=r.filter(function(x){return x.status==='enviada'||x.status==='simulada';}).length;var puladas=r.filter(function(x){return x.pulada;}).length;var erros=r.filter(function(x){return x.status==='erro';}).length;var restantesHoje=Math.max(0,e.limiteDiario-e.contadorDiario);var mensagem=(!enviadas&&restantesHoje===0)?'Nada foi enviado: limite diario atingido. '+e.selecionadas+' selecionada(s), limite de '+e.limiteDiario+' por dia, contador diario do servidor em '+e.contadorDiario+' e 0 restantes hoje. Nenhuma oferta foi disparada agora.':'Lote concluido: '+enviadas+' enviada(s), '+puladas+' pulada(s) e '+erros+' erro(s), de '+e.selecionadas+' selecionada(s). Limite diario: '+e.limiteDiario+'; contador diario: '+e.contadorDiario+'; restantes hoje: '+restantesHoje+'.';return{selecionadas:e.selecionadas,enviadas:enviadas,puladas:puladas,erros:erros,limiteDiario:e.limiteDiario,contadorDiario:e.contadorDiario,restantesHoje:restantesHoje,mensagem:mensagem};;}async function enviarOfertaPreview(oferta, opcoes) {   opcoes = opcoes || {};   if (!opcoes.simulacao) { ambienteHomologacao.bloquearEnvioRealSeHomologacao('enviar-manual-preview'); await require('./envioSeguro').garantirBloqueioGlobal(opcoes); }   if (!opcoes.simulacao && ambienteHomologacao.ehOfertaSimulada(oferta)) throw ambienteHomologacao.erroEnvioRealBloqueado('oferta-simulada');   if (opcoes.simulacao) { var payloadSim = montarPayloadOferta(Object.assign({}, oferta || {}), { textoPuro: true }); return { ok: true, simulada: true, preview: false, grupoJid: null, grupoNome: '[SIMULAÇÃO] nenhum grupo', texto: payloadSim.text || payloadSim.caption || '' }; }   if (processando) throw new Error('Ja existe um envio em andamento. Aguarde concluir.');   if (estadoConexao !== 'conectado' || !sock) throw new Error('WhatsApp desconectado: reconecte antes de enviar a oferta.');   var grupoJid = String(opcoes.grupoJid || '').trim();   var grupoNome = String(opcoes.grupoNome || '').trim();   if (!grupoJid.endsWith('@g.us') || !grupoNome) throw new Error('Destino explicito nao informado para o envio manual.');   var grupos = await listarGrupos();   var grupo = grupos.find(function (g) { return g.jid === grupoJid; });   if (!grupo) throw new Error('Grupo de destino nao encontrado na lista atual do WhatsApp.');   if (normalizarNomeGrupo(grupo.nome) !== normalizarNomeGrupo(grupoNome)) throw new Error('Destino divergente: confira o grupo selecionado antes de enviar.');   var ofertaEnvio = Object.assign({}, oferta || {});   if (!ofertaEnvio.thumbnailBuffer && ofertaEnvio.imagem) {     try {       var thumbUrl = String(ofertaEnvio.imagem).replace(/_tn\.(jpg|jpeg|png|webp)$/i, '.$1');       var thumbResp = await fetch(thumbUrl);       if (thumbResp.ok) {         var thumbBuf = Buffer.from(await thumbResp.arrayBuffer());         if (thumbBuf.length > 500) ofertaEnvio.thumbnailBuffer = thumbBuf;       }     } catch (e) {}   }   var verificadorPreview = opcoes.verificarOferta || verificarOferta;
   if (!opcoes.simulacao) { var autorizacao = await autorizarEnvioOferta(ofertaEnvio, { usuario: ofertaEnvio._usuario || ofertaEnvio.usuario, destinoJid: grupoJid, destinosValidos: gruposDestino(lerConfig()), verificarOferta: verificadorPreview, comprovarLink: opcoes.comprovarLink, registroLink: opcoes.registroLink }); if (!autorizacao.ok) { var erroAut = new Error(autorizacao.motivo || 'Envio nao autorizado.'); erroAut.codigo = autorizacao.codigo; throw erroAut; } ofertaEnvio.etapaOferta = 'reconfirmada'; }
   var payload = await prepararPreviewHq(montarPayloadOferta(ofertaEnvio, { textoPuro: true })); if (!opcoes.simulacao && ofertaEnvio.mensagemAprovada && (payload.text || payload.caption) !== ofertaEnvio.mensagemAprovada) throw new Error('Payload final diverge da mensagem aprovada; envio bloqueado.');   if (!payload || !payload.linkPreview) throw new Error('Preview clicavel nao foi gerado; envio bloqueado para nao mandar a foto antiga.');   processando = true;   try {     var resultado = await sock.sendMessage(grupoJid, payload);     registrarLog({ modo: 'real', usuario: ofertaEnvio._usuario || null, ofertaId: ofertaEnvio.id || null, titulo: ofertaEnvio.titulo || '', grupoJid: grupoJid, grupoNome: grupo.nome, status: 'enviada', rota: opcoes.rota || 'manual-preview', link: ofertaEnvio.linkAfiliado || ofertaEnvio.link || '' });     return { ok: true, preview: true, grupoJid: grupoJid, grupoNome: grupo.nome, mensagemId: resultado && resultado.key ? resultado.key.id : null };   } finally { processando = false; } } async function enviarLote(ofertas, opcoes) { const cfg = lerConfig(); const simulacao = Boolean(opcoes && opcoes.simulacao); opcoes = Object.assign({}, opcoes || {}, { rota: (opcoes && opcoes.rota) || 'lote-automatico' }); opcoes = Object.assign({}, opcoes || {}, { rota: (opcoes && opcoes.rota) || 'lote-automatico' });
  
  const modo = simulacao ? "simulacao" : "real";
  if (!simulacao) { ambienteHomologacao.bloquearEnvioRealSeHomologacao('enviar-lote'); await require('./envioSeguro').garantirBloqueioGlobal(opcoes || {}); }
  if (!simulacao && (ofertas || []).some((o) => ambienteHomologacao.ehOfertaSimulada(o && o.oferta ? o.oferta : o))) throw ambienteHomologacao.erroEnvioRealBloqueado('oferta-simulada');
  if (processando) throw new Error("Ja existe um lote em andamento.");
  if (!simulacao) {
    if (process.env.WHATSAPP_AUTO_REAL_LIBERADO !== "1") throw new Error("Envio real bloqueado nesta etapa. Use a simulacao.");
    if (!cfg.enabled) throw new Error("Envio automatico desativado.");
    if (cfg.pausado && !(opcoes && opcoes.ignorarPausa)) throw new Error("Envio automatico pausado.");
    if (estadoConexao !== "conectado" || !sock) throw new Error("WhatsApp nao conectado.");
    if (!gruposDestino(cfg).length) throw new Error("Grupo de destino nao selecionado.");
  }
  await inicializarEstadoRemoto();
  if (repositorio() && !estadoRemoto.carregado) throw new Error("Estado do lote no Supabase indisponivel: " + estadoRemoto.erro);
  processando = true;
  pararFila = false;
  try {
    const usuarioLote = filaUsuario.normalizarUsuario(opcoes && opcoes.usuario) || filaUsuario.USUARIO_LEGADO; const itens = (ofertas || []).map((oferta) => ({ id: chaveDedupe(modo, cfg.grupoJid, oferta), oferta: Object.assign({}, oferta, { _usuario: usuarioLote, _loteId: usuarioLote + ':' + new Date().toISOString().slice(0, 16) }) }));
    const repo = repositorio() || repositorioLocal(cfg, modo, itens);
    const saida = await loteEstado.processarLote({
      itens, repositorio: repo, simulacao,
      limiteDiario: cfg.limiteDiario,
      intervaloMs: (cfg.intervaloSegundos || 0) * 1000,
      aguardar: esperar,
      deveParar: () => !simulacao && (pararFila || (!(opcoes && opcoes.ignorarPausa) && lerConfig().pausado)),
      antesDeEnviar: async (item) => {
        // OS-001A: resultado estruturado, ok===true; sem verificador nao envia real.
        if (ambienteHomologacao.ehOfertaSimulada(item.oferta)) return Number(item.oferta.preco) > 0 ? true : { ok: false, codigo: 'simulacao_sem_preco', motivo: '[SIMULAÇÃO] oferta sem preço confirmado; pulada sem interromper o lote.' };
        if (simulacao && opcoes && opcoes.pularVerificacaoPreco) return true;
        const verificador = (opcoes && opcoes.verificarOferta) || verificarOferta;
        if (simulacao) {
          if (!verificador) return true;
          try { const r = await verificador(item.oferta); return r === true ? true : (r && typeof r === 'object' ? r : { ok: false, codigo: 'verificacao_invalida', motivo: 'Reconfirmação de preço sem resultado válido; oferta não enviada.' }); }
          catch (e) { return { ok: false, codigo: 'verificacao_falhou', motivo: 'Reconfirmação de preço falhou; oferta não enviada.' }; }
        }
        // Real: camada obrigatoria, reconfirmando cada oferta
        // imediatamente antes do disparo (mudanca durante o lote bloqueia).
        const destinos = gruposDestino(cfg);
        const autorizacao = await autorizarEnvioOferta(item.oferta, {
          usuario: usuarioLote, destinoJid: destinos[0], destinosValidos: destinos,
          verificarOferta: verificador, comprovarLink: opcoes && opcoes.comprovarLink,
          registroLink: opcoes && opcoes.registroLink, buscarMl: opcoes && opcoes.buscarMl
        });
        if (!autorizacao.ok) return { ok: false, codigo: autorizacao.codigo, motivo: autorizacao.motivo, novaVersaoSomentePor: autorizacao.novaVersaoSomentePor || null };
        item.oferta.etapaOferta = 'reconfirmada'; item._autorizacao = autorizacao; item._usuarioLote = usuarioLote; item._opcoesLote = opcoes;
        return { ok: true, codigo: 'autorizado_envio_seguro' };
      },
      enviar: async (item) => {
        if (item.oferta && typeof item.oferta === 'object' && !Buffer.isBuffer(item.oferta.thumbnailBuffer)) { const imagem = imagemOferta(item.oferta); if (imagem) { try { let resposta = await fetch(imagem.includes('susercontent.com') && !imagem.endsWith('_tn') && !imagem.includes('?') ? imagem + '_tn' : imagem); if (!resposta.ok && imagem.includes('susercontent.com')) resposta = await fetch(imagem); if (resposta.ok) item.oferta.thumbnailBuffer = Buffer.from(await resposta.arrayBuffer()); } catch (e) { console.error('[WhatsApp auto] thumbnail preview:', e && e.message); } } } let payload = montarPayloadOferta(item.oferta, { textoPuro: Boolean(opcoes && opcoes.textoPuro) });
        if (simulacao) { payload = await prepararPreviewHq(payload); return payload; }
        if (pararFila || (!(opcoes && opcoes.ignorarPausa) && lerConfig().pausado)) { const erroPausa = new Error("Envio pausado antes de enviar esta oferta."); erroPausa.codigo = "PAUSADO_ANTES_DO_ENVIO"; throw erroPausa; }
        payload = await prepararPreviewHq(payload); if (item.oferta.mensagemAprovada && (payload.text || payload.caption) !== item.oferta.mensagemAprovada) throw new Error('Payload final diverge da mensagem aprovada; envio bloqueado.'); const destinos = gruposDestino(cfg); if (!destinos.length) throw new Error('Destino nao identificado; envio bloqueado.'); let enviadosDestino = 0; let ultimoErroDestino = null; for (let iDestino = 0; iDestino < destinos.length; iDestino++) { if (iDestino > 0) { if (pararFila || (!(opcoes && opcoes.ignorarPausa) && lerConfig().pausado)) break; await esperar((cfg.intervaloSegundos || 0) * 1000); } try { await require('./envioSeguro').garantirBloqueioGlobal(opcoes || {}); let autDestino = item._autorizacao; if (iDestino > 0 || !autDestino) { autDestino = await autorizarEnvioOferta(item.oferta, { usuario: item._usuarioLote, destinoJid: destinos[iDestino], destinosValidos: destinos, verificarOferta: (opcoes && opcoes.verificarOferta) || verificarOferta, comprovarLink: opcoes && opcoes.comprovarLink, registroLink: opcoes && opcoes.registroLink, buscarMl: opcoes && opcoes.buscarMl }); if (!autDestino.ok) { const eAut = new Error(autDestino.motivo || 'Envio nao autorizado para este destino.'); eAut.codigo = autDestino.codigo; throw eAut; } } await sock.sendMessage(destinos[iDestino], payload); enviadosDestino++; if (autDestino && autDestino.chaveIdempotencia) await require('./envioSeguro').finalizarReserva(autDestino.chaveIdempotencia, 'enviada', {}).catch(() => {}); } catch (eDestino) { ultimoErroDestino = eDestino; } } if (!enviadosDestino && ultimoErroDestino) throw ultimoErroDestino;
        return payload;
      },
      registrar: async (item, statusFinal) => {
        registrarLog({ usuario: item.oferta._usuario || null, modo, status: statusFinal, titulo: item.oferta.titulo, grupoNome: nomeVisivel(normalizarNomeGrupo(cfg.grupoNome)), grupoJid: cfg.grupoJid, chave: item.id });
      }
    });
    estadoRemoto.contadorDiario = saida.contadorDiario; const resumo = resumoFeedbackLote({ selecionadas: itens.length, limiteDiario: cfg.limiteDiario, contadorDiario: saida.contadorDiario, resultados: saida.resultados });
    const titulos = {};
    itens.forEach((item) => { titulos[item.id] = item.oferta.titulo; });
    let filaAposEnvio = null; if (!simulacao) { try { filaAposEnvio = await filaUsuario.removerEnviadas(usuarioLote, saida.resultados.map((r) => ({ titulo: titulos[r.id], estado: r.status }))); } catch (e) { filaAposEnvio = null; } } return { ok: true, usuario: usuarioLote, filaRestante: filaAposEnvio ? filaAposEnvio.fila : null, removidasDaFila: filaAposEnvio ? filaAposEnvio.removidas : [], modo, fonteEstado: repo.fonte, contadorDiario: saida.contadorDiario, resumo, mensagem: resumo.mensagem,
      resultados: saida.resultados.map((r) => ({ titulo: titulos[r.id],
        status: r.pulada ? (r.motivo === "preco_nao_confirmado" ? "preco_nao_confirmado" : (String(r.motivo || "").indexOf("limite") === 0 ? "limite_diario" : "duplicada")) : r.status,
        motivo: r.motivo || undefined, motivoDetalhe: r.motivoDetalhe || undefined, pulada: Boolean(r.pulada), payload: r.payload ? { text: r.payload.text, linkPreview: r.payload.linkPreview ? Object.assign({}, r.payload.linkPreview, { jpegThumbnail: Boolean(r.payload.linkPreview.jpegThumbnail) }) : null } : null })) };
  } finally { processando = false; }
}

async function enviarLoteGrupos() { return { enviado: false, bloqueado: true, motivo: OfertasRegras.MOTIVO_BLOQUEIO }; }
async function pausar(){return salvarConfig({pausado:true});}
async function retomar(){return salvarConfig({pausado:false});}
module.exports = { gruposDestino, pausar, retomar, resumoFeedbackLote,
  planejarDisparoGrupos: OfertasRegras.planejarDisparoGrupos,
  prepararModoAutomatico: OfertasRegras.prepararModoAutomatico,
  validarAntesDoEnvio: OfertasRegras.validarAntesDoEnvio,
  enviarLoteGrupos, definirVerificador, status, montarPayloadOferta, aplicarPreviewCompartilhado, montarLinkPreviewHq, prepararPreviewHq, normalizarTextoUmLinkShopee, normalizarNomeGrupo, destinoTesteValido, LINHA_FINAL_OFERTA, mensagemLimpa, nomeVisivel, salvarConfig, conectar, desconectar, listarGrupos, enviarLote, enviarOfertaPreview, inicializarEstadoRemoto, log: function () { return lerLog().slice(0, 50); } };

/* Lucas 20261221: preview ML (meli.la) clicavel com foto grande igual Shopee; logs seguros sem URL/token. */
function aplicarPreviewCompartilhadoLucas1(payload, dados, baseUrl) { try { dados = dados || {}; payload = payload || {}; var texto = String(payload.text || dados.texto || dados.mensagem || ''); var link = dados.linkAfiliado || dados.link || dados.url || dados.linkOferta || ((texto.match(/https?:\/\/[^\s]+/g) || []).find(function(u){return /meli\.la|mercadolivre|shopee/i.test(u);}) || ''); link = String(link || '').replace(/[),.]+$/, ''); if (!link) { payload.__previewMotivo = 'sem-link'; return payload; } var imagem = dados.imagem || dados.foto || dados.imageUrl || dados.imagemUrl || dados.fotoUrl || dados.picture || dados.thumbnailUrl || dados.thumbnail || dados.image || ''; imagem = String(imagem || ''); if (imagem.indexOf('/api/imagem') >= 0) { try { imagem = new URL(imagem, 'https://affiliatesync.onrender.com').searchParams.get('url') || imagem; } catch (e) {} } if (/mlstatic\.com/i.test(imagem)) imagem = imagem.replace(/\.webp(\?|$)/i, '.jpg$1'); var titulo = String(dados.titulo || dados.nome || dados.title || dados.produto || 'Oferta').slice(0, 180); var preco = dados.precoAtual || dados.preco || dados.precoFinal || dados.valor || dados.price || ''; var loja = /meli\.la|mercadolivre/i.test(link) ? 'Mercado Livre' : (dados.loja || 'Shopee'); var descricao = preco ? (String(preco).indexOf('R$') >= 0 ? String(preco) : 'R$ ' + preco) + ' na ' + loja : 'Oferta ' + loja + ' - toque para ver'; if (dados.cupom) descricao += ' | Cupom: ' + dados.cupom; if (baseUrl && typeof baseUrl === 'object') baseUrl = baseUrl.baseUrl || baseUrl.base || ''; var base = baseUrl && /^https:\/\//i.test(String(baseUrl)) && !/localhost|127\.0\.0\.1/i.test(String(baseUrl)) ? String(baseUrl) : 'https://affiliatesync.onrender.com'; var urlOg = ofertaPreview.montarUrlPreview(base, { titulo: titulo, descricao: descricao, link: link, imagem: imagem }); if (!urlOg) { payload.__previewMotivo = 'sem-url-og'; console.log('[preview] loja=' + loja + ' imagem=' + (imagem ? 'sim' : 'nao') + ' motivo=sem-url-og'); return payload; } try { payload.text = normalizarTextoUmLinkShopee(texto, link); } catch (e) { payload.text = texto.indexOf(link) >= 0 ? texto : (texto + '\n' + link).trim(); } payload.linkPreviewInfo = { 'canonical-url': urlOg, 'matched-text': link, title: titulo, description: descricao }; payload.__previewDados = { link: link, titulo: titulo, descricao: descricao, imagem: imagem, urlOg: urlOg, loja: loja }; payload.__previewMotivo = 'ok'; console.log('[preview] loja=' + loja + ' imagem=' + (imagem ? 'sim' : 'nao') + ' titulo=sim'); return payload; } catch (e) { console.log('[preview] erro seguro'); payload.__previewMotivo = 'erro'; return payload; } }
function montarLinkPreviewHqLucas1(texto, info, link, urlOg) { info = info || {}; if (!link) return { text: texto }; var titulo = info.title || info.titulo || 'Oferta'; var descricao = info.description || info.descricao || ''; var preview = { 'canonical-url': urlOg || link, 'matched-text': link, title: titulo, description: descricao }; if (info.jpegThumbnail) preview.jpegThumbnail = info.jpegThumbnail; if (info.highQualityThumbnail) preview.highQualityThumbnail = info.highQualityThumbnail; if (info.originalThumbnailUrl || info.thumbnailUrl) preview.originalThumbnailUrl = info.originalThumbnailUrl || info.thumbnailUrl; console.log('[preview] clicavel=sim foto=' + (preview.originalThumbnailUrl || preview.jpegThumbnail ? 'sim' : 'og')); return { text: texto, linkPreviewInfo: preview }; }

/* Correcao de assinatura (Lucas 20261221): mesmo contrato original, com fallback ML. */
function aplicarPreviewCompartilhadoLucas2(texto, oferta, opcoes) { oferta = oferta || {}; opcoes = opcoes || {}; texto = String(texto || ''); var link = linkOferta(oferta); var imagem = imagemOferta(oferta) || oferta.imagemUrl || oferta.fotoUrl || oferta.picture || oferta.thumbnailUrl || ''; imagem = String(imagem || ''); if (imagem.indexOf('/api/imagem') >= 0) { try { imagem = new URL(imagem, 'https://affiliatesync.onrender.com').searchParams.get('url') || imagem; } catch (e) {} } if (/mlstatic\.com/i.test(imagem)) imagem = imagem.replace(/\.webp(\?|$)/i, '.jpg$1'); var titulo = String(oferta.titulo || oferta.nome || oferta.title || oferta.produto || '').trim(); var preco = oferta.precoAtual || oferta.preco || oferta.precoFinal || oferta.valor || oferta.price || ''; var loja = /meli\.la|mercadolivre/i.test(link) ? 'Mercado Livre' : (oferta.loja || 'Shopee'); var descricao = [preco ? ((String(preco).indexOf('R$') >= 0 ? String(preco) : 'R$ ' + preco) + ' na ' + loja) : '', oferta.cupom ? 'Cupom: ' + oferta.cupom : ''].filter(Boolean).join(' | ') || ('Oferta ' + loja + ' - toque para ver'); if (!link) return { payload: { text: texto }, preview: false, motivo: 'sem-link' }; if (!titulo) return { payload: { text: texto }, preview: false, motivo: 'sem-titulo' }; var base = opcoes.baseUrl || opcoes.base || ''; if (!/^https:\/\//i.test(String(base)) || /localhost|127\.0\.0\.1/i.test(String(base))) base = 'https://affiliatesync.onrender.com'; var urlOg = ofertaPreview.montarUrlPreview(base, { titulo: titulo, descricao: descricao, link: link, imagem: imagem }); if (!urlOg) return { payload: { text: texto }, preview: false, motivo: 'sem-url-og' }; var textoFinal; try { textoFinal = normalizarTextoUmLinkShopee(texto, oferta, opcoes); } catch (e) { textoFinal = texto; } console.log('[preview] loja=' + loja + ' imagem=' + (imagem ? 'sim' : 'nao') + ' titulo=sim'); return { payload: { text: textoFinal, linkPreviewInfo: { 'canonical-url': urlOg, 'matched-text': link, title: titulo, description: descricao } }, preview: true, motivo: 'ok', urlOg: urlOg, imagem: imagem, titulo: titulo, descricao: descricao, loja: loja }; }
function montarLinkPreviewHqLucas2(payload, info, urlOgOculta) { payload = payload || {}; info = info || {}; var carrier = payload.linkPreviewInfo || {}; var link = carrier['matched-text']; if (!link) return { text: payload.text }; var titulo = info.title || carrier.title || 'Oferta'; var descricao = info.description || carrier.description || ''; var preview = Object.assign({}, info, { 'canonical-url': urlOgOculta || carrier['canonical-url'] || link, 'matched-text': link, title: titulo, description: descricao, previewType: 0 }); if (info.jpegThumbnail) preview.jpegThumbnail = info.jpegThumbnail; console.log('[preview] clicavel=sim foto=' + (preview.jpegThumbnail || preview.highQualityThumbnail ? 'sim' : 'og')); return { text: payload.text, linkPreview: preview }; }

/* Versao final exportada, autossuficiente, mesmo contrato original (Lucas 20261221). */
function aplicarPreviewCompartilhadoLucas3(oferta, opcoes) { oferta = oferta || {}; opcoes = opcoes || {}; var dados = oferta.dados && typeof oferta.dados === 'object' ? oferta.dados : oferta; var texto = String(oferta.texto || oferta.mensagem || dados.texto || ''); var link = String(dados.linkAfiliado || dados.link || dados.url || oferta.linkAfiliado || oferta.link || '').replace(/[),.]+$/, ''); var imagem = String(dados.imagem || dados.foto || dados.imageUrl || dados.imagemUrl || dados.fotoUrl || dados.picture || dados.thumbnailUrl || dados.thumbnail || dados.image || ''); if (imagem.indexOf('/api/imagem') >= 0) { try { imagem = new URL(imagem, 'https://affiliatesync.onrender.com').searchParams.get('url') || imagem; } catch (e) {} } if (/mlstatic\.com/i.test(imagem)) imagem = imagem.replace(/\.webp(\?|$)/i, '.jpg$1'); var titulo = String(dados.titulo || dados.nome || dados.title || dados.produto || '').trim(); var preco = dados.precoAtual || dados.preco || dados.precoFinal || dados.valor || dados.price || ''; var loja = dados.loja || (/meli\.la|mercadolivre/i.test(link) ? 'Mercado Livre' : (/shopee/i.test(link) ? 'Shopee' : '')); var descricao = [loja, preco ? (String(preco).indexOf('R$') >= 0 ? String(preco) : 'R$ ' + preco) : '', dados.urgencia || ''].filter(Boolean).join(' | ') || ('Oferta ' + (loja || 'Mercado Livre') + ' - toque para ver'); var motivoPreview = ''; if (!link) motivoPreview = 'sem-link'; else if (!imagem) motivoPreview = 'sem-imagem'; else if (!titulo) motivoPreview = 'sem-titulo'; if (motivoPreview) return { payload: { text: texto }, preview: false, motivo: motivoPreview }; var base = opcoes.baseUrl || opcoes.base || ''; if (!/^https:\/\//i.test(String(base)) || /localhost|127\.0\.0\.1/i.test(String(base))) base = 'https://affiliatesync.onrender.com'; var urlOg = ofertaPreview.montarUrlPreview(base, { titulo: titulo, descricao: descricao, link: link, imagem: imagem }); if (!urlOg) return { payload: { text: texto }, preview: false, motivo: 'sem-url-og' }; var textoFinal = texto.indexOf(link) >= 0 ? texto : (texto + '\n' + link).trim(); console.log('[preview] loja=' + (loja || 'sem-loja') + ' imagem=sim titulo=sim'); return { payload: { text: textoFinal, linkPreviewInfo: { 'canonical-url': urlOg, 'matched-text': link, title: titulo, description: descricao } }, preview: true, motivo: 'ok', urlOg: urlOg, imagem: imagem, titulo: titulo, descricao: descricao, loja: loja }; }


// URGENTE_ML_ENVIO_20261221
;(function(){
  const ehMeli=u=>/^https?:\/\/(www\.)?meli\.la\//i.test(String(u||''));
  const ehMl=u=>/mercadolivre|mercadolibre|meli\.la|matt_|\/social\//i.test(String(u||''));
  function numero(v){if(typeof v==='number')return v;const s=String(v||'').replace(/[^0-9,.-]/g,'');if(!s)return 0;return Number(s.includes(',')?s.replace(/\./g,'').replace(',','.'):s)||0;}
  function brl(v){return 'R$ '+numero(v).toFixed(2).replace('.',',');}
  function campos(o={}){return [o.linkAfiliado,o.link,o.url,o.urlOriginal,o.mensagemPreview,Array.isArray(o.texto)?o.texto.join(' '):o.texto,o.mensagem,o.marketplace,o.loja].filter(Boolean).join(' ');}
  function meliDe(o={}){const m=campos(o).match(/https?:\/\/(?:www\.)?meli\.la\/[^\s"'<>]+/i);return m?m[0]:'';}
  function validar(o={}){if(o&&(o.simuladaHomologacao===true||o.origem==='simulacao-homologacao'))return;if(ehMl(campos(o))&&!meliDe(o))throw new Error('Envio bloqueado: link meli.la da Bárbara não foi gerado. Não será enviado link longo do Mercado Livre.');}
  function normalizar(texto,o={}){if(!o||(!o.link&&!o.linkAfiliado&&!o.preco&&!o.titulo&&!o.nome))return String(texto||'');
    let t=String(texto||'');
    const meli=meliDe(o);
    if(meli)t=t.replace(/https?:\/\/[^\s"'<>]*(?:mercadolivre|mercadolibre|matt_|\/social\/)[^\s"'<>]*/gi,meli);
    let linhas=t.split(/\r?\n/).filter(l=>!/%/.test(l)&&!/desconto/i.test(l));
    linhas=linhas.filter(l=>!/^\s*(de|por apenas|por)\s+R\$/i.test(l)&&!/esta oferta pode acabar/i.test(l)&&!/^\s*(💰\s*)?R\$\s*[0-9.,]+\s*$/i.test(l));
    const preco=numero(o.preco??o.price??o.precoPromocional);
    const original=numero(o.precoOriginal??o.precoDe??o.precoAntigo??o.originalPrice??o.priceOriginal??o.preco_original);
    const bloco=[];
    if(original>preco&&preco>0){bloco.push('De '+brl(original));bloco.push('Por apenas '+brl(preco));}
    else if(preco>0)bloco.push('Por apenas '+brl(preco));
    if(bloco.length){let idx=linhas.findIndex(l=>/https?:\/\//i.test(l));if(idx<0)idx=linhas.length;linhas.splice(idx,0,...bloco);}
    linhas.push('_Esta oferta pode acabar a qualquer momento!_');
    return linhas.filter((l,i,a)=>l.trim()||a[i-1]?.trim()).join('\n').trim();
  }
  if(typeof aplicarPreviewCompartilhado==='function'){
    const original=aplicarPreviewCompartilhado;
    aplicarPreviewCompartilhado=function(oferta,opcoes){validar(oferta);const r=original(oferta,opcoes);if(r&&typeof r==='object'){for(const k of ['texto','text','mensagem','caption'])if(typeof r[k]==='string')r[k]=normalizar(r[k],oferta);}return r;};
    if(module.exports)module.exports.aplicarPreviewCompartilhado=aplicarPreviewCompartilhado;
  }
  if(typeof montarPayloadOferta==='function'){
    const original=montarPayloadOferta;
    montarPayloadOferta=function(oferta,opcoes){validar(oferta);const p=original(oferta,opcoes);if(p&&typeof p.text==='string')p.text=normalizar(p.text,oferta);if(p&&typeof p.caption==='string')p.caption=normalizar(p.caption,oferta);return p;};
    if(module.exports)module.exports.montarPayloadOferta=montarPayloadOferta;
  }
  if(typeof enviarOfertaPreview==='function'){
    const original=enviarOfertaPreview;
    enviarOfertaPreview=async function(sock,destinoEnvio,oferta,opcoes){validar(oferta);return original(sock,destinoEnvio,oferta,opcoes);};
    if(module.exports)module.exports.enviarOfertaPreview=enviarOfertaPreview;
  }
})();


// FIX_ML_APP_20261222 normalizar sem repetir Por/link, De real, urgencia final
function normalizarTextoOferta(texto,oferta){const o=oferta||{};const brl=v=>'R$ '+Number(v||0).toFixed(2).replace('.',',');const preco=Number(o.preco||o.price||0);const orig=Number(o.precoOriginal||o.precoAntigo||o.original_price||0);const links=[o.linkAfiliado,o.link,o.url].filter(Boolean);const link=links.find(u=>/meli\.la\//i.test(String(u)))||links[0]||'';const titulo=String(o.nome||o.titulo||'').trim()||String(texto||'').split(/\n/).map(s=>s.replace(/[*_🔥]/g,'').trim()).find(Boolean)||'';const l=[];if(titulo)l.push('🔥 '+titulo);if(orig>preco&&preco>0)l.push('De ~'+brl(orig)+'~');if(preco>0)l.push('Por apenas *'+brl(preco)+'*');if(link)l.push('👉 '+link);l.push('⚠️ URGENTE: Esta oferta pode acabar a qualquer momento, garanta já antes que acabe!');return l.join('\n\n');}
if(typeof module!=='undefined'&&module.exports)module.exports.normalizarTextoOferta=normalizarTextoOferta;

;(function(){try{if(typeof aplicarPreviewCompartilhado==='function'){const o=aplicarPreviewCompartilhado;aplicarPreviewCompartilhado=function(oferta,op){const r=o(oferta,op);const alvo=r&&typeof r==='object'?r:oferta;const txt=(alvo&&(alvo.mensagemPreview||alvo.texto||alvo.caption))||'';if(alvo&&txt){const n=normalizarTextoOferta(txt,oferta);if('mensagemPreview' in alvo)alvo.mensagemPreview=n;if('texto' in alvo)alvo.texto=n;if('caption' in alvo)alvo.caption=n;}return r;};module.exports.aplicarPreviewCompartilhado=aplicarPreviewCompartilhado;}}catch(e){}})();

;(function(){const o=normalizarTextoOferta;normalizarTextoOferta=function(t,of){return o(t,of).replace(/De ~([^~]+)~/,'De $1');};module.exports.normalizarTextoOferta=normalizarTextoOferta;})();

;(function(){const o=normalizarTextoOferta;normalizarTextoOferta=function(t,of){return o(t,of).replace(/Por apenas \*(R\$ [^*]+)\*/,'Por apenas $1');};module.exports.normalizarTextoOferta=normalizarTextoOferta;})();

;(function(){const o=normalizarTextoOferta;normalizarTextoOferta=function(t,of){return o(t,of).replace(/⚠️ URGENTE:[^\n]+$/,'_Esta oferta pode acabar a qualquer momento!_');};module.exports.normalizarTextoOferta=normalizarTextoOferta;})();

;(function(){try{const o=module.exports.enviarLote;if(typeof o==='function'){module.exports.enviarLote=async function(ofertas,op){const lista=Array.isArray(ofertas)?ofertas:(ofertas&&Array.isArray(ofertas.ofertas)?ofertas.ofertas:[]);if(!lista.length){const st=typeof status==='function'?status():{};const cfg=st.config||{};const destino=st.grupoNome||cfg.grupoNome||(st.gruposNomes&&st.gruposNomes[0])||(cfg.gruposNomes&&cfg.gruposNomes[0])||'';return{ok:false,erro:'Nenhuma oferta selecionada para o lote.',destino:destino||'destino nao configurado',conectado:!!st.conectado,total:0,pendentes:0,enviadas:0,restantes:0,status:st};}return o(ofertas,op);};}}catch(e){}})();

// FIX_POR_REPETIDO_20261222 Shopee/ML todas rotas: remove 1a linha Por repetida
;(function(){const brl=v=>'R$ '+Number(v||0).toFixed(2).replace('.',',');const num=s=>{const m=String(s||'').match(/R\$\s*([0-9.]+,[0-9]{2})/);return m?Number(m[1].replace(/\./g,'').replace(',','.')):0;};function limpar(textoBase,oferta){const o=Object.assign({},oferta||{});const linhas=String(textoBase||'').split(/\r?\n/).map(s=>s.trim()).filter(Boolean);if(!o.nome&&!o.titulo){const t=linhas.find(l=>!/^(de|por|👉|https?:|_|⚠️)/i.test(l.replace(/[🔥*_]/g,'').trim()));if(t)o.nome=t.replace(/[🔥*_]/g,'').trim();}if(!Number(o.preco||o.price)){const p=linhas.filter(l=>/por apenas/i.test(l)).map(num).filter(Boolean);if(p.length)o.preco=p[p.length-1];}if(!Number(o.precoOriginal||o.precoAntigo)){const d=linhas.filter(l=>/^de\b/i.test(l.replace(/[*_~]/g,'').trim())).map(num).filter(Boolean);if(d.length)o.precoOriginal=Math.max(...d);}if(!o.linkAfiliado&&!o.link){const u=String(textoBase||'').match(/https?:\/\/[^\s]+/);if(u)o.linkAfiliado=u[0];}const preco=Number(o.preco||o.price||0);const orig=Number(o.precoOriginal||o.precoAntigo||o.original_price||0);const link=[o.linkAfiliado,o.link,o.url].filter(Boolean).find(u=>/meli\.la\//i.test(String(u)))||o.linkAfiliado||o.link||o.url||'';const l=[];const titulo=o.nome||o.titulo;if(titulo)l.push('🔥 '+String(titulo).replace(/^[🔥*_\s]+/,'').replace(/[*_]+$/,''));if(orig>preco&&preco>0)l.push('De '+brl(orig));if(preco>0)l.push('Por apenas '+brl(preco));if(link)l.push('👉 '+link);l.push('_Esta oferta pode acabar a qualquer momento!_');return l.join('\n\n');}
normalizarTextoOferta=limpar;module.exports.normalizarTextoOferta=limpar;module.exports.limparTextoOferta=limpar;
try{if(typeof texto==='function'){const _t=texto;texto=function(oferta){return limpar(_t(oferta),oferta);};}}catch(e){}
try{if(typeof montarPayloadOferta==='function'){const _m=montarPayloadOferta;montarPayloadOferta=function(oferta,op){const r=_m(oferta,op);if(r&&typeof r==='object'){const base=r.texto||r.caption||r.mensagemPreview||'';if(base){const n=limpar(base,oferta);if('texto' in r)r.texto=n;if('caption' in r)r.caption=n;if('mensagemPreview' in r)r.mensagemPreview=n;}}return r;};module.exports.montarPayloadOferta=montarPayloadOferta;}}catch(e){}
const preparar=o=>{if(o&&typeof o==='object'){const base=o.mensagemPronta||o.mensagemPreview||o.texto||o.caption||'';if(base){const n=limpar(base,o);o.mensagemPronta=n;o.mensagemPreview=n;if('texto' in o)o.texto=n;if('caption' in o)o.caption=n;}}return o;};
['enviarOfertaPreview','enviarOferta','enviarIndividual'].forEach(nome=>{const o=module.exports[nome];if(typeof o==='function')module.exports[nome]=function(oferta,...rest){return o(preparar(oferta),...rest);};});
const _lote=module.exports.enviarLote;if(typeof _lote==='function'){module.exports.enviarLote=function(ofertas,...rest){const lista=Array.isArray(ofertas)?ofertas.map(preparar):(ofertas&&Array.isArray(ofertas.ofertas)?Object.assign({},ofertas,{ofertas:ofertas.ofertas.map(preparar)}):ofertas);return _lote(lista,...rest);};}
})();

;(function(){['enviarOfertaPreview','enviarOferta','enviarIndividual'].forEach(nome=>{const o=module.exports[nome];if(typeof o==='function'&&!o._porLimpo){const w=function(...args){const i=args.findIndex(a=>a&&typeof a==='object'&&(a.mensagemPronta||a.mensagemPreview||a.preco||a.titulo||a.nome));if(i>=0)args[i]=module.exports.limparTextoOferta?Object.assign({},args[i],{mensagemPronta:module.exports.limparTextoOferta(args[i].mensagemPronta||args[i].mensagemPreview||args[i].texto||'',args[i]),mensagemPreview:module.exports.limparTextoOferta(args[i].mensagemPronta||args[i].mensagemPreview||args[i].texto||'',args[i])}):args[i];return o(...args);};w._porLimpo=true;module.exports[nome]=w;}});})();

;(function(){const brl=v=>'R$ '+Number(v||0).toFixed(2).replace('.',',');const num=s=>{const m=String(s||'').match(/R\$\s*([0-9.]+,[0-9]{2})/);return m?Number(m[1].replace(/\./g,'').replace(',','.')):0;};function limpar2(textoBase,oferta){const o=oferta||{};const linhas=String(textoBase||'').split(/\r?\n/).map(s=>s.trim()).filter(Boolean);let preco=Number(o.preco||o.price||0);if(!preco){const p=linhas.filter(l=>/por apenas/i.test(l)).map(num).filter(Boolean);if(p.length)preco=p[p.length-1];}let orig=Number(o.precoOriginal||o.precoAntigo||o.original_price||0);if(!orig){const d=linhas.filter(l=>/^de\b/i.test(l.replace(/[*_~]/g,'').trim())).map(num).filter(Boolean);if(d.length)orig=Math.max(...d);}const link=[o.linkAfiliado,o.link,o.url].filter(Boolean).find(u=>/meli\.la\//i.test(String(u)))||o.linkAfiliado||o.link||o.url||((String(textoBase||'').match(/https?:\/\/[^\s]+/)||[])[0]||'');const ehPreco=l=>/^(de|por apenas|por)\b[^0-9]*R\$/i.test(l.replace(/^[🔥*_~\s]+/,''));const ehLink=l=>/https?:\/\//i.test(l);const ehUrg=l=>/esta oferta pode acabar|urgente/i.test(l);let resto=linhas.filter(l=>!ehPreco(l)&&!ehLink(l)&&!ehUrg(l));const titulo=o.nome||o.titulo;if(titulo&&!resto.some(l=>l.includes(titulo)))resto.unshift('🔥 '+titulo);if(!resto.length&&titulo)resto=['🔥 '+titulo];const bloco=[];if(orig>preco&&preco>0)bloco.push('De '+brl(orig));if(preco>0)bloco.push('Por apenas '+brl(preco));const saida=[];if(resto.length)saida.push(resto[0]);saida.push(...bloco);if(resto.length>1)saida.push(...resto.slice(1));if(link)saida.push('👉 '+link);saida.push('_Esta oferta pode acabar a qualquer momento!_');return saida.join('\n\n');}
normalizarTextoOferta=limpar2;module.exports.normalizarTextoOferta=limpar2;module.exports.limparTextoOferta=limpar2;
try{if(typeof texto==='function'){const _t=texto;texto=function(oferta){const base=_t(oferta);return /por apenas/i.test(base)?limpar2(base,oferta):base;};}}catch(e){}
try{if(typeof montarPayloadOferta==='function'){const _m=montarPayloadOferta;montarPayloadOferta=function(oferta,op){const r=_m(oferta,op);if(r&&typeof r==='object'){const base=r.caption||r.texto||r.mensagemPreview||'';if(base&&/por apenas/i.test(base)){const n=limpar2(base,oferta);if('caption' in r)r.caption=n;if('texto' in r)r.texto=n;if('mensagemPreview' in r)r.mensagemPreview=n;}}return r;};module.exports.montarPayloadOferta=montarPayloadOferta;}}catch(e){}
})();

;(function(){const o=module.exports.limparTextoOferta;const limpar3=function(textoBase,oferta){const base=(oferta&&(oferta.msg||oferta.mensagemPronta||oferta.mensagemPreview))||textoBase;return o(base,oferta);};normalizarTextoOferta=limpar3;module.exports.normalizarTextoOferta=limpar3;module.exports.limparTextoOferta=limpar3;try{if(typeof montarPayloadOferta==='function'){const _m=montarPayloadOferta;montarPayloadOferta=function(oferta,op){const r=_m(oferta,op);if(r&&typeof r==='object'&&oferta&&(oferta.msg||oferta.mensagemPronta)){const n=limpar3(oferta.msg||oferta.mensagemPronta,oferta);if('caption' in r)r.caption=n;if('texto' in r)r.texto=n;}return r;};module.exports.montarPayloadOferta=montarPayloadOferta;}}catch(e){}})();

;(function(){try{if(typeof montarPayloadOferta==='function'){const _m=montarPayloadOferta;montarPayloadOferta=function(oferta,op){const r=_m(oferta,op);if(r&&typeof r==='object'){['caption','texto'].forEach(k=>{if(r[k]&&!/Descontinhos da Babi/.test(r[k]))r[k]='🛍️ Descontinhos da Babi\n\n'+r[k];});}return r;};module.exports.montarPayloadOferta=montarPayloadOferta;}}catch(e){}})();

;(function(){const o=module.exports.limparTextoOferta;const limpar4=function(textoBase,oferta){let t=o(textoBase,oferta);const antigos=[oferta&&oferta.nomeAntigo,oferta&&oferta.marcaAntiga,oferta&&oferta.nomeAnterior].filter(Boolean);antigos.forEach(a=>{t=t.split('\n').filter(l=>!l.includes(a)).join('\n');});return t.replace(/\n{3,}/g,'\n\n');};normalizarTextoOferta=limpar4;module.exports.normalizarTextoOferta=limpar4;module.exports.limparTextoOferta=limpar4;try{if(typeof montarPayloadOferta==='function'){const _m=montarPayloadOferta;montarPayloadOferta=function(oferta,op){const r=_m(oferta,op);if(r&&typeof r==='object'){['caption','texto'].forEach(k=>{if(r[k])r[k]=limpar4(r[k],oferta);});if(r.caption&&!/Descontinhos da Babi/.test(r.caption))r.caption='🛍️ Descontinhos da Babi\n\n'+r.caption;}return r;};module.exports.montarPayloadOferta=montarPayloadOferta;}}catch(e){}})();

;(function(){const o=module.exports.limparTextoOferta;const limpar5=function(textoBase,oferta){let t=o(textoBase,oferta);t=t.split('\n').filter(l=>!/vem\s*descontinho|vemdescontinhoai/i.test(l)).join('\n').replace(/\n{3,}/g,'\n\n');return t;};normalizarTextoOferta=limpar5;module.exports.normalizarTextoOferta=limpar5;module.exports.limparTextoOferta=limpar5;try{if(typeof montarPayloadOferta==='function'){const _m=montarPayloadOferta;montarPayloadOferta=function(oferta,op){const r=_m(oferta,op);if(r&&typeof r==='object'){['caption','texto'].forEach(k=>{if(r[k])r[k]=limpar5(r[k],oferta);});if(r.caption&&!/Descontinhos da Babi/.test(r.caption))r.caption='🛍️ Descontinhos da Babi\n\n'+r.caption;}return r;};module.exports.montarPayloadOferta=montarPayloadOferta;}}catch(e){}})();

;(function(){try{var orig=module.exports&&module.exports.montarPayloadOferta;if(typeof orig==='function'&&!orig.__semOferta){var fn=function(oferta){var p=orig.apply(this,arguments);var base=String((oferta&&(oferta.msg||oferta.mensagemPronta||oferta.mensagemPreview||oferta.texto))||'');var tem=/R\$|https?:\/\/|por apenas|meli\.la|shopee/i.test(base)||Number(oferta&&(oferta.preco||oferta.precoPor||oferta.precoAtual))>0||!!(oferta&&(oferta.link||oferta.linkAfiliado||oferta.url));if(!tem&&p&&typeof p==='object'){if('caption' in p)p.caption=base;if('text' in p)p.text=base;}return p;};fn.__semOferta=true;module.exports.montarPayloadOferta=fn;}}catch(e){}})();

/* Emergencia 22/12 Motorola ML fila antiga: reconstruir De original real/Por uma vez em payload, normalizacao e lote, inclusive precoDe/original_price/string milhar. */
;(function(){function numeroWa(v){if(typeof v==='number')return v;var s=String(v==null?'':v).replace(/R\$/gi,'').trim();if(!s)return 0;if(s.includes(','))s=s.replace(/\./g,'').replace(',','.');return Number(s.replace(/[^0-9.]/g,''))||0;}function campoWa(o,ks){var f=[o,o&&o.produto,o&&o.oferta,o&&o.precos].filter(Boolean);for(var i=0;i<f.length;i++)for(var j=0;j<ks.length;j++){var v=numeroWa(f[i][ks[j]]);if(v>0)return v;}return 0;}function moedaWa(v){return 'R$ '+Number(v).toFixed(2).replace('.',',');}function temOfertaWa(base,o){return /R\$|por apenas|https?:\/\//i.test(String(base||''))||campoWa(o,['preco','precoPor','price'])>0||!!(o&&(o.linkAfiliado||o.link));}function reconstruirWa(base,o){return base;} function reconstruirWaLegado(base,o){o=o||{};var textoBase=String(base||o.mensagemPronta||o.mensagemPreview||o.msg||'');if(!temOfertaWa(textoBase,o))return textoBase;var preco=campoWa(o,['preco','precoPor','precoAtual','price','valor','precoVenda']);var original=campoWa(o,['precoOriginal','precoAntigo','precoDe','de','precoAnterior','original_price','priceOriginal','precoSemDesconto','precoCheio','precoLista','list_price','previous_price','precoAntes']);var linhas=textoBase.split(/\r?\n/).map(function(s){return s.trim();}).filter(Boolean);linhas.forEach(function(l){var m=l.match(/R\$\s*([0-9.]+,[0-9]{2}|[0-9]+(?:\.[0-9]{2})?)/);if(!m)return;var v=numeroWa(m[1]);if(/^[*_~\s]*de\b/i.test(l)&&!original)original=v;if(/por apenas|^[*_~\s]*por\b/i.test(l)&&!preco)preco=v;});var links=textoBase.match(/https?:\/\/[^\s]+/g)||[];var link=o.linkAfiliado||o.link||o.url||links.find(function(u){return /meli\.la/i.test(u);})||links[0]||'';var manter=[];linhas.forEach(function(l){if(/por apenas/i.test(l))return;if(/^[*_~\s]*de\b.*R\$/i.test(l))return;if(/^[*_~\s]*por\b.*R\$/i.test(l))return;if(/https?:\/\//.test(l))return;if(/esta oferta pode acabar/i.test(l))return;if(/vem\s*descontinho|vemdescontinhoai/i.test(l))return;if(!manter.includes(l))manter.push(l);});var titulo=o.titulo||o.nome||'';if(titulo&&!manter.some(function(l){return l.includes(titulo)||titulo.includes(l);}))manter.unshift(titulo);var out=manter.filter(function(l){return !/descontinhos da babi/i.test(l);});if(original>preco&&preco>0)out.push('De '+moedaWa(original));if(preco>0)out.push('Por apenas '+moedaWa(preco));if(link)out.push(link);out.push('🛍️ Descontinhos da Babi');out.push('_Esta oferta pode acabar a qualquer momento!_');return out.join('\n');}function corrigirOfertaWa(o){return o;} function corrigirOfertaWaLegado(o){if(!o||typeof o!=='object')return o;var base=o.mensagemPronta||o.mensagemPreview||o.msg||o.texto||'';if(!temOfertaWa(base,o))return o;var t=reconstruirWa(base,o);if('mensagemPronta' in o||base)o.mensagemPronta=t;if('mensagemPreview' in o)o.mensagemPreview=t;if(o.msg&&temOfertaWa(o.msg,o))o.msg=t;if(o.texto&&temOfertaWa(o.texto,o))o.texto=t;return o;}function corrigirArgsWa(args){Array.prototype.slice.call(args).forEach(function(a){if(Array.isArray(a))a.forEach(corrigirOfertaWa);else if(a&&Array.isArray(a.ofertas))a.ofertas.forEach(corrigirOfertaWa);else if(a&&Array.isArray(a.produtos))a.produtos.forEach(corrigirOfertaWa);else corrigirOfertaWa(a);});}
var montarBaseWa=module.exports.montarPayloadOferta;if(typeof montarBaseWa==='function')module.exports.montarPayloadOferta=function(oferta){var p=montarBaseWa.apply(this,arguments);if(p&&typeof p==='object'){var base=p.caption||p.text||'';if(temOfertaWa(base,oferta)){var t=reconstruirWa(base,oferta);if('caption' in p)p.caption=t;if('text' in p)p.text=t;}}return p;};
['normalizarTextoOferta','limparTextoOferta'].forEach(function(nome){var orig=module.exports[nome];module.exports[nome]=function(a,b){var oferta=typeof a==='object'?a:(typeof b==='object'?b:{});var base=typeof a==='string'?a:(typeof b==='string'?b:(oferta.mensagemPronta||oferta.mensagemPreview||oferta.msg||''));if(!base&&typeof orig==='function'){try{base=orig.apply(this,arguments);}catch(e){}}return reconstruirWa(base,oferta);};});
var textoBaseWa=module.exports.texto;if(typeof textoBaseWa==='function')module.exports.texto=function(oferta){var base='';try{base=textoBaseWa.apply(this,arguments);}catch(e){}return reconstruirWa(base||(oferta&&(oferta.mensagemPronta||oferta.mensagemPreview)),oferta);};
['enviarLote','enviarOferta','enviarIndividual','enviarOfertaPreview','aplicarPreviewCompartilhado'].forEach(function(nome){var orig=module.exports[nome];if(typeof orig!=='function')return;module.exports[nome]=function(){corrigirArgsWa(arguments);return orig.apply(this,arguments);};});
module.exports.__reconstruirOfertaWa=reconstruirWa;try{normalizarTextoOferta=module.exports.normalizarTextoOferta;limparTextoOferta=module.exports.limparTextoOferta;}catch(e){}})();

/* Ajuste CI: texto puro/preview compartilhado nao deve ser reconstruido; so duplicado Por ou ML sem De. Linha final com linha em branco. */
;(function(){function dispararWa(base,o){var t=String(base||'');var por=(t.match(/Por apenas/gi)||[]).length;if(por>=2)return true;var ml=/meli\.la|mercadolivre/i.test(t+' '+((o&&(o.linkAfiliado||o.link||o.marketplace))||''));var original=Number(String((o&&(o.precoOriginal||o.precoAntigo||o.precoDe||o.original_price))||'').replace(/R\$/gi,'').replace(/\./g,'').replace(',','.'))||0;return ml&&original>0&&!/^\s*De\b.*R\$/im.test(t);}function linhaFinalWa(t){return String(t||'').replace(/\n(_Esta oferta pode acabar a qualquer momento!_)$/,'\n\n$1');}
var montarV2=module.exports.montarPayloadOferta;module.exports.montarPayloadOferta=function(oferta){var p=montarV2.apply(this,arguments);if(p&&typeof p==='object'){if(p.caption)p.caption=linhaFinalWa(p.caption);if(p.text)p.text=linhaFinalWa(p.text);}return p;};
var aplicarV2=module.exports.aplicarPreviewCompartilhado;if(typeof aplicarV2==='function')module.exports.aplicarPreviewCompartilhado=function(oferta){var snap=oferta&&typeof oferta==='object'?Object.assign({},oferta):oferta;var r=aplicarV2.apply(this,arguments);var base=snap&&(snap.texto||snap.mensagemPronta||snap.msg||'');if(r&&snap&&base&&!dispararWa(base,snap)&&!/vem\s*descontinho|vemdescontinhoai/i.test(base)&&((base.match(/https?:\/\/[^\s]+/g)||[]).length===1)){if(!snap.titulo&&!snap.nome&&/^\s*(por apenas|de\b|R\$)/i.test(base)){r.preview=false;r.motivo='sem-titulo';r.payload={text:base};delete r.image;delete r.linkPreviewInfo;}else if(r.payload&&(r.payload.text||r.payload.caption)){if(r.payload.text)r.payload.text=base;if(r.payload.caption)r.payload.caption=base;}}return r;};})();

;(function(){var aplicarV3=module.exports.aplicarPreviewCompartilhado;if(typeof aplicarV3!=='function')return;module.exports.aplicarPreviewCompartilhado=function(oferta){var snap=oferta&&typeof oferta==='object'?Object.assign({},oferta):oferta;var r=aplicarV3.apply(this,arguments);var base=snap&&(snap.texto||snap.mensagemPronta||snap.msg||'');var linkNovo=snap&&(snap.linkAfiliado||snap.link);var links=String(base||'').match(/https?:\/\/[^\s]+/g)||[];if(r&&r.payload&&base&&linkNovo&&links.length===1&&links[0]!==linkNovo&&(snap.titulo||snap.nome)&&!/por apenas[\s\S]*por apenas/i.test(base)){var t=String(base).split(/\r?\n/).map(function(s){return s.trim();}).filter(Boolean).join('\n\n').replace(links[0],linkNovo);if(!/_Esta oferta pode acabar a qualquer momento!_/.test(t))t+='\n\n_Esta oferta pode acabar a qualquer momento!_';if(r.payload.text)r.payload.text=t;if(r.payload.caption)r.payload.caption=t;}return r;};})();

/* Fone ML Por repetido: canonicalizacao final em individual/Gerador/lote/fila antiga/preview, todos campos texto. */
;(function(){var reconstruirFinal=module.exports.__reconstruirOfertaWa;if(typeof reconstruirFinal!=='function')return;function canonFinal(base,o){var t=reconstruirFinal(base,o);return String(t||'').replace(/\n(_Esta oferta pode acabar a qualquer momento!_)$/,'\n\n$1');}function corrigirObjetoFinal(o){if(!o||typeof o!=='object')return;['mensagemPronta','mensagemPreview','msg','texto','textoPuro','texto_puro','caption','legenda','mensagem'].forEach(function(k){if(typeof o[k]==='string'&&/R\$|por apenas|https?:\/\//i.test(o[k]))o[k]=canonFinal(o[k],o);});}function corrigirArgsFinal(args){Array.prototype.slice.call(args).forEach(function(a){if(Array.isArray(a))a.forEach(corrigirObjetoFinal);else if(a&&Array.isArray(a.ofertas))a.ofertas.forEach(corrigirObjetoFinal);else if(a&&Array.isArray(a.produtos))a.produtos.forEach(corrigirObjetoFinal);else if(a&&Array.isArray(a.itens))a.itens.forEach(corrigirObjetoFinal);else corrigirObjetoFinal(a);});}
['enviarLote','enviarOferta','enviarIndividual','enviarOfertaPreview','enviarMensagem','enviarTexto'].forEach(function(nome){var orig=module.exports[nome];if(typeof orig!=='function')return;module.exports[nome]=function(){corrigirArgsFinal(arguments);return orig.apply(this,arguments);};});
var aplicarFinal=module.exports.aplicarPreviewCompartilhado;if(typeof aplicarFinal==='function')module.exports.aplicarPreviewCompartilhado=function(oferta){var r=aplicarFinal.apply(this,arguments);if(r&&r.payload){var base=r.payload.text||r.payload.caption||'';if((base.match(/Por apenas/gi)||[]).length>=2||/meli\.la/i.test(base)){var t=canonFinal(base,oferta);if(r.payload.text)r.payload.text=t;if(r.payload.caption)r.payload.caption=t;}}corrigirObjetoFinal(oferta);return r;};
var montarFinal=module.exports.montarPayloadOferta;if(typeof montarFinal==='function')module.exports.montarPayloadOferta=function(oferta){corrigirObjetoFinal(oferta);var p=montarFinal.apply(this,arguments);if(p&&typeof p==='object'){if(p.caption)p.caption=canonFinal(p.caption,oferta);if(p.text&&/R\$|por apenas/i.test(p.text))p.text=canonFinal(p.text,oferta);}return p;};})();

/* Manual Gerador: precoPromocional vira preco antes canonicalizar preview/payload/envio manual. */
;(function(){function mapearManual(o){if(!o||typeof o!=='object')return o;if(!(Number(o.preco)>0)&&Number(o.precoPromocional)>0)o.preco=Number(o.precoPromocional);if(!(Number(o.preco)>0)&&Number(o.valorPromocional)>0)o.preco=Number(o.valorPromocional);return o;}['aplicarPreviewCompartilhado','montarPayloadOferta','enviarOfertaPreview','enviarLote','enviarOferta','enviarIndividual'].forEach(function(nome){var orig=module.exports[nome];if(typeof orig!=='function')return;module.exports[nome]=function(){Array.prototype.slice.call(arguments).forEach(function(a){if(Array.isArray(a))a.forEach(mapearManual);else if(a&&Array.isArray(a.ofertas))a.ofertas.forEach(mapearManual);else mapearManual(a);});return orig.apply(this,arguments);};});try{aplicarPreviewCompartilhado=module.exports.aplicarPreviewCompartilhado;montarPayloadOferta=module.exports.montarPayloadOferta;enviarOfertaPreview=module.exports.enviarOfertaPreview;enviarLote=module.exports.enviarLote;}catch(e){}})();
/* Etapa1 formato servidor: texto+linkPreview com link original sem intermediaria; foto+legenda e fallback sem cartao. Reversao: OFERTA_FORMATO_V2=off (manter 24h). */
;(function(){try{var F=require('./ofertaFormato');var montarE1=module.exports.montarPayloadOferta;if(typeof montarE1==='function')module.exports.montarPayloadOferta=function(oferta,opcoes){return F.aplicarFormatoPayload(montarE1(oferta,opcoes),oferta);};var aplicarE1=module.exports.aplicarPreviewCompartilhado;if(typeof aplicarE1==='function')module.exports.aplicarPreviewCompartilhado=function(oferta,opcoes){var r=aplicarE1(oferta,opcoes);if(r&&r.payload)r.payload=F.aplicarFormatoPayload(r.payload,oferta);return r;};['enviarOferta','enviarIndividual','enviarOfertaPreview','enviarMensagem','enviarTexto'].forEach(function(nome){var orig=module.exports[nome];if(typeof orig==='function')module.exports[nome]=function(){var args=Array.prototype.slice.call(arguments).map(function(x){return x&&typeof x==='object'&&!Array.isArray(x)?F.aplicarFormatoOferta(x):x;});return orig.apply(this,args);};});var loteE1=module.exports.enviarLote;if(typeof loteE1==='function')module.exports.enviarLote=function(){var args=Array.prototype.slice.call(arguments).map(function(x){return Array.isArray(x)?x.map(function(o){return F.aplicarFormatoOferta(o);}):x;});return loteE1.apply(this,args);};}catch(e){}})();
/* Etapa1 correcao assinatura: aplicarPreview retorna {payload}; montar nunca pode retornar undefined. */
;(function(){try{var F=require('./ofertaFormato');var montarE2=module.exports.montarPayloadOferta;if(typeof montarE2==='function')module.exports.montarPayloadOferta=function(oferta,opcoes){var p=montarE2(oferta,opcoes);if(!p||typeof p!=='object')p={text:F.formatarMensagemOferta((oferta&&(oferta.mensagemPronta||oferta.mensagem||oferta.texto))||'',{linkOriginal:oferta&&(oferta.link||oferta.url)})};return F.aplicarFormatoPayload(p,oferta);};var aplicarE2=module.exports.aplicarPreviewCompartilhado;if(typeof aplicarE2==='function')module.exports.aplicarPreviewCompartilhado=function(oferta,opcoes){var r=aplicarE2(oferta,opcoes);if(r&&r.payload)r.payload=F.aplicarFormatoPayload(r.payload,oferta);return r;};}catch(e){}})();
/* Etapa1b: formato V2 realmente aplicado em lote, individual, Garimpo e manual (mensagemPronta). */
;(function(){try{var F=require('./ofertaFormato');function fmt(o){if(o&&typeof o==='object'){F.aplicarFormatoOferta(o);['ofertas','itens','fila','pendentes','lote'].forEach(function(k){if(Array.isArray(o[k]))o[k].forEach(fmt);});}return o;}function args(a){return Array.prototype.slice.call(a).map(function(x){return Array.isArray(x)?x.map(fmt):fmt(x);});}['enviarLote','enviarOferta','enviarIndividual','enviarOfertaPreview','enviarMensagem','enviarTexto'].forEach(function(nome){var orig=module.exports[nome];if(typeof orig==='function')module.exports[nome]=function(){return orig.apply(this,args(arguments));};});var montar=module.exports.montarPayloadOferta;if(typeof montar==='function')module.exports.montarPayloadOferta=function(oferta,opcoes){fmt(oferta);return F.aplicarFormatoPayload(montar(oferta,opcoes),oferta);};var aplicar=module.exports.aplicarPreviewCompartilhado;if(typeof aplicar==='function')module.exports.aplicarPreviewCompartilhado=function(oferta,opcoes){fmt(oferta);var r=aplicar(oferta,opcoes);if(r&&r.payload)r.payload=F.aplicarFormatoPayload(r.payload,oferta);return r;};}catch(e){}})();

;(function(){try{var f=require('./ofertaFormato');function linkDe(a){for(var i=0;i<a.length;i++){var o=a[i];if(o&&typeof o==='object'&&(o.link||o.url||o.linkAfiliado||o.linkOriginal))return o.link||o.url||o.linkAfiliado||o.linkOriginal;}return '';}function tratar(r,args){try{if(r&&typeof r==='object'&&'descricao' in r)r.descricao='Toque para abrir';}catch(e){}try{if(typeof r==='string')return f.formatarMensagemOferta(r,{linkOriginal:linkDe(args)});if(r&&typeof r==='object'){if(r.payload)f.aplicarFormatoPayload(r.payload,args[0]);if(r.text||r.caption)f.aplicarFormatoPayload(r,args[0]);['mensagem','texto','mensagemPronta','caption'].forEach(function(k){if(typeof r[k]==='string')r[k]=f.formatarMensagemOferta(r[k],{linkOriginal:linkDe(args)});});if('descricao' in r)r.descricao='Toque para abrir';if(r.linkPreview){r.linkPreview.description='Toque para abrir';}if(r.linkPreviewInfo){r.linkPreviewInfo.description='Toque para abrir';}}}catch(e){}return r;}Object.keys(module.exports).forEach(function(n){if(!/^(aplicarPreviewCompartilhado|montarPayloadOferta|normalizarMensagemOferta|normalizarMensagemGarimpo|normalizarTextoOferta|gerarTextoOferta|montarMensagemPreview)$/.test(n))return;var orig=module.exports[n];if(typeof orig!=='function'||orig.__v2)return;var w=function(){var args=arguments;var r=orig.apply(this,args);if(r&&typeof r.then==='function')return r.then(function(x){return tratar(x,args);});return tratar(r,args);};w.__v2=true;module.exports[n]=w;});}catch(e){}})();

;(function(){var orig=module.exports.aplicarPreviewCompartilhado;if(typeof orig==='function')module.exports.aplicarPreviewCompartilhado=function(){var r=orig.apply(this,arguments);try{Object.defineProperty(r,'descricao',{value:'Toque para abrir',configurable:true,writable:true,enumerable:true});}catch(e){try{r.descricao='Toque para abrir';}catch(_){}}try{if(r.payload&&r.payload.linkPreviewInfo)r.payload.linkPreviewInfo.description='Toque para abrir';if(r.linkPreviewInfo)r.linkPreviewInfo.description='Toque para abrir';}catch(e){}return r;};})();

;(function(){try{var f=require('./ofertaFormato');function fmtPayload(p,oferta){try{if(p&&typeof p==='object'){f.aplicarFormatoPayload(p,oferta);var titulo=String(p.text||p.caption||'').split('\n').filter(Boolean)[0]||'';titulo=titulo.replace(/[*_]/g,'').trim();if(p.linkPreview){p.linkPreview.title=titulo;p.linkPreview.description='Toque para abrir';}if(p.linkPreviewInfo){p.linkPreviewInfo.title=titulo;p.linkPreviewInfo.description='Toque para abrir';}}}catch(e){}return p;}try{var origAplicar=aplicarPreviewCompartilhado;aplicarPreviewCompartilhado=function(oferta,opcoes){var r=origAplicar(oferta,opcoes);try{if(r&&r.payload)fmtPayload(r.payload,oferta);if(r)Object.defineProperty(r,'descricao',{value:'Toque para abrir',configurable:true,writable:true,enumerable:true});}catch(e){}return r;};}catch(e){}try{var origMontar=montarPayloadOferta;montarPayloadOferta=function(oferta){var p=origMontar(oferta);return fmtPayload(p,oferta);};}catch(e){}try{var origPrep=prepararPreviewHq;prepararPreviewHq=async function(payload,info){var r=await origPrep(payload,info);return fmtPayload(r,info);};}catch(e){}try{var origEnviar=enviarLote;enviarLote=async function(ofertas){try{(ofertas||[]).forEach(function(o){try{f.aplicarFormatoOferta(o);}catch(e){}});}catch(e){}return origEnviar.apply(this,arguments);};module.exports.enviarLote=enviarLote;}catch(e){}}catch(e){}})();

;(function(){try{var f=require('./ofertaFormato');function limpo(p){try{if(p&&typeof p==='object'){if(p.text)p.text=f.formatarMensagemOferta(p.text,{});if(p.caption)p.caption=f.formatarMensagemOferta(p.caption,{});if(p.linkPreview){p.linkPreview.title='Toque para abrir';p.linkPreview.description='';}if(p.linkPreviewInfo){p.linkPreviewInfo.title='Toque para abrir';p.linkPreviewInfo.description='';}}}catch(e){}return p;}try{var o1=aplicarPreviewCompartilhado;aplicarPreviewCompartilhado=function(oferta,opcoes){var r=o1(oferta,opcoes);try{if(r&&r.payload)limpo(r.payload);if(r){Object.defineProperty(r,'titulo',{value:'Toque para abrir',configurable:true,writable:true,enumerable:true});Object.defineProperty(r,'descricao',{value:'',configurable:true,writable:true,enumerable:true});}}catch(e){}return r;};module.exports.aplicarPreviewCompartilhado=aplicarPreviewCompartilhado;}catch(e){}try{var o2=montarPayloadOferta;montarPayloadOferta=function(oferta){return limpo(o2(oferta));};module.exports.montarPayloadOferta=montarPayloadOferta;}catch(e){}try{var o3=prepararPreviewHq;prepararPreviewHq=async function(payload,info){return limpo(await o3(payload,info));};}catch(e){}}catch(e){}})();

;(function(){try{var m=module.exports.montarPayloadOferta;if(typeof m==='function'){var f=function(oferta,op){var p=m(oferta,op);try{if(p&&op&&op.textoPuro){if(!p.text&&p.caption)p.text=p.caption;delete p.image;delete p.caption;}if(p&&p.linkPreview){p.linkPreview.title='Toque para abrir';p.linkPreview.description='';}if(p&&p.linkPreviewInfo){p.linkPreviewInfo.title='Toque para abrir';p.linkPreviewInfo.description='';}}catch(e){}return p;};module.exports.montarPayloadOferta=f;try{montarPayloadOferta=f;}catch(e){}}}catch(e){}})();

/* PR1 formato/previa+De/Por: busca ativa preco anterior real ML + trava final uma vez, linhas separadas */
;(function(){
function limparFinal(t){return t;} function limparFinalLegado(t){if(typeof t!=='string'||!t)return t;t=t.replace(/~De:\s*(R\$\s*[0-9.]+(?:,[0-9]{2})?)~\s*\*Por:\s*(R\$\s*[0-9.]+(?:,[0-9]{2})?)\*/g,'~De $1~\nPor $2');var d=0,p=0;t=t.replace(/~?\*?De:?\s+R\$\s*[0-9.]+(?:,[0-9]{2})?~?\*?/g,function(m){d++;return d===1?m:'';});t=t.replace(/\*?Por:?\s*\*?R\$\s*[0-9.]+(?:,[0-9]{2})?!?\*?/g,function(m){p++;return p===1?m:'';});t=t.replace(/(~[^~\n]*De[^~\n]*~)[ \t]+(\*?Por)/g,'$1\n$2');return t.replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n');}
module.exports.__limparDePorFinal=require('./ofertaFormato').limparDePorFinal;
async function enriquecer(o){return;} async function enriquecerLegado(o){return;} async function enriquecerLegado(o){if(!o||typeof o!=='object')return;var titulo=o.titulo||o.nome||'';var preco=Number(o.preco||o.precoAtual||0)||0;var antigo=Number(o.precoAntigo||o.precoOriginal||o.precoDe||0)||0;var texto=String(o.mensagem||o.mensagemPreview||o.texto||'');var link=String(o.linkAfiliado||o.link||'');var ehMl=/meli\.la|mercadolivre/i.test(link)||/mercadolivre/i.test(String(o.marketplace||o.plataforma||''));if(ehMl&&titulo&&preco>0&&!(antigo>preco)&&!/De:?\s+R\$/.test(texto)){try{var ml=require('./mercadolivreApi');if(ml&&ml.buscarPrecoAntigoReal){var achado=o.usuario?await ml.buscarPrecoAntigoReal(titulo,preco,o.usuario):0;if(achado>preco)o.precoAntigo=achado;}}catch(e){}}}
['enviarOfertaPreview','enviarOferta','enviarIndividual'].forEach(function(nome){var orig=module.exports[nome];if(typeof orig==='function')module.exports[nome]=async function(){var args=Array.prototype.slice.call(arguments);try{await enriquecer(args.length>=3?args[2]:args[0]);}catch(e){}return orig.apply(this,args);};});
var origLote=module.exports.enviarLote;if(typeof origLote==='function')module.exports.enviarLote=async function(){var args=Array.prototype.slice.call(arguments);try{var itens=args[0];if(Array.isArray(itens))for(var i=0;i<itens.length;i++)await enriquecer(itens[i]&&itens[i].oferta?itens[i].oferta:itens[i]);}catch(e){}return origLote.apply(this,args);};
function instalar(){try{if(typeof sock==='undefined'||!sock||typeof sock.sendMessage!=='function'||sock.__dedupePr1)return;var origSend=sock.sendMessage.bind(sock);sock.sendMessage=async function(jid,conteudo,opcoes){try{if(conteudo&&typeof conteudo.text==='string')conteudo.text=limparFinal(conteudo.text);if(conteudo&&typeof conteudo.caption==='string')conteudo.caption=limparFinal(conteudo.caption);}catch(e){}return origSend(jid,conteudo,opcoes);};sock.__dedupePr1=true;}catch(e){}}
instalar();var timer=setInterval(instalar,1000);if(timer&&timer.unref)timer.unref();
})();

/* PR2 De/Por todas plataformas: preco anterior real da oferta (Shopee/Amazon/ML) entra no texto, sem inventar */
;(function(){function numero(v){if(typeof v==='number')return v;var s=String(v==null?'':v).replace(/[^0-9,.-]/g,'');if(s.indexOf(',')>=0)s=s.replace(/\./g,'').replace(',','.');return Number(s)||0;}function fmt(v){return 'R$ '+Number(v).toFixed(2).replace('.',',').replace(/\B(?=(\d{3})+(?!\d))/g,'.');}function inserir(o){return o;} /* OS-001B: De nasce no motor central, nao em trava */module.exports.__inserirDeReal=inserir;['enviarOfertaPreview','enviarOferta','enviarIndividual','enviarMensagem'].forEach(function(nome){var orig=module.exports[nome];if(typeof orig==='function')module.exports[nome]=async function(){var args=Array.prototype.slice.call(arguments);try{inserir(args.length>=3?args[2]:args[0]);}catch(e){}return orig.apply(this,args);};});var origLote=module.exports.enviarLote;if(typeof origLote==='function')module.exports.enviarLote=async function(){var args=Array.prototype.slice.call(arguments);try{var itens=args[0];if(Array.isArray(itens))itens.forEach(function(it){inserir(it&&it.oferta?it.oferta:it);});}catch(e){}return origLote.apply(this,args);};var montar=module.exports.montarPayloadOferta;if(typeof montar==='function')module.exports.montarPayloadOferta=function(oferta){try{inserir(oferta);}catch(e){}var p=montar.apply(this,arguments);try{if(p&&typeof p.text==='string'&&oferta&&oferta.precoAntigo&&!/De:?\s+R\$/.test(p.text)&&/Por:?\s*\*?R\$/.test(p.text))p.text=p.text.replace(/(\*?Por:?\s*\*?R\$)/,'~De '+fmt(oferta.precoAntigo)+'~\n$1');}catch(e){}return p;};})();

/* PR3 geladeira ML: previous_price buscado na trava final sendMessage, todas rotas */
;(function(){function fmt(v){return 'R$ '+Number(v).toFixed(2).replace('.',',').replace(/\B(?=(\d{3})+(?!\d))/g,'.');}async function completar(t){return t;} async function completarLegado(t){if(typeof t!=='string'||!/meli\.la|mercadolivre/i.test(t)||/De:?\s+R\$/.test(t))return t;var por=t.match(/Por:?\s*\*?R\$\s*([0-9.]+(?:,[0-9]{2})?)/);if(!por)return t;var preco=Number(por[1].replace(/\./g,'').replace(',','.'))||0;var linhas=t.split('\n').map(function(s){return s.replace(/[*_~]/g,'').trim();}).filter(Boolean);var titulo=linhas.find(function(s){return s.length>12&&!/https?:|Por |De |Toque|urg|estoque/i.test(s);})||'';console.log('[de-por-pr3] titulo='+(titulo?'sim':'nao')+' preco='+preco);if(!titulo||!(preco>0))return t;try{var ml=require('./mercadolivreApi');var antigo=0;console.log('[de-por-pr3] antigo='+antigo);if(antigo>preco)return t.replace(/(\*?Por:?\s*\*?R\$)/,'~De '+fmt(antigo)+'~\n$1');}catch(e){console.log('[de-por-pr3] erro='+String(e&&e.message||e).slice(0,100));}return t;}module.exports.__completarDeMlFinal=completar;function instalar(){try{if(typeof sock==='undefined'||!sock||typeof sock.sendMessage!=='function'||sock.__deMlPr3)return;var orig=sock.sendMessage.bind(sock);sock.sendMessage=async function(jid,conteudo,opcoes){try{if(conteudo&&typeof conteudo.text==='string')conteudo.text=await completar(conteudo.text);if(conteudo&&typeof conteudo.caption==='string')conteudo.caption=await completar(conteudo.caption);}catch(e){}return orig(jid,conteudo,opcoes);};sock.__deMlPr3=true;console.log('[de-por-pr3] trava final instalada');}catch(e){}}instalar();var timer=setInterval(instalar,1000);if(timer&&timer.unref)timer.unref();})();

/* PR5 Gerador Rapido: foto real do link ML quando manual sem foto */
;(function(){async function fotoMl(link){try{var r=await fetch(link,{headers:{'user-agent':'facebookexternalhit/1.1'},redirect:'follow'});var h=await r.text();var urls=h.match(/https:\/\/http2\.mlstatic\.com\/[^"'\\ ]+/g)||[];var og=h.match(/property=["']og:image["'][^>]*content=["']([^"']+)/i);if(og&&/mlstatic/.test(og[1]))return og[1].replace(/&amp;/g,'&');var prod=urls.filter(function(u){return /D_Q_NP|D_NQ_NP/.test(u)&&!/logo|profile|avatar/i.test(u);});console.log('[gerador-foto-pr5] urls='+urls.length+' prod='+prod.length);return prod[0]||'';}catch(e){console.log('[gerador-foto-pr5] erro='+String(e&&e.message||e).slice(0,80));return '';}}module.exports.__fotoMlGerador=fotoMl;['enviarOfertaPreview','enviarOferta','enviarIndividual'].forEach(function(nome){var orig=module.exports[nome];if(typeof orig!=='function')return;module.exports[nome]=async function(){var args=Array.prototype.slice.call(arguments);try{var o=args.find(function(a){return a&&typeof a==='object'&&(a.link||a.url||a.mensagem||a.texto);});if(o){var link=o.link||o.url||'';var img=o.imagem||o.foto||o.imagemUrl||o.image||'';if(!img&&/meli\.la|mercadolivre/i.test(link)){var f=await fotoMl(link);if(f){o.imagem=f;o.foto=f;o.imagemUrl=f;console.log('[gerador-foto-pr5] foto=sim');}else console.log('[gerador-foto-pr5] foto=nao');}}}catch(e){}return orig.apply(this,args);};});})();

/* PR6 Por apenas: trava final reconhece Por apenas e insere De real ML */
;(function(){function fmt(v){return 'R$ '+Number(v).toFixed(2).replace('.',',').replace(/\B(?=(\d{3})+(?!\d))/g,'.');}async function completar(t){return t;} async function completarLegado(t){if(typeof t!=='string')return t;t=t.replace(/Por apenas:?/gi,'Por');if(!/meli\.la|mercadolivre/i.test(t)||/De:?\s+R\$/.test(t))return t;var por=t.match(/Por:?\s*\*?R\$\s*([0-9.]+(?:,[0-9]{2})?)/);if(!por)return t;var preco=Number(por[1].replace(/\./g,'').replace(',','.'))||0;var linhas=t.split('\n').map(function(s){return s.replace(/[*_~]/g,'').trim();}).filter(Boolean);var titulo=linhas.find(function(s){return s.length>12&&!/https?:|Por |De |Toque|urg|estoque/i.test(s);})||'';console.log('[de-por-pr6] titulo='+(titulo?'sim':'nao')+' preco='+preco);if(!titulo||!(preco>0))return t;try{var ml=require('./mercadolivreApi');var antigo=0;console.log('[de-por-pr6] antigo='+antigo);if(antigo>preco)return t.replace(/(\*?Por:?\s*\*?R\$)/,'~De '+fmt(antigo)+'~\n$1');}catch(e){console.log('[de-por-pr6] erro='+String(e&&e.message||e).slice(0,80));}return t;}function instalar(){try{if(typeof sock==='undefined'||!sock||typeof sock.sendMessage!=='function'||sock.__dePr6)return;var orig=sock.sendMessage.bind(sock);sock.sendMessage=async function(jid,c,o){try{if(c&&typeof c.text==='string')c.text=await completar(c.text);if(c&&typeof c.caption==='string')c.caption=await completar(c.caption);}catch(e){}return orig(jid,c,o);};sock.__dePr6=true;console.log('[de-por-pr6] trava instalada');}catch(e){}}instalar();var timer=setInterval(instalar,1000);if(timer&&timer.unref)timer.unref();})();

/* PR7 urgente: De/Por mesmo com link curto substituido, preco garantido */
;(function(){function fmt(v){return 'R$ '+Number(v).toFixed(2).replace('.',',').replace(/\B(?=(\d{3})+(?!\d))/g,'.');}async function completar(t){return t;} async function completarLegado(t){if(typeof t!=='string')return t;t=t.replace(/Por apenas:?/gi,'Por');if(/De:?\s+R\$/.test(t))return t;var por=t.match(/Por:?\s*\*?R\$\s*([0-9.]+(?:,[0-9]{2})?)/);if(!por)return t;var preco=Number(por[1].replace(/\./g,'').replace(',','.'))||0;var linhas=t.split('\n').map(function(s){return s.replace(/[*_~]/g,'').trim();}).filter(Boolean);var titulo=linhas.find(function(s){return s.length>12&&!/https?:|Por |De |Toque|urg|estoque/i.test(s);})||'';console.log('[de-por-pr7] titulo='+(titulo?'sim':'nao')+' preco='+preco);if(!titulo||!(preco>0))return t;try{var ml=require('./mercadolivreApi');var antigo=0;console.log('[de-por-pr7] antigo='+antigo);if(antigo>preco)return t.replace(/(\*?Por:?\s*\*?R\$)/,'~De '+fmt(antigo)+'~\n$1');}catch(e){console.log('[de-por-pr7] erro='+String(e&&e.message||e).slice(0,80));}return t;}function instalar(){try{if(typeof sock==='undefined'||!sock||typeof sock.sendMessage!=='function'||sock.__dePr7)return;var orig=sock.sendMessage.bind(sock);sock.sendMessage=async function(jid,c,o){try{if(c&&typeof c.text==='string')c.text=await completar(c.text);if(c&&typeof c.caption==='string')c.caption=await completar(c.caption);}catch(e){}return orig(jid,c,o);};sock.__dePr7=true;console.log('[de-por-pr7] trava instalada');}catch(e){}}instalar();var timer=setInterval(instalar,1000);if(timer&&timer.unref)timer.unref();})();

/* PR8 De/Por na oferta antes payload: precoOriginal real ou Hub, todas rotas */
;(function(){function fmt(v){return 'R$ '+Number(v).toFixed(2).replace('.',',').replace(/\B(?=(\d{3})+(?!\d))/g,'.');}function num(v){if(typeof v==='number')return v;var s=String(v==null?'':v).replace(/[^0-9.,-]/g,'');if(s.indexOf(',')>=0)s=s.replace(/\./g,'').replace(',','.');return Number(s)||0;}async function enriquecer(o){return;} async function enriquecerLegado(o){if(!o||typeof o!=='object')return;var titulo=o.titulo||o.nome||'';var preco=num(o.preco||o.precoPromocional||o.valor);var antigoOferta=num(o.precoAntigo||o.precoOriginal||o.precoDe||o.originalPrice||o.priceOriginal||o.precoCheio);var antigo=0;var linkOferta=String(o.linkAfiliado||o.link||o.url||'');console.log('[de-pr29] titulo='+(titulo?'sim':'nao')+' preco='+preco+' antigoOfertaIgnorado='+antigoOferta);try{if(/shopee/i.test(linkOferta)&&preco>0){var credMod=require('./credenciaisUsuario');var cred=o.usuario?await credMod.obterAsync(o.usuario):{};var appId=cred&&(cred.shopeeAppId||cred.shopee_app_id||cred.appIdShopee||cred.shopeeId);var secret=cred&&(cred.shopeeSecret||cred.shopee_secret||cred.secretShopee||cred.shopeeChave);var resp=await fetch(linkOferta,{redirect:'follow'});var urlFinal=resp.url||linkOferta;var mm=String(urlFinal).match(/i\.(\d+)\.(\d+)/)||String(urlFinal).match(/shopId=(\d+)[^0-9]+itemId=(\d+)/i)||String(urlFinal).match(/itemId=(\d+)[^0-9]+shopId=(\d+)/i);var shopId=mm?mm[1]:null;var itemId=mm?mm[2]:null;console.log('[de-pr32] shopee item='+itemId+' loja='+shopId);if(appId&&secret){var sh=require('./shopeeApi');var lista=itemId?await sh.buscarOfertasShopee(appId,secret,{itemId:itemId,shopId:shopId,limit:1}):await sh.buscarOfertasShopee(appId,secret,{keyword:titulo,limit:20});var lojaOferta=String(o.loja||o.shopName||o.lojaNome||'').toLowerCase();var node=(lista||[]).find(function(n){return Math.abs(num(n.price)-preco)<=Math.max(1,preco*0.2)&&(!lojaOferta||String(n.shopName||'').toLowerCase()===lojaOferta);})||(itemId?lista&&lista[0]:null);console.log('[de-pr33] shopee titulo loja='+lojaOferta+' achou='+(node?node.shopName+' '+node.price:'nenhum'));if(node){var faixa=num(node.priceMin)>0&&num(node.priceMax)>0&&Math.abs(num(node.priceMax)-num(node.priceMin))>0.005;var orig=0;/* Shopee: so Por, De nunca calculado do % OFF */console.log('[de-pr32] shopee preco='+node.price+' min='+node.priceMin+' max='+node.priceMax+' desconto='+node.priceDiscountRate+' original='+orig+' faixa='+faixa);o.precoAtual=num(node.priceMin)||num(node.price);o.precoOriginalConfirmado=faixa?null:orig;o.loja=node.shopName||o.loja||null;o.produtoId=node.itemId||itemId;if(!faixa&&orig>preco&&Math.abs(num(node.price)-preco)<=Math.max(1,preco*0.2))antigo=orig;}}}else{var plat=/meli\.la|mercadolivre/i.test(linkOferta)?'mercadolivre':(/amazon|amzn/i.test(linkOferta)?'amazon':'');if(plat&&linkOferta&&preco>0&&o.usuario){var gp=require('./garimpoPlataformas');var r=await gp.buscar(plat,linkOferta,o.usuario);var p=r&&r.produtos&&r.produtos[0];console.log('[de-pr32] proprio '+plat+' '+(p?('preco='+p.preco+' original='+p.precoOriginal):'nenhum'));if(p&&!p.faixaPreco&&num(p.precoOriginal)>preco&&Math.abs(num(p.preco)-preco)<=Math.max(1,preco*0.2))antigo=num(p.precoOriginal);}}}catch(e){console.log('[de-pr32] proprio erro='+String(e&&e.message||e).slice(0,120));}if(!(antigo>preco))console.log('[de-pr29] sem confirmacao propria, so Por');console.log('[de-por-pr8] antigo='+antigo);if(antigo>preco){o.precoAntigo=antigo;o.precoOriginal=antigo;['mensagem','mensagemPreview','texto','caption'].forEach(function(k){if(typeof o[k]==='string'&&!/De:?\s+R\$/.test(o[k])){o[k]=o[k].replace(/Por apenas:?/gi,'Por');o[k]=o[k].replace(/(\*?Por:?\s*\*?R\$)/,'~De '+fmt(antigo)+'~\n$1');}});}}['enviarOfertaPreview','enviarOferta','enviarIndividual'].forEach(function(nome){var orig=module.exports[nome];if(typeof orig!=='function')return;module.exports[nome]=async function(){var args=Array.prototype.slice.call(arguments);try{for(var i=0;i<args.length;i++)await enriquecer(args[i]);}catch(e){}return orig.apply(this,args);};});var origLote=module.exports.enviarLote;if(typeof origLote==='function')module.exports.enviarLote=async function(){var args=Array.prototype.slice.call(arguments);try{for(var i=0;i<args.length;i++){if(Array.isArray(args[i]))for(var j=0;j<args[i].length;j++)await enriquecer(args[i][j]);else await enriquecer(args[i]);}}catch(e){}return origLote.apply(this,args);};})();

/* PR9 De/Por aninhado: procura titulo/preco/mensagem em qualquer nivel */
;(function(){function fmt(v){return 'R$ '+Number(v).toFixed(2).replace('.',',').replace(/\B(?=(\d{3})+(?!\d))/g,'.');}function num(v){if(typeof v==='number')return v;var s=String(v==null?'':v).replace(/[^0-9.,-]/g,'');if(s.indexOf(',')>=0)s=s.replace(/\./g,'').replace(',','.');return Number(s)||0;}function coletar(o,prof,saida){if(!o||prof>4)return;if(typeof o==='string'){if(/Por/.test(o)&&/R\$/.test(o))saida.textos.push(o);return;}if(Array.isArray(o)){o.forEach(function(x){coletar(x,prof+1,saida);});return;}if(typeof o!=='object')return;saida.objetos.push(o);Object.keys(o).forEach(function(k){var v=o[k];if(typeof v==='string'&&/mensagem|texto|caption/i.test(k)&&/Por/.test(v))saida.campos.push([o,k]);coletar(v,prof+1,saida);});}async function enriquecerArgs(args){return;} async function enriquecerArgsLegado(args){var saida={objetos:[],campos:[],textos:[]};args.forEach(function(a){coletar(a,0,saida);});var titulo='',preco=0,antigo=0;saida.objetos.forEach(function(o){titulo=titulo||o.titulo||o.nome||o.produtoTitulo||'';preco=preco||num(o.preco||o.precoPromocional||o.valor||o.precoAtual);antigo=antigo||num(o.precoAntigo||o.precoOriginal||o.precoDe||o.originalPrice||o.priceOriginal||o.precoCheio);});var texto=(saida.campos[0]&&saida.campos[0][0][saida.campos[0][1]])||saida.textos[0]||'';if(!titulo&&texto){var linhas=texto.split('\n').map(function(s){return s.replace(/[*_~]/g,'').trim();}).filter(Boolean);titulo=linhas.find(function(s){return s.length>12&&!/https?:|Por |De |Toque/i.test(s);})||'';}if(!preco&&texto){var m=texto.match(/Por(?: apenas)?:?\s*\*?R\$\s*([0-9.]+(?:,[0-9]{2})?)/i);if(m)preco=num(m[1]);}console.log('[de-por-pr9] titulo='+(titulo?'sim':'nao')+' preco='+preco+' antigoOferta='+antigo+' campos='+saida.campos.length);if(!(antigo>preco)&&titulo&&preco>0){try{var ml=require('./mercadolivreApi');var usuarioOferta='';saida.objetos.forEach(function(o){usuarioOferta=usuarioOferta||o.usuario||'';});antigo=usuarioOferta?await ml.buscarPrecoAntigoReal(titulo,preco,usuarioOferta):0;}catch(e){console.log('[de-por-pr9] erro='+String(e&&e.message||e).slice(0,80));}}console.log('[de-por-pr9] antigo='+antigo);if(antigo>preco){saida.objetos.forEach(function(o){o.precoAntigo=antigo;o.precoOriginal=antigo;});saida.campos.forEach(function(par){var o=par[0],k=par[1];if(!/De:?\s+R\$/.test(o[k])){o[k]=o[k].replace(/Por apenas:?/gi,'Por');o[k]=o[k].replace(/(\*?Por:?\s*\*?R\$)/,'~De '+fmt(antigo)+'~\n$1');}});}}['enviarOfertaPreview','enviarOferta','enviarIndividual'].forEach(function(nome){var orig=module.exports[nome];if(typeof orig!=='function')return;module.exports[nome]=async function(){var args=Array.prototype.slice.call(arguments);try{await enriquecerArgs(args);}catch(e){}return orig.apply(this,args);};});/* pr29: enviarLote fora do pr9, nao espalhar De entre ofertas */})();

/* PR20 payload De/Por: preservar exatamente De/Por da previa/oferta no sendMessage final, todas rotas */
;(function(){var ultima=null;function num(v){if(typeof v==='number')return v;var s=String(v==null?'':v).replace(/[^0-9,.-]/g,'');if(s.indexOf(',')>=0)s=s.replace(/\./g,'').replace(',','.');return Number(s)||0}function fmt(v){return 'R$ '+Number(v).toFixed(2).replace('.',',').replace(/\B(?=(\d{3})+(?!\d))/g,'.')}function parse(t,re){var m=String(t||'').match(re);return m?num(m[1]):0}function guardar(o){try{if(!o||typeof o!=='object')return;var msg=String(o.mensagem||o.mensagemPreview||o.texto||o.caption||'');var de=parse(msg,/~?\bDe:?\s*\*?R\$\s*([0-9.]+(?:,[0-9]{2})?)/i)||num(o.precoAntigo||o.precoOriginal||o.precoDe||o.originalPrice);var por=parse(msg,/\bPor(?: apenas)?:?\s*\*?R\$\s*([0-9.]+(?:,[0-9]{2})?)/i)||num(o.preco||o.precoPor||o.precoAtual||o.precoPromocional);if(por>0){o.preco=por;o.precoPor=por}if(de>por&&por>0){o.precoAntigo=de;o.precoOriginal=de}if(de>0||por>0)ultima={de:de,por:por,link:String(o.link||o.linkAfiliado||o.url||''),quando:Date.now()};console.log('[payload-depor-pr20] guardar de='+de+' por='+por)}catch(e){}}function coletar(a,d){if(!a||d>4)return;if(Array.isArray(a)){a.forEach(function(x){coletar(x,d+1)});return}if(typeof a==='object'){guardar(a);Object.keys(a).forEach(function(k){if(a[k]&&typeof a[k]==='object')coletar(a[k],d+1)})}}['enviarOfertaPreview','enviarOferta','enviarIndividual','enviarLote','enviarMensagem','enviarTexto'].forEach(function(nome){var orig=module.exports[nome];if(typeof orig==='function'&&!orig.__pr20){var fn=async function(){coletar(Array.prototype.slice.call(arguments),0);return orig.apply(this,arguments)};fn.__pr20=true;module.exports[nome]=fn}});function corrigir(t){return t;} /* OS-001B: mensagem aprovada nao e reescrita na trava final */module.exports.__corrigirDePorPr20=corrigir;function instalar(){try{if(typeof sock==='undefined'||!sock||typeof sock.sendMessage!=='function'||sock.__pr20)return;var orig=sock.sendMessage.bind(sock);sock.sendMessage=async function(jid,conteudo,op){try{if(conteudo&&typeof conteudo==='object'){if(typeof conteudo.text==='string')conteudo.text=corrigir(conteudo.text);if(typeof conteudo.caption==='string')conteudo.caption=corrigir(conteudo.caption)}}catch(e){console.log('[payload-depor-pr20] erro='+(e&&e.message))}return orig(jid,conteudo,op)};sock.__pr20=true;console.log('[payload-depor-pr20] trava final instalada')}catch(e){}}instalar();var timer=setInterval(instalar,500);if(timer&&timer.unref)timer.unref();})();

/* PR21 revalidar preco zero pelo link ML antes envio, sem inventar; bloqueia se continuar zero */
;(function(){function num(v){if(typeof v==='number')return v;var s=String(v==null?'':v).replace(/[^0-9,.-]/g,'');if(s.indexOf(',')>=0)s=s.replace(/\./g,'').replace(',','.');return Number(s)||0}function fmt(v){return 'R$ '+Number(v).toFixed(2).replace('.',',').replace(/\B(?=(\d{3})+(?!\d))/g,'.')}async function revalidar(o){if(!o||typeof o!=='object')return;var msg=String(o.mensagem||o.mensagemPreview||o.texto||'');var link=String(o.link||o.linkAfiliado||o.url||((msg.match(/https?:\/\/meli\.la\/\S+/)||[])[0]||''));var por=num(o.preco||o.precoPor||o.precoAtual)||(o.precoCentavos?o.precoCentavos/100:0);var mPor=msg.match(/Por(?: apenas)?:?\s*\*?R\$\s*([0-9.]+(?:,[0-9]{2})?)/i);if(mPor)por=num(mPor[1]);if(por>0||!/meli\.la|mercadolivre/i.test(link))return;try{var ml=require('./mercadolivreApi');var cred={};try{var cu=require('./credenciaisUsuario');cred=o.usuario?await cu.obterAsync(o.usuario):{}}catch(e){}var op={cookie:cred.mlCookie||cred.mlLinkbuilderCookie,etiqueta:cred.mlEtiqueta||cred.mlLinkbuilderEtiqueta,usuario:o.usuario};var p=null;try{p=await ml.produtoPorLinkMl(link,op,fetch)}catch(e){console.log('[revalidar-pr21] link erro='+(e&&e.message))}if(p&&num(p.preco)>0){por=num(p.preco);var de=num(p.precoAntigo||p.precoOriginal);o.preco=por;o.precoPor=por;if(de>por){o.precoAntigo=de;o.precoOriginal=de}if(p.titulo&&!o.titulo)o.titulo=p.titulo;if(p.imagem&&!o.imagem)o.imagem=p.imagem;console.log('[revalidar-pr21] ok de='+de+' por='+por+' link='+link);return}console.log('[revalidar-pr21] sem preco link='+link+' titulo='+(o.titulo||''))}catch(e){console.log('[revalidar-pr21] erro='+(e&&e.message))}throw new Error('Preco nao confirmado automaticamente pelo link; envio bloqueado para nao sair R$ 0,00')}async function coletar(a,d){if(!a||d>4)return;if(Array.isArray(a)){for(var i=0;i<a.length;i++)await coletar(a[i],d+1);return}if(typeof a==='object'){if(a.mensagem||a.link||a.titulo)await revalidar(a);var ks=Object.keys(a);for(var j=0;j<ks.length;j++){if(ks[j]==='precoSnapshot')continue;if(a[ks[j]]&&typeof a[ks[j]]==='object')await coletar(a[ks[j]],d+1)}}}['enviarOfertaPreview','enviarOferta','enviarIndividual','enviarLote'].forEach(function(nome){var orig=module.exports[nome];if(typeof orig==='function'&&!orig.__pr21){var fn=async function(){await coletar(Array.prototype.slice.call(arguments),0);return orig.apply(this,arguments)};fn.__pr21=true;module.exports[nome]=fn}});})();

/* PR24 base preview OG: PUBLIC_BASE_URL padrao Render para montar urlCurta */
;(function(){try{if(!process.env.PUBLIC_BASE_URL)process.env.PUBLIC_BASE_URL=process.env.RENDER_EXTERNAL_URL||'https://affiliatesync.onrender.com';console.log('[preview-base-pr24] base='+String(process.env.PUBLIC_BASE_URL).replace(/\/.*$/,''));}catch(e){}})();

/* PR27 texto atualizado */
;(function(){function atualizar(t){return t;} function atualizarLegado(t){if(typeof t!=='string'||!t)return t;var linhas=t.split('\n').filter(function(l){return !/loja oficial/i.test(l)&&!/link de afiliado|#publicidade/i.test(l)});var temUrg=linhas.some(function(l){return /corre|acaba|pode acabar/i.test(l)});if(!temUrg)linhas.push('','_Esta oferta pode acabar a qualquer momento!_');else{var visto=false;linhas=linhas.filter(function(l){if(/corre|acaba|pode acabar/i.test(l)){if(visto)return false;visto=true}return true}).map(function(l){return /corre|acaba|pode acabar/i.test(l)?'_'+l.replace(/^_+|_+$/g,'').trim()+'_':l})}var novo=linhas.join('\n').replace(/\n{3,}/g,'\n\n').trim();console.log('[texto-atualizado-pr27] urgencia=sim loja=nao');return novo}module.exports.__atualizarTextoPr27=atualizar;function instalar(){try{if(typeof sock==='undefined'||!sock||typeof sock.sendMessage!=='function'||sock.__textoPr27)return;var orig=sock.sendMessage.bind(sock);sock.sendMessage=async function(jid,conteudo,opcoes){try{if(conteudo&&typeof conteudo==='object'){if(typeof conteudo.text==='string')conteudo.text=atualizar(conteudo.text);if(typeof conteudo.caption==='string')conteudo.caption=atualizar(conteudo.caption)}}catch(e){}return orig(jid,conteudo,opcoes)};sock.__textoPr27=true}catch(e){}}instalar();var timer=setInterval(instalar,1000);if(timer&&timer.unref)timer.unref()})();



/* PR28: regra De repetido em outro link removida 2026-12-25 (apagava De real); proteger virou identidade */
;(function(){function proteger(t){return t}module.exports.__protegerDePr28=proteger;function instalar(){try{if(typeof sock==='undefined'||!sock||typeof sock.sendMessage!=='function'||sock.__dePr28)return;var orig=sock.sendMessage.bind(sock);sock.sendMessage=async function(jid,conteudo,opcoes){try{if(conteudo&&typeof conteudo==='object'){if(typeof conteudo.text==='string')conteudo.text=proteger(conteudo.text);if(typeof conteudo.caption==='string')conteudo.caption=proteger(conteudo.caption)}}catch(e){}return orig(jid,conteudo,opcoes)};sock.__dePr28=true}catch(e){}}instalar();var timer=setInterval(instalar,1000);if(timer&&timer.unref)timer.unref()})();



/* PR29 trava final externa */
;(function(){function proteger(t){return t}module.exports.__protegerDePr29=proteger;var meu=null;function instalar(){try{if(typeof sock==='undefined'||!sock||typeof sock.sendMessage!=='function')return;if(sock.__dePr29Instalado)return;var orig=sock.sendMessage;meu=async function(jid,conteudo,opts){try{if(conteudo&&typeof conteudo.text==='string')conteudo=Object.assign({},conteudo,{text:proteger(conteudo.text)});if(conteudo&&typeof conteudo.caption==='string')conteudo=Object.assign({},conteudo,{caption:proteger(conteudo.caption)});}catch(e){}return orig.call(sock,jid,conteudo,opts);};sock.__dePr29Instalado=true;sock.sendMessage=meu;}catch(e){}}instalar();var timer=setInterval(instalar,500);if(timer&&timer.unref)timer.unref();})();

/* PR31 decisao Lucas: De desativado todas rotas, so Por real atual */
;(function(){function semDe(t){return t;var antes=t;t=t.replace(/~De:?\s*R\$\s*[0-9.]+,[0-9]{2}~\n?/gi,'').replace(/^De:?\s*R\$\s*[0-9.]+,[0-9]{2}\n?/gmi,'').replace(/\n{3,}/g,'\n\n');if(t!==antes)console.log('[sem-de-pr31] De removido, so Por');return t;}module.exports.__semDePr31=semDe;var meu=null;function instalar(){try{if(typeof sock==='undefined'||!sock||typeof sock.sendMessage!=='function')return;if(sock.__semDePr31Instalado)return;var orig=sock.sendMessage;meu=async function(jid,conteudo,opts){try{if(conteudo&&typeof conteudo.text==='string')conteudo=Object.assign({},conteudo,{text:semDe(conteudo.text)});if(conteudo&&typeof conteudo.caption==='string')conteudo=Object.assign({},conteudo,{caption:semDe(conteudo.caption)});}catch(e){}return orig.call(sock,jid,conteudo,opts);};sock.__semDePr31Instalado=true;sock.sendMessage=meu;}catch(e){}}instalar();var timer=setInterval(instalar,500);if(timer&&timer.unref)timer.unref();})();

;/*pr34 dedupe por destino: teste libera reteste, oficial mantem*/(function(){try{var __origChave=chaveDedupe;chaveDedupe=function(modo,grupoJid,oferta){try{var cfg=lerConfig();var nomes=[];if(cfg.grupoJid===grupoJid&&cfg.grupoNome)nomes.push(cfg.grupoNome);var idx=(cfg.gruposJids||[]).indexOf(grupoJid);if(idx>=0&&cfg.gruposNomes&&cfg.gruposNomes[idx])nomes.push(cfg.gruposNomes[idx]);try{(cacheGrupos.grupos||[]).forEach(function(g){if(g&&(g.id===grupoJid||g.jid===grupoJid)&&(g.nome||g.name))nomes.push(g.nome||g.name);});}catch(e){}var ehTeste=nomes.some(function(n){return /teste/i.test(String(n));});if(ehTeste){console.log('[dedupe-pr34] destino teste libera reteste nome='+nomes.join(','));return __origChave(modo,grupoJid,oferta)+':reteste:'+Date.now()+':'+Math.random().toString(36).slice(2,8);}}catch(e){console.log('[dedupe-pr34] erro='+(e&&e.message));}return __origChave(modo,grupoJid,oferta);};}catch(e){}})();

;/*pr35 decisao Lucas: cancelar De, so Por real*/(function(){function semDe35(t){return t;} function semDe35Legado(t){var antes=t;var txt=String(t||'');var ehMl=/meli\.la|mercadolivre/i.test(txt);var ehShopee=/shopee/i.test(txt);if(ehMl&&!ehShopee){console.log('[sem-de-pr35] ML De explicito mantido');return t;}var out=String(t||'').split('\n').filter(function(l){return !/^\s*~?\*?De\s+R\$/.test(l);}).join('\n').replace(/\n{3,}/g,'\n\n');if(out!==antes)console.log('[sem-de-pr35] De removido, so Por real');return out;}module.exports.__semDePr35=semDe35;function instalar35(){try{if(!sock||!sock.sendMessage||sock.__semDePr35Instalado)return;var orig=sock.sendMessage.bind(sock);var meu=async function(jid,content,opts){try{if(content&&typeof content.text==='string')content=Object.assign({},content,{text:semDe35(content.text)});if(content&&typeof content.caption==='string')content=Object.assign({},content,{caption:semDe35(content.caption)});}catch(e){}return orig(jid,content,opts);};sock.__semDePr35Instalado=true;sock.sendMessage=meu;}catch(e){}}var timer35=setInterval(instalar35,300);if(timer35.unref)timer35.unref();instalar35();})();

/* Fila/lote formato central final (2026-12-25): camadas antigas depois do
   formatador tiravam o riscado do De e o titulo voltava com preco na fila.
   Ultima palavra e do ofertaFormato, igual ao Gerador. Sem enviar nada aqui. */
;(function () {
  var F = ofertaFormato;
  function fmtOferta(o) {
    if (Array.isArray(o)) { o.forEach(fmtOferta); return o; }
    if (o && typeof o === 'object') {
      F.aplicarFormatoOferta(o);
      ['ofertas', 'itens', 'fila', 'pendentes', 'lote'].forEach(function (k) { if (Array.isArray(o[k])) o[k].forEach(fmtOferta); });
      if (o.oferta && typeof o.oferta === 'object') fmtOferta(o.oferta);
    }
    return o;
  }
  var montarBase = module.exports.montarPayloadOferta;
  if (typeof montarBase === 'function') module.exports.montarPayloadOferta = function (oferta, opcoes) {
    fmtOferta(oferta);
    return F.aplicarFormatoPayload(montarBase(oferta, opcoes), oferta);
  };
  var aplicarBase = module.exports.aplicarPreviewCompartilhado;
  if (typeof aplicarBase === 'function') module.exports.aplicarPreviewCompartilhado = function (oferta, opcoes) {
    fmtOferta(oferta);
    var r = aplicarBase(oferta, opcoes);
    if (r && r.payload) r.payload = F.aplicarFormatoPayload(r.payload, oferta);
    return r;
  };
  ['enviarLote', 'enviarOfertaPreview'].forEach(function (nome) {
    var orig = module.exports[nome];
    if (typeof orig !== 'function') return;
    module.exports[nome] = function () {
      Array.prototype.slice.call(arguments).forEach(fmtOferta);
      return orig.apply(this, arguments);
    };
  });
})();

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
  async function reconfirmar(o, buscar, usuarioOpcoes){
    if(o&&(o.simuladaHomologacao===true||o.origem==='simulacao-homologacao'))return o;
    var link=linkMl(o);
    if(!link) return o;
    var produto=null;
    try{
      if(buscar){ produto=await buscar(link,o); }
      else{
        var ml=require('./mercadolivreApi');
        var cred={};
        try{ cred=await require('./credenciaisUsuario').obterAsync(usuarioOpcoes||o.usuario||o._usuario)||{}; }catch(e){}
        var r=await ml.produtoPorLinkMl(link,{
          cookie:cred.mlCookie||cred.mlLinkbuilderCookie,
          etiqueta:cred.mlEtiqueta||cred.mlLinkbuilderEtiqueta,
          usuario:usuarioOpcoes||o.usuario||o._usuario
        },fetch);
        produto=r&&(r.produto||(r.produtos&&r.produtos[0]));
      }
    }catch(e){ produto=null; }
    var por=num(produto&&(produto.preco!=null?produto.preco:produto.precoAtual));
    if(!por){
      throw erroCodigo('preco_nao_encontrado','Preço do Mercado Livre não confirmado (não encontrado) agora para "'+String(o.titulo||o.nome||'oferta').slice(0,60)+'". Envio bloqueado para não sair valor errado; tente de novo em instantes.');
    }
    var de=num(produto&&(produto.precoAntigo||produto.precoOriginal));
    // OS-001A: identidade e preco aprovado nao mudam em silencio.
    var idAprovado=String(o.itemId||o.id||'').toUpperCase(), idAtual=String((produto&&(produto.itemId||produto.id))||'').toUpperCase();
    if(idAprovado.indexOf('MLB')===0&&idAtual.indexOf('MLB')!==0) throw erroCodigo('identidade_nao_confirmada','Identidade do anuncio nao confirmada na reconfirmacao; envio bloqueado.'); if(idAprovado.indexOf('MLB')===0&&idAtual.indexOf('MLB')===0&&idAprovado!==idAtual) throw erroCodigo('identidade_divergente','O link do Mercado Livre aponta para outro anúncio; envio bloqueado.');
    var porAprovado=num(o.preco!=null?o.preco:(o.precoAtual!=null?o.precoAtual:o.precoPor));
    if(porAprovado&&Math.round(porAprovado*100)!==Math.round(por*100)) /* OS-001A ajuste CTO: centavos inteiros, sem tolerancia */ throw erroCodigo('preco_alterado','O preço mudou desde a aprovação (aprovado R$ '+porAprovado.toFixed(2).replace('.',',')+', atual R$ '+por.toFixed(2).replace('.',',')+'); precisa de nova aprovação.');
    var deAprovado=num(o.precoAntigo||o.precoOriginal);
    if(deAprovado>porAprovado&&!(de>por)){
      // De nao lido na reconfirmacao != De alterado: Por/condicao
      // comprovados permitem nova versao somente com Por, mediante
      // nova aprovacao; nunca modificar a aprovada em silencio.
      console.log('[ml-valores-exatos] de_nao_reconfirmado deAprovado='+deAprovado+' deAtual=ausente fonteDe='+(produto&&produto.fonteDe||'ausente'));
      throw erroCodigo('de_nao_reconfirmado','O preço De não foi reconfirmado na página do anúncio (não é prova de mudança); precisa de nova aprovação, podendo aprovar nova versão somente com o Por.',{novaVersaoSomentePor:{preco:por,condicaoPagamento:(produto&&produto.condicaoPagamento)||null,precoAlternativo:(produto&&produto.precoAlternativo)||null,parcelas:(produto&&produto.parcelas)||null}});
    }
    if(deAprovado>porAprovado&&de>por&&Math.round(de*100)!==Math.round(deAprovado*100)){
      console.log('[ml-valores-exatos] de_alterado deAprovado='+deAprovado+' deAtual='+de+' fonteDe='+(produto&&produto.fonteDe||'pagina-ml'));
      throw erroCodigo('de_alterado','O preço De mudou desde a aprovação (aprovado R$ '+deAprovado.toFixed(2).replace('.',',')+', atual R$ '+de.toFixed(2).replace('.',',')+'); precisa de nova aprovação.');
    }
    var altAprovado=num(o.precoAlternativo||(o.condicaoPagamento&&o.condicaoPagamento.precoAlternativo)||(o.precoSnapshot&&o.precoSnapshot.precoAlternativoCentavos?o.precoSnapshot.precoAlternativoCentavos/100:0));
    var altAtual=num(produto&&(produto.precoAlternativo||(produto.condicaoPagamento&&produto.condicaoPagamento.precoAlternativo)));
    if(altAprovado&&!altAtual) throw erroCodigo('condicao_nao_reconfirmada','O preco alternativo aprovado nao foi reconfirmado; precisa de nova aprovacao.');
    if(altAprovado&&altAtual&&Math.round(altAprovado*100)!==Math.round(altAtual*100)) throw erroCodigo('preco_alternativo_alterado','O preco alternativo mudou desde a aprovacao (aprovado R$ '+altAprovado.toFixed(2).replace('.',',')+', atual R$ '+altAtual.toFixed(2).replace('.',',')+'); precisa de nova aprovacao.');
    if(o.precoSnapshot&&o.mensagemAprovada){
      var motorCmp=require('./precoMotor');
      var atualSnap=motorCmp.normalizarOferta(Object.assign({},o,produto,{preco:por,precoAntigo:de>por?de:null,precoOriginal:de>por?de:null,condicaoPagamento:(produto&&produto.condicaoPagamento)||null,precoAlternativo:altAtual||null,parcelas:(produto&&produto.parcelas)||null,percentualOff:(produto&&produto.percentualOff)||null,percentualComprovado:Boolean(produto&&produto.percentualOff),fontePercentual:(produto&&produto.fontePercentual)||null,linkAfiliado:o.precoSnapshot.linkAfiliado,_usuario:o._usuario||o.usuario}));
      var cmpAprovado=motorCmp.compararAprovado(o.precoSnapshot,atualSnap);
      if(!cmpAprovado.ok) throw erroCodigo('exige_nova_aprovacao','Dados reconfirmados divergem do aprovado ('+cmpAprovado.divergencias.join(', ')+'); precisa de nova aprovacao.',{divergencias:cmpAprovado.divergencias});
      o.etapaOferta='reconfirmada'; o.__snapshotReconfirmado=atualSnap;
      return o;
    }
    o.preco=por; o.precoAtual=por; o.precoPor=por;
    if(de>por){ o.precoAntigo=de; o.precoOriginal=de; }
    else{ o.precoAntigo=null; o.precoOriginal=null; }
    // OS-001B: condicao de pagamento reconfirmada junto com o preco.
    var condAprovada=o.condicaoPagamento&&(o.condicaoPagamento.tipo||o.condicaoPagamento);
    var condAtual=produto&&produto.condicaoPagamento&&(produto.condicaoPagamento.tipo||produto.condicaoPagamento);
    if(String(condAprovada||'')!==String(condAtual||'')){
      if(condAprovada&&!condAtual) throw erroCodigo('condicao_nao_reconfirmada','A condição de pagamento aprovada não foi reconfirmada na página do anúncio; precisa de nova aprovação.');
      throw erroCodigo('condicao_alterada','A condição de pagamento mudou desde a aprovação; precisa de nova aprovação.');
    }
    var parcAprovada=o.condicaoPagamento&&o.condicaoPagamento.parcelas;
    var parcAtual=produto&&produto.condicaoPagamento&&produto.condicaoPagamento.parcelas;
    if(JSON.stringify(parcAprovada||null)!==JSON.stringify(parcAtual||null)) throw erroCodigo(parcAprovada&&!parcAtual?'condicao_nao_reconfirmada':'condicao_alterada','O parcelamento não foi reconfirmado igual ao aprovado; precisa de nova aprovação.');
    o.condicaoPagamento=(produto&&produto.condicaoPagamento)||null;
    o.precoAlternativo=(produto&&produto.precoAlternativo)||null;
    o.parcelas=(produto&&produto.parcelas)||(parcAtual||null);
    if(produto&&produto.percentualOff){o.percentualOff=produto.percentualOff;o.percentualComprovado=true;o.fontePercentual=produto.fontePercentual||'pagina-ml';}
    var cupom=String(o.cupom||o.codigoCupom||o.coupon||'').trim();
    if(/^(nenhum|sem cupom)$/i.test(cupom))cupom='';
    if(!cupom){var mc=String(o.mensagemPronta||o.mensagem||o.mensagemPreview||o.texto||'').match(/^[ \t]*Cupom:[ \t]*([A-Za-z0-9_-]+)[ \t]*$/im);if(mc&&!/^(nenhum|sem)$/i.test(mc[1]))cupom=mc[1];}
    var reconstruida=[String(o.titulo||o.nome||'').trim(),cupom?('Cupom: '+cupom):'',link,'Esta oferta pode acabar a qualquer momento!'].filter(Boolean).join('\n\n');
    ['mensagemPronta','mensagem','mensagemPreview','texto','msg'].forEach(function(k){
      if(typeof o[k]==='string'&&o[k]) o[k]=reconstruida;
    });
    console.log('[ml-valores-exatos] reconfirmado de='+(de>por?de:0)+' por='+por);
    return o;
  }
  module.exports.__reconfirmarMlParaTeste=reconfirmar;
  ['enviarLote','enviarOfertaPreview'].forEach(function(nome){
    var orig=module.exports[nome];
    if(typeof orig!=='function'||orig.__valoresExatos) return;
    var fn=async function(){
      var args=Array.prototype.slice.call(arguments);
      var usuarioOpcoes=args[1]&&args[1].usuario;
      if(nome!=='enviarLote'||!Array.isArray(args[0])){
        if(args[0]&&typeof args[0]==='object') await reconfirmar(args[0],null,usuarioOpcoes);
        return orig.apply(this,args);
      }
      var puladas=[],restantes=[];
      for(var i=0;i<args[0].length;i++){
        var oferta=args[0][i];
        if(usuarioOpcoes&&oferta&&typeof oferta==='object') oferta.usuario=usuarioOpcoes;
        try{
          if(oferta&&typeof oferta==='object') await reconfirmar(oferta,null,usuarioOpcoes);
          restantes.push(oferta);
        }catch(e){
          puladas.push({titulo:(oferta&&(oferta.titulo||oferta.nome))||'',status:'preco_nao_confirmado',pulada:true,motivo:'preco_nao_confirmado'});
        }
      }
      if(!puladas.length) return orig.apply(this,args);
      var resultado;
      if(restantes.length){
        args[0]=restantes;
        resultado=await orig.apply(this,args);
      }else{
        resultado={ok:true,resultados:[],resumo:{selecionadas:0,enviadas:0,puladas:0,erros:0}};
      }
      resultado.resultados=puladas.concat(resultado.resultados||[]);
      resultado.resumo=resultado.resumo||{};
      resultado.resumo.selecionadas=(resultado.resumo.selecionadas||restantes.length)+puladas.length;
      resultado.resumo.puladas=(resultado.resumo.puladas||0)+puladas.length;
      resultado.mensagem='Lote concluido: '+(resultado.resumo.enviadas||0)+' enviada(s), '+resultado.resumo.puladas+' pulada(s) e '+(resultado.resumo.erros||0)+' erro(s), de '+resultado.resumo.selecionadas+' selecionada(s).';
      if(resultado.resumo.mensagem) resultado.resumo.mensagem=resultado.mensagem;
      return resultado;
    };
    fn.__valoresExatos=true;
    module.exports[nome]=fn;
  });
})();

// OS-001B P0: utilidades legadas delegam ao motor central (sem travas
// empilhadas reescrevendo payload aprovado).
;(function () {
  const formato = require('./ofertaFormato');
  function normalizarCentral(texto, oferta) {
    const o = Object.assign({}, oferta || {});
    if (!o.titulo && o.nome) o.titulo = o.nome;
    if (o.precoOriginal != null && o.precoAntigo == null) o.precoAntigo = o.precoOriginal;
    const link = o.linkAfiliado || o.link || '';
    if (/meli\.la|mercadolivre/i.test(link) && o.precoAntigo != null) o.deComprovado = true;
    if (/shopee/i.test(link)) { delete o.precoAntigo; delete o.precoOriginal; o.deComprovado = false; }
    return formato.formatarMensagemOferta(texto, o);
  }
  module.exports.normalizarTextoOferta = normalizarCentral;
  module.exports.limparTextoOferta = normalizarCentral;
  module.exports.__semDePr35 = function (t) {
    const txt = String(t || '');
    if (/meli\.la|mercadolivre/i.test(txt)) return txt;
    if (/shopee/i.test(txt)) return txt.split('\n').filter((l) => !/^\s*~?\*?De\s+R\$/.test(l)).join('\n').replace(/\n{3,}/g, '\n\n');
    return txt;
  };
})();
