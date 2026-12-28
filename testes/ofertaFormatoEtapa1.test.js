'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { formatarMensagemOferta, aplicarFormatoPayload, formatoAtivo } = require('../ofertaFormato');
const SHOPEE = 'https://s.shopee.com.br/exemplo';
const ML = 'https://mercadolivre.com.br/exemplo';
test('Shopee cupom/Pix so no texto livre nao sao prova: removidos', () => {
  const r = formatarMensagemOferta('Air Fryer Mondial\nDe R$ 499,90\nPor R$ 299,90\n' + SHOPEE + '\n🎟️ Use o cupom CASA10\n💳 Pix ou 3x sem juros\nCorre, acaba rápido!');
  assert.doesNotMatch(r, /CASA10/);
  assert.doesNotMatch(r, /Pix ou 3x/);
  assert.doesNotMatch(r, /#publicidade/);
  assert.ok(r.includes(SHOPEE));
  assert.match(r, /\*Air Fryer Mondial\*\n\nPor \*R\$ 299,90\*\n\nhttps:/); assert.doesNotMatch(r, /De R\$/); // Shopee sem prova de De: so Por (OS-001B)
});
test('ML sem cupom nao inventa cupom e mantem link original', () => {
  const r = formatarMensagemOferta('Fone Bluetooth\nPor R$ 129,90\n' + ML);
  assert.doesNotMatch(r, /cupom/i);
  assert.ok(r.includes(ML));
  assert.doesNotMatch(r, /#publicidade/);
});
test('sem link original nao inventa link nem intermediaria', () => {
  const r = formatarMensagemOferta('Produto sem link\nPor R$ 10,00\n🎟️ Cupom TESTE');
  assert.doesNotMatch(r, /https?:\/\//);
  assert.doesNotMatch(r, /Cupom TESTE/); // cupom sem vinculo nao e prova
});
test('original igual ao formatado e idempotente', () => {
  const uma = formatarMensagemOferta('Produto\nPor R$ 10,00\n' + ML);
  assert.equal(formatarMensagemOferta(uma), uma);
  assert.equal((uma.match(/#publicidade/g) || []).length, 0);
});
test('editado a mao: cupom/Pix sem prova removidos, sem duplicar aviso', () => {
  const r = formatarMensagemOferta('Produto editado pelo Lucas\nPor R$ 10,00\n' + SHOPEE + '\n🎟️ Cupom MANUAL\n💳 Boleto ou Pix\n⚠️ Link de afiliado — #publicidade. Preço e estoque podem mudar; confira no site.');
  assert.match(r, /editado pelo Lucas/);
  assert.doesNotMatch(r, /Cupom MANUAL/);
  assert.doesNotMatch(r, /Boleto ou Pix/);
  assert.equal((r.match(/#publicidade/g) || []).length, 0);
});
test('payload texto com preview usa link original sem intermediaria', () => {
  const r = aplicarFormatoPayload({ text: 'Produto\nPor R$ 10,00\nhttps://affiliatesync.onrender.com/oferta/abc', linkPreview: { matchedText: 'https://affiliatesync.onrender.com/oferta/abc', canonicalUrl: 'https://affiliatesync.onrender.com/oferta/abc', title: 'Produto' } }, { link: ML });
  assert.equal(r.linkPreview.matchedText, ML);
  assert.equal(r.linkPreview.canonicalUrl, ML);
  assert.ok(r.text.includes(ML));
  assert.doesNotMatch(r.text, /\/oferta\//);
});
test('chave de reversao', () => {
  assert.equal(formatoAtivo({}), true);
  assert.equal(formatoAtivo({ OFERTA_FORMATO_V2: 'off' }), false);
});
test('rota lote mensagemPronta formato antigo vira V2', () => {
  const { aplicarFormatoOferta } = require('../ofertaFormato');
  const o = aplicarFormatoOferta({ mensagemPronta: '🔥 Fone Bluetooth M10\nLoja Oficial: Shopee\n💰 Por apenas R$ 19,99\n' + SHOPEE + '\nEsta oferta pode acabar a qualquer momento.', link: SHOPEE });
  assert.doesNotMatch(o.mensagemPronta, /🔥|Loja Oficial|Por apenas/);
  assert.match(o.mensagemPronta, /\*Fone Bluetooth M10\*\n\nPor \*R\$ 19,99\*\n\nhttps:/);
  assert.doesNotMatch(o.mensagemPronta, /#publicidade/);
});
