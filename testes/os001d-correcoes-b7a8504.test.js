'use strict';
const { evidenciaTeste } = require('./evidencia-teste'); // CTO-02
/* OS-001D correcoes do parecer CTO sobre b7a8504: preco/faixa,
   isolamento local por conta, lote-atual e persistencia da fila.
   Interface real em VM + HTTP real em homologacao; sem disparo real. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const vm = require('node:vm');
const { spawn } = require('node:child_process');

const raiz = path.join(__dirname, '..');
const ler = (rel) => fs.readFileSync(path.join(raiz, rel), 'utf8');
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

const galaxy = {
  titulo: 'Celular Samsung Galaxy A17, 128GB, 4GB RAM - Preto',
  marketplace: 'mercadolivre', itemId: 'MLB1234567890', shopId: 'loja-ml',
  preco: 920.55, precoAntigo: 1499, fonteDe: 'pagina-ml-bloco',
  fontePreco: 'pagina-ml', consultadoEm: '2026-12-27T12:00:00.000Z',
  percentualOff: 38,
  percentualComprovado: true, fontePercentual: 'pagina-ml',
  condicaoPagamento: { tipo: 'pix', fonte: 'pagina-ml', precoAlternativo: 969, parcelas: { quantidade: 10, valor: 96.9, semJuros: true } },
  linkAfiliado: 'https://meli.la/galaxy-teste', imagem: 'https://http2.mlstatic.com/galaxy.jpg',
  rotuloPreco: 'Por R$ 920,55 (38% OFF) no Pix', rotuloDe: 'De R$ 1.499,00',
  mensagemPronta: '*Celular Samsung Galaxy A17, 128GB, 4GB RAM - Preto*\n\n~De R$ 1.499,00~\n\nPor *R$ 920,55* (38% OFF) no Pix\n\nOu R$ 969,00 em 10x sem juros.\n\nhttps://meli.la/galaxy-teste\n\n_Esta oferta pode acabar a qualquer momento!_',
  precoSnapshot: { precoCentavos: 92055, precoOriginalCentavos: 149900, percentualOff: 38, tipoPreco: 'por', precoAlternativoCentavos: 96900, condicaoPagamento: { tipo: 'pix', precoAlternativoCentavos: 96900, parcelas: { quantidade: 10, valorCentavos: 9690, semJuros: true } }, fonte: 'pagina-ml', fonteDe: 'pagina-ml-bloco', consultadoEm: '2026-12-27T12:00:00.000Z', linkAfiliado: 'https://meli.la/galaxy-teste' }
};
const faixa = {
  titulo: 'Relógio Digital com Variações', marketplace: 'shopee',
  itemId: '123456789', shopId: '987654', preco: 13.99,
  priceMin: 13.99, priceMax: 28.99, rotuloPreco: 'A partir de R$ 13,99', mensagemPronta: '*Relógio Digital com Variações*\n\nA partir de *R$ 13,99*\n\nhttps://s.shopee.com.br/relogio-teste\n\n_Esta oferta pode acabar a qualquer momento!_',
  precoSnapshot: {
    precoCentavos: 1399, precoOriginalCentavos: null,
    faixaCentavos: { min: 1399, max: 2899 }, tipoPreco: 'a_partir_de',
    linkAfiliado: 'https://s.shopee.com.br/relogio-teste'
  },
  linkAfiliado: 'https://s.shopee.com.br/relogio-teste', imagem: 'https://down-br.img.susercontent.com/relogio.jpg'
};

function criarInterface(opcoes) {
  const opts = opcoes || {};
  const armazenamento = new Map(Object.entries(opts.legado || {}));
  const elementos = {
    app: { innerHTML: '', setAttribute() {} },
    overlay: {
      innerHTML: '', querySelector: () => null,
      querySelectorAll: () => []
    },
    toast: { textContent: '', style: {} }
  };
  const ouvintes = {};
  const estadoRede = {
    usuario: opts.usuario || 'lucas-barbara',
    filas: new Map(),
    modoSalvar: 'ok',
    chamadasPut: 0,
    previas: new Map()
  };
  function resposta(status, dados) {
    return {
      ok: status >= 200 && status < 300, status,
      json: async () => dados
    };
  }
  async function fetchStub(rota, init) {
    const metodo = (init && init.method) || 'GET';
    const corpo = init && init.body ? JSON.parse(init.body) : {};
    const usuario = estadoRede.usuario;
    if (rota === '/api/contas/eu') {
      return resposta(200, {
        conta: {
          login: usuario, id: usuario,
          nome: usuario === 'mariana' ? 'Mariana' : 'Lucas',
          admin: usuario === 'lucas-barbara'
        }
      });
    }
    if (rota === '/api/whatsapp-auto/fila' && metodo === 'GET') {
      return resposta(200, {
        usuario, fila: estadoRede.filas.get(usuario) || [],
        atualizadoEm: (estadoRede.filas.get(usuario) || []).length
          ? '2026-12-26T00:00:00.000Z' : null
      });
    }
    if (rota === '/api/whatsapp-auto/fila' && metodo === 'PUT') {
      estadoRede.chamadasPut += 1;
      if (estadoRede.modoSalvar === 'http500') {
        return resposta(500, { erro: 'falha simulada de persistência' });
      }
      if (estadoRede.modoSalvar === 'nulo') return resposta(200, null);
      estadoRede.filas.set(usuario, corpo.fila);
      return resposta(200, {
        usuario, fila: corpo.fila,
        atualizadoEm: new Date().toISOString()
      });
    }
    if (rota === '/api/shopee/encurtar') {
      return resposta(200, { shortLink: 'https://s.shopee.com.br/relogio-teste' });
    }
    if (rota === '/api/modelos-mensagens/previsualizar-oferta') {
      const o = corpo.oferta;
      const mensagemFinal = o.itemId === galaxy.itemId
        ? '*Celular Samsung Galaxy A17, 128GB, 4GB RAM - Preto*\n\n' +
          '~De R$ 1.499,00~\n\nPor *R$ 920,55* (38% OFF) no Pix\n\n' +
          'Ou R$ 969,00 em 10x sem juros.\n\nhttps://meli.la/galaxy-teste\n\n' +
          '_Esta oferta pode acabar a qualquer momento!_'
        : '*Relógio Digital com Variações*\n\nA partir de *R$ 13,99*\n\n' +
          'https://s.shopee.com.br/relogio-teste\n\n' +
          '_Esta oferta pode acabar a qualquer momento!_';
      const previaId = 'previa-' + o.itemId;
      estadoRede.previas.set(previaId, mensagemFinal);
      return resposta(200, { previaId, mensagemFinal });
    }
    if (rota === '/api/ofertas/aprovar') {
      const o = corpo.oferta;
      return resposta(200, {
        oferta: Object.assign({}, o, {
          aprovacaoId: 'aprovacao-' + o.itemId,
          aprovacaoVersao: 1,
          precoSnapshot: o.precoSnapshot || {
            precoCentavos: 92055, precoOriginalCentavos: 149900,
            faixaCentavos: null, tipoPreco: 'por',
            percentualOff: 38,
            condicaoPagamento: galaxy.condicaoPagamento,
            precoAlternativoCentavos: 96900,
            linkAfiliado: o.linkAfiliado
          },
          mensagemAprovada: estadoRede.previas.get(corpo.previaId)
        })
      });
    }
    if (rota === '/api/homologacao/simular-fila') {
      const fila = estadoRede.filas.get(usuario) || [];
      const resultados = fila.filter((i) => i.selecionada).map((i) => ({
        titulo: i.titulo, status: 'simulada',
        payload: { text: i.mensagemAprovada || i.msg }
      }));
      return resposta(200, {
        ok: true, simuladas: resultados.length, resultados,
        mensagem: 'Simulação concluída. Nada foi enviado ao WhatsApp.'
      });
    }
    const fixas = {
      '/api/homologacao/status': { homologacao: true },
      '/api/whatsapp-auto/status': {
        conectado: false, grupoNome: 'Grupo Teste', grupoJid: '222@g.us',
        intervaloSegundos: 180, limiteDiario: 30, restantesHoje: 30,
        enviadosHoje: 0, processando: false
      },
      '/api/whatsapp-auto/grupos': {
        grupos: [{ jid: '222@g.us', nome: 'Grupo Teste', participantes: 3 }]
      },
      '/api/whatsapp-auto/lote-atual': {
        ok: true, total: 0, enviadas: 0, pendentes: 0, itens: []
      },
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
    return resposta(404, { erro: 'rota não simulada: ' + rota });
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
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: () => ({
        style: {}, select() {}, remove() {}
      }),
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
  function clicar(acao) {
    const btn = { dataset: { action: acao } };
    ouvintes.click({
      target: {
        closest: (seletor) => seletor === '[data-action]' ? btn : null
      }
    });
  }
  return { contexto, armazenamento, elementos, estadoRede, clicar };
}

test('interface: De/Pix/alternativo e faixa no Garimpo, Gerador, Lotes, aprovação e simulação', async () => {
  const ui = criarInterface({
    legado: {
      affiliatesyncNotificacoesReaisV1: JSON.stringify([
        { texto: 'NOTIFICACAO LEGADA', em: '2026-12-26T00:00:00Z', lida: false }
      ]),
      affiliatesyncCuponsReaisV1: JSON.stringify([
        { codigo: 'LEGADO10', descricao: 'legado', marketplace: 'Shopee' }
      ]),
      affiliatesync_coupons_data: JSON.stringify([
        { codigo: 'ANTIGO10', descricao: 'antigo', marketplace: 'Shopee' }
      ]),
      affiliatesyncLinksImportadosV1: JSON.stringify([
        { titulo: 'Link legado', url: 'https://meli.la/legado' }
      ]),
      affiliatesync_links_data: JSON.stringify([
        { titulo: 'Link antigo', url: 'https://meli.la/antigo' }
      ]),
      affiliatesyncProdutosEnviadosV1: JSON.stringify([
        { chave: 'url:https://meli.la/legado', url: 'https://meli.la/legado' }
      ]),
      affiliatesyncFilaAprovadasV1: JSON.stringify([
        { p: { titulo: 'Fila legada', itemId: 'legada' }, selecionada: true }
      ]),
      affiliatesyncFilaUsuarioV1: 'mariana'
    }
  });
  const A = ui.contexto.window.AffiliateSyncApp;
  const E = A.estado;
  await A.carregarTudo();
  await esperar(20);
  assert.equal(E.fila.length, 0, 'fila legada de outra conta não entra');
  assert.equal(E.notificacoes.length, 0, 'notificação legada não vaza');
  assert.equal(ui.contexto.window.AffiliateSyncGestao.lerCupons().length, 0);
  assert.ok(!JSON.stringify(
    ui.contexto.window.AffiliateSyncGestao.linksCombinados()).includes('legado'));
  assert.equal(ui.contexto.window.GarimpoEnviados.ler().length, 0);
  assert.ok(ui.armazenamento.has('affiliatesyncCuponsReaisV1'),
    'legado preservado, não apagado');

  E.produtos = [galaxy, faixa];
  E.pagina = 'garimpo';
  A.render();
  assert.match(ui.elementos.app.innerHTML, /De R\$ 1\.499,00/);
  assert.match(ui.elementos.app.innerHTML, /Por R\$ 920,55 \(38% OFF\) no Pix/);
  assert.match(ui.elementos.app.innerHTML, /A partir de R\$ 13,99/);
  assert.doesNotMatch(ui.elementos.app.innerHTML, /R\$ 14,99/);
  const proposta = ui.contexto.window.AffiliateSyncOperacao
    .mensagemProposta(galaxy);
  assert.match(proposta, /~De R\$ 1\.499,00~/);
  assert.match(proposta, /Por \*R\$ 920,55\* \(38% OFF\) no Pix/);
  assert.match(proposta, /Ou R\$ 969,00 em 10x sem juros\./);
  assert.doesNotMatch(proposta, /R\$ 14,99/);
  assert.match(ui.contexto.window.AffiliateSyncOperacao
    .mensagemProposta(faixa), /A partir de \*R\$ 13,99\*/);

  E.geradorProduto = galaxy;
  ui.clicar('gerador-adicionar');
  await esperar(30);
  assert.match(ui.elementos.overlay.innerHTML, /1 oferta\(s\) adicionada\(s\)/);
  E.geradorProduto = faixa;
  ui.clicar('gerador-adicionar');
  await esperar(30);
  assert.equal(E.fila.length, 2);
  E.escolhaModelo = { tipo: 'sem' };
  A.gravarPreferencia('affiliatesyncModeloLoteEscolha',
    JSON.stringify({ tipo: 'sem' }));
  const previas = await ui.contexto.window.AffiliateSyncOperacao
    .revisarSelecionadas();
  assert.match(previas[0].mensagemFinal, /De R\$ 1\.499,00/);
  assert.match(previas[1].mensagemFinal, /A partir de \*R\$ 13,99\*/);
  E.pagina = 'lotes';
  A.render();
  assert.match(ui.elementos.app.innerHTML, /A partir de R\$ 13,99/);
  assert.match(ui.elementos.app.innerHTML, /Mensagem final completa/);
  await ui.contexto.window.AffiliateSyncOperacao.aprovarSelecionadas();
  assert.ok(E.fila.every((i) => i.aprovacaoId));
  assert.equal(E.fila[1].precoSnapshot.tipoPreco, 'a_partir_de');
  assert.deepEqual({ ...E.fila[1].precoSnapshot.faixaCentavos },
    { min: 1399, max: 2899 });
  E.destino = { jid: '222@g.us', nome: 'Grupo Teste' };
  ui.clicar('lab-simular-fila');
  await esperar(40);
  assert.equal(E.labResultado.simuladas, 2);
  assert.match(E.labResultado.resultados[0].payload.text, /De R\$ 1\.499,00/);
  assert.match(E.labResultado.resultados[1].payload.text,
    /A partir de \*R\$ 13,99\*/);

  /* Dados operacionais do Lucas para o teste de isolamento. */
  A.notificar('Aviso do Lucas');
  A.gravarJson('affiliatesyncCuponsReaisV1', [
    { codigo: 'LUCAS10', descricao: 'do Lucas', marketplace: 'Shopee' }
  ]);
  A.gravarJson('affiliatesyncLinksImportadosV1', [
    { titulo: 'Link do Lucas', url: 'https://meli.la/lucas' }
  ]);
  A.gravarJson('affiliatesyncLoteAgendadoV1',
    { horario: '2026-12-27T12:00:00.000Z' });
  A.gravarJson('affiliatesyncLoteIntervaloV1', 180);
  ui.contexto.window.GarimpoEnviados.marcarEnviados([
    { itemId: 'enviado-lucas', shopId: '1', url: 'https://meli.la/enviado-lucas' }
  ]);

  ui.estadoRede.usuario = 'mariana';
  A.confirmar = async () => true; // recuperacao legada confirmada
  await A.carregarTudo();
  await esperar(30);
  assert.equal(E.fila.length, 1, 'só a fila legada comprovada da Mariana');
  assert.equal(E.fila[0].p.titulo, 'Fila legada');
  assert.ok(!JSON.stringify(E.fila).includes('Galaxy'),
    'fila do Lucas não vaza para Mariana');
  assert.equal(E.notificacoes.length, 0);
  assert.equal(E.produtos.length, 0);
  assert.equal(E.destino, null);
  assert.equal(ui.contexto.window.AffiliateSyncGestao.lerCupons().length, 0);
  assert.ok(!JSON.stringify(
    ui.contexto.window.AffiliateSyncGestao.linksCombinados()).includes('lucas'));
  assert.equal(ui.contexto.window.GarimpoEnviados.ler().length, 0);
  assert.deepEqual({ ...E.escolhaModelo }, { tipo: 'padrao' });
  assert.deepEqual({ ...A.lerJson('affiliatesyncLoteAgendadoV1', {}) }, {});
  assert.equal(A.lerJson('affiliatesyncLoteIntervaloV1', 45), 45);

  A.notificar('Aviso da Mariana');
  A.gravarJson('affiliatesyncCuponsReaisV1', [
    { codigo: 'MARI10', descricao: 'da Mariana', marketplace: 'Shopee' }
  ]);
  ui.estadoRede.usuario = 'lucas-barbara';
  await A.carregarTudo();
  await esperar(30);
  assert.equal(E.fila.length, 2, 'fila do Lucas volta para o Lucas');
  assert.ok(E.notificacoes.some((n) => n.texto === 'Aviso do Lucas'));
  assert.ok(!E.notificacoes.some((n) => n.texto === 'Aviso da Mariana'));
  assert.equal(ui.contexto.window.AffiliateSyncGestao.lerCupons()[0].codigo,
    'LUCAS10');
  assert.deepEqual({ ...E.escolhaModelo }, { tipo: 'sem' });

  /* Falha e nulo ao salvar: sem sucesso, sem duplicar, com retry. */
  const antes = E.fila.length;
  ui.estadoRede.modoSalvar = 'http500';
  E.geradorProduto = Object.assign({}, galaxy, {
    titulo: 'Produto Retry', itemId: 'MLB-RETRY',
    linkAfiliado: 'https://meli.la/retry'
  });
  ui.clicar('gerador-adicionar');
  await esperar(40);
  assert.equal(E.fila.length, antes + 1);
  assert.equal(E.filaPendentePersistencia, true);
  assert.match(ui.elementos.overlay.innerHTML,
    /ainda não foi salva no servidor/);
  assert.doesNotMatch(ui.elementos.overlay.innerHTML,
    /oferta\(s\) adicionada\(s\) à fila/);
  E.pagina = 'lotes';
  A.render();
  assert.match(ui.elementos.app.innerHTML, /Salvar fila novamente/);
  ui.estadoRede.modoSalvar = 'nulo';
  await assert.rejects(() => A.salvarFilaAgora(),
    /ainda não foi salva no servidor/);
  assert.equal(E.fila.length, antes + 1, 'retry não duplica');
  ui.estadoRede.modoSalvar = 'ok';
  ui.clicar('fila-salvar-novamente');
  await esperar(40);
  assert.equal(E.filaPendentePersistencia, false);
  assert.equal(E.fila.length, antes + 1);
  assert.equal(ui.estadoRede.filas.get('lucas-barbara').length, antes + 1);
  assert.equal(ui.elementos.toast.textContent, 'Fila salva no servidor.');

  ui.clicar('sair');
  assert.equal(E.conta, null);
  assert.equal(E.fila.length, 0);
  assert.equal(E.notificacoes.length, 0);
  assert.equal(ui.contexto.location.href, '/logout');
  assert.ok(ui.armazenamento.has(
    'affiliatesyncCuponsReaisV1:lucas-barbara'),
  'dados do Lucas preservados na chave dele após logout');
});

test('interface: fila legada só migra com dono comprovável', async () => {
  const ui = criarInterface({
    legado: {
      affiliatesyncFilaUsuarioV1: 'lucas-barbara',
      affiliatesyncFilaAprovadasV1: JSON.stringify([{
        p: {
          titulo: 'Oferta Legada Comprovada', itemId: 'legada-ok',
          marketplace: 'mercadolivre', preco: 67.6,
          linkAfiliado: 'https://meli.la/legada-ok'
        },
        titulo: 'Oferta Legada Comprovada',
        estado: 'pendente', selecionada: true
      }])
    }
  });
  const A = ui.contexto.window.AffiliateSyncApp;
  A.confirmar = async () => true; // recuperacao legada confirmada
  await A.carregarTudo();
  await esperar(30);
  assert.equal(A.estado.fila.length, 1);
  assert.ok(ui.armazenamento.has(
    'affiliatesyncFilaAprovadasV1:lucas-barbara'));
  assert.ok(ui.armazenamento.has('affiliatesyncFilaAprovadasV1'),
    'chave legada preservada');
  ui.contexto.window.FilaUsuario.encerrarSessaoLocal();
});

/* ---------------- HTTP real em homologação ---------------- */
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'affiliatesync-b7a8504-'));
const SENHA = 'senha-teste-b7a8504';
const PORTA = 33000 + (process.pid % 1000);
let filho = null;
function cookieSessao(contaId) {
  const payload = Buffer.from(JSON.stringify({
    exp: Date.now() + 3600000, conta: { id: contaId }
  })).toString('base64url');
  const assinatura = crypto.createHmac('sha256', SENHA)
    .update(payload).digest('base64url');
  return 'affiliatesync_session=' +
    encodeURIComponent(payload + '.' + assinatura);
}
async function chamar(metodo, rota, contaId, corpo) {
  const r = await fetch('http://127.0.0.1:' + PORTA + rota, {
    method: metodo,
    headers: { 'content-type': 'application/json', cookie: cookieSessao(contaId) },
    body: corpo === undefined ? undefined : JSON.stringify(corpo)
  });
  const texto = await r.text();
  let json = null;
  try { json = JSON.parse(texto); } catch (e) {}
  return { status: r.status, json, texto };
}
test.before(async () => {
  const fixture = path.join(tmp, 'marketplace.json');
  fs.writeFileSync(fixture, JSON.stringify({
    shopeeNodes: [{
      itemId: faixa.itemId, shopId: faixa.shopId,
      productName: faixa.titulo, shopName: 'Loja Teste',
      priceMin: 13.99, priceMax: 28.99, priceDiscountRate: 0,
      imageUrl: ''
    }]
  }));
  const links = {};
  for (const oferta of [galaxy, faixa]) {
    const hash = crypto.createHash('sha256')
      .update(oferta.linkAfiliado).digest('hex');
    links[hash] = {
      hash, link: oferta.linkAfiliado, usuario: 'lucas-barbara',
      marketplace: oferta.marketplace, itemId: oferta.itemId,
      shopId: oferta.shopId, fonte: 'teste-http',
      ...(oferta.marketplace === 'mercadolivre'
        ? evidenciaTeste(oferta.linkAfiliado, 'lucas-barbara', oferta.itemId)
        : {})
    };
  }
  fs.writeFileSync(path.join(tmp, 'registro.json'), JSON.stringify({
    aprovacoes: {}, previas: {}, controle: {}, auditoria: [], links
  }));
  filho = spawn(process.execPath, ['server.js'], {
    cwd: raiz,
    env: Object.assign({}, process.env, {
      PORT: String(PORTA), PANEL_PASSWORD: SENHA, HOMOLOGACAO: '1',
      REGISTRO_OPERACIONAL_ARQUIVO: path.join(tmp, 'registro.json'),
      MODELOS_MENSAGENS_ARQUIVO: path.join(tmp, 'modelos.json'),
      CONTAS_ARQUIVO: path.join(tmp, 'contas.json'),
      WHATSAPP_AUTO_DIR: path.join(tmp, 'whatsapp'),
      HOMOLOGACAO_MARKETPLACE_FIXTURE: fixture,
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
    if (Date.now() > limite) throw new Error('servidor de teste não subiu');
    await esperar(250);
  }
});
test.after(() => {
  if (filho) filho.kill('SIGKILL');
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('HTTP: prévia/aprovação/simulação preservam De e faixa; lote-atual usa carregarFila', async () => {
  const cfg = await chamar('POST', '/api/whatsapp-auto/config', 'lucas-barbara',
    { enabled: true, grupoJid: '222@g.us', grupoNome: 'Grupo Teste' });
  assert.equal(cfg.status, 200, cfg.texto);
  const aprovadas = [];
  for (const oferta of [galaxy, faixa]) {
    const previa = await chamar('POST',
      '/api/modelos-mensagens/previsualizar-oferta', 'lucas-barbara',
      { oferta, escolhaModelo: { tipo: 'sem' } });
    assert.equal(previa.status, 200, previa.texto);
    if (oferta === galaxy) {
      assert.match(previa.json.mensagemFinal, /~De R\$ 1\.499,00~/);
      assert.match(previa.json.mensagemFinal,
        /Por \*R\$ 920,55\* \(38% OFF\) no Pix/);
      assert.match(previa.json.mensagemFinal,
        /Ou R\$ 969,00 em 10x sem juros\./);
      assert.doesNotMatch(previa.json.mensagemFinal, /R\$ 14,99/);
    } else {
      assert.match(previa.json.mensagemFinal, /A partir de \*R\$ 13,99\*/);
      assert.doesNotMatch(previa.json.mensagemFinal, /Por apenas/);
    }
    const aprovacao = await chamar('POST', '/api/ofertas/aprovar',
      'lucas-barbara', {
        oferta, escolhaModelo: { tipo: 'sem' },
        previaId: previa.json.previaId
      });
    assert.equal(aprovacao.status, 200, aprovacao.texto);
    assert.equal(aprovacao.json.oferta.mensagemAprovada,
      previa.json.mensagemFinal);
    aprovadas.push(aprovacao.json.oferta);
  }
  assert.equal(aprovadas[1].precoSnapshot.tipoPreco, 'a_partir_de');
  assert.deepEqual(aprovadas[1].precoSnapshot.faixaCentavos,
    { min: 1399, max: 2899 });
  const itens = aprovadas.map((oferta) => ({
    p: oferta, oferta, titulo: oferta.titulo, estado: 'pendente',
    selecionada: true, aprovacaoId: oferta.aprovacaoId,
    precoSnapshot: oferta.precoSnapshot,
    mensagemAprovada: oferta.mensagemAprovada
  }));
  const salva = await chamar('PUT', '/api/whatsapp-auto/fila',
    'lucas-barbara', { fila: itens });
  assert.equal(salva.status, 200, salva.texto);
  const lote = await chamar('GET', '/api/whatsapp-auto/lote-atual',
    'lucas-barbara');
  assert.equal(lote.status, 200, lote.texto);
  assert.equal(lote.json.ok, true);
  assert.equal(lote.json.totalSelecionado, 2);
  assert.equal(lote.json.usuario, 'lucas-barbara');
  const loteMariana = await chamar('GET', '/api/whatsapp-auto/lote-atual',
    'mariana');
  assert.equal(loteMariana.status, 200, loteMariana.texto);
  assert.equal(loteMariana.json.totalSelecionado, 0);
  itens[0].selecionada = false;
  const salvaFaixa = await chamar('PUT', '/api/whatsapp-auto/fila',
    'lucas-barbara', { fila: itens });
  assert.equal(salvaFaixa.status, 200, salvaFaixa.texto);
  const sim = await chamar('POST', '/api/homologacao/simular-fila',
    'lucas-barbara', { grupoJid: '222@g.us' });
  assert.equal(sim.status, 200, sim.texto);
  assert.equal(sim.json.simuladas, 1, sim.texto);
  const textos = sim.json.resultados.map((r) =>
    (r.payload && (r.payload.text || r.payload.caption)) || '').join('\n');
  assert.match(textos, /A partir de \*R\$ 13,99\*/);
  assert.doesNotMatch(textos, /R\$ 14,99/);
});
