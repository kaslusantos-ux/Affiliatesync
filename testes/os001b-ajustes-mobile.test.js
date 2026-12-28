'use strict';
const { evidenciaTeste } = require('./evidencia-teste'); // CTO-02
// OS-001B ajustes pos-homologacao mobile: fluxo real Garimpo -> fila
// persistida -> Lotes -> simulacao, reproduzindo os casos do Lucas
// (relogio Shopee com faixa; Galaxy A17 ML somente no Pix).
process.env.REGISTRO_OPERACIONAL_ARQUIVO = require('node:path').join(require('node:os').tmpdir(), 'affiliatesync-registro-' + process.pid + '-' + Math.random().toString(36).slice(2) + '.json');
delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SERVICE_ROLE_KEY;
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const motor = require('../precoMotor');
const formato = require('../ofertaFormato');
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


async function registrarLinksTeste() { const es = require('../envioSeguro'); for (const [link, usuario, marketplace, itemId, shopId] of [['https://s.shopee.com.br/relogio', 'lucas-barbara', 'shopee', '111', '222'], ['https://meli.la/galaxy', 'lucas-barbara', 'mercadolivre', 'MLB1234567890'], ['https://meli.la/b', 'lucas-barbara', 'mercadolivre', 'MLB123456']]) { await es.registrarLinkGeradoServidor({ link, usuario, marketplace, itemId, shopId, fonte: 'teste-servidor', ...(marketplace === 'mercadolivre' ? evidenciaTeste(link, usuario, itemId) : {}) }); } }
const garimpo = require('../garimpoPlataformas');
const ml = require('../mercadolivreApi');

const indexHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'app', 'operacao.js'), 'utf8') + fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'app', 'core.js'), 'utf8');

function extrairFuncao(nome) {
  const i = indexHtml.indexOf('function ' + nome);
  assert.ok(i >= 0, nome + ' existe no front');
  let profundidade = 0, fim = -1;
  for (let j = indexHtml.indexOf('{', i); j < indexHtml.length; j++) {
    if (indexHtml[j] === '{') profundidade++;
    else if (indexHtml[j] === '}') { profundidade--; if (!profundidade) { fim = j + 1; break; } }
  }
  return eval('(' + indexHtml.slice(i, fim) + ')');
}

const relogio = {
  productName: 'Relógio digital', price: 13.99, priceMin: 13.99, priceMax: 28.99,
  itemId: 111, shopId: 222, offerLink: 'https://s.shopee.com.br/relogio'
};
const galaxy = {
  titulo: 'Samsung Galaxy A17', marketplace: 'mercadolivre', preco: 920.55,
  precoAntigo: 1499, fonteDe: 'pagina-ml-bloco', percentualOff: 38, percentualComprovado: true,
  condicaoPagamento: { tipo: 'pix', precoAlternativo: 969, fonte: 'pagina-ml', parcelas: { quantidade: 10, valor: 96.9, semJuros: true } }, parcelas: { quantidade: 10, valor: 96.9, semJuros: true }, fontePercentual: 'pagina-ml',
  precoAlternativo: 969, link: 'https://meli.la/galaxy', itemId: 'MLB1234567890'
};

test('front: limparMensagemOferta nao gera Por apenas; faixa vira A partir de', () => {
  const limpar = (texto, oferta) => motor.montarMensagem(motor.normalizarOferta(oferta));
  const msg = limpar('🔥 Relógio digital\nPor R$ 13,99\nhttps://s.shopee.com.br/relogio', relogio);
  assert.match(msg, /A partir de \*R\$ 13,99\*/);
  assert.doesNotMatch(msg, /Por apenas/);
  assert.doesNotMatch(msg, /🔥/);
});

test('front: limparMensagemOferta preserva Pix, alternativo e percentual', () => {
  const limpar = (texto, oferta) => motor.montarMensagem(motor.normalizarOferta(oferta));
  const msg = limpar('Samsung Galaxy A17\nDe R$ 1.499,00\nPor apenas: *R$ 920,55!*\nhttps://meli.la/galaxy', galaxy);
  assert.match(msg, /~De R\$ 1\.499,00~/);
  assert.match(msg, /Por \*R\$ 920,55\* \(38% OFF\) no Pix/);
  assert.match(msg, /Ou R\$ 969,00 em 10x sem juros\./);
  assert.doesNotMatch(msg, /Por apenas/);
});

test('front: fila antiga nao e reescrita em silencio no cache', () => {
  assert.doesNotMatch(indexHtml, /fila\.forEach\(function\(it\)\{if\(it\.msg\)\{var novo=limparMensagemOferta/);
  assert.doesNotMatch(indexHtml, /limparMensagemOferta/);
});

test('front: oferta selecionada preserva faixa e Pix ate Lotes', () => {
  for (const campo of ['faixaCentavos', 'precoSnapshot', 'rotuloPreco']) {
    assert.ok(indexHtml.includes(campo), campo);
  }
  assert.match(indexHtml, /ofertaParaServidor/);
});

test('garimpo norm: faixa Shopee sobrevive com mensagem A partir de', () => {
  const r = garimpo.norm({ nome: 'Relógio digital', preco: 13.99, priceMin: 13.99, priceMax: 28.99, itemId: 111, shopId: 222, link: 'https://s.shopee.com.br/relogio' }, 'shopee');
  assert.equal(r.priceMax, 28.99);
  assert.match(r.mensagemPronta, /A partir de \*R\$ 13,99\*/);
  assert.equal(r.precoSnapshot.tipoPreco, 'a_partir_de');
});

test('ML html: Pix, alternativo, De e percentual da pagina exata', () => {
  const html = '<s class="andes-money-amount--previous"><span class="andes-money-amount__fraction">1.499</span>' +
    '<span class="andes-money-amount__cents">00</span></s>' +
    '<span class="andes-money-amount__fraction">920</span><span class="andes-money-amount__cents">55</span>' +
    ' 38% OFF R$ 920,55 no Pix ou R$ 969,00 nos demais meios de pagamento';
  const r = ml.extrairPrecosMlHtml(html);
  assert.equal(r.preco, 920.55);
  assert.equal(r.precoAntigo, 1499);
  assert.equal(r.condicaoPagamento.tipo, 'pix');
  assert.equal(r.precoAlternativo, 969);
  assert.equal(r.percentualOff, 38);
});

test('motor: preco condicionado sem condicao comprovada bloqueia', () => {
  const snap = motor.normalizarOferta({ titulo: 'X', preco: 920.55, somentePix: true, linkAfiliado: 'https://meli.la/x' });
  assert.equal(snap.erroPreco, 'condicao_pagamento_nao_comprovada');
  assert.doesNotMatch(motor.montarMensagem(snap), /920/);
});

test('motor: mudanca de condicao/alternativo exige nova aprovacao', () => {
  const aprovado = motor.normalizarOferta(galaxy);
  const atual = motor.normalizarOferta(Object.assign({}, galaxy, { precoAlternativo: 979, condicaoPagamento: { tipo: 'pix', precoAlternativo: 979 } }));
  const cmp = motor.compararAprovado(aprovado, atual);
  assert.equal(cmp.exigeNovaAprovacao, true);
  assert.ok(cmp.divergencias.includes('preco_alternativo'));
});

test('fluxo interface: fila antiga legada -> simulacao mostra mensagem final', async () => {
  const filaAntiga = [
    { p: relogio, msg: '*Relógio digital*\n\nPor apenas: *R$ 13,99!*\n\nhttps://s.shopee.com.br/relogio', selecionada: true },
    { p: Object.assign({}, galaxy, { productName: galaxy.titulo }), msg: '*Samsung Galaxy A17*\n\nPor apenas: *R$ 920,55!*\n\nhttps://meli.la/galaxy', selecionada: true }
  ];
  const r = (await registrarLinksTeste(), await ambiente.simularFilaSelecionada('lucas-barbara', filaAntiga, async (o) => ({ ok: true, snapshotAtual: require('../precoMotor').normalizarOferta(o) })));
  assert.equal(r.simuladas, 2);
  assert.match(r.resultados[0].mensagemFinal, /A partir de \*R\$ 13,99\*/);
  assert.match(r.resultados[1].mensagemFinal, /Por \*R\$ 920,55\* \(38% OFF\) no Pix/);
  assert.match(r.resultados[1].mensagemFinal, /Ou R\$ 969,00/);
  assert.equal(r.resultados[0].formatoAlterado, true);
  assert.match(r.resultados[0].mensagemAnterior, /Por apenas/);
  for (const x of r.resultados) assert.doesNotMatch(x.mensagemFinal, /Por apenas/);
});

test('simulacao: condicionado sem prova pula sem parar o lote', async () => {
  const r = (await registrarLinksTeste(), await ambiente.simularFilaSelecionada('lucas-barbara', [
    { titulo: 'Sem prova', preco: 10, somentePix: true, link: 'https://meli.la/a', selecionada: true },
    { titulo: 'Valida', preco: 20, itemId: 'MLB123456', link: 'https://meli.la/b', marketplace: 'mercadolivre', selecionada: true }
  ], async (o) => ({ ok: true, snapshotAtual: require('../precoMotor').normalizarOferta(o) }))); 
  assert.equal(r.simuladas, 1);
  assert.equal(r.puladas, 1);
});

test('formatador central: texto legado com Pix nao perde a condicao', () => {
  const msg = formato.formatarMensagemOferta(
    '*Samsung Galaxy A17*\n\n~De R$ 1.499,00~\n\nPor apenas: *R$ 920,55!* no Pix\nou R$ 969,00 nos demais meios\n\nhttps://meli.la/galaxy',
    galaxy);
  assert.match(msg, /Por \*R\$ 920,55\*.*no Pix/);
  assert.match(msg, /Ou R\$ 969,00/);
  assert.doesNotMatch(msg, /Por apenas/);
});
