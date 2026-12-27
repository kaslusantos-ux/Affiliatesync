'use strict';
// OS-001D fechamento pontual (referencia d392df5): tres achados do CTO
// exercitados pelo fluxo REAL da interface (DOM de os001d-interface.js
// + aprovarSelecionadasExplicito de public/index.html) contra servidor
// HTTP real em homologacao. Nenhum disparo real; producao intocada.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const vm = require('node:vm');
const { spawn } = require('node:child_process');

const modelos = require('../modelosMensagens');
const motor = require('../precoMotor');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'affiliatesync-os001d-pontual-'));
const SENHA = 'senha-teste-os001d-pontual';
const PORTA = 39000 + (process.pid % 1000);
let filho = null;
const ofertaBase = {
  titulo: 'Fone Pontual', marketplace: 'mercadolivre', itemId: 'MLB321',
  shopId: 'loja1', preco: 67.6, linkAfiliado: 'https://meli.la/pontual'
};

function cookieSessao(contaId) {
  const payload = Buffer.from(JSON.stringify({
    exp: Date.now() + 3600000, conta: { id: contaId }
  })).toString('base64url');
  const assinatura = crypto.createHmac('sha256', SENHA).update(payload).digest('base64url');
  return 'affiliatesync_session=' + encodeURIComponent(payload + '.' + assinatura);
}
async function chamar(metodo, rota, contaId, corpo) {
  const r = await fetch('http://127.0.0.1:' + PORTA + rota, {
    method: metodo,
    headers: { 'content-type': 'application/json', cookie: cookieSessao(contaId) },
    body: corpo === undefined ? undefined : JSON.stringify(corpo)
  });
  const texto = await r.text();
  let json = null; try { json = JSON.parse(texto); } catch (e) {}
  return { status: r.status, json, texto };
}
async function esperarServidor() {
  const limite = Date.now() + 20000;
  for (;;) {
    try {
      const r = await chamar('GET', '/api/homologacao/status', 'lucas-barbara');
      if (r.status === 200) return;
    } catch (e) {}
    if (Date.now() > limite) throw new Error('servidor de teste nao subiu');
    await new Promise((r) => setTimeout(r, 250));
  }
}
async function esperar(condicao, rotulo) {
  const limite = Date.now() + 10000;
  while (!condicao()) {
    if (Date.now() > limite) throw new Error('tempo esgotado esperando: ' + rotulo);
    await new Promise((r) => setTimeout(r, 25));
  }
}

// --- DOM minimo suficiente para executar a interface real ---
class Elemento {
  constructor(tag) {
    this.tagName = String(tag || 'div').toUpperCase();
    this.children = []; this.options = []; this.dataset = {}; this.style = {};
    this.className = ''; this.id = ''; this.textContent = ''; this.value = '';
    this.checked = false; this.hidden = false; this.parentNode = null;
    this.nextSibling = null; this.listeners = {}; this.onclick = null;
    this._html = '';
    this.classList = {
      toggle: (classe, forcar) => {
        const atual = new Set(this.className.split(/\s+/).filter(Boolean));
        if (forcar) atual.add(classe); else atual.delete(classe);
        this.className = Array.from(atual).join(' ');
      },
      add: (classe) => { if (!this.className.includes(classe)) this.className += ' ' + classe; },
      remove: () => {}, contains: (classe) => this.className.split(/\s+/).includes(classe)
    };
  }
  set innerHTML(html) {
    this._html = String(html);
    this.children = []; this.options = [];
    const re = /<(button|input|textarea|select|option|div|label|span|section|h2|h3|p)\b([^>]*)>/gi;
    let m;
    let ultimoSelect = null;
    while ((m = re.exec(this._html))) {
      const attrs = m[2] || '';
      const id = (attrs.match(/\bid="([^"]+)"/) || [])[1];
      const classe = (attrs.match(/\bclass="([^"]+)"/) || [])[1];
      const acao = (attrs.match(/\bdata-acao="([^"]+)"/) || [])[1];
      if (!id && !acao && !(classe && classe.includes('os001d-theme-card')) &&
          m[1].toLowerCase() !== 'option') continue;
      const filhoEl = new Elemento(m[1]);
      if (id) filhoEl.id = id;
      if (classe) filhoEl.className = classe;
      if (acao) filhoEl.dataset.acao = acao;
      const dataId = (attrs.match(/\bdata-id="([^"]+)"/) || [])[1];
      if (dataId) filhoEl.dataset.id = dataId;
      const tema = (attrs.match(/\bdata-tema="([^"]+)"/) || [])[1];
      if (tema) filhoEl.dataset.tema = tema;
      const valor = (attrs.match(/\bvalue="([^"]*)"/) || [])[1];
      if (valor != null) filhoEl.value = valor;
      filhoEl.checked = /\bchecked\b/.test(attrs);
      if (filhoEl.tagName === 'SELECT') ultimoSelect = filhoEl;
      if (filhoEl.tagName === 'OPTION' && ultimoSelect) {
        filhoEl.parentNode = ultimoSelect;
        ultimoSelect.children.push(filhoEl);
        ultimoSelect.options.push(filhoEl);
        if (!ultimoSelect.value) ultimoSelect.value = filhoEl.value;
        continue;
      }
      filhoEl.parentNode = this;
      this.children.push(filhoEl);
    }
    if (this.tagName === 'SELECT' && this.options.length && !this.value) {
      this.value = this.options[0].value;
    }
  }
  get innerHTML() { return this._html; }
  setAttribute(nome, valor) { this.dataset[nome] = valor; }
  getAttribute(nome) { return this.dataset[nome] || null; }
  addEventListener(tipo, fn) {
    (this.listeners[tipo] = this.listeners[tipo] || []).push(fn);
  }
  dispatch(tipo) {
    const evento = {
      target: this, preventDefault() {}, stopImmediatePropagation() {}
    };
    (this.listeners[tipo] || []).forEach((fn) => fn(evento));
    if (tipo === 'click' && typeof this.onclick === 'function') this.onclick(evento);
  }
  appendChild(filhoEl) {
    if (filhoEl.parentNode) {
      const i = filhoEl.parentNode.children.indexOf(filhoEl);
      if (i >= 0) filhoEl.parentNode.children.splice(i, 1);
    }
    filhoEl.parentNode = this;
    this.children.push(filhoEl);
    if (this.tagName === 'SELECT' && filhoEl.tagName === 'OPTION') {
      this.options.push(filhoEl);
    }
    this.children.forEach((c, j) => { c.nextSibling = this.children[j + 1] || null; });
    return filhoEl;
  }
  insertBefore(filhoEl, ref) {
    if (filhoEl.parentNode) {
      const i = filhoEl.parentNode.children.indexOf(filhoEl);
      if (i >= 0) filhoEl.parentNode.children.splice(i, 1);
    }
    const i = ref ? this.children.indexOf(ref) : -1;
    filhoEl.parentNode = this;
    if (i >= 0) this.children.splice(i, 0, filhoEl); else this.children.push(filhoEl);
    this.children.forEach((c, j) => { c.nextSibling = this.children[j + 1] || null; });
    return filhoEl;
  }
  remove() {
    if (this.parentNode) {
      const i = this.parentNode.children.indexOf(this);
      if (i >= 0) this.parentNode.children.splice(i, 1);
    }
    this.parentNode = null;
  }
  buscar(predicado, saida) {
    const lista = saida || [];
    for (const filhoEl of this.children) {
      if (predicado(filhoEl)) lista.push(filhoEl);
      filhoEl.buscar(predicado, lista);
    }
    return lista;
  }
  querySelector(seletor) {
    if (seletor.startsWith('#')) {
      return this.buscar((el) => el.id === seletor.slice(1))[0] || null;
    }
    if (seletor.startsWith('.')) {
      return this.buscar((el) => el.className.split(/\s+/).includes(seletor.slice(1)))[0] || null;
    }
    return this.buscar((el) => el.tagName === seletor.toUpperCase())[0] || null;
  }
  querySelectorAll(seletor) {
    if (seletor.startsWith('.')) {
      return this.buscar((el) => el.className.split(/\s+/).includes(seletor.slice(1)));
    }
    return this.buscar((el) => el.tagName === seletor.toUpperCase());
  }
}

let contexto = null;
let requisicoes = [];
let avisos = [];
let modeloA = null;
let modeloB = null;

function montarInterface() {
  requisicoes = []; avisos = [];
  const paiLotes = new Elemento('div');
  const controles = new Elemento('div');
  controles.className = 'fila-controles';
  paiLotes.appendChild(controles);
  const paginaConfig = new Elemento('div');
  paginaConfig.className = 'settings-page';
  const ouvintesDocumento = {};
  const documentFake = {
    documentElement: new Elemento('html'),
    body: new Elemento('body'),
    addEventListener(tipo, fn) {
      (ouvintesDocumento[tipo] = ouvintesDocumento[tipo] || []).push(fn);
    },
    querySelector(seletor) {
      if (seletor === '.fila-controles') return controles;
      if (seletor === '.settings-page') return paginaConfig;
      if (seletor === '#os001dModeloLote') {
        return paiLotes.buscar((el) => el.id === 'os001dModeloLote')[0] || null;
      }
      return null;
    },
    querySelectorAll() { return []; },
    getElementById(id) {
      return paiLotes.buscar((el) => el.id === id)[0] ||
        paginaConfig.buscar((el) => el.id === id)[0] || null;
    },
    createElement(tag) { return new Elemento(tag); }
  };
  documentFake.documentElement.setAttribute = function (nome, valor) {
    this.dataset[nome] = valor;
  };
  documentFake.documentElement.getAttribute = function (nome) {
    return this.dataset[nome] || null;
  };
  const armazenamento = new Map();
  contexto = {
    console, setTimeout, clearTimeout,
    Event: class { constructor(tipo) { this.type = tipo; } },
    localStorage: {
      getItem: (k) => (armazenamento.has(k) ? armazenamento.get(k) : null),
      setItem: (k, v) => armazenamento.set(k, String(v))
    },
    document: documentFake,
    MutationObserver: class { observe() {} },
    fetch: (rota, opcoes) => {
      const corpo = opcoes && opcoes.body ? JSON.parse(opcoes.body) : undefined;
      requisicoes.push({ rota, metodo: (opcoes && opcoes.method) || 'GET', corpo });
      return fetch('http://127.0.0.1:' + PORTA + rota, {
        method: (opcoes && opcoes.method) || 'GET',
        headers: { 'content-type': 'application/json', cookie: cookieSessao('lucas-barbara') },
        body: opcoes && opcoes.body
      });
    },
    avisoCaixinha: (msg) => { avisos.push(String(msg)); },
    filaAprovadasSalvar: () => {},
    renderFilaAprovadas: () => {},
    garimpoFila: []
  };
  contexto.window = contexto;
  contexto.__paginaAtual = 'lotes';
  contexto.__ouvintesDocumento = ouvintesDocumento;
  contexto.__paiLotes = paiLotes;
  contexto.__paginaConfig = paginaConfig;
  vm.createContext(contexto);
  const codigo = fs.readFileSync(
    path.join(__dirname, '..', 'public', 'js', 'os001d-interface.js'), 'utf8');
  vm.runInContext(codigo, contexto);
  // Funcao REAL de aprovacao da interface principal (public/index.html).
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  const inicio = html.indexOf('async function aprovarSelecionadasExplicito()');
  const fim = html.indexOf('async function loteIniciarEnvio()', inicio);
  assert.ok(inicio >= 0 && fim > inicio, 'funcao real de aprovacao localizada');
  vm.runInContext(html.slice(inicio, fim), contexto);
  return contexto;
}
function caixaLote() {
  return contexto.__paiLotes.buscar((el) => el.id === 'os001dModeloLote')[0];
}
function selectModelo() { return caixaLote().querySelector('#os001dModeloSelect'); }
async function selecionar(valor) {
  const select = selectModelo();
  select.value = valor;
  select.dispatch('change');
  await esperar(() => contexto.__os001dModeloEscolhido, 'escolha aplicada');
}
function novaOferta(sufixo) {
  const p = Object.assign({}, ofertaBase, {
    titulo: 'Fone Pontual ' + sufixo,
    itemId: 'MLB-' + sufixo,
    linkAfiliado: 'https://meli.la/pontual-' + sufixo
  });
  contexto.garimpoFila = [{ selecionada: true, estado: 'pendente', p }];
  contexto.__os001dRevisaoVista = null;
  contexto.__os001dPreviasSelecionadas = [];
  return p;
}
async function clicarVerFinal() {
  const antes = (contexto.__os001dPreviasSelecionadas || [])[0] || null;
  caixaLote().querySelector('#os001dVerFinal').dispatch('click');
  await esperar(
    () => ((contexto.__os001dPreviasSelecionadas || [])[0] &&
      contexto.__os001dPreviasSelecionadas[0] !== antes) ||
      /role="alert"/.test(caixaLote().querySelector('#os001dRevisaoFinal').innerHTML),
    'previa final da interface');
}
async function clicarAprovar() {
  // Primeiro o clique real passa pelo porteiro da interface (exige ter
  // visto a mensagem final); depois a funcao real aprova via HTTP.
  const botao = {
    textContent: '✓ Aprovar selecionadas',
    closest: () => botao
  };
  const antes = (contexto.__os001dPreviasSelecionadas || [])[0] || null;
  (contexto.__ouvintesDocumento.click || []).forEach((fn) => fn({
    target: botao, preventDefault() {}, stopImmediatePropagation() {}
  }));
  if (!antes) {
    await esperar(() => (contexto.__os001dPreviasSelecionadas || [])[0],
      'revisao aberta pelo clique em aprovar');
    return false;
  }
  await contexto.aprovarSelecionadasExplicito();
  return true;
}
function ultimaRequisicao(rota) {
  return requisicoes.filter((r) => r.rota === rota).slice(-1)[0];
}

test.before(async () => {
  filho = spawn(process.execPath, ['server.js'], {
    cwd: path.join(__dirname, '..'),
    env: Object.assign({}, process.env, {
      PORT: String(PORTA), PANEL_PASSWORD: SENHA, HOMOLOGACAO: '1',
      REGISTRO_OPERACIONAL_ARQUIVO: path.join(tmp, 'registro.json'),
      MODELOS_MENSAGENS_ARQUIVO: path.join(tmp, 'modelos.json'),
      CONTAS_ARQUIVO: path.join(tmp, 'contas.json'),
      SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: '', BLOQUEIO_GLOBAL_DISPAROS: ''
    }),
    stdio: ['ignore', 'pipe', 'pipe']
  });
  await esperarServidor();
  const a = await chamar('POST', '/api/modelos-mensagens', 'lucas-barbara',
    { nome: 'Padrao A', cabecalho: 'Cabecalho A' });
  const b = await chamar('POST', '/api/modelos-mensagens', 'lucas-barbara',
    { nome: 'Modelo B', cabecalho: 'Cabecalho B' });
  assert.equal(a.status, 200, a.texto);
  assert.equal(b.status, 200, b.texto);
  modeloA = a.json.modelo; modeloB = b.json.modelo;
  assert.equal(modeloA.padrao, true);
  montarInterface();
  await esperar(() => selectModelo() && selectModelo().options.length >= 4,
    'seletor de modelos carregado');
  await esperar(() => contexto.__paginaConfig.querySelector('#os001dLista') &&
    contexto.__paginaConfig.querySelector('#os001dLista')
      .querySelectorAll('button').length >= 8, 'lista de modelos em Configuracoes');
});
test.after(() => {
  if (filho) filho.kill('SIGKILL');
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('interface real: padrao/especifico/sem distintos, padrao resolvido no servidor', async () => {
  // (a) Padrao: cliente envia so o tipo; servidor resolve A na previa.
  const ofertaPadrao = novaOferta('padrao');
  await selecionar('padrao');
  assert.deepEqual(JSON.parse(JSON.stringify(contexto.__os001dModeloEscolhido)),
    { escolhaModelo: { tipo: 'padrao' } });
  await clicarVerFinal();
  let req = ultimaRequisicao('/api/modelos-mensagens/previsualizar-oferta');
  assert.deepEqual(req.corpo.escolhaModelo, { tipo: 'padrao' });
  assert.equal(req.corpo.modeloId, undefined);
  assert.match(caixaLote().querySelector('#os001dRevisaoFinal').innerHTML,
    /Cabecalho A/);

  // Padrao muda entre previa e aprovacao: bloqueia, sem substituir.
  const troca = await chamar('POST',
    '/api/modelos-mensagens/' + modeloB.id + '/padrao', 'lucas-barbara', {});
  assert.equal(troca.status, 200, troca.texto);
  avisos = [];
  await clicarAprovar();
  req = ultimaRequisicao('/api/ofertas/aprovar');
  assert.deepEqual(req.corpo.escolhaModelo, { tipo: 'padrao' });
  assert.equal(ofertaPadrao.aprovacaoId, undefined, 'nao aprovou com padrao trocado');
  assert.match(avisos.join(' | '), /mudou depois da previa/);

  // Nova previa resolve B no servidor e aprova com escolha preservada.
  await clicarVerFinal();
  assert.match(caixaLote().querySelector('#os001dRevisaoFinal').innerHTML,
    /Cabecalho B/);
  await clicarAprovar();
  assert.ok(ofertaPadrao.aprovacaoId);
  assert.deepEqual(ofertaPadrao.precoSnapshot.escolhaModelo,
    { tipo: 'padrao', modeloId: modeloB.id });
  assert.equal(ofertaPadrao.precoSnapshot.modeloMensagem.id, modeloB.id);

  // (b) Especifico A, mesmo com B padrao: nao vira padrao.
  const ofertaEspecifica = novaOferta('especifico');
  await selecionar(modeloA.id);
  await clicarVerFinal();
  req = ultimaRequisicao('/api/modelos-mensagens/previsualizar-oferta');
  assert.deepEqual(req.corpo.escolhaModelo,
    { tipo: 'especifico', modeloId: modeloA.id });
  assert.match(caixaLote().querySelector('#os001dRevisaoFinal').innerHTML,
    /Cabecalho A/);
  await clicarAprovar();
  assert.deepEqual(ofertaEspecifica.precoSnapshot.escolhaModelo,
    { tipo: 'especifico', modeloId: modeloA.id });

  // (c) Sem modelo explicito: nao cai no padrao B.
  const ofertaSem = novaOferta('sem');
  await selecionar('sem');
  await clicarVerFinal();
  req = ultimaRequisicao('/api/modelos-mensagens/previsualizar-oferta');
  assert.deepEqual(req.corpo.escolhaModelo, { tipo: 'sem' });
  assert.doesNotMatch(caixaLote().querySelector('#os001dRevisaoFinal').innerHTML,
    /Cabecalho [AB]/);
  await clicarAprovar();
  assert.deepEqual(ofertaSem.precoSnapshot.escolhaModelo,
    { tipo: 'sem', modeloId: null });
  assert.equal(ofertaSem.precoSnapshot.modeloMensagem, null);

  // Formato ambiguo/legado nao e interpretado pelo servidor.
  for (const corpo of [
    { oferta: ofertaBase },
    { oferta: ofertaBase, modeloId: modeloA.id },
    { oferta: ofertaBase, semModelo: true },
    { oferta: ofertaBase, escolhaModelo: { tipo: 'padrao', modeloId: modeloA.id } },
    { oferta: ofertaBase, escolhaModelo: { tipo: 'sem', modeloId: modeloA.id } }
  ]) {
    const r = await chamar('POST', '/api/modelos-mensagens/previsualizar-oferta',
      'lucas-barbara', corpo);
    assert.equal(r.status, 400, r.texto);
    assert.equal(r.json.codigo, 'escolha_modelo_invalida');
  }
});

test('interface real: edicao desatualizada nao reverte o padrao', async () => {
  const secao = contexto.__paginaConfig.querySelector('#os001dModelos');
  const lista = secao.querySelector('#os001dLista');
  // Sincroniza a lista pela propria interface (B ja e o padrao).
  const getsAntes = requisicoes.filter(
    (r) => r.rota === '/api/modelos-mensagens' && r.metodo === 'GET').length;
  lista.querySelectorAll('button')
    .find((b) => b.dataset.acao === 'padrao' && b.dataset.id === modeloB.id)
    .dispatch('click');
  await esperar(() => requisicoes.filter(
    (r) => r.rota === '/api/modelos-mensagens' && r.metodo === 'GET').length > getsAntes,
    'lista de modelos recarregada');
  await new Promise((r) => setTimeout(r, 50));
  const botaoEditarA = lista.querySelectorAll('button')
    .find((b) => b.dataset.acao === 'editar' && b.dataset.id === modeloA.id);
  assert.ok(botaoEditarA, 'botao editar do modelo A');
  botaoEditarA.dispatch('click');
  assert.equal(secao.querySelector('#os001dNome').value, 'Padrao A');
  assert.equal(secao.querySelector('#os001dPadrao').checked, false,
    'A nao e mais o padrao (B assumiu no teste anterior)');

  // Outra tela devolve o padrao para A enquanto o formulario esta aberto.
  const volta = await chamar('POST',
    '/api/modelos-mensagens/' + modeloA.id + '/padrao', 'lucas-barbara', {});
  assert.equal(volta.status, 200, volta.texto);

  // Salvar o formulario desatualizado (padrao desmarcado) conflita e
  // NAO desfaz a troca: A continua padrao, conteudo intacto.
  secao.querySelector('#os001dCabecalho').value = 'Cabecalho desatualizado';
  avisos = [];
  secao.querySelector('#os001dSalvar').dispatch('click');
  await esperar(() => avisos.length > 0, 'aviso de conflito no salvar');
  const req = ultimaRequisicao('/api/modelos-mensagens/' + modeloA.id);
  assert.equal(req.metodo, 'PUT');
  assert.equal(req.corpo.padrao, false);
  assert.equal(req.corpo.padraoEsperado, false);
  assert.match(avisos.join(' | '), /alterado em outra tela/);
  const listaAtual = await chamar('GET', '/api/modelos-mensagens', 'lucas-barbara');
  const aAtual = listaAtual.json.modelos.find((m) => m.id === modeloA.id);
  const bAtual = listaAtual.json.modelos.find((m) => m.id === modeloB.id);
  assert.equal(aAtual.padrao, true, 'padrao nao foi revertido');
  assert.equal(bAtual.padrao, false);
  assert.equal(aAtual.cabecalho, 'Cabecalho A', 'conteudo desatualizado nao gravou');

  // Edicao so de conteudo (sem campo padrao) preserva o padrao atual.
  const soConteudo = await chamar('PUT', '/api/modelos-mensagens/' + modeloB.id,
    'lucas-barbara', { cabecalho: 'Cabecalho B2', versaoEsperada: bAtual.versao });
  assert.equal(soConteudo.status, 200, soConteudo.texto);
  assert.equal(soConteudo.json.modelo.padrao, false);
  const depois = await chamar('GET', '/api/modelos-mensagens', 'lucas-barbara');
  assert.equal(depois.json.modelos.find((m) => m.padrao).id, modeloA.id);
});

test('concorrencia local e Supabase: troca de padrao invalida edicao antiga', async () => {
  const op = { arquivo: path.join(tmp, 'modelos-local.json'), env: {} };
  const a = await modelos.criar('corrida', { nome: 'A', cabecalho: 'A' }, op);
  const b = await modelos.criar('corrida', { nome: 'B', cabecalho: 'B' }, op);
  await modelos.definirPadrao('corrida', b.id, op);
  // Edicao aberta quando A era padrao v1: conflita, B segue padrao.
  await assert.rejects(() => modelos.atualizar('corrida', a.id, {
    cabecalho: 'Velho', padrao: true, padraoEsperado: true,
    versaoEsperada: a.versao
  }, op), (e) => e.codigo === 'modelo_conflito_versao');
  // Edicao aberta de B antes de virar padrao tambem conflita.
  await assert.rejects(() => modelos.atualizar('corrida', b.id, {
    cabecalho: 'Velho B', padrao: false, padraoEsperado: false,
    versaoEsperada: b.versao
  }, op), (e) => e.codigo === 'modelo_conflito_versao');
  let lista = await modelos.listar('corrida', op);
  assert.equal(lista.find((m) => m.padrao).id, b.id);
  assert.equal(lista.find((m) => m.id === a.id).cabecalho, 'A');
  // Ordem inversa local B -> A e repeticao idempotente.
  const voltaLocal = await modelos.definirPadrao('corrida', a.id, op);
  assert.equal(voltaLocal.padrao, true);
  lista = await modelos.listar('corrida', op);
  assert.equal(lista.filter((m) => m.padrao).length, 1);
  assert.equal(lista.find((m) => m.id === b.id).padrao, false);
  const versaoA = voltaLocal.versao;
  const repeteLocal = await modelos.definirPadrao('corrida', a.id, op);
  assert.equal(repeteLocal.versao, versaoA, 'ja padrao nao incrementa versao');

  // Supabase: RPC simulada com a semantica da migracao (trava + CAS de
  // versao/padrao + versao incrementada de quem muda de padrao).
  const linhas = new Map([
    ['mod_a', { id: 'mod_a', usuario: 'rpc', nome: 'A', cabecalho: 'A', rodape: '',
      urgencia: 'Corre!', convite_ativo: false, convite_texto: '', convite_links: [],
      padrao: true, versao: 1, criado_em: '2026-12-26T00:00:00Z', atualizado_em: '2026-12-26T00:00:00Z' }],
    ['mod_b', { id: 'mod_b', usuario: 'rpc', nome: 'B', cabecalho: 'B', rodape: '',
      urgencia: 'Corre!', convite_ativo: false, convite_texto: '', convite_links: [],
      padrao: false, versao: 1, criado_em: '2026-12-26T00:00:00Z', atualizado_em: '2026-12-26T00:00:00Z' }]
  ]);
  const responder = (status, dados) => ({
    ok: status < 400, status, text: async () => JSON.stringify(dados)
  });
  const fetchFalso = async (url, opcoes) => {
    const corpo = opcoes && opcoes.body ? JSON.parse(opcoes.body) : null;
    if (url.includes('/rpc/definir_modelo_padrao')) {
      // Semantica corrigida da migracao sob indice unico parcial:
      // primeiro limpa quem perde, depois marca o alvo. Se em algum
      // passo houver dois padrao=true, simula o 23505 do banco real.
      const alvo = linhas.get(corpo.p_id);
      const conferirUnico = () => {
        if (Array.from(linhas.values()).filter((l) => l.padrao).length > 1) {
          throw new Error('23505 modelos_mensagens_um_padrao_por_usuario');
        }
      };
      if (alvo && !alvo.padrao) {
        for (const linha of linhas.values()) {
          if (linha.id !== corpo.p_id && linha.padrao) {
            linha.padrao = false; linha.versao += 1; conferirUnico();
          }
        }
        alvo.padrao = true; alvo.versao += 1; conferirUnico();
      }
      return responder(200, [alvo]);
    }
    if (url.includes('/rpc/atualizar_modelo_mensagem')) {
      const atual = linhas.get(corpo.p_id);
      if (atual.versao !== corpo.p_versao_esperada ||
          (corpo.p_padrao !== null &&
            (corpo.p_padrao_esperado === null ||
              atual.padrao !== corpo.p_padrao_esperado))) {
        return responder(400, { message: 'modelo_conflito_versao' });
      }
      const padraoFinal = corpo.p_padrao === null ? atual.padrao : corpo.p_padrao;
      if (padraoFinal) {
        for (const linha of linhas.values()) {
          if (linha.id !== corpo.p_id && linha.padrao) {
            linha.padrao = false; linha.versao += 1;
          }
        }
      }
      Object.assign(atual, { cabecalho: corpo.p_cabecalho, padrao: padraoFinal,
        versao: corpo.p_versao_esperada + 1 });
      return responder(200, [atual]);
    }
    return responder(200, Array.from(linhas.values()));
  };
  const opRpc = {
    env: { SUPABASE_URL: 'https://exemplo.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'teste' },
    fetch: fetchFalso
  };
  const definido = await modelos.definirPadrao('rpc', 'mod_b', opRpc);
  assert.equal(definido.padrao, true);
  assert.equal(definido.versao, 2, 'ganhar o padrao incrementa a versao');
  await assert.rejects(() => modelos.atualizar('rpc', 'mod_a', {
    cabecalho: 'Velho', padrao: true, padraoEsperado: true, versaoEsperada: 1
  }, opRpc), (e) => e.codigo === 'modelo_conflito_versao');
  assert.equal(linhas.get('mod_b').padrao, true, 'padrao nao revertido no Supabase');
  // Ordem inversa B -> A: era a que falhava com 23505 no banco real
  // quando um unico UPDATE alternava todas as linhas.
  const deVolta = await modelos.definirPadrao('rpc', 'mod_a', opRpc);
  assert.equal(deVolta.padrao, true);
  assert.equal(deVolta.versao, 3, 'A perdeu (v2) e ganhou de volta (v3)');
  assert.equal(linhas.get('mod_b').padrao, false);
  assert.equal(linhas.get('mod_b').versao, 3, 'B ganhou (v2) e perdeu (v3)');
  assert.equal(Array.from(linhas.values()).filter((l) => l.padrao).length, 1,
    'exatamente um padrao apos B -> A');
  // Alvo ja padrao: idempotente, nenhuma versao incrementa.
  const deNovo = await modelos.definirPadrao('rpc', 'mod_a', opRpc);
  assert.equal(deNovo.versao, 3);
  assert.equal(linhas.get('mod_b').versao, 3);
  const migracao = fs.readFileSync(
    path.join(__dirname, '..', 'supabase-os001d-modelos-mensagens.sql'), 'utf8');
  assert.match(migracao, /p_padrao_esperado boolean/);
  assert.match(migracao, /padrao_final := coalesce\(p_padrao, atual\.padrao\)/);
  assert.match(migracao, /escolha_modelo jsonb/);
  // Contrato SQL de definir_modelo_padrao: trava ordenada, limpa quem
  // perde ANTES de marcar o alvo, sem UPDATE unico alternando todos.
  const fnPadrao = migracao.slice(
    migracao.indexOf('create function public.definir_modelo_padrao'),
    migracao.indexOf('revoke all on function public.definir_modelo_padrao'));
  assert.ok(!/set padrao = \(id = p_id\)/.test(fnPadrao),
    'sem UPDATE unico alternando padrao (causa do 23505)');
  const iTrava = fnPadrao.indexOf('order by id');
  const iLimpa = fnPadrao.indexOf('set padrao = false');
  const iMarca = fnPadrao.indexOf('set padrao = true');
  assert.ok(iTrava >= 0 && iTrava < iLimpa && iLimpa < iMarca,
    'trava ordenada -> limpa perdedor -> marca alvo');
  assert.match(fnPadrao, /if not alvo\.padrao then/);
  assert.match(migracao,
    /grant execute on function public\.definir_modelo_padrao\(text, text\) to service_role/);
});

test('validacao central: bloqueia comercial/link disfarcado e preserva convite legitimo', async () => {
  const op = { arquivo: path.join(tmp, 'modelos-validacao.json'), env: {} };
  const bloqueados = [
    { nome: 'Pix' },
    { nome: 'X', cabecalho: 'em ate 10x' },
    { nome: 'X', cabecalho: 'cinquenta reais' },
    { nome: 'X', rodape: '50 por cento hoje' },
    { nome: 'X', cabecalho: 'veja bit.ly/grupo' },
    { nome: 'X', cabecalho: 'acesse amzn.to/oferta' },
    { nome: 'X', cabecalho: 'entre em bit . ly/grupo' },
    { nome: 'X', conviteAtivo: true, conviteTexto: 'Grupo bit.ly/abc' },
    { nome: 'X', conviteAtivo: true, conviteTexto: 'Grupo https://meli.la/abc' },
    { nome: 'X', conviteAtivo: true,
      conviteLinks: ['https://instagram.com/cupom-babi'] },
    { nome: 'X', rodape: 'frete calculado na loja' },
    { nome: 'X', cabecalho: 'leve 2 pague 1' },
    { nome: 'X', cabecalho: '49,90 BRL' },
    { nome: 'X', rodape: 'BRL 49.90' },
    { nome: 'Oferta 1.299,90 BRL' },
    { nome: 'X', cabecalho: 'Por 49,90' },
    { nome: 'X', urgencia: 'Por 49.90' },
    { nome: 'X', rodape: 'Saiu por: 50' }
  ];
  for (const entrada of bloqueados) {
    await assert.rejects(() => modelos.criar('validacao', entrada, op),
      (e) => e.codigo === 'modelo_invalido', JSON.stringify(entrada));
    assert.throws(() => motor.normalizarOferta(Object.assign({}, ofertaBase, {
      modeloMensagem: Object.assign({ id: 'mod_x', versao: 1 }, entrada)
    })), (e) => e.codigo === 'modelo_invalido', 'motor: ' + JSON.stringify(entrada));
  }
  const legitimos = [
    { nome: 'Achadinho', cabecalho: 'Achadinho do dia', rodape: 'Aproveite' },
    { nome: 'Grupo', conviteAtivo: true,
      conviteTexto: 'Entre no nosso grupo do WhatsApp',
      conviteLinks: ['https://chat.whatsapp.com/abc'] },
    { nome: 'Social', conviteAtivo: true,
      conviteTexto: 'Siga instagram.com/descontinhosdababi e entre no grupo ' +
        'https://chat.whatsapp.com/xyz' },
    { nome: 'Versao', cabecalho: 'Versao 2.0 do achadinho' },
    { nome: 'Grupo', cabecalho: 'Obrigada por 2 anos de grupo' }
  ];
  for (const entrada of legitimos) {
    const criado = await modelos.criar('validacao', entrada, op);
    assert.ok(criado.id, JSON.stringify(entrada));
    const snap = motor.normalizarOferta(Object.assign({}, ofertaBase, {
      modeloMensagem: modelos.snapshotModelo(criado)
    }));
    assert.ok(snap.modeloMensagem, JSON.stringify(entrada));
  }

  // Pelo formulario real de Configuracoes: link disfarcado nao salva;
  // convite legitimo salva.
  const secao = contexto.__paginaConfig.querySelector('#os001dModelos');
  secao.querySelector('#os001dNovo').dispatch('click');
  secao.querySelector('#os001dNome').value = 'Formulario';
  secao.querySelector('#os001dCabecalho').value = 'Veja bit.ly/grupo';
  avisos = [];
  secao.querySelector('#os001dSalvar').dispatch('click');
  await esperar(() => avisos.length > 0, 'aviso de validacao do formulario');
  assert.match(avisos.join(' | '), /nao pode conter link/);
  let lista = await chamar('GET', '/api/modelos-mensagens', 'lucas-barbara');
  assert.ok(!lista.json.modelos.some((m) => m.nome === 'Formulario'));

  for (const residual of ['Por 49,90', '49,90 BRL']) {
    secao.querySelector('#os001dCabecalho').value = residual;
    avisos = [];
    secao.querySelector('#os001dSalvar').dispatch('click');
    await esperar(() => avisos.length > 0,
      'aviso comercial do formulario: ' + residual);
    assert.match(avisos.join(' | '), /nao pode conter preco/);
    lista = await chamar('GET', '/api/modelos-mensagens', 'lucas-barbara');
    assert.ok(!lista.json.modelos.some((m) => m.nome === 'Formulario'),
      'residual nao salvou pelo formulario: ' + residual);
  }

  secao.querySelector('#os001dCabecalho').value = 'Achadinho do dia';
  secao.querySelector('#os001dConviteTexto').value =
    'Entre no grupo https://chat.whatsapp.com/formulario';
  secao.querySelector('#os001dConviteAtivo').checked = true;
  avisos = [];
  secao.querySelector('#os001dSalvar').dispatch('click');
  await esperar(() => avisos.some((a) => /Modelo salvo/.test(a)),
    'modelo legitimo salvo pelo formulario');
  lista = await chamar('GET', '/api/modelos-mensagens', 'lucas-barbara');
  const formulario = lista.json.modelos.find((m) => m.nome === 'Formulario');
  assert.ok(formulario);
  assert.match(formulario.conviteTexto, /chat\.whatsapp\.com\/formulario/);
  assert.equal(formulario.padrao, false, 'salvar nao tomou o padrao');
});
