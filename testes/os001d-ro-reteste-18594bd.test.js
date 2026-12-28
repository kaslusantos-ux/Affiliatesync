'use strict';
/* RO reteste 18594bd: fila sem erro exposto, Shopee shope.ee,
   ML exato classificado como indisponivel, A17 sem Pix e simulacao
   sem payload. Homologacao somente; nenhum disparo real. */
process.env.REGISTRO_OPERACIONAL_ARQUIVO = require('node:path').join(
  require('node:os').tmpdir(),
  'affiliatesync-registro-18594bd-' + process.pid + '.json');
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const filaUsuario = require('../filaUsuario');
const envioSeguro = require('../envioSeguro');
const ambiente = require('../ambienteHomologacao');
const ml = require('../mercadolivreApi');
const garimpo = require('../garimpoPlataformas');

const raiz = path.join(__dirname, '..');

test('fila: PGRST205 vira fila_tabela_ausente 503 com codigo Supabase', async () => {
  const servico = filaUsuario.__test.criarServicoFila({
    env: {
      HOMOLOGACAO: '1',
      SUPABASE_URL: 'https://homologacao.exemplo.test/rest/v1',
      SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_teste'
    },
    fetch: async () => ({
      ok: false, status: 404,
      json: async () => ({
        code: 'PGRST205',
        message: "Could not find the table 'public.fila_aprovadas' in the schema cache"
      })
    })
  });
  await assert.rejects(servico.carregarFila('lucas-barbara'), (e) =>
    e.codigo === 'fila_tabela_ausente' && e.status === 503 &&
    e.httpStatus === 404 && e.codigoSupabase === 'PGRST205' &&
    e.duravel === false);
});

test('fila homologacao: sem config ou chave anon nunca finge memoria duravel', async () => {
  const semConfig = filaUsuario.__test.criarServicoFila({
    env: { HOMOLOGACAO: '1', RENDER: 'true' }, fetch: async () => { throw new Error('nao chama'); }
  });
  await assert.rejects(semConfig.carregarFila('lucas-barbara'), (e) =>
    e.codigo === 'fila_supabase_nao_configurado' && e.status === 503);
  const anonPayload = Buffer.from(JSON.stringify({ role: 'anon' }))
    .toString('base64url');
  const chaveAnon = 'x.' + anonPayload + '.y';
  const comAnon = filaUsuario.__test.criarServicoFila({
    env: {
      HOMOLOGACAO: '1',
      SUPABASE_URL: 'https://homologacao.exemplo.test',
      SUPABASE_SERVICE_ROLE_KEY: chaveAnon
    },
    fetch: async () => { throw new Error('nao chama'); }
  });
  await assert.rejects(comAnon.salvarFila('lucas-barbara', []), (e) =>
    e.codigo === 'fila_supabase_chave_invalida' && e.status === 503);
});

test('fila cliente: GET 503 preserva codigo/status e retry nao vira null generico', async () => {
  const codigo = fs.readFileSync(
    path.join(raiz, 'public/js/fila-usuario.js'), 'utf8');
  const sandbox = {
    window: {}, console, setTimeout, clearTimeout,
    setInterval: () => 0, clearInterval: () => {},
    fetch: async () => ({
      ok: false, status: 503,
      json: async () => ({
        ok: false, codigo: 'fila_tabela_ausente', duravel: false,
        erro: 'A tabela fila_aprovadas não existe neste ambiente.'
      })
    })
  };
  sandbox.window = sandbox;
  vm.runInNewContext(codigo, sandbox);
  const inicio = await sandbox.FilaUsuario.iniciar({
    usuario: 'lucas-barbara', lerLocal: () => [], aplicar: () => {}
  });
  assert.equal(inicio.ok, false);
  assert.equal(inicio.status, 503);
  assert.equal(inicio.dados.codigo, 'fila_tabela_ausente');
  const retry = await sandbox.FilaUsuario.salvarAgora([
    { p: { id: '1', titulo: 'Produto' }, selecionada: true }
  ]);
  assert.equal(retry.ok, false);
  assert.equal(retry.status, 503);
  assert.equal(retry.dados.codigo, 'fila_tabela_ausente');
  assert.equal(sandbox.FilaUsuario.ultimoErro().codigo, 'fila_tabela_ausente');
  const core = fs.readFileSync(path.join(raiz, 'public/js/app/core.js'), 'utf8');
  assert.match(core, /statusServidor \? 'HTTP ' \+ statusServidor/);
  assert.match(core, /codigoServidor/);
});

test('Shopee: s.shopee -> shope.ee -> produto exato, hop a hop', async () => {
  const chamadas = [];
  const fetchFn = async (url) => {
    chamadas.push(url);
    const resp = (status, location) => ({
      status, ok: status >= 200 && status < 300, url,
      headers: { get: (h) => h === 'location' ? location || null : null },
      text: async () => ''
    });
    if (url === 'https://s.shopee.com.br/4LDXy5I5u5') {
      return resp(302, 'https://shope.ee/4LDXy5I5u5');
    }
    if (url === 'https://shope.ee/4LDXy5I5u5') {
      return resp(302,
        'https://shopee.com.br/produto-i.123456.789012?sp_atk=teste');
    }
    return resp(200, null);
  };
  const r = await envioSeguro.resolverLinkMarketplace(
    'https://s.shopee.com.br/4LDXy5I5u5', { fetchFn });
  assert.equal(r.shopId, '123456');
  assert.equal(r.itemId, '789012');
  assert.equal(r.fonteIdentidade, 'redirecionamento');
  assert.deepEqual(chamadas, [
    'https://s.shopee.com.br/4LDXy5I5u5',
    'https://shope.ee/4LDXy5I5u5'
  ]);
  assert.equal(envioSeguro.urlShopeeAutorizada('https://shope.ee/abc'), true);
  assert.equal(envioSeguro.linkCurtoShopeeValido('https://shope.ee/abc'), true);
  assert.equal(envioSeguro.urlResolucaoAutorizada('https://evil.shope.ee/abc'), null);
  assert.equal(envioSeguro.urlResolucaoAutorizada('https://shope.ee.evil.test/abc'), null);
  const operacao = fs.readFileSync(
    path.join(raiz, 'public/js/app/operacao.js'), 'utf8');
  assert.match(operacao, /shope\\\.ee/);
});

test('ML: produto_exato_nao_recuperado_hub nao vira indisponivel generico', () => {
  const erro = new Error(
    'Não consegui ler este produto do Mercado Livre ' +
    '(item MLB3855497273, catálogo MLB15458887). Nenhum semelhante foi usado.');
  erro.codigo = 'produto_exato_nao_recuperado_hub';
  erro.status = 422;
  const c = ambiente.classificarErroMarketplace('mercadolivre', erro);
  assert.equal(c.codigo, 'produto_nao_confirmado');
  assert.equal(c.httpStatus, 422);
  assert.match(c.mensagem, /MLB3855497273/);
  assert.doesNotMatch(c.mensagem, /indisponível agora/);
});

test('A17 pagina: rotulo Pix curto + alternativo/parcelas comprova condicao', () => {
  const html = `<div class="ui-pdp-price">
    <s><span class="andes-money-amount andes-money-amount--previous">
      <span class="andes-money-amount__fraction">1.499</span>
      <span class="andes-money-amount__cents">00</span></span></s>
    <span class="andes-money-amount">
      <span class="andes-money-amount__fraction">920</span>
      <span class="andes-money-amount__cents">55</span></span>
    <span>38% OFF</span><span>Pix</span>
    <span>ou R$ 969,00 em até 10x de R$ 96,90 sem juros</span></div>`;
  const d = ml.extrairPrecosMlHtml(html);
  assert.equal(d.preco, 920.55);
  assert.equal(d.precoAntigo, 1499);
  assert.equal(d.condicaoPagamento.tipo, 'pix');
  assert.equal(d.precoAlternativo, 969);
  assert.deepEqual(d.parcelas,
    { quantidade: 10, valor: 96.9, semJuros: true });
  assert.equal(d.diagnosticoCondicao.pixTextoBloco, true);

  const semAlternativo = ml.extrairPrecosMlHtml(
    html.replace(/<span>ou R\$[\s\S]*?<\/span>/, '<span>Pix aceito</span>'));
  assert.equal(semAlternativo.condicaoPagamento, null,
    'Pix isolado como meio aceito nao condiciona preco');
});

test('A17 Hub: rotulo Pix curto + alternativo/parcelas no card', () => {
  const dados = { polycards: [{
    metadata: { product_id: 'MLB15458887' },
    components: [
      { type: 'title', title: { text: 'Samsung Galaxy A17 5G Preto' } },
      { type: 'price', price: {
        current_price: { value: 920.55 },
        original_price: { value: 1499 } } },
      { type: 'subtitle', subtitle: { text: 'Pix' } },
      { type: 'subtitle', subtitle: {
        text: 'ou R$ 969,00 em até 10x de R$ 96,90 sem juros' } },
      { type: 'picture', pictures: [{ id: '123-MLB456_1' }] },
      { type: 'link', target:
        '/p/MLB15458887?pdp_filters=item_id:MLB3855497273' }
    ] }] };
  const [p] = ml.extrairPolycardsMl(dados, 'tag', 5);
  assert.equal(p.condicaoPagamento.tipo, 'pix');
  assert.equal(p.precoAlternativo, 969);
  assert.deepEqual(p.parcelas,
    { quantidade: 10, valor: 96.9, semJuros: true });
  const n = garimpo.norm(Object.assign({}, p,
    { linkAfiliado: 'https://meli.la/a17' }), 'mercadolivre');
  assert.equal(n.rotuloPreco, 'Por R$ 920,55 (38% OFF) no Pix');
  assert.equal(n.rotuloAlternativo,
    'Ou R$ 969,00 em 10x de R$ 96,90 sem juros');
  assert.match(n.mensagemProposta, /no Pix/);
  assert.match(n.mensagemProposta, /Ou R\$ 969,00 em 10x sem juros\./);
});

test('simulacao individual/lote: payload identico ao aprovado, sem grupo oficial', async () => {
  const registro = require('../registroOperacional');
  const oferta = {
    titulo: 'Produto Simulação', nome: 'Produto Simulação',
    marketplace: 'shopee', itemId: '123456789', shopId: '987654',
    preco: 39.9, imagem: 'https://down-br.img.susercontent.com/x.jpg',
    link: 'https://s.shopee.com.br/simulacao-18594bd',
    linkAfiliado: 'https://s.shopee.com.br/simulacao-18594bd'
  };
  await registro.salvarLink({
    link: oferta.linkAfiliado, usuario: 'lucas-barbara',
    marketplace: 'shopee', itemId: oferta.itemId, shopId: oferta.shopId
  }, { env: {} });
  const aprovada = envioSeguro.aprovarOferta(
    Object.assign({}, oferta), 'lucas-barbara');
  aprovada.aprovacaoId = 'apr_18594bd_simulacao';
  await registro.salvarAprovacao({
    id: aprovada.aprovacaoId, usuario: 'lucas-barbara',
    marketplace: 'shopee', itemId: oferta.itemId,
    snapshot: aprovada.precoSnapshot, mensagem: aprovada.mensagemAprovada,
    versao: 1, aprovadoEm: aprovada.aprovadoEm
  }, { env: {} });
  const item = Object.assign({}, aprovada, {
    p: aprovada, oferta: aprovada, selecionada: true, estado: 'pendente',
    msg: aprovada.mensagemAprovada, mensagem: aprovada.mensagemAprovada
  });
  const verificar = async (o) => ({
    ok: true,
    snapshotAtual: require('../precoMotor').normalizarOferta(o)
  });
  for (const fila of [[item], [item, Object.assign({}, item)]]) {
    const r = await ambiente.simularFilaSelecionada(
      'lucas-barbara', fila, verificar, {
        destinoJid: ambiente.DESTINO_SIMULACAO,
        destinosValidos: [ambiente.DESTINO_SIMULACAO],
        env: { HOMOLOGACAO: '1' }
      });
    assert.equal(r.destinoJid, 'homologacao-simulacao');
    assert.equal(r.simuladas, fila.length, JSON.stringify(r.resultados));
    for (const resultado of r.resultados) {
      assert.equal(resultado.payload.text, aprovada.mensagemAprovada);
      assert.equal(resultado.mensagemFinal, aprovada.mensagemAprovada);
      assert.equal(resultado.destinoJid, 'homologacao-simulacao');
    }
  }
});
