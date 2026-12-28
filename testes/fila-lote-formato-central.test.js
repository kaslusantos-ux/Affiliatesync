'use strict';
// Regressao 2026-12-25: fila do lote mandava titulo com preco e sem o De do
// fone, enquanto o Gerador saia correto. Causa: enviarLote chama a funcao
// LOCAL montarPayloadOferta, que pulava os wrappers exportados com o
// formatador central. A rota interna agora usa ofertaFormato igual ao Gerador.
const test = require('node:test');
const assert = require('node:assert/strict');
const wa = require('../whatsappAuto');

const URGENCIA = 'Esta oferta pode acabar a qualquer momento!';
const FONE = 'https://meli.la/1CqM2Hn';

function conferirFone(texto) {
  assert.match(texto, /^\*Fone de Ouvido Bluetooth Inova Clip-ear com Microfone e IPX5 Roxo\*/);
  assert.doesNotMatch(texto, /Roxo - R\$/);
  assert.match(texto, /~De R\$ 169,00~\n\nPor \*R\$ 67,60\*/);
  assert.equal((texto.match(/Por \*R\$/g) || []).length, 1);
  assert.equal((texto.match(/R\$/g) || []).length, 2);
  assert.ok(texto.includes(FONE));
  assert.match(texto, new RegExp('_' + URGENCIA.replace(/!/g, '!') + '_$'));
}

test('fila lote (mensagemPronta): titulo sem preco, De real do fone, Por uma vez', () => {
  const p = wa.montarPayloadOferta({
    titulo: 'Fone de Ouvido Bluetooth Inova Clip-ear com Microfone e IPX5 Roxo - R$ 67,60',
    preco: 67.6,
    precoAntigo: 169, marketplace: 'mercadolivre', itemId: 'MLB123456', fonteDe: 'hub-ml-card',
    link: FONE,
    imagem: 'https://http2.mlstatic.com/D_NQ_NP_fone.jpg',
    mensagemPronta: 'Fone de Ouvido Bluetooth Inova Clip-ear com Microfone e IPX5 Roxo - R$ 67,60\n\nPor R$ 67,60!\n\n' + FONE + '\n\n' + URGENCIA,
  }, { textoPuro: true });
  conferirFone(p.text || p.caption || '');
});

test('fila lote (msg/mensagemPreview): mesmo formato central do Gerador', () => {
  const base = 'Fone de Ouvido Bluetooth Inova Clip-ear com Microfone e IPX5 Roxo - R$ 67,60\nPor apenas R$ 67,60!\n' + FONE + '\n' + URGENCIA;
  const p = wa.montarPayloadOferta({
    titulo: 'Fone de Ouvido Bluetooth Inova Clip-ear com Microfone e IPX5 Roxo',
    preco: 67.6,
    precoOriginal: 169, marketplace: 'mercadolivre', itemId: 'MLB123456', fonteDe: 'hub-ml-card',
    linkAfiliado: FONE,
    imagem: 'https://http2.mlstatic.com/D_NQ_NP_fone.jpg',
    msg: base,
    mensagemPreview: base,
  }, { textoPuro: true });
  conferirFone(p.text || p.caption || '');
});

test('fila lote Shopee: titulo sem preco e Por uma vez', () => {
  const p = wa.montarPayloadOferta({
    titulo: 'Kit Panos de Copa',
    preco: 39.9,
    precoAntigo: 79.9, marketplace: 'mercadolivre', itemId: 'MLB123456', fonteDe: 'hub-ml-card',
    link: 'https://s.shopee.com.br/abc123',
    imagem: 'https://down-br.img.susercontent.com/file/panos.jpg',
    mensagemPronta: 'Kit Panos de Copa - R$ 39,90\nPor R$ 39,90!\nhttps://s.shopee.com.br/abc123\n' + URGENCIA,
  }, { textoPuro: true });
  const t = p.text || p.caption || '';
  assert.doesNotMatch(t, /Copa - R\$/);
  assert.equal((t.match(/Por \*R\$/g) || []).length, 1);
  assert.match(t, /Por \*R\$ 39,90\*/);
});
