'use strict';
// OS-001A decisao CTO hibrida (2026-12-26): homologacao = simulacao,
// envio real bloqueado em todos os caminhos, ofertas simuladas
// identificadas e erros de marketplace diferenciados.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const amb = require('../ambienteHomologacao');
const wa = require('../whatsappAuto');
const waUsuario = require('../whatsappUsuario');

async function comHomologacao(fn) {
  const antes = process.env.HOMOLOGACAO;
  process.env.HOMOLOGACAO = '1';
  try { return await fn(); }
  finally { if (antes === undefined) delete process.env.HOMOLOGACAO; else process.env.HOMOLOGACAO = antes; }
}

test('1. erros diferenciados: sem credenciais, invalidas, indisponivel', () => {
  assert.equal(amb.classificarErroMarketplace('shopee', { codigo: 'SHOPEE_NAO_CONECTADA' }).codigo, 'sem_credenciais');
  assert.equal(amb.classificarErroMarketplace('mercadolivre', new Error('Cole etiqueta e cookie do Mercado Livre em Minhas credenciais')).codigo, 'sem_credenciais');
  assert.equal(amb.classificarErroMarketplace('shopee', { codigo: 'CREDENCIAIS_INVALIDAS' }).codigo, 'credenciais_invalidas');
  assert.equal(amb.classificarErroMarketplace('mercadolivre', { httpStatus: 403 }).codigo, 'credenciais_invalidas');
  assert.equal(amb.classificarErroMarketplace('shopee', new Error('fetch failed')).codigo, 'marketplace_indisponivel');
  assert.match(amb.classificarErroMarketplace('shopee', { codigo: 'SHOPEE_NAO_CONECTADA' }).mensagem, /sem credenciais neste ambiente/);
});

test('2. ofertas simuladas identificadas, Shopee so Por, sem link real', () => {
  const ofertas = amb.ofertasSimuladas();
  assert.equal(ofertas.length, 3);
  for (const o of ofertas) {
    assert.match(o.titulo, /^\[SIMULAÇÃO\]/);
    assert.equal(o.simuladaHomologacao, true);
    assert.match(o.link, /^https:\/\/example\.invalid\//);
  }
  const shopee = ofertas.find((o) => o.marketplace === 'shopee' && o.preco > 0);
  assert.equal(shopee.precoAntigo, null);
  assert.doesNotMatch(shopee.mensagemPronta, /De R\$/);
  const ml = ofertas.find((o) => o.marketplace === 'mercadolivre');
  assert.ok(ml.precoAntigo > ml.preco);
});

test('3. homologacao bloqueia lote real, manual real, conectar e usuario', async () => {
  await comHomologacao(async () => {
    await assert.rejects(() => wa.enviarLote(amb.ofertasSimuladas(), { simulacao: false, usuario: 'lucas-barbara' }),
      (e) => e.codigo === 'HOMOLOGACAO_ENVIO_REAL_BLOQUEADO');
    await assert.rejects(() => wa.enviarOfertaPreview(amb.ofertasSimuladas()[0], { grupoJid: '1@g.us', grupoNome: 'X' }),
      (e) => e.codigo === 'HOMOLOGACAO_ENVIO_REAL_BLOQUEADO');
    await assert.rejects(() => wa.conectar(), (e) => e.codigo === 'HOMOLOGACAO_ENVIO_REAL_BLOQUEADO');
    await assert.rejects(() => waUsuario.conectar('lucas-barbara'), (e) => e.codigo === 'HOMOLOGACAO_ENVIO_REAL_BLOQUEADO');
    await assert.rejects(() => waUsuario.enviar('lucas-barbara', 'admin', '1@g.us', 'oi', true),
      (e) => e.codigo === 'HOMOLOGACAO_ENVIO_REAL_BLOQUEADO');
    await assert.rejects(() => waUsuario.iniciarLoteMulti('lucas-barbara', 'admin', {}),
      (e) => e.codigo === 'HOMOLOGACAO_ENVIO_REAL_BLOQUEADO');
  });
});

test('4. oferta simulada nunca envia real nem fora da homologacao', async () => {
  const antes = process.env.HOMOLOGACAO;
  delete process.env.HOMOLOGACAO;
  try {
    // Bloqueio explicito de oferta ficticia do Laboratorio no
    // transporte real, mesmo fora da homologacao.
    await assert.rejects(() => wa.enviarLote(amb.ofertasSimuladas(), { simulacao: false, usuario: 'lucas-barbara' }),
      (e) => e.codigo === 'OFERTA_FICTICIA_LABORATORIO');
  } finally { if (antes !== undefined) process.env.HOMOLOGACAO = antes; }
});

test('5. lote simulado: validas simulam, sem preco pula, sem API externa', async () => {
  await comHomologacao(async () => {
    const r = await wa.enviarLote(amb.ofertasSimuladas(), { simulacao: true, usuario: 'lucas-barbara', rota: 'lote-automatico' });
    const status = Object.fromEntries(r.resultados.map((x) => [x.titulo, x.status]));
    assert.equal(status['[SIMULAÇÃO] Organizador de cozinha (homologação)'], 'simulada');
    assert.equal(status['[SIMULAÇÃO] Fone de ouvido (homologação)'], 'simulada');
    const semPreco = r.resultados.find((x) => /sem preço/.test(x.titulo));
    assert.ok(semPreco.pulada || semPreco.status === 'preco_nao_confirmado');
  });
});

test('6. manual em simulacao nao fala com WhatsApp', async () => {
  await comHomologacao(async () => {
    const r = await wa.enviarOfertaPreview(amb.ofertasSimuladas()[1], { simulacao: true });
    assert.equal(r.ok, true);
    assert.equal(r.simulada, true);
    assert.match(r.texto, /SIMULAÇÃO/);
  });
});

test('7. interface: script homologacao e Shopee sem retry de credencial', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  assert.match(html, /js\/app\/operacao\.js/);
  const script = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'app', 'operacao.js'), 'utf8');
  assert.match(script, /sem_credenciais.*credenciais_invalidas/s);
  assert.match(script, /Laboratório de Testes/);
  assert.match(script, /carregar-simuladas/);
});
