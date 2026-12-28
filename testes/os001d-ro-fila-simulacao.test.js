'use strict';
/* RO fila/simulacao: 404 fila_aprovadas sem sucesso falso, aprovacao
   registrada preservada apos salvar (resumo do servidor) e destino
   simulado explicito somente em homologacao. Sem disparo real. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const http = require('node:http');
const { spawn } = require('node:child_process');

const raiz = path.join(__dirname, '..');
const filaUsuario = require('../filaUsuario');
const envioSeguro = require('../envioSeguro');
const registro = require('../registroOperacional');
const ambiente = require('../ambienteHomologacao');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'affiliatesync-ro-fila-'));
const arquivoRegistro = path.join(tmp, 'registro.json');
const opRegistro = { arquivo: arquivoRegistro, env: {} };

const ofertaShopee = {
  titulo: 'Relógio Digital com Variações', nome: 'Relógio Digital com Variações',
  marketplace: 'shopee', itemId: '123456789', shopId: '987654',
  preco: 13.99, priceMin: 13.99, priceMax: 28.99,
  link: 'https://s.shopee.com.br/relogio-ro-fila',
  linkAfiliado: 'https://s.shopee.com.br/relogio-ro-fila',
  imagem: 'https://down-br.img.susercontent.com/relogio.jpg'
};

async function aprovacaoRegistrada() {
  await registro.salvarLink({
    link: ofertaShopee.linkAfiliado, usuario: 'lucas-barbara',
    marketplace: 'shopee', itemId: ofertaShopee.itemId,
    shopId: ofertaShopee.shopId
  }, opRegistro);
  const aprovada = envioSeguro.aprovarOferta(
    Object.assign({}, ofertaShopee), 'lucas-barbara');
  aprovada.aprovacaoId = 'apr_ro_fila_teste';
  await registro.salvarAprovacao({
    id: aprovada.aprovacaoId, usuario: 'lucas-barbara',
    marketplace: 'shopee', itemId: ofertaShopee.itemId,
    snapshot: aprovada.precoSnapshot, mensagem: aprovada.mensagemAprovada,
    versao: 1, aprovadoEm: aprovada.aprovadoEm
  }, opRegistro);
  return aprovada;
}
function itemAprovado(aprovada) {
  // Como a UI montava: produto com exigencia obsoleta e item com
  // snapshot divergente do produto aprovado.
  const p = Object.assign({}, aprovada, {
    exigeNovaAprovacao: true,
    motivoNovaAprovacao: 'enriquecimento_apos_aprovacao'
  });
  return {
    p, oferta: p, titulo: aprovada.titulo, estado: 'pendente',
    selecionada: true, aprovacaoId: aprovada.aprovacaoId,
    precoSnapshot: Object.assign({}, aprovada.precoSnapshot,
      { precoCentavos: 1 }),
    mensagemAprovada: aprovada.mensagemAprovada,
    exigeNovaAprovacao: true,
    motivoNovaAprovacao: 'enriquecimento_apos_aprovacao'
  };
}

test('migration somente fila_aprovadas, idempotente, RLS service_role', () => {
  const sql = fs.readFileSync(path.join(raiz,
    'supabase/migrations/20261227_fila_aprovadas_homologacao.sql'), 'utf8');
  assert.match(sql, /create table if not exists public\.fila_aprovadas/);
  assert.match(sql, /enable row level security/);
  assert.match(sql, /revoke all on public\.fila_aprovadas from anon, authenticated/);
  assert.match(sql, /grant select, insert, update, delete on public\.fila_aprovadas to service_role/);
  assert.doesNotMatch(sql, /alter table public\.(lote_itens|historico_eventos)/);
  assert.match(sql, /SOMENTE no Supabase de HOMOLOGACAO/);
});

test('404 fila_aprovadas: falha explicita, retry idempotente sem duplicar, aprovacao preservada', async () => {
  const aprovada = await aprovacaoRegistrada();
  let tabelaExiste = false;
  const linhas = new Map();
  const fetchFalso = async (url, init) => {
    if (!tabelaExiste) {
      return { ok: false, status: 404, json: async () => ({}) };
    }
    const u = new URL(url);
    assert.equal(u.pathname, '/rest/v1/fila_aprovadas',
      'URL com /rest/v1 nao pode duplicar o sufixo');
    if (init.method === 'POST') {
      for (const linha of JSON.parse(init.body)) {
        linhas.set(linha.usuario + '|' + linha.id, linha);
      }
      return { ok: true, status: 201, json: async () => [] };
    }
    if (init.method === 'DELETE') {
      const usuario = u.searchParams.get('usuario').replace('eq.', '');
      const manter = (u.searchParams.get('id') || '')
        .replace(/^not\.in\.\(|\)$/g, '').split(',')
        .map((x) => x.replace(/"/g, '')).filter(Boolean);
      for (const chave of [...linhas.keys()]) {
        const [dono, id] = chave.split('|');
        if (dono === usuario && !manter.includes(id)) linhas.delete(chave);
      }
      return { ok: true, status: 200, json: async () => [] };
    }
    const usuario = u.searchParams.get('usuario').replace('eq.', '');
    const lista = [...linhas.values()].filter((l) => l.usuario === usuario)
      .sort((a, b) => a.posicao - b.posicao);
    return { ok: true, status: 200, json: async () => lista };
  };
  const servico = filaUsuario.__test.criarServicoFila({
    env: {
      SUPABASE_URL: 'https://projeto.exemplo.test/rest/v1',
      SUPABASE_SERVICE_ROLE_KEY: 'chave-de-teste'
    },
    fetch: fetchFalso
  });
  const item = itemAprovado(aprovada);
  await assert.rejects(
    servico.salvarFila('lucas-barbara', [item], opRegistro),
    (e) => e.codigo === 'fila_tabela_ausente' && e.status === 503 &&
      e.duravel === false && /20261227_fila_aprovadas_homologacao/.test(e.message));
  await assert.rejects(servico.carregarFila('lucas-barbara'),
    (e) => e.codigo === 'fila_tabela_ausente');

  tabelaExiste = true; // migration aplicada em homologacao
  const salva = await servico.salvarFila('lucas-barbara', [item], opRegistro);
  assert.equal(salva.ok, true);
  assert.equal(salva.duravel, true);
  assert.equal(salva.fonte, 'supabase');
  assert.deepEqual(salva.resumo,
    { total: 1, selecionadas: 1, aprovadas: 1, precisamNovaAprovacao: 0 });
  assert.equal(salva.fila[0].aprovacaoId, aprovada.aprovacaoId);
  assert.equal(salva.fila[0].p.exigeNovaAprovacao, undefined);
  assert.equal(salva.fila[0].exigeNovaAprovacao, undefined);
  assert.deepEqual(salva.fila[0].precoSnapshot, aprovada.precoSnapshot);
  assert.deepEqual(salva.fila[0].p.precoSnapshot, aprovada.precoSnapshot);

  // Retry do mesmo salvamento nao duplica.
  const retry = await servico.salvarFila('lucas-barbara', [item], opRegistro);
  assert.equal(retry.resumo.total, 1);
  const carregada = await servico.carregarFila('lucas-barbara');
  assert.equal(carregada.fila.length, 1);
  assert.equal(carregada.resumo.aprovadas, 1);
});

test('aprovacao fabricada sem registro identico continua apagada', async () => {
  const aprovada = await aprovacaoRegistrada();
  const item = itemAprovado(aprovada);
  item.aprovacaoId = 'apr_fabricada';
  item.p = Object.assign({}, item.p, { aprovacaoId: 'apr_fabricada' });
  item.oferta = item.p;
  const servico = filaUsuario.__test.criarServicoFila({ env: {} });
  const salva = await servico.salvarFila('lucas-barbara', [item], opRegistro);
  assert.equal(salva.resumo.aprovadas, 0);
  assert.equal(salva.resumo.precisamNovaAprovacao, 1);
  assert.equal(salva.fila[0].aprovacaoId, undefined);
  assert.equal(salva.duravel, false, 'memoria nunca e sucesso duravel');
});

test('destino simulado: so simulacao em homologacao; producao/real exigem grupo', async () => {
  const aprovada = await aprovacaoRegistrada();
  const verificar = async (o) => ({
    ok: true,
    snapshotAtual: require('../precoMotor').normalizarOferta(o)
  });
  const base = {
    usuario: 'lucas-barbara', oferta: aprovada, verificar,
    destinoJid: ambiente.DESTINO_SIMULACAO,
    destinosValidos: [ambiente.DESTINO_SIMULACAO],
    arquivo: arquivoRegistro, env: { HOMOLOGACAO: '1' }
  };
  const sim = await envioSeguro.autorizarEnvio(
    Object.assign({}, base, { simulacao: true }));
  assert.equal(sim.ok, true, JSON.stringify(sim));
  assert.equal(sim.payload.text, aprovada.mensagemAprovada);
  assert.equal(sim.destinoJid, 'homologacao-simulacao');

  const fora = await envioSeguro.autorizarEnvio(Object.assign({}, base, {
    simulacao: true, env: {}
  }));
  assert.equal(fora.ok, false);
  assert.equal(fora.codigo, 'destino_invalido');

  const real = await envioSeguro.autorizarEnvio(
    Object.assign({}, base, { simulacao: false }));
  assert.equal(real.ok, false);
  assert.equal(real.codigo, 'destino_invalido');
});

/* ---------------- HTTP ---------------- */
const SENHA = 'senha-teste-ro-fila';
function cookieSessao(contaId) {
  const payload = Buffer.from(JSON.stringify({
    exp: Date.now() + 3600000, conta: { id: contaId }
  })).toString('base64url');
  const assinatura = crypto.createHmac('sha256', SENHA)
    .update(payload).digest('base64url');
  return 'affiliatesync_session=' +
    encodeURIComponent(payload + '.' + assinatura);
}
async function chamar(porta, metodo, rota, corpo) {
  const r = await fetch('http://127.0.0.1:' + porta + rota, {
    method: metodo,
    headers: {
      'content-type': 'application/json',
      cookie: cookieSessao('lucas-barbara')
    },
    body: corpo === undefined ? undefined : JSON.stringify(corpo)
  });
  const texto = await r.text();
  let json = null;
  try { json = JSON.parse(texto); } catch (e) {}
  return { status: r.status, json, texto };
}
async function subirServidor(porta, envExtra) {
  const filho = spawn(process.execPath, ['server.js'], {
    cwd: raiz,
    env: Object.assign({}, process.env, {
      PORT: String(porta), PANEL_PASSWORD: SENHA,
      REGISTRO_OPERACIONAL_ARQUIVO: path.join(tmp, 'registro-http-' + porta + '.json'),
      MODELOS_MENSAGENS_ARQUIVO: path.join(tmp, 'modelos-' + porta + '.json'),
      CONTAS_ARQUIVO: path.join(tmp, 'contas-' + porta + '.json'),
      WHATSAPP_AUTO_DIR: path.join(tmp, 'whatsapp-' + porta),
      SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: '',
      BLOQUEIO_GLOBAL_DISPAROS: '', HOMOLOGACAO: ''
    }, envExtra || {}),
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let saida = '';
  filho.stdout.on('data', (c) => { saida += c; });
  filho.stderr.on('data', (c) => { saida += c; });
  const limite = Date.now() + 20000;
  for (;;) {
    try {
      const r = await chamar(porta, 'GET', '/api/homologacao/status');
      if (r.status === 200) break;
    } catch (e) {}
    if (filho.exitCode !== null || Date.now() > limite) {
      filho.kill('SIGKILL');
      throw new Error('servidor de teste nao subiu: ' + saida.slice(-500));
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return filho;
}

test('HTTP homologacao: aprovacao preservada no resumo e simulacao sem grupo oficial', async () => {
  const porta = 35000 + (process.pid % 900);
  const fixture = path.join(tmp, 'marketplace.json');
  fs.writeFileSync(fixture, JSON.stringify({
    shopeeNodes: [{
      itemId: ofertaShopee.itemId, shopId: ofertaShopee.shopId,
      productName: ofertaShopee.titulo, shopName: 'Loja Teste',
      priceMin: 13.99, priceMax: 28.99, priceDiscountRate: 0, imageUrl: ''
    }]
  }));
  const hash = crypto.createHash('sha256')
    .update(ofertaShopee.linkAfiliado).digest('hex');
  fs.writeFileSync(path.join(tmp, 'registro-http-' + porta + '.json'),
    JSON.stringify({
      aprovacoes: {}, previas: {}, controle: {}, auditoria: [],
      links: {
        [hash]: {
          hash, link: ofertaShopee.linkAfiliado, usuario: 'lucas-barbara',
          marketplace: 'shopee', itemId: ofertaShopee.itemId,
          shopId: ofertaShopee.shopId, fonte: 'teste-http'
        }
      }
    }));
  const filho = await subirServidor(porta, {
    HOMOLOGACAO: '1', HOMOLOGACAO_MARKETPLACE_FIXTURE: fixture
  });
  try {
    const previa = await chamar(porta, 'POST',
      '/api/modelos-mensagens/previsualizar-oferta',
      { oferta: ofertaShopee, escolhaModelo: { tipo: 'sem' } });
    assert.equal(previa.status, 200, previa.texto);
    const aprovacao = await chamar(porta, 'POST', '/api/ofertas/aprovar', {
      oferta: ofertaShopee, escolhaModelo: { tipo: 'sem' },
      previaId: previa.json.previaId
    });
    assert.equal(aprovacao.status, 200, aprovacao.texto);
    const oferta = aprovacao.json.oferta;
    const salva = await chamar(porta, 'PUT', '/api/whatsapp-auto/fila',
      { fila: [itemAprovado(oferta)] });
    assert.equal(salva.status, 200, salva.texto);
    assert.equal(salva.json.resumo.aprovadas, 1, salva.texto);
    assert.equal(salva.json.resumo.precisamNovaAprovacao, 0, salva.texto);
    assert.equal(salva.json.fila[0].aprovacaoId, oferta.aprovacaoId);

    const lote = await chamar(porta, 'GET', '/api/whatsapp-auto/lote-atual');
    assert.equal(lote.status, 200, lote.texto);
    assert.equal(lote.json.filaResumo.aprovadas, 1, lote.texto);

    // Sem destino no corpo e com destino simulado explicito: simula
    // igual, payload identico ao aprovado, sem grupo oficial.
    for (const corpo of [{}, { destinoJid: 'homologacao-simulacao' }]) {
      const sim = await chamar(porta, 'POST',
        '/api/homologacao/simular-fila', corpo);
      assert.equal(sim.status, 200, sim.texto);
      assert.equal(sim.json.destinoJid, 'homologacao-simulacao', sim.texto);
      assert.equal(sim.json.simuladas, 1, sim.texto);
      assert.equal(sim.json.resultados[0].payload.text,
        oferta.mensagemAprovada, sim.texto);
    }
    const invalida = await chamar(porta, 'POST',
      '/api/homologacao/simular-fila', { grupoJid: '999@g.us' });
    assert.equal(invalida.status, 403, invalida.texto);
    assert.equal(invalida.json.codigo, 'destino_invalido');
  } finally {
    filho.kill('SIGKILL');
  }
});

test('HTTP fora de homologacao: simulacao e destino simulado bloqueados', async () => {
  const porta = 36000 + (process.pid % 900);
  const filho = await subirServidor(porta, {});
  try {
    const sim = await chamar(porta, 'POST', '/api/homologacao/simular-fila',
      { destinoJid: 'homologacao-simulacao' });
    assert.equal(sim.status, 404, sim.texto);
    assert.equal(sim.json.codigo, 'nao_homologacao');
  } finally {
    filho.kill('SIGKILL');
  }
});

test('HTTP 404 Supabase: PUT nao finge sucesso; retry apos migration salva uma vez', async () => {
  let tabelaExiste = false;
  const linhas = new Map();
  const fake = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    let corpo = '';
    req.on('data', (c) => { corpo += c; });
    req.on('end', () => {
      res.setHeader('content-type', 'application/json');
      if (u.pathname !== '/rest/v1/fila_aprovadas' || !tabelaExiste) {
        res.statusCode = 404;
        return res.end(JSON.stringify({ code: 'PGRST205' }));
      }
      if (req.method === 'POST') {
        for (const linha of JSON.parse(corpo || '[]')) {
          linhas.set(linha.usuario + '|' + linha.id, linha);
        }
        res.statusCode = 201;
        return res.end('[]');
      }
      if (req.method === 'DELETE') {
        const usuario = (u.searchParams.get('usuario') || '').replace('eq.', '');
        const manter = (u.searchParams.get('id') || '')
          .replace(/^not\.in\.\(|\)$/g, '').split(',')
          .map((x) => x.replace(/"/g, '')).filter(Boolean);
        for (const chave of [...linhas.keys()]) {
          const [dono, id] = chave.split('|');
          if (dono === usuario && !manter.includes(id)) linhas.delete(chave);
        }
        return res.end('[]');
      }
      const usuario = (u.searchParams.get('usuario') || '').replace('eq.', '');
      return res.end(JSON.stringify([...linhas.values()]
        .filter((l) => l.usuario === usuario)
        .sort((a, b) => a.posicao - b.posicao)));
    });
  });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  const porta = 37000 + (process.pid % 900);
  const filho = await subirServidor(porta, {
    HOMOLOGACAO: '1',
    SUPABASE_URL: 'http://127.0.0.1:' + fake.address().port + '/rest/v1',
    SUPABASE_SERVICE_ROLE_KEY: 'chave-de-teste'
  });
  try {
    const item = {
      p: Object.assign({}, ofertaShopee), oferta: Object.assign({}, ofertaShopee),
      titulo: ofertaShopee.titulo, estado: 'pendente', selecionada: true
    };
    const falha = await chamar(porta, 'PUT', '/api/whatsapp-auto/fila',
      { fila: [item] });
    assert.equal(falha.status, 503, falha.texto);
    assert.equal(falha.json.ok, false);
    assert.equal(falha.json.codigo, 'fila_tabela_ausente');
    assert.equal(falha.json.duravel, false);

    tabelaExiste = true;
    const salva = await chamar(porta, 'PUT', '/api/whatsapp-auto/fila',
      { fila: [item] });
    assert.equal(salva.status, 200, salva.texto);
    assert.equal(salva.json.ok, true);
    assert.equal(salva.json.duravel, true);
    assert.equal(salva.json.resumo.total, 1);
    const retry = await chamar(porta, 'PUT', '/api/whatsapp-auto/fila',
      { fila: [item] });
    assert.equal(retry.status, 200, retry.texto);
    const carregada = await chamar(porta, 'GET', '/api/whatsapp-auto/fila');
    assert.equal(carregada.status, 200, carregada.texto);
    assert.equal(carregada.json.fila.length, 1, carregada.texto);
    assert.equal(carregada.json.resumo.selecionadas, 1);
  } finally {
    filho.kill('SIGKILL');
    fake.close();
  }
});

test('interface: Laboratorio/Lotes usam destino simulado so em homologacao', () => {
  const operacao = fs.readFileSync(
    path.join(raiz, 'public/js/app/operacao.js'), 'utf8');
  assert.match(operacao, /E\.homologacao\) return 'homologacao-simulacao'/);
  assert.match(operacao, /destinoJid: destino, grupoJid: destino/);
  assert.match(operacao, /delete item\.p\.exigeNovaAprovacao/);
  assert.match(operacao, /delete item\.p\.motivoNovaAprovacao/);
  // Envio real continua exigindo grupo marcado.
  assert.match(operacao,
    /Marque explicitamente o grupo de destino antes de enviar/);
});
