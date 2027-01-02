'use strict';
// Emergencial 01/01/2027: (1) historico 42P10 sem indice unico total
// em producao nao pode repetir a requisicao condenada nem perder o
// evento; (2) PUT da fila com ~100 ofertas nao pode estourar 512kb;
// (3) lote parado aparece com aviso e denominador do lote (40, nao
// 61 misturando a fila de amanha).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const garimpo = require('../garimpoPlataformas');
const transporte = require('../filaTransporte');
const historico = require('../supabaseHistorico');
const { resumirLoteAtual } = require('../loteAtual');

const LIMITE = 512 * 1024;
const bytes = (v) => Buffer.byteLength(JSON.stringify(v));
const json = (v) => JSON.parse(JSON.stringify(v));

function carregarCliente() {
  const codigo = fs.readFileSync(
    path.join(__dirname, '..', 'public', 'js', 'fila-usuario.js'), 'utf8');
  const sandbox = {
    console, setTimeout, clearTimeout, setInterval: () => 0,
    document: { hidden: false },
    fetch: async () => ({ ok: true, status: 200,
      json: async () => ({ usuario: 'lucas-barbara', fila: [],
        atualizadoEm: '2027-01-01T22:00:00Z' }) })
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(codigo, sandbox);
  return sandbox.FilaUsuario;
}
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
function aprovado(p, i) {
  p.aprovacaoId = 'apr-exemplo-' + i;
  p.aprovacaoVersao = 1;
  p.mensagemAprovada = p.mensagemPronta || p.mensagemProposta || '';
  return { p, oferta: p, titulo: p.titulo, msg: p.mensagemAprovada,
    mensagem: p.mensagemAprovada, estado: 'pendente', selecionada: true,
    selecionadaEm: '2027-01-01T21:59:00.000Z',
    criadaEm: '2027-01-01T21:59:00.000Z',
    aprovacaoId: p.aprovacaoId, aprovacaoVersao: 1,
    precoSnapshot: p.precoSnapshot, mensagemAprovada: p.mensagemAprovada };
}
function fila(n) {
  const a = [];
  for (let i = 0; a.length < n; i++) {
    a.push(aprovado(itemShopee(i), a.length));
    if (a.length < n) a.push(aprovado(itemMl(i), a.length));
  }
  return a;
}

test('payload: fila de 100 e 120 ofertas cabe em 512kb sem elevar limite', () => {
  const cliente = carregarCliente();
  for (const n of [100, 120]) {
    const corpo = bytes({ fila: cliente.compactarFilaTransporte(fila(n)) });
    console.log('PUT fila ' + n + ' v2: ' + corpo + ' bytes, limite ' + LIMITE);
    assert.ok(corpo < LIMITE, n + ' itens cabem');
  }
});

test('round-trip v2 integral e divergencia de alias nunca descartada', () => {
  const cliente = carregarCliente();
  const original = fila(20);
  original[0].p.nome = 'Nome editado diferente do titulo';
  original[1].p.mensagemPreview = 'Preview editado diferente';
  const esperado = json(original);
  const fio = json({ fila: cliente.compactarFilaTransporte(original) });
  assert.equal(fio.fila[0].p.nome, 'Nome editado diferente do titulo');
  assert.equal(fio.fila[1].p.mensagemPreview, 'Preview editado diferente');
  transporte.reidratarFilaTransporte(fio.fila);
  assert.deepEqual(fio.fila, esperado);
});

test('42P10: fallback grava sem on_conflict de chave e nao repete o erro', async () => {
  const chamadas = [];
  const fetchFalso = async (url, opcoes) => {
    chamadas.push(url);
    if (url.includes('on_conflict=chave_idempotencia')) {
      return { ok: false, status: 400, text: async () => JSON.stringify({
        code: '42P10',
        message: 'there is no unique or exclusion constraint matching the ON CONFLICT specification' }) };
    }
    if ((opcoes.method || 'GET') === 'GET') {
      return { ok: true, status: 200, text: async () => '[]' };
    }
    return { ok: true, status: 201,
      text: async () => JSON.stringify([{ id: 'evt-1' }]) };
  };
  const deps = { fetch: fetchFalso,
    env: { SUPABASE_URL: 'https://exemplo.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'chave-teste' } };
  const r1 = await historico.registrar({ id: 'evt-1',
    chaveIdempotencia: 'lote:1', tipo: 'whatsapp_auto_log',
    status: 'enviada' }, deps);
  assert.equal(r1.ok, true);
  const postsComConflito = () =>
    chamadas.filter((u) => u.includes('on_conflict=chave_idempotencia')).length;
  assert.equal(postsComConflito(), 1);
  const r2 = await historico.registrar({ id: 'evt-2',
    chaveIdempotencia: 'lote:2', tipo: 'whatsapp_auto_log',
    status: 'enviada' }, deps);
  assert.equal(r2.ok, true);
  assert.equal(postsComConflito(), 1,
    'segundo evento nao repete a requisicao condenada');
});

test('lote parado: denominador 40 (nao 61) e aviso em portugues', () => {
  const itens = Array.from({ length: 40 }, (_, i) => ({
    posicao: i, status: i === 0 ? 'enviada' : 'pendente',
    criado_em: '2027-01-01T21:59:55Z',
    atualizado_em: '2027-01-01T22:00:05Z',
    oferta: { _loteId: 'lucas-barbara:2027-01-01T21:59',
      titulo: 'Oferta ' + i } }));
  const filaAmanha = Array.from({ length: 60 }, () => ({ selecionada: true }));
  const r = resumirLoteAtual({ usuario: 'lucas-barbara', processando: false,
    intervaloSegundos: 240, fila: filaAmanha, itens,
    agora: '2027-01-01T22:08:00Z' });
  assert.equal(r.progresso.texto, '1/40');
  assert.equal(r.selecionadasNaFila, 60);
  assert.ok(r.avisoInterrompido);
  assert.match(r.avisoInterrompido.motivo, /parou de enviar/);
  assert.match(r.avisoInterrompido.acao, /Nao reenvie o lote inteiro/);
  const rodando = resumirLoteAtual({ processando: true, fila: [], itens });
  assert.equal(rodando.avisoInterrompido, null);
});

// ---- V2 (revisao CTO 01/01 22h36) ----
test('V2 compactacao: dadosComerciais.mensagem unica fonte nao se perde', () => {
  const cliente = carregarCliente();
  const p = { titulo: 'Oferta X', linkAfiliado: 'https://meli.la/x',
    dadosComerciais: { mensagem: '*Oferta X* unica fonte', preco: 10 } };
  const original = [{ p, selecionada: true }];
  const esperado = json(original);
  const fio = json({ fila: cliente.compactarFilaTransporte(original) });
  assert.equal(fio.fila[0].p.dadosComerciais.mensagem,
    '*Oferta X* unica fonte', 'unica fonte nao e omitida no fio');
  transporte.reidratarFilaTransporte(fio.fila);
  assert.deepEqual(fio.fila, esperado, 'igualdade integral round-trip');
  // Com outra fonte igual, omite e reidrata integral.
  const p2 = { titulo: 'Oferta Y', mensagemAprovada: 'msg igual',
    dadosComerciais: { mensagem: 'msg igual' } };
  const original2 = [{ p: p2, selecionada: true }];
  const esperado2 = json(original2);
  const fio2 = json({ fila: cliente.compactarFilaTransporte(original2) });
  assert.equal(fio2.fila[0].p.dadosComerciais.mensagem, undefined);
  transporte.reidratarFilaTransporte(fio2.fila);
  assert.deepEqual(fio2.fila, esperado2);
});

test('V2 historico: pre-checagem falhou = nao grava; duplicidade nao remove chave', async () => {
  const depsBase = { env: { SUPABASE_URL: 'https://exemplo.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'chave-teste' } };
  // 1) GET de pre-checagem falha -> nenhum POST.
  let posts = 0;
  const fetchGetFalha = async (url, opcoes) => {
    if ((opcoes.method || 'GET') === 'GET') {
      return { ok: false, status: 500,
        text: async () => JSON.stringify({ message: 'falha leitura' }) };
    }
    posts++;
    return { ok: true, status: 201, text: async () => '[]' };
  };
  await assert.rejects(historico.registrar({ id: 'evt-v2-1',
    chaveIdempotencia: 'v2:1', tipo: 'whatsapp_auto_log' },
    { ...depsBase, fetch: fetchGetFalha }));
  assert.equal(posts, 0, 'sem gravar diante de pre-checagem falha');
  // 2) POST duplicidade com chave -> confirma por leitura, sem
  //    regravar e sem corpo sem chave.
  const corpos = [];
  let leituras = 0;
  const fetchDuplicado = async (url, opcoes) => {
    if ((opcoes.method || 'GET') === 'GET') {
      leituras++;
      return { ok: true, status: 200,
        text: async () => leituras === 1 ? '[]' : '[{"id":"evt-v2-2"}]' };
    }
    corpos.push(JSON.parse(opcoes.body));
    return { ok: false, status: 409, text: async () => JSON.stringify({
      code: '23505',
      message: 'duplicate key value violates unique constraint chave_idempotencia' }) };
  };
  const r = await historico.registrar({ id: 'evt-v2-2',
    chaveIdempotencia: 'v2:2', tipo: 'whatsapp_auto_log' },
    { ...depsBase, fetch: fetchDuplicado });
  assert.equal(r.duplicado, true);
  assert.equal(corpos.length, 1, 'nao regrava apos duplicidade');
  assert.equal(corpos[0].chave_idempotencia, 'v2:2', 'chave preservada');
});

test('V2 alerta: zero envios interrompido alerta; pausa/cancelamento nao', () => {
  const itens = Array.from({ length: 5 }, (_, i) => ({
    posicao: i, status: 'pendente', criado_em: '2027-01-01T21:59:55Z',
    oferta: { _loteId: 'lucas-barbara:zero', titulo: 'Oferta ' + i } }));
  const zero = resumirLoteAtual({ processando: false, fila: [], itens });
  assert.equal(zero.enviadas, 0);
  assert.ok(zero.avisoInterrompido, 'zero envios tambem alerta');
  const pausado = resumirLoteAtual({ processando: false, pausado: true,
    fila: [], itens });
  assert.equal(pausado.avisoInterrompido, null, 'pausa voluntaria nao alerta');
  const cancelado = resumirLoteAtual({ processando: false, cancelado: true,
    fila: [], itens });
  assert.equal(cancelado.avisoInterrompido, null,
    'cancelamento voluntario nao alerta');
  const itensCancelados = itens.map((i) => ({ ...i, status: 'cancelado' }));
  const soCancelados = resumirLoteAtual({ processando: false, fila: [],
    itens: itensCancelados });
  assert.equal(soCancelados.avisoInterrompido, null);
});
// ---- V3 (fechamento CTO 01/01 22h54) ----
test('V3 historico: resposta vazia/incerta confirma pela chave', async () => {
  const depsBase = { env: { SUPABASE_URL: 'https://exemplo.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'chave-teste' } };
  // Mocks distinguem leitura antes/depois do POST, sem depender
  // do estado do modulo (com ou sem indice de chave).
  // 1) POST 201 com representacao vazia, evento existe na chave:
  //    sucesso somente apos confirmacao.
  let leituras1 = 0; let post1 = false;
  const fetchVazioExiste = async (url, opcoes) => {
    if ((opcoes.method || 'GET') === 'GET') {
      leituras1++;
      return { ok: true, status: 200,
        text: async () => post1 ? '[{"id":"evt-v3-1"}]' : '[]' };
    }
    post1 = true;
    return { ok: true, status: 201, text: async () => '[]' };
  };
  const r1 = await historico.registrar({ id: 'evt-v3-1',
    chaveIdempotencia: 'v3:1', tipo: 'whatsapp_auto_log' },
    { ...depsBase, fetch: fetchVazioExiste });
  assert.equal(r1.ok, true);
  assert.equal(r1.confirmadoPorChave, true);
  assert.ok(post1 && leituras1 >= 1, 'confirmou pela chave apos POST vazio');
  // 2) POST com corpo vazio (dados nulos) e evento ausente na
  //    chave: falha de persistencia, nunca sucesso.
  const fetchVazioAusente = async (url, opcoes) => {
    if ((opcoes.method || 'GET') === 'GET') {
      return { ok: true, status: 200, text: async () => '[]' };
    }
    return { ok: true, status: 201, text: async () => '' };
  };
  await assert.rejects(historico.registrar({ id: 'evt-v3-2',
    chaveIdempotencia: 'v3:2', tipo: 'whatsapp_auto_log' },
    { ...depsBase, fetch: fetchVazioAusente }),
    (erro) => erro.codigo === 'historico_persistencia_nao_confirmada');
  // 3) Confirmacao incerta (leitura falha apos POST vazio):
  //    propaga, nao declara sucesso.
  let post3 = false;
  const fetchConfirmacaoFalha = async (url, opcoes) => {
    if ((opcoes.method || 'GET') === 'GET') {
      if (!post3) {
        return { ok: true, status: 200, text: async () => '[]' };
      }
      return { ok: false, status: 500,
        text: async () => JSON.stringify({ message: 'falha leitura' }) };
    }
    post3 = true;
    return { ok: true, status: 201, text: async () => 'null' };
  };
  await assert.rejects(historico.registrar({ id: 'evt-v3-3',
    chaveIdempotencia: 'v3:3', tipo: 'whatsapp_auto_log' },
    { ...depsBase, fetch: fetchConfirmacaoFalha }));
});
