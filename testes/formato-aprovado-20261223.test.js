'use strict';
// Padrao aprovado por Lucas em 2026-12-23, atualizado pela OS-001B
// (CTO 2026-12-26): Por em negrito, percentual OFF comprovado.
const test = require('node:test');
const assert = require('node:assert/strict');
const fmt = require('../ofertaFormato');
const wa = require('../whatsappAuto');
const prev = require('../ofertaPreview');

function assertPadrao(texto, titulo, por, link, urgencia) {
  assert.equal(typeof texto, 'string');
  const linhas = texto.split('\n');
  assert.equal(linhas[0], '*' + titulo + '*', 'titulo em negrito');
  assert.ok(texto.includes('*' + titulo + '*\n\n'), 'titulo separado por linha em branco');
  assert.ok(linhas.includes(por), 'linha Por exata: ' + por);
  assert.ok(linhas.includes(link), 'link original visivel, sem intermediaria no texto');
  assert.equal(linhas[linhas.length - 1], '_' + urgencia + '_', 'urgencia em italico, sem negrito');
  assert.equal((texto.match(/\*/g) || []).length, 4, 'negrito no titulo e no Por (OS-001B)');
  assert.doesNotMatch(texto, /Descontinhos da Babi|#publicidade|Link de afiliado|Por apenas/);
}

const shopee = {
  titulo: 'Kit 10 Panos de Copa de Microfibra',
  preco: 39.9,
  link: 'https://s.shopee.com.br/abc123',
  imagem: 'https://down-br.img.susercontent.com/file/br-11134207-abc',
  texto: 'Kit 10 Panos de Copa de Microfibra\nLoja Oficial: Shopee\nPor apenas R$ 39,90\nCupom: PANO10\nhttps://s.shopee.com.br/abc123\nEsta oferta pode acabar a qualquer momento!',
};
const ml = {
  titulo: 'Fone Bluetooth TWS',
  preco: 183.76,
  link: 'https://meli.la/abc123',
  imagem: 'https://http2.mlstatic.com/D_NQ_NP_2X_123-MLB123-F.jpg',
  texto: 'Fone Bluetooth TWS\nMercado Livre\nPor apenas R$ 183,76\nhttps://meli.la/abc123\nEsta oferta pode acabar a qualquer momento!',
};

test('formato aprovado Shopee: formatador central preserva cupom', () => {
  const t = fmt.formatarMensagemOferta(shopee.texto, { marketplace: 'shopee', _usuario: 'lucas-barbara', cupom: 'PANO10', cupomInfo: { codigo: 'PANO10', marketplace: 'shopee', usuario: 'lucas-barbara', validade: '2099-12-31' } });
  assertPadrao(t, shopee.titulo, 'Por *R$ 39,90*', shopee.link, 'Esta oferta pode acabar a qualquer momento!');
  assert.ok(t.includes('Cupom: PANO10'));
});

test('formato aprovado ML: formatador central sem inventar cupom', () => {
  const t = fmt.formatarMensagemOferta(ml.texto);
  assertPadrao(t, ml.titulo, 'Por *R$ 183,76*', ml.link, 'Esta oferta pode acabar a qualquer momento!');
  assert.doesNotMatch(t, /Cupom:/i);
});

test('formato aprovado rota lote: mensagemPronta Shopee e ML', () => {
  for (const o of [shopee, ml]) {
    const r = fmt.aplicarFormatoOferta({ mensagemPronta: o.texto, link: o.link });
    assertPadrao(r.mensagemPronta, o.titulo, o === shopee ? 'Por *R$ 39,90*' : 'Por *R$ 183,76*', o.link, 'Esta oferta pode acabar a qualquer momento!');
  }
});

test('formato aprovado rota gerador/preview: gerarTextoOferta Shopee e ML', () => {
  for (const o of [shopee, ml]) {
    const r = prev.gerarTextoOferta(o);
    const t = typeof r === 'string' ? r : (r.texto || r.mensagem || r.caption);
    assertPadrao(t, o.titulo, o === shopee ? 'Por *R$ 39,90*' : 'Por *R$ 183,76*', o.link, 'Esta oferta pode acabar a qualquer momento!');
  }
});

test('formato aprovado rota payload: montarPayloadOferta Shopee e ML', () => {
  for (const o of [shopee, ml]) {
    const p = wa.montarPayloadOferta(o);
    assertPadrao(p.text || p.caption, o.titulo, o === shopee ? 'Por *R$ 39,90*' : 'Por *R$ 183,76*', o.link, 'Esta oferta pode acabar a qualquer momento!');
  }
});

test('formato aprovado preview: so Toque para abrir, descricao vazia', () => {
  for (const rota of ['lote', 'gerador-rapido', 'garimpo', 'manual']) {
    const r = wa.aplicarPreviewCompartilhado(shopee, rota);
    if (r && r.payload) {
      assertPadrao(r.payload.text || r.payload.caption, shopee.titulo, 'Por *R$ 39,90*', shopee.link, 'Esta oferta pode acabar a qualquer momento!');
      const lp = r.payload.linkPreview || r.payload.linkPreviewInfo;
      if (lp) { assert.equal(lp.title, 'Toque para abrir'); assert.equal(lp.description || '', ''); }
    }
    if (r && 'titulo' in r) assert.equal(r.titulo, 'Toque para abrir');
    if (r && 'descricao' in r) assert.equal(r.descricao || '', '');
  }
});
