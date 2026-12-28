'use strict';
/* Reteste operacional 5f517bd (28/12 noite, homologacao):
   (1) aprovacao OK -> simulacao timeout45 -> identidade_nao_confirmada
       rebaixava aprovacao comprovada. Ausencia de evidencia e
       transitorio: pula a simulacao, preserva aprovacao, repetivel.
       Divergencia comprovada continua rebaixando.
   (2) links ML colados 0/4 titularidade/preco, >30-60s; keyword
       createLink funciona. Primario (permalink) individual primeiro,
       equivalentes num lote so; reconfirmacao sem repetir createLink
       (titularidade duravel) e fallback Hub+pagina em paralelo.
   (3) Shopee Bolsa Luxor: nome completo 0/indisponivel, generico
       trazia outro produto (A partir 23,99 sem De/%). Keywords
       preservam marca/loja; relevancia exige maioria dos tokens;
       preco sem inventar De/faixa. Mocks, sem rede/segredo/disparo. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const fila = require('../filaUsuario');
const rel = require('../garimpoRelevancia');
const garimpo = require('../garimpoPlataformas');
const raiz = path.join(__dirname, '..');
const ler = (f) => fs.readFileSync(path.join(raiz, f), 'utf8');

function itemAprovado() {
  const p = { titulo: 'Produto ML', marketplace: 'mercadolivre',
    aprovacaoId: 'apr-noite-1', mensagemAprovada: 'msg aprovada',
    precoSnapshot: { linkAfiliado: 'https://meli.la/Noite1',
      precoCentavos: 2299 } };
  return { aprovacaoId: 'apr-noite-1', estado: 'aprovada',
    etapaOferta: 'aprovada', mensagemAprovada: 'msg aprovada',
    precoSnapshot: p.precoSnapshot, p, oferta: p };
}

test('transitorio nao rebaixa aprovacao; divergente rebaixa', () => {
  for (const codigo of ['identidade_nao_confirmada',
    'reconfirmacao_sem_evidencia', 'preco_nao_encontrado',
    'produto_exato_nao_recuperado_hub',
    'reconfirmacao_timeout_simulacao']) {
    const r = fila.rebaixarAprovacoesReconfirmacao([itemAprovado()],
      [{ aprovacaoId: 'apr-noite-1', codigo, exigeNovaAprovacao: true,
         transitorio: true }]);
    assert.deepEqual(r.rebaixadas, [], codigo);
    assert.equal(r.fila[0].aprovacaoId, 'apr-noite-1', codigo);
    assert.equal(r.fila[0].mensagemAprovada, 'msg aprovada', codigo);
  }
  const div = fila.rebaixarAprovacoesReconfirmacao([itemAprovado()],
    [{ aprovacaoId: 'apr-noite-1', codigo: 'identidade_divergente',
       exigeNovaAprovacao: true }]);
  assert.deepEqual(div.rebaixadas, ['apr-noite-1']);
  assert.equal(div.fila[0].aprovacaoId, undefined);
});

test('ambiente classifica identidade nao confirmada como transitorio', () => {
  const amb = ler('ambienteHomologacao.js');
  assert.match(amb, /'identidade_nao_confirmada','reconfirmacao_sem_evidencia','preco_nao_encontrado','produto_exato_nao_recuperado_hub'/);
  assert.match(amb, /transitorio: Boolean\(preparadas\.get\(r\.id\)/);
});

test('reconfirmacao ML nao repete createLink e fallback e paralelo', () => {
  const wa = ler('whatsappAuto.js');
  assert.match(wa, /semCriarLinks:true/);
  assert.match(wa, /async function recuperarFallbackExato/);
  assert.match(wa, /Promise\.allSettled\(\[\s*reconfirmarHubExato/);
  assert.match(wa, /__titularidadeDuravelInterna:true/);
});

test('Shopee keywords preservam Luxor; generico de outra loja fora', () => {
  const k = rel.keywordsProgressivas(
    'Bolsa Térmica de Grande Capacidade Luxor Comercial');
  assert.ok(k.length >= 3 && k.length <= 4);
  assert.ok(k.every((x) => /luxor/.test(x)), k.join(' | '));
  assert.equal(k[k.length - 1], 'bolsa termica luxor');
  const itens = rel.filtrarERanquear([
    { productName: 'Bolsa Termica Grande', shopName: 'Outra Loja', sales: 999 },
    { productName: 'Bolsa Térmica de Grande Capacidade',
      shopName: 'Luxor Comercial', sales: 1 }
  ], 'Bolsa Térmica de Grande Capacidade Luxor Comercial', 20);
  assert.deepEqual(itens.map((i) => i.shopName), ['Luxor Comercial']);
});

test('Shopee preco: faixa 23,99 sem De inventado; Luxor exato De75/Por22,99/69', () => {
  const faixa = garimpo.norm({ productName: 'Bolsa Termica',
    priceMin: 23.99, priceMax: 75, priceDiscountRate: 69,
    itemId: 1, shopId: 2, shopName: 'Outra',
    offerLink: 'https://s.shopee.com.br/x',
    imageUrl: 'https://i/x.jpg' }, 'shopee');
  assert.equal(faixa.rotuloPreco, 'A partir de R$ 23,99');
  assert.equal(faixa.rotuloDe, null);
  const luxor = garimpo.norm({ productName: 'Bolsa Térmica de Grande Capacidade',
    price: 22.99, priceMin: 22.99, priceMax: 75, priceDiscountRate: 69,
    itemId: 111, shopId: 222, shopName: 'Luxor Comercial',
    offerLink: 'https://s.shopee.com.br/bolsa-luxor',
    imageUrl: 'https://i/x.jpg' }, 'shopee');
  assert.equal(luxor.rotuloDe, 'De R$ 75,00');
  assert.equal(luxor.rotuloPreco, 'Por R$ 22,99 (69% OFF)');
});
