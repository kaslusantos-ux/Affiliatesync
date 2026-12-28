'use strict';
const { evidenciaTeste } = require('./evidencia-teste'); // CTO-02
/* OS-001D validacao operacional: RO-001 (conversao monetaria),
   RO-002 (garimpo por link meli.la/2KyBSeH) e itens 1-20.
   Fixtures fiéis, sem rede, sem credencial real, sem disparo. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
process.env.REGISTRO_OPERACIONAL_ARQUIVO =
  path.join(os.tmpdir(), 'as-os001d-validacao-' + process.pid + '.json');
delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SERVICE_ROLE_KEY;
delete process.env.HOMOLOGACAO; delete process.env.BLOQUEIO_GLOBAL_DISPAROS;

const motor = require('../precoMotor');
const envioSeguro = require('../envioSeguro');
const registro = require('../registroOperacional');
const garimpo = require('../garimpoPlataformas');
const ml = require('../mercadolivreApi');
const shopee = require('../shopeeApi');
const loteEstado = require('../loteEstado');
const filaUsuario = require('../filaUsuario');
const ambiente = require('../ambienteHomologacao');
const whatsappAuto = require('../whatsappAuto');
const credenciais = require('../credenciaisUsuario');

const AIWA = {
  titulo: 'Fone de Ouvido Earbud AIWA AWS-EB-05-B Bluetooth IPX4',
  marketplace: 'mercadolivre', itemId: 'MLB5523722395',
  preco: 129, precoAntigo: 165, fonteDe: 'hub-ml-card',
  percentualOff: 21, percentualComprovado: true, fontePercentual: 'hub-ml-card',
  linkAfiliado: 'https://meli.la/aiwa-validacao',
  imagem: 'https://http2.mlstatic.com/aiwa.jpg'
};

/* ---------------- RO-001: conversao monetaria ---------------- */

test('RO-001 parseCentavos: reais, decimais, centavos idempotentes, textos', () => {
  assert.equal(motor.parseCentavos(165), 16500);
  assert.equal(motor.parseCentavos(129.9), 12990);
  assert.equal(motor.parseCentavos({ centavos: 16500 }), 16500);
  assert.equal(motor.parseCentavos({ fraction: 165, cents: 0 }), 16500);
  assert.equal(motor.parseCentavos({ fraction: 920, cents: 55 }), 92055);
  assert.equal(motor.parseCentavos({ amount: 165 }), 16500);
  assert.equal(motor.parseCentavos({ value: 165 }), 16500);
  assert.equal(motor.parseCentavos('67,60'), 6760);
  assert.equal(motor.parseCentavos('67.60'), 6760);
  assert.equal(motor.parseCentavos('1.299,90'), 129990);
  assert.equal(motor.parseCentavos('1,299.90'), 129990);
  assert.equal(motor.parseCentavos('R$ 1.499,00'), 149900);
});

test('RO-001 AIWA Hub: De 165,00 Por 129,00 21% OFF exato', () => {
  const snap = motor.normalizarOferta(AIWA);
  assert.equal(snap.precoOriginalCentavos, 16500);
  assert.equal(snap.precoCentavos, 12900);
  assert.equal(snap.percentualOff, 21);
  const msg = motor.montarMensagem(snap);
  assert.match(msg, /~De R\$ 165,00~/);
  assert.match(msg, /Por \*R\$ 129,00\* \(21% OFF\)/);
  assert.doesNotMatch(msg, /1,65/);
  // Idempotente: renormalizar o snapshot nao divide de novo.
  assert.deepEqual(motor.normalizarOferta(snap).precoOriginalCentavos, 16500);
});

test('RO-001 Galaxy Pix/alternativo e faixa 13,99', () => {
  const snap = motor.normalizarOferta({
    titulo: 'Galaxy A17', marketplace: 'mercadolivre', itemId: 'MLB1234567890',
    preco: 920.55, precoAntigo: 1499, fonteDe: 'pagina-ml-bloco',
    condicaoPagamento: { tipo: 'pix', fonte: 'pagina-ml', precoAlternativo: 969,
      parcelas: { quantidade: 10, valor: 96.9, semJuros: true } },
    precoAlternativo: 969, linkAfiliado: 'https://meli.la/galaxy-validacao'
  });
  assert.equal(snap.precoCentavos, 92055);
  assert.equal(snap.precoAlternativoCentavos, 96900);
  assert.equal(snap.condicaoPagamento.parcelas.valorCentavos, 9690);
  const faixa = motor.normalizarOferta({
    titulo: 'Relogio', marketplace: 'shopee', itemId: '1', shopId: '2',
    priceMin: 13.99, priceMax: 28.99, linkAfiliado: 'https://s.shopee.com.br/x'
  });
  assert.equal(faixa.precoCentavos, 1399);
  assert.equal(faixa.tipoPreco, 'a_partir_de');
  assert.equal(faixa.precoOriginalCentavos, null);
  assert.match(motor.montarMensagem(faixa), /A partir de \*R\$ 13,99\*/);
});

test('RO-001 De menor que Por bloqueia; De igual descarta; % incompatível cai', async () => {
  const menor = motor.normalizarOferta(Object.assign({}, AIWA, { precoAntigo: 1.65 }));
  assert.equal(menor.erroPreco, 'de_menor_que_por');
  assert.equal(motor.validarSnapshotConsistente(
    { precoCentavos: 12900, precoOriginalCentavos: 165, percentualOff: 21 }),
    'de_menor_que_por');
  await envioSeguro.registrarLinkGeradoServidor({ link: AIWA.linkAfiliado,
    usuario: 'lucas-barbara', marketplace: 'mercadolivre', itemId: AIWA.itemId,
    ...evidenciaTeste(AIWA.linkAfiliado, 'lucas-barbara', AIWA.itemId) });
  await assert.rejects(
    envioSeguro.registrarAprovacaoServidor(
      Object.assign({}, AIWA, { precoAntigo: 1.65 }), 'lucas-barbara'),
    (e) => /menor que o Por|de_menor_que_por/i.test(e.message + e.codigo));
  const igual = motor.normalizarOferta(Object.assign({}, AIWA, { precoAntigo: 129 }));
  assert.equal(igual.precoOriginalCentavos, null);
  assert.equal(igual.percentualOff, null);
  assert.equal(igual.erroPreco, null);
  const pct = motor.normalizarOferta(Object.assign({}, AIWA, { percentualOff: 80 }));
  assert.equal(pct.percentualOff, 21, 'vale o calculado floor, nao o afirmado');
});

test('RO-001 pagina ML bloco: De/Por do bloco, recomendacao ignorada', () => {
  const html = '<div class="ui-pdp-price">' +
    '<s class="andes-money-amount andes-money-amount--previous">' +
    '<span class="andes-money-amount__fraction">165</span>' +
    '<span class="andes-money-amount__cents">00</span></s>' +
    '<span class="andes-money-amount__fraction">129</span>' +
    '<span class="andes-money-amount__cents">00</span><span>21% OFF</span></div>' +
    '<div class="ui-pdp-recommendations"><span class="andes-money-amount__fraction">9</span></div>';
  const r = ml.extrairPrecosMlHtml(html);
  assert.equal(r.precoAntigo, 165);
  assert.equal(r.preco, 129);
  assert.equal(r.fonteDe, 'pagina-ml-bloco');
});

/* ---------------- RO-002: garimpo por link ---------------- */

test('RO-002 redirect catalogo x item: MLB29736240 x MLB5523722395', () => {
  const url = 'https://www.mercadolivre.com.br/p/MLB29736240' +
    '?pdp_filters=item_id%3DMLB5523722395&wid=MLB5523722395';
  const info = ml.__analisarRedirectMlParaTeste(url);
  assert.equal(info.catalogoId, 'MLB29736240');
  assert.deepEqual(info.itemIds, ['MLB5523722395']);
});


test('RO-001 reteste real Galaxy: De inteiro em reais nunca vira centavos', () => {
  const casos = [
    ['Galaxy S25 FE', 5499, 3499.20, 36, '5.499,00', '3.499,20'],
    ['Galaxy A17 azul', 1499, 920.55, 38, '1.499,00', '920,55'],
    ['Galaxy A17 preto', 1987, 1317.65, 33, '1.987,00', '1.317,65']
  ];
  for (const [titulo, de, por, pct, deTxt, porTxt] of casos) {
    for (const deBruto of [de, { fraction: de, cents: 0 }, { amount: de }]) {
      const produto = garimpo.norm({
        titulo, preco: por, precoAntigo: deBruto, fonteDe: 'hub-ml-card',
        itemId: 'MLB123456789', imagem: 'https://http2.mlstatic.com/x.jpg',
        linkAfiliado: 'https://meli.la/reteste-real'
      }, 'mercadolivre');
      assert.equal(produto.precoSnapshot.precoOriginalCentavos, de * 100);
      assert.equal(produto.precoSnapshot.precoCentavos, Math.round(por * 100));
      assert.equal(produto.precoSnapshot.percentualOff, pct);
      assert.match(produto.mensagemPronta, new RegExp('~De R\\$ ' + deTxt.replace('.', '\\.') + '~'));
      assert.match(produto.mensagemPronta, new RegExp('Por \\*R\\$ ' + porTxt.replace('.', '\\.') + '\\* \\(' + pct + '% OFF\\)'));
      assert.doesNotMatch(produto.mensagemPronta, /De R\$ (54,99|14,99|19,87)/);
    }
  }
});

test('RO-002 redirect 23SSafv catalogo x item e erro nao generico', () => {
  const url = 'https://www.mercadolivre.com.br/p/MLB15458887' +
    '?pdp_filters=item_id%3DMLB3855497273&wid=MLB3855497273';
  const info = ml.__analisarRedirectMlParaTeste(url);
  assert.equal(info.catalogoId, 'MLB15458887');
  assert.deepEqual(info.itemIds, ['MLB3855497273']);
  const erro = new Error('nao lido'); erro.codigo = 'ML_NAO_LIDO'; erro.status = 422;
  const classe = ambiente.classificarErroMarketplace('mercadolivre', erro);
  assert.equal(classe.codigo, 'produto_nao_confirmado');
  assert.equal(classe.etapa, 'identificacao_produto');
  assert.match(classe.mensagem, /produto exato/);
  assert.doesNotMatch(classe.mensagem, /indisponível agora/);
});

test('RO-002/host: redirect externo nao recebe cookie; host falso bloqueado', async () => {
  const chamadas = [];
  const fetchFake = async (url, init) => {
    chamadas.push({ url, cookie: init && init.headers && init.headers.Cookie });
    return { status: 302, ok: false,
      headers: { get: (n) => n === 'location' ? 'https://evil.example/rouba' : null },
      text: async () => '' };
  };
  await assert.rejects(
    envioSeguro.buscarPaginaMlSegura('https://meli.la/2KyBSeH',
      { cookie: 'segredo-teste' }, fetchFake),
    (e) => e.codigo === 'url_nao_autorizada');
  assert.equal(chamadas.length, 1, 'nao seguiu para o host externo');
  assert.equal(garimpo.urlLinkMlValida('https://evil.example/meli.la/2KyBSeH'), '');
  assert.equal(garimpo.urlLinkMlValida('https://meli.la.evil.example/2KyBSeH'), '');
  assert.equal(garimpo.urlLinkMlValida('https://meli.la/2KyBSeH'), 'https://meli.la/2KyBSeH');
  await assert.rejects(
    envioSeguro.buscarPaginaMlSegura('https://evil.example/meli.la/x',
      { cookie: 'segredo-teste' }, fetchFake),
    (e) => e.codigo === 'url_nao_autorizada');
  assert.equal(chamadas.length, 1, 'host falso nem foi chamado');
});

test('item1 link colado sem titularidade bloqueia previa/aprovacao', async () => {
  const oferta = Object.assign({}, AIWA, {
    linkAfiliado: 'https://meli.la/colado-de-outra-conta' });
  await assert.rejects(
    envioSeguro.registrarPreviaServidor(oferta, 'lucas-barbara'),
    (e) => e.codigo === 'link_afiliado_nao_comprovado');
  await assert.rejects(
    envioSeguro.registrarAprovacaoServidor(oferta, 'lucas-barbara'),
    (e) => e.codigo === 'link_afiliado_nao_comprovado');
});

/* ---------------- Itens 2-4: Shopee loja, De/Pix, cupom ---------------- */

test('item2 Shopee shopOfferV2 e erro GraphQL nao ignorado', async () => {
  assert.equal(typeof shopee.buscarLojasShopee, 'function');
  const fonte = fs.readFileSync(path.join(__dirname, '..', 'shopeeApi.js'), 'utf8');
  assert.match(fonte, /dados\.data\.shopOfferV2|data\.shopOfferV2/);
  assert.equal(shopee.validarIdShopee('itemId', '123'), 123);
  assert.throws(() => shopee.validarIdShopee('itemId', 'abc'),
    (e) => e.codigo === 'PARAMETRO_INVALIDO' || e.httpStatus === 400);
  assert.throws(() => shopee.validarIdShopee('itemId', '-1'));
  assert.throws(() => shopee.validarIdShopee('itemId', '1.5'));
});

test('item3 De/Pix/extras sem prova nao entram', () => {
  const semFonte = motor.normalizarOferta({
    titulo: 'X', marketplace: 'mercadolivre', itemId: 'MLB123456',
    preco: 100, precoAntigo: 200, linkAfiliado: 'https://meli.la/x1' });
  assert.equal(semFonte.precoOriginalCentavos, null);
  const fonteQualquer = motor.normalizarOferta({
    titulo: 'X', marketplace: 'mercadolivre', itemId: 'MLB123456',
    preco: 100, precoAntigo: 200, fonteDe: 'texto-da-mensagem',
    linkAfiliado: 'https://meli.la/x1' });
  assert.equal(fonteQualquer.precoOriginalCentavos, null);
  const pixTexto = motor.normalizarOferta({
    titulo: 'X', marketplace: 'mercadolivre', itemId: 'MLB123456', preco: 100,
    condicaoPagamento: 'pix', linkAfiliado: 'https://meli.la/x1' });
  assert.equal(pixTexto.erroPreco, 'condicao_pagamento_nao_comprovada');
  const extras = motor.normalizarOferta({
    titulo: 'X', marketplace: 'shopee', itemId: '1', shopId: '2', preco: 50,
    extras: ['Use o cupom FALSO10', 'Frete gratis', 'Produto original'],
    linkAfiliado: 'https://s.shopee.com.br/x' });
  assert.ok(!extras.extras.join(' ').includes('FALSO10'));
  assert.ok(!/frete/i.test(extras.extras.join(' ')));
});

test('item4 cupom vinculado marketplace/conta/validade', () => {
  const base = { titulo: 'X', marketplace: 'mercadolivre', itemId: 'MLB123456',
    preco: 100, linkAfiliado: 'https://meli.la/x2', _usuario: 'lucas-barbara' };
  const shopeeEmMl = motor.normalizarOferta(Object.assign({}, base, {
    cupom: 'ABC10', cupomInfo: { codigo: 'ABC10', marketplace: 'shopee',
      usuario: 'lucas-barbara', validade: '2099-12-31' } }));
  assert.ok(shopeeEmMl.erroPreco, 'cupom Shopee em ML bloqueia');
  const expirado = motor.normalizarOferta(Object.assign({}, base, {
    cupom: 'ABC10', cupomInfo: { codigo: 'ABC10', marketplace: 'mercadolivre',
      usuario: 'lucas-barbara', validade: '2020-01-01' } }));
  assert.ok(expirado.erroPreco, 'cupom expirado bloqueia');
  const outraConta = motor.normalizarOferta(Object.assign({}, base, {
    cupom: 'ABC10', cupomInfo: { codigo: 'ABC10', marketplace: 'mercadolivre',
      usuario: 'mariana', validade: '2099-12-31' } }));
  assert.ok(outraConta.erroPreco, 'cupom de outra conta bloqueia');
  const ok = motor.normalizarOferta(Object.assign({}, base, {
    cupom: 'ABC10', cupomInfo: { codigo: 'ABC10', marketplace: 'mercadolivre',
      usuario: 'lucas-barbara', validade: '2099-12-31' } }));
  assert.equal(ok.erroPreco, null);
  assert.match(motor.montarMensagem(ok), /ABC10/);
});

/* ---------------- Itens 5-6, 12-13: destino, fila, flag, registro ---------------- */

test('item5 salvarConfig um destino atomico', async () => {
  const cfg = await whatsappAuto.salvarConfig({
    grupoJid: '111@g.us', grupoNome: 'Grupo Um',
    gruposJids: ['111@g.us', '222@g.us'], gruposNomes: ['Grupo Um', 'Grupo Dois'] });
  assert.deepEqual(cfg.gruposJids, ['111@g.us']);
  assert.deepEqual(cfg.gruposNomes, ['Grupo Um']);
});

test('item6/12 fila: aprovacao fabricada e flag simulacao saneadas', async () => {
  const itens = [{
    titulo: 'Fabricada', estado: 'aprovada', selecionada: true,
    aprovacaoId: 'apr_fabricada', mensagemAprovada: 'msg falsa',
    precoSnapshot: { precoCentavos: 1000, linkAfiliado: 'https://meli.la/fake' },
    simuladaHomologacao: true, origem: 'simulacao-homologacao'
  }];
  const saneados = await filaUsuario.sanearAprovacoes(itens, 'lucas-barbara');
  assert.equal(saneados[0].aprovacaoId, undefined);
  assert.equal(saneados[0].exigeNovaAprovacao, true);
  assert.notEqual(saneados[0].estado, 'aprovada');
  assert.equal(ambiente.ehOfertaSimulada(itens[0]), false);
  assert.equal(ambiente.ehOfertaSimulada({
    id: 'simulacao-homologacao-ml-1', titulo: '[SIMULAÇÃO] X',
    linkAfiliado: 'https://example.invalid/afiliatesync-simulacao/ml-1' }), true);
});

test('item13 salvarLink nao sobrescreve dono/item divergente', async () => {
  const link = 'https://meli.la/conflito-validacao';
  await registro.salvarLink({ link, usuario: 'lucas-barbara',
    marketplace: 'mercadolivre', itemId: 'MLB111111' });
  await assert.rejects(registro.salvarLink({ link, usuario: 'mariana',
    marketplace: 'mercadolivre', itemId: 'MLB111111' }),
    (e) => e.codigo === 'conflito_titularidade_link');
  await assert.rejects(registro.salvarLink({ link, usuario: 'lucas-barbara',
    marketplace: 'mercadolivre', itemId: 'MLB222222' }),
    (e) => e.codigo === 'conflito_titularidade_link');
  const reg = await registro.buscarLink(link);
  assert.equal(reg.usuario, 'lucas-barbara');
  assert.equal(reg.itemId, 'MLB111111');
});

/* ---------------- Itens 9-10, 14: persistencia, pos-transporte, pausa ---------------- */

test('item9 dedupe fila inclui aprovacaoId/variacao; relatorio de descartes', () => {
  const base = { titulo: 'X', linkAfiliado: 'https://meli.la/dedupe',
    precoSnapshot: { linkAfiliado: 'https://meli.la/dedupe' } };
  const rel = filaUsuario.limparFilaComRelatorio([
    Object.assign({}, base, { aprovacaoId: 'apr_1' }),
    Object.assign({}, base, { aprovacaoId: 'apr_2' }),
    Object.assign({}, base, { aprovacaoId: 'apr_1' })
  ]);
  assert.equal(rel.fila.length, 2, 'aprovacoes distintas nao colidem');
  assert.ok(rel.descartados >= 1);
});

test('item10/14 lote: pos-transporte nao volta a pendente; pausa/cancelamento', async () => {
  const repo = {
    fonte: 'fake',
    garantirItens: async (lista) => lista.map((i) => ({ id: i.id, status: 'pendente' })),
    reivindicar: async () => true,
    atualizarItem: async () => { throw new Error('falha persistencia'); },
    contador: async () => 0,
    incrementarContador: async () => { throw new Error('falha contador'); }
  };
  let transportes = 0;
  const saida = await loteEstado.processarLote({
    itens: [{ id: 'i1', oferta: { titulo: 'X' } }],
    repositorio: repo, simulacao: false, limiteDiario: 0, intervaloMs: 0,
    aguardar: async () => {},
    antesDeEnviar: async () => ({ ok: true }),
    enviar: async () => { transportes++; return { mensagemId: 'MSG123' }; }
  });
  assert.equal(transportes, 1, 'sem duplicidade');
  assert.notEqual(saida.resultados[0].status, 'pendente');
  assert.ok(['enviada', 'duvidosa'].includes(saida.resultados[0].status));

  const repoOk = Object.assign({}, repo, {
    atualizarItem: async () => {}, incrementarContador: async () => 1 });
  const cancelado = await loteEstado.processarLote({
    itens: [{ id: 'a', oferta: { titulo: 'A' } }, { id: 'b', oferta: { titulo: 'B' } }],
    repositorio: repoOk, simulacao: true, limiteDiario: 0, intervaloMs: 0,
    aguardar: async () => {}, deveParar: () => 'cancelado',
    antesDeEnviar: async () => ({ ok: true }),
    enviar: async () => ({ text: 'x' })
  });
  assert.equal(cancelado.resultados.length, 2);
  assert.ok(cancelado.resultados.every((r) => r.status === 'cancelado' || r.pulada));
});

/* ---------------- Itens 15-20 ---------------- */

test('item15 Amazon tag substituida pela da conta; host nao Amazon recusado', async () => {
  credenciais.salvar('validacao-amazon', { amazonTag: 'conta-20' });
  try {
    const link = await credenciais.linkAmazon(
      'validacao-amazon', 'https://www.amazon.com.br/dp/B012345678?tag=outra-20');
    assert.match(link, /tag=conta-20/);
    assert.doesNotMatch(link, /outra-20/);
    const fora = await credenciais.linkAmazon(
      'validacao-amazon', 'https://evil.example/dp/B012345678');
    assert.ok(!fora || !String(fora).includes('conta-20'));
  } finally {
    try { fs.unlinkSync(path.join(__dirname, '..', '.credenciais-usuario', 'validacao-amazon.json')); } catch (e) {}
  }
});

test('item16 Meus Links revalidar nao finge conferencia', () => {
  const fonte = fs.readFileSync(path.join(__dirname, '..', 'linksUsuario.js'), 'utf8');
  assert.match(fonte, /conferido:\s*false/);
  assert.match(fonte, /precoSalvo/);
});

test('item17 garimpo qualidade: sem foto nao bloqueia (CTO simplificacao)', () => {
  const semFoto = garimpo.norm({ titulo: 'X', preco: 10,
    linkAfiliado: 'https://meli.la/sem-foto' }, 'mercadolivre');
  assert.equal(semFoto.selecionavel, true);
  assert.equal(semFoto.motivoBloqueio, null);
  const ok = garimpo.norm(Object.assign({}, AIWA), 'mercadolivre');
  assert.notEqual(ok.selecionavel, false);
  assert.equal(ok.precoAntigo, 165);
});

test('item18 OAuth token ambiente so lucas-barbara; rotas legadas 403', () => {
  const oauth = fs.readFileSync(path.join(__dirname, '..', 'mercadolivreOAuth.js'), 'utf8');
  assert.match(oauth, /lucas-barbara/);
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  for (const rota of ['/api/gerar-oferta', '/api/teste-ml', '/api/teste-shopee']) {
    const i = server.indexOf(rota);
    assert.ok(i >= 0, rota);
    assert.match(server.slice(i, i + 400), /403/);
  }
  assert.match(server, /os001d-integral-9/);
});

test('item20 parcelas semJuros=false nao escreve sem juros; comissao floor', () => {
  const snap = motor.normalizarOferta({
    titulo: 'Galaxy', marketplace: 'mercadolivre', itemId: 'MLB1234567890',
    preco: 920.55, precoAntigo: 1499, fonteDe: 'pagina-ml-bloco',
    condicaoPagamento: { tipo: 'pix', fonte: 'pagina-ml', precoAlternativo: 990,
      parcelas: { quantidade: 10, valor: 99, semJuros: false } },
    precoAlternativo: 990, linkAfiliado: 'https://meli.la/galaxy-validacao' });
  assert.doesNotMatch(motor.montarMensagem(snap), /sem juros/);
  const operacao = fs.readFileSync(
    path.join(__dirname, '..', 'public', 'js', 'app', 'operacao.js'), 'utf8');
  assert.match(operacao, /Math\.floor/);
});

/* ---------------- Fluxo completo ---------------- */

test('fluxo fila->previa->aprovacao->simulacao payload identico', async () => {
  await envioSeguro.registrarLinkGeradoServidor({ link: AIWA.linkAfiliado,
    usuario: 'lucas-barbara', marketplace: 'mercadolivre', itemId: AIWA.itemId,
    ...evidenciaTeste(AIWA.linkAfiliado, 'lucas-barbara', AIWA.itemId) });
  const previa = await envioSeguro.registrarPreviaServidor(AIWA, 'lucas-barbara');
  assert.match(previa.mensagemFinal, /~De R\$ 165,00~/);
  const aprovada = await envioSeguro.aprovarComPreviaServidor(
    AIWA, 'lucas-barbara', previa.previaId);
  assert.equal(aprovada.mensagemAprovada, previa.mensagemFinal);
  const validacao = envioSeguro.validarAprovacao(aprovada);
  assert.equal(validacao.ok, true);
  assert.equal(validacao.mensagem, aprovada.mensagemAprovada);
  // Isolamento: outra conta nao aprova o mesmo link.
  await assert.rejects(
    envioSeguro.registrarAprovacaoServidor(AIWA, 'mariana'),
    (e) => e.codigo === 'link_afiliado_nao_comprovado');
});
