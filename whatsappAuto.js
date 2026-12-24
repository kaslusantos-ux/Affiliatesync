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
const alertasAcesso = require('./alertasAcesso');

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
  const textoUmLink = normalizarTextoUmLinkShopee(texto, link); return { payload: imagem ? { image: { url: imagem }, caption: textoUmLink } : { text: textoUmLink }, preview: false, motivo: motivoPreview }; } function montarPayloadOferta(oferta, opcoes) { return aplicarPreviewCompartilhado(oferta, opcoes).payload;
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
  const cfg = lerConfig();
  if (!cfg.enabled) throw new Error('Envio automatico desligado. Ligue a chave primeiro, ciente do risco de banimento.');
  if (sock && (estadoConexao === 'conectado' || estadoConexao === 'aguardando_qr')) return status();
  garantirDir();
  ultimoErro = '';
  const baileys = await import('@whiskeysockets/baileys'); baileysLib = baileys;
  const QRCode = require('qrcode');
  const makeWASocket = baileys.default;
  desconexaoManual = false; const usarSessaoCriptografada = sessaoCriptografada.configurado(); sessaoInfo.fonte = usarSessaoCriptografada ? 'supabase-criptografada' : 'local'; let auth; try { auth = usarSessaoCriptografada ? await sessaoCriptografada.criarAuthStateCriptografado({ id: process.env.HOMOLOGACAO === "1" ? "homologacao-principal" : "principal" }) : await baileys.useMultiFileAuthState(DIR_SESSAO); } catch (e) { estadoConexao = "desconectado"; qrPendente = false; qrDataUrl = null; ultimoErro = mensagemQrNaoGerado("sessão do WhatsApp", e); registrarErro("whatsapp-auto/conectar antes do QR", ultimoErro); throw new Error(ultimoErro); }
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
      return lista.map((item) => ({ id: item.id, status: lerLog().some((r) => r.chave === item.id && (r.status === "enviada" || r.status === "enviando" || r.status === "duvidosa" || r.status === "simulada")) ? "enviada" : "pendente" }));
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

function resumoFeedbackLote(e){var r=e.resultados||[];var enviadas=r.filter(function(x){return x.status==='enviada'||x.status==='simulada';}).length;var puladas=r.filter(function(x){return x.pulada;}).length;var erros=r.filter(function(x){return x.status==='erro';}).length;var restantesHoje=Math.max(0,e.limiteDiario-e.contadorDiario);var mensagem=(!enviadas&&restantesHoje===0)?'Nada foi enviado: limite diario atingido. '+e.selecionadas+' selecionada(s), limite de '+e.limiteDiario+' por dia, contador diario do servidor em '+e.contadorDiario+' e 0 restantes hoje. Nenhuma oferta foi disparada agora.':'Lote concluido: '+enviadas+' enviada(s), '+puladas+' pulada(s) e '+erros+' erro(s), de '+e.selecionadas+' selecionada(s). Limite diario: '+e.limiteDiario+'; contador diario: '+e.contadorDiario+'; restantes hoje: '+restantesHoje+'.';return{selecionadas:e.selecionadas,enviadas:enviadas,puladas:puladas,erros:erros,limiteDiario:e.limiteDiario,contadorDiario:e.contadorDiario,restantesHoje:restantesHoje,mensagem:mensagem};;}async function enviarOfertaPreview(oferta, opcoes) {   opcoes = opcoes || {};   if (processando) throw new Error('Ja existe um envio em andamento. Aguarde concluir.');   if (estadoConexao !== 'conectado' || !sock) throw new Error('WhatsApp desconectado: reconecte antes de enviar a oferta.');   var grupoJid = String(opcoes.grupoJid || '').trim();   var grupoNome = String(opcoes.grupoNome || '').trim();   if (!grupoJid.endsWith('@g.us') || !grupoNome) throw new Error('Destino explicito nao informado para o envio manual.');   var grupos = await listarGrupos();   var grupo = grupos.find(function (g) { return g.jid === grupoJid; });   if (!grupo) throw new Error('Grupo de destino nao encontrado na lista atual do WhatsApp.');   if (normalizarNomeGrupo(grupo.nome) !== normalizarNomeGrupo(grupoNome)) throw new Error('Destino divergente: confira o grupo selecionado antes de enviar.');   var ofertaEnvio = Object.assign({}, oferta || {});   if (!ofertaEnvio.thumbnailBuffer && ofertaEnvio.imagem) {     try {       var thumbUrl = String(ofertaEnvio.imagem).replace(/_tn\.(jpg|jpeg|png|webp)$/i, '.$1');       var thumbResp = await fetch(thumbUrl);       if (thumbResp.ok) {         var thumbBuf = Buffer.from(await thumbResp.arrayBuffer());         if (thumbBuf.length > 500) ofertaEnvio.thumbnailBuffer = thumbBuf;       }     } catch (e) {}   }   var payload = await prepararPreviewHq(montarPayloadOferta(ofertaEnvio, { textoPuro: true }));   if (!payload || !payload.linkPreview) throw new Error('Preview clicavel nao foi gerado; envio bloqueado para nao mandar a foto antiga.');   processando = true;   try {     var resultado = await sock.sendMessage(grupoJid, payload);     registrarLog({ modo: 'real', usuario: ofertaEnvio._usuario || null, ofertaId: ofertaEnvio.id || null, titulo: ofertaEnvio.titulo || '', grupoJid: grupoJid, grupoNome: grupo.nome, status: 'enviada', rota: opcoes.rota || 'manual-preview', link: ofertaEnvio.linkAfiliado || ofertaEnvio.link || '' });     return { ok: true, preview: true, grupoJid: grupoJid, grupoNome: grupo.nome, mensagemId: resultado && resultado.key ? resultado.key.id : null };   } finally { processando = false; } } async function enviarLote(ofertas, opcoes) { const cfg = lerConfig(); const simulacao = Boolean(opcoes && opcoes.simulacao); opcoes = Object.assign({}, opcoes || {}, { rota: (opcoes && opcoes.rota) || 'lote-automatico' }); opcoes = Object.assign({}, opcoes || {}, { rota: (opcoes && opcoes.rota) || 'lote-automatico' });
  
  const modo = simulacao ? "simulacao" : "real";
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
      deveParar: () => pararFila || (!(opcoes && opcoes.ignorarPausa) && lerConfig().pausado),
      antesDeEnviar: async (item) => {
        if (opcoes && opcoes.pularVerificacaoPreco) return true; if (!verificarOferta) return true;
        try { return Boolean(await verificarOferta(item.oferta)); } catch (e) { return false; }
      },
      enviar: async (item) => {
        if (item.oferta && typeof item.oferta === 'object' && !Buffer.isBuffer(item.oferta.thumbnailBuffer)) { const imagem = imagemOferta(item.oferta); if (imagem) { try { let resposta = await fetch(imagem.includes('susercontent.com') && !imagem.endsWith('_tn') && !imagem.includes('?') ? imagem + '_tn' : imagem); if (!resposta.ok && imagem.includes('susercontent.com')) resposta = await fetch(imagem); if (resposta.ok) item.oferta.thumbnailBuffer = Buffer.from(await resposta.arrayBuffer()); } catch (e) { console.error('[WhatsApp auto] thumbnail preview:', e && e.message); } } } let payload = montarPayloadOferta(item.oferta, { textoPuro: Boolean(opcoes && opcoes.textoPuro) });
        if (simulacao) { payload = await prepararPreviewHq(payload); return payload; }
        if (pararFila || (!(opcoes && opcoes.ignorarPausa) && lerConfig().pausado)) { const erroPausa = new Error("Envio pausado antes de enviar esta oferta."); erroPausa.codigo = "PAUSADO_ANTES_DO_ENVIO"; throw erroPausa; }
        payload = await prepararPreviewHq(payload); const destinos = gruposDestino(cfg); let enviadosDestino = 0; let ultimoErroDestino = null; for (let iDestino = 0; iDestino < destinos.length; iDestino++) { if (iDestino > 0) { if (pararFila || (!(opcoes && opcoes.ignorarPausa) && lerConfig().pausado)) break; await esperar((cfg.intervaloSegundos || 0) * 1000); } try { await sock.sendMessage(destinos[iDestino], payload); enviadosDestino++; } catch (eDestino) { ultimoErroDestino = eDestino; } } if (!enviadosDestino && ultimoErroDestino) throw ultimoErroDestino;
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
        motivo: r.motivo || undefined, payload: r.payload ? { text: r.payload.text, linkPreview: r.payload.linkPreview ? Object.assign({}, r.payload.linkPreview, { jpegThumbnail: Boolean(r.payload.linkPreview.jpegThumbnail) }) : null } : null })) };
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
  function validar(o={}){if(ehMl(campos(o))&&!meliDe(o))throw new Error('Envio bloqueado: link meli.la da Bárbara não foi gerado. Não será enviado link longo do Mercado Livre.');}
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


/* Bloco D (issue 123, homologacao): formato Rafael e preview sem pagina intermediaria.
Mecanismo: o WhatsApp/Baileys usa linkPreviewInfo (matched-text, canonicalUrl, title, description, thumbnail).
Aqui matched-text e canonicalUrl sao o proprio link de afiliado original (sem /oferta/<token> e sem link alterado),
title fica vazio (sem titulo automatico repetido) e description e somente o convite para abrir. */
;(function(){
function semEmojis(t){return String(t||'').replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F\u200D]/gu,'').replace(/\s+/g,' ').trim();}
function precoTxt(v){if(v==null||v==='')return '';var s=String(v).trim();if(/R\$/.test(s))return s.replace(/\s+/g,' ');var n=Number(s.replace(/[^0-9,.-]/g,'').replace(/\.(?=\d{3})/g,'').replace(',','.'));return isFinite(n)&&n>0?'R$ '+n.toFixed(2).replace('.',','):s;}
function formatarMensagemBlocoD(oferta,textoOriginal){
 oferta=oferta||{};var texto=String(textoOriginal||oferta.texto||oferta.mensagem||'');
 var linhas=texto.split(/\r?\n/).map(function(l){return l.trim();}).filter(Boolean).filter(function(l){return !/Descontinhos da Babi/i.test(l);});
 var link=String(oferta.linkAfiliado||oferta.link||oferta.url||'').trim();
 if(!link){var m=texto.match(/https?:\/\/[^\s"'<>]+/);link=m?m[0]:'';}
 var titulo=semEmojis(oferta.titulo||oferta.nome||'').replace(/^\*+|\*+$/g,'');
 if(!titulo){var cand=linhas.find(function(l){return !/https?:\/\//.test(l)&&!/R\$/.test(l)&&!/^(de|por)\b/i.test(l)&&!/loja oficial|vendedor/i.test(l)&&!/pode acabar|corre|aproveita/i.test(l);});titulo=semEmojis(cand||'').replace(/^\*+|\*+$/g,'');}
 var de=precoTxt(oferta.precoDe!=null?oferta.precoDe:(oferta.precoOriginal!=null?oferta.precoOriginal:oferta.precoAntigo));
 var por=precoTxt(oferta.precoPor!=null?oferta.precoPor:(oferta.preco!=null?oferta.preco:oferta.price));
 if(!de||!por){var precos=texto.match(/R\$\s*[0-9.]+,[0-9]{2}/g)||[];if(precos.length>=2){de=de||precos[0];por=por||precos[precos.length-1];}else if(precos.length===1){por=por||precos[0];}}
 var urgencia=semEmojis(oferta.urgencia||'').replace(/^_+|_+$/g,'');
 if(!urgencia){var u=linhas.find(function(l){return /pode acabar|corre|aproveita|ultimas|últimas/i.test(l);});urgencia=semEmojis(u||'Esta oferta pode acabar a qualquer momento!').replace(/^_+|_+$/g,'');}
 var blocos=[];if(titulo)blocos.push('*'+titulo+'*');
 if(de&&por&&de!==por)blocos.push('~De: '+de+'~ *Por: '+por+'*');else if(por)blocos.push('*Por: '+por+'*');
 if(link)blocos.push('🔗 '+link);
 if(urgencia)blocos.push('_'+urgencia+'_');
 return blocos.join('\n\n');
}
function ajustarPayload(payload,oferta){
 if(!payload||typeof payload!=='object')return payload;
 var link=String((oferta&&(oferta.linkAfiliado||oferta.link||oferta.url))||'').trim();
 var textoAtual=payload.text||payload.caption||'';
 if(!link){var m=String(textoAtual).match(/https?:\/\/[^\s"'<>]+/);link=m?m[0]:'';}
 var novo=formatarMensagemBlocoD(oferta||{},textoAtual);
 if(novo){if(typeof payload.text==='string')payload.text=novo;if(typeof payload.caption==='string')payload.caption=novo;}
 if(link&&payload.linkPreviewInfo){payload.linkPreviewInfo['matched-text']=link;payload.linkPreviewInfo.canonicalUrl=link;payload.linkPreviewInfo.title='';payload.linkPreviewInfo.description='👆 Toque para abrir 👆';}
 return payload;
}
if(typeof aplicarPreviewCompartilhado==='function'){var origPreview=aplicarPreviewCompartilhado;aplicarPreviewCompartilhado=function(oferta,opcoes){var r=origPreview(oferta,opcoes);if(r&&typeof r==='object'){ajustarPayload(r.payload,oferta);var link=String((oferta&&(oferta.linkAfiliado||oferta.link||oferta.url))||'');if(link)r.urlOg=link;r.titulo='';r.descricao='👆 Toque para abrir 👆';}return r;};if(module.exports)module.exports.aplicarPreviewCompartilhado=aplicarPreviewCompartilhado;}
if(typeof montarPayloadOferta==='function'){var origPayload=montarPayloadOferta;montarPayloadOferta=function(oferta,opcoes){var p=origPayload(oferta,opcoes);return ajustarPayload(p,oferta);};if(module.exports)module.exports.montarPayloadOferta=montarPayloadOferta;}
if(module.exports){module.exports.formatarMensagemBlocoD=formatarMensagemBlocoD;module.exports.semEmojisBlocoD=semEmojis;}
})();

/* Bloco D ajuste: texto da rota manda em titulo/preco; HQ tambem sem intermediaria. */
;(function(){
function semE(t){return String(t||'').replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F\u200D]/gu,'').replace(/\s+/g,' ').trim();}
function formatar(oferta,texto){
 oferta=oferta||{};texto=String(texto||oferta.texto||oferta.mensagem||'');
 var linhas=texto.split(/\r?\n/).map(function(l){return l.trim();}).filter(Boolean).filter(function(l){return !/Descontinhos da Babi/i.test(l);});
 var link=String(oferta.linkAfiliado||oferta.link||oferta.url||'').trim();if(!link){var m=texto.match(/https?:\/\/[^\s"'<>]+/);link=m?m[0]:'';}
 var cand=linhas.find(function(l){return !/https?:\/\//.test(l)&&!/R\$/.test(l)&&!/^(de|por)\b/i.test(l)&&!/loja oficial|vendedor/i.test(l)&&!/pode acabar|corre|aproveita/i.test(l);});
 var titulo=semE(cand||oferta.titulo||oferta.nome||'').replace(/^\*+|\*+$/g,'');
 var precos=texto.match(/R\$\s*[0-9.]+,[0-9]{2}/g)||[];var de='',por='';
 if(precos.length>=2){de=precos[0];por=precos[precos.length-1];}else if(precos.length===1){por=precos[0];}
 if(!por&&oferta.preco)por=String(oferta.preco);if(!de&&oferta.precoDe)de=String(oferta.precoDe);
 var u=linhas.find(function(l){return /pode acabar|corre|aproveita/i.test(l);});var urgencia=semE(u||oferta.urgencia||'Esta oferta pode acabar a qualquer momento!').replace(/^_+|_+$/g,'');
 var b=[];if(titulo)b.push('*'+titulo+'*');if(de&&por&&de!==por)b.push('~De: '+de+'~ *Por: '+por+'*');else if(por)b.push('*Por: '+por+'*');if(link)b.push('🔗 '+link);if(urgencia)b.push('_'+urgencia+'_');return b.join('\n\n');
}
function ajustar(p,oferta){if(!p||typeof p!=='object')return p;var novo=formatar(oferta||{},(oferta&&(oferta.texto||oferta.mensagem))||p.text||p.caption||'');if(novo){if(typeof p.text==='string')p.text=novo;if(typeof p.caption==='string')p.caption=novo;}
 var link=String((oferta&&(oferta.linkAfiliado||oferta.link||oferta.url))||'');if(!link){var m=String(p.text||p.caption||'').match(/https?:\/\/[^\s"'<>]+/);link=m?m[0]:'';}
 if(link&&p.linkPreviewInfo){p.linkPreviewInfo['matched-text']=link;p.linkPreviewInfo.canonicalUrl=link;p.linkPreviewInfo.title='';p.linkPreviewInfo.description='👆 Toque para abrir 👆';}
 if(link&&p.linkPreview){p.linkPreview['matched-text']=link;p.linkPreview['canonical-url']=link;p.linkPreview.title='';p.linkPreview.description='👆 Toque para abrir 👆';}return p;}
if(typeof aplicarPreviewCompartilhado==='function'){var ant=aplicarPreviewCompartilhado;aplicarPreviewCompartilhado=function(oferta,opcoes){var r=ant(oferta,opcoes);if(r&&typeof r==='object'){ajustar(r.payload,oferta);var txt=String((oferta&&(oferta.texto||oferta.mensagem))||'');var linhas=txt.split(/\r?\n/).map(function(l){return l.trim();}).filter(Boolean);var cand=linhas.find(function(l){return !/https?:\/\//.test(l)&&!/R\$/.test(l)&&!/loja oficial/i.test(l)&&!/pode acabar/i.test(l);});if(cand)r.titulo=semE(cand).replace(/^\*+|\*+$/g,'');var precos=txt.match(/R\$\s*[0-9.]+,[0-9]{2}/g)||[];var loja=(oferta&&oferta.loja)||'';if(!loja){var lm=txt.match(/Loja Oficial:\s*([^\n]+)/i);loja=lm?semE(lm[1]):'';}if(loja&&precos.length)r.descricao=loja+' - '+precos[precos.length-1];}return r;};module.exports.aplicarPreviewCompartilhado=aplicarPreviewCompartilhado;}
if(typeof montarPayloadOferta==='function'){var antP=montarPayloadOferta;montarPayloadOferta=function(oferta,opcoes){return ajustar(antP(oferta,opcoes),oferta);};module.exports.montarPayloadOferta=montarPayloadOferta;}
if(typeof montarPreviewHq==='function'){var antH=montarPreviewHq;montarPreviewHq=function(payload,info){info=Object.assign({},info||{});var matched=info['matched-text']||info.matchedText||'';info.title='';info.description='👆 Toque para abrir 👆';if(matched)info['canonical-url']=matched;var p=antH(payload,info);if(p&&p.linkPreview){if(matched){p.linkPreview['matched-text']=matched;p.linkPreview['canonical-url']=matched;}p.linkPreview.title='';p.linkPreview.description='👆 Toque para abrir 👆';}return p;};module.exports.montarPreviewHq=montarPreviewHq;}
if(typeof prepararPreviewHq==='function'){var antPH=prepararPreviewHq;prepararPreviewHq=async function(){var p=await antPH.apply(null,arguments);if(p&&p.linkPreview){var matched=p.linkPreview['matched-text']||'';if(matched)p.linkPreview['canonical-url']=matched;p.linkPreview.title='';p.linkPreview.description='👆 Toque para abrir 👆';}return p;};module.exports.prepararPreviewHq=prepararPreviewHq;}
module.exports.formatarMensagemBlocoD=formatar;
})();

/* Bloco D ajuste 2: campo msg, precoOriginal numerico, nao formatar mensagem sem link/preco. */
;(function(){
function semE(t){return String(t||'').replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F\u200D]/gu,'').replace(/\s+/g,' ').trim();}
function preco(v){if(v==null||v==='')return '';var s=String(v).trim();if(/R\$/.test(s))return s;var n=Number(s.replace(',','.'));return isFinite(n)&&n>0?'R$ '+n.toFixed(2).replace('.',','):s;}
function textoDe(o){return String((o&&(o.texto||o.mensagem||o.msg))||'');}
function formatar(oferta,texto){oferta=oferta||{};texto=String(texto||textoDe(oferta)||'');
 var link=String(oferta.linkAfiliado||oferta.link||oferta.url||'').trim();if(!link){var m=texto.match(/https?:\/\/[^\s"'<>]+/);link=m?m[0]:'';}
 var precos=texto.match(/R\$\s*[0-9.]+,[0-9]{2}/g)||[];
 if(!link&&!precos.length&&!oferta.preco)return texto;
 var linhas=texto.split(/\r?\n/).map(function(l){return l.trim();}).filter(Boolean).filter(function(l){return !/Descontinhos da Babi/i.test(l);});
 var cand=linhas.find(function(l){return !/https?:\/\//.test(l)&&!/R\$/.test(l)&&!/^(de|por)\b/i.test(l)&&!/loja oficial|vendedor/i.test(l)&&!/pode acabar|corre|aproveita/i.test(l)&&!/%\s*OFF/i.test(l);});
 var titulo=semE(cand||oferta.titulo||oferta.nome||'').replace(/^\*+|\*+$/g,'');
 var de='',por='';if(precos.length>=2){de=precos[0];por=precos[precos.length-1];}else if(precos.length===1){por=precos[0];}
 if(!de)de=preco(oferta.precoDe!=null?oferta.precoDe:(oferta.precoOriginal!=null?oferta.precoOriginal:oferta.precoAntigo));
 if(!por)por=preco(oferta.precoPor!=null?oferta.precoPor:oferta.preco);
 var u=linhas.find(function(l){return /pode acabar|corre|aproveita/i.test(l);});var urgencia=semE(u||oferta.urgencia||'Esta oferta pode acabar a qualquer momento!').replace(/^_+|_+$/g,'');
 var b=[];if(titulo)b.push('*'+titulo+'*');if(de&&por&&de!==por)b.push('~De: '+de+'~ *Por: '+por+'*');else if(por)b.push('*Por: '+por+'*');if(link)b.push('🔗 '+link);if(urgencia)b.push('_'+urgencia+'_');return b.join('\n\n');}
function ajustar(p,oferta){if(!p||typeof p!=='object')return p;var base=textoDe(oferta)||p.text||p.caption||'';var novo=formatar(oferta||{},base);if(novo&&novo!==base||novo){if(typeof p.text==='string')p.text=novo;if(typeof p.caption==='string')p.caption=novo;}
 var link=String((oferta&&(oferta.linkAfiliado||oferta.link||oferta.url))||'');if(!link){var m=String(p.text||p.caption||'').match(/https?:\/\/[^\s"'<>]+/);link=m?m[0]:'';}
 if(link&&p.linkPreviewInfo){p.linkPreviewInfo['matched-text']=link;p.linkPreviewInfo.canonicalUrl=link;p.linkPreviewInfo.title='';p.linkPreviewInfo.description='👆 Toque para abrir 👆';}
 if(link&&p.linkPreview){p.linkPreview['matched-text']=link;p.linkPreview['canonical-url']=link;p.linkPreview.title='';p.linkPreview.description='👆 Toque para abrir 👆';}return p;}
if(typeof aplicarPreviewCompartilhado==='function'){var ant=aplicarPreviewCompartilhado;aplicarPreviewCompartilhado=function(oferta,opcoes){var r=ant(oferta,opcoes);if(r&&typeof r==='object')ajustar(r.payload,oferta);return r;};module.exports.aplicarPreviewCompartilhado=aplicarPreviewCompartilhado;}
if(typeof montarPayloadOferta==='function'){var antP=montarPayloadOferta;montarPayloadOferta=function(oferta,opcoes){return ajustar(antP(oferta,opcoes),oferta);};module.exports.montarPayloadOferta=montarPayloadOferta;}
module.exports.formatarMensagemBlocoD=formatar;
})();

;(function(){if(typeof montarLinkPreviewHq==='function'){var ant=montarLinkPreviewHq;montarLinkPreviewHq=function(payload,info){info=Object.assign({},info||{});var matched=info['matched-text']||'';info.title='';info.description='👆 Toque para abrir 👆';if(matched)info['canonical-url']=matched;var p=ant(payload,info);if(p&&p.linkPreview){if(matched){p.linkPreview['matched-text']=matched;p.linkPreview['canonical-url']=matched;}p.linkPreview.title='';p.linkPreview.description='👆 Toque para abrir 👆';}return p;};module.exports.montarLinkPreviewHq=montarLinkPreviewHq;}})();

/* Bloco D final: HQ constroi linkPreview direto no link original; mensagem pronta nao e reformatada. */
;(function(){
function montarLP(info,matched){var lp={'canonical-url':matched,'matched-text':matched,title:'',description:'👆 Toque para abrir 👆'};if(info){if(info.jpegThumbnail)lp.jpegThumbnail=info.jpegThumbnail;if(info.highQualityThumbnail)lp.highQualityThumbnail=info.highQualityThumbnail;lp.previewType=info.previewType!=null?info.previewType:0;}return lp;}
if(typeof montarLinkPreviewHq==='function'){var antM=montarLinkPreviewHq;montarLinkPreviewHq=function(payload,info){var matched=(info&&info['matched-text'])||'';var p=antM(payload,Object.assign({},info||{},{title:'',description:'👆 Toque para abrir 👆','canonical-url':matched}));if(p&&matched){p.linkPreview=montarLP(info,matched);delete p.linkPreviewInfo;}return p;};module.exports.montarLinkPreviewHq=montarLinkPreviewHq;}
if(typeof prepararPreviewHq==='function'){var antPH2=prepararPreviewHq;prepararPreviewHq=async function(payload,opcoes){var p=await antPH2(payload,opcoes);try{if(p&&!p.linkPreview&&opcoes&&typeof opcoes.getUrlInfo==='function'){var info=await opcoes.getUrlInfo(opcoes.urlPreview);var matched=(info&&info['matched-text'])||(payload&&payload.linkPreviewInfo&&payload.linkPreviewInfo['matched-text'])||'';if(matched)p={text:p.text||payload.text,linkPreview:montarLP(info,matched)};}else if(p&&p.linkPreview){var m2=p.linkPreview['matched-text']||'';if(m2)p.linkPreview=montarLP(p.linkPreview,m2);}}catch(e){}return p;};module.exports.prepararPreviewHq=prepararPreviewHq;}
if(typeof montarPayloadOferta==='function'){var antP2=montarPayloadOferta;montarPayloadOferta=function(oferta,opcoes){var p=antP2(oferta,opcoes);if(p&&oferta){var pronta=oferta.mensagemPronta||oferta.msgPronta;if(pronta){if(typeof p.caption==='string')p.caption=pronta;if(typeof p.text==='string')p.text=pronta;}else if(oferta.msg&&!/https?:\/\//.test(oferta.msg)&&!/R\$/.test(oferta.msg)){if(typeof p.text==='string')p.text=oferta.msg;if(typeof p.caption==='string')p.caption=oferta.msg;}}return p;};module.exports.montarPayloadOferta=montarPayloadOferta;}
})();

/* Correcao homologacao: oferta com foto vai como imagem+caption real, nao texto com linkPreview que o WhatsApp descarta */
(function(){function fotoDe(o){try{return (typeof imagemOferta==='function'&&imagemOferta(o))||o&& (o.imagem||o.foto||o.imagemUrl||o.image||o.thumbnail)||'';}catch(e){return '';}}function converter(resultado,oferta){var foto=fotoDe(oferta);if(!foto||!resultado)return resultado;var p=resultado.payload||resultado;if(p&&p.text&&!p.image){var novo={image:{url:foto},caption:p.text};console.log('[foto-caption] tipo=image url='+String(foto).slice(0,120));return resultado.payload?Object.assign({},resultado,{payload:novo}):novo;}return resultado;}if(typeof montarPayloadOferta==='function'){var origMontar=montarPayloadOferta;montarPayloadOferta=function(oferta){return converter(origMontar.apply(this,arguments),oferta);};if(module.exports)module.exports.montarPayloadOferta=montarPayloadOferta;}if(typeof prepararPreviewHq==='function'){var origPrep=prepararPreviewHq;prepararPreviewHq=async function(payload){if(payload&&payload.image){console.log('[foto-caption] prepararPreviewHq mantem image');return payload;}return origPrep.apply(this,arguments);};if(module.exports)module.exports.prepararPreviewHq=prepararPreviewHq;}if(typeof aplicarPreviewCompartilhado==='function'){var origAplicar=aplicarPreviewCompartilhado;aplicarPreviewCompartilhado=function(){var r=origAplicar.apply(this,arguments);return converter(r,arguments[0]);};if(module.exports)module.exports.aplicarPreviewCompartilhado=aplicarPreviewCompartilhado;}})();

/* Homologacao v2: enviarOfertaPreview com foto real, sem validacao de linkPreview */
(function(){var orig=typeof enviarOfertaPreview==='function'?enviarOfertaPreview:null;enviarOfertaPreview=async function(oferta,opcoes){var foto='';try{foto=(typeof imagemOferta==='function'&&imagemOferta(oferta))||oferta&&(oferta.imagem||oferta.foto||oferta.imagemUrl)||'';}catch(e){}if(!foto||!sock||estadoConexao!=='conectado'){if(orig)return orig(oferta,opcoes);throw new Error('WhatsApp nao conectado ou oferta sem foto.');}var cfg=lerConfig();var destinos=gruposDestino(cfg);if(!destinos.length)throw new Error('Nenhum grupo de destino configurado.');var montado=montarPayloadOferta(oferta,opcoes||{});var payload=montado&&montado.payload?montado.payload:montado;if(!payload.image)payload={image:{url:foto},caption:payload.text||payload.caption||''};console.log('[foto-caption] enviando image para '+destinos.map(function(d){return d.nome;}).join(','));var resultados=[];for(var i=0;i<destinos.length;i++){var r=await sock.sendMessage(destinos[i].jid,payload);resultados.push({grupo:destinos[i].nome,jid:destinos[i].jid,id:r&&r.key&&r.key.id});try{registrarLog({quando:new Date().toISOString(),grupo:destinos[i].nome,titulo:oferta.titulo||oferta.nome||'',status:'enviada',tipo:'image'});}catch(e){}}return{ok:true,enviado:true,grupo:destinos[0].nome,grupos:resultados,tipo:'image'};};if(module.exports)module.exports.enviarOfertaPreview=enviarOfertaPreview;})();

/* Homologacao v3: assinatura real enviarOfertaPreview(sock,destino,oferta,opcoes) foto+legenda */
(function(){var orig=enviarOfertaPreview;enviarOfertaPreview=async function(){var args=Array.prototype.slice.call(arguments);var sockArg=null,destinoArg=null,oferta=null,opcoes={};if(args.length>=3&&args[2]&&typeof args[2]==='object'){sockArg=args[0];destinoArg=args[1];oferta=args[2];opcoes=args[3]||{};}else{oferta=args[0];opcoes=args[1]||{};}var foto='';try{foto=(typeof imagemOferta==='function'&&imagemOferta(oferta))||oferta&&(oferta.imagem||oferta.foto||oferta.imagemUrl)||'';}catch(e){}var sockUso=sockArg&&typeof sockArg.sendMessage==='function'?sockArg:sock;if(!foto||!sockUso)return orig.apply(this,args);var destinos=[];if(destinoArg){if(typeof destinoArg==='string')destinos=[{jid:destinoArg,nome:'AffiliateSync_TESTE'}];else if(destinoArg.jid)destinos=[destinoArg];else if(Array.isArray(destinoArg))destinos=destinoArg;}if(!destinos.length)destinos=gruposDestino(lerConfig());var montado=montarPayloadOferta(oferta,opcoes);var payload=montado&&montado.payload?montado.payload:montado;if(!payload.image)payload={image:{url:foto},caption:payload.text||payload.caption||''};console.log('[foto-caption] v3 enviando image para '+destinos.map(function(d){return d.nome||d.jid;}).join(','));var resultados=[];for(var i=0;i<destinos.length;i++){var r=await sockUso.sendMessage(destinos[i].jid,payload);resultados.push({grupo:destinos[i].nome||'',jid:destinos[i].jid,id:r&&r.key&&r.key.id});try{registrarLog({quando:new Date().toISOString(),grupo:destinos[i].nome||'',titulo:oferta.titulo||oferta.nome||'',status:'enviada',tipo:'image'});}catch(e){}}return{ok:true,enviado:true,grupo:resultados[0]&&resultados[0].grupo,grupos:resultados,tipo:'image'};};if(module.exports)module.exports.enviarOfertaPreview=enviarOfertaPreview;})();

/* Homologacao: restaurar sessao WhatsApp no boot/restart sem QR quando sessao salva valida */
(function(){var tentativas=0;function tentar(){tentativas++;try{var cfg=lerConfig();if(cfg&&cfg.whatsappAutomatico===false){console.log('[whatsapp-restaurar] automatico desligado na config');return;}if(estadoConexao==='conectado'||estadoConexao==='aguardando_qr')return;console.log('[whatsapp-restaurar] tentativa '+tentativas+' estado='+estadoConexao);Promise.resolve(conectar()).then(function(){console.log('[whatsapp-restaurar] conectar chamado, estado='+estadoConexao);}).catch(function(e){console.log('[whatsapp-restaurar] erro '+(e&&e.message));if(tentativas<3)setTimeout(tentar,15000);});}catch(e){console.log('[whatsapp-restaurar] erro '+(e&&e.message));if(tentativas<3)setTimeout(tentar,15000);}}setTimeout(tentar,3000);setTimeout(function(){if(estadoConexao==='desconectado')tentar();},45000);})();

/* Homologacao restaurar v2: carregar config remota antes de conectar */
(function(){async function restaurar(){try{if(estadoConexao==='conectado'||estadoConexao==='aguardando_qr')return;if(typeof inicializarEstadoRemoto==='function')await inicializarEstadoRemoto();var cfg=lerConfig();console.log('[whatsapp-restaurar-v2] enabled='+(cfg&&cfg.enabled)+' estado='+estadoConexao);if(cfg&&cfg.enabled&&estadoConexao==='desconectado')await conectar();}catch(e){console.log('[whatsapp-restaurar-v2] erro '+(e&&e.message));}}setTimeout(restaurar,6000);setTimeout(restaurar,30000);setTimeout(restaurar,90000);})();

/* Homologacao v4: destino real do grupo teste, log com nome/id, erro se nao entregar */
(function(){var orig=enviarOfertaPreview;enviarOfertaPreview=async function(){var args=Array.prototype.slice.call(arguments);var sockArg=null,oferta=null,opcoes={};if(args.length>=3&&args[2]&&typeof args[2]==='object'){sockArg=args[0];oferta=args[2];opcoes=args[3]||{};}else{oferta=args[0];opcoes=args[1]||{};}var foto='';try{foto=(typeof imagemOferta==='function'&&imagemOferta(oferta))||oferta&&(oferta.imagem||oferta.foto||oferta.imagemUrl)||'';}catch(e){}var sockUso=sockArg&&typeof sockArg.sendMessage==='function'?sockArg:sock;if(!foto||!sockUso)return orig.apply(this,args);if(typeof inicializarEstadoRemoto==='function')try{await inicializarEstadoRemoto();}catch(e){}var destinos=gruposDestino(lerConfig()).filter(function(d){return d&&d.jid;});if(process.env.HOMOLOGACAO==='1'){var teste=destinos.filter(function(d){return /TESTE/i.test(d.nome||'');});if(teste.length)destinos=teste;}console.log('[foto-caption-v4] destinos='+destinos.map(function(d){return (d.nome||'?')+':'+String(d.jid).slice(0,6)+'***';}).join(','));if(!destinos.length)throw new Error('Destino WhatsApp sem JID valido.');var montado=montarPayloadOferta(oferta,opcoes);var payload=montado&&montado.payload?montado.payload:montado;if(!payload.image)payload={image:{url:foto},caption:payload.text||payload.caption||''};var resultados=[];for(var i=0;i<destinos.length;i++){var r=await sockUso.sendMessage(destinos[i].jid,payload);var id=r&&r.key&&r.key.id;console.log('[foto-caption-v4] enviado grupo='+(destinos[i].nome||'')+' id='+(id||'SEM_ID'));if(!id)throw new Error('WhatsApp nao confirmou o envio da foto.');resultados.push({grupo:destinos[i].nome||'',jid:destinos[i].jid,id:id});try{registrarLog({quando:new Date().toISOString(),grupo:destinos[i].nome||'',titulo:oferta.titulo||oferta.nome||'',status:'enviada',tipo:'image'});}catch(e){}}return{ok:true,enviado:true,grupo:resultados[0].grupo,grupos:resultados,tipo:'image'};};if(module.exports)module.exports.enviarOfertaPreview=enviarOfertaPreview;})();

/* Homologacao v5: gruposDestino retorna JIDs (strings) */
(function(){var orig=enviarOfertaPreview;enviarOfertaPreview=async function(){var args=Array.prototype.slice.call(arguments);var sockArg=null,oferta=null,opcoes={};if(args.length>=3&&args[2]&&typeof args[2]==='object'){sockArg=args[0];oferta=args[2];opcoes=args[3]||{};}else{oferta=args[0];opcoes=args[1]||{};}var foto='';try{foto=(typeof imagemOferta==='function'&&imagemOferta(oferta))||oferta&&(oferta.imagem||oferta.foto||oferta.imagemUrl)||'';}catch(e){}var sockUso=sockArg&&typeof sockArg.sendMessage==='function'?sockArg:sock;if(!foto||!sockUso)return orig.apply(this,args);if(typeof inicializarEstadoRemoto==='function')try{await inicializarEstadoRemoto();}catch(e){}var cfg=lerConfig();var destinos=(gruposDestino(cfg)||[]).map(function(d){return typeof d==='string'?{jid:d,nome:cfg.grupoNome||cfg.nomeGrupo||'AffiliateSync_TESTE'}:d;}).filter(function(d){return d&&d.jid;});console.log('[foto-caption-v5] destinos='+destinos.map(function(d){return (d.nome||'?')+':'+String(d.jid).slice(0,6)+'***@'+String(d.jid).split('@')[1];}).join(','));if(!destinos.length)throw new Error('Destino WhatsApp sem JID valido.');var montado=montarPayloadOferta(oferta,opcoes);var payload=montado&&montado.payload?montado.payload:montado;if(!payload.image)payload={image:{url:foto},caption:payload.text||payload.caption||''};var resultados=[];for(var i=0;i<destinos.length;i++){var r=await sockUso.sendMessage(destinos[i].jid,payload);var id=r&&r.key&&r.key.id;console.log('[foto-caption-v5] enviado grupo='+(destinos[i].nome||'')+' id='+(id||'SEM_ID'));if(!id)throw new Error('WhatsApp nao confirmou o envio da foto.');resultados.push({grupo:destinos[i].nome||'',jid:destinos[i].jid,id:id});}return{ok:true,enviado:true,grupo:resultados[0].grupo,grupos:resultados,tipo:'image'};};if(module.exports)module.exports.enviarOfertaPreview=enviarOfertaPreview;})();

/* Homologacao v6: formato travado producao - texto + linkPreview clicavel Toque para abrir, SEM foto anexo */
(function(){enviarOfertaPreview=async function(){var args=Array.prototype.slice.call(arguments);var sockArg=null,oferta=null,opcoes={};if(args.length>=3&&args[2]&&typeof args[2]==='object'){sockArg=args[0];oferta=args[2];opcoes=args[3]||{};}else{oferta=args[0];opcoes=args[1]||{};}var sockUso=sockArg&&typeof sockArg.sendMessage==='function'?sockArg:sock;if(!sockUso)throw new Error('WhatsApp nao conectado.');var texto=String(oferta.mensagemPronta||oferta.msg||oferta.mensagem||oferta.texto||'');var link=String(oferta.linkAfiliado||oferta.link||oferta.url||'').trim();if(!link){var m=texto.match(/https?:\/\/[^\s]+/);link=m?m[0]:'';}if(!link)throw new Error('Oferta sem link para preview.');try{if(module.exports.formatarMensagemBlocoD)texto=module.exports.formatarMensagemBlocoD(oferta,texto);}catch(e){}if(texto.indexOf(link)===-1)texto=texto.trim()+'\n\n'+link;var foto='';try{foto=(typeof imagemOferta==='function'&&imagemOferta(oferta))||oferta.imagem||oferta.foto||'';}catch(e){}var payload={text:texto,linkPreview:{'canonical-url':link,'matched-text':link,title:'',description:'👉 Toque para abrir 👈'}};if(foto){try{var resp=await fetch(foto);if(resp.ok)payload.linkPreview.jpegThumbnail=Buffer.from(await resp.arrayBuffer());}catch(e){}}if(typeof prepararPreviewHq==='function'){try{payload=await prepararPreviewHq(payload,opcoes);}catch(e){console.log('[preview-clicavel] prepararPreviewHq erro '+(e&&e.message));}}delete payload.image;delete payload.caption;if(!payload.text)payload.text=texto;payload.linkPreview=payload.linkPreview||{};payload.linkPreview['canonical-url']=link;payload.linkPreview['matched-text']=link;payload.linkPreview.title='';payload.linkPreview.description='👉 Toque para abrir 👈';if(typeof inicializarEstadoRemoto==='function')try{await inicializarEstadoRemoto();}catch(e){}var cfg=lerConfig();var destinos=(gruposDestino(cfg)||[]).map(function(d){return typeof d==='string'?{jid:d,nome:cfg.grupoNome||'AffiliateSync_TESTE'}:d;}).filter(function(d){return d&&d.jid;});console.log('[preview-clicavel] destinos='+destinos.map(function(d){return (d.nome||'?')+':'+String(d.jid).slice(0,6)+'***@g.us';}).join(',')+' link='+link);if(!destinos.length)throw new Error('Destino WhatsApp sem JID valido.');var resultados=[];for(var i=0;i<destinos.length;i++){var r=await sockUso.sendMessage(destinos[i].jid,payload);var id=r&&r.key&&r.key.id;console.log('[preview-clicavel] enviado grupo='+(destinos[i].nome||'')+' id='+(id||'SEM_ID'));if(!id)throw new Error('WhatsApp nao confirmou o envio.');resultados.push({grupo:destinos[i].nome||'',jid:destinos[i].jid,id:id});}return{ok:true,enviado:true,grupo:resultados[0].grupo,grupos:resultados,tipo:'linkPreview'};};if(module.exports)module.exports.enviarOfertaPreview=enviarOfertaPreview;})();

/* Homologacao v7: linkPreview thumbnail HQ foto produto clicavel, sem anexo */
(function(){enviarOfertaPreview=async function(){var args=Array.prototype.slice.call(arguments);var sockArg=null,oferta=null,opcoes={};if(args.length>=3&&args[2]&&typeof args[2]==='object'){sockArg=args[0];oferta=args[2];opcoes=args[3]||{};}else{oferta=args[0];opcoes=args[1]||{};}var sockUso=sockArg&&typeof sockArg.sendMessage==='function'?sockArg:sock;if(!sockUso)throw new Error('WhatsApp nao conectado.');var texto=String(oferta.mensagemPronta||oferta.msg||oferta.mensagem||oferta.texto||'');var link=String(oferta.linkAfiliado||oferta.link||oferta.url||'').trim();if(!link){var m=texto.match(/https?:\/\/[^\s]+/);link=m?m[0]:'';}if(!link)throw new Error('Oferta sem link.');try{if(module.exports.formatarMensagemBlocoD)texto=module.exports.formatarMensagemBlocoD(oferta,texto);}catch(e){}if(texto.indexOf(link)===-1)texto=texto.trim()+'\n\n'+link;var foto='';try{foto=(typeof imagemOferta==='function'&&imagemOferta(oferta))||oferta.imagem||oferta.foto||'';}catch(e){}var lp={'canonical-url':link,'matched-text':link,title:'',description:'👉 Toque para abrir 👈'};if(foto){var resp=await fetch(foto);if(!resp.ok)throw new Error('Nao baixou foto do produto para thumbnail.');var buf=Buffer.from(await resp.arrayBuffer());var sharp=require('sharp');var hq=await sharp(buf).resize(500,500,{fit:'cover'}).jpeg({quality:82}).toBuffer();var mini=await sharp(buf).resize(192,192,{fit:'cover'}).jpeg({quality:70}).toBuffer();lp.jpegThumbnail=mini;var up=await sockUso.waUploadToServer(hq,{mediaType:'thumbnail-link'});console.log('[preview-hq-v7] upload directPath='+(up&&up.directPath?'ok':'sem')+' hqBytes='+hq.length+' miniBytes='+mini.length);lp.thumbnailDirectPath=up.directPath;lp.thumbnailSha256=up.fileSha256;lp.thumbnailEncSha256=up.fileEncSha256;lp.mediaKey=up.mediaKey;lp.mediaKeyTimestamp=up.mediaKeyTimestamp;lp.thumbnailWidth=500;lp.thumbnailHeight=500;}var payload={text:texto,linkPreview:lp};if(typeof inicializarEstadoRemoto==='function')try{await inicializarEstadoRemoto();}catch(e){}var cfg=lerConfig();var destinos=(gruposDestino(cfg)||[]).map(function(d){return typeof d==='string'?{jid:d,nome:cfg.grupoNome||'AffiliateSync_TESTE'}:d;}).filter(function(d){return d&&d.jid;});console.log('[preview-hq-v7] destinos='+destinos.map(function(d){return d.nome;}).join(',')+' link='+link);var resultados=[];for(var i=0;i<destinos.length;i++){var r=await sockUso.sendMessage(destinos[i].jid,payload);var id=r&&r.key&&r.key.id;console.log('[preview-hq-v7] enviado grupo='+destinos[i].nome+' id='+(id||'SEM_ID'));if(!id)throw new Error('WhatsApp nao confirmou envio.');resultados.push({grupo:destinos[i].nome,jid:destinos[i].jid,id:id});}return{ok:true,enviado:true,grupo:resultados[0].grupo,grupos:resultados,tipo:'linkPreview'};};if(module.exports)module.exports.enviarOfertaPreview=enviarOfertaPreview;})();

/* Homologacao v8: foto absoluta + log inicio/erro thumbnail HQ */
(function(){var orig=enviarOfertaPreview;enviarOfertaPreview=async function(){var args=Array.prototype.slice.call(arguments);var oferta=args.length>=3?args[2]:args[0];try{if(oferta){var f=oferta.imagem||oferta.foto||oferta.imagemUrl||'';console.log('[preview-hq-v8] inicio foto='+String(f).slice(0,140)+' link='+String(oferta.linkAfiliado||oferta.link||oferta.url||''));if(f&&f.charAt(0)==='/'){var abs='https://affiliatesync-homologacao.onrender.com'+f;oferta=Object.assign({},oferta,{imagem:abs,foto:abs,imagemUrl:abs});if(args.length>=3)args[2]=oferta;else args[0]=oferta;}}}catch(e){console.log('[preview-hq-v8] prep erro '+(e&&e.message));}try{return await orig.apply(this,args);}catch(e){console.log('[preview-hq-v8] ERRO '+(e&&e.stack||e&&e.message));throw e;}};if(module.exports)module.exports.enviarOfertaPreview=enviarOfertaPreview;})();

/* Homologacao v9: waUploadToServer exige fileEncSha256B64 */
(function(){var orig=enviarOfertaPreview;enviarOfertaPreview=async function(){var args=Array.prototype.slice.call(arguments);var sockArg=args.length>=3?args[0]:null;var sockUso=sockArg&&typeof sockArg.sendMessage==='function'?sockArg:sock;if(sockUso&&sockUso.waUploadToServer&&!sockUso.__hqSha){var upOrig=sockUso.waUploadToServer.bind(sockUso);sockUso.waUploadToServer=function(buffer,opts){opts=opts||{};if(!opts.fileEncSha256B64){try{opts.fileEncSha256B64=require('crypto').createHash('sha256').update(buffer).digest('base64');}catch(e){}}return upOrig(buffer,opts);};sockUso.__hqSha=true;}return orig.apply(this,args);};if(module.exports)module.exports.enviarOfertaPreview=enviarOfertaPreview;})();

/* Homologacao v10: waUploadToServer espera stream */
(function(){var orig=enviarOfertaPreview;enviarOfertaPreview=async function(){var args=Array.prototype.slice.call(arguments);var sockArg=args.length>=3?args[0]:null;var sockUso=sockArg&&typeof sockArg.sendMessage==='function'?sockArg:sock;if(sockUso&&sockUso.waUploadToServer&&!sockUso.__hqStream){var upOrig=sockUso.waUploadToServer.bind(sockUso);sockUso.waUploadToServer=function(buffer,opts){var entrada=buffer;if(Buffer.isBuffer(buffer))entrada=require('stream').Readable.from(buffer);return upOrig(entrada,opts);};sockUso.__hqStream=true;}return orig.apply(this,args);};if(module.exports)module.exports.enviarOfertaPreview=enviarOfertaPreview;})();

/* Homologacao v11: waUploadToServer espera caminho de arquivo */
(function(){var orig=enviarOfertaPreview;enviarOfertaPreview=async function(){var args=Array.prototype.slice.call(arguments);var sockArg=args.length>=3?args[0]:null;var sockUso=sockArg&&typeof sockArg.sendMessage==='function'?sockArg:sock;if(sockUso&&sockUso.waUploadToServer&&!sockUso.__hqFile){var upOrig=sockUso.waUploadToServer.bind(sockUso);sockUso.waUploadToServer=function(buffer,opts){var entrada=buffer;if(Buffer.isBuffer(buffer)){var arq=require('path').join(require('os').tmpdir(),'thumb-hq-'+Date.now()+'.jpg');require('fs').writeFileSync(arq,buffer);entrada=arq;}return upOrig(entrada,opts);};sockUso.__hqFile=true;}return orig.apply(this,args);};if(module.exports)module.exports.enviarOfertaPreview=enviarOfertaPreview;})();

/* Homologacao v12: converter stream/buffer em arquivo antes do upload HQ */
(function(){var orig=enviarOfertaPreview;enviarOfertaPreview=async function(){var args=Array.prototype.slice.call(arguments);var sockArg=args.length>=3?args[0]:null;var sockUso=sockArg&&typeof sockArg.sendMessage==='function'?sockArg:sock;if(sockUso&&sockUso.waUploadToServer&&!sockUso.__hqFinal){var upOrig=sockUso.waUploadToServer.bind(sockUso);sockUso.waUploadToServer=async function(entrada,opts){opts=opts||{};var buf=null;if(Buffer.isBuffer(entrada))buf=entrada;else if(entrada&&typeof entrada.on==='function'){var partes=[];for await(var parte of entrada)partes.push(Buffer.isBuffer(parte)?parte:Buffer.from(parte));buf=Buffer.concat(partes);}if(buf){opts.fileEncSha256B64=require('crypto').createHash('sha256').update(buf).digest('base64');var arq=require('path').join(require('os').tmpdir(),'thumb-hq-'+Date.now()+'.jpg');require('fs').writeFileSync(arq,buf);entrada=arq;}return upOrig(entrada,opts);};sockUso.__hqFinal=true;}return orig.apply(this,args);};if(module.exports)module.exports.enviarOfertaPreview=enviarOfertaPreview;})();

/* Homologacao v13: formato aprovado - titulo do cartao Toque para abrir, descricao vazia, preview grande topo */
(function(){var orig=enviarOfertaPreview;enviarOfertaPreview=async function(){var args=Array.prototype.slice.call(arguments);var sockArg=args.length>=3?args[0]:null;var sockUso=sockArg&&typeof sockArg.sendMessage==='function'?sockArg:sock;if(sockUso&&!sockUso.__previewGrande){var sendOrig=sockUso.sendMessage.bind(sockUso);sockUso.sendMessage=function(jid,payload){if(payload&&payload.linkPreview){payload.linkPreview.title='Toque para abrir';payload.linkPreview.description='';payload.linkPreview.previewType=0;console.log('[preview-grande] titulo=Toque para abrir thumb='+(payload.linkPreview.thumbnailWidth||'?')+'x'+(payload.linkPreview.thumbnailHeight||'?'));}return sendOrig(jid,payload);};sockUso.__previewGrande=true;}return orig.apply(this,args);};if(module.exports)module.exports.enviarOfertaPreview=enviarOfertaPreview;})();

/* Homologacao v14: highQualityThumbnail objeto igual producao, preview grande topo */
(function(){var orig=enviarOfertaPreview;enviarOfertaPreview=async function(){var args=Array.prototype.slice.call(arguments);var sockArg=args.length>=3?args[0]:null;var sockUso=sockArg&&typeof sockArg.sendMessage==='function'?sockArg:sock;if(sockUso&&!sockUso.__hqObjeto){var sendOrig=sockUso.sendMessage.bind(sockUso);sockUso.sendMessage=function(jid,payload){if(payload&&payload.linkPreview){var lp=payload.linkPreview;lp.title='Toque para abrir';lp.description='';if(lp.thumbnailDirectPath){lp.highQualityThumbnail={directPath:lp.thumbnailDirectPath,sha256:lp.thumbnailSha256,encSha256:lp.thumbnailEncSha256,mediaKey:lp.mediaKey,mediaKeyTimestamp:lp.mediaKeyTimestamp,width:lp.thumbnailWidth||500,height:lp.thumbnailHeight||500};}console.log('[preview-grande-v14] hqObjeto='+(lp.highQualityThumbnail?'sim':'nao')+' titulo='+lp.title);}return sendOrig(jid,payload);};sockUso.__hqObjeto=true;}return orig.apply(this,args);};if(module.exports)module.exports.enviarOfertaPreview=enviarOfertaPreview;})();

/* Homologacao v15: highQualityThumbnail campos fileSha256/fileEncSha256 igual getUrlInfo producao */
(function(){var orig=enviarOfertaPreview;enviarOfertaPreview=async function(){var args=Array.prototype.slice.call(arguments);var sockArg=args.length>=3?args[0]:null;var sockUso=sockArg&&typeof sockArg.sendMessage==='function'?sockArg:null;if(sockUso&&!sockUso.__previewGrandeV15){sockUso.__previewGrandeV15=true;var sendOrig=sockUso.sendMessage.bind(sockUso);sockUso.sendMessage=async function(jid,payload,opts){try{if(payload&&payload.linkPreview){var lp=payload.linkPreview;lp.title='Toque para abrir';lp.description='';lp.previewType=0;if(lp.thumbnailDirectPath){lp.highQualityThumbnail={directPath:lp.thumbnailDirectPath,fileSha256:lp.thumbnailSha256,fileEncSha256:lp.thumbnailEncSha256,mediaKey:lp.mediaKey,mediaKeyTimestamp:lp.mediaKeyTimestamp,width:lp.thumbnailWidth||500,height:lp.thumbnailHeight||500};}console.log('[preview-grande-v15] hqObjeto='+(lp.highQualityThumbnail?'sim':'nao')+' fileSha='+(lp.highQualityThumbnail&&lp.highQualityThumbnail.fileSha256?'sim':'nao')+' titulo='+lp.title+' thumb='+(lp.thumbnailWidth||'?')+'x'+(lp.thumbnailHeight||'?'));}}catch(e){console.log('[preview-grande-v15] erro '+(e&&e.message));}return sendOrig(jid,payload,opts);};}return orig.apply(this,args);};if(typeof module!=='undefined'&&module.exports)module.exports.enviarOfertaPreview=enviarOfertaPreview;})();

/* Homologacao v16: intercepta sock global, highQualityThumbnail fileSha256/fileEncSha256 igual producao */
(function(){var orig=enviarOfertaPreview;enviarOfertaPreview=async function(){try{var s=(typeof sock!=='undefined')?sock:null;if(s&&typeof s.sendMessage==='function'&&!s.__previewGrandeV16){s.__previewGrandeV16=true;var sendOrig=s.sendMessage.bind(s);s.sendMessage=async function(jid,payload,opts){try{if(payload&&payload.linkPreview){var lp=payload.linkPreview;lp.title='Toque para abrir';lp.description='';lp.previewType=0;if(lp.thumbnailDirectPath){lp.highQualityThumbnail={directPath:lp.thumbnailDirectPath,fileSha256:lp.thumbnailSha256,fileEncSha256:lp.thumbnailEncSha256,mediaKey:lp.mediaKey,mediaKeyTimestamp:lp.mediaKeyTimestamp,width:lp.thumbnailWidth||500,height:lp.thumbnailHeight||500};}console.log('[preview-grande-v16] hqObjeto='+(lp.highQualityThumbnail?'sim':'nao')+' fileSha='+(lp.highQualityThumbnail&&lp.highQualityThumbnail.fileSha256?'sim':'nao')+' titulo='+lp.title+' thumb='+(lp.thumbnailWidth||'?')+'x'+(lp.thumbnailHeight||'?')+' jpegBytes='+(lp.jpegThumbnail?lp.jpegThumbnail.length:0));}}catch(e){console.log('[preview-grande-v16] erro '+(e&&e.message));}return sendOrig(jid,payload,opts);};}}catch(e){console.log('[preview-grande-v16] wrap erro '+(e&&e.message));}return orig.apply(this,arguments);};if(typeof module!=='undefined'&&module.exports)module.exports.enviarOfertaPreview=enviarOfertaPreview;})();

/* Homologacao v17: fluxo exato producao - getUrlInfo OG homologacao uploadImage waUploadToServer */
var orig=enviarOfertaPreview;
var ofertaAtual=null;
async function aplicarGetUrlInfo(s,payload){
if(!payload||!payload.linkPreview||!ofertaAtual)return;
var o=ofertaAtual;
var link=o.linkAfiliado||o.link||o.url||'';
var foto='';
try{foto=(typeof imagemOferta==='function'&&imagemOferta(o))||o.imagem||o.foto||o.imagemUrl||o.image||'';}catch(e){foto='';}
if(foto&&String(foto).indexOf('http')!==0)foto='https://affiliatesync-homologacao.onrender.com'+(String(foto).charAt(0)==='/'?foto:'/'+foto);
var titulo=o.titulo||o.nome||'Oferta';
var base=process.env.RENDER_EXTERNAL_URL||'https://affiliatesync-homologacao.onrender.com';
var urlOg=ofertaPreview.montarUrlPreview(base,{titulo:titulo,descricao:titulo,link:link,imagem:foto});
console.log('[preview-geturlinfo-v17] inicio urlOg='+(urlOg?'sim':'nao')+' foto='+(foto?'sim':'nao')+' link='+link);
if(!urlOg)return;
var getUrlInfo=(baileysLib&&baileysLib.getUrlInfo)||require('@whiskeysockets/baileys').getUrlInfo;
var info=await getUrlInfo(urlOg,{fetchOpts:{headers:{'user-agent':'facebookexternalhit/1.1'}},uploadImage:s.waUploadToServer});
var hqt=info&&info.highQualityThumbnail;
var jpeg=info&&(info.hqThumbnail||info.jpegThumbnail);
console.log('[preview-geturlinfo-v17] info='+(info?'sim':'nao')+' hq='+(hqt?'sim':'nao')+' fileSha='+(hqt&&hqt.fileSha256?'sim':'nao')+' fileEncSha='+(hqt&&hqt.fileEncSha256?'sim':'nao')+' w='+(hqt&&hqt.width)+' h='+(hqt&&hqt.height)+' jpegBytes='+(jpeg?jpeg.length:0));
if(!info||!hqt)return;
payload.linkPreview=Object.assign({},info,{'canonical-url':urlOg,'matched-text':link,previewType:0,title:'Toque para abrir',description:'',jpegThumbnail:jpeg});
delete payload.linkPreview.hqThumbnail;
}
enviarOfertaPreview=async function(){
var args=Array.prototype.slice.call(arguments);
ofertaAtual=args.length>=3?args[2]:args[0];
var s=(typeof sock!=='undefined')?sock:null;
if(s&&typeof s.sendMessage==='function'&&!s.__previewGetUrlInfoV17){
s.__previewGetUrlInfoV17=true;
var sendOrig=s.sendMessage.bind(s);
s.sendMessage=async function(jid,payload,opts){
try{await aplicarGetUrlInfo(s,payload);}catch(e){console.log('[preview-geturlinfo-v17] erro '+(e&&e.message));}
return sendOrig(jid,payload,opts);
};
}
return orig.apply(this,args);
};
if(typeof module!=='undefined'&&module.exports)module.exports.enviarOfertaPreview=enviarOfertaPreview;

/* Homologacao v18: De riscado precoAntigo real, Por normal, sem inventar */
var origV18=enviarOfertaPreview;
var ofertaAtualV18=null;
function fmtMoedaV18(v){return 'R$ '+Number(v).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});}
function aplicarDePorV18(payload){
if(!payload||typeof payload.text!=='string'||!ofertaAtualV18)return;
var o=ofertaAtualV18;
var preco=Number(o.preco||o.precoAtual||0)||0;
var antigo=Number(o.precoAntigo||o.precoOriginal||o.precoDe||0)||0;
var temDe=/De R\$/.test(payload.text);
console.log('[de-por-v18] precoAntigo='+antigo+' preco='+preco+' textoTemDe='+(temDe?'sim':'nao'));
payload.text=payload.text.replace(/Por apenas /g,'Por ');
if(antigo>preco&&preco>0&&!temDe){
var linhaDe='~De '+fmtMoedaV18(antigo)+'~';
if(/Por R\$/.test(payload.text))payload.text=payload.text.replace(/Por R\$/,linhaDe+'\nPor R$');
else payload.text=payload.text+'\n'+linhaDe+'\nPor '+fmtMoedaV18(preco);
console.log('[de-por-v18] inserido '+linhaDe);
}
}
enviarOfertaPreview=async function(){
var args=Array.prototype.slice.call(arguments);
ofertaAtualV18=args.length>=3?args[2]:args[0];
var s=(typeof sock!=='undefined')?sock:null;
if(s&&typeof s.sendMessage==='function'&&!s.__dePorV18){
s.__dePorV18=true;
var sendOrigV18=s.sendMessage.bind(s);
s.sendMessage=async function(jid,payload,opts){
try{aplicarDePorV18(payload);}catch(e){console.log('[de-por-v18] erro '+(e&&e.message));}
return sendOrigV18(jid,payload,opts);
};
}
return origV18.apply(this,args);
};
if(typeof module!=='undefined'&&module.exports)module.exports.enviarOfertaPreview=enviarOfertaPreview;

/* Homologacao v19: recuperar precoAntigo real do cache ML e inserir De riscado */
var origV19=enviarOfertaPreview;var ofertaAtualV19=null;
function normV19(s){return String(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim();}
function aplicarDeV19(payload){if(!payload||typeof payload.text!=='string'||!ofertaAtualV19)return;var o=ofertaAtualV19;var preco=Number(o.preco||o.precoAtual||o.price||0)||0;var antigo=Number(o.precoAntigo||o.precoOriginal||o.precoDe||0)||0;var cache=global.__dePorCacheMl||{};if(!(antigo>preco)){var candidatos=[o.link,o.linkAfiliado,o.url,o.urlOriginal,'titulo:'+normV19(o.titulo||o.nome||o.title)];for(var i=0;i<candidatos.length;i++){var v=Number(cache[String(candidatos[i]||'').trim()]||0);if(v>preco){antigo=v;break;}}}var temDe=/De R\$/.test(payload.text);console.log('[de-por-v19] precoAntigo='+antigo+' preco='+preco+' textoTemDe='+(temDe?'sim':'nao'));payload.text=payload.text.replace(/Por apenas:?/g,'Por:');if(antigo>preco&&preco>0&&!temDe){var linha='~De R$ '+antigo.toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2})+'~';if(/Por:?\s*\*?R\$/.test(payload.text))payload.text=payload.text.replace(/(Por:?\s*\*?R\$)/,linha+'\n\n$1');else payload.text=payload.text+'\n\n'+linha;console.log('[de-por-v19] inserido '+linha);}}
enviarOfertaPreview=async function(){var args=Array.prototype.slice.call(arguments);ofertaAtualV19=args.length>=3?args[2]:args[0];var s=(typeof sock!=='undefined')?sock:null;if(s&&typeof s.sendMessage==='function'&&!s.__dePorV19){s.__dePorV19=true;var sendOrigV19=s.sendMessage.bind(s);s.sendMessage=async function(jid,payload,opts){try{aplicarDeV19(payload);}catch(e){console.log('[de-por-v19] erro '+(e&&e.message));}return sendOrigV19(jid,payload,opts);};}return origV19.apply(this,args);};
if(typeof module!=='undefined'&&module.exports)module.exports.enviarOfertaPreview=enviarOfertaPreview;

/* v21 De/Por todas rotas ML: busca ativa preco anterior real antes do envio, formato 22:09 intacto */
(function(){
var origV21=enviarOfertaPreview;
if(typeof origV21!=='function')return;
enviarOfertaPreview=async function(){
var args=Array.prototype.slice.call(arguments);
try{
var o=args.length>=3?args[2]:args[0];
if(o&&typeof o==='object'){
var titulo=o.titulo||o.nome||o.title||'';
var preco=Number(o.preco||o.precoAtual||o.price||0)||0;
var antigo=Number(o.precoAntigo||o.precoOriginal||o.precoDe||0)||0;
var texto=String(o.mensagem||o.mensagemPreview||o.texto||'');
var link=String(o.linkAfiliado||o.link||o.urlOriginal||'');
var ehMl=/meli\.la|mercadolivre|mercadolibre/i.test(link)||/mercadolivre/i.test(String(o.marketplace||o.plataforma||''));
console.log('[de-por-v21] titulo='+(titulo?'sim':'nao')+' preco='+preco+' antigo='+antigo+' ml='+(ehMl?'sim':'nao')+' textoTemDe='+( /De R\$/.test(texto)?'sim':'nao'));
if(ehMl&&titulo&&preco>0&&!(antigo>preco)&&!/De R\$/.test(texto)){
var ml=require('./mercadolivreApi');
if(ml&&typeof ml.buscarPrecoAntigoReal==='function'){
var achado=await ml.buscarPrecoAntigoReal(titulo,preco,o.usuario||'lucas-barbara');
console.log('[de-por-v21] achado='+achado);
if(achado>preco)o.precoAntigo=achado;
}
}
}
}catch(e){console.log('[de-por-v21] erro='+String(e&&e.message||e).slice(0,120));}
return origV21.apply(this,args);
};
if(typeof module!=='undefined'&&module.exports)module.exports.enviarOfertaPreview=enviarOfertaPreview;
})();

/* v22 De/Por rota lote/individual via enviarLote, formato 22:09 intacto */
(function(){
if(typeof enviarLote!=='function'){console.log('[de-por-v22] enviarLote ausente');return;}
var origLoteV22=enviarLote;
async function enriquecerV22(o){
if(!o||typeof o!=='object')return;
var titulo=o.titulo||o.nome||o.title||'';
var preco=Number(o.preco||o.precoAtual||o.price||0)||0;
var antigo=Number(o.precoAntigo||o.precoOriginal||o.precoDe||0)||0;
var texto=String(o.mensagem||o.mensagemPreview||o.texto||'');
var link=String(o.linkAfiliado||o.link||o.urlOriginal||'');
var ehMl=/meli\.la|mercadolivre|mercadolibre/i.test(link)||/mercadolivre/i.test(String(o.marketplace||o.plataforma||''));
console.log('[de-por-v22] titulo='+(titulo?'sim':'nao')+' preco='+preco+' antigo='+antigo+' ml='+(ehMl?'sim':'nao'));
if(ehMl&&titulo&&preco>0&&!(antigo>preco)&&!/De R\$/.test(texto)){
var ml=require('./mercadolivreApi');
if(ml&&typeof ml.buscarPrecoAntigoReal==='function'){
var achado=await ml.buscarPrecoAntigoReal(titulo,preco,o.usuario||'lucas-barbara');
console.log('[de-por-v22] achado='+achado);
if(achado>preco){o.precoAntigo=achado;var fmt='R$ '+Number(achado).toFixed(2).replace('.',',');var linhaDe='~De '+fmt+'~';if(o.mensagem&&/Por R\$/.test(o.mensagem)&&!/De R\$/.test(o.mensagem))o.mensagem=o.mensagem.replace(/Por R\$/,linhaDe+'\nPor R$');if(o.mensagemPreview&&/Por R\$/.test(o.mensagemPreview)&&!/De R\$/.test(o.mensagemPreview))o.mensagemPreview=o.mensagemPreview.replace(/Por R\$/,linhaDe+'\nPor R$');if(o.texto&&/Por R\$/.test(o.texto)&&!/De R\$/.test(o.texto))o.texto=o.texto.replace(/Por R\$/,linhaDe+'\nPor R$');}
}
}
}
enviarLote=async function(){
var args=Array.prototype.slice.call(arguments);
try{
var itens=args[0];
if(Array.isArray(itens)){for(var i=0;i<itens.length;i++){var it=itens[i];await enriquecerV22(it&&it.oferta?it.oferta:it);}}
else if(itens&&typeof itens==='object'){await enriquecerV22(itens.oferta||itens);}
}catch(e){console.log('[de-por-v22] erro='+String(e&&e.message||e).slice(0,120));}
return origLoteV22.apply(this,args);
};
if(typeof module!=='undefined'&&module.exports)module.exports.enviarLote=enviarLote;
})();

/* v23 De/Por uma vez so, linhas separadas, formato 22:09 */
(function(){
function limparTexto(t){
if(typeof t!=='string'||!t)return t;
var antes=t;
var deVisto=0,porVisto=0;
t=t.replace(/~?\*?De\s+R\$\s*[0-9.]+(?:,[0-9]{2})?~?\*?/g,function(m){deVisto++;return deVisto===1?m:'';});
t=t.replace(/\*?Por:?\s*\*?R\$\s*[0-9.]+(?:,[0-9]{2})?!?\*?/g,function(m){porVisto++;return porVisto===1?m:'';});
t=t.replace(/(~[^~\n]*De[^~\n]*~)\s+(\*?Por)/g,'$1\n$2');
t=t.replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n').replace(/[ \t]{2,}/g,' ');
if(t!==antes)console.log('[de-por-v23] dedupe de='+deVisto+' por='+porVisto);
return t;
}
function limparOferta(o){if(!o||typeof o!=='object')return;['mensagem','mensagemPreview','texto'].forEach(function(k){if(typeof o[k]==='string')o[k]=limparTexto(o[k]);});}
if(typeof enviarOfertaPreview==='function'){var origPreviewV23=enviarOfertaPreview;enviarOfertaPreview=async function(){var args=Array.prototype.slice.call(arguments);try{limparOferta(args.length>=3?args[2]:args[0]);}catch(e){}return origPreviewV23.apply(this,args);};if(typeof module!=='undefined'&&module.exports)module.exports.enviarOfertaPreview=enviarOfertaPreview;}
if(typeof enviarLote==='function'){var origLoteV23=enviarLote;enviarLote=async function(){var args=Array.prototype.slice.call(arguments);try{var itens=args[0];if(Array.isArray(itens))itens.forEach(function(it){limparOferta(it&&it.oferta?it.oferta:it);});else if(itens)limparOferta(itens.oferta||itens);}catch(e){}return origLoteV23.apply(this,args);};if(typeof module!=='undefined'&&module.exports)module.exports.enviarLote=enviarLote;}
})();

/* v24 payload final De/Por uma vez, linhas separadas */
(function(){
if(typeof montarPayloadOferta!=='function')return;
var origMontarV24=montarPayloadOferta;
montarPayloadOferta=function(){
var payload=origMontarV24.apply(this,arguments);
try{
if(payload&&typeof payload.text==='string'){
var t=payload.text;
t=t.replace(/~De:\s*(R\$\s*[0-9.]+(?:,[0-9]{2})?)~\s*\*Por:\s*(R\$\s*[0-9.]+(?:,[0-9]{2})?)\*/g,'~De $1~\nPor $2');
var deVisto=0,porVisto=0;
t=t.replace(/~?\*?De:?\s+R\$\s*[0-9.]+(?:,[0-9]{2})?~?\*?/g,function(m){deVisto++;return deVisto===1?m:'';});
t=t.replace(/\*?Por:?\s*\*?R\$\s*[0-9.]+(?:,[0-9]{2})?!?\*?/g,function(m){porVisto++;return porVisto===1?m:'';});
t=t.replace(/(~[^~\n]*De[^~\n]*~)\s+(\*?Por)/g,'$1\n$2');
t=t.replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n');
console.log('[de-por-v24] de='+deVisto+' por='+porVisto);
payload.text=t;
}
}catch(e){console.log('[de-por-v24] erro='+String(e&&e.message||e).slice(0,100));}
return payload;
};
if(typeof module!=='undefined'&&module.exports)module.exports.montarPayloadOferta=montarPayloadOferta;
})();

/* v25 trava final sendMessage De/Por uma vez, linhas separadas */
(function(){
function limparFinal(t){
if(typeof t!=='string'||!t)return t;
var antes=t;
t=t.replace(/~De:\s*(R\$\s*[0-9.]+(?:,[0-9]{2})?)~\s*\*Por:\s*(R\$\s*[0-9.]+(?:,[0-9]{2})?)\*/g,'~De $1~\nPor $2');
var deVisto=0,porVisto=0;
t=t.replace(/~?\*?De:?\s+R\$\s*[0-9.]+(?:,[0-9]{2})?~?\*?/g,function(m){deVisto++;return deVisto===1?m:'';});
t=t.replace(/\*?Por:?\s*\*?R\$\s*[0-9.]+(?:,[0-9]{2})?!?\*?/g,function(m){porVisto++;return porVisto===1?m:'';});
t=t.replace(/(~[^~\n]*De[^~\n]*~)[ \t]+(\*?Por)/g,'$1\n$2');
t=t.replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n').replace(/[ \t]{2,}/g,' ');
console.log('[de-por-v25] de='+deVisto+' por='+porVisto+' mudou='+(t!==antes?'sim':'nao'));
return t;
}
function instalar(){
try{
if(typeof sock==='undefined'||!sock||typeof sock.sendMessage!=='function')return;
if(sock.__dedupeV25)return;
var origSend=sock.sendMessage.bind(sock);
sock.sendMessage=async function(jid,conteudo,opcoes){
try{if(conteudo&&typeof conteudo.text==='string')conteudo.text=limparFinal(conteudo.text);if(conteudo&&typeof conteudo.caption==='string')conteudo.caption=limparFinal(conteudo.caption);}catch(e){console.log('[de-por-v25] erro='+String(e&&e.message||e).slice(0,100));}
return origSend(jid,conteudo,opcoes);
};
sock.__dedupeV25=true;
console.log('[de-por-v25] trava final instalada');
}catch(e){}
}
instalar();
var timer=setInterval(instalar,1000);if(timer&&timer.unref)timer.unref();
})();
