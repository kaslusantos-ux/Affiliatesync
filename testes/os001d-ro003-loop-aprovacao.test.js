'use strict';
const { evidenciaTeste } = require('./evidencia-teste'); // CTO-02
// RO-003 P0: loop de conferencia na aprovacao (celular, homologacao).
// Edge 60 Fusion ML + Moto G17 Shopee selecionados: aprovar pedia
// conferencia e, apos conferir/aprovar de novo, repetia o aviso.
// Causas: aprovar individual invalidava a previa a cada toque e a
// chave de revisao dependia de titulo derivado/indice/ordem JSON.
// Sem mudanca de conteudo a segunda confirmacao conclui; divergencia
// real bloqueia com motivo especifico. Conferencia nunca removida.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const envioSeguro = require('../envioSeguro');
const registro = require('../registroOperacional');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'affiliatesync-ro003-'));
const op = { arquivo: path.join(tmp, 'registro.json'), env: {} };
const usuario = 'lucas-barbara';
const edge = {
  titulo: 'Motorola Edge 60 Fusion', marketplace: 'mercadolivre',
  itemId: 'MLB111111', shopId: 'loja-ml', preco: 1799.10,
  precoOriginal: 3299, fonteDe: 'mercadolivre-item-exato',
  linkAfiliado: 'https://meli.la/edge60fusion',
  escolhaModelo: { tipo: 'sem', modeloId: null }
};
const g17 = {
  titulo: 'Motorola Moto G17', marketplace: 'shopee',
  itemId: '222', shopId: '333', preco: 899.90,
  linkAfiliado: 'https://s.shopee.com.br/motog17',
  offerLink: 'https://s.shopee.com.br/motog17',
  escolhaModelo: { tipo: 'sem', modeloId: null }
};

test('RO-003 lote misto ML+Shopee: previa conferida aprova sem loop', async () => {
  await registro.salvarLink({ link: edge.linkAfiliado, usuario,
    marketplace: 'mercadolivre', itemId: 'MLB111111',
    ...evidenciaTeste(edge.linkAfiliado, usuario, 'MLB111111') }, op);
  await registro.salvarLink({ link: g17.linkAfiliado, usuario,
    marketplace: 'shopee', itemId: '222', shopId: '333' }, op);
  for (const oferta of [edge, g17]) {
    const previa = await envioSeguro.registrarPreviaServidor(oferta, usuario, op);
    assert.ok(previa.previaId);
    // Segunda confirmacao, conteudo identico: conclui.
    const aprovada = await envioSeguro.aprovarComPreviaServidor(
      JSON.parse(JSON.stringify(oferta)), usuario, previa.previaId, op);
    assert.equal(aprovada.mensagemAprovada, previa.mensagemFinal);
    assert.ok(aprovada.aprovacaoId);
    // Repetir a confirmacao nao cria loop nem nova aprovacao divergente.
    const deNovo = await envioSeguro.aprovarComPreviaServidor(
      JSON.parse(JSON.stringify(oferta)), usuario, previa.previaId, op);
    assert.equal(deNovo.mensagemAprovada, previa.mensagemFinal);
  }
});

test('RO-003 divergencia real: motivo especifico, nada aprovado', async () => {
  const previa = await envioSeguro.registrarPreviaServidor(edge, usuario, op);
  await assert.rejects(
    () => envioSeguro.aprovarComPreviaServidor(
      Object.assign({}, edge, { preco: 1699.10 }), usuario, previa.previaId, op),
    (e) => e.codigo === 'previa_divergente' &&
      /Mudou depois da conferencia:/.test(e.message) &&
      /preco\/condicao|mensagem final/.test(e.message) &&
      Array.isArray(e.divergencias) && e.divergencias.length > 0);
  await assert.rejects(
    () => envioSeguro.aprovarComPreviaServidor(edge, usuario, null, op),
    (e) => e.codigo === 'previa_ausente');
});

test('RO-003 cliente: previa estavel, persistida e sem reset no toque', () => {
  const operacao = fs.readFileSync(
    path.join(__dirname, '..', 'public/js/app/operacao.js'), 'utf8');
  const core = fs.readFileSync(
    path.join(__dirname, '..', 'public/js/app/core.js'), 'utf8');
  // Chave por identidade/snapshot canonico, nao titulo/indice.
  assert.match(operacao, /function chaveItemRevisao/);
  assert.match(operacao, /canonicoRevisao/);
  assert.ok(!/tituloProduto\(p\),\s*\n\s*info\.porCentavos/.test(operacao),
    'chave nao depende de titulo derivado');
  // Previa localizada pela chave do item, nao pelo indice.
  assert.match(operacao, /chaveItem: chaveItemRevisao\(sel\[i\]\.item\)/);
  assert.match(operacao, /function previaDoItem/);
  // Persistencia apos refresh, por conta, e limpeza ao invalidar.
  assert.match(operacao, /affiliatesyncRevisaoPreviaV1/);
  assert.match(operacao, /restaurarRevisaoPersistida\(\)/);
  assert.match(core, /gravarJson\('affiliatesyncRevisaoPreviaV1', null\)/);
  // Aprovar individual nao invalida previa vigente do mesmo item.
  assert.match(operacao, /previaVigente/);
  assert.match(operacao, /if \(!previaVigente\) A\.invalidarRevisao\(\)/);
  // Conferencia preservada: sem previa atual, mostra e para.
  assert.match(operacao, /Confira a mensagem final/);
  assert.match(operacao, /Nada foi aprovado/);
});
