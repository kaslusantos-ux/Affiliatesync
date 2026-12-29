// contas.js - Contas-1: contas individuais do painel.
// Lucas+Barbara = admin (unicos a enviar para grupo oficial).
// Patricia, Mariana e Rafael = operadores, senha propria.
// Armazenamento: Supabase (tabela contas_painel) quando configurado;
// arquivo local .contas-painel.json apenas para desenvolvimento/teste.
// Senha e convite guardados so como hash; nenhum segredo e retornado.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { normalizarUrlSupabase } = require('./supabaseUrl');
const ARQUIVO = process.env.CONTAS_ARQUIVO || path.join(__dirname, '.contas-painel.json');
const CONTAS = [
  { id: 'lucas-barbara', login: 'lucas-barbara', nome: 'Lucas + Barbara', papel: 'admin' },
  { id: 'patricia', login: 'patricia', nome: 'Patricia Pereira de Barros', papel: 'operador' },
  { id: 'mariana', login: 'mariana', nome: 'Mariana Baptistini', papel: 'operador' },
  { id: 'rafael', login: 'rafael', nome: 'Rafael Baptistini', papel: 'operador' },
  ...(process.env.HOMOLOGACAO==='1'?[{ id: 'lucas-teste', login: 'lucas-teste', nome: 'Lucas Teste (homologação)', papel: 'operador' }]:[]),
];
function supabaseConfig() { const url = normalizarUrlSupabase(process.env.SUPABASE_URL); const chave = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim(); return url && chave ? { url: url, chave: chave } : null; }
async function supabaseFetch(caminho, opcoes) {
  const cfg = supabaseConfig();
  const r = await fetch(cfg.url + '/rest/v1/' + caminho, Object.assign({}, opcoes || {}, { headers: Object.assign({ apikey: cfg.chave, authorization: 'Bearer ' + cfg.chave, 'content-type': 'application/json', prefer: 'resolution=merge-duplicates,return=representation' }, (opcoes && opcoes.headers) || {}) }));
  const texto = await r.text(); let dados = null; try { dados = texto ? JSON.parse(texto) : null; } catch (e) {}
  if (!r.ok) { const e = new Error('Supabase contas_painel HTTP ' + r.status + (r.status === 404 ? ' (tabela ainda nao criada)' : '')); e.status = 503; throw e; }
  return dados;
}
function lerLocal() { try { return JSON.parse(fs.readFileSync(ARQUIVO, 'utf8')); } catch (e) { return {}; } }
function gravarLocal(dados) { const tmp = ARQUIVO + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(dados, null, 2), { mode: 0o600 }); fs.renameSync(tmp, ARQUIVO); }
async function lerRegistros() {
  if (!supabaseConfig()) return lerLocal();
  const linhas = await supabaseFetch('contas_painel?select=*');
  const dados = {};
  for (const l of linhas || []) dados[l.id] = { senhaHash: l.senha_hash, conviteHash: l.convite_hash, conviteExpiraEm: l.convite_expira_em ? Date.parse(l.convite_expira_em) : null };
  return dados;
}
async function gravarRegistro(base, registro) {
  if (!supabaseConfig()) { const dados = lerLocal(); if (registro) dados[base.id] = registro; else delete dados[base.id]; gravarLocal(dados); return; }
  if (!registro) { await supabaseFetch('contas_painel?id=eq.' + encodeURIComponent(base.id), { method: 'DELETE' }); return; }
  await supabaseFetch('contas_painel', { method: 'POST', body: JSON.stringify({ id: base.id, login: base.login, nome: base.nome, papel: base.papel, senha_hash: registro.senhaHash || null, convite_hash: registro.conviteHash || null, convite_expira_em: registro.conviteExpiraEm ? new Date(registro.conviteExpiraEm).toISOString() : null }) });
}
function normalizarLogin(login) { return String(login || '').trim().toLowerCase(); }
function contaBase(login) { const l = normalizarLogin(login); return CONTAS.find(c => c.login === l) || null; }
function hashSenha(senha) { const salt = crypto.randomBytes(16).toString('hex'); return salt + ':' + crypto.scryptSync(String(senha), salt, 64).toString('hex'); }
function senhaConfere(senha, guardado) { if (!guardado || !guardado.includes(':')) return false; const p = guardado.split(':'); const hash = crypto.scryptSync(String(senha || ''), p[0], 64); const esperado = Buffer.from(p[1], 'hex'); return esperado.length === hash.length && crypto.timingSafeEqual(hash, esperado); }
function hashConvite(codigo) { return crypto.createHash('sha256').update(String(codigo || '').trim().toUpperCase()).digest('hex'); }
function contaPublica(base, registro) { return { id: base.id, login: base.login, nome: base.nome, papel: base.papel, admin: base.papel === 'admin', podeEnviarGrupoOficial: true, primeiroAcessoPendente: !(registro && registro.senhaHash) }; }
async function listarContas() { const dados = await lerRegistros(); return CONTAS.map(c => contaPublica(c, dados[c.id])); }
async function gerarConvite(login) { const base = contaBase(login); if (!base) { const e = new Error('Conta nao encontrada.'); e.status = 404; throw e; } const dados = await lerRegistros(); const codigo = crypto.randomBytes(4).toString('hex').toUpperCase(); await gravarRegistro(base, Object.assign({}, dados[base.id], { conviteHash: hashConvite(codigo), conviteExpiraEm: Date.now() + 7 * 24 * 60 * 60 * 1000 })); return { login: base.login, nome: base.nome, codigoConvite: codigo, validadeDias: 7 }; }
async function cadastrarPrimeiroAcesso(login, codigoConvite, senha) { const base = contaBase(login); if (!base) { const e = new Error('Conta nao encontrada.'); e.status = 404; throw e; } if (String(senha || '').length < 8) { const e = new Error('A senha precisa ter pelo menos 8 caracteres.'); e.status = 400; throw e; } const registro = (await lerRegistros())[base.id] || {}; if (registro.senhaHash) { const e = new Error('Esta conta ja tem senha. Use a tela de entrar ou peca um novo convite ao admin.'); e.status = 409; throw e; } if (!registro.conviteHash || registro.conviteExpiraEm < Date.now() || hashConvite(codigoConvite) !== registro.conviteHash) { const e = new Error('Codigo de convite invalido ou vencido. Peca um novo ao Lucas.'); e.status = 401; throw e; } const novo = { senhaHash: hashSenha(senha) }; await gravarRegistro(base, novo); return contaPublica(base, novo); }
async function autenticar(login, senha) { const base = contaBase(login); if (!base) return null; const registro = (await lerRegistros())[base.id]; if (!registro || !senhaConfere(senha, registro.senhaHash)) return null; return contaPublica(base, registro); }
async function resetarConta(login) { const base = contaBase(login); if (!base) { const e = new Error('Conta nao encontrada.'); e.status = 404; throw e; } await gravarRegistro(base, null); return contaPublica(base, null); }
function contaPorId(id) { const base = CONTAS.find(c => c.id === id); return base ? contaPublica(base, { senhaHash: 'sessao' }) : null; }
module.exports = { CONTAS, listarContas, gerarConvite, cadastrarPrimeiroAcesso, autenticar, resetarConta, contaPorId, contaBase };
