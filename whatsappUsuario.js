// WhatsApp por usuario: QR/sessao cifrada isolada, aceite de risco e prova em teste antes do oficial.
const fs = require("fs");
const path = require("path");
const { criarAuthStateCriptografado } = require("./sessaoCriptografada");
const estados = new Map();
const arquivo = path.join(__dirname, "whatsapp-usuario-estado.json");
function limpar(u) { return String(u || "").toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 40); }
function sessaoId(u) { return "usuario-" + limpar(u); }
function podeOficial(u, papel) { u = limpar(u); return papel === "admin" || u === "lucas-barbara" || u === "mariana"; }
function destinoValido(grupos, jid) { return /@g\.us$/.test(String(jid || "")) && (grupos || []).some((g) => g.id === jid); }
function lerRegistros() { try { return JSON.parse(fs.readFileSync(arquivo, "utf8")); } catch { return {}; } }
function salvarRegistros(r) { try { fs.writeFileSync(arquivo, JSON.stringify(r)); } catch {} }
function registro(u) { const r = lerRegistros(); return r[limpar(u)] || {}; }
function gravar(u, patch) { const r = lerRegistros(); r[limpar(u)] = { ...(r[limpar(u)] || {}), ...patch }; salvarRegistros(r); return r[limpar(u)]; }
function estado(u) { u = limpar(u); if (!estados.has(u)) estados.set(u, { sock: null, qr: null, conectado: false, grupos: [] }); return estados.get(u); }
async function conectar(u) {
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
  e.grupos = Object.values(todos).map((g) => ({ id: g.id, nome: g.subject || g.id }));
  return e.grupos;
}
async function enviar(u, papel, jid, texto, oficial) {
  u = limpar(u);
  const reg = registro(u);
  if (!reg.aceiteRisco) throw new Error("Sem aceite de risco registrado.");
  const e = estado(u);
  if (!e.sock || !e.conectado) throw new Error("WhatsApp deste usuario nao conectado.");
  if (!e.grupos.length) await atualizarGrupos(u);
  if (!destinoValido(e.grupos, jid)) throw new Error("Destino fora dos grupos deste usuario.");
  if (oficial && !podeOficial(u, papel)) throw new Error("Operador nao envia oficial; somente Lucas/Barbara ou a dona do ambiente.");
  if (oficial && !reg.testeOk) throw new Error("Faca a prova em teste neste grupo antes do envio oficial.");
  await e.sock.sendMessage(jid, { text: String(texto || "") });
  if (!oficial) gravar(u, { testeOk: true, testeEm: new Date().toISOString(), testeGrupo: jid });
  return { ok: true, oficial: !!oficial, jid };
}
function registrarRotas(app, { sessaoValida, usuarioDaSessao }) {
  const guard = (req, res) => { if (!sessaoValida(req)) { res.status(401).json({ erro: "Sessao invalida" }); return null; } return usuarioDaSessao(req); };
  app.get("/api/meu-whatsapp", (req, res) => { const u = guard(req, res); if (!u) return; const e = estado(u.usuario || u); const reg = registro(u.usuario || u); res.json({ conectado: e.conectado, qr: e.qr, grupos: e.grupos, aceiteRisco: !!reg.aceiteRisco, testeOk: !!reg.testeOk, podeOficial: podeOficial(u.usuario || u, u.papel) }); });
  app.post("/api/meu-whatsapp/aceite", (req, res) => { const u = guard(req, res); if (!u) return; if (!req.body || req.body.aceite !== true) return res.status(400).json({ erro: "Aceite explicito obrigatorio" }); gravar(u.usuario || u, { aceiteRisco: true, aceiteEm: new Date().toISOString() }); res.json({ ok: true }); });
  app.post("/api/meu-whatsapp/conectar", async (req, res) => { const u = guard(req, res); if (!u) return; try { await conectar(u.usuario || u); res.json({ ok: true }); } catch (err) { res.status(400).json({ erro: err.message }); } });
  app.get("/api/meu-whatsapp/grupos", async (req, res) => { const u = guard(req, res); if (!u) return; try { res.json({ grupos: await atualizarGrupos(u.usuario || u) }); } catch (err) { res.status(400).json({ erro: err.message }); } });
  app.post("/api/meu-whatsapp/teste", async (req, res) => { const u = guard(req, res); if (!u) return; try { res.json(await enviar(u.usuario || u, u.papel, req.body.jid, req.body.texto || "Teste Descontinhos da Babi (ambiente da dona, sem oferta oficial).", false)); } catch (err) { res.status(400).json({ erro: err.message }); } });
  app.post("/api/meu-whatsapp/oficial", async (req, res) => { const u = guard(req, res); if (!u) return; try { res.json(await enviar(u.usuario || u, u.papel, req.body.jid, req.body.texto, true)); } catch (err) { res.status(400).json({ erro: err.message }); } });
}
module.exports = { limpar, sessaoId, podeOficial, destinoValido, registro, gravar, estado, conectar, atualizarGrupos, enviar, registrarRotas };
