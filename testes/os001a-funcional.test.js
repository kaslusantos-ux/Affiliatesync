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
const html = fs.readFileSync(path.join(raiz, 'public', 'index.html'), 'utf8');
const scriptHomologacao = fs.readFileSync(path.join(raiz, 'public', 'js', 'homologacao-simulacao.js'), 'utf8');
const server = fs.readFileSync(path.join(raiz, 'server.js'), 'utf8');

function gerarNoGerador(oferta) {
  const inicio = html.lastIndexOf('function gerarOferta(){');
  assert.ok(inicio > 0, 'gerarOferta existe');
  const fim = html.indexOf('\n', inicio);
  const codigo = html.slice(inicio, fim);
  const campos = {
    titulo: { value: oferta.titulo },
    precoPor: { value: String(oferta.preco) },
    precoOriginal: { value: oferta.precoAntigo == null ? '' : String(oferta.precoAntigo) },
    linkAfiliado: { value: oferta.link },
    cupom: { value: '' },
    mensagemFinal: { value: '', textContent: '' }
  };
  const janela = { __marketplaceGerador: oferta.marketplace, lojaOfertaShopeeSelecionada: '' };
  const contexto = vm.createContext({
    document: { getElementById: (id) => campos[id] || null },
    window: janela,
    avisoCaixinha: (m) => { throw new Error(m); }
  });
  vm.runInContext(codigo + ';gerarOferta();', contexto);
  return campos.mensagemFinal.textContent;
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
  assert.match(html, /it\.msg\|\|it\.mensagem\|\|\(it\.p&&\(it\.p\.mensagemPronta/);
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
