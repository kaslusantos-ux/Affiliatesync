'use strict';
// Excecao controlada Mariana (homologacao): conexao e transporte
// separados, vaga duravel atomica via idempotencia, socket individual.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ambiente = require('../ambienteHomologacao.js');
const whatsappUsuario = require('../whatsappUsuario.js');
const whatsappAuto = require('../whatsappAuto.js');
const envioSeguro = require('../envioSeguro.js');

const JID = '120363000000000000@g.us';
const VARS = ['HOMOLOGACAO', 'HOMOLOGACAO_EXCECAO_CONEXAO_USUARIO',
  'HOMOLOGACAO_EXCECAO_CONEXAO_EXPIRA_EM', 'HOMOLOGACAO_EXCECAO_ID',
  'HOMOLOGACAO_EXCECAO_USUARIO', 'HOMOLOGACAO_EXCECAO_GRUPO_JID',
  'HOMOLOGACAO_EXCECAO_LIMITE', 'HOMOLOGACAO_EXCECAO_EXPIRA_EM',
  'HOMOLOGACAO_EXCECAO_APROVACOES', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'];
const emHoras = (h) => new Date(Date.now() + h * 3600 * 1000).toISOString();

function cenario(opcoes) {
  const o = opcoes || {};
  const salvas = {};
  VARS.forEach((v) => { salvas[v] = process.env[v]; delete process.env[v]; });
  process.env.HOMOLOGACAO = '1';
  if (o.conexao) {
    process.env.HOMOLOGACAO_EXCECAO_CONEXAO_USUARIO = 'mariana';
    process.env.HOMOLOGACAO_EXCECAO_CONEXAO_EXPIRA_EM = emHoras(2);
  }
  if (o.transporte !== false) {
    process.env.HOMOLOGACAO_EXCECAO_ID = 'missao-mariana-1';
    process.env.HOMOLOGACAO_EXCECAO_USUARIO = 'mariana';
    process.env.HOMOLOGACAO_EXCECAO_GRUPO_JID = JID;
    process.env.HOMOLOGACAO_EXCECAO_LIMITE = '3';
    process.env.HOMOLOGACAO_EXCECAO_EXPIRA_EM = emHoras(2);
    process.env.HOMOLOGACAO_EXCECAO_APROVACOES = 'aprov1,aprov2,aprov3';
  }
  if (o.env) Object.assign(process.env, o.env);
  const arquivoRegistro = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'excecao-')), 'registro.json');
  // Supabase falso duravel (envios_auditoria): a vaga da excecao nao
  // aceita fallback local; testes injetam env+fetch do Supabase.
  const linhasAuditoria = new Map();
  const fetchSupabase = async (url, opFetch) => {
    const u = new URL(url); const metodo = (opFetch && opFetch.method) || 'GET';
    const corpo = opFetch && opFetch.body ? JSON.parse(opFetch.body) : null;
    let dados = [];
    if (metodo === 'GET') {
      const chave = u.searchParams.get('chave_idempotencia') || '';
      const valor = chave.replace(/^eq\./, '');
      dados = [...linhasAuditoria.values()].filter((l) => l.chave_idempotencia === valor);
    } else if (metodo === 'POST') {
      if (!linhasAuditoria.has(corpo.id)) { linhasAuditoria.set(corpo.id, corpo); dados = [corpo]; }
    } else if (metodo === 'PATCH') {
      const id = (u.searchParams.get('id') || '').replace(/^eq\./, '');
      const estadoEq = (u.searchParams.get('estado') || '').replace(/^eq\./, '');
      const linha = linhasAuditoria.get(id);
      if (linha && (!estadoEq || linha.estado === estadoEq)) {
        Object.assign(linha, corpo); dados = [linha];
      }
    }
    return { ok: true, status: 200, text: async () => JSON.stringify(dados) };
  };
  const registroOpcoesPadrao = { exigirSupabase: true,
    env: { SUPABASE_URL: 'https://homologacao.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'chave-teste' }, fetch: fetchSupabase };
  const arquivoEstado = path.join(__dirname, '..', 'whatsapp-usuario-estado.json');
  const estadoAnterior = fs.existsSync(arquivoEstado) ? fs.readFileSync(arquivoEstado, 'utf8') : null;
  const originais = {
    reservar: whatsappAuto.reservarContadorDiario,
    liberar: whatsappAuto.liberarReservaContador,
    limite: whatsappAuto.limiteEfetivo, hoje: whatsappAuto.hojeLocal,
    autorizar: envioSeguro.autorizarEnvio,
    bloqueio: envioSeguro.garantirBloqueioGlobal,
    finalizar: envioSeguro.finalizarReserva
  };
  const chamadas = { transporte: 0, contador: 0 };
  whatsappUsuario.limparCacheRegistros();
  whatsappUsuario.gravar('mariana', { aceiteRisco: true });
  whatsappUsuario.gravar('rafael', { aceiteRisco: true });
  const prepararEstado = (u) => {
    const e = whatsappUsuario.estado(u);
    e.conectado = true;
    e.grupos = [{ id: JID, nome: 'Teste Mariana' }, { id: '999@g.us', nome: 'Outro' }];
    e.sock = { sendMessage: async () => {
      chamadas.transporte++;
      if (o.falhaTransporte) throw new Error('socket caiu');
      return { key: { id: 'm' + chamadas.transporte } };
    }, end: () => { chamadas.encerrado = true; } };
    return e;
  };
  prepararEstado('mariana'); prepararEstado('rafael');
  envioSeguro.garantirBloqueioGlobal = async () => true;
  envioSeguro.autorizarEnvio = async (op) => {
    if (o.aoAutorizar) await o.aoAutorizar(op);
    if (o.falhaAutorizacao) return { ok: false, codigo: 'preco_nao_confirmado', motivo: 'sem evidencia' };
    return { ok: true, mensagem: 'oferta aprovada',
      chaveIdempotencia: op.usuario + '|' + op.oferta.aprovacaoId + '|' + op.destinoJid };
  };
  envioSeguro.finalizarReserva = async () => ({});
  whatsappAuto.limiteEfetivo = () => 100;
  whatsappAuto.hojeLocal = () => '2026-12-31';
  whatsappAuto.reservarContadorDiario = async (usuario) => (
    { id: 'res-' + (++chamadas.contador), usuario, dia: '2026-12-31', contador: chamadas.contador });
  whatsappAuto.liberarReservaContador = async () => ({});
  const enviar = (extra) => {
    const e = Object.assign({ usuario: 'mariana', jid: JID, aprovacaoId: 'aprov1',
      oficial: true, rota: 'individual-manual' }, extra || {});
    const oferta = Object.assign({ aprovacaoId: e.aprovacaoId,
      mensagemAprovada: 'oferta aprovada', _usuario: e.usuario }, e.oferta || {});
    return whatsappUsuario.enviar(e.usuario, 'operador', e.jid, '', e.oficial,
      { oferta, origemOperacao: e.rota,
        registroOpcoes: e.registroOpcoes || registroOpcoesPadrao });
  };
  const restaurar = () => {
    Object.assign(whatsappAuto, { reservarContadorDiario: originais.reservar,
      liberarReservaContador: originais.liberar, limiteEfetivo: originais.limite,
      hojeLocal: originais.hoje });
    Object.assign(envioSeguro, { autorizarEnvio: originais.autorizar,
      garantirBloqueioGlobal: originais.bloqueio, finalizarReserva: originais.finalizar });
    VARS.forEach((v) => { if (salvas[v] == null) delete process.env[v]; else process.env[v] = salvas[v]; });
    whatsappUsuario.limparCacheRegistros();
    if (estadoAnterior == null) { try { fs.unlinkSync(arquivoEstado); } catch (err) {} }
    else fs.writeFileSync(arquivoEstado, estadoAnterior);
  };
  return { chamadas, enviar, restaurar, arquivoRegistro, prepararEstado, linhasAuditoria };
}

test('1 sem variaveis: bloqueio integral preservado (envio e conexao)', async () => {
  const c = cenario({ transporte: false });
  try {
    await assert.rejects(c.enviar(), (e) => e.codigo === 'HOMOLOGACAO_ENVIO_REAL_BLOQUEADO');
    assert.strictEqual(c.chamadas.transporte, 0);
    whatsappUsuario.estado('mariana').sock = null;
    whatsappUsuario.estado('mariana').conectado = false;
    await assert.rejects(whatsappUsuario.conectar('mariana'),
      (e) => e.codigo === 'HOMOLOGACAO_ENVIO_REAL_BLOQUEADO');
  } finally { c.restaurar(); }
});

test('2 conexao separada: conecta e identifica grupos sem liberar transporte', async () => {
  const c = cenario({ conexao: true, transporte: false });
  try {
    assert.strictEqual(ambiente.avaliarExcecaoConexao({ usuario: 'mariana' }).permitida, true);
    assert.strictEqual(ambiente.avaliarExcecaoConexao({ usuario: 'rafael' }).permitida, false);
    await assert.rejects(c.enviar(), (e) => e.codigo === 'HOMOLOGACAO_ENVIO_REAL_BLOQUEADO');
    const e = whatsappUsuario.estado('mariana');
    e.sock = null; e.conectado = false; e.conectando = null; e.operacao = null;
    const sockFake = { ev: { on: () => {} }, end: () => {} };
    await whatsappUsuario.conectar('mariana', { criarSocket: async () => ({ sock: sockFake }) });
    assert.strictEqual(whatsappUsuario.estado('mariana').sock, sockFake);
    // Revogacao: encerra conexao temporaria preservando credenciais.
    whatsappUsuario.encerrarConexao('mariana');
    assert.strictEqual(whatsappUsuario.estado('mariana').sock, null);
    assert.strictEqual(whatsappUsuario.estado('mariana').conectado, false);
  } finally { c.restaurar(); }
});

test('3 tres envios autorizados; repeticao e 4a aprovacao bloqueiam', async () => {
  const c = cenario({ conexao: true });
  try {
    for (const aprovacaoId of ['aprov1', 'aprov2', 'aprov3']) {
      const r = await c.enviar({ aprovacaoId });
      assert.strictEqual(r.status, 'enviada');
    }
    assert.strictEqual(c.chamadas.transporte, 3);
    await assert.rejects(c.enviar({ aprovacaoId: 'aprov1' }),
      (e) => e.codigo === 'HOMOLOGACAO_EXCECAO_NEGADA' && e.motivo === 'vaga_excecao_consumida');
    await assert.rejects(c.enviar({ aprovacaoId: 'aprov4' }),
      (e) => e.codigo === 'HOMOLOGACAO_EXCECAO_NEGADA');
    assert.strictEqual(c.chamadas.transporte, 3);
  } finally { c.restaurar(); }
});

test('4 desvios de usuario/destino/rota bloqueiam sem transporte', async () => {
  const c = cenario({});
  try {
    for (const extra of [
      { usuario: 'rafael' }, { jid: '999@g.us' },
      { rota: 'lote-automatico' }, { rota: 'agendamento' },
      { rota: 'lote-retomada' }, { rota: 'multi-grupo' },
      { rota: undefined }, { oficial: false }
    ]) {
      await assert.rejects(c.enviar(extra),
        (e) => e.codigo === 'HOMOLOGACAO_EXCECAO_NEGADA');
    }
    assert.strictEqual(c.chamadas.transporte, 0);
  } finally { c.restaurar(); }
});

test('5 vaga cancelada reativa; duvidosa consome a vaga', async () => {
  let falhar = true;
  const c = cenario({ aoAutorizar: async () => {
    if (falhar) { falhar = false; throw new Error('reconfirmacao caiu'); }
  } });
  try {
    await assert.rejects(c.enviar());
    const r = await c.enviar(); // mesma aprovacao, vaga devolvida
    assert.strictEqual(r.status, 'enviada');
    assert.strictEqual(c.chamadas.transporte, 1);
  } finally { c.restaurar(); }
  const c2 = cenario({ falhaTransporte: true });
  try {
    await assert.rejects(c2.enviar(), (e) => e.transporteIniciado === true);
    await assert.rejects(c2.enviar(),
      (e) => e.codigo === 'HOMOLOGACAO_EXCECAO_NEGADA' && e.motivo === 'vaga_excecao_consumida');
    assert.strictEqual(c2.chamadas.transporte, 1);
  } finally { c2.restaurar(); }
});

test('6 concorrencia na mesma aprovacao: so um transporta', async () => {
  const c = cenario({});
  try {
    const resultados = await Promise.allSettled([c.enviar(), c.enviar()]);
    assert.strictEqual(resultados.filter((r) => r.status === 'fulfilled').length, 1);
    assert.strictEqual(c.chamadas.transporte, 1);
  } finally { c.restaurar(); }
});

test('7 revogacao durante a autorizacao bloqueia colado ao transporte', async () => {
  const c = cenario({ aoAutorizar: async () => {
    delete process.env.HOMOLOGACAO_EXCECAO_APROVACOES;
  } });
  try {
    await assert.rejects(c.enviar(), (e) => e.codigo === 'HOMOLOGACAO_EXCECAO_NEGADA');
    assert.strictEqual(c.chamadas.transporte, 0);
  } finally { c.restaurar(); }
});

test('8 producao inerte mesmo com variaveis presentes', async () => {
  const c = cenario({});
  try {
    delete process.env.HOMOLOGACAO;
    assert.strictEqual(ambiente.avaliarExcecaoConexao({ usuario: 'mariana' }).permitida, false);
    assert.strictEqual(ambiente.configExcecaoTransporte(), null);
    const r = await c.enviar(); // fluxo normal de producao, sem vaga de excecao
    assert.strictEqual(r.status, 'enviada');
    assert.strictEqual(fs.existsSync(c.arquivoRegistro), false);
  } finally { c.restaurar(); }
});

test('9 configuracao invalida nao cria excecao', async () => {
  const base = { HOMOLOGACAO: '1', HOMOLOGACAO_EXCECAO_ID: 'missao-1',
    HOMOLOGACAO_EXCECAO_USUARIO: 'mariana', HOMOLOGACAO_EXCECAO_GRUPO_JID: JID,
    HOMOLOGACAO_EXCECAO_LIMITE: '3', HOMOLOGACAO_EXCECAO_EXPIRA_EM: emHoras(2),
    HOMOLOGACAO_EXCECAO_APROVACOES: 'a1,a2,a3' };
  assert.ok(ambiente.configExcecaoTransporte(base));
  assert.strictEqual(ambiente.configExcecaoTransporte(
    Object.assign({}, base, { HOMOLOGACAO_EXCECAO_LIMITE: '4' })), null);
  assert.strictEqual(ambiente.configExcecaoTransporte(
    Object.assign({}, base, { HOMOLOGACAO_EXCECAO_APROVACOES: 'a1,a2,a3,a4' })), null);
  assert.strictEqual(ambiente.configExcecaoTransporte(
    Object.assign({}, base, { HOMOLOGACAO_EXCECAO_EXPIRA_EM: emHoras(25) })), null);
  assert.strictEqual(ambiente.configExcecaoTransporte(
    Object.assign({}, base, { HOMOLOGACAO_EXCECAO_EXPIRA_EM: emHoras(-1) })), null);
  assert.strictEqual(ambiente.configExcecaoTransporte(
    Object.assign({}, base, { HOMOLOGACAO_EXCECAO_USUARIO: 'rafael' })), null);
  assert.strictEqual(ambiente.configExcecaoTransporte(
    Object.assign({}, base, { HOMOLOGACAO_EXCECAO_GRUPO_JID: 'grupo@g.us' })), null);
});

test('10 principal continua bloqueado em homologacao', async () => {
  const c = cenario({ conexao: true });
  try {
    await assert.rejects(
      whatsappAuto.enviarOfertaPreview({ aprovacaoId: 'aprov1', _usuario: 'mariana' },
        { usuario: 'mariana', destinoJid: JID }),
      (e) => e.codigo === 'HOMOLOGACAO_ENVIO_REAL_BLOQUEADO');
  } finally { c.restaurar(); }
});

test('11 reserva da excecao sem Supabase: falha fechado, sem fallback local', async () => {
  const c = cenario({});
  try {
    await assert.rejects(
      c.enviar({ registroOpcoes: { arquivo: c.arquivoRegistro, env: {} } }),
      (e) => e.codigo === 'reserva_duravel_indisponivel');
    assert.strictEqual(c.chamadas.transporte, 0);
    assert.strictEqual(fs.existsSync(c.arquivoRegistro), false);
    // Com Supabase duravel a mesma aprovacao envia (vaga nao consumida).
    const r = await c.enviar();
    assert.strictEqual(r.status, 'enviada');
    assert.strictEqual(c.linhasAuditoria.size, 1);
    assert.strictEqual([...c.linhasAuditoria.values()][0].estado, 'enviada');
  } finally { c.restaurar(); }
});

test('12 oferta ficticia do Laboratorio bloqueada no transporte real', async () => {
  const c = cenario({});
  try {
    for (const oferta of [
      { simuladaHomologacao: true },
      { simulado: true, origem: 'simulacao-homologacao' },
      { id: 'simulacao-homologacao-ml-1' },
      { linkAfiliado: 'https://example.invalid/afiliatesync-simulacao/sim-2' },
      { titulo: '[SIMULAÇÃO] Fone (homologação)' }
    ]) {
      await assert.rejects(c.enviar({ oferta }),
        (e) => e.codigo === 'OFERTA_FICTICIA_LABORATORIO' && e.transporteIniciado === false);
    }
    // Aprovacao de simulacao tambem bloqueia, mesmo fora da allowlist.
    await assert.rejects(c.enviar({ aprovacaoId: 'simulacao-homologacao-x' }),
      (e) => e.codigo === 'OFERTA_FICTICIA_LABORATORIO');
    assert.strictEqual(c.chamadas.transporte, 0);
    assert.strictEqual(c.linhasAuditoria.size, 0); // nenhuma vaga consumida
    const r = await c.enviar(); // oferta real aprovada segue enviando
    assert.strictEqual(r.status, 'enviada');
    assert.strictEqual(c.chamadas.transporte, 1);
  } finally { c.restaurar(); }
});

test('13 interface: Mariana ve Enviar oferta de teste; demais simulacao', () => {
  const operacao = fs.readFileSync(path.join(__dirname, '..', 'public/js/app/operacao.js'), 'utf8');
  const core = fs.readFileSync(path.join(__dirname, '..', 'public/js/app/core.js'), 'utf8');
  assert.match(core, /excecaoTransportePermitida/);
  assert.match(operacao, /function excecaoMarianaAtiva\(\)/);
  assert.match(operacao, /excecaoMarianaAtiva\(\)[\s\S]{0,300}Enviar oferta de teste/);
  assert.match(operacao, /data-action="lote-enviar"[\s\S]{0,120}Enviar oferta de teste/);
  assert.match(operacao, /Revisar e simular/); // simulacao mantida p/ demais
  assert.match(operacao, /Oferta fictícia do Laboratório de Testes não pode ser enviada/);
});

test('14 interface renderiza botao conforme autorizacao vigente', () => {
  const vm = require('node:vm');
  const codigo = fs.readFileSync(
    path.join(__dirname, '..', 'public/js/app/operacao.js'), 'utf8');
  const renderizar = (excecaoTransportePermitida) => {
    const paginas = {};
    const estado = { homologacao: true, excecaoTransportePermitida,
      fila: [], previas: [], modelos: [], destino: null, destinoAberto: false,
      waStatus: null, lotTab: 'montar', loteAtual: null, log: [],
      agendamentosServidor: [], expandidos: new Set(), escolhaModelo: null };
    const app = { estado, esc: (v) => String(v == null ? '' : v),
      lerJson: (k, padrao) => padrao, gruposReais: () => [],
      aprovada: () => false, precisaNovaAprovacao: () => false,
      itemProduto: (i) => i, cabecalhoPagina: (t, sub, extra) => extra || '',
      abas: () => '', vazio: (t) => t, statusHtml: (t) => t,
      registrarPagina: (nome, fn) => { paginas[nome] = fn; },
      registrarAcoes: () => {} };
    const janela = { AffiliateSyncApp: app };
    vm.runInNewContext(codigo, { window: janela, console });
    return paginas.lotes();
  };
  const mariana = renderizar(true);
  assert.match(mariana, /data-action="lote-enviar"[^>]*>Enviar oferta de teste</);
  assert.doesNotMatch(mariana, /Revisar e simular/);
  const demais = renderizar(false);
  assert.match(demais, /data-action="lote-simular"[^>]*>Revisar e simular</);
  assert.doesNotMatch(demais, /Enviar oferta de teste/);
});
