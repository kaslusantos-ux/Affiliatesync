'use strict';
const { evidenciaTeste } = require('./evidencia-teste'); // CTO-02
// OS-001C / parecer CTO 981ecb2: aprovacao servidor, titularidade
// duravel vinculada, destino, reconfirmacao comparavel, bloqueio
// global, isolamento, reinicio, duplicidade, 200 simuladas.
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const arquivoRegistro = path.join(os.tmpdir(), 'affiliatesync-os001c-registro-' + process.pid + '.json');
process.env.REGISTRO_OPERACIONAL_ARQUIVO = arquivoRegistro;
process.env.LINK_ORIGEM_REGISTRO = path.join(os.tmpdir(), 'affiliatesync-os001c-links-' + process.pid + '.json');
delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SERVICE_ROLE_KEY;
delete process.env.BLOQUEIO_GLOBAL_DISPAROS; delete process.env.HOMOLOGACAO;
const test = require('node:test');
const assert = require('node:assert/strict');
const envioSeguro = require('../envioSeguro');
const registro = require('../registroOperacional');
const motor = require('../precoMotor');

const galaxy = (extra) => Object.assign({ titulo: 'Celular Samsung Galaxy A17, 128GB, 4GB RAM - Preto',
  marketplace: 'mercadolivre', preco: 920.55, precoAntigo: 1499, fonteDe: 'pagina-ml-bloco', percentualOff: 38,
  percentualComprovado: true, fontePercentual: 'pagina-ml',
  condicaoPagamento: { tipo: 'pix', fonte: 'pagina-ml', precoAlternativo: 969,
    parcelas: { quantidade: 10, valor: 96.9, semJuros: true } },
  precoAlternativo: 969, itemId: 'MLB1234567890',
  linkAfiliado: 'https://meli.la/galaxy-os001c', _usuario: 'lucas-barbara' }, extra || {});
async function aprovada(usuario, extra) {
  const entrada = galaxy(extra);
  await envioSeguro.registrarLinkGeradoServidor({ link: entrada.linkAfiliado,
    usuario: usuario || 'lucas-barbara', marketplace: 'mercadolivre', itemId: entrada.itemId, fonte: 'teste-servidor',
    ...evidenciaTeste(entrada.linkAfiliado, usuario || 'lucas-barbara', entrada.itemId) });
  const o = await envioSeguro.registrarAprovacaoServidor(entrada, usuario || 'lucas-barbara');
  return o;
}
const verificarOk = async (o) => ({ ok: true, snapshotAtual: o.precoSnapshot });
const base = (o, extra) => Object.assign({ usuario: 'lucas-barbara', oferta: o,
  destinoJid: '123@g.us', destinosValidos: ['123@g.us'], verificar: verificarOk }, extra || {});

test('formatar nao aprova; frontend nao comprova aprovacao', async () => {
  const f = envioSeguro.formatarOferta(galaxy(), 'lucas-barbara');
  assert.equal(f.mensagemAprovada, undefined);
  assert.equal(f.aprovacaoId, undefined);
  assert.ok(f.mensagemProposta.includes('920,55'));
  // Campos forjados pelo frontend, sem registro no servidor: bloqueia.
  const forjada = envioSeguro.aprovarOferta(galaxy(), 'lucas-barbara');
  forjada.aprovacaoId = 'apr_forjada';
  const r = await envioSeguro.autorizarEnvio(base(forjada));
  assert.equal(r.ok, false); assert.equal(r.codigo, 'aprovacao_nao_registrada');
  const semId = envioSeguro.aprovarOferta(galaxy(), 'lucas-barbara');
  const r2 = await envioSeguro.autorizarEnvio(base(semId));
  assert.equal(r2.ok, false); assert.equal(r2.codigo, 'aprovacao_nao_registrada');
});

test('aprovacao servidor: usuario/horario/versao/mensagem e sobrevive a reinicio', async () => {
  const o = await aprovada();
  assert.ok(o.aprovacaoId.startsWith('apr_'));
  assert.equal(o.aprovadoPor, 'lucas-barbara');
  assert.ok(o.aprovadoEm);
  assert.equal(o.aprovacaoVersao, 1);
  // "Reinicio": nova leitura do armazenamento duravel (arquivo local no
  // teste; Supabase em homologacao/producao pela mesma API).
  delete require.cache[require.resolve('../registroOperacional')];
  const registro2 = require('../registroOperacional');
  const lida = await registro2.buscarAprovacao(o.aprovacaoId);
  assert.equal(lida.mensagem, o.mensagemAprovada);
  assert.deepEqual(lida.snapshot, o.precoSnapshot);
  const link = await registro2.buscarLink(o.precoSnapshot.linkAfiliado);
  assert.equal(link.itemId, 'MLB1234567890');
  const ok = await envioSeguro.autorizarEnvio(base(o));
  assert.equal(ok.ok, true);
  assert.equal(ok.payload.text, o.mensagemAprovada);
});

test('link vinculado: outro produto/usuario nao usa o mesmo link', async () => {
  const o = await aprovada();
  // OS-001D: titularidade ja bloqueia na aprovacao, nao so no envio.
  await assert.rejects(envioSeguro.registrarAprovacaoServidor(
    galaxy({ itemId: 'MLB9999999999', titulo: 'Outro produto' }), 'lucas-barbara'),
    (e) => e.codigo === 'link_afiliado_nao_comprovado');
  const outraConta = await aprovada('mariana', { linkAfiliado: 'https://meli.la/galaxy-mariana' });
  const r2 = await envioSeguro.autorizarEnvio(base(outraConta, { usuario: 'rafael' }));
  assert.equal(r2.ok, false);
  assert.equal(await envioSeguro.titularidadeLinkDuravel(
    o.precoSnapshot.linkAfiliado, 'mariana', 'mercadolivre', { itemId: 'MLB1234567890' }), false);
});

test('destino: lista vazia, nao identificado e fora da lista bloqueiam', async () => {
  const o = await aprovada();
  for (const extra of [{ destinosValidos: [] }, { destinoJid: null },
      { destinoJid: '999@g.us' }, { destinoJid: '123@s.whatsapp.net' }]) {
    const r = await envioSeguro.autorizarEnvio(base(o, extra));
    assert.equal(r.ok, false, JSON.stringify(extra));
    assert.equal(r.codigo, 'destino_invalido');
  }
});

test('reconfirmacao: true e ok:true sozinhos nao bastam', async () => {
  const o = await aprovada();
  for (const verificar of [async () => true, async () => ({ ok: true }),
      async () => ({ ok: true, snapshotAtual: { preco: 920.55 } })]) {
    const r = await envioSeguro.autorizarEnvio(base(o, { verificar }));
    assert.equal(r.ok, false);
    assert.ok(['reconfirmacao_sem_evidencia', 'exige_nova_aprovacao', 'identidade_nao_confirmada',
      'link_nao_reconfirmado'].includes(r.codigo), r.codigo);
  }
});

test('bloqueio global bloqueia rota real e nao bloqueia simulacao', async () => {
  const o = await aprovada('lucas-barbara', { titulo: 'Galaxy bloqueio global' });
  await registro.definirBloqueioGlobal(true);
  try {
    const r = await envioSeguro.autorizarEnvio(base(o));
    assert.equal(r.ok, false); assert.equal(r.codigo, 'bloqueio_global_disparos');
    const sim = await envioSeguro.autorizarEnvio(base(o, { simulacao: true, destinoJid: null, destinosValidos: [] }));
    assert.equal(sim.ok, true);
  } finally { await registro.definirBloqueioGlobal(false); }
  const depois = await envioSeguro.autorizarEnvio(base(o));
  assert.equal(depois.ok, true);
});

test('duplicidade e envio duvidoso nao repetem', async () => {
  const o = await aprovada('lucas-barbara', { titulo: 'Galaxy duplicidade' });
  const chave = 'lucas-barbara|' + o.aprovacaoId + '|123@g.us';
  await registro.registrarAuditoria({ usuario: 'lucas-barbara', aprovacaoId: o.aprovacaoId,
    destino: '123@g.us', estado: 'enviada', chaveIdempotencia: chave });
  const r = await envioSeguro.autorizarEnvio(base(o));
  assert.equal(r.ok, false); assert.equal(r.codigo, 'duplicado');
  const o2 = await aprovada('lucas-barbara', { titulo: 'Galaxy duvidoso' });
  await registro.registrarAuditoria({ usuario: 'lucas-barbara', aprovacaoId: o2.aprovacaoId,
    destino: '123@g.us', estado: 'duvidosa', chaveIdempotencia: 'lucas-barbara|' + o2.aprovacaoId + '|123@g.us' });
  const r2 = await envioSeguro.autorizarEnvio(base(o2));
  assert.equal(r2.ok, false); assert.equal(r2.codigo, 'envio_duvidoso');
});

test('200 ofertas simuladas: aprovacao identica ao payload, falhas pulam', async () => {
  let ok = 0, puladas = 0;
  for (let i = 0; i < 200; i++) {
    const o = await aprovada('lucas-barbara', { titulo: 'Produto simulado ' + i,
      itemId: 'MLB' + (2000000000 + i), linkAfiliado: 'https://meli.la/sim-' + i });
    await envioSeguro.registrarLinkGeradoServidor({ link: o.precoSnapshot.linkAfiliado,
      usuario: 'lucas-barbara', marketplace: 'mercadolivre', itemId: 'MLB' + (2000000000 + i), fonte: 'teste',
      ...evidenciaTeste(o.precoSnapshot.linkAfiliado, 'lucas-barbara', 'MLB' + (2000000000 + i)) });
    const verificar = i % 10 === 9
      ? async () => ({ ok: false, codigo: 'preco_nao_encontrado', motivo: 'falha intermediaria' })
      : verificarOk;
    const r = await envioSeguro.autorizarEnvio(base(o, { simulacao: true, verificar }));
    if (r.ok) { ok++; assert.equal(r.payload.text, o.mensagemAprovada); }
    else puladas++;
  }
  assert.equal(ok, 180);
  assert.equal(puladas, 20);
});

test('isolamento: duas sessoes, aprovacao de uma nao envia na outra', async () => {
  const a = await aprovada('lucas-barbara', { titulo: 'Galaxy sessao A', linkAfiliado: 'https://meli.la/sessao-a' });
  const b = await aprovada('mariana', { titulo: 'Galaxy sessao B', linkAfiliado: 'https://meli.la/sessao-b' });
  assert.notEqual(a.aprovacaoId, b.aprovacaoId);
  assert.equal((await envioSeguro.autorizarEnvio(base(a))).ok, true);
  assert.equal((await envioSeguro.autorizarEnvio(base(b, { usuario: 'mariana' }))).ok, true);
  assert.equal((await envioSeguro.autorizarEnvio(base(a, { usuario: 'mariana' }))).ok, false);
});

test('migracao duravel existe com RLS e service_role', () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase-os001c-registro-operacional.sql'), 'utf8');
  for (const t of ['aprovacoes_ofertas', 'links_afiliado_registro', 'envios_auditoria', 'controle_disparo']) {
    assert.ok(sql.includes('create table if not exists public.' + t), t);
    assert.ok(sql.includes('alter table public.' + t + ' enable row level security'), t);
    assert.ok(sql.includes('revoke all on public.' + t + ' from anon, authenticated'), t);
  }
  assert.ok(!/drop table/i.test(sql));
});

test('snapshot aprovado nao muda com enriquecimento posterior', async () => {
  const o = await aprovada();
  const antes = JSON.stringify(o.precoSnapshot) + o.mensagemAprovada;
  const formatada = envioSeguro.formatarOferta(Object.assign({}, galaxy(), { preco: 10 }), 'lucas-barbara');
  assert.equal(formatada.mensagemAprovada, undefined);
  assert.equal(JSON.stringify(o.precoSnapshot) + o.mensagemAprovada, antes);
  const reg = await registro.buscarAprovacao(o.aprovacaoId);
  assert.equal(reg.mensagem, o.mensagemAprovada);
  assert.equal(motor.montarMensagem(reg.snapshot), reg.mensagem);
});
