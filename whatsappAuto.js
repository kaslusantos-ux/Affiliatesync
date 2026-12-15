// Envio automatico em lote no WhatsApp (modelo NAO OFICIAL, via Baileys).
// Desligado por padrao. A sessao fica somente neste servidor, em .whatsapp-auto/
// (pasta ignorada pelo Git). Nunca registre senha, codigo ou QR em log/chat.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const OfertasRegras = require('./public/js/ofertas-regras.js');
const supabaseHistorico = require('./supabaseHistorico');

const DIR = path.join(__dirname, '.whatsapp-auto');
const DIR_SESSAO = path.join(DIR, 'session');
const ARQ_CONFIG = path.join(DIR, 'config.json');
const ARQ_LOG = path.join(DIR, 'log.json');
const INTERVALO_MINIMO = 30;

let sock = null;
let estadoConexao = 'desconectado'; // desconectado | aguardando_qr | conectado | erro
let qrDataUrl = null;
let ultimoErro = '';
let processando = false;
let pararFila = false;

function garantirDir() { fs.mkdirSync(DIR_SESSAO, { recursive: true }); }
function lerJson(arq, padrao) { try { return JSON.parse(fs.readFileSync(arq, 'utf8')); } catch (e) { return padrao; } }
function gravarJson(arq, valor) { garantirDir(); fs.writeFileSync(arq, JSON.stringify(valor, null, 2), { mode: 0o600 }); }

function configPadrao() {
  return { enabled: false, pausado: false, grupoJid: '', grupoNome: '', intervaloSegundos: 60, limiteDiario: 30 };
}
function lerConfig() { return Object.assign(configPadrao(), lerJson(ARQ_CONFIG, {})); }
function lerLog() { const l = lerJson(ARQ_LOG, []); return Array.isArray(l) ? l : []; }
function registrarLog(entrada) {
  const log = lerLog();
  log.unshift(Object.assign({ em: new Date().toISOString() }, entrada));
  gravarJson(ARQ_LOG, log.slice(0, 500));
  // Etapa 2: espelha no Supabase quando configurado; sem chave, segue só local.
  supabaseHistorico.registrar({ tipo: 'whatsapp_auto_log', status: entrada && entrada.status, ofertaId: entrada && entrada.ofertaId, grupoJid: entrada && entrada.grupoJid, detalhe: entrada || {} }).catch(function () {});
}
function hojeLocal() { return new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()); }
function enviadosHoje() {
  return lerLog().filter(function (e) { return e.modo === 'real' && (e.status === 'enviada' || e.status === 'enviando' || e.status === 'duvidosa') && String(e.em).slice(0, 10) === hojeLocal(); }).length;
}
function mensagemLimpa(msg) {
  return String(msg || '').split('\n').map(function (l) { return l.trim(); }).filter(Boolean).join('\n\n');
}
function chaveDedupe(modo, grupoJid, oferta) {
  return crypto.createHash('sha256').update([modo, grupoJid, oferta.titulo || '', oferta.link || ''].join('|')).digest('hex');
}
function marcarDuvidosas(){const log=lerLog();let mudou=false;log.forEach(function(e){if(e.status==='enviando'){e.status='duvidosa';mudou=true;}});if(mudou)gravarJson(ARQ_LOG,log);}
marcarDuvidosas();
let verificarOferta=null;function definirVerificador(fn){verificarOferta=fn;}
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
    grupoJid: cfg.grupoJid, grupoNome: cfg.grupoNome,
    intervaloSegundos: cfg.intervaloSegundos, limiteDiario: cfg.limiteDiario,
    enviadosHoje: enviadosHoje(), historicoSupabase: supabaseHistorico.status(),
    aviso: 'Modelo nao oficial: o numero conectado pode ser banido pela Meta. Use numero separado, nunca o principal sem decisao explicita.'
  };
}
function salvarConfig(parcial) {
  const cfg = lerConfig();
  if (typeof parcial.enabled === 'boolean') cfg.enabled = parcial.enabled;
  if (typeof parcial.pausado === 'boolean') cfg.pausado = parcial.pausado;
  if (typeof parcial.grupoJid === 'string') {
    if (parcial.grupoJid && !/@g\.us$/.test(parcial.grupoJid)) throw new Error('Grupo de destino invalido: escolha um grupo da lista.');
    cfg.grupoJid = parcial.grupoJid;
  }
  if (typeof parcial.grupoNome === 'string') cfg.grupoNome = parcial.grupoNome.slice(0, 120);
  if (parcial.intervaloSegundos != null) {
    cfg.intervaloSegundos = Math.min(600, Math.max(INTERVALO_MINIMO, parseInt(parcial.intervaloSegundos, 10) || 60));
  }
  if (parcial.limiteDiario != null) {
    cfg.limiteDiario = Math.min(100, Math.max(1, parseInt(parcial.limiteDiario, 10) || 30));
  }
  gravarJson(ARQ_CONFIG, cfg);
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
  const baileys = await import('@whiskeysockets/baileys');
  const QRCode = require('qrcode');
  const makeWASocket = baileys.default;
  const auth = await baileys.useMultiFileAuthState(DIR_SESSAO);
  estadoConexao = 'aguardando_qr';
  sock = makeWASocket({ auth: auth.state, printQRInTerminal: false, browser: ['AffiliateSync', 'Chrome', '1.0'] });
  sock.ev.on('creds.update', auth.saveCreds);
  sock.ev.on('connection.update', async function (update) {
    const connection = update.connection; const qr = update.qr; const lastDisconnect = update.lastDisconnect;
    if (qr) { estadoConexao = 'aguardando_qr'; try { qrDataUrl = await QRCode.toDataURL(qr); } catch (e) { qrDataUrl = null; } }
    if (connection === 'open') { estadoConexao = 'conectado'; qrDataUrl = null; ultimoErro = ''; }
    if (connection === 'close') {
      const codigo = lastDisconnect && lastDisconnect.error && lastDisconnect.error.output && lastDisconnect.error.output.statusCode;
      pararFila = true; sock = null; qrDataUrl = null;
      if (codigo === baileys.DisconnectReason.loggedOut) {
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
async function desconectar(apagarSessao) {
  pararFila = true;
  if (sock && apagarSessao) { try { await sock.logout(); } catch (e) {} }
  desconectarSocket();
  estadoConexao = 'desconectado'; ultimoErro = '';
  if (apagarSessao) { try { fs.rmSync(DIR_SESSAO, { recursive: true, force: true }); } catch (e) {} garantirDir(); }
  return status();
}
async function listarGrupos() {
  if (!sock || estadoConexao !== 'conectado') throw new Error('WhatsApp nao conectado. Conecte pelo QR primeiro.');
  const grupos = await sock.groupFetchAllParticipating();
  return Object.values(grupos).map(function (g) {
    return { jid: g.id, nome: g.subject || '(sem nome)', participantes: (g.participants || []).length };
  }).sort(function (a, b) { return a.nome.localeCompare(b.nome); });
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
async function enviarLote(ofertas, opcoes) {
  if (!(opcoes && opcoes.simulacao) && process.env.WHATSAPP_AUTO_REAL_LIBERADO !== '1') return { ok: false, erro: 'envio real bloqueado: persistencia em nuvem pendente, apenas simulacao' };
  const simulacao = !!(opcoes && opcoes.simulacao);
  const cfg = lerConfig();
  if (!Array.isArray(ofertas) || !ofertas.length) throw new Error('Nenhuma oferta selecionada para o lote.');
  if (processando) throw new Error('Ja existe um lote em andamento. Pause ou aguarde terminar.');
  if (!simulacao) {
    if (!cfg.enabled) throw new Error('Envio automatico desligado.');
    if (cfg.pausado) throw new Error('Envio automatico pausado.');
    if (estadoConexao !== 'conectado' || !sock) throw new Error('WhatsApp nao conectado.');
    if (!cfg.grupoJid) throw new Error('Escolha explicitamente o grupo de destino antes de enviar.');
  }
  processando = true; pararFila = false;
  const resultados = [];
  try {
    for (let i = 0; i < ofertas.length; i++) {
      const oferta = {
        titulo: String(ofertas[i].titulo || '').slice(0, 300),
        msg: mensagemLimpa(ofertas[i].msg),
        imagem: String(ofertas[i].imagem || ''),
        link: String(ofertas[i].link || '')
      };
      if (pararFila || lerConfig().pausado) { resultados.push({ titulo: oferta.titulo, status: 'pausado' }); break; }
      if (!simulacao && estadoConexao !== 'conectado') { resultados.push({ titulo: oferta.titulo, status: 'erro', detalhe: 'desconectou; fila parada' }); break; }
      const modo = simulacao ? 'simulacao' : 'real';
      const chave = chaveDedupe(modo, cfg.grupoJid || 'simulacao', oferta);
      const jaEnviado = lerLog().some(function (e) { return e.chave === chave && ((e.status === 'enviada' || e.status === 'enviando' || e.status === 'duvidosa') || e.status === 'simulada'); });
      if (jaEnviado) { resultados.push({ titulo: oferta.titulo, status: 'duplicado_ignorado' }); continue; }
      if (!simulacao && enviadosHoje() >= cfg.limiteDiario) {
        registrarLog({ modo: modo, status: 'limite_diario', titulo: oferta.titulo, grupoNome: cfg.grupoNome, chave: chave });
        resultados.push({ titulo: oferta.titulo, status: 'limite_diario' }); break;
      }
      if (!simulacao && verificarOferta) { let ok=false; try { ok = await verificarOferta(oferta); } catch (e) { ok=false; } if (!ok) { registrarLog({ modo: modo, status: 'preco_nao_confirmado', titulo: oferta.titulo, grupoNome: cfg.grupoNome, grupoJid: cfg.grupoJid, chave: chave }); resultados.push({ titulo: oferta.titulo, status: 'preco_nao_confirmado' }); continue; } }
      try {
        if (!simulacao) {
          registrarLog({ modo: modo, status: 'enviando', titulo: oferta.titulo, grupoNome: cfg.grupoNome, grupoJid: cfg.grupoJid, chave: chave });
        if (oferta.imagem) await sock.sendMessage(cfg.grupoJid, { image: { url: oferta.imagem }, caption: oferta.msg });
          else await sock.sendMessage(cfg.grupoJid, { text: oferta.msg });
        }
        registrarLog({ modo: modo, status: simulacao ? 'simulada' : 'enviada', titulo: oferta.titulo, link: oferta.link, grupoNome: cfg.grupoNome, grupoJid: cfg.grupoJid, chave: chave });
        resultados.push({ titulo: oferta.titulo, status: simulacao ? 'simulada' : 'enviada' });
      } catch (e) {
        ultimoErro = 'Erro ao enviar: ' + (e && e.message ? e.message : 'desconhecido') + '. Fila parada.';
        estadoConexao = estadoConexao === 'conectado' ? 'erro' : estadoConexao;
        registrarLog({ modo: modo, status: 'erro', titulo: oferta.titulo, detalhe: ultimoErro, chave: chave });
        resultados.push({ titulo: oferta.titulo, status: 'erro', detalhe: ultimoErro });
        break;
      }
      if (i < ofertas.length - 1) await esperar(simulacao ? 200 : cfg.intervaloSegundos * 1000);
    }
  } finally { processando = false; }
  return { simulacao: simulacao, resultados: resultados, status: status() };
}
/* Vários grupos + modo automático: estrutura preparada, intervalo entre grupos,
   sem duplicar, revalidação de preço, cupom só oficial registrado.
   Envio real BLOQUEADO até banco na nuvem + número de teste. */
async function enviarLoteGrupos() { return { enviado: false, bloqueado: true, motivo: OfertasRegras.MOTIVO_BLOQUEIO }; }
module.exports = {
  planejarDisparoGrupos: OfertasRegras.planejarDisparoGrupos,
  prepararModoAutomatico: OfertasRegras.prepararModoAutomatico,
  validarAntesDoEnvio: OfertasRegras.validarAntesDoEnvio,
  enviarLoteGrupos, definirVerificador, status, salvarConfig, conectar, desconectar, listarGrupos, enviarLote, log: function () { return lerLog().slice(0, 50); } };
