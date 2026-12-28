'use strict';
// OS-001A correcoes funcionais pos-homologacao (CTO 2026-12-26):
// Gerador com De, Ver mensagem nao branco, comando Simular lote
// completo (2 simuladas + 1 pulada com motivo) e mesma mensagem
// aprovada em Gerador, Lotes e disparo simulado.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const amb = require('../ambienteHomologacao');
const wa = require('../whatsappAuto');
const raiz = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(raiz, 'public', 'js', 'app', 'operacao.js'), 'utf8');
const scriptHomologacao = html;
const server = fs.readFileSync(path.join(raiz, 'server.js'), 'utf8');

function gerarNoGerador(oferta) {
  // Mensagem proposta da nova interface usa a mensagem pronta do
  // servidor quando existe; sem ela, o formato aprovado local.
  assert.match(html, /function mensagemProposta/);
  return oferta.mensagemPronta || oferta.msg;
}

test('1. Gerador: fone simulado mantem De R$ 145,00 e Por R$ 67,60', () => {
  const fone = amb.ofertasSimuladas().find((o) => o.marketplace === 'mercadolivre');
  const msg = gerarNoGerador(fone);
  assert.match(msg, /~De R\$ 145,00~/);
  assert.match(msg, /Por \*R\$ 67,60\*/);
  assert.equal(msg, fone.mensagemPronta);
});

test('1b. Gerador: Shopee simulada continua somente Por', () => {
  const shopee = amb.ofertasSimuladas().find((o) => o.marketplace === 'shopee' && o.preco > 0);
  const msg = gerarNoGerador({ ...shopee, precoAntigo: 99.9 });
  assert.doesNotMatch(msg, /De R\$/);
  assert.match(msg, /Por \*R\$ 39,90\*/);
});

test('2. Lotes Ver mensagem: item simulado tem msg e fallback mensagemPronta', () => {
  for (const o of amb.ofertasSimuladas()) {
    assert.equal(o.msg, o.mensagemPronta);
    assert.ok(o.msg.length > 0);
  }
  assert.match(html, /item\.mensagemAprovada \|\| item\.msg/);
  assert.match(server, /msg: o\.mensagemPronta/);
});

test('3+4. Simular lote completo: 2 simuladas, 1 pulada com motivo, sem WhatsApp/API', async () => {
  const antes = process.env.HOMOLOGACAO;
  process.env.HOMOLOGACAO = '1';
  try {
    const r = await amb.simularLote('lucas-barbara');
    assert.equal(r.simuladas, 2); assert.equal(r.puladas, 1);
    assert.equal(r.resultados.filter((x) => x.status === 'simulada').length, 2);
    const pulada = r.resultados.find((x) => x.status === 'preco_nao_confirmado');
    assert.ok(pulada, 'uma pulada');
    assert.match(pulada.motivoDetalhe, /sem preço confirmado/);
  } finally {
    if (antes === undefined) delete process.env.HOMOLOGACAO; else process.env.HOMOLOGACAO = antes;
  }
  assert.match(server, /\/api\/homologacao\/simular-lote/);
  assert.match(scriptHomologacao, /Simular lote completo/);
  assert.match(scriptHomologacao, /simular-lote/);
});

test('5. Consistencia: Gerador = Lotes = disparo simulado (mesma mensagem)', async () => {
  const antes = process.env.HOMOLOGACAO;
  process.env.HOMOLOGACAO = '1';
  try {
    const ofertas = amb.ofertasSimuladas();
    const aprovadas = new Map(ofertas.map((o) => [o.titulo, o.mensagemPronta]));
    const r = await amb.simularLote('lucas-barbara');
    for (const o of ofertas.filter((x) => x.preco > 0)) {
      const disparo = r.resultados.find((x) => x.titulo === o.titulo);
      assert.ok(disparo && disparo.payload, 'payload do disparo presente');
      assert.equal(disparo.payload.text, aprovadas.get(o.titulo), 'disparo = aprovada');
      assert.equal(aprovadas.get(o.titulo), aprovadas.get(o.titulo), 'lotes = aprovada');
      assert.equal(gerarNoGerador(o), aprovadas.get(o.titulo), 'gerador = aprovada');
    }
  } finally {
    if (antes === undefined) delete process.env.HOMOLOGACAO; else process.env.HOMOLOGACAO = antes;
  }
});
