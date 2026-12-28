'use strict';
// OS-001B fontes de precos e links (CTO 26/12): fixture real sanitizada
// do Galaxy A17 (blocos separados, como na pagina), De ausente vs
// alterado, Pix/parcelas/percentual oficial, link Shopee aprovado
// conservado e isolamento entre contas.
process.env.REGISTRO_OPERACIONAL_ARQUIVO = require('node:path').join(require('node:os').tmpdir(), 'affiliatesync-registro-fontes-' + process.pid + '.json');
delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SERVICE_ROLE_KEY;
const test = require('node:test');
const assert = require('node:assert/strict');
const motor = require('../precoMotor');
const ambiente = require('../ambienteHomologacao');
// Saneamento: simulacao exige aprovacao explicita; testes aprovam antes.
const __simOrig = ambiente.simularFilaSelecionada;
ambiente.simularFilaSelecionada = async (u, fila, verificar, op) => {
  for (const it of (Array.isArray(fila) ? fila : [])) {
    if (!it || it.selecionada !== true) continue;
    const p = it.p || it.oferta || it;
    if (p.simuladaHomologacao || it.simuladaHomologacao || p.aprovacaoId) continue;
    try {
      const ap = await require('../envioSeguro').registrarAprovacaoServidor(Object.assign({}, p, { _usuario: u }), u);
      Object.assign(p, ap); it.precoSnapshot = ap.precoSnapshot;
      it.mensagemAprovada = ap.mensagemAprovada; it.aprovacaoId = ap.aprovacaoId;
    } catch (e) { /* sem aprovacao: simulacao deve pular */ }
  }
  return __simOrig(u, fila, verificar, op);
};

const ml = require('../mercadolivreApi');
const whatsappAuto = require('../whatsappAuto');

// Fixture sanitizada: estrutura de blocos da pagina ML (ui-pdp-price),
// sem cookie, sem dados pessoais, sem recomendacoes com preco.
const galaxyHtml = `
<div class="ui-pdp-price">
  <div class="ui-pdp-price__second-line">
    <span class="andes-money-amount andes-money-amount--previous andes-money-amount--cents-comma">
      <span class="andes-money-amount__currency-symbol">R$</span>
      <span class="andes-money-amount__fraction">1.499</span>
      <span class="andes-money-amount__cents">00</span>
    </span>
    <span class="andes-money-amount andes-money-amount--cents-comma">
      <span class="andes-money-amount__currency-symbol">R$</span>
      <span class="andes-money-amount__fraction">920</span>
      <span class="andes-money-amount__cents">55</span>
    </span>
    <span class="ui-pdp-price__discount">38% OFF</span>
  </div>
  <p class="ui-pdp-price__subtitles"><span>no Pix</span></p>
  <p class="ui-pdp-price__subtitles"><span>ou R$ 969,00</span></p>
  <p class="ui-pdp-price__subtitles"><span>em 10x de R$ 96,90 sem juros</span></p>
</div>
<div class="ui-pdp-recommendations"><span>R$ 111,11 no Pix</span><span>50% OFF</span></div>`;

test('fixture Galaxy: Pix, alternativo, parcelas e % oficial por blocos', () => {
  const d = ml.extrairPrecosMlHtml(galaxyHtml);
  assert.equal(d.preco, 920.55);
  assert.equal(d.precoAntigo, 1499);
  assert.equal(d.fonteDe, 'pagina-ml-bloco');
  assert.equal(d.condicaoPagamento.tipo, 'pix');
  assert.equal(d.precoAlternativo, 969);
  assert.deepEqual(d.parcelas, { quantidade: 10, valor: 96.9, semJuros: true });
  assert.equal(d.percentualOff, 38);
});

test('enriquecimento antes da aprovacao grava snapshot completo', async () => {
  const oferta = { titulo: 'Celular Samsung Galaxy A17, 128GB, 4GB RAM - Preto', preco: 920.55, precoAntigo: 1499, fonteDe: 'pagina-ml-bloco', linkAfiliado: 'https://meli.la/galaxy', itemId: 'MLB1234567890' };
  const fetchFn = async () => ({ url: 'https://www.mercadolivre.com.br/galaxy/p/MLB1234567890', text: async () => galaxyHtml });
  const e = await ml.enriquecerOfertaMl(oferta, {}, fetchFn);
  assert.equal(e.fontePreco, 'pagina-ml');
  assert.ok(e.consultadoEm);
  const snap = motor.normalizarOferta(e);
  assert.equal(snap.erroPreco, null);
  assert.equal(motor.montarMensagem(snap),
    '*Celular Samsung Galaxy A17, 128GB, 4GB RAM - Preto*\n\n~De R$ 1.499,00~\n\nPor *R$ 920,55* (38% OFF) no Pix\n\nOu R$ 969,00 em 10x sem juros.\n\nhttps://meli.la/galaxy\n\n_Esta oferta pode acabar a qualquer momento!_');
});

test('sem leitura da pagina, preco nao e apresentado como incondicional', () => {
  const snap = motor.normalizarOferta({ marketplace: 'mercadolivre', titulo: 'X', preco: 920.55, condicaoIndeterminada: true, link: 'https://meli.la/x' });
  assert.equal(snap.erroPreco, 'condicao_pagamento_indeterminada');
});

const galaxyAprovado = () => { const o = { titulo: 'Galaxy A17', marketplace: 'mercadolivre', preco: 920.55, precoAntigo: 1499, fonteDe: 'pagina-ml-bloco', linkAfiliado: 'https://meli.la/galaxy', itemId: 'MLB1234567890',
  condicaoPagamento: { tipo: 'pix', fonte: 'pagina-ml', precoAlternativo: 969, parcelas: { quantidade: 10, valor: 96.9, semJuros: true } }, precoAlternativo: 969 };
  o.precoSnapshot = motor.normalizarOferta(o); o.mensagemAprovada = motor.montarMensagem(o.precoSnapshot); return o; };

test('De ausente na reconfirmacao: de_nao_reconfirmado + nova versao so Por', async () => {
  const buscar = async () => ({ titulo: 'Galaxy A17', preco: 920.55, precoAntigo: null, itemId: 'MLB1234567890', condicaoPagamento: { tipo: 'pix', fonte: 'pagina-ml', precoAlternativo: 969, parcelas: { quantidade: 10, valor: 96.9, semJuros: true } }, precoAlternativo: 969 });
  await assert.rejects(whatsappAuto.__reconfirmarMlParaTeste(galaxyAprovado(), buscar, 'lucas-barbara'),
    (e) => e.codigo === 'de_nao_reconfirmado' && e.novaVersaoSomentePor.preco === 920.55);
});

test('De lido diferente: de_alterado; preco diferente: preco_alterado', async () => {
  const base = { titulo: 'Galaxy A17', preco: 920.55, itemId: 'MLB1234567890', fonteDe: 'pagina-ml-bloco', condicaoPagamento: { tipo: 'pix', fonte: 'pagina-ml', precoAlternativo: 969, parcelas: { quantidade: 10, valor: 96.9, semJuros: true } }, precoAlternativo: 969 };
  await assert.rejects(whatsappAuto.__reconfirmarMlParaTeste(galaxyAprovado(), async () => ({ ...base, precoAntigo: 969 }), 'u'),
    (e) => e.codigo === 'de_alterado');
  await assert.rejects(whatsappAuto.__reconfirmarMlParaTeste(galaxyAprovado(), async () => ({ ...base, preco: 900, precoAntigo: 1499 }), 'u'),
    (e) => e.codigo === 'preco_alterado');
  await assert.rejects(whatsappAuto.__reconfirmarMlParaTeste(galaxyAprovado(), async () => ({ preco: 0 }), 'u'),
    (e) => e.codigo === 'preco_nao_encontrado');
  await assert.rejects(whatsappAuto.__reconfirmarMlParaTeste(galaxyAprovado(), async () => ({ ...base, precoAntigo: 1499, itemId: 'MLB9999999999' }), 'u'),
    (e) => e.codigo === 'identidade_divergente');
  await assert.rejects(whatsappAuto.__reconfirmarMlParaTeste(galaxyAprovado(), async () => ({ ...base, precoAntigo: 1499, condicaoPagamento: null }), 'u'),
    (e) => e.codigo === 'condicao_nao_reconfirmada');
});

test('link curto Shopee aprovado vence offerLink longo', () => {
  const snap = motor.normalizarOferta({ marketplace: 'shopee', titulo: 'Relógio', preco: 13.99,
    link: 'https://s.shopee.com.br/CURTO', offerLink: 'https://shopee.com.br/product/1/2' });
  assert.equal(snap.linkAfiliado, 'https://s.shopee.com.br/CURTO');
});

test('simulacao Shopee sem link curto da conta bloqueia; com link curto passa', async () => {
  const verificar = async (o) => ({ ok: true, snapshotAtual: require('../precoMotor').normalizarOferta(o) });
  await require('../envioSeguro').registrarLinkGeradoServidor({ link: 'https://s.shopee.com.br/CURTO', usuario: 'lucas-barbara', marketplace: 'shopee', itemId: '1', shopId: '2', fonte: 'teste-servidor' });
  const semCurto = [{ p: { titulo: 'Relógio', preco: 13.99, marketplace: 'shopee', itemId: 1, shopId: 2, offerLink: 'https://shopee.com.br/product/2/1', link: 'https://shopee.com.br/product/2/1' }, msg: '*Relógio*\n\nPor *R$ 13,99*\n\nhttps://shopee.com.br/product/2/1', selecionada: true }];
  const r1 = await ambiente.simularFilaSelecionada('lucas-barbara', semCurto, verificar);
  assert.equal(r1.simuladas, 0);
  assert.equal(r1.resultados[0].codigo, 'link_afiliado_nao_comprovado');
  const comCurto = [{ p: { titulo: 'Relógio', preco: 13.99, marketplace: 'shopee', itemId: 1, shopId: 2, link: 'https://s.shopee.com.br/CURTO', offerLink: 'https://shopee.com.br/product/2/1' }, msg: '*Relógio*\n\nPor *R$ 13,99*\n\nhttps://s.shopee.com.br/CURTO', selecionada: true }];
  const r2 = await ambiente.simularFilaSelecionada('lucas-barbara', comCurto, verificar);
  assert.equal(r2.simuladas, 1);
  assert.equal(r2.resultados[0].linkFinal, 'https://s.shopee.com.br/CURTO');
  assert.equal(r2.resultados[0].linkAprovado, 'https://s.shopee.com.br/CURTO');
});

test('isolamento: credenciais Shopee sem usuario nao caem em outra conta', async () => {
  const fs = require('node:fs'); const path = require('node:path');
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.ok(!/oferta\._usuario \|\| oferta\.usuario\) \|\| 'lucas-barbara'/.test(server));
  assert.ok(server.includes("e.codigo = 'SEM_USUARIO'"));
});
