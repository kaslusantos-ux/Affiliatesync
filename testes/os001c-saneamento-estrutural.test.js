'use strict';
// OS-001C saneamento estrutural: aprovacao explicita, motor unico,
// rotas alternativas desativadas, sem opcoes internas do cliente.
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
process.env.REGISTRO_OPERACIONAL_ARQUIVO = path.join(os.tmpdir(), 'affiliatesync-saneamento-' + process.pid + '.json');
delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SERVICE_ROLE_KEY;
delete process.env.BLOQUEIO_GLOBAL_DISPAROS; delete process.env.HOMOLOGACAO;
const test = require('node:test');
const assert = require('node:assert/strict');
const envioSeguro = require('../envioSeguro');
const ambiente = require('../ambienteHomologacao');

const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const waAuto = fs.readFileSync(path.join(__dirname, '..', 'whatsappAuto.js'), 'utf8');
const waUsuario = fs.readFileSync(path.join(__dirname, '..', 'whatsappUsuario.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'app', 'operacao.js'), 'utf8');

test('salvar fila nao aprova; aprovacao somente explicita', () => {
  const put = server.slice(server.indexOf("app.put('/api/whatsapp-auto/fila'"), server.indexOf("app.post('/api/ofertas/aprovar'"));
  assert.ok(!put.includes('registrarAprovacaoServidor'), 'PUT fila nao pode aprovar');
  assert.ok(html.includes('aprovarSelecionadas'));
  assert.ok(html.includes('Aprovar selecionadas'));
});

test('rotas alternativas e multi-grupo desativadas no servidor', () => {
  assert.ok(waUsuario.includes('rota_desativada_mvp'));
  assert.ok(!server.includes('enviarOfertaPreview(oferta, { grupoJid'), 'individual usa motor unico');
  assert.ok(waAuto.includes('resolverDestino'), 'destino resolvido no servidor');
});

test('sem camadas legadas reescrevendo sendMessage', () => {
  assert.ok(!waAuto.includes('sock.sendMessage=async function'));
  assert.ok(!waAuto.includes('setInterval(instalar'));
  assert.ok(!waUsuario.includes('canonicalizarTextoManual'));
});

test('catch preview referencia a variavel certa', () => {
  assert.ok(!server.includes('codigo: e.codigo || undefined, erro: msg'));
});

test('opcoes internas do cliente nao desligam seguranca', async () => {
  const oferta = { titulo: 'Fone', preco: 44.4, marketplace: 'mercadolivre',
    linkAfiliado: 'https://meli.la/abc', itemId: 'MLB1' };
  const r = await envioSeguro.autorizarEnvio({
    usuario: 'lucas-barbara', oferta, destinoJid: '123@g.us', destinosValidos: ['123@g.us'],
    exigirAprovacaoServidor: false, exigirTitularidadeLink: false, verificarDuplicidade: false,
    verificar: async () => ({ ok: true, snapshotAtual: {} })
  });
  assert.equal(r.ok, false);
  assert.equal(r.codigo, 'oferta_nao_aprovada');
});

test('simulacao exige aprovacao explicita registrada', async () => {
  process.env.HOMOLOGACAO = '1';
  try {
    const ofertas = [{ selecionada: true, estado: 'pendente', p: {
      titulo: 'Relogio', preco: 13.99, precoMin: 13.99, precoMax: 28.99,
      marketplace: 'shopee', itemId: '123', shopId: '987',
      linkAfiliado: 'https://s.shopee.com.br/relogio' } }];
    const r = await ambiente.simularFilaSelecionada('lucas-barbara', ofertas,
      async () => ({ ok: true, snapshotAtual: {} }), {});
    assert.equal(r.simuladas, 0);
    assert.equal(r.puladas, 1);
  } finally { delete process.env.HOMOLOGACAO; }
});

test('texto livre nao contorna aprovacao no transporte por usuario', async () => {
  const wa = require('../whatsappUsuario');
  await assert.rejects(wa.enviar('lucas-barbara', 'admin', '123@g.us', 'oi', false, {}),
    /aceite|aprovada|conectado|Destino/i);
});
