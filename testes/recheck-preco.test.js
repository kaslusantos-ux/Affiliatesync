'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { analisarConfirmacao, idsDaOferta } = require('../precoReconfirmacao');
const { criarVerificador, consultasDaOferta } = require('../recheckPreco');

const oferta = { titulo: 'Carmed Fini Hidratante Labial 10g', preco: 29.9, itemId: 111, shopId: 222 };
const node = { itemId: 111, shopId: 222, productName: oferta.titulo, priceMin: '29.90', priceMax: '39.90', price: '29.90' };
const resposta = (nodes) => ({ httpStatus: 200, dados: { data: { productOfferV2: { nodes } } } });
const erro10000 = { httpStatus: 200, dados: { errors: [{ message: 'System Error', extensions: { code: 10000 } }] } };
const semEspera = async () => {};
const silencioso = () => {};

test('consulta primeiro por itemId/shopId e nunca usa sortType', () => {
  const consultas = consultasDaOferta(oferta);
  assert.equal(consultas[0].via, 'itemId');
  assert.equal(consultas[0].itemId, '111');
  assert.equal(consultas[0].shopId, '222');
  assert.ok(consultas.every((c) => !('sortType' in c)));
});

test('ids vêm do bruto ou do productLink quando o campo direto falta', () => {
  assert.deepEqual(idsDaOferta({ bruto: { itemId: 5, shopId: 6 } }), { itemId: '5', shopId: '6' });
  assert.deepEqual(idsDaOferta({ productLink: 'https://shopee.com.br/produto-i.222.111' }), { itemId: '111', shopId: '222' });
});

test('preço salvo dentro da faixa de variantes confirma', () => {
  const r = analisarConfirmacao(Object.assign({}, oferta, { preco: 34.9 }), [node]);
  assert.equal(r.ok, true);
  assert.equal(r.codigo, 'confirmado_variante');
});

test('preço fora da faixa não confirma e explica em português', () => {
  const r = analisarConfirmacao(Object.assign({}, oferta, { preco: 19.9 }), [node]);
  assert.equal(r.ok, false);
  assert.equal(r.codigo, 'preco_mudou');
  assert.match(r.motivo, /preço mudou/);
  assert.match(r.motivo, /não enviada/);
});

test('retry seguro após erro 10000 confirma com dado real', async () => {
  let chamadas = 0;
  const verificar = criarVerificador({
    credenciais: async () => ({}), esperar: semEspera, registrar: silencioso,
    buscar: async () => (++chamadas === 1 ? erro10000 : resposta([node])),
  });
  const r = await verificar(oferta);
  assert.equal(r.ok, true);
  assert.equal(chamadas, 2);
});

test('erro persistente pula com motivo claro, sem confirmar', async () => {
  const verificar = criarVerificador({
    credenciais: async () => ({}), esperar: semEspera, registrar: silencioso,
    buscar: async () => erro10000,
  });
  const r = await verificar({ titulo: oferta.titulo, preco: 29.9 });
  assert.equal(r.ok, false);
  assert.equal(r.codigo, 'api_indisponivel');
  assert.match(r.motivo, /não enviada/);
});

test('produto ausente tenta keyword sem repetir a mesma consulta', async () => {
  const vias = [];
  const verificar = criarVerificador({
    credenciais: async () => ({}), esperar: semEspera, registrar: silencioso,
    buscar: async (p) => { vias.push(p.via); return resposta(p.via === 'keyword' ? [node] : []); },
  });
  const r = await verificar(oferta);
  assert.equal(r.ok, true);
  assert.deepEqual(vias, ['itemId', 'keyword']);
});
