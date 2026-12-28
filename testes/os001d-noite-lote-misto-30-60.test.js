'use strict';
const { evidenciaTeste } = require('./evidencia-teste'); // CTO-02
// Autorizacao noturna 28/12: aprovacao coletiva (previa conferida
// uma vez para o lote) e simulacao de 30, depois 60 ofertas mistas
// ML/Shopee, sem aprovacao individual na UI e sem disparo real.
// O servidor registra previa/aprovacao por oferta (auditoria), mas
// a confirmacao humana e coletiva: todas as mensagens finais sao
// conferidas antes do unico ato de aprovar selecionadas.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.HOMOLOGACAO = '1';
const envioSeguro = require('../envioSeguro');
const registro = require('../registroOperacional');
const ambiente = require('../ambienteHomologacao');
const usuario = 'lucas-barbara';

function oferta(i) {
  const ml = i % 2 === 0;
  const preco = 20 + i + 0.9;
  return ml ? {
    titulo: 'Produto ML noite ' + i, marketplace: 'mercadolivre',
    itemId: 'MLB' + (900000 + i), shopId: 'loja-ml-' + i,
    preco, precoOriginal: preco + 10, fonteDe: 'mercadolivre-item-exato',
    linkAfiliado: 'https://meli.la/noite' + i,
    escolhaModelo: { tipo: 'sem', modeloId: null }
  } : {
    titulo: 'Produto Shopee noite ' + i, marketplace: 'shopee',
    itemId: String(800000 + i), shopId: String(700000 + i),
    preco, linkAfiliado: 'https://s.shopee.com.br/noite' + i,
    offerLink: 'https://s.shopee.com.br/noite' + i,
    escolhaModelo: { tipo: 'sem', modeloId: null }
  };
}

async function loteColetivo(n) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'affiliatesync-noite-'));
  const op = { arquivo: path.join(tmp, 'registro.json'), env: {} };
  const ofertas = Array.from({ length: n }, (_, i) => oferta(i));
  for (const o of ofertas) {
    await registro.salvarLink({
      link: o.linkAfiliado, usuario, marketplace: o.marketplace,
      itemId: o.itemId, shopId: o.shopId,
      ...(o.marketplace === 'mercadolivre'
        ? evidenciaTeste(o.linkAfiliado, usuario, o.itemId) : {})
    }, op);
  }
  // Conferencia coletiva: todas as previas geradas/exibidas antes
  // de qualquer aprovacao.
  const previas = [];
  for (const o of ofertas) {
    previas.push(await envioSeguro.registrarPreviaServidor(o, usuario, op));
  }
  assert.equal(previas.length, n);
  assert.ok(previas.every((p) => p.previaId && p.mensagemFinal));
  // Unico ato coletivo de aprovacao das selecionadas conferidas.
  const aprovadas = [];
  for (let i = 0; i < n; i++) {
    const a = await envioSeguro.aprovarComPreviaServidor(
      JSON.parse(JSON.stringify(ofertas[i])), usuario,
      previas[i].previaId, op);
    assert.equal(a.mensagemAprovada, previas[i].mensagemFinal);
    aprovadas.push(Object.assign({}, a, {
      selecionada: true, estado: 'pendente'
    }));
  }
  let chamadas = 0;
  const inicio = Date.now();
  const r = await ambiente.simularFilaSelecionada(
    usuario, aprovadas,
    async (o) => {
      chamadas++;
      return { ok: true, snapshotAtual: o.precoSnapshot };
    }, { arquivo: op.arquivo });
  return { r, chamadas, duracao: Date.now() - inicio, previas };
}

for (const n of [30, 60]) {
  test('lote misto ' + n + ': aprovacao coletiva + simulacao', async () => {
    const { r, chamadas, duracao, previas } = await loteColetivo(n);
    assert.equal(r.simuladas, n);
    assert.equal(r.puladas, 0);
    assert.equal(chamadas, n);
    r.resultados.forEach((res, i) => {
      assert.equal(res.payload.text, previas[i].mensagemFinal,
        'payload identico a mensagem conferida/aprovada ' + i);
    });
    assert.ok(duracao < 45000, 'simulacao dentro do teto: ' + duracao + 'ms');
  });
}

test('Shopee nome completo indisponivel tenta keyword progressiva', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /classeShopee\.codigo === 'marketplace_indisponivel'[\s\S]{0,420}continue;/);
  const relevancia = require('../garimpoRelevancia');
  const tentativas = relevancia.keywordsProgressivas(
    'Bolsa Térmica Grande Capacidade Luxor Comercial');
  assert.ok(tentativas.length > 1);
  assert.match(tentativas[tentativas.length - 1], /bolsa termica/);
});
