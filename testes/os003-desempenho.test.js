'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const raiz = path.join(__dirname, '..');
const ler = (f) => fs.readFileSync(path.join(raiz, f), 'utf8');
const core = ler('public/js/app/core.js');
const operacao = ler('public/js/app/operacao.js');
const server = ler('server.js');
const { resumirLoteAtual } = require('../loteAtual');

test('dashboard atualiza indicadores sem recarregar (polling leve, sem sobreposicao)', () => {
  assert.match(core, /setInterval\(atualizarIndicadores, 10000\)/);
  assert.match(core, /atualizandoIndicadores \|\| estado\.carregando \|\| document\.hidden/);
  assert.match(core, /estado\.pagina !== 'inicio'/);
  // polling nao busca grupos/log (pesados)
  const trecho = core.slice(core.indexOf('async function atualizarIndicadores'),
    core.indexOf('async function carregarTudo'));
  assert.doesNotMatch(trecho, /grupos|whatsapp-auto\/log/);
  assert.match(trecho, /whatsapp-auto\/lote-atual/);
});

test('carga progressiva: essenciais abrem, secundarios em segundo plano', () => {
  const essenciais = core.indexOf('var essenciais = await Promise.all');
  const abre = core.indexOf('estado.carregando = false;', essenciais);
  const secundarios = core.indexOf('var secundarios = [', essenciais);
  assert.ok(essenciais > 0 && abre > essenciais && secundarios > abre);
  assert.match(core, /log\?limite=20/);
});

test('inclusao no lote: Shopee em paralelo com ordem e dedupe', () => {
  assert.match(operacao, /Promise\.all\(\[trabalhador\(\), trabalhador\(\), trabalhador\(\), trabalhador\(\)\]\)/);
  assert.match(operacao, /chavesPlanejadas/);
  assert.match(operacao, /resultados\.forEach/);
});

test('enviada do lote assincrono sai da fila; pendente/erro permanecem', () => {
  assert.match(core, /reconciliarEnviadasLote/);
  assert.match(core, /i\.status === 'enviada'/);
  const resumo = resumirLoteAtual({ usuario: 'lucas-barbara', fila: [], itens: [
    { status: 'enviada', posicao: 0, oferta: { titulo: 'A', aprovacaoId: 'ap1', _loteId: 'L1' } },
    { status: 'erro', posicao: 1, oferta: { titulo: 'B', aprovacaoId: 'ap2', _loteId: 'L1' } },
    { status: 'pendente', posicao: 2, oferta: { titulo: 'C', aprovacaoId: 'ap3', _loteId: 'L1' } }
  ] });
  assert.equal(resumo.itens[0].aprovacaoId, 'ap1');
  assert.equal(resumo.enviadas, 1);
  assert.equal(resumo.erros, 1);
  assert.equal(resumo.pendentes, 1);
});

test('estaticos com cache e log com limite', () => {
  assert.match(server, /stale-while-revalidate/);
  assert.match(server, /limiteLog/);
});

test('reconciliacao persiste a fila reconciliada (nao a antiga)', () => {
  const trecho = core.slice(core.indexOf('function reconciliarEnviadasLote'),
    core.indexOf('var atualizandoIndicadores'));
  const atualiza = trecho.indexOf('estado.fila = rec.fila;');
  const persiste = trecho.indexOf('persistirFila();');
  assert.ok(atualiza > 0 && persiste > atualiza);
});

test('versionamento automatico de estaticos sem bump manual', () => {
  assert.match(server, /function versaoEstaticos\(\)/);
  assert.match(server, /RENDER_GIT_COMMIT/);
  assert.match(server, /createHash\('sha256'\)/);
  assert.match(server, /Cache-Control', 'no-cache'/);
});

test('reconciliacao so por ID: titulos iguais, sem ID nao remove', () => {
  const filaU = require('../filaUsuario');
  const fila = [
    { aprovacaoId: 'ap1', p: { titulo: 'Mesmo' } },
    { aprovacaoId: 'ap2', p: { titulo: 'Mesmo' } }
  ];
  const r1 = filaU.reconciliarResultados(fila, [{ status: 'enviada', titulo: 'Mesmo' }]);
  assert.equal(r1.fila.length, 2);
  const r2 = filaU.reconciliarResultados(fila, [{ status: 'enviada', aprovacaoId: 'ap2', titulo: 'Mesmo' }]);
  assert.deepEqual(r2.fila.map((i) => i.aprovacaoId), ['ap1']);
  assert.doesNotMatch(ler('public/js/fila-usuario.js'), /titulo\(item\) === alvo/);
});

test('limiteLog declarado fora do try na rota de log', () => {
  const trecho = server.slice(server.indexOf("/api/whatsapp-auto/log"));
  assert.ok(trecho.indexOf('const limiteLog') < trecho.indexOf('try {'));
  assert.match(trecho, /log\.slice\(0, limiteLog\)/);
});
