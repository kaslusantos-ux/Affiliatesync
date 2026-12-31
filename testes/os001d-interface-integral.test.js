'use strict';
/* OS-001D substituicao integral: shell minimo do prototipo 00c6895,
   modulos por area, login no prototipo e nenhuma camada legada. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const raiz = path.join(__dirname, '..');
const ler = (rel) => fs.readFileSync(path.join(raiz, rel), 'utf8');

test('shell minimo carrega somente prototipo e modulos novos', () => {
  const html = ler('public/index.html');
  assert.ok(html.length < 3000, 'shell minimo');
  for (const asset of ['/css/prototipo.css', '/js/fila-usuario.js',
    '/js/garimpo-enviados.js', '/js/misturar-categorias.js',
    '/js/app/core.js', '/js/app/operacao.js', '/js/app/gestao.js',
    '/js/app/configuracoes.js']) {
    assert.ok(html.includes(asset), asset);
  }
  for (const legado of ['os001d-interface', 'os001d.css', 'celular.css',
    'tablet.css', 'notebook.css', 'homologacao-simulacao',
    'garimpo-plataformas', 'credenciais-links', 'whatsapp-usuario',
    'lote-status', 'ambientes.js']) {
    assert.ok(!html.includes(legado), 'sem legado ' + legado);
    assert.ok(!fs.existsSync(path.join(raiz, 'public', 'js', legado)) &&
      !fs.existsSync(path.join(raiz, 'public', 'css', legado)), legado + ' removido');
  }
  const publicos = [];
  (function listar(dir) {
    for (const nome of fs.readdirSync(dir)) {
      const caminho = path.join(dir, nome);
      if (fs.statSync(caminho).isDirectory()) listar(caminho);
      else publicos.push(path.relative(raiz, caminho));
    }
  })(path.join(raiz, 'public'));
  assert.ok(!publicos.some((p) => p.includes('backup-antes') || p.includes('preview-redesign')),
    'sem backups/previews legados servidos');
});

test('todas as paginas do prototipo existem nos modulos', () => {
  const js = ['core', 'operacao', 'gestao', 'configuracoes']
    .map((n) => ler('public/js/app/' + n + '.js')).join('\n');
  for (const pagina of ['inicio', 'garimpo', 'lotes', 'cupons', 'links',
    'estatisticas', 'config', 'laboratorio', 'mais']) {
    assert.ok(js.includes("'" + pagina + "'"), pagina);
  }
  for (const texto of ['Dashboard', 'Garimpo', 'Lotes', 'Cupons', 'Meus links',
    'Estatísticas', 'Configurações', 'Laboratório de Testes', 'Nova oferta',
    'Operação', 'Gestão', 'Sistema', 'Notificações', 'Minha conta']) {
    assert.ok(js.includes(texto), texto);
  }
  assert.doesNotMatch(js, /\b(alert|confirm|prompt)\s*\(/);
});

test('precoInfo apenas exibe snapshot/rotulos normalizados pelo servidor', () => {
  const armazenamento = new Map();
  const contexto = {
    console, setTimeout, clearTimeout, setInterval, clearInterval,
    localStorage: {
      getItem: (k) => armazenamento.get(k) || null,
      setItem: (k, v) => armazenamento.set(k, String(v)),
      removeItem: (k) => armazenamento.delete(k)
    },
    document: {
      documentElement: { dataset: {}, style: { setProperty() {} } },
      addEventListener() {}, getElementById: () => null,
      querySelector: () => null, querySelectorAll: () => []
    },
    location: { hash: '', pathname: '/', search: '' },
    history: { replaceState() {} },
    navigator: {}, addEventListener() {},
    fetch: () => Promise.reject(new Error('sem rede'))
  };
  contexto.window = contexto;
  vm.createContext(contexto);
  vm.runInContext(ler('public/js/app/core.js'), contexto);
  const precoInfo = contexto.window.AffiliateSyncApp.precoInfo;
  // Sem snapshot do servidor, interface nao converte reais nem inventa rotulo.
  assert.equal(precoInfo({ preco: '84.47' }).rotulo, '');
  assert.equal(precoInfo({ precoCentavos: 6760 }).por, null);
  const galaxy = precoInfo({
    marketplace: 'mercadolivre', itemId: 'MLB1234567890',
    rotuloPreco: 'Por R$ 920,55 (38% OFF) no Pix', rotuloDe: 'De R$ 1.499,00',
    precoSnapshot: { precoCentavos: 92055, precoOriginalCentavos: 149900,
      percentualOff: 38, tipoPreco: 'por', precoAlternativoCentavos: 96900,
      condicaoPagamento: { tipo: 'pix', precoAlternativoCentavos: 96900 } }
  });
  assert.equal(galaxy.rotulo, 'Por R$ 920,55 (38% OFF) no Pix');
  assert.equal(galaxy.de, 149900);
  assert.equal(galaxy.deCentavos, 149900);
  assert.equal(galaxy.porCentavos, 92055);
  assert.equal(galaxy.alternativoCentavos, 96900);
  const faixaAprovada = precoInfo({
    marketplace: 'shopee', preco: 13.99, rotuloPreco: 'A partir de R$ 13,99',
    precoSnapshot: {
      precoCentavos: 1399, precoOriginalCentavos: null,
      faixaCentavos: { min: 1399, max: 2899 }, tipoPreco: 'a_partir_de'
    }
  });
  assert.equal(faixaAprovada.rotulo, 'A partir de R$ 13,99');
  assert.deepEqual({ ...faixaAprovada.faixaCentavos }, { min: 1399, max: 2899 });
});

test('login, primeiro acesso e rotas antigas integradas ao prototipo', () => {
  const server = ler('server.js');
  assert.match(server, /function paginaAcesso/);
  assert.match(server, /css\/prototipo\.css/);
  assert.match(server, /Descontinhos da Babi/);
  assert.match(server, /Primeiro acesso/);
  assert.match(server, /redirect\('\/\#config\/conta'\)/);
  assert.match(server, /redirect\("\/#config\/integracoes"\)/);
  assert.ok(!fs.existsSync(path.join(raiz, 'contas-pagina.js')));
  assert.ok(!fs.existsSync(path.join(raiz, 'shopee-conta-pagina.js')));
});

test('fluxo preservado: selecao nao aprova, previa integral, um destino', () => {
  const operacao = ler('public/js/app/operacao.js');
  assert.match(operacao, /estado: 'pendente'/);
  assert.match(operacao, /delete produto\.aprovacaoId/);
  assert.match(operacao, /previsualizar-oferta/);
  assert.match(operacao, /\/api\/ofertas\/aprovar/);
  assert.match(operacao, /previaId/);
  assert.match(operacao, /Um único destino por lote/);
  assert.match(operacao, /Multi-grupo continua indisponível/);
  assert.match(operacao, /simular-fila/);
  const gestao = ler('public/js/app/gestao.js');
  assert.match(gestao, /affiliatesyncCuponsReaisV1/);
  assert.match(gestao, /Sem fonte real ainda/);
  const config = ler('public/js/app/configuracoes.js');
  assert.match(config, /Modelos de mensagens/);
  assert.match(config, /Bloqueio global de disparos/);
  assert.match(config, /Backup operacional/);
});
