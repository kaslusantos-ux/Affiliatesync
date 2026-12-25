/* Testes Fase 1: preco, selos, filtros, ordenacao, CTA local, alerta. */
const assert = require('assert');
const R = require('../public/js/fase1-regras.js');
assert.strictEqual(R.precoAntigo(80, 20), 0); // De nunca calculado do % OFF (Shopee so Por)
assert.strictEqual(R.descontoPct(100, 80), 20);
assert.strictEqual(R.economia(100, 80), 20);
assert.strictEqual(R.seloPreco(90, []).estado, 'sem-historico');
assert.strictEqual(R.seloPreco(79, [100, 80]).selo, 'Imperdível');
assert.strictEqual(R.seloPreco(90, [100, 85]).selo, 'Excelente');
assert.strictEqual(R.seloPreco(97, [100, 96]).selo, 'Bom preço');
assert.strictEqual(R.seloPreco(99, [100, 98]).selo, null);
assert.strictEqual(R.detectarLoja('https://shopee.com.br/x').oficial, true);
assert.strictEqual(R.detectarLoja('https://www.amazon.com.br/x').manual, true);
const agora = new Date('2026-12-14T12:00:00-03:00');
const lista = [
  { nome: 'Fone Bluetooth', loja: 'Shopee', categoria: 'Eletrônicos', preco: 80, descontoPct: 20, comissaoPct: 10, cupom: 'ABC', fonteOficial: true, link: 'https://shopee.com.br/a', capturadoEm: '2026-12-14T10:00:00-03:00' },
  { nome: 'Capa celular', loja: 'Amazon', categoria: 'Eletrônicos', preco: 30, descontoPct: 5, comissaoPct: 3, fonteOficial: false, link: 'https://amazon.com.br/b', capturadoEm: '2026-12-13T10:00:00-03:00' }
];
assert.strictEqual(R.filtrarOfertas(lista, { busca: 'fone' }, agora).length, 1);
assert.strictEqual(R.filtrarOfertas(lista, { horas: 6 }, agora).length, 1);
assert.strictEqual(R.filtrarOfertas(lista, { horas: 24 }, agora).length, 1);
assert.strictEqual(R.filtrarOfertas(lista, { cupom: true }, agora).length, 1);
assert.strictEqual(R.filtrarOfertas(lista, { verificadas: true }, agora).length, 1);
assert.strictEqual(R.filtrarOfertas(lista, { loja: 'Amazon' }, agora)[0].nome, 'Capa celular');
assert.strictEqual(R.ordenarOfertas(lista, 'desconto')[0].nome, 'Fone Bluetooth');
assert.strictEqual(R.ordenarOfertas(lista, 'menor-preco')[0].preco, 30);
assert.strictEqual(R.tempoDesde('2026-12-14T10:00:00-03:00', agora), 'há 2h');
assert.strictEqual(R.alertaUltimaPublicacao(110, { preco: 100 }).alerta, true);
assert.strictEqual(R.alertaUltimaPublicacao(90, null).estado, 'sem-publicacao-conhecida');
assert.strictEqual(R.gerarCTA(1).intensidade, 1);
assert.strictEqual(R.gerarCTA(99).intensidade, 10);
assert(R.gerarCTA(5).origem.includes('sem chave de IA'));
assert(R.montarMensagem('{produto} {preco} {link}', { nome: 'Fone', preco: 80, link: 'https://x' }).includes('R$'));
assert.strictEqual(R.pontosGrafico([100]), null);
assert(R.pontosGrafico([100, 90, 80]).split(' ').length === 3);
console.log('fase1-regras: ok');
