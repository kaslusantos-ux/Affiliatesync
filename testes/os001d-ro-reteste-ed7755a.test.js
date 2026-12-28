'use strict';
const test = require('node:test'); const assert = require('node:assert/strict');
const fs = require('node:fs'); const path = require('node:path');
const fila = require('../filaUsuario');
const motor = require('../precoMotor');
const raiz = path.join(__dirname, '..');
const ler = (f) => fs.readFileSync(path.join(raiz, f), 'utf8');

function itemA17Aprovado() {
  const snap = {
    versao: 'os001b-1', usuario: 'lucas-barbara', marketplace: 'mercadolivre',
    anuncioId: 'MLB1234567890', catalogoId: 'MLB987654321', shopId: null,
    vendedorId: null, variacaoId: null, titulo: 'Celular Samsung Galaxy A17',
    precoCentavos: 92055, precoOriginalCentavos: null, faixaCentavos: null,
    tipoPreco: 'por', percentualOff: null, percentualOrigem: null,
    percentualFonte: null, condicaoPagamento: null,
    precoAlternativoCentavos: null, erroPreco: null, cupom: null, extras: [],
    fonte: 'reconfirmacao-operacional-ml', fonteDe: null,
    consultadoEm: '2026-12-27T18:00:00.000Z',
    linkAfiliado: 'https://meli.la/a17legado', modeloMensagem: null,
    escolhaModelo: { tipo: 'sem', modeloId: null }, imagem: null
  };
  const mensagem = motor.montarMensagem(snap);
  const p = { titulo: snap.titulo, marketplace: 'mercadolivre',
    itemId: snap.anuncioId, catalogoId: snap.catalogoId,
    aprovacaoId: 'apr_a17_ed775', precoSnapshot: JSON.parse(JSON.stringify(snap)),
    mensagemAprovada: mensagem, etapaOferta: 'aprovada' };
  return { selecionada: true, estado: 'pendente', etapaOferta: 'aprovada',
    aprovacaoId: 'apr_a17_ed775', precoSnapshot: JSON.parse(JSON.stringify(snap)),
    mensagemAprovada: mensagem, msg: mensagem, p, oferta: p };
}

test('simulacao identity_not_confirmed rebaixa A17 para revisao', async () => {
  const item = itemA17Aprovado();
  assert.equal(fila.resumoFila([item]).aprovadas, 1);
  const { fila: depois, rebaixadas } = fila.rebaixarAprovacoesReconfirmacao(
    [item], [{ aprovacaoId: 'apr_a17_ed775', pulada: true,
      codigo: 'identidade_nao_confirmada', exigeNovaAprovacao: true,
      motivo: 'Identidade do anuncio nao reconfirmada; envio bloqueado.' }]);
  assert.deepEqual(rebaixadas, ['apr_a17_ed775']);
  const [s] = depois;
  assert.equal(s.aprovacaoId, undefined);
  assert.equal(s.p.aprovacaoId, undefined);
  assert.equal(s.mensagemAprovada, undefined);
  assert.equal(s.exigeNovaAprovacao, true);
  assert.match(s.motivoNovaAprovacao, /^reconfirmacao_falhou:/);
  assert.match(s.motivo, /voltou para revisão/);
  assert.match(s.motivo, /Toque Aprovar/);
  assert.ok(s.msg.includes('920,55'));
  const resumo = fila.resumoFila(depois);
  assert.equal(resumo.aprovadas, 0);
  assert.equal(resumo.precisamNovaAprovacao, 1);
  // Saneamento do salvamento nao ressuscita a aprovacao rebaixada.
  const [saneado] = await fila.sanearAprovacoes(depois, 'lucas-barbara',
    { arquivo: '/tmp/registro-ro-ed775-inexistente.json', env: {} });
  assert.equal(saneado.aprovacaoId, undefined);
  assert.equal(saneado.exigeNovaAprovacao, true);
  assert.equal(fila.resumoFila([saneado]).aprovadas, 0);
});

test('simulada ok nao rebaixa; codigo alheio nao rebaixa', () => {
  const item = itemA17Aprovado();
  const ok = fila.rebaixarAprovacoesReconfirmacao([item],
    [{ aprovacaoId: 'apr_a17_ed775', status: 'simulada', codigo: null }]);
  assert.deepEqual(ok.rebaixadas, []);
  assert.equal(fila.resumoFila(ok.fila).aprovadas, 1);
  const outro = fila.rebaixarAprovacoesReconfirmacao([item],
    [{ aprovacaoId: 'apr_outra', codigo: 'identidade_nao_confirmada' }]);
  assert.deepEqual(outro.rebaixadas, []);
});

test('rota simular-fila persiste rebaixa e devolve fila', () => {
  const server = ler('server.js');
  assert.ok(server.includes('filaUsuario.rebaixarAprovacoes'));
  assert.ok(server.includes('FILA_DESATUALIZADA'));
  assert.ok(server.includes('resultadoSimulacao.fila = rebaixa.fila'));
  assert.ok(server.includes('rebaixadasParaRevisao'));
  const amb = ler('ambienteHomologacao.js');
  assert.ok(amb.includes('preparadas.get(r.id).exigeNovaAprovacao'));
  const op = ler('public/js/app/operacao.js');
  assert.ok(op.includes('if (Array.isArray(r.fila)) E.fila = r.fila;'));
});

test('aprovacao lote sequencial sem nova previa automatica', () => {
  const op = ler('public/js/app/operacao.js');
  assert.ok(!op.includes('await Promise.all(sel.map'));
  assert.ok(op.includes('async function aprovarEntrada(entrada, previa)'));
  assert.ok(op.includes('for (var k = 0; k < sel.length; k++)'));
  assert.ok(!op.includes('var novaPrevia = await A.api('));
  assert.ok(op.includes('Confira a mensagem final'));
});

test('garimpo limpa resultados antigos ao buscar/trocar', () => {
  const op = ler('public/js/app/operacao.js');
  const busca = op.slice(op.indexOf('async function executarBusca'),
    op.indexOf('function extrairLinkCompartilhado'));
  assert.ok(busca.includes('E.produtos = [];'));
  assert.ok(busca.indexOf('E.produtos = [];') <
    busca.indexOf("E.produtosStatus = 'Buscando produtos reais…'"));
  assert.ok(op.includes("E.produtos = []; E.escolhidos.clear();\n      E.produtosStatus = 'Buscando o anúncio exato pelo link…'"));
  assert.ok(ler('public/index.html').includes('os001d-integral-26'));
});
