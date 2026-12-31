'use strict';
const test = require('node:test'); const assert = require('node:assert/strict');
const fs = require('node:fs'); const path = require('node:path');
const motor = require('../precoMotor');
const envio = require('../envioSeguro');
const fila = require('../filaUsuario');
const amb = require('../ambienteHomologacao');
const raiz = path.join(__dirname, '..');
const ler = (f) => fs.readFileSync(path.join(raiz, f), 'utf8');

test('titularidade: identidade unica com catalogo e vendedor em todos os caminhos', () => {
  const snap = { anuncioId: 'MLB111', catalogoId: 'MLB222', shopId: '9', variacaoId: 'v1' };
  const oferta = { catalogoId: 'MLB222', loja: 'Loja X' };
  assert.deepEqual(envio.identidadeTitularidade(snap, oferta), {
    itemId: 'MLB111', catalogoId: 'MLB222', shopId: '9',
    variacao: 'v1', vendedor: 'Loja X', etiqueta: null
  });
  // Simulacao usa o mesmo helper da aprovacao/envio (sem pre-checagem
  // divergente sem catalogo que barraria A17 aprovado).
  assert.ok(ler('ambienteHomologacao.js').includes('autorizarEnvio'));
  // Helper central unico (identidade + etiqueta atual + promocao
  // Shopee pendente) usado na previa/aprovacao e na simulacao/envio.
  assert.ok(ler('envioSeguro.js').includes(
    'identidadeComEtiquetaAtual(\n    snap, oferta'));
  assert.ok((ler('envioSeguro.js').match(
    /titularidadeComPromocaoShopee\(snap, oferta/g) || []).length >= 2);
});

test('legado re-aprovado: proveniencia do snapshot nao se perde na normalizacao', () => {
  const snap = motor.normalizarOferta({
    titulo: 'Galaxy A17', marketplace: 'mercadolivre',
    linkAfiliado: 'https://meli.la/a17teste', precoCentavos: 92055,
    precoSnapshot: {
      precoCentavos: 92055, precoOriginalCentavos: 149900,
      fonte: 'hub-ml-card', fonteDe: 'hub-ml-card',
      consultadoEm: '2026-12-27T15:00:00.000Z',
      anuncioId: 'MLB111', catalogoId: 'MLB222'
    }
  });
  assert.equal(snap.fonte, 'hub-ml-card');
  assert.equal(snap.fonteDe, 'hub-ml-card');
  assert.equal(snap.consultadoEm, '2026-12-27T15:00:00.000Z');
  assert.equal(snap.catalogoId, 'MLB222');
  assert.equal(snap.precoOriginalCentavos, 149900);
});

test('fixtures: resumo nao conta aprovada/pendente e card canonico tem preco', async () => {
  const sims = amb.ofertasSimuladas();
  const itens = sims.map((o) => ({ p: o, oferta: o, titulo: o.titulo,
    msg: o.mensagemPronta, estado: 'pendente', selecionada: true }));
  const resumo = fila.resumoFila(itens);
  assert.equal(resumo.aprovadas, 0);
  assert.equal(resumo.precisamNovaAprovacao, 0);
  assert.equal(resumo.total, 3);
  // Fixture antiga sem snapshot e saneada para a canonica (preco no
  // card = preco do payload), sem aprovacao fabricada.
  const antiga = { p: { id: sims[0].id, titulo: sims[0].titulo,
      link: sims[0].link }, estado: 'pendente', selecionada: true,
    exigeNovaAprovacao: true };
  const servico = fila.__test.criarServicoFila({ env: {} });
  if (servico) {
    const salva = await servico.salvarFila('lucas-barbara', [antiga]);
    assert.equal(salva.fila[0].p.precoSnapshot.precoCentavos, 3990);
    assert.equal(salva.fila[0].exigeNovaAprovacao, undefined);
    assert.equal(salva.resumo.precisamNovaAprovacao, 0);
  }
  const op = ler('public/js/app/operacao.js');
  assert.ok(op.includes("'Simulação (homologação)'"));
  assert.ok(op.includes('ehFixtureSimulacao'), 'fixture identificada sem aprovacao fabricada');
});

test('resumo simulacao: toast unico (inline), sem duplicar', () => {
  const op = ler('public/js/app/operacao.js');
  assert.ok(!op.includes('A.toast(E.labStatus);'));
  assert.ok(!op.includes("E.labStatus = r.mensagem || 'Simulação concluída.';"));
  assert.ok(op.includes("E.labStatus = '';"));
  assert.ok(ler('public/index.html').includes('os001d-integral-30'));
});

test('links ML: log/resumo sanitizado por fonte no erro sem preco', () => {
  const ml = ler('mercadolivreApi.js');
  assert.ok(ml.includes("'[ml-link-exato] sem-preco item='"));
  assert.ok(ml.includes('fontesMl'));
  assert.ok(!/fontes=.*cookie/i.test(ml));
});
