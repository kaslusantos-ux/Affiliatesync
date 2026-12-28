'use strict';
/* OS-001D ocorrencias da validacao operacional de 9dcb2eb:
   1) botao (+) com garimpo por palavra-chave, link e loja
      reutilizando os controles existentes do Garimpo;
   2) Aparencia: persistir antes de aplicar, tres temas, tres
      fontes, Normal/Grande, preservacao apos recarregar e novo
      login, isolamento entre contas e legado sem dono ignorado.
   Interface real em VM; sem disparo real. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const raiz = path.join(__dirname, '..');
const ler = (rel) => fs.readFileSync(path.join(raiz, rel), 'utf8');
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

function criarInterface(opcoes) {
  const opts = opcoes || {};
  const armazenamento = opts.armazenamento ||
    new Map(Object.entries(opts.legado || {}));
  const foco = { ultimo: null };
  const campos = {};
  function campo(id) {
    if (!campos[id]) {
      campos[id] = {
        id, value: '',
        focus() { foco.ultimo = id; },
        select() {}, scrollIntoView() {}
      };
    }
    return campos[id];
  }
  const elementos = {
    app: { innerHTML: '', setAttribute() {} },
    overlay: {
      innerHTML: '',
      querySelector: () => null, querySelectorAll: () => []
    },
    toast: { textContent: '', style: {} }
  };
  const ouvintes = {};
  const estadoRede = { usuario: opts.usuario || 'lucas-barbara' };
  const falhasGravacao = new Set(opts.falhasGravacao || []);
  function resposta(status, dados) {
    return { ok: status >= 200 && status < 300, status,
      json: async () => dados };
  }
  async function fetchStub(rota) {
    const usuario = estadoRede.usuario;
    if (rota === '/api/contas/eu') {
      return resposta(200, { conta: {
        login: usuario, id: usuario,
        nome: usuario === 'mariana' ? 'Mariana' : 'Lucas',
        admin: usuario === 'lucas-barbara' } });
    }
    if (rota === '/api/whatsapp-auto/fila') {
      return resposta(200, { usuario, fila: [],
        atualizadoEm: '2026-12-27T00:00:00.000Z' });
    }
    const fixas = {
      '/api/homologacao/status': { homologacao: true },
      '/api/whatsapp-auto/status': { conectado: false },
      '/api/whatsapp-auto/grupos': { grupos: [] },
      '/api/whatsapp-auto/lote-atual': { ok: true, total: 0, itens: [] },
      '/api/whatsapp-auto/log': { log: [] },
      '/api/meu-whatsapp': { conectado: false, grupos: [] },
      '/api/minhas-credenciais': { status: {} },
      '/api/shopee/status': { conectado: false },
      '/api/modelos-mensagens': { modelos: [] },
      '/api/meus-links': { links: [] },
      '/api/disparos/bloqueio-global': { bloqueioGlobal: false },
      '/api/mercadolivre/oauth/status': { autorizado: false },
      '/api/contas': { contas: [] }
    };
    if (Object.prototype.hasOwnProperty.call(fixas, rota)) {
      return resposta(200, fixas[rota]);
    }
    return resposta(404, { erro: 'rota nao simulada: ' + rota });
  }
  const contexto = {
    console, setTimeout, clearTimeout, setInterval, clearInterval,
    URLSearchParams, Promise, Date, JSON, Math, Set, Map,
    localStorage: {
      getItem: (k) => armazenamento.has(k) ? armazenamento.get(k) : null,
      setItem: (k, v) => {
        if (falhasGravacao.has(k)) throw new Error('quota');
        armazenamento.set(k, String(v));
      },
      removeItem: (k) => armazenamento.delete(k)
    },
    document: {
      hidden: false,
      documentElement: { dataset: {}, style: { setProperty() {} } },
      addEventListener: (tipo, fn) => { ouvintes[tipo] = fn; },
      getElementById: (id) => elementos[id] || campo(id),
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: () => ({ style: {}, select() {}, remove() {} }),
      body: { appendChild() {} }
    },
    location: { hash: '', pathname: '/', search: '', href: '/' },
    history: { replaceState() {} },
    navigator: {},
    addEventListener() {},
    scrollTo() {},
    fetch: fetchStub,
    FormData: class { get() { return ''; } },
    Blob: class {},
    URL: { createObjectURL: () => '', revokeObjectURL() {} }
  };
  contexto.window = contexto;
  contexto.globalThis = contexto;
  vm.createContext(contexto);
  for (const rel of [
    'public/js/fila-usuario.js', 'public/js/garimpo-enviados.js',
    'public/js/misturar-categorias.js', 'public/js/app/core.js',
    'public/js/app/operacao.js', 'public/js/app/gestao.js',
    'public/js/app/configuracoes.js'
  ]) {
    vm.runInContext(ler(rel), contexto, { filename: rel });
  }
  function clicar(acao, valor) {
    const btn = { dataset: { action: acao, valor } };
    ouvintes.click({ target: {
      closest: (seletor) => seletor === '[data-action]' ? btn : null } });
  }
  function trocar(change, value) {
    const campoSel = { dataset: { change }, value };
    ouvintes.change({ target: {
      closest: (seletor) => seletor === '[data-change]' ? campoSel : null } });
    return campoSel;
  }
  return { contexto, armazenamento, elementos, estadoRede, foco,
    clicar, trocar, falhasGravacao };
}

test('botao +: palavra-chave, link e loja levam aos controles existentes do Garimpo', async () => {
  const ui = criarInterface();
  const A = ui.contexto.window.AffiliateSyncApp;
  const E = A.estado;
  await A.carregarTudo();
  await esperar(20);
  assert.match(ui.elementos.app.innerHTML, /data-action="acesso-rapido"/,
    'botao + da navegacao abre o acesso rapido');

  const esperado = [
    ['termo', 'garimpo-termo', 'Garimpar por palavra-chave'],
    ['link', 'garimpo-link', 'Garimpar pelo link'],
    ['loja', 'garimpo-loja', 'Garimpar pela loja']
  ];
  for (const [modo, idCampo, rotulo] of esperado) {
    E.pagina = 'inicio';
    E.garTab = 'fila';
    ui.clicar('acesso-rapido');
    assert.match(ui.elementos.overlay.innerHTML, new RegExp(rotulo),
      'menu + oferece ' + rotulo);
    assert.equal((ui.elementos.overlay.innerHTML
      .match(/data-action="garimpo-rapido"/g) || []).length, 3,
      'menu + tem exatamente as tres opcoes');
    ui.clicar('garimpo-rapido', modo);
    assert.equal(E.pagina, 'garimpo');
    assert.equal(E.garTab, 'descobrir');
    assert.equal(ui.elementos.overlay.innerHTML, '', 'menu fecha');
    assert.equal(ui.foco.ultimo, idCampo,
      'foco no controle existente ' + idCampo);
    assert.match(ui.elementos.app.innerHTML,
      new RegExp('id="' + idCampo + '"'),
      'controle existente renderizado: ' + idCampo);
  }
  // Os tres formularios existentes continuam sendo o mecanismo.
  for (const form of ['garimpo-busca', 'garimpo-link', 'garimpo-loja']) {
    assert.match(ui.elementos.app.innerHTML,
      new RegExp('data-form="' + form + '"'), 'formulario ' + form);
  }
});

test('aparencia: persiste antes de aplicar, temas/fontes/tamanhos e preservacao', async () => {
  const ui = criarInterface({ legado: {
    affiliatesyncTema: 'white',
    affiliatesyncTipografia: 'roboto',
    affiliatesyncTamanhoFonte: 'grande'
  } });
  const A = ui.contexto.window.AffiliateSyncApp;
  const E = A.estado;
  const html = ui.contexto.document.documentElement;
  await A.carregarTudo();
  await esperar(20);
  assert.deepEqual({ ...E.aparencia },
    { tema: 'neon', fonte: 'original', tamanho: 'normal' },
    'legado sem dono nao e atribuido a conta');

  for (const tema of ['black', 'white', 'neon']) {
    ui.clicar('tema', tema);
    assert.equal(ui.armazenamento.get(
      'affiliatesyncTema:lucas-barbara'), tema, 'tema persistido');
    assert.equal(html.dataset.theme, tema, 'tema aplicado apos persistir');
    assert.equal(E.aparencia.tema, tema);
  }
  for (const fonte of ['inter', 'roboto', 'original']) {
    ui.trocar('fonte', fonte);
    assert.equal(ui.armazenamento.get(
      'affiliatesyncTipografia:lucas-barbara'), fonte);
    assert.equal(html.dataset.font, fonte);
    assert.equal(E.aparencia.fonte, fonte);
  }
  for (const tamanho of ['grande', 'normal', 'grande']) {
    ui.trocar('tamanho', tamanho);
    assert.equal(ui.armazenamento.get(
      'affiliatesyncTamanhoFonte:lucas-barbara'), tamanho);
    assert.equal(html.dataset.fontSize, tamanho);
  }
  ui.clicar('tema', 'white');
  ui.trocar('fonte', 'inter');

  // Atualizar a pagina: nova interface, mesmo armazenamento.
  const ui2 = criarInterface({ armazenamento: ui.armazenamento });
  const A2 = ui2.contexto.window.AffiliateSyncApp;
  await A2.carregarTudo();
  await esperar(20);
  assert.deepEqual({ ...A2.estado.aparencia },
    { tema: 'white', fonte: 'inter', tamanho: 'grande' },
    'preferencia preservada apos recarregar');
  assert.equal(ui2.contexto.document.documentElement.dataset.theme, 'white');

  // Navegar nao perde a preferencia.
  A2.ir('garimpo'); A2.ir('config');
  assert.equal(A2.estado.aparencia.tema, 'white');

  // Outro usuario no mesmo navegador nao herda a preferencia.
  ui2.estadoRede.usuario = 'mariana';
  await A2.carregarTudo();
  await esperar(20);
  assert.deepEqual({ ...A2.estado.aparencia },
    { tema: 'neon', fonte: 'original', tamanho: 'normal' },
    'isolamento entre contas no mesmo navegador');
  ui2.clicar('tema', 'black');
  assert.equal(ui.armazenamento.get('affiliatesyncTema:mariana'), 'black');
  assert.equal(ui.armazenamento.get(
    'affiliatesyncTema:lucas-barbara'), 'white',
    'preferencia da outra conta intacta');

  // Novo login da primeira conta restaura a preferencia dela.
  ui2.estadoRede.usuario = 'lucas-barbara';
  await A2.carregarTudo();
  await esperar(20);
  assert.deepEqual({ ...A2.estado.aparencia },
    { tema: 'white', fonte: 'inter', tamanho: 'grande' },
    'preferencia preservada apos novo login');
});

test('aparencia: falha de persistencia nao aplica nem finge sucesso', async () => {
  const ui = criarInterface({
    falhasGravacao: ['affiliatesyncTema:lucas-barbara',
      'affiliatesyncTipografia:lucas-barbara']
  });
  const A = ui.contexto.window.AffiliateSyncApp;
  const E = A.estado;
  const html = ui.contexto.document.documentElement;
  await A.carregarTudo();
  await esperar(20);
  assert.throws(() => A.definirAparencia({ tema: 'white' }),
    /Não foi possível salvar a preferência/);
  assert.equal(html.dataset.theme, 'neon', 'nada aplicado sem persistir');
  assert.equal(E.aparencia.tema, 'neon');
  assert.ok(!ui.armazenamento.has('affiliatesyncTema:lucas-barbara'));

  // Seletor volta ao valor real quando a gravacao falha.
  const campo = ui.trocar('fonte', 'inter');
  assert.equal(campo.value, 'original', 'seletor revertido');
  assert.match(ui.elementos.overlay.innerHTML,
    /Não foi possível salvar a preferência/,
    'erro claro apresentado, sem sucesso falso');
  assert.equal(E.aparencia.fonte, 'original');
});

test('fontes Inter e Roboto sao carregadas de verdade', () => {
  const index = ler('public/index.html');
  assert.match(index, /fonts\.googleapis\.com\/css2\?family=Inter/);
  assert.match(index, /family=Roboto/);
  assert.match(index, /display=swap/);
  const css = ler('public/css/prototipo.css');
  assert.match(css, /html\[data-font=inter\]\{--font:Inter/);
  assert.match(css, /html\[data-font=roboto\]\{--font:Roboto/);
  assert.match(css, /html\[data-font-size=grande\]\{font-size:17px\}/);
});
