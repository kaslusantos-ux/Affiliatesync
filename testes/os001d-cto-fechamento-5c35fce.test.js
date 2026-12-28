'use strict';
const { evidenciaTeste } = require('./evidencia-teste'); // CTO-02
/* Fechamento CTO sobre 5c35fce: aprovacao explicita sem retry
   automatico, selecao bloqueada, titularidade createLink,
   concorrencia do rebaixamento e servidor sem titularidade. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const fila = require('../filaUsuario');
const registro = require('../registroOperacional');
const envioSeguro = require('../envioSeguro');
const os = require('node:os');
const credenciais = require('../credenciaisUsuario');

const raiz = path.join(__dirname, '..');
const ler = (rel) => fs.readFileSync(path.join(raiz, rel), 'utf8');

function produto(id, extra) {
  return Object.assign({
    titulo: 'Produto ' + id, marketplace: 'mercadolivre',
    itemId: id, preco: 59.9, imagem: 'https://x/foto.jpg',
    linkAfiliado: 'https://meli.la/' + id.toLowerCase(),
    rotuloPreco: 'Por R$ 59,90',
    mensagemPronta: '*Produto ' + id + '*\n\nPor *R$ 59,90*\n\n' +
      'https://meli.la/' + id.toLowerCase(),
    precoSnapshot: { precoCentavos: 5990, tipoPreco: 'por',
      linkAfiliado: 'https://meli.la/' + id.toLowerCase() }
  }, extra || {});
}

function criarInterface() {
  const elementos = {
    app: { innerHTML: '', setAttribute() {} },
    overlay: { innerHTML: '', querySelector: () => null,
      querySelectorAll: () => [] },
    toast: { textContent: '', style: {} }
  };
  const rede = { previas: 0, aprovacoes: 0, falharAprovacao: new Set(),
    mensagens: new Map() };
  function resposta(status, dados) {
    return { ok: status >= 200 && status < 300, status,
      json: async () => dados };
  }
  async function fetchStub(rota, init) {
    const metodo = (init && init.method) || 'GET';
    const corpo = init && init.body ? JSON.parse(init.body) : {};
    if (rota === '/api/contas/eu') return resposta(200,
      { conta: { login: 'lucas-barbara', id: 'lucas-barbara', admin: true } });
    if (rota === '/api/whatsapp-auto/fila' && metodo === 'GET') {
      return resposta(200, { usuario: 'lucas-barbara', fila: [],
        atualizadoEm: '2026-12-27T00:00:00.000Z' });
    }
    if (rota === '/api/whatsapp-auto/fila' && metodo === 'PUT') {
      return resposta(200, { usuario: 'lucas-barbara', fila: corpo.fila,
        atualizadoEm: new Date().toISOString() });
    }
    if (rota === '/api/modelos-mensagens/previsualizar-oferta') {
      rede.previas += 1;
      const mensagemFinal = '*Produto ' + corpo.oferta.itemId +
        '*\n\nPor *R$ 59,90*\n\n' + corpo.oferta.linkAfiliado;
      const previaId = 'previa-' + corpo.oferta.itemId + '-' + rede.previas;
      rede.mensagens.set(previaId, mensagemFinal);
      return resposta(200, { previaId, mensagemFinal });
    }
    if (rota === '/api/ofertas/aprovar') {
      rede.aprovacoes += 1;
      if (rede.falharAprovacao.has(corpo.oferta.itemId)) {
        return resposta(409, { erro: 'preco alterado; nova revisao' });
      }
      return resposta(200, { oferta: Object.assign({}, corpo.oferta, {
        aprovacaoId: 'apr-' + corpo.oferta.itemId,
        mensagemAprovada: rede.mensagens.get(corpo.previaId)
      }) });
    }
    return resposta(404, { erro: 'rota nao simulada: ' + rota });
  }
  const contexto = {
    console, setTimeout, clearTimeout, setInterval, clearInterval,
    URLSearchParams, Promise, Date, JSON, Math, Set, Map,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    document: {
      hidden: false,
      documentElement: { dataset: {}, style: { setProperty() {} } },
      addEventListener() {},
      getElementById: (id) => elementos[id] || null,
      querySelector: () => null, querySelectorAll: () => [],
      createElement: () => ({ style: {}, select() {}, remove() {} }),
      body: { appendChild() {} }
    },
    location: { hash: '', pathname: '/', search: '', href: '/' },
    history: { replaceState() {} }, navigator: {},
    addEventListener() {}, scrollTo() {}, fetch: fetchStub,
    FormData: class { get() { return ''; } }, Blob: class {},
    URL: { createObjectURL: () => '', revokeObjectURL() {} }
  };
  contexto.window = contexto;
  contexto.globalThis = contexto;
  vm.createContext(contexto);
  for (const rel of ['public/js/fila-usuario.js',
    'public/js/garimpo-enviados.js', 'public/js/misturar-categorias.js',
    'public/js/app/core.js', 'public/js/app/operacao.js']) {
    vm.runInContext(ler(rel), contexto, { filename: rel });
  }
  const A = contexto.window.AffiliateSyncApp;
  const Op = contexto.window.AffiliateSyncOperacao;
  const E = A.estado;
  E.conta = { login: 'lucas-barbara', id: 'lucas-barbara', admin: true };
  E.escolhaModelo = { tipo: 'sem' };
  E.carregando = false;
  return { contexto, elementos, rede, A, Op, E };
}

function itemFila(p) {
  return { p, oferta: p, selecionada: true, estado: 'pendente',
    titulo: p.titulo, msg: p.mensagemPronta };
}

test('aprovacao sem previa exibida so mostra previa; segundo toque aprova', async () => {
  const ui = criarInterface();
  ui.E.fila = [itemFila(produto('MLB1111111111'))];
  await ui.Op.aprovarSelecionadas();
  assert.equal(ui.rede.previas, 1);
  assert.equal(ui.rede.aprovacoes, 0, 'nao aprova mensagem nao conferida');
  assert.equal(ui.E.fila[0].aprovacaoId, undefined);
  const exibida = ui.E.previas[0].mensagemFinal;
  await ui.Op.aprovarSelecionadas();
  assert.equal(ui.rede.previas, 1, 'nao gera nova previa no segundo toque');
  assert.equal(ui.rede.aprovacoes, 1);
  assert.equal(ui.E.fila[0].mensagemAprovada, exibida);
});

test('falha de aprovacao nao gera nova previa nem aprova outra mensagem; demais seguem', async () => {
  const ui = criarInterface();
  ui.E.fila = [itemFila(produto('MLB1111111111')),
    itemFila(produto('MLB2222222222'))];
  ui.rede.falharAprovacao.add('MLB1111111111');
  const previas = await ui.Op.revisarSelecionadas();
  assert.equal(ui.rede.previas, 2);
  await ui.Op.aprovarSelecionadas();
  assert.equal(ui.rede.previas, 2, 'sem retry com nova previa');
  assert.equal(ui.rede.aprovacoes, 2, 'uma tentativa por oferta exibida');
  assert.equal(ui.E.fila[0].aprovacaoId, undefined);
  assert.equal(ui.E.fila[1].aprovacaoId, 'apr-MLB2222222222');
  assert.equal(ui.E.fila[1].mensagemAprovada, previas[1].mensagemFinal);
});

test('bloqueado nao seleciona auto/manual, contador e botao so elegiveis', async () => {
  const ui = criarInterface();
  const bloqueado = produto('MLB3333333333', {
    selecionavel: false, titularidadeComprovada: false,
    motivoBloqueio: 'Não selecionável: titularidade não comprovada.'
  });
  const elegivel = produto('MLB4444444444', {
    selecionavel: true, titularidadeComprovada: true });
  ui.E.produtos = [bloqueado, elegivel];
  ui.E.escolhidos = new Set(['0', '1']);
  ui.E.pagina = 'garimpo';
  assert.equal(ui.Op.produtoElegivelGarimpo(bloqueado), false);
  assert.equal(ui.Op.escolhidosElegiveis().length, 1);
  ui.A.render();
  const html = ui.elementos.app.innerHTML;
  assert.match(html, /<strong>1<\/strong> selecionada\(s\)/);
  assert.doesNotMatch(html, /<strong>2<\/strong> selecionada\(s\)/);
  const r = await ui.Op.adicionarProdutos([bloqueado]);
  assert.equal(r.adicionadas, 0);
  assert.equal(ui.E.fila.length, 0);
  ui.E.escolhidos = new Set(['0']);
  ui.A.render();
  assert.match(ui.elementos.app.innerHTML, /<strong>0<\/strong> selecionada\(s\)/);
  assert.match(ui.elementos.app.innerHTML,
    /data-action="produtos-adicionar" disabled/);
});

test('servidor desmarca e bloqueia item sem titularidade salva na fila', async () => {
  const p = produto('MLB5555555555', {
    titularidadeComprovada: false, selecionavel: false,
    aprovacaoId: 'apr-invalida', mensagemAprovada: 'x' });
  const [saneado] = await fila.sanearAprovacoes(
    [itemFila(p)], 'lucas-barbara',
    { arquivo: '/tmp/registro-cto-inexistente.json', env: {} });
  assert.equal(saneado.selecionada, false);
  assert.equal(saneado.aprovacaoId, undefined);
  assert.equal(saneado.exigeNovaAprovacao, true);
  assert.equal(fila.resumoFila([saneado]).aprovadas, 0);
});


async function servicoComAprovado(usuario, id, aprovacaoId) {
  const arquivo = path.join(os.tmpdir(),
    'registro-cto-' + usuario + '.json');
  const p = produto(id, { titularidadeComprovada: true,
    selecionavel: true, aprovacaoId,
    mensagemAprovada: null });
  p.mensagemAprovada = p.mensagemPronta;
  p.precoSnapshot = { versao: 'os001b-1', usuario,
    marketplace: 'mercadolivre', anuncioId: id, catalogoId: null,
    titulo: p.titulo, precoCentavos: 5990, precoOriginalCentavos: null,
    faixaCentavos: null, tipoPreco: 'por', percentualOff: null,
    condicaoPagamento: null, precoAlternativoCentavos: null,
    fonte: 'pagina-ml', consultadoEm: '2026-12-27T12:00:00.000Z',
    linkAfiliado: p.linkAfiliado };
  await registro.salvarLink({ link: p.linkAfiliado, usuario,
    marketplace: 'mercadolivre', itemId: id,
    ...evidenciaTeste(p.linkAfiliado, usuario, id) },
    { arquivo, env: {} });
  const aprovada = await envioSeguro.registrarAprovacaoServidor(
    p, usuario, { arquivo, env: {} });
  const servico = fila.__test.criarServicoFila(
    { registroOpcoes: { arquivo, env: {} } });
  const item = itemFila(aprovada);
  item.aprovacaoId = aprovada.aprovacaoId;
  item.mensagemAprovada = aprovada.mensagemAprovada;
  item.precoSnapshot = aprovada.precoSnapshot;
  item.msg = aprovada.mensagemAprovada;
  return { servico, item, aprovacaoId: aprovada.aprovacaoId };
}

test('rebaixamento CAS preserva alteracao concorrente de outro item', async () => {
  const usuario = 'teste-cas-' + Date.now();
  const { servico, item: aprovado, aprovacaoId } =
    await servicoComAprovado(usuario, 'MLB6666666666', 'apr-cas');
  const outro = itemFila(produto('MLB7777777777'));
  const salva = await servico.salvarFila(usuario, [aprovado, outro]);
  assert.equal(salva.fila[0].aprovacaoId, aprovacaoId);
  const filaConcorrente = JSON.parse(JSON.stringify(salva.fila));
  filaConcorrente[1].titulo = 'Titulo concorrente preservado';
  filaConcorrente[1].p.titulo = 'Titulo concorrente preservado';
  await servico.salvarFila(usuario, filaConcorrente);
  const r = await servico.rebaixarAprovacoes(usuario, [{
    aprovacaoId, codigo: 'identidade_divergente',
    exigeNovaAprovacao: true, motivo: 'identidade divergente comprovada'
  }]);
  assert.deepEqual(r.rebaixadas, [aprovacaoId]);
  assert.equal(r.fila[0].aprovacaoId, undefined);
  assert.equal(r.fila[1].p.titulo, 'Titulo concorrente preservado');
});

test('rebaixamento nao derruba nova aprovacao concorrente do mesmo item', async () => {
  const usuario = 'teste-cas2-' + Date.now();
  const { servico, item, aprovacaoId } =
    await servicoComAprovado(usuario, 'MLB8888888888', 'apr-nova');
  await servico.salvarFila(usuario, [item]);
  const r = await servico.rebaixarAprovacoes(usuario, [{
    aprovacaoId: 'apr-antiga', codigo: 'identidade_nao_confirmada',
    exigeNovaAprovacao: true
  }]);
  assert.deepEqual(r.rebaixadas, []);
  assert.equal(r.fila[0].aprovacaoId, aprovacaoId);
});

test('cookie ML nao e truncado e duplicado usa ultimo par', () => {
  const longo = 'ssid=abc; _csrf=xyz; outro=' + 'x'.repeat(15000) +
    '; ssid=final';
  const normalizado = credenciais.normalizarCookieMl(longo);
  assert.ok(normalizado.includes('outro=' + 'x'.repeat(15000)));
  assert.ok(normalizado.includes('ssid=final'));
  assert.ok(!normalizado.includes('ssid=abc'));
});

test('createLink diagnostico e registro obrigatorio no codigo', () => {
  const api = ler('mercadolivreApi.js');
  assert.ok(api.includes('diagnosticoTitularidade'));
  assert.ok(api.includes('createLink_http_'));
  assert.ok(api.includes('registro_sem_identidade'));
  assert.ok(api.includes('identidadeEsperada'));
  assert.ok(api.includes('redirect_regenerado_divergente'));
  assert.ok(!api.includes('var novaPrevia'));
  const op = ler('public/js/app/operacao.js');
  assert.ok(!op.includes('var novaPrevia'));
  assert.ok(op.includes('produtoElegivelGarimpo'));
  assert.ok(ler('public/index.html').includes('os001d-integral-30'));
});
