// WhatsApp por usuario: QR/sessao cifrada isolada, aceite de risco e prova em teste antes do oficial.
const fs = require("fs");
const path = require("path");
const { criarAuthStateCriptografado } = require("./sessaoCriptografada");
const ambienteHomologacao = require("./ambienteHomologacao");
let verificarOfertaUsuario = null;
function definirVerificador(fn) { verificarOfertaUsuario = fn; }
const estados = new Map();
const arquivo = path.join(__dirname, "whatsapp-usuario-estado.json");
function limpar(u) { return String(u || "").toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 40); }
function sessaoId(u) { return "usuario-" + limpar(u); }
function podeOficial(u, papel) { u = limpar(u); return papel === "admin" || u === "lucas-barbara" || u === "mariana" || u === "rafael"; }
function destinoValido(grupos, jid) { return /@g\.us$/.test(String(jid || "")) && (grupos || []).some((g) => g.id === jid); }
function lerRegistros() { try { return JSON.parse(fs.readFileSync(arquivo, "utf8")); } catch { return {}; } }
function salvarRegistros(r) { try { fs.writeFileSync(arquivo, JSON.stringify(r)); } catch {} }
function registro(u) { const r = lerRegistros(); return r[limpar(u)] || {}; }
function gravar(u, patch) { const r = lerRegistros(); r[limpar(u)] = { ...(r[limpar(u)] || {}), ...patch }; salvarRegistros(r); return r[limpar(u)]; }
function estado(u) { u = limpar(u); if (!estados.has(u)) estados.set(u, { sock: null, qr: null, conectado: false, grupos: [] }); return estados.get(u); }
async function conectar(u) {
  ambienteHomologacao.bloquearEnvioRealSeHomologacao('meu-whatsapp/conectar');
  u = limpar(u);
  if (!registro(u).aceiteRisco) throw new Error("Aceite explicito do risco e obrigatorio antes de conectar o WhatsApp.");
  const e = estado(u);
  if (e.sock) return e;
  const baileys = await import("@whiskeysockets/baileys");
  const auth = await criarAuthStateCriptografado({ baileys, id: sessaoId(u) });
  const sock = baileys.default({ auth: auth.state, printQRInTerminal: false });
  e.sock = sock;
  sock.ev.on("creds.update", auth.saveCreds);
  sock.ev.on("connection.update", async (up) => {
    if (up.qr) { try { e.qr = await require("qrcode").toDataURL(up.qr); } catch { e.qr = up.qr; } }
    if (up.connection === "open") { e.conectado = true; e.qr = null; await atualizarGrupos(u); }
    if (up.connection === "close") { e.conectado = false; e.sock = null; }
  });
  return e;
}
async function atualizarGrupos(u) {
  const e = estado(u);
  if (!e.sock) return [];
  const todos = await e.sock.groupFetchAllParticipating();
  e.grupos = Object.values(todos).map((g) => ({ id: g.id, nome: g.subject, participantes: (g.participants || []).length || g.id }));
  return e.grupos;
}
async function enviar(u, papel, jid, texto, oficial, opcoes) {
  ambienteHomologacao.bloquearEnvioRealSeHomologacao(oficial ? 'meu-whatsapp/oficial' : 'meu-whatsapp/teste');
  u = limpar(u);
  const op = opcoes || {};
  const oferta = op.oferta || (texto && typeof texto === 'object' ? texto : null);
  let textoFinal = oferta ? String(oferta.mensagemAprovada || '') : String(texto || "");
  const pareceOferta = Boolean(oferta) || /R\$|https?:\/\//i.test(textoFinal);
  if (oficial && !podeOficial(u, papel)) throw new Error("Operador nao oficial para este envio.");
  const reg = registro(u);
  if (!reg.aceiteRisco) throw new Error("Sem aceite de risco registrado.");
  const e = estado(u);
  if (!e.sock || !e.conectado) throw new Error("WhatsApp deste usuario nao conectado.");
  if (!e.grupos.length) await atualizarGrupos(u);
  if (!destinoValido(e.grupos, jid)) throw new Error("Destino fora dos grupos deste usuario.");
  if (pareceOferta) {
    // Camada obrigatoria unica: sem oferta aprovada/reconfirmada nao sai.
    if (!oferta) { const erro = new Error("Envio de oferta exige oferta aprovada registrada; texto solto bloqueado."); erro.codigo = 'oferta_nao_aprovada'; throw erro; }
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
      payloadTexto: textoFinal || undefined
    });
    if (!autorizacao.ok) { const erro = new Error(autorizacao.motivo); erro.codigo = autorizacao.codigo; throw erro; }
    textoFinal = autorizacao.mensagem;
    oferta.etapaOferta = 'reconfirmada';
  }
  // Auditoria/idempotencia: registra 'enviando' antes; falha de
  // transporte vira 'duvidosa' (sem retentativa automatica).
  const chaveIdempotencia = oferta && oferta.aprovacaoId ? oferta.aprovacaoId + '|' + jid : null;
  if (pareceOferta && chaveIdempotencia) {
    await require('./registroOperacional').registrarAuditoria(
      { usuario: u, aprovacaoId: oferta.aprovacaoId, destino: jid, estado: 'enviando', chaveIdempotencia });
  }
  try {
    await e.sock.sendMessage(jid, { text: textoFinal });
  } catch (erroEnvio) {
    if (pareceOferta && chaveIdempotencia) {
      await require('./registroOperacional').registrarAuditoria(
        { usuario: u, aprovacaoId: oferta.aprovacaoId, destino: jid, estado: 'duvidosa', chaveIdempotencia,
          detalhe: { erro: String(erroEnvio && erroEnvio.message || erroEnvio).slice(0, 160) } }).catch(() => {});
    }
    throw erroEnvio;
  }
  if (pareceOferta && chaveIdempotencia) {
    await require('./registroOperacional').registrarAuditoria(
      { usuario: u, aprovacaoId: oferta.aprovacaoId, destino: jid, estado: 'enviada', chaveIdempotencia }).catch(() => {});
  }
  if (!oficial) gravar(u, { testeOk: true, testeEm: new Date().toISOString(), testeGrupo: jid, testeGrupos: [...new Set([...(reg.testeGrupos || []), jid])] });
  return { ok: true, oficial: !!oficial, jid };
}
const jobsLoteMulti = new Map(); function chaveTexto(texto) { let h = 0; const s = String(texto || ""); for (let i = 0; i < s.length; i++) { h = ((h << 5) - h + s.charCodeAt(i)) | 0; } return "t" + Math.abs(h) + ":" + s.length; } async function destinosValidos(u, jids) {   const e = estado(u);   if (!e.grupos.length) await atualizarGrupos(u);   const unicos = [...new Set((jids || []).map(String))];   const validos = unicos.filter((jid) => destinoValido(e.grupos, jid));   if (!validos.length) throw new Error("Selecione ao menos um grupo seu.");   if (validos.length !== unicos.length) throw new Error("Destino fora dos grupos deste usuario.");   return validos.map((jid) => { const g = e.grupos.find((x) => x.id === jid); return { jid, nome: (g && g.nome) || jid }; }); } async function salvarDestinos(u, jids) {   const destinos = await destinosValidos(u, jids);   gravar(u, { destinos, destinosEm: new Date().toISOString() });   return destinos; } function loteMultiAtual(u) { return registro(u).loteMulti || null; } function gravarLoteMulti(u, lote) { gravar(u, { loteMulti: lote }); } function esperar(ms) { return new Promise((r) => setTimeout(r, ms)); } async function aguardarSePausado(u, jid) {   for (;;) {     const lote = loteMultiAtual(u);     if (!lote || lote.estado === "cancelado") return false;     const g = (lote.grupos || []).find((x) => x.jid === jid);     if (!g || g.estado !== "pausado") return true;     await esperar(2000);   } } async function executarLoteMulti(u, papel, lote, textos, intervaloSegundos, limiteDiario, ofertasLote, opcoesLote) {   try {     for (const grupo of lote.grupos) {       grupo.estado = "enviando";       gravarLoteMulti(u, lote);       for (let i = 0; i < textos.length; i++) {         if (!(await aguardarSePausado(u, grupo.jid))) { lote.estado = "cancelado"; grupo.estado = "cancelado"; gravarLoteMulti(u, lote); return; }         const chave = grupo.jid + "|" + chaveTexto(textos[i]);         const reg = registro(u);         if ((reg.enviadosMulti || []).includes(chave)) {           grupo.duplicados++; grupo.processadas++;           lote.log.push({ em: new Date().toISOString(), jid: grupo.jid, nome: grupo.nome, indice: i + 1, total: textos.length, ok: false, duplicado: true });           lote.log = lote.log.slice(-200); lote.atualizadoEm = new Date().toISOString(); gravarLoteMulti(u, lote);           continue;         }         const hoje = new Date().toISOString().slice(0, 10);         const contador = reg.contadorData === hoje ? reg.contadorHoje || 0 : 0;         if (contador >= limiteDiario) { grupo.estado = "limite"; grupo.ultimoErro = "Limite diario atingido (" + limiteDiario + ")."; lote.estado = "limite"; gravarLoteMulti(u, lote); return; }         try {           await enviar(u, papel, grupo.jid, textos[i], true, Object.assign({}, opcoesLote || {}, { oferta: (ofertasLote || [])[i] }));           grupo.enviadas++; grupo.processadas++;           const reg2 = registro(u);           gravar(u, { enviadosMulti: [...(reg2.enviadosMulti || []), chave].slice(-2000), contadorData: hoje, contadorHoje: contador + 1 });           lote.log.push({ em: new Date().toISOString(), jid: grupo.jid, nome: grupo.nome, indice: i + 1, total: textos.length, ok: true });         } catch (err) {           grupo.erros++; grupo.processadas++; grupo.ultimoErro = err.message; grupo.estado = "erro";           lote.log.push({ em: new Date().toISOString(), jid: grupo.jid, nome: grupo.nome, indice: i + 1, total: textos.length, ok: false, erro: err.message });           lote.log = lote.log.slice(-200); lote.atualizadoEm = new Date().toISOString(); gravarLoteMulti(u, lote);           break;         }         lote.log = lote.log.slice(-200); lote.atualizadoEm = new Date().toISOString(); gravarLoteMulti(u, lote);         const ultimoGrupo = grupo === lote.grupos[lote.grupos.length - 1];         if (!(ultimoGrupo && i === textos.length - 1)) await esperar(intervaloSegundos * 1000);       }       if (grupo.estado === "enviando") grupo.estado = "concluido";       gravarLoteMulti(u, lote);     }     if (lote.estado === "enviando") lote.estado = lote.grupos.some((g) => g.estado === "erro") ? "concluido_com_erros" : "concluido";     lote.atualizadoEm = new Date().toISOString(); gravarLoteMulti(u, lote);   } finally { jobsLoteMulti.delete(limpar(u)); } } async function iniciarLoteMulti(u, papel, opcoes) {   ambienteHomologacao.bloquearEnvioRealSeHomologacao('meu-whatsapp/lote-multi');   opcoes = opcoes || {};   if (jobsLoteMulti.has(limpar(u))) throw new Error("Ja existe um lote multiplo em andamento para este usuario.");   if (!podeOficial(u, papel)) throw new Error("Operador nao oficial para envio em varios grupos.");   const ofertasLote = Array.isArray(opcoes.ofertas) ? opcoes.ofertas.filter(Boolean) : []; if (!ofertasLote.length) { const erro = new Error("Lote multi-grupo exige ofertas aprovadas registradas; textos soltos nao sao aceitos."); erro.codigo = 'oferta_nao_aprovada'; throw erro; } const textos = ofertasLote.map((o) => String(o.mensagemAprovada || "").trim()); if (textos.some((t) => !t)) { const erro = new Error("Oferta sem mensagem aprovada no lote multi-grupo."); erro.codigo = 'oferta_nao_aprovada'; throw erro; }   const destinos = await salvarDestinos(u, opcoes.jids || (registro(u).destinos || []).map((d) => d.jid));   const reg = registro(u);   const semTeste = destinos.filter((d) => !(reg.testeGrupo === d.jid || (reg.testeGrupos || []).includes(d.jid)));   if (semTeste.length) throw new Error("Faca a prova em teste nestes grupos antes do oficial: " + semTeste.map((d) => d.nome).join(", "));   const intervaloSegundos = Math.min(600, Math.max(5, Number(opcoes.intervaloSegundos) || 120));   const limiteDiario = Math.min(1000, Math.max(1, Number(opcoes.limiteDiario) || 100));   const lote = { estado: "enviando", iniciadoEm: new Date().toISOString(), atualizadoEm: new Date().toISOString(), intervaloSegundos, limiteDiario, totalOfertas: textos.length, grupos: destinos.map((d) => ({ jid: d.jid, nome: d.nome, total: textos.length, enviadas: 0, processadas: 0, erros: 0, duplicados: 0, estado: "aguardando", ultimoErro: null })), log: [] };   gravarLoteMulti(u, lote);   const job = executarLoteMulti(u, papel, lote, textos, intervaloSegundos, limiteDiario, ofertasLote, opcoes);   jobsLoteMulti.set(limpar(u), job);   job.catch(() => {});   return lote; } function controlarLoteMulti(u, jid, acao) {   const lote = loteMultiAtual(u);   if (!lote) throw new Error("Nenhum lote multiplo registrado.");   if (acao === "cancelar") { lote.estado = "cancelado"; lote.grupos.forEach((g) => { if (["enviando", "aguardando", "pausado"].includes(g.estado)) g.estado = "cancelado"; }); }   else { const g = lote.grupos.find((x) => x.jid === jid); if (!g) throw new Error("Grupo fora do lote atual."); g.estado = acao === "pausar" ? "pausado" : "enviando"; }   lote.atualizadoEm = new Date().toISOString(); gravarLoteMulti(u, lote); return lote; } function registrarRotas(app, deps) {   registrarRotasBase(app, deps);   const guard = (req, res) => { if (!deps.sessaoValida(req)) { res.status(401).json({ erro: "Sessao invalida" }); return null; } return deps.usuarioDaSessao(req); };   app.post("/api/meu-whatsapp/destinos", async (req, res) => { const u = guard(req, res); if (!u) return; try { res.json({ ok: true, destinos: await salvarDestinos(u.usuario || u, req.body.jids || []) }); } catch (err) { res.status(400).json({ erro: err.message }); } });   app.get("/api/meu-whatsapp/lote-multi", (req, res) => { const u = guard(req, res); if (!u) return; res.json({ ok: true, loteMulti: loteMultiAtual(u.usuario || u), destinos: registro(u.usuario || u).destinos || [] }); });   app.post("/api/meu-whatsapp/lote-multi", async (req, res) => { const u = guard(req, res); if (!u) return; try { res.json({ ok: true, loteMulti: await iniciarLoteMulti(u.usuario || u, u.papel, req.body || {}) }); } catch (err) { res.status(400).json({ erro: err.message }); } });   app.post("/api/meu-whatsapp/lote-multi/controle", (req, res) => { const u = guard(req, res); if (!u) return; try { res.json({ ok: true, loteMulti: controlarLoteMulti(u.usuario || u, req.body.jid, req.body.acao) }); } catch (err) { res.status(400).json({ erro: err.message }); } }); } function registrarRotasBase(app, { sessaoValida, usuarioDaSessao }) {
  const guard = (req, res) => { if (!sessaoValida(req)) { res.status(401).json({ erro: "Sessao invalida" }); return null; } return usuarioDaSessao(req); };
  app.get("/api/meu-whatsapp", (req, res) => { const u = guard(req, res); if (!u) return; const e = estado(u.usuario || u); const reg = registro(u.usuario || u); res.json({ conectado: e.conectado, qr: e.qr, grupos: e.grupos, aceiteRisco: !!reg.aceiteRisco, testeOk: !!reg.testeOk, podeOficial: podeOficial(u.usuario || u, u.papel), destinos: reg.destinos || [], testeGrupos: reg.testeGrupos || (reg.testeGrupo ? [reg.testeGrupo] : []), loteMulti: reg.loteMulti || null }); });
  app.post("/api/meu-whatsapp/aceite", (req, res) => { const u = guard(req, res); if (!u) return; if (!req.body || req.body.aceite !== true) return res.status(400).json({ erro: "Aceite explicito obrigatorio" }); gravar(u.usuario || u, { aceiteRisco: true, aceiteEm: new Date().toISOString() }); res.json({ ok: true }); });
  app.post("/api/meu-whatsapp/conectar", async (req, res) => { const u = guard(req, res); if (!u) return; try { await conectar(u.usuario || u); res.json({ ok: true }); } catch (err) { res.status(400).json({ erro: err.message }); } });
  app.get("/api/meu-whatsapp/grupos", async (req, res) => { const u = guard(req, res); if (!u) return; try { res.json({ grupos: await atualizarGrupos(u.usuario || u) }); } catch (err) { res.status(400).json({ erro: err.message }); } });
  app.post("/api/meu-whatsapp/teste", async (req, res) => { const u = guard(req, res); if (!u) return; try { res.json(await enviar(u.usuario || u, u.papel, req.body.jid, req.body.texto || "Teste Descontinhos da Babi (ambiente da dona, sem oferta oficial).", false)); } catch (err) { res.status(400).json({ erro: err.message }); } });
  app.post("/api/meu-whatsapp/oficial", async (req, res) => { const u = guard(req, res); if (!u) return; try { res.json(await enviar(u.usuario || u, u.papel, req.body.jid, req.body.texto, true, { oferta: req.body.oferta, verificarOferta: deps.verificarOferta })); } catch (err) { res.status(400).json({ erro: err.message }); } });
}
module.exports = { limpar, sessaoId, podeOficial, destinoValido, registro, gravar, estado, conectar, atualizarGrupos, enviar, registrarRotas, salvarDestinos, iniciarLoteMulti, controlarLoteMulti, loteMultiAtual, definirVerificador };

/* Fone manual Por repetido: whatsappUsuario.enviar mandava texto cru. Canonicalizar antes sendMessage em teste/oficial/lote multi. */
;(function(){function numeroManual(v){var s=String(v||'').replace(/R\$/gi,'').trim();if(s.includes(','))s=s.replace(/\./g,'').replace(',','.');return Number(s.replace(/[^0-9.]/g,''))||0;}function moedaManual(v){return 'R$ '+Number(v).toFixed(2).replace('.',',');}function canonicalizarTextoManual(texto,oferta){return String(texto||(oferta&&oferta.mensagemAprovada)||'');} function canonicalizarTextoManualLegado(texto,oferta){oferta=oferta||{};var base=String(texto||oferta.mensagemPronta||oferta.mensagemPreview||oferta.texto||'');if(!/R\$|por apenas|https?:\/\//i.test(base)&&!(Number(oferta.preco||oferta.precoPromocional)>0))return base;var preco=Number(oferta.preco||oferta.precoPromocional||oferta.precoPor)||0;var original=Number(oferta.precoOriginal||oferta.precoAntigo||oferta.original_price)||0;var linhas=base.split(/\r?\n/).map(function(s){return s.trim();}).filter(Boolean);linhas.forEach(function(l){var m=l.match(/R\$\s*([0-9.]+,[0-9]{2}|[0-9]+(?:\.[0-9]{2})?)/);if(!m)return;var v=numeroManual(m[1]);if(/de\b/i.test(l)&&!original)original=v;if(/por apenas|por\b/i.test(l)&&!preco)preco=v;});var links=base.match(/https?:\/\/[^\s]+/g)||[];var link=oferta.linkAfiliado||oferta.link||links.find(function(u){return /meli\.la/i.test(u);})||links[0]||'';var manter=[];linhas.forEach(function(l){if(/por apenas/i.test(l))return;if(/de\b.*R\$/i.test(l))return;if(/por\b.*R\$/i.test(l))return;if(/https?:\/\//.test(l))return;if(/esta oferta pode acabar/i.test(l))return;if(/vem\s*descontinho|vemdescontinhoai/i.test(l))return;if(!manter.includes(l))manter.push(l);});var titulo=oferta.titulo||oferta.nome||'';if(titulo&&!manter.some(function(l){return l.includes(titulo)||titulo.includes(l);}))manter.unshift(titulo);var out=manter.filter(function(l){return !/descontinhos da babi/i.test(l);});if(original>preco&&preco>0)out.push('De '+moedaManual(original));if(preco>0)out.push('Por apenas '+moedaManual(preco));if(link)out.push(link);out.push('🛍️ Descontinhos da Babi');out.push('');out.push('_Esta oferta pode acabar a qualquer momento!_');return out.join('\n');}
var enviarBaseManual=module.exports.enviar;module.exports.canonicalizarTextoManual=canonicalizarTextoManual;module.exports.enviar=async function(u,papel,jid,texto,oficial,opcoes){return enviarBaseManual(u,papel,jid,texto,oficial,opcoes);};try{enviar=module.exports.enviar;}catch(e){}})();

;(function(){try{var f=require('./ofertaFormato');['canonicalizarTextoManual','normalizarTextoManual','montarMensagemManual'].forEach(function(n){var orig=module.exports[n];if(typeof orig==='function')module.exports[n]=function(){var r=orig.apply(this,arguments);try{if(typeof r==='string')return f.formatarMensagemOferta(r,{});if(r&&typeof r==='object'){['mensagem','texto','mensagemPronta','caption'].forEach(function(k){if(typeof r[k]==='string')r[k]=f.formatarMensagemOferta(r[k],{});});if(r.payload)f.aplicarFormatoPayload(r.payload,arguments[0]);}}catch(e){}return r;};});}catch(e){}})();
