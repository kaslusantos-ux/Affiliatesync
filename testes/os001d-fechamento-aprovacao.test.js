'use strict';
// OS-001D fechamento da aprovacao e integracao visual (referencia
// a1426f1): previa integral registrada no servidor, CAS de modelos,
// validacao central, seletor sincronizado e menus sem ciclo de update.
// Nenhum disparo real; producao intocada.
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
const envioSeguro = require('../envioSeguro');
const validacao = require('../validacaoModeloMensagem');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'affiliatesync-os001d-fech-'));
const opModelos = { arquivo: path.join(tmp, 'modelos.json'), env: {} };
const opRegistro = { arquivo: path.join(tmp, 'registro.json'), env: {} };
const ofertaBase = {
  titulo: 'Fone Fechamento', marketplace: 'mercadolivre', itemId: 'MLB123',
  shopId: 'loja1', preco: 67.6, linkAfiliado: 'https://meli.la/fechamento'
};

test('validacao central unica: cadastro e motor recusam o mesmo texto/link', async () => {
  const invalidos = [
    { cabecalho: 'pague no pix' },
    { rodape: 'use o cupom BABI10' },
    { cabecalho: 'veja www.exemplo.com' },
    { urgencia: '50% de desconto' },
    { conviteAtivo: true, conviteLinks: ['https://meli.la/outro'] },
    { conviteAtivo: true, conviteLinks: ['https://bit.ly/grupo'] }
  ];
  for (const extra of invalidos) {
    await assert.rejects(
      () => modelos.criar('central', Object.assign({ nome: 'X' }, extra), opModelos),
      (e) => e.codigo === 'modelo_invalido', JSON.stringify(extra));
    assert.throws(
      () => motor.normalizarOferta(Object.assign({}, ofertaBase, {
        modeloMensagem: Object.assign({ id: 'mod_x', versao: 1 }, extra)
      })),
      (e) => e.codigo === 'modelo_invalido', 'motor: ' + JSON.stringify(extra));
  }
  const ok = validacao.normalizarSnapshotModelo({
    id: 'mod_ok', versao: 3, cabecalho: 'Achadinho', urgencia: 'Corre!',
    conviteAtivo: true, conviteTexto: 'Grupo',
    conviteLinks: ['https://chat.whatsapp.com/abc']
  });
  assert.equal(ok.versao, 3);
  const fonteModelos = fs.readFileSync(path.join(__dirname, '..', 'modelosMensagens.js'), 'utf8');
  const fonteMotor = fs.readFileSync(path.join(__dirname, '..', 'precoMotor.js'), 'utf8');
  assert.match(fonteModelos, /validacaoModeloMensagem/);
  assert.match(fonteMotor, /validacaoModeloMensagem/);
  assert.ok(!fonteMotor.includes('hostsConvite'), 'motor sem lista paralela');
  assert.ok(!fonteModelos.includes('PADROES_COMERCIAIS'), 'cadastro sem regra paralela');
});

test('CAS local: edicoes concorrentes nunca dividem a mesma versao', async () => {
  const modelo = await modelos.criar('cas', { nome: 'CAS', cabecalho: 'Original' }, opModelos);
  const resultados = await Promise.allSettled([
    modelos.atualizar('cas', modelo.id,
      { cabecalho: 'Edicao A', versaoEsperada: modelo.versao }, opModelos),
    modelos.atualizar('cas', modelo.id,
      { cabecalho: 'Edicao B', versaoEsperada: modelo.versao }, opModelos)
  ]);
  assert.equal(resultados.filter((r) => r.status === 'fulfilled').length, 1);
  const recusada = resultados.find((r) => r.status === 'rejected');
  assert.equal(recusada.reason.codigo, 'modelo_conflito_versao');
  const atual = await modelos.buscar('cas', modelo.id, opModelos);
  assert.equal(atual.versao, modelo.versao + 1);
  assert.ok(['Edicao A', 'Edicao B'].includes(atual.cabecalho));
  await assert.rejects(
    () => modelos.atualizar('cas', modelo.id, { cabecalho: 'Sem versao' }, opModelos),
    (e) => e.codigo === 'modelo_versao_esperada_ausente');
  await assert.rejects(
    () => modelos.atualizar('cas', modelo.id,
      { cabecalho: 'Velha', versaoEsperada: modelo.versao }, opModelos),
    (e) => e.codigo === 'modelo_conflito_versao');
});

test('CAS Supabase: RPC transacional confere versao esperada', async () => {
  let linha = {
    id: 'mod_rpc', usuario: 'rpc', nome: 'RPC', cabecalho: 'Original', rodape: '',
    urgencia: 'Corre!', convite_ativo: false, convite_texto: '', convite_links: [],
    padrao: true, versao: 1, criado_em: '2026-12-26T00:00:00Z',
    atualizado_em: '2026-12-26T00:00:00Z'
  };
  const chamadas = [];
  const fetchFalso = async (url, opcoes) => {
    chamadas.push(url);
    const corpo = opcoes && opcoes.body ? JSON.parse(opcoes.body) : null;
    if (url.includes('/rpc/atualizar_modelo_mensagem')) {
      await new Promise((r) => setTimeout(r, 5));
      if (linha.versao !== corpo.p_versao_esperada) {
        return { ok: false, status: 400,
          text: async () => JSON.stringify({ message: 'modelo_conflito_versao' }) };
      }
      linha = Object.assign({}, linha, {
        cabecalho: corpo.p_cabecalho, versao: corpo.p_versao_esperada + 1
      });
      return { ok: true, status: 200, text: async () => JSON.stringify([linha]) };
    }
    return { ok: true, status: 200, text: async () => JSON.stringify([linha]) };
  };
  const op = {
    env: { SUPABASE_URL: 'https://exemplo.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'teste' },
    fetch: fetchFalso
  };
  const resultados = await Promise.allSettled([
    modelos.atualizar('rpc', 'mod_rpc', { cabecalho: 'A', versaoEsperada: 1 }, op),
    modelos.atualizar('rpc', 'mod_rpc', { cabecalho: 'B', versaoEsperada: 1 }, op)
  ]);
  assert.equal(resultados.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(resultados.find((r) => r.status === 'rejected').reason.codigo,
    'modelo_conflito_versao');
  assert.equal(linha.versao, 2);
  assert.ok(chamadas.some((u) => u.includes('/rpc/atualizar_modelo_mensagem')));
  const migracao = fs.readFileSync(
    path.join(__dirname, '..', 'supabase-os001d-modelos-mensagens.sql'), 'utf8');
  assert.match(migracao, /create or replace function public\.atualizar_modelo_mensagem/);
  assert.match(migracao, /for update/);
  assert.match(migracao, /modelo_conflito_versao/);
  assert.match(migracao, /create table if not exists public\.previas_aprovacao_ofertas/);
});

test('previa integral: sem previa bloqueia e qualquer divergencia bloqueia', async () => {
  const modelo = await modelos.criar('previa', {
    nome: 'Previa', cabecalho: 'Achadinho', urgencia: 'Corre!',
    conviteAtivo: true, conviteTexto: 'Grupo',
    conviteLinks: ['https://chat.whatsapp.com/previa']
  }, opModelos);
  const comModelo = Object.assign({}, ofertaBase, {
    modeloMensagem: modelos.snapshotModelo(modelo)
  });
  await assert.rejects(
    () => envioSeguro.aprovarComPreviaServidor(comModelo, 'previa', null, opRegistro),
    (e) => e.codigo === 'previa_ausente');
  await assert.rejects(
    () => envioSeguro.aprovarComPreviaServidor(comModelo, 'previa', 'prev_inexistente', opRegistro),
    (e) => e.codigo === 'previa_nao_encontrada');

  const divergencias = [
    ['preco', Object.assign({}, comModelo, { preco: 60 }), 'previa'],
    ['link', Object.assign({}, comModelo, { linkAfiliado: 'https://meli.la/outro' }), 'previa'],
    ['anuncio', Object.assign({}, comModelo, { itemId: 'MLB999' }), 'previa'],
    ['mensagem', Object.assign({}, comModelo, { titulo: 'Outro titulo' }), 'previa'],
    ['usuario', comModelo, 'mariana'],
    ['modelo', Object.assign({}, comModelo, {
      modeloMensagem: Object.assign({}, modelos.snapshotModelo(modelo),
        { versao: modelo.versao + 1, cabecalho: 'Mudou' })
    }), 'previa']
  ];
  for (const [nome, oferta, usuario] of divergencias) {
    const previa = await envioSeguro.registrarPreviaServidor(comModelo, 'previa', opRegistro);
    await assert.rejects(
      () => envioSeguro.aprovarComPreviaServidor(oferta, usuario, previa.previaId, opRegistro),
      (e) => e.codigo === 'previa_divergente' && e.divergencias.length > 0, nome);
  }
  const previa = await envioSeguro.registrarPreviaServidor(comModelo, 'previa', opRegistro);
  const aprovada = await envioSeguro.aprovarComPreviaServidor(
    comModelo, 'previa', previa.previaId, opRegistro);
  assert.equal(aprovada.mensagemAprovada, previa.mensagemFinal);
  assert.equal(aprovada.previaId, previa.previaId);
  assert.ok(aprovada.aprovacaoId);
});

// --- Interface: seletor sincronizado, menus e sem ciclo de update ---
function elementoFake(tag) {
  const el = {
    tagName: String(tag || 'div').toUpperCase(), children: [], dataset: {},
    style: {}, className: '', id: '', textContent: '', hidden: false,
    parentNode: null, nextSibling: null, _html: '', _htmlWrites: 0,
    classList: { toggle() {}, add() {}, remove() {} },
    setAttribute() {}, getAttribute() { return null; },
    addEventListener() {}, querySelector() { return null; },
    querySelectorAll() { return []; },
    appendChild(filho) {
      if (filho.parentNode) {
        const i = filho.parentNode.children.indexOf(filho);
        if (i >= 0) filho.parentNode.children.splice(i, 1);
      }
      filho.parentNode = el; el.children.push(filho); return filho;
    },
    insertBefore(filho, ref) {
      if (filho.parentNode) {
        const i = filho.parentNode.children.indexOf(filho);
        if (i >= 0) filho.parentNode.children.splice(i, 1);
      }
      const i = ref ? el.children.indexOf(ref) : -1;
      filho.parentNode = el;
      if (i >= 0) el.children.splice(i, 0, filho); else el.children.push(filho);
      el.children.forEach((c, j) => { c.nextSibling = el.children[j + 1] || null; });
      return filho;
    },
    remove() {
      if (el.parentNode) {
        const i = el.parentNode.children.indexOf(el);
        if (i >= 0) el.parentNode.children.splice(i, 1);
      }
      el.parentNode = null;
    }
  };
  Object.defineProperty(el, 'innerHTML', {
    get() { return el._html; },
    set(v) { el._html = String(v); el._htmlWrites++; }
  });
  return el;
}

test('interface: destino recolhivel sincroniza com grupos reais sem ciclo', async () => {
  const pai = elementoFake('div');
  const select = elementoFake('select');
  select.id = 'waAutoGrupo';
  select.value = '111@g.us';
  select.options = [
    { value: '', textContent: '— nenhum —', selected: false },
    { value: '111@g.us', textContent: 'Grupo Um', selected: true }
  ];
  pai.appendChild(select);
  let caixa = null;
  const btn = elementoFake('button');
  const lista = elementoFake('div'); lista.hidden = true;
  const nome = elementoFake('span');
  const documentFake = {
    documentElement: { setAttribute() {}, getAttribute() { return 'neon'; } },
    body: elementoFake('body'),
    addEventListener() {},
    querySelector(sel) {
      if (sel === '.sidebar' || sel === '.main-content' ||
          sel === '.settings-page' || sel === '.fila-controles') return null;
      return null;
    },
    querySelectorAll() { return []; },
    getElementById(id) {
      if (id === 'waAutoGrupo') return select;
      if (id === 'os001dDestino') return caixa && caixa.parentNode ? caixa : null;
      return null;
    },
    createElement(tag) {
      const el = elementoFake(tag);
      el.querySelector = (sel) => {
        if (sel === '#os001dDestinoBtn') return btn;
        if (sel === '#os001dDestinoLista') return lista;
        if (sel === '#os001dDestinoNome') return nome;
        return null;
      };
      const appendOriginal = pai.appendChild.bind(pai);
      pai.appendChild = (filho) => {
        if (filho.id === 'os001dDestino') caixa = filho;
        return appendOriginal(filho);
      };
      const insertOriginal = pai.insertBefore.bind(pai);
      pai.insertBefore = (filho, ref) => {
        if (filho.id === 'os001dDestino') caixa = filho;
        return insertOriginal(filho, ref);
      };
      return el;
    }
  };
  let observador = null;
  const contexto = {
    console, setTimeout, clearTimeout, Event: class { constructor(tipo) { this.type = tipo; } },
    localStorage: { getItem() { return null; }, setItem() {} },
    document: documentFake,
    MutationObserver: class {
      constructor(cb) { observador = cb; }
      observe() {}
    },
    fetch: () => Promise.reject(new Error('sem rede no teste'))
  };
  contexto.window = contexto;
  contexto.window.__paginaAtual = 'lotes';
  vm.createContext(contexto);
  const codigo = fs.readFileSync(
    path.join(__dirname, '..', 'public', 'js', 'os001d-interface.js'), 'utf8');
  vm.runInContext(codigo, contexto);
  assert.ok(caixa, 'seletor recolhivel montado');
  assert.match(lista.innerHTML, /Grupo Um/);
  assert.match(lista.innerHTML, /checked/);
  assert.equal(nome.textContent, 'Grupo Um');

  // Lista real muda depois (ex.: whatsappAutoGrupos): sincroniza.
  select.options = [
    { value: '', textContent: '— escolha —', selected: false },
    { value: '111@g.us', textContent: 'Grupo Um', selected: false },
    { value: '222@g.us', textContent: 'Grupo Dois', selected: true }
  ];
  select.value = '222@g.us';
  observador();
  await new Promise((r) => setTimeout(r, 90));
  assert.match(lista.innerHTML, /Grupo Dois/);
  assert.equal(nome.textContent, 'Grupo Dois');
  const escritas = lista._htmlWrites;
  observador();
  await new Promise((r) => setTimeout(r, 90));
  assert.equal(lista._htmlWrites, escritas, 'sem reescrita/ciclo quando nada muda');

  // Grupo selecionado some da lista real: nao inventa destino.
  select.options = [{ value: '', textContent: '— escolha —', selected: true }];
  select.value = '';
  observador();
  await new Promise((r) => setTimeout(r, 90));
  assert.doesNotMatch(lista.innerHTML, /Grupo Dois/);
  assert.equal(nome.textContent, 'Selecionar grupo de destino');

  // Menus/visibilidade e fallback: garantias estruturais do fechamento.
  assert.match(codigo, /'ofertas', 'contatos', 'templates', 'webhooks'/);
  assert.match(codigo, /laboratorio: '⚗ Laboratório de Testes'/);
  assert.match(codigo, /__os001dModeloInvalido = true/);
  assert.match(codigo, /Não foi possível carregar os modelos/);
  assert.ok(!codigo.includes("semModelo"),
    'falha de carregamento nao vira sem-modelo');
  assert.match(codigo, /versaoEsperada/);
  assert.match(codigo, /__os001dPreviasSelecionadas/);
});

// --- HTTP real ---
const SENHA = 'senha-teste-os001d-fech';
const PORTA = 37000 + (process.pid % 1500);
const PORTA_FALHA = PORTA + 1;
let filho = null;
let filhoFalha = null;
function cookieSessao(contaId) {
  const payload = Buffer.from(JSON.stringify({
    exp: Date.now() + 3600000, conta: contaId ? { id: contaId } : null
  })).toString('base64url');
  const assinatura = crypto.createHmac('sha256', SENHA).update(payload).digest('base64url');
  return 'affiliatesync_session=' + encodeURIComponent(payload + '.' + assinatura);
}
async function chamar(porta, metodo, rota, contaId, corpo) {
  const r = await fetch('http://127.0.0.1:' + porta + rota, {
    method: metodo,
    headers: { 'content-type': 'application/json', cookie: cookieSessao(contaId) },
    body: corpo === undefined ? undefined : JSON.stringify(corpo)
  });
  const texto = await r.text();
  let json = null; try { json = JSON.parse(texto); } catch (e) {}
  return { status: r.status, json, texto };
}
function subir(porta, envExtra, sufixo) {
  return spawn(process.execPath, ['server.js'], {
    cwd: path.join(__dirname, '..'),
    env: Object.assign({}, process.env, {
      PORT: String(porta), PANEL_PASSWORD: SENHA, HOMOLOGACAO: '1',
      REGISTRO_OPERACIONAL_ARQUIVO: path.join(tmp, 'registro-' + sufixo + '.json'),
      MODELOS_MENSAGENS_ARQUIVO: path.join(tmp, 'modelos-' + sufixo + '.json'),
      CONTAS_ARQUIVO: path.join(tmp, 'contas-' + sufixo + '.json'),
      SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: '', BLOQUEIO_GLOBAL_DISPAROS: ''
    }, envExtra || {}),
    stdio: ['ignore', 'pipe', 'pipe']
  });
}
async function esperar(porta) {
  const limite = Date.now() + 20000;
  for (;;) {
    try {
      const r = await chamar(porta, 'GET', '/api/homologacao/status', 'lucas-barbara');
      if (r.status === 200) return;
    } catch (e) {}
    if (Date.now() > limite) throw new Error('servidor de teste nao subiu na porta ' + porta);
    await new Promise((r) => setTimeout(r, 250));
  }
}
test.before(async () => {
  filho = subir(PORTA, {}, 'http');
  filhoFalha = subir(PORTA_FALHA, {
    SUPABASE_URL: 'http://127.0.0.1:9',
    SUPABASE_SERVICE_ROLE_KEY: 'chave-teste'
  }, 'falha');
  await esperar(PORTA);
  await esperar(PORTA_FALHA);
});
test.after(() => {
  if (filho) filho.kill('SIGKILL');
  if (filhoFalha) filhoFalha.kill('SIGKILL');
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('HTTP: aprovacao sem previa, preco/link apos previa e troca de padrao bloqueiam', async () => {
  const a = await chamar(PORTA, 'POST', '/api/modelos-mensagens', 'lucas-barbara',
    { nome: 'Padrao A', cabecalho: 'Cabecalho A' });
  const b = await chamar(PORTA, 'POST', '/api/modelos-mensagens', 'lucas-barbara',
    { nome: 'Modelo B', cabecalho: 'Cabecalho B' });
  assert.equal(a.status, 200, a.texto);
  assert.equal(b.status, 200, b.texto);

  const semPrevia = await chamar(PORTA, 'POST', '/api/ofertas/aprovar',
    'lucas-barbara', { oferta: ofertaBase, escolhaModelo: { tipo: 'padrao' } });
  assert.equal(semPrevia.status, 409, semPrevia.texto);
  assert.equal(semPrevia.json.codigo, 'previa_ausente');

  const previa = await chamar(PORTA, 'POST', '/api/modelos-mensagens/previsualizar-oferta',
    'lucas-barbara', { oferta: ofertaBase, escolhaModelo: { tipo: 'padrao' } });
  assert.equal(previa.status, 200, previa.texto);
  assert.ok(previa.json.previaId);
  assert.match(previa.json.mensagemFinal, /Cabecalho A/);

  const precoMudou = await chamar(PORTA, 'POST', '/api/ofertas/aprovar',
    'lucas-barbara', {
      oferta: Object.assign({}, ofertaBase, { preco: 60 }),
      escolhaModelo: { tipo: 'padrao' }, previaId: previa.json.previaId
    });
  assert.equal(precoMudou.status, 409, precoMudou.texto);
  assert.equal(precoMudou.json.codigo, 'previa_divergente');

  const linkMudou = await chamar(PORTA, 'POST', '/api/ofertas/aprovar',
    'lucas-barbara', {
      oferta: Object.assign({}, ofertaBase, { linkAfiliado: 'https://meli.la/mudou' }),
      escolhaModelo: { tipo: 'padrao' }, previaId: previa.json.previaId
    });
  assert.equal(linkMudou.status, 409, linkMudou.texto);
  assert.ok(linkMudou.json.divergencias.includes('link'));

  // Troca do modelo padrao depois da previa: divergencia, sem substituir.
  const troca = await chamar(PORTA, 'POST',
    '/api/modelos-mensagens/' + b.json.modelo.id + '/padrao', 'lucas-barbara', {});
  assert.equal(troca.status, 200, troca.texto);
  const padraoMudou = await chamar(PORTA, 'POST', '/api/ofertas/aprovar',
    'lucas-barbara', { oferta: ofertaBase, escolhaModelo: { tipo: 'padrao' }, previaId: previa.json.previaId });
  assert.equal(padraoMudou.status, 409, padraoMudou.texto);
  assert.ok(padraoMudou.json.divergencias.includes('modelo'));

  const previa2 = await chamar(PORTA, 'POST', '/api/modelos-mensagens/previsualizar-oferta',
    'lucas-barbara', { oferta: ofertaBase, escolhaModelo: { tipo: 'padrao' } });
  assert.match(previa2.json.mensagemFinal, /Cabecalho B/);
  const aprovada = await chamar(PORTA, 'POST', '/api/ofertas/aprovar',
    'lucas-barbara', { oferta: ofertaBase, escolhaModelo: { tipo: 'padrao' }, previaId: previa2.json.previaId });
  assert.equal(aprovada.status, 200, aprovada.texto);
  assert.equal(aprovada.json.oferta.mensagemAprovada, previa2.json.mensagemFinal);
  assert.equal(aprovada.json.oferta.previaId, previa2.json.previaId);
});

test('HTTP: edicoes concorrentes de modelo retornam 200 e 409', async () => {
  const criado = await chamar(PORTA, 'POST', '/api/modelos-mensagens', 'mariana',
    { nome: 'Concorrente', cabecalho: 'Original' });
  const modelo = criado.json.modelo;
  const resultados = await Promise.all([
    chamar(PORTA, 'PUT', '/api/modelos-mensagens/' + modelo.id, 'mariana',
      { cabecalho: 'Edicao A', versaoEsperada: modelo.versao }),
    chamar(PORTA, 'PUT', '/api/modelos-mensagens/' + modelo.id, 'mariana',
      { cabecalho: 'Edicao B', versaoEsperada: modelo.versao })
  ]);
  assert.deepEqual(resultados.map((r) => r.status).sort(), [200, 409]);
  assert.equal(resultados.find((r) => r.status === 409).json.codigo,
    'modelo_conflito_versao');
  const lista = await chamar(PORTA, 'GET', '/api/modelos-mensagens', 'mariana');
  const atual = lista.json.modelos.find((m) => m.id === modelo.id);
  assert.equal(atual.versao, modelo.versao + 1);
});

test('HTTP: falha ao carregar modelos bloqueia sem fallback silencioso', async () => {
  const previaPadrao = await chamar(PORTA_FALHA, 'POST',
    '/api/modelos-mensagens/previsualizar-oferta', 'lucas-barbara',
    { oferta: ofertaBase, escolhaModelo: { tipo: 'padrao' } });
  assert.equal(previaPadrao.status, 503, previaPadrao.texto);
  assert.equal(previaPadrao.json.codigo, 'modelos_indisponiveis');

  const previaSelecionado = await chamar(PORTA_FALHA, 'POST',
    '/api/modelos-mensagens/previsualizar-oferta', 'lucas-barbara',
    { oferta: ofertaBase, escolhaModelo: { tipo: 'especifico', modeloId: 'mod_qualquer' } });
  assert.equal(previaSelecionado.status, 503, previaSelecionado.texto);

  const aprovar = await chamar(PORTA_FALHA, 'POST', '/api/ofertas/aprovar',
    'lucas-barbara', { oferta: ofertaBase, escolhaModelo: { tipo: 'padrao' }, previaId: 'prev_qualquer' });
  assert.equal(aprovar.status, 503, aprovar.texto);
  assert.equal(aprovar.json.codigo, 'modelos_indisponiveis');
});
