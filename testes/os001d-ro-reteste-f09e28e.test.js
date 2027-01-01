'use strict';
const test = require('node:test'); const assert = require('node:assert/strict');
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const fila = require('../filaUsuario');
const registro = require('../registroOperacional');
const historico = require('../supabaseHistorico');
const shopee = require('../shopeeApi');
const ml = require('../mercadolivreApi');
const { evidenciaTeste } = require('./evidencia-teste');
const raiz = path.join(__dirname, '..'); const ler = f => fs.readFileSync(path.join(raiz, f), 'utf8');

test('legado aprovado comprovado sem proveniencia volta para revisao sem Pix/De', async () => {
  const arquivo = path.join(os.tmpdir(), 'registro-ro-f09-' + Date.now() + '.json');
  const snap = { titulo: 'Motorola Edge 60 Fusion', marketplace: 'mercadolivre',
    itemId: 'MLB1234567890', precoCentavos: 179900, precoOriginalCentavos: 329900,
    percentualOff: 45, condicaoPagamento: { tipo: 'pix', rotulo: 'Pix', fonte: 'pagina-ml' },
    linkAfiliado: 'https://meli.la/edge' };
  const mensagem = '*Motorola Edge 60 Fusion*\n~De R$ 3.299,00~\nPor *R$ 1.799,00* (45% OFF) no Pix\nhttps://meli.la/edge';
  await registro.salvarAprovacao({ id: 'apr_legado_f09', usuario: 'lucas-barbara',
    marketplace: 'mercadolivre', itemId: snap.itemId, snapshot: snap,
    mensagem, aprovadoEm: '2026-12-20T00:00:00.000Z' }, { arquivo, env: {} });
  const item = { selecionada: true, etapaOferta: 'aprovada', aprovacaoId: 'apr_legado_f09',
    precoSnapshot: JSON.parse(JSON.stringify(snap)), mensagemAprovada: mensagem,
    p: { titulo: 'Motorola Edge 60 Fusion 5G 256GB', marketplace: 'mercadolivre',
      itemId: snap.itemId, precoCentavos: 179910,
      precoSnapshot: JSON.parse(JSON.stringify(snap)), mensagemAprovada: mensagem,
      dadosComerciais: { precoCentavos: 179910, condicaoPagamento: null } } };
  const [s] = await fila.sanearAprovacoes([item], 'lucas-barbara', { arquivo, env: {} });
  assert.equal(s.exigeNovaAprovacao, true);
  assert.equal(s.motivoNovaAprovacao, 'snapshot_legado_sem_proveniencia');
  assert.equal(s.etapaOferta, 'coletada');
  assert.equal(s.mensagemAprovada, undefined);
  assert.ok(!/no Pix/.test(s.msg));
  assert.ok(!/De R\$/.test(s.msg));
  assert.ok(s.msg.includes('1.799,10'));
  fs.rmSync(arquivo, { force: true });
});

test('historico dedupe exibicao legado sem apagar legitimos distantes', () => {
  const base = { tipo: 'whatsapp_auto_log', status: 'aprovada',
    detalhe: { usuario: 'lucas-barbara', titulo: 'Edge', aprovacaoId: 'a1',
      em: '2026-12-27T10:00:00.000Z' }, criado_em: '2026-12-27T10:00:00.000Z' };
  const dup = JSON.parse(JSON.stringify(base));
  dup.criado_em = '2026-12-27T10:00:30.000Z'; dup.detalhe.em = dup.criado_em;
  const distante = JSON.parse(JSON.stringify(base));
  distante.criado_em = '2026-12-27T12:00:00.000Z'; distante.detalhe.em = distante.criado_em;
  const comChave = { tipo: 'whatsapp_auto_log', status: 'simulada',
    detalhe: { usuario: 'lucas-barbara', titulo: 'Edge', chaveEvento: 'k1' } };
  const comChaveDup = JSON.parse(JSON.stringify(comChave));
  const saida = historico.deduplicarEventos([base, dup, distante, comChave, comChaveDup]);
  assert.equal(saida.length, 3);
  assert.ok(ler('server.js').includes('deduplicarExibicao'));
});

test('Shopee isolada mesma rota: retry servidor e cache compartilhado', async () => {
  shopee.__limparCacheShopeeParaTeste();
  const original = globalThis.fetch;
  let chamadas = 0;
  globalThis.fetch = async () => {
    chamadas++;
    if (chamadas === 1) return { status: 503, ok: false,
      json: async () => ({ errors: [{ message: 'indisponivel' }] }) };
    return { status: 200, ok: true, json: async () => ({ data: {
      productOfferV2: { nodes: [{ itemId: 1, shopId: 2, productName: 'Fone',
        price: 49.9, offerLink: 'https://s.shopee.com.br/abc' }] } } }) };
  };
  try {
    const credenciais = { appId: 'app-teste', secret: 'segredo-teste' };
    const r1 = await shopee.buscarOfertasShopee({ keyword: 'fone', credenciais });
    assert.equal(r1.httpStatus, 200);
    assert.equal(chamadas, 2);
    const r2 = await shopee.buscarOfertasShopee({ keyword: 'fone', credenciais });
    assert.equal(r2.httpStatus, 200);
    assert.equal(chamadas, 2); // cache: Todos e isolada compartilham
  } finally { globalThis.fetch = original; shopee.__limparCacheShopeeParaTeste(); }
});

test('ML link exato caminho rapido Hub e cache produto', async () => {
  ml.__limparCacheMlParaTeste();
  let hubChamadas = 0;
  const fetchMock = async (url) => {
    const u = String(url);
    if (u.includes('meli.la/2KyBSeH')) return { status: 301, ok: false,
      headers: { get: (h) => h.toLowerCase() === 'location'
        ? 'https://www.mercadolivre.com.br/p/MLB29736240?pdp_filters=item_id:MLB5523722395&wid=MLB5523722395' : null },
      text: async () => '' };
    if (u.includes('api.mercadolibre.com')) return { status: 403, ok: false,
      json: async () => ({}) };
    return { status: 200, ok: true, url: u,
      headers: { get: () => null }, text: async () => '<title>verificacao</title>' };
  };
  // CTO-04/05: cache/atalho so com evidencia duravel relida.
  const regCache = { arquivo: path.join(os.tmpdir(),
    'registro-f09-cache-' + process.pid + '.json'), env: {} };
  await require('../envioSeguro').registrarLinkGeradoServidor({
    link: 'https://meli.la/novo', usuario: 'lucas-barbara',
    marketplace: 'mercadolivre', itemId: 'MLB5523722395',
    catalogoId: 'MLB29736240', fonte: 'teste',
    ...evidenciaTeste('https://meli.la/novo', 'lucas-barbara',
      'MLB5523722395', 'MLB29736240', 'etiqueta-teste') }, regCache);
  const opcoes = { fetch: fetchMock, etiqueta: 'etiqueta-teste', cookie: 'cookie-teste',
    usuario: 'lucas-barbara', registroOpcoes: regCache,
    buscarHub: async (termo) => { hubChamadas++;
      if (termo !== 'MLB5523722395') return { produtos: [] };
      return { produtos: [{ id: 'MLB5523722395', itemId: 'MLB5523722395',
        catalogoId: 'MLB29736240', titulo: 'Moto g34 5G', preco: 1163.03,
        precoOriginal: 2099, imagem: 'https://x/y.jpg',
        urlOriginal: 'https://produto.mercadolivre.com.br/MLB-5523722395',
        linkAfiliado: 'https://meli.la/novo', titularidadeComprovada: true }] }; } };
  const r1 = await ml.produtoPorLinkMl('https://meli.la/2KyBSeH', opcoes);
  assert.equal(r1.produto.preco, 1163.03);
  assert.equal(r1.produto.itemId, 'MLB5523722395');
  const chamadasAposPrimeira = hubChamadas;
  const r2 = await ml.produtoPorLinkMl('https://meli.la/2KyBSeH', opcoes);
  assert.equal(r2.produto.preco, 1163.03);
  assert.equal(hubChamadas, chamadasAposPrimeira); // cache produto
  ml.__limparCacheMlParaTeste();
});

test('contratos marcador integral-17 e Shopee Todos->isolada sem nova chamada', () => {
  assert.ok(ler('public/index.html').includes('os001d-integral-30'));
  const op = ler('public/js/app/operacao.js');
  assert.ok(op.includes("anterior === 'todos'"));
  assert.ok(op.includes('reaproveita resultado ja'));
  const server = ler('server.js');
  assert.ok(server.includes('d.chaveEvento || e.chave_idempotencia'));
  assert.ok(ler('supabaseHistorico.js').includes('chave_idempotencia,detalhe'));
});
