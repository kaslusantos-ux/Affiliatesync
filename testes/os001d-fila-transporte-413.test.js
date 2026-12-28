'use strict';
// Frente C / HTTP 413: compactacao de transporte da fila (PUT
// /api/whatsapp-auto/fila) sem aumentar o limite de 512kb do
// servidor. Cliente omite so duplicacao exata item<->p; servidor
// reidrata o listado em transporteCompacto antes de
// enriquecimento/saneamento; forma persistida identica e
// divergencia nunca descartada.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const garimpo = require('../garimpoPlataformas');
const transporte = require('../filaTransporte');

const LIMITE = 512 * 1024;

function carregarCliente() {
  const codigo = fs.readFileSync(
    path.join(__dirname, '..', 'public', 'js', 'fila-usuario.js'), 'utf8');
  const sandbox = {
    console, setTimeout, clearTimeout, setInterval: () => 0,
    document: { hidden: false },
    fetch: async () => ({ ok: true, status: 200,
      json: async () => ({ usuario: 'lucas-barbara', fila: [],
        atualizadoEm: '2026-12-28T08:00:00Z' }) })
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(codigo, sandbox);
  return sandbox.FilaUsuario;
}

// Fixture realista: mesma construcao da medicao CTO (garimpo.norm
// Shopee/ML) + forma da fila apos aprovacao (operacao.js:
// item.oferta = item.p e campos de aprovacao repetidos no item).
function itemShopee(i) {
  return garimpo.norm({ productName:
    'Produto Shopee Exemplo Numero ' + i + ' Com Nome Longo Para Teste De Payload',
    shopName: 'Loja Exemplo ' + i, itemId: 100000 + i, shopId: 200000 + i,
    imageUrl: 'https://cf.shopee.com.br/file/exemplo-' + i + '.jpg',
    offerLink: 'https://s.shopee.com.br/Exemplo' + i,
    productLink: 'https://shopee.com.br/product/200000/' + (100000 + i),
    price: 59.9, priceMin: 59.9, priceMax: 99.9, priceDiscountRate: 40,
    sales: 1234, ratingStar: 4.8 }, 'shopee');
}
function itemMl(i) {
  return garimpo.norm({ titulo:
    'Produto Mercado Livre Exemplo Numero ' + i + ' Com Nome Longo Para Teste',
    preco: 977.8, precoAntigo: 1159, fonteDe: 'hub-ml-card',
    itemId: 'MLB' + (3855497000 + i), catalogoId: 'MLB' + (15458800 + i),
    imagem: 'https://http2.mlstatic.com/D_NQ_NP_exemplo-' + i + '.jpg',
    linkAfiliado: 'https://meli.la/Exemplo' + i,
    urlOriginal: 'https://produto.mercadolivre.com.br/MLB-' +
      (3855497000 + i) + '-produto-exemplo-_JM' }, 'mercadolivre');
}
function itemFilaAprovado(p, i) {
  p.aprovacaoId = 'apr-exemplo-' + i;
  p.aprovacaoVersao = 1;
  p.mensagemAprovada = p.mensagemPronta || p.mensagemProposta || '';
  return {
    p, oferta: p, titulo: p.titulo,
    msg: p.mensagemAprovada, mensagem: p.mensagemAprovada,
    estado: 'pendente', selecionada: true,
    selecionadaEm: '2026-12-28T08:00:00.000Z',
    criadaEm: '2026-12-28T08:00:00.000Z',
    aprovacaoId: p.aprovacaoId, aprovacaoVersao: p.aprovacaoVersao,
    precoSnapshot: p.precoSnapshot, mensagemAprovada: p.mensagemAprovada
  };
}
function filaRealista(n) {
  const itens = [];
  for (let i = 0; itens.length < n; i++) {
    itens.push(itemFilaAprovado(itemShopee(i), itens.length));
    if (itens.length < n) {
      itens.push(itemFilaAprovado(itemMl(i), itens.length));
    }
  }
  return itens;
}
const bytes = (corpo) => Buffer.byteLength(JSON.stringify(corpo));
const json = (valor) => JSON.parse(JSON.stringify(valor));

test('413: payload PUT fila 30/60 antes excede em 60, depois cabe no limite intacto', () => {
  const cliente = carregarCliente();
  for (const n of [30, 60]) {
    const fila = filaRealista(n);
    const antes = bytes({ fila, baseAtualizadoEm: null });
    const depois = bytes({
      fila: cliente.compactarFilaTransporte(fila), baseAtualizadoEm: null });
    console.log('PUT fila ' + n + ': antes ' + antes + ' bytes (' +
      (antes / 1024).toFixed(1) + ' KiB), depois ' + depois + ' bytes (' +
      (depois / 1024).toFixed(1) + ' KiB), limite ' + LIMITE);
    assert.ok(depois < antes * 0.6, 'compactacao corta a duplicacao');
    assert.ok(depois < LIMITE, n + ' itens cabem em 512 KiB');
    if (n === 60) assert.ok(antes > LIMITE, 'reproduz o 413 original');
  }
  // enviar-lote nao duplica p/oferta (uma copia por oferta): medir 60.
  const ofertas = filaRealista(60).map((item) => Object.assign({}, item.p, {
    titulo: item.p.titulo, aprovacaoId: item.aprovacaoId,
    aprovacaoVersao: item.aprovacaoVersao,
    precoSnapshot: item.precoSnapshot,
    mensagemAprovada: item.mensagemAprovada,
    estado: item.estado, selecionada: true
  }));
  const lote = bytes({ ofertas, destinoJid: 'exemplo@g.us',
    simulacao: false });
  console.log('POST enviar-lote 60: ' + lote + ' bytes (' +
    (lote / 1024).toFixed(1) + ' KiB)');
  assert.ok(lote < LIMITE);
});

test('round-trip integral: compactar -> fio JSON -> reidratar = original', () => {
  const cliente = carregarCliente();
  const fila = filaRealista(60);
  const original = json(fila);
  const fio = json({ fila: cliente.compactarFilaTransporte(fila) });
  assert.ok(fio.fila.every((item) =>
    Array.isArray(item.transporteCompacto) && !('oferta' in item)));
  const reidratada = transporte.reidratarFilaTransporte(fio.fila);
  assert.deepEqual(reidratada, original);
  // Aprovacao preservada integralmente em cada item.
  reidratada.forEach((item, i) => {
    assert.equal(item.aprovacaoId, original[i].aprovacaoId);
    assert.equal(item.mensagemAprovada, original[i].mensagemAprovada);
    assert.deepEqual(item.precoSnapshot, original[i].precoSnapshot);
    assert.equal(item.msg, original[i].msg);
    // oferta volta como copia separada de p, como no payload antigo.
    assert.notEqual(item.oferta, item.p);
    assert.deepEqual(item.oferta, item.p);
  });
  reidratada[0].p.titulo = 'mutado depois';
  assert.notEqual(reidratada[0].oferta.titulo, 'mutado depois');
  // Cliente nao muta a fila da tela ao compactar.
  assert.equal(fila[0].oferta, fila[0].p);
  assert.ok(!('transporteCompacto' in fila[0]));
});

test('divergencia nunca descartada: campo diferente segue inteiro', () => {
  const cliente = carregarCliente();
  const item = itemFilaAprovado(itemShopee(7), 7);
  item.msg = 'mensagem editada a mao, diferente da aprovada';
  item.titulo = 'Titulo divergente do item';
  item.oferta = Object.assign({}, item.p, { preco: 1.23 });
  item.precoSnapshot = Object.assign({}, item.p.precoSnapshot,
    { precoCentavos: 123 });
  const original = json([item]);
  const fio = json(cliente.compactarFilaTransporte([item]));
  // Divergentes presentes no fio; iguais omitidos e listados.
  assert.equal(fio[0].msg, item.msg);
  assert.equal(fio[0].titulo, item.titulo);
  assert.equal(fio[0].oferta.preco, 1.23);
  assert.equal(fio[0].precoSnapshot.precoCentavos, 123);
  assert.ok(!('mensagem' in fio[0]) && !('aprovacaoId' in fio[0]));
  assert.deepEqual(transporte.reidratarFilaTransporte(fio), original);
});

test('legado e marcador invalido: servidor nao inventa nem sobrescreve', () => {
  const legado = { p: { titulo: 'A' }, estado: 'pendente' };
  assert.deepEqual(transporte.reidratarItemTransporte(json(legado)), legado);
  const desconhecido = { p: { titulo: 'A' },
    transporteCompacto: ['campoInventado'] };
  assert.deepEqual(transporte.reidratarItemTransporte(json(desconhecido)),
    desconhecido);
  const semP = { transporteCompacto: ['oferta'] };
  assert.deepEqual(transporte.reidratarItemTransporte(json(semP)), semP);
  const presente = { p: { titulo: 'A', mensagemAprovada: 'nova' },
    msg: 'que veio no corpo', transporteCompacto: ['msg'] };
  assert.deepEqual(transporte.reidratarItemTransporte(json(presente)),
    presente);
});

test('salvarAgora envia corpo compactado no PUT da fila', async () => {
  const codigo = fs.readFileSync(
    path.join(__dirname, '..', 'public', 'js', 'fila-usuario.js'), 'utf8');
  let corpoPut = null;
  const sandbox = {
    console, setTimeout, clearTimeout, setInterval: () => 0,
    document: { hidden: false },
    fetch: async (url, op) => {
      if (!op || op.method === 'GET') {
        return { ok: true, status: 200, json: async () => ({
          usuario: 'lucas-barbara', fila: [],
          atualizadoEm: '2026-12-28T08:00:00Z' }) };
      }
      corpoPut = JSON.parse(op.body);
      return { ok: true, status: 200, json: async () => ({
        fila: [], atualizadoEm: '2026-12-28T08:01:00Z', duravel: true }) };
    }
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(codigo, sandbox);
  await sandbox.FilaUsuario.iniciar({
    usuario: 'lucas-barbara', lerLocal: () => [], aplicar: () => {} });
  const fila = filaRealista(60);
  await sandbox.FilaUsuario.salvarAgora(fila);
  assert.ok(corpoPut && Array.isArray(corpoPut.fila));
  assert.equal(corpoPut.fila.length, 60);
  assert.ok(bytes(corpoPut) < LIMITE);
  assert.deepEqual(
    transporte.reidratarFilaTransporte(json(corpoPut.fila)), json(fila));
});

test('cliente reidrata defensivamente resposta ainda compactada', () => {
  const cliente = carregarCliente();
  const fila = filaRealista(3);
  const eco = json(cliente.compactarFilaTransporte(fila));
  const mesclada = cliente.mesclar(eco, [], '2026-12-28T08:00:00Z');
  assert.deepEqual(json(mesclada), json(fila));
});

test('servidor mantem limite 512kb e reidrata antes de enriquecer', () => {
  const server = fs.readFileSync(
    path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.ok(server.includes("express.json({ limit: '512kb' })"));
  const put = server.slice(server.indexOf("app.put('/api/whatsapp-auto/fila'"),
    server.indexOf("app.post('/api/ofertas/aprovar'"));
  const reidrata = put.indexOf('reidratarFilaTransporte(req.body.fila)');
  const enriquece = put.indexOf('enriquecerOfertaMl');
  const salva = put.indexOf('filaUsuario.salvarFila');
  assert.ok(reidrata >= 0 && reidrata < enriquece && reidrata < salva);
});
