'use strict';
/* RO Shopee (reteste ef3dd63): previa sem link apos encurtar e link
   s.shopee da propria conta rejeitado na busca por link.
   Unidade (resolver/proposta) + interface VM + HTTP real homologacao.
   Nenhum disparo, nenhum preco/link inventado. */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { spawn } = require('node:child_process');

const envioSeguro = require('../envioSeguro');
const garimpo = require('../garimpoPlataformas');
const raiz = path.join(__dirname, '..');
const ler = (rel) => fs.readFileSync(path.join(raiz, rel), 'utf8');

function respRedirect(location) {
  return {
    status: 302, ok: false,
    headers: { get: (n) => (n.toLowerCase() === 'location' ? location : null) },
    text: async () => ''
  };
}
function respHtml(html) {
  return {
    status: 200, ok: true,
    headers: { get: () => null },
    text: async () => html
  };
}

test('resolver: s.shopee segue hops legitimos (http elevado, universal-link, shopee.com)', async () => {
  const chamadas = [];
  const fetchFn = async (url) => {
    chamadas.push(url);
    if (url === 'https://s.shopee.com.br/4LDXy5I5u5') {
      return respRedirect('http://www.shopee.com.br/universal-link/product/111/222?x=1');
    }
    throw new Error('nao deveria buscar ' + url);
  };
  const r = await envioSeguro.resolverLinkMarketplace(
    'https://s.shopee.com.br/4LDXy5I5u5',
    { usuario: 'lucas-barbara', buscarRegistro: async () => null, fetchFn });
  assert.equal(r.shopId, '111');
  assert.equal(r.itemId, '222');
  assert.equal(r.titularidadeComprovada, false);
  // Hop http foi elevado e a identidade veio do redirect, sem buscar a pagina.
  assert.deepEqual(chamadas, ['https://s.shopee.com.br/4LDXy5I5u5']);
  assert.match(r.finalUrl, /^https:\/\/www\.shopee\.com\.br\/universal-link\/product\/111\/222/);

  const r2 = await envioSeguro.resolverLinkMarketplace(
    'https://shp.ee/abc',
    { buscarRegistro: async () => null,
      fetchFn: async () => respRedirect('https://shopee.com/product/333/444') });
  assert.equal(r2.shopId, '333');
  assert.equal(r2.itemId, '444');
});

test('resolver: link gerado pela propria conta resolve pelo registro, sem rede', async () => {
  let buscou = false;
  const r = await envioSeguro.resolverLinkMarketplace(
    'https://s.shopee.com.br/4LDXy5I5u5',
    { usuario: 'lucas-barbara',
      buscarRegistro: async () => ({
        usuario: 'lucas-barbara', marketplace: 'shopee',
        itemId: '222', shopId: '111',
        comprovacao: 'geracao_servidor',
        fonte: 'generateShortLink-conta-autenticada' }),
      fetchFn: async () => { buscou = true; throw new Error('rede'); } });
  assert.equal(buscou, false);
  assert.equal(r.itemId, '222');
  assert.equal(r.shopId, '111');
  assert.equal(r.titularidadeComprovada, true);
  assert.equal(r.linkAfiliado, 'https://s.shopee.com.br/4LDXy5I5u5');
});

test('resolver: link de outra conta nao ganha titularidade', async () => {
  const r = await envioSeguro.resolverLinkMarketplace(
    'https://s.shopee.com.br/de-outra-conta',
    { usuario: 'lucas-barbara',
      buscarRegistro: async () => ({
        usuario: 'mariana', marketplace: 'shopee',
        itemId: '222', shopId: '111' }),
      fetchFn: async () => respRedirect('https://shopee.com.br/product/111/222') });
  assert.equal(r.itemId, '222');
  assert.equal(r.titularidadeComprovada, false);
  assert.equal(r.linkAfiliado, null);
});

test('resolver: dominio arbitrario inicial e em redirect bloqueado sem requisicao ao destino', async () => {
  const chamadas = [];
  const fetchFn = async (url) => {
    chamadas.push(url);
    return respRedirect('https://evil.example/product/111/222');
  };
  await assert.rejects(
    envioSeguro.resolverLinkMarketplace('https://evil.example/x',
      { buscarRegistro: async () => null, fetchFn }),
    (e) => e.codigo === 'dominio_nao_permitido');
  await assert.rejects(
    envioSeguro.resolverLinkMarketplace('https://s.shopee.com.br/abc',
      { buscarRegistro: async () => null, fetchFn }),
    (e) => e.codigo === 'dominio_nao_permitido' &&
      /domínio não permitido/.test(e.message));
  assert.deepEqual(chamadas, ['https://s.shopee.com.br/abc']);
  // Host parecido nao passa: sufixo precisa ser dominio registravel exato.
  assert.equal(envioSeguro.hostResolucaoAutorizado('s.shopee.com.br.evil.example'), false);
  assert.equal(envioSeguro.hostResolucaoAutorizado('fakeshop.ee'), false);
  assert.equal(envioSeguro.hostResolucaoAutorizado('s.shopee.com.br.'), true);
});

test('resolver: sem identidade comprovada bloqueia, sem produto semelhante do HTML', async () => {
  const html = '<html><a href="https://shopee.com.br/outro-i.999.888">semelhante</a></html>';
  await assert.rejects(
    envioSeguro.resolverLinkMarketplace('https://s.shopee.com.br/sem-identidade',
      { buscarRegistro: async () => null,
        fetchFn: async () => respHtml(html) }),
    (e) => e.codigo === 'identidade_nao_comprovada' && e.status === 422);
});

test('proposta servidor: mensagem completa com link curto exato, faixa preservada', () => {
  const proposta = garimpo.propostaComLinkShopee(
    { titulo: 'Fone AIWA AWS-EB-05-B', preco: 99.9,
      imagem: 'https://x/foto.jpg' },
    'https://s.shopee.com.br/novo-exato',
    'https://shopee.com.br/product/111/222',
    { shopId: '111', itemId: '222' });
  assert.match(proposta.mensagemProposta, /Por \*R\$ 99,90\*/);
  assert.ok(proposta.mensagemProposta.endsWith(
    'https://s.shopee.com.br/novo-exato\n\n_Esta oferta pode acabar a qualquer momento!_'));
  assert.equal((proposta.mensagemProposta.match(/https:\/\//g) || []).length, 1);
  assert.equal(proposta.precoSnapshot.linkAfiliado,
    'https://s.shopee.com.br/novo-exato');

  const faixa = garimpo.propostaComLinkShopee(
    { titulo: 'Relogio', preco: 13.99, priceMin: 13.99, priceMax: 28.99,
      imagem: 'https://x/foto.jpg' },
    'https://s.shopee.com.br/faixa-exata',
    'https://shopee.com.br/product/111/333',
    { shopId: '111', itemId: '333' });
  assert.match(faixa.mensagemProposta, /A partir de \*R\$ 13,99\*/);
  assert.ok(faixa.mensagemProposta.includes('https://s.shopee.com.br/faixa-exata'));
  assert.deepEqual(faixa.precoSnapshot.faixaCentavos, { min: 1399, max: 2899 });
});

/* ---------------- Interface (VM) ---------------- */
function criarInterface() {
  const armazenamento = new Map();
  const elementos = {
    app: { innerHTML: '', setAttribute() {} },
    overlay: { innerHTML: '', querySelector: () => null, querySelectorAll: () => [] },
    toast: { textContent: '', style: {} }
  };
  const ouvintes = {};
  const previas = new Map();
  function resposta(status, dados) {
    return { ok: status >= 200 && status < 300, status, json: async () => dados };
  }
  async function fetchStub(rota, init) {
    const metodo = (init && init.method) || 'GET';
    const corpo = init && init.body ? JSON.parse(init.body) : {};
    if (rota === '/api/shopee/encurtar') {
      // Servidor gera OUTRO codigo curto e devolve a mensagem completa
      // composta por ele com esse link exato (contrato novo).
      const proposta = garimpo.propostaComLinkShopee(corpo.oferta,
        'https://s.shopee.com.br/gerado-na-fila',
        corpo.originUrl, { shopId: String(corpo.shopId), itemId: String(corpo.itemId) });
      return resposta(200, Object.assign(
        { shortLink: 'https://s.shopee.com.br/gerado-na-fila',
          titularidadeRegistrada: true }, proposta));
    }
    if (rota === '/api/modelos-mensagens/previsualizar-oferta') {
      const o = corpo.oferta;
      const mensagemFinal = '*Fone AIWA AWS-EB-05-B*\n\nPor *R$ 99,90*\n\n' +
        o.linkAfiliado + '\n\n_Esta oferta pode acabar a qualquer momento!_';
      previas.set('previa-1', mensagemFinal);
      return resposta(200, { previaId: 'previa-1', mensagemFinal,
        linkAfiliado: o.linkAfiliado });
    }
    if (rota === '/api/ofertas/aprovar') {
      return resposta(200, { oferta: Object.assign({}, corpo.oferta, {
        aprovacaoId: 'apr-1', aprovacaoVersao: 1,
        mensagemAprovada: previas.get(corpo.previaId),
        precoSnapshot: Object.assign({}, corpo.oferta.precoSnapshot,
          { linkAfiliado: corpo.oferta.linkAfiliado })
      }) });
    }
    if (rota === '/api/whatsapp-auto/fila' && metodo === 'PUT') {
      return resposta(200, { usuario: 'lucas-barbara', fila: corpo.fila,
        atualizadoEm: new Date().toISOString() });
    }
    if (rota === '/api/whatsapp-auto/fila') {
      return resposta(200, { usuario: 'lucas-barbara', fila: [],
        atualizadoEm: new Date().toISOString() });
    }
    return resposta(404, { erro: 'rota nao simulada: ' + rota });
  }
  const contexto = {
    console, setTimeout, clearTimeout, setInterval, clearInterval,
    URLSearchParams, Promise, Date, JSON, Math, Set, Map,
    localStorage: {
      getItem: (k) => armazenamento.has(k) ? armazenamento.get(k) : null,
      setItem: (k, v) => armazenamento.set(k, String(v)),
      removeItem: (k) => armazenamento.delete(k)
    },
    document: {
      hidden: false,
      documentElement: { dataset: {}, style: { setProperty() {} } },
      addEventListener: (tipo, fn) => { ouvintes[tipo] = fn; },
      getElementById: (id) => elementos[id] || null,
      querySelector: () => null, querySelectorAll: () => [],
      createElement: () => ({ style: {}, select() {}, remove() {} }),
      body: { appendChild() {} }
    },
    location: { hash: '', pathname: '/', search: '', href: '/' },
    history: { replaceState() {} },
    navigator: {}, addEventListener() {}, scrollTo() {},
    fetch: fetchStub,
    FormData: class { get() { return ''; } },
    Blob: class {}, URL: { createObjectURL: () => '', revokeObjectURL() {} }
  };
  contexto.window = contexto;
  contexto.globalThis = contexto;
  vm.createContext(contexto);
  for (const rel of ['public/js/fila-usuario.js', 'public/js/garimpo-enviados.js',
    'public/js/app/core.js', 'public/js/app/operacao.js']) {
    vm.runInContext(ler(rel), contexto, { filename: rel });
  }
  return { contexto, elementos };
}

test('interface: garimpo -> fila -> previa -> aprovacao com link exato unico', async () => {
  const ui = criarInterface();
  const A = ui.contexto.window.AffiliateSyncApp;
  const Op = ui.contexto.window.AffiliateSyncOperacao;
  const E = A.estado;
  E.conta = { login: 'lucas-barbara', id: 'lucas-barbara', nome: 'Lucas', admin: true };
  E.fila = [];
  await ui.contexto.window.FilaUsuario.iniciar({
    usuario: 'lucas-barbara', lerLocal: () => [], aplicar: () => {} });
  // Produto como o servidor entrega no garimpo (mensagem com offerLink).
  const produto = garimpo.norm({
    itemId: 222, shopId: 111, productName: 'Fone AIWA AWS-EB-05-B',
    price: '99.90', imageUrl: 'https://x/foto.jpg',
    offerLink: 'https://s.shopee.com.br/do-garimpo',
    productLink: 'https://shopee.com.br/product/111/222'
  }, 'shopee');
  produto.marketplace = 'shopee'; produto.plataforma = 'shopee';
  assert.ok(produto.mensagemPronta.includes('do-garimpo'));

  const r = await Op.adicionarProdutos([produto]);
  assert.equal(r.adicionadas, 1, JSON.stringify(r));
  assert.equal(E.fila.length, 1);
  const item = E.fila[0];
  // Previa da fila completa, com o link registrado exato (nao vazia,
  // nao o codigo anterior do garimpo).
  assert.ok(item.msg.includes('https://s.shopee.com.br/gerado-na-fila'), item.msg);
  assert.ok(!item.msg.includes('do-garimpo'));
  assert.equal(item.p.linkAfiliado, 'https://s.shopee.com.br/gerado-na-fila');
  assert.equal(item.p.offerLink, 'https://s.shopee.com.br/gerado-na-fila');
  assert.equal(item.p.precoSnapshot.linkAfiliado,
    'https://s.shopee.com.br/gerado-na-fila');

  E.escolhaModelo = { tipo: 'sem' };
  const previas = await Op.revisarSelecionadas();
  assert.ok(previas[0].mensagemFinal.includes(
    'https://s.shopee.com.br/gerado-na-fila'));
  assert.equal(previas[0].linkAfiliado, 'https://s.shopee.com.br/gerado-na-fila');
  await Op.aprovarSelecionadas();
  assert.equal(E.fila[0].mensagemAprovada, previas[0].mensagemFinal);
  assert.equal(E.fila[0].msg, previas[0].mensagemFinal);

  // Link curto colado sem https tambem e extraido.
  assert.equal(Op.extrairLinkCompartilhado('s.shopee.com.br/4LDXy5I5u5'),
    'https://s.shopee.com.br/4LDXy5I5u5');
  ui.contexto.window.FilaUsuario.encerrarSessaoLocal();
});

/* ---------------- HTTP real ---------------- */
const SENHA = 'senha-teste-ro-shopee';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'affiliatesync-ro-shopee-'));
const PORTA = 33000 + (process.pid % 2000);
let filho = null;
function cookieSessao(contaId) {
  const payload = Buffer.from(JSON.stringify({
    exp: Date.now() + 3600000, conta: contaId ? { id: contaId } : null
  })).toString('base64url');
  const assinatura = crypto.createHmac('sha256', SENHA)
    .update(payload).digest('base64url');
  return 'affiliatesync_session=' + encodeURIComponent(payload + '.' + assinatura);
}
async function chamar(metodo, rota, contaId, corpo) {
  const r = await fetch('http://127.0.0.1:' + PORTA + rota, {
    method: metodo,
    headers: { 'content-type': 'application/json',
      ...(contaId ? { cookie: cookieSessao(contaId) } : {}) },
    body: corpo === undefined ? undefined : JSON.stringify(corpo)
  });
  const texto = await r.text();
  let json = null; try { json = JSON.parse(texto); } catch (e) {}
  return { status: r.status, json, texto };
}

test.before(async () => {
  await require('../registroOperacional').salvarLink({
    link: 'https://s.shopee.com.br/4LDXy5I5u5', usuario: 'lucas-barbara',
    marketplace: 'shopee', itemId: '222', shopId: '111',
    comprovacao: 'geracao_servidor',
    fonte: 'generateShortLink-conta-autenticada' },
    { arquivo: path.join(tmp, 'registro.json'), env: {} });
  filho = spawn(process.execPath, ['server.js'], {
    cwd: raiz,
    env: Object.assign({}, process.env, {
      PORT: String(PORTA), PANEL_PASSWORD: SENHA, HOMOLOGACAO: '1',
      REGISTRO_OPERACIONAL_ARQUIVO: path.join(tmp, 'registro.json'),
      CONTAS_ARQUIVO: path.join(tmp, 'contas.json'),
      SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: '',
      BLOQUEIO_GLOBAL_DISPAROS: ''
    }),
    stdio: ['ignore', 'pipe', 'pipe']
  });
  const limite = Date.now() + 20000;
  for (;;) {
    try {
      const r = await chamar('GET', '/api/homologacao/status', 'lucas-barbara');
      if (r.status === 200) break;
    } catch (e) {}
    if (Date.now() > limite) throw new Error('servidor de teste nao subiu');
    await new Promise((res) => setTimeout(res, 250));
  }
});
test.after(() => {
  if (filho) filho.kill('SIGKILL');
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('HTTP: s.shopee da propria conta resolve; dominio mau e sem sessao bloqueados', async () => {
  const ok = await chamar('POST', '/api/resolver-link', 'lucas-barbara',
    { url: 'https://s.shopee.com.br/4LDXy5I5u5' });
  assert.equal(ok.status, 200, ok.texto);
  assert.equal(ok.json.itemId, '222');
  assert.equal(ok.json.shopId, '111');
  assert.equal(ok.json.titularidadeComprovada, true);
  assert.equal(ok.json.linkAfiliado, 'https://s.shopee.com.br/4LDXy5I5u5');

  const mau = await chamar('POST', '/api/resolver-link', 'lucas-barbara',
    { url: 'https://evil.example/product/111/222' });
  assert.equal(mau.status, 400, mau.texto);
  assert.equal(mau.json.codigo, 'dominio_nao_permitido');

  const semSessao = await chamar('POST', '/api/resolver-link', null,
    { url: 'https://s.shopee.com.br/4LDXy5I5u5' });
  assert.equal(semSessao.status, 401, semSessao.texto);
});

test('HTTP: previa Shopee completa com link exato e aprovacao identica', async () => {
  const oferta = {
    titulo: 'Fone AIWA AWS-EB-05-B', nome: 'Fone AIWA AWS-EB-05-B',
    marketplace: 'shopee', preco: 99.9, itemId: '222', shopId: '111',
    link: 'https://s.shopee.com.br/4LDXy5I5u5',
    linkAfiliado: 'https://s.shopee.com.br/4LDXy5I5u5',
    offerLink: 'https://s.shopee.com.br/codigo-antigo',
    productLink: 'https://shopee.com.br/product/111/222',
    imagem: 'https://x/foto.jpg'
  };
  const previa = await chamar('POST',
    '/api/modelos-mensagens/previsualizar-oferta', 'lucas-barbara',
    { oferta, escolhaModelo: { tipo: 'sem' } });
  assert.equal(previa.status, 200, previa.texto);
  assert.ok(previa.json.mensagemFinal.includes(
    'https://s.shopee.com.br/4LDXy5I5u5'), previa.json.mensagemFinal);
  assert.ok(!previa.json.mensagemFinal.includes('codigo-antigo'));
  assert.equal((previa.json.mensagemFinal.match(/https:\/\//g) || []).length, 1);
  assert.equal(previa.json.linkAfiliado, 'https://s.shopee.com.br/4LDXy5I5u5');

  const aprovacao = await chamar('POST', '/api/ofertas/aprovar',
    'lucas-barbara',
    { oferta, escolhaModelo: { tipo: 'sem' }, previaId: previa.json.previaId });
  assert.equal(aprovacao.status, 200, aprovacao.texto);
  assert.equal(aprovacao.json.oferta.mensagemAprovada,
    previa.json.mensagemFinal);
  assert.equal(aprovacao.json.oferta.precoSnapshot.linkAfiliado,
    'https://s.shopee.com.br/4LDXy5I5u5');
});
