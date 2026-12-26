'use strict';
// Comportamental: motor real (enviarOfertaPreview -> enviarLote ->
// loteEstado.processarLote) com transporte ficticio.
const os = require('node:os'); const fs = require('node:fs'); const path = require('node:path');
process.env.REGISTRO_OPERACIONAL_ARQUIVO = path.join(os.tmpdir(), 'aff-cinco-' + process.pid + '.json');
process.env.WHATSAPP_AUTO_REAL_LIBERADO = '1';
delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SERVICE_ROLE_KEY;
delete process.env.HOMOLOGACAO; delete process.env.BLOQUEIO_GLOBAL_DISPAROS;
const test = require('node:test'); const assert = require('node:assert/strict');
const envioSeguro = require('../envioSeguro');
const registro = require('../registroOperacional');
const wa = require('../whatsappAuto');

async function ofertaAprovada(tituloBase) {
  const titulo = tituloBase + ' ' + Date.now() + Math.random();
  const base = { titulo, preco: 24.87, marketplace: 'shopee', itemId: '555', shopId: '987',
    linkAfiliado: 'https://s.shopee.com.br/' + titulo.replace(/\W/g, '') };
  await envioSeguro.registrarLinkGeradoServidor({ link: base.linkAfiliado,
    usuario: 'lucas-barbara', marketplace: 'shopee', itemId: '555' }); // sem shopId no registro
  const aprovada = await envioSeguro.registrarAprovacaoServidor(base, 'lucas-barbara');
  aprovada._usuario = 'lucas-barbara';
  return aprovada;
}
const verificar = async (o) => ({ ok: true, snapshotAtual: o.precoSnapshot });

test('individual: transporte chamado 1x no destino selecionado, payload aprovado, reserva enviada', async () => {
  const chamadas = [];
  const __sockTeste = { sendMessage: async (jid, payload) => { chamadas.push({ jid, payload }); } };
  const __cfgTeste = { enabled: true, pausado: false, gruposJids: ['111@g.us', '222@g.us'], intervaloSegundos: 0, limiteDiario: 100000, grupoJid: '111@g.us' };
  const oferta = await ofertaAprovada('Fone P9');
  const r = await wa.enviarOfertaPreview(oferta,
    { usuario: 'lucas-barbara', destinoJid: '222@g.us', verificarOferta: verificar, __sockTeste, __cfgTeste });
  assert.equal(chamadas.length, 1, JSON.stringify(r));
  assert.equal(chamadas[0].jid, '222@g.us');
  assert.equal(chamadas[0].payload.text, oferta.mensagemAprovada);
  assert.equal(r.resultados[0].status, 'enviada');
  const auditoria = await registro.buscarAuditoriaPorChave('lucas-barbara|' + oferta.aprovacaoId + '|222@g.us');
  assert.equal(auditoria[0].estado, 'enviada');
});

test('destino fora dos autorizados bloqueia sem transporte', async () => {
  const chamadas = [];
  const __sockTeste = { sendMessage: async (jid, payload) => { chamadas.push({ jid, payload }); } };
  const __cfgTeste = { enabled: true, pausado: false, gruposJids: ['111@g.us'], intervaloSegundos: 0, limiteDiario: 100000, grupoJid: '111@g.us' };
  const oferta = await ofertaAprovada('Relogio X');
  await assert.rejects(
    wa.enviarOfertaPreview(oferta, { usuario: 'lucas-barbara', destinoJid: '999@g.us', verificarOferta: verificar, __sockTeste, __cfgTeste }),
    /Destino selecionado/);
  assert.equal(chamadas.length, 0);
});

test('falha no transporte vira duvidosa e nao repete', async () => {
  let chamadas = 0;
  const __sockTeste = { sendMessage: async () => { chamadas++; throw new Error('queda transporte'); } };
  const __cfgTeste = { enabled: true, pausado: false, gruposJids: ['111@g.us'], intervaloSegundos: 0, limiteDiario: 100000, grupoJid: '111@g.us' };
  const oferta = await ofertaAprovada('Guarda Chuva');
  const r = await wa.enviarOfertaPreview(oferta,
    { usuario: 'lucas-barbara', destinoJid: '111@g.us', verificarOferta: verificar, __sockTeste, __cfgTeste });
  assert.equal(chamadas, 1);
  assert.equal(r.resultados[0].status, 'duvidosa');
  const auditoria = await registro.buscarAuditoriaPorChave('lucas-barbara|' + oferta.aprovacaoId + '|111@g.us');
  assert.equal(auditoria[0].estado, 'duvidosa');
});

test('reserva cancelada pode ser reativada; enviada nao', async () => {
  const chave = 'apr_teste|111@g.us';
  assert.equal((await registro.reservarEnvio({ chaveIdempotencia: chave })).reservado, true);
  await registro.atualizarReserva(chave, 'cancelada', {});
  assert.equal((await registro.reservarEnvio({ chaveIdempotencia: chave })).reservado, true);
  await registro.atualizarReserva(chave, 'enviada', {});
  assert.equal((await registro.reservarEnvio({ chaveIdempotencia: chave })).reservado, false);
});
