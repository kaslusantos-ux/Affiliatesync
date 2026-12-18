'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { resumirLoteAtual } = require('../loteAtual');
const misturar = require('../public/js/misturar-categorias');

function item(posicao, status, titulo, loteId) {
  return { posicao, status, oferta: { _loteId: loteId, _usuario: 'lucas-barbara', p: { productName: titulo, categoria: 'casa' } }, criado_em: '2026-12-18T20:00:00.000Z', atualizado_em: '2026-12-18T20:10:00.000Z', enviado_em: status === 'enviada' ? '2026-12-18T20:10:00.000Z' : null };
}

test('painel resume lote atual com progresso e proximo envio', () => {
  const resumo = resumirLoteAtual({ usuario: 'lucas-barbara', destino: 'AffiliateSync_TESTE', conectado: true, processando: true, intervaloSegundos: 600, limiteDiario: 100, contadorDiario: 42, enviadosHoje: 30, agora: '2026-12-18T20:12:00.000Z', fila: [{ selecionada: true }, { selecionada: false }], itens: [item(0, 'enviada', 'Panela', 'lucas-barbara:2026-12-18T20:00'), item(1, 'pendente', 'Fralda', 'lucas-barbara:2026-12-18T20:00'), item(2, 'erro', 'Halter', 'lucas-barbara:2026-12-18T20:00'), item(3, 'duvidosa', 'Mop', 'lucas-barbara:2026-12-18T20:00'), item(0, 'enviada', 'Antiga', 'lucas-barbara:2026-12-17T20:00')] });
  assert.equal(resumo.totalSelecionado, 4);
  assert.equal(resumo.enviadas, 1);
  assert.equal(resumo.pendentes, 1);
  assert.equal(resumo.erros, 1);
  assert.equal(resumo.duvidosas, 1);
  assert.equal(resumo.progresso.texto, '1/4');
  assert.equal(resumo.proximoEnvioEstimado, '2026-12-18T20:20:00.000Z');
  assert.equal(resumo.itens[0].titulo, 'Panela');
});

test('misturar categorias evita mesma seguida e desfaz ordem', () => {
  const fila = ['casa', 'casa', 'casa', 'esporte', 'esporte', 'bebe', 'limpeza'].map((categoria, indice) => ({ selecionada: true, p: { productName: categoria + ' ' + indice, categoria } }));
  fila.push({ selecionada: false, p: { productName: 'nao ticada', categoria: 'casa' } });
  let semente = 7;
  const aleatorio = () => { semente = (semente * 9301 + 49297) % 233280; return semente / 233280; };
  const resultado = misturar.misturarCategorias(fila, { aleatorio });
  const categorias = resultado.ordemFinal.map((itemFila) => itemFila.p.categoria);
  for (let i = 1; i < categorias.length; i += 1) assert.notEqual(categorias[i], categorias[i - 1]);
  assert.equal(resultado.fila[7].p.productName, 'nao ticada');
  const restaurada = misturar.restaurarOrdemOriginal(resultado.fila);
  assert.deepEqual(restaurada.slice(0, 7).map((itemFila) => itemFila.p.productName), fila.slice(0, 7).map((itemFila) => itemFila.p.productName));
});

test('categoria detecta casa esporte bebe limpeza pelo titulo', () => {
  assert.equal(misturar.categoriaDoItem({ p: { productName: 'Fralda bebe' } }), 'bebe');
  assert.equal(misturar.categoriaDoItem({ p: { productName: 'Detergente limpeza' } }), 'limpeza');
  assert.equal(misturar.categoriaDoItem({ p: { productName: 'Halter academia' } }), 'esporte');
  assert.equal(misturar.categoriaDoItem({ p: { productName: 'Panela cozinha' } }), 'casa');
});
