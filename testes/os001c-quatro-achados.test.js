'use strict';
const { evidenciaTeste } = require('./evidencia-teste'); // CTO-02
// OS-001C consolidacao: 4 achados CTO sobre 61a41ec.
const os = require('node:os'); const fs = require('node:fs'); const path = require('node:path');
process.env.REGISTRO_OPERACIONAL_ARQUIVO = path.join(os.tmpdir(), 'as-4achados-' + process.pid + '.json');
process.env.LINK_ORIGEM_REGISTRO = path.join(os.tmpdir(), 'as-4achados-links-' + process.pid + '.json');
delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SERVICE_ROLE_KEY;
delete process.env.BLOQUEIO_GLOBAL_DISPAROS; delete process.env.HOMOLOGACAO;
const test = require('node:test'); const assert = require('node:assert/strict');
const envioSeguro = require('../envioSeguro'); const registro = require('../registroOperacional');
const galaxy = () => ({ titulo: 'Galaxy A17', marketplace: 'mercadolivre', preco: 920.55,
  precoAntigo: 1499, percentualOff: 38, percentualComprovado: true, fontePercentual: 'pagina-ml',
  condicaoPagamento: { tipo: 'pix', fonte: 'pagina-ml', precoAlternativo: 969,
    parcelas: { quantidade: 10, valor: 96.9, semJuros: true } },
  precoAlternativo: 969, itemId: 'MLB1234567890', fonteDe: 'pagina-ml-bloco',
  linkAfiliado: 'https://meli.la/galaxy-4achados', _usuario: 'lucas-barbara' });
const verificarOk = async (o) => ({ ok: true, snapshotAtual: o.precoSnapshot });
const base = (o, extra) => Object.assign({ usuario: 'lucas-barbara', oferta: o,
  destinoJid: '123@g.us', destinosValidos: ['123@g.us'], verificar: verificarOk }, extra || {});

test('1 link sem identidade comprovada bloqueia', async () => {
  assert.equal(await envioSeguro.registrarLinkGeradoServidor({ link: 'https://meli.la/sem-id',
    usuario: 'lucas-barbara', marketplace: 'mercadolivre', itemId: null }), null);
  await envioSeguro.registrarLinkGeradoServidor({ link: 'https://meli.la/galaxy-4achados',
    usuario: 'lucas-barbara', marketplace: 'mercadolivre', itemId: 'MLB1234567890', fonte: 'teste',
    ...evidenciaTeste('https://meli.la/galaxy-4achados', 'lucas-barbara', 'MLB1234567890') });
  const o = await envioSeguro.registrarAprovacaoServidor(galaxy(), 'lucas-barbara');
  const r = await envioSeguro.autorizarEnvio(base(o));
  assert.equal(r.ok, true);
  // identidade divergente tambem bloqueia
  // OS-001D: sobrescrever dono/item divergente e recusado na fonte.
  await assert.rejects(registro.salvarLink({ link: o.precoSnapshot.linkAfiliado, usuario: 'lucas-barbara',
    marketplace: 'mercadolivre', itemId: 'MLB999', fonte: 'teste' }),
    (e) => e.codigo === 'conflito_titularidade_link');
  assert.equal(await envioSeguro.titularidadeLinkDuravel(o.precoSnapshot.linkAfiliado, 'lucas-barbara', 'mercadolivre', { itemId: 'MLB1234567890', etiqueta: 'tag-teste' }), true); // registro original preservado
});

test('2 bloqueio global no transporte (whatsappUsuario e whatsappAuto)', async () => {
  await registro.definirBloqueioGlobal(true);
  await assert.rejects(() => envioSeguro.garantirBloqueioGlobal(),
    (e) => e.codigo === 'bloqueio_global_disparos');
  const wu = require('../whatsappUsuario');
  await assert.rejects(() => wu.enviar('lucas-barbara', 'admin', '123@g.us', 'teste', false),
    (e) => e.codigo === 'bloqueio_global_disparos');
  const wa = fs.readFileSync(path.join(__dirname, '..', 'whatsappAuto.js'), 'utf8');
  assert.ok(wa.includes("garantirBloqueioGlobal(opcoes)"));
  assert.ok(wa.includes("garantirBloqueioGlobal(opcoes)"));
  await registro.definirBloqueioGlobal(false);
  assert.equal(await envioSeguro.garantirBloqueioGlobal(), true);
});

test('3 reserva atomica impede duplicado concorrente', async () => {
  await envioSeguro.registrarLinkGeradoServidor({ link: 'https://meli.la/galaxy-reserva',
    usuario: 'lucas-barbara', marketplace: 'mercadolivre', itemId: 'MLB1234567890', fonte: 'teste',
    ...evidenciaTeste('https://meli.la/galaxy-reserva', 'lucas-barbara', 'MLB1234567890') });
  const o = await envioSeguro.registrarAprovacaoServidor(
    Object.assign(galaxy(), { linkAfiliado: 'https://meli.la/galaxy-reserva' }), 'lucas-barbara');
  const [a, b] = await Promise.all([
    envioSeguro.autorizarEnvio(base(o, { reservar: true })),
    envioSeguro.autorizarEnvio(base(o, { reservar: true }))]);
  assert.equal([a, b].filter((r) => r.ok).length, 1);
  assert.equal([a, b].find((r) => !r.ok).codigo, 'duplicado');
  const chave = a.ok ? a.chaveIdempotencia : b.chaveIdempotencia;
  await envioSeguro.finalizarReserva(chave, 'enviada', {});
  const c = await envioSeguro.autorizarEnvio(base(o, { reservar: true }));
  assert.equal(c.ok, false); assert.equal(c.codigo, 'duplicado');
});

test('4 re-salvar inalterada preserva aprovacao', async () => {
  await envioSeguro.registrarLinkGeradoServidor({ link: 'https://meli.la/galaxy-preserva',
    usuario: 'lucas-barbara', marketplace: 'mercadolivre', itemId: 'MLB1234567890', fonte: 'teste',
    ...evidenciaTeste('https://meli.la/galaxy-preserva', 'lucas-barbara', 'MLB1234567890') });
  const o1 = await envioSeguro.registrarAprovacaoServidor(
    Object.assign(galaxy(), { linkAfiliado: 'https://meli.la/galaxy-preserva' }), 'lucas-barbara');
  const o2 = await envioSeguro.registrarAprovacaoServidor(o1, 'lucas-barbara');
  assert.equal(o2.aprovacaoId, o1.aprovacaoId);
  assert.equal(o2.aprovacaoVersao, o1.aprovacaoVersao);
  assert.equal(o2.aprovadoEm, o1.aprovadoEm);
  assert.equal(o2.aprovacaoPreservada, true);
  const alterada = await envioSeguro.registrarAprovacaoServidor(
    Object.assign({}, o1, { preco: 900 }), 'lucas-barbara');
  assert.notEqual(alterada.aprovacaoId, o1.aprovacaoId);
});
