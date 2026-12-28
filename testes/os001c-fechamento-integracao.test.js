'use strict';
// OS-001C fechamento da integracao operacional (CTO, ref de7b4c9).
// Reproduz e prova a correcao das cinco falhas:
//  1 destino escolhido preservado interface->rota->autorizacao->
//    transporte->auditoria;
//  2 evidencia Shopee so com dados reconfirmados da plataforma;
//  3 sucesso somente com resultado individual comprovado;
//  4 ciclo unico de reserva/processamento;
//  5 idempotencia por aprovacao+destino, sem chaves legadas.
// Rotas HTTP reais com marketplace, banco e transporte ficticios.
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aff-fechamento-'));
process.env.REGISTRO_OPERACIONAL_ARQUIVO = path.join(tmp, 'registro.json');
process.env.WHATSAPP_AUTO_DIR = path.join(tmp, 'whatsapp-auto');
process.env.WHATSAPP_AUTO_REAL_LIBERADO = '1';
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
delete process.env.HOMOLOGACAO;
delete process.env.BLOQUEIO_GLOBAL_DISPAROS;
const test = require('node:test');
const assert = require('node:assert/strict');
const envioSeguro = require('../envioSeguro');
const registro = require('../registroOperacional');
const wa = require('../whatsappAuto');
const { criarVerificadorOperacional } = require('../verificarOperacional');
const { analisarConfirmacao } = require('../precoReconfirmacao');

const CFG = {
  enabled: true, pausado: false,
  gruposJids: ['111@g.us', '222@g.us'], gruposNomes: ['Grupo Um', 'Grupo Dois'],
  grupoJid: '111@g.us', grupoNome: 'Grupo Um',
  intervaloSegundos: 0, limiteDiario: 100000
};
let seq = 0;
async function aprovada(extra, usuario) {
  seq++;
  const dono = usuario || 'lucas-barbara';
  const base = Object.assign({
    titulo: 'Produto fechamento ' + seq + ' ' + Date.now(),
    preco: 24.87, marketplace: 'shopee', itemId: '555', shopId: '987',
    linkAfiliado: 'https://s.shopee.com.br/fechamento' + seq + Date.now()
  }, extra || {});
  await envioSeguro.registrarLinkGeradoServidor({
    link: base.linkAfiliado, usuario: dono, marketplace: 'shopee',
    itemId: '555', shopId: '987'
  });
  const oferta = await envioSeguro.registrarAprovacaoServidor(base, dono);
  oferta._usuario = dono;
  return oferta;
}
const verificarOk = async (o) => ({ ok: true, snapshotAtual: o.precoSnapshot });
const chave = (o, destino, usuario) =>
  (usuario || 'lucas-barbara') + '|' + o.aprovacaoId + '|' + destino;

test('1 destino escolhido: transporte, resultado e auditoria no mesmo grupo', async () => {
  const oferta = await aprovada();
  const chamadas = [];
  const r = await wa.enviarOfertaPreview(oferta, {
    usuario: 'lucas-barbara', destinoJid: '222@g.us', verificarOferta: verificarOk,
    __sockTeste: { sendMessage: async (jid, payload) => chamadas.push({ jid, payload }) },
    __cfgTeste: CFG
  });
  assert.equal(chamadas.length, 1);
  assert.equal(chamadas[0].jid, '222@g.us');
  assert.equal(r.ok, true);
  assert.equal(r.destinoJid, '222@g.us');
  assert.equal(r.grupoNome, 'Grupo Dois');
  assert.equal(r.resultados[0].destinoJid, '222@g.us');
  assert.equal(r.resultados[0].grupoNome, 'Grupo Dois');
  const auditoria = await registro.buscarAuditoriaPorChave(chave(oferta, '222@g.us'));
  assert.equal(auditoria[0].estado, 'enviada');
  assert.equal(auditoria[0].destino, '222@g.us');
  // Simulacao com destino fora dos autorizados tambem bloqueia.
  const oferta2 = await aprovada();
  await assert.rejects(
    wa.enviarLote([oferta2], { usuario: 'lucas-barbara', simulacao: true,
      destinoJid: '999@g.us', verificarOferta: verificarOk, __cfgTeste: CFG }),
    (e) => e.codigo === 'destino_invalido');
});

test('2 Shopee: cupom/Pix/percentual antigos nao sao prova atual', async () => {
  const nodeAtual = { itemId: '555', shopId: '987', productName: 'Produto',
    shopName: 'Loja', priceMin: 24.87, priceMax: 24.87, priceDiscountRate: 20 };
  const verificar = criarVerificadorOperacional({
    verificarShopee: async (alvo) => analisarConfirmacao(alvo, [nodeAtual]),
    reconfirmarMl: async () => { throw new Error('nao deveria chamar ML'); }
  });
  // Aprovada com cupom que a plataforma nao reconfirmou: bloqueia.
  const comCupom = await aprovada({ cupom: 'ABC10', cupomInfo: { codigo: 'ABC10', marketplace: 'shopee', usuario: 'lucas-barbara', validade: '2099-12-31' } });
  const rCupom = await verificar(comCupom);
  assert.equal(rCupom.ok, false);
  assert.ok(rCupom.divergencias.includes('cupom'), JSON.stringify(rCupom));
  assert.equal(rCupom.snapshotAtual.cupom, null);
  // Aprovada com Pix que a plataforma nao reconfirmou: bloqueia.
  const comPix = await aprovada({
    condicaoPagamento: { tipo: 'pix', fonte: 'shopee-api', precoAlternativo: 27.99 },
    precoAlternativo: 27.99
  });
  const rPix = await verificar(comPix);
  assert.equal(rPix.ok, false);
  assert.ok(rPix.divergencias.includes('condicao_pagamento'), JSON.stringify(rPix));
  // Percentual afirmado diferente do oficial atual: bloqueia.
  const comPct = await aprovada({ percentualOff: 30, percentualComprovado: true,
    fontePercentual: 'shopee-api' });
  const rPct = await verificar(comPct);
  assert.equal(rPct.ok, false);
  assert.ok(rPct.divergencias.includes('percentual_off'), JSON.stringify(rPct));
  assert.equal(rPct.snapshotAtual.percentualOff, 20); // CTO RO-001: priceDiscountRate e o desconto oficial do mesmo anuncio; divergente do aprovado bloqueia
  // Oferta limpa com preco/identidade reconfirmados: confirma, e a
  // evidencia nao carrega nenhuma condicao herdada.
  const limpa = await aprovada();
  const rLimpa = await verificar(limpa);
  assert.equal(rLimpa.ok, true, JSON.stringify(rLimpa));
  assert.equal(rLimpa.snapshotAtual.precoCentavos, 2487);
  assert.equal(rLimpa.snapshotAtual.cupom, null);
  assert.equal(rLimpa.snapshotAtual.condicaoPagamento, null);
  assert.equal(rLimpa.snapshotAtual.fonte, 'shopee-api-reconfirmacao');
});

test('3 sucesso so com item enviado; bloqueio nao vira sucesso', async () => {
  const oferta = await aprovada();
  const semAprovacao = Object.assign({}, oferta);
  delete semAprovacao.aprovacaoId;
  let chamadas = 0;
  const r = await wa.enviarLote([semAprovacao], {
    usuario: 'lucas-barbara', destinoJid: '222@g.us', verificarOferta: verificarOk,
    __sockTeste: { sendMessage: async () => { chamadas++; } }, __cfgTeste: CFG
  });
  assert.equal(chamadas, 0);
  assert.equal(r.ok, false);
  assert.equal(r.resultados[0].status, 'bloqueada');
  assert.equal(r.resultados[0].codigo, 'aprovacao_nao_registrada');
  assert.equal(r.resumo.enviadas, 0);
  assert.equal(r.resumo.bloqueadas, 1);
  assert.match(r.mensagem, /Nada foi enviado/);
  // Parcial: 1 enviada + 1 bloqueada nao e sucesso total.
  const boa = await aprovada();
  const r2 = await wa.enviarLote([boa, semAprovacao], {
    usuario: 'lucas-barbara', destinoJid: '111@g.us', verificarOferta: verificarOk,
    __sockTeste: { sendMessage: async () => {} }, __cfgTeste: CFG
  });
  assert.equal(r2.ok, false);
  assert.equal(r2.parcial, true);
  assert.equal(r2.resumo.enviadas, 1);
  assert.equal(r2.resumo.bloqueadas, 1);
});

test('4 ciclo unico: pre-transporte cancela, transporte duvidosa, sucesso enviada', async () => {
  // Falha antes do transporte (bloqueio global acionado apos a
  // autorizacao): reserva cancelada, item nao enviado, nova tentativa
  // explicita da mesma aprovacao/destino funciona.
  const oferta = await aprovada();
  let chamadasPre = 0;
  const verificarBloqueia = async (o) => {
    await registro.definirBloqueioGlobal(true);
    return { ok: true, snapshotAtual: o.precoSnapshot };
  };
  const rPre = await wa.enviarOfertaPreview(oferta, {
    usuario: 'lucas-barbara', destinoJid: '111@g.us',
    verificarOferta: verificarBloqueia,
    __sockTeste: { sendMessage: async () => { chamadasPre++; } },
    __cfgTeste: CFG
  });
  await registro.definirBloqueioGlobal(false);
  assert.equal(chamadasPre, 0);
  assert.equal(rPre.ok, false);
  assert.equal(rPre.resultados[0].status, 'erro');
  assert.equal(rPre.resultados[0].estadoReserva, 'cancelada');
  assert.equal((await registro.buscarAuditoriaPorChave(chave(oferta, '111@g.us')))[0].estado,
    'cancelada');
  const rRetry = await wa.enviarOfertaPreview(oferta, {
    usuario: 'lucas-barbara', destinoJid: '111@g.us', verificarOferta: verificarOk,
    __sockTeste: { sendMessage: async () => { chamadasPre++; } }, __cfgTeste: CFG
  });
  assert.equal(rRetry.ok, true, JSON.stringify(rRetry.resultados));
  assert.equal(chamadasPre, 1);
  // Falha no transporte: duvidosa nos dois registros, nao repete.
  const oferta2 = await aprovada();
  let chamadas = 0;
  const rDuv = await wa.enviarOfertaPreview(oferta2, {
    usuario: 'lucas-barbara', destinoJid: '111@g.us', verificarOferta: verificarOk,
    __sockTeste: { sendMessage: async () => { chamadas++; throw new Error('queda'); } },
    __cfgTeste: CFG
  });
  assert.equal(rDuv.ok, false);
  assert.equal(rDuv.resultados[0].status, 'duvidosa');
  assert.equal(rDuv.resultados[0].estadoReserva, 'duvidosa');
  assert.equal((await registro.buscarAuditoriaPorChave(chave(oferta2, '111@g.us')))[0].estado,
    'duvidosa');
  const rRepete = await wa.enviarOfertaPreview(oferta2, {
    usuario: 'lucas-barbara', destinoJid: '111@g.us', verificarOferta: verificarOk,
    __sockTeste: { sendMessage: async () => { chamadas++; } }, __cfgTeste: CFG
  });
  assert.equal(chamadas, 1, 'duvidosa nao repete transporte');
  assert.equal(rRepete.ok, false);
  assert.equal(rRepete.resultados[0].status, 'duvidosa');
  // Bloqueio na autorizacao nao cria reserva orfa nem consome contador.
  const oferta3 = await aprovada();
  const contadorAntes = wa.status().enviadosHoje;
  const rBloq = await wa.enviarLote([oferta3], {
    usuario: 'lucas-barbara', destinoJid: '111@g.us',
    verificarOferta: async () => ({ ok: false, codigo: 'preco_mudou', motivo: 'mudou' }),
    __sockTeste: { sendMessage: async () => { chamadas++; } }, __cfgTeste: CFG
  });
  assert.equal(rBloq.resultados[0].status, 'preco_nao_confirmado');
  assert.equal((await registro.buscarAuditoriaPorChave(chave(oferta3, '111@g.us'))).length, 0);
  assert.equal(wa.status().enviadosHoje, contadorAntes);
});

test('5 idempotencia por aprovacao+destino, sem chave legada titulo/link', async () => {
  const oferta = await aprovada();
  const chamadas = [];
  const sock = { sendMessage: async (jid) => chamadas.push(jid) };
  const r1 = await wa.enviarOfertaPreview(oferta, {
    usuario: 'lucas-barbara', destinoJid: '111@g.us',
    verificarOferta: verificarOk, __sockTeste: sock, __cfgTeste: CFG
  });
  assert.equal(r1.ok, true);
  // Mesma aprovacao + mesmo destino: nao repete.
  const r2 = await wa.enviarOfertaPreview(oferta, {
    usuario: 'lucas-barbara', destinoJid: '111@g.us',
    verificarOferta: verificarOk, __sockTeste: sock, __cfgTeste: CFG
  });
  assert.equal(r2.ok, false);
  assert.equal(r2.resultados[0].status, 'duplicada');
  // Mesma aprovacao, outro destino autorizado: envia.
  const r3 = await wa.enviarOfertaPreview(oferta, {
    usuario: 'lucas-barbara', destinoJid: '222@g.us',
    verificarOferta: verificarOk, __sockTeste: sock, __cfgTeste: CFG
  });
  assert.equal(r3.ok, true, JSON.stringify(r3.resultados));
  // Nova aprovacao do mesmo titulo/link/preco: nao e bloqueada por
  // chave legada; envia para o destino ja usado pela aprovacao antiga.
  const nova = await aprovada({
    titulo: oferta.titulo, linkAfiliado: oferta.precoSnapshot.linkAfiliado, preco: 30
  });
  assert.notEqual(nova.aprovacaoId, oferta.aprovacaoId);
  const r4 = await wa.enviarOfertaPreview(nova, {
    usuario: 'lucas-barbara', destinoJid: '111@g.us',
    verificarOferta: verificarOk, __sockTeste: sock, __cfgTeste: CFG
  });
  assert.equal(r4.ok, true, JSON.stringify(r4.resultados));
  assert.deepEqual(chamadas, ['111@g.us', '222@g.us', '111@g.us']);
});

// --- Rotas HTTP reais: marketplace, banco e transporte ficticios ---
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const SENHA = 'senha-fechamento-http';
const PORTA = 33000 + (process.pid % 1500);
let filho = null;
function cookieSessao(contaId) {
  const payload = Buffer.from(JSON.stringify({
    exp: Date.now() + 3600000, conta: contaId ? { id: contaId } : null
  })).toString('base64url');
  const assinatura = crypto.createHmac('sha256', SENHA).update(payload).digest('base64url');
  return 'affiliatesync_session=' + encodeURIComponent(payload + '.' + assinatura);
}
async function chamar(metodo, rota, contaId, corpo) {
  const r = await fetch('http://127.0.0.1:' + PORTA + rota, {
    method: metodo,
    headers: { 'content-type': 'application/json', cookie: cookieSessao(contaId) },
    body: corpo === undefined ? undefined : JSON.stringify(corpo)
  });
  const texto = await r.text();
  let json = null;
  try { json = JSON.parse(texto); } catch (e) {}
  return { status: r.status, json, texto };
}

test('HTTP: destino, aprovacao, simulacao Shopee e bloqueio sem sucesso falso', async (t) => {
  const fixture = path.join(tmp, 'marketplace.json');
  fs.writeFileSync(fixture, JSON.stringify({
    shopeeNodes: [{
      itemId: '555', shopId: '987', productName: 'Fone HTTP',
      shopName: 'Loja HTTP', priceMin: 24.87, priceMax: 24.87,
      priceDiscountRate: 20, imageUrl: 'https://exemplo.invalid/foto.jpg'
    }]
  }));
  const registroHttp = path.join(tmp, 'registro-http.json');
  // Banco ficticio: titularidade do link registrada pelo servidor.
  const hash = crypto.createHash('sha256')
    .update('https://s.shopee.com.br/http-fechamento').digest('hex');
  fs.writeFileSync(registroHttp, JSON.stringify({
    aprovacoes: {}, controle: {}, auditoria: [],
    links: { [hash]: {
      hash, link: 'https://s.shopee.com.br/http-fechamento',
      usuario: 'lucas-barbara', marketplace: 'shopee',
      itemId: '555', shopId: '987', fonte: 'teste-http'
    } }
  }));
  filho = spawn(process.execPath, ['server.js'], {
    cwd: path.join(__dirname, '..'),
    env: Object.assign({}, process.env, {
      PORT: String(PORTA), PANEL_PASSWORD: SENHA, HOMOLOGACAO: '1',
      HOMOLOGACAO_MARKETPLACE_FIXTURE: fixture,
      REGISTRO_OPERACIONAL_ARQUIVO: registroHttp,
      WHATSAPP_AUTO_DIR: path.join(tmp, 'whatsapp-http'),
      CONTAS_ARQUIVO: path.join(tmp, 'contas-http.json'),
      SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: '',
      BLOQUEIO_GLOBAL_DISPAROS: ''
    }),
    stdio: ['ignore', 'pipe', 'pipe']
  });
  t.after(() => { if (filho) filho.kill('SIGKILL'); });
  const limite = Date.now() + 20000;
  for (;;) {
    try {
      const r = await chamar('GET', '/api/homologacao/status', 'lucas-barbara');
      if (r.status === 200) break;
    } catch (e) {}
    if (Date.now() > limite) throw new Error('servidor de teste nao subiu');
    await new Promise((r) => setTimeout(r, 250));
  }
  // Destino autorizado configurado no servidor.
  const cfg = await chamar('POST', '/api/whatsapp-auto/config', 'lucas-barbara',
    { enabled: true, grupoJid: '222@g.us', grupoNome: 'Grupo Dois' });
  assert.equal(cfg.status, 200, cfg.texto);
  // Aprovacao explicita pela rota real.
  const ofertaBase = {
    titulo: 'Fone HTTP', marketplace: 'shopee', preco: 24.87,
    itemId: '555', shopId: '987',
    linkAfiliado: 'https://s.shopee.com.br/http-fechamento'
  };
  const previa = await chamar('POST', '/api/modelos-mensagens/previsualizar-oferta',
    'lucas-barbara', { oferta: ofertaBase, escolhaModelo: { tipo: 'sem' } });
  assert.equal(previa.status, 200, previa.texto);
  const aprovacao = await chamar('POST', '/api/ofertas/aprovar', 'lucas-barbara',
    { oferta: ofertaBase, escolhaModelo: { tipo: 'sem' }, previaId: previa.json.previaId });
  assert.equal(aprovacao.status, 200, aprovacao.texto);
  const oferta = aprovacao.json.oferta;
  assert.ok(oferta.aprovacaoId);
  // Simulacao pelo motor com destino escolhido: sucesso comprovado.
  const sim = await chamar('POST', '/api/whatsapp-auto/enviar-lote', 'lucas-barbara',
    { ofertas: [oferta], simulacao: true, grupoJid: '222@g.us' });
  assert.equal(sim.status, 200, sim.texto);
  assert.equal(sim.json.ok, true, sim.texto);
  assert.equal(sim.json.destinoJid, '222@g.us');
  assert.equal(sim.json.grupoNome, 'Grupo Dois');
  assert.equal(sim.json.resultados[0].status, 'simulada');
  assert.equal(sim.json.resultados[0].destinoJid, '222@g.us');
  // Destino fora dos autorizados: rota bloqueia, nada simula.
  const simInvalida = await chamar('POST', '/api/whatsapp-auto/enviar-lote',
    'lucas-barbara', { ofertas: [oferta], simulacao: true, grupoJid: '999@g.us' });
  assert.equal(simInvalida.status, 400, simInvalida.texto);
  assert.equal(simInvalida.json.codigo, 'destino_invalido');
  // Sem aprovacao: ok=false, bloqueada, sem sucesso falso.
  const semAprovacao = Object.assign({}, oferta);
  delete semAprovacao.aprovacaoId;
  const bloq = await chamar('POST', '/api/whatsapp-auto/enviar-manual-preview',
    'lucas-barbara', { oferta: semAprovacao, simulacao: true, grupoJid: '222@g.us' });
  assert.equal(bloq.status, 200, bloq.texto);
  assert.equal(bloq.json.ok, false, bloq.texto);
  assert.equal(bloq.json.resultados[0].status, 'bloqueada');
  assert.equal(bloq.json.destinoJid, '222@g.us');
  // Fila selecionada + simular-fila com destino: mesma evidencia.
  const item = { p: oferta, oferta, titulo: oferta.titulo,
    estado: 'pendente', selecionada: true,
    aprovacaoId: oferta.aprovacaoId, precoSnapshot: oferta.precoSnapshot,
    mensagemAprovada: oferta.mensagemAprovada };
  const salva = await chamar('PUT', '/api/whatsapp-auto/fila', 'lucas-barbara',
    { fila: [item] });
  assert.equal(salva.status, 200, salva.texto);
  const simFila = await chamar('POST', '/api/homologacao/simular-fila',
    'lucas-barbara', { grupoJid: '222@g.us' });
  assert.equal(simFila.status, 200, simFila.texto);
  assert.equal(simFila.json.simuladas, 1, simFila.texto);
  assert.equal(simFila.json.destinoJid, '222@g.us');
  assert.equal(simFila.json.resultados[0].status, 'simulada');
  const simFilaInvalida = await chamar('POST', '/api/homologacao/simular-fila',
    'lucas-barbara', { grupoJid: '999@g.us' });
  assert.equal(simFilaInvalida.status, 403, simFilaInvalida.texto);
  assert.equal(simFilaInvalida.json.codigo, 'destino_invalido');
});
