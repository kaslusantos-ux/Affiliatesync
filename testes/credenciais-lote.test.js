const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.CREDENCIAIS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'credenciais-lote-'));
const cred = require('../credenciaisUsuario');

test('normaliza cookie nome=valor; nome2=valor2 e remove atributos', () => {
  assert.equal(cred.normalizarCookieMl('Cookie: ssid=abc; orguseridp=123; Path=/; ssid=def'), 'ssid=def; orguseridp=123');
});

test('Garimpo ML Hub Afiliados e link sandalia sem gz',async()=>{
  const ml=require('../mercadolivreApi');const info=ml.analisarLinkMl('https://produto.mercadolivre.com.br/MLB-3876543210-sandalia-feminina-confortavel-_JM');assert.equal(info.id,'MLB3876543210');const fetchFalso=async(url)=>String(url).includes('/hub/search')?{ok:true,status:200,json:async()=>({polycards:[{id:'MLB3876543210',title:'Sandalia Feminina',price:79.9,url:'https://produto.mercadolivre.com.br/MLB-3876543210-sandalia-_JM',image:'https://http2.mlstatic.com/foto.jpg'}]})}:{ok:true,status:200,json:async()=>({urls:[{short_url:'https://meli.la/ficticio'}]})};const r=await ml.buscarProdutosMercadoLivre('https://produto.mercadolivre.com.br/MLB-3876543210-sandalia-feminina-confortavel-_JM',20,{etiqueta:'etiqueta-ficticia',cookie:'ssid=ficticio',fetchFn:fetchFalso});assert.equal(r[0].link,'https://meli.la/ficticio');const grande = 'ssid=sessao-ficticia; orguseridp=123; _ga=' + 'x'.repeat(20000) + '; _fbp=' + 'y'.repeat(5000);
  const normalizado = cred.normalizarCookieMl(grande);
  assert.ok(normalizado.includes('ssid=sessao-ficticia'));
  assert.ok(!normalizado.includes('_ga='));
  assert.ok(normalizado.length < 12000);
});

test('cookie grande sem sessao conhecida cabe no armazenamento ampliado', () => {
  const grande = 'nome=' + 'a'.repeat(30000) + '; nome2=valor2';
  assert.ok(cred.normalizarCookieMl(grande).length > 30000);
  assert.throws(() => cred.normalizarCookieMl('nome=' + 'a'.repeat(70000)), /muito longo/);
});

test('salva etiqueta cookie grande e tag no Supabase sem expor segredo no status', async () => {
  process.env.SUPABASE_URL = 'https://exemplo.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'chave-ficticia';
  const chamadas = [];
  const fetchOriginal = global.fetch;
  global.fetch = async (url, opcoes) => {
    chamadas.push({ url: String(url), opcoes });
    if (!opcoes || opcoes.method === 'GET') return { ok: true, status: 200, text: async () => '[]' };
    return { ok: true, status: 201, text: async () => '' };
  };
  try {
    const cookie = 'ssid=sessao-ficticia; orguseridp=123; _ga=' + 'x'.repeat(20000);
    const st = await cred.salvarAsync('usuario-ficticio', {
      mlEtiqueta: 'https://www.mercadolivre.com.br/social/etiqueta-ficticia-123',
      mlCookie: cookie,
      amazonTag: 'tag-ficticia-20'
    });
    assert.equal(st.mlEtiqueta, true);
    assert.equal(st.mlCookie, true);
    assert.equal(st.amazonTag, true);
    assert.ok(!JSON.stringify(st).includes('sessao-ficticia'));
    const post = chamadas.find((c) => c.opcoes && c.opcoes.method === 'POST');
    assert.ok(post, 'POST ao Supabase');
    const corpo = JSON.parse(post.opcoes.body);
    assert.equal(corpo[0].id, 'credenciais:usuario-ficticio');
    assert.ok(!JSON.stringify(corpo).includes('sessao-ficticia'), 'cookie cifrado no armazenamento');
    assert.ok(cred.obter('usuario-ficticio').mlCookie.includes('ssid=sessao-ficticia'));
  } finally { global.fetch = fetchOriginal; }
});

test('falha 400 do armazenamento nao marca credencial como salva', async () => {
  process.env.SUPABASE_URL = 'https://exemplo.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'chave-ficticia';
  const fetchOriginal = global.fetch;
  global.fetch = async (url, opcoes) => {
    if (!opcoes || opcoes.method === 'GET') return { ok: true, status: 200, text: async () => '[]' };
    return { ok: false, status: 400, text: async () => 'erro' };
  };
  try {
    await assert.rejects(() => cred.salvarAsync('usuario-falha', { mlCookie: 'ssid=ficticio' }), /400/);
    assert.equal(cred.status('usuario-falha').mlCookie, false);
  } finally { global.fetch = fetchOriginal; }
});

test('schema permite credenciais por usuario em lote_estado', () => {
  const schema = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'schema.sql'), 'utf8');
  assert.ok(schema.includes("credenciais:[a-z0-9_-]+"));
  assert.ok(schema.includes('alter table public.lote_estado drop constraint if exists lote_estado_id_check'));
});

test('destinos do lote aceitam varios grupos e fallback grupo unico', () => {
  const whatsappAuto = require('../whatsappAuto');
  assert.deepEqual(whatsappAuto.gruposDestino({ gruposJids: ['1@g.us', '2@g.us', '1@g.us', 'invalido'] }), ['1@g.us', '2@g.us']);
  assert.deepEqual(whatsappAuto.gruposDestino({ grupoJid: '3@g.us' }), ['3@g.us']);
  assert.deepEqual(whatsappAuto.gruposDestino({}), []);
});

test('Lotes nao monta caixa duplicada e destino vira checkboxes compactos', () => {
  const js = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'whatsapp-usuario.js'), 'utf8');
  assert.ok(js.includes('transformarDestino'));
  assert.ok(js.includes('whatsappAutoDestinoGrupos'));
  assert.ok(js.includes('if (emLotes) { transformarDestino();'));
});

test('notebook Configuracoes e topo mobile', () => {
  const notebook = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'notebook.css'), 'utf8');
  const celular = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'celular.css'), 'utf8');
  assert.ok(notebook.includes('#credenciais-links button'));
  assert.ok(celular.includes('#topoDireita{position:static!important;}'));
});

test('Garimpo ML extrai produto real do HTML e gera link com etiqueta', () => {
  const ml = require('../mercadolivreApi');
  const html = '<a href="https://produto.mercadolivre.com.br/MLB-123456789-fone-bluetooth-_JM?tracking=1">Fone Bluetooth Teste</a><span class="andes-money-amount__fraction">99</span><span class="andes-money-amount__cents">90</span><img src="https://http2.mlstatic.com/fone.jpg">';
  const produtos = ml.extrairProdutosHtmlMl(html, 'etiqueta-ficticia', 20);
  assert.equal(produtos.length, 1);
  assert.equal(produtos[0].nome, 'Fone Bluetooth Teste');
  assert.equal(produtos[0].preco, 99.9);
  assert.ok(produtos[0].link.includes('matt_word=etiqueta-ficticia'));
});

test('Garimpo sem erro tecnico no frontend e backend', () => {
  const front = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'garimpo-plataformas.js'), 'utf8');
  const back = fs.readFileSync(path.join(__dirname, '..', 'garimpoPlataformas.js'), 'utf8');
  assert.ok(front.includes('Nao foi possivel buscar agora'));
  // OS-001A hibrida: backend diferencia sem credenciais / invalidas / indisponivel.
  assert.ok(back.includes('classificarErroMarketplace'));
});

test('400 com codigo 23514 explica trava antiga do banco sem vazar detalhe', async () => {
  process.env.SUPABASE_URL = 'https://exemplo.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'chave-ficticia';
  const fetchOriginal = global.fetch;
  global.fetch = async (url, opcoes) => {
    if (!opcoes || !opcoes.method || opcoes.method === 'GET') return { ok: true, status: 200, text: async () => '[]' };
    return { ok: false, status: 400, text: async () => JSON.stringify({ code: '23514', message: 'detalhe interno ficticio ssid=segredo' }) };
  };
  try {
    await assert.rejects(
      () => cred.salvarAsync('usuario-trava', { mlEtiqueta: 'etiqueta-ficticia', mlCookie: 'ssid=ficticio' }),
      (e) => /trava antiga/.test(e.message) && !/segredo/.test(e.message) && e.codigoTecnico === '23514'
    );
    assert.equal(cred.status('usuario-trava').mlCookie, false);
  } finally { global.fetch = fetchOriginal; }
});

test('migracao homologacao credenciais ML corrige trava lote_estado', () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase-homologacao-credenciais-ml.sql'), 'utf8');
  assert.ok(sql.includes('drop constraint if exists lote_estado_id_check'));
  assert.ok(sql.includes("credenciais:[a-z0-9_-]+"));
  assert.ok(sql.includes('revoke all on public.lote_estado from anon, authenticated'));
});

test('rota minhas-credenciais usa usuario da sessao, nunca id vazio', async () => {
  process.env.SUPABASE_URL = 'https://exemplo.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'chave-ficticia';
  const chamadas = [];
  const fetchOriginal = global.fetch;
  global.fetch = async (url, opcoes) => {
    chamadas.push({ url: String(url), opcoes });
    if (!opcoes || !opcoes.method || opcoes.method === 'GET') return { ok: true, status: 200, text: async () => '[]' };
    return { ok: true, status: 201, text: async () => '' };
  };
  try {
    const rotas = {};
    const appFalso = { get: (r, ...h) => { rotas['GET ' + r] = h; }, post: (r, ...h) => { rotas['POST ' + r] = h; } };
    cred.registrarRotas(appFalso, { sessaoValida: () => true, usuarioDaSessao: () => ({ id: 'Lucas-Barbara', papel: 'admin' }) });
    const handlers = rotas['POST /api/minhas-credenciais'];
    assert.equal(handlers.length, 2, 'auth + handler');
    const req = { body: { mlEtiqueta: 'etiqueta-ficticia', mlCookie: 'ssid=ficticio' } };
    let resposta = null;
    const res = { status(c) { this.codigo = c; return this; }, json(o) { resposta = o; return this; } };
    await new Promise((resolve) => handlers[0](req, res, resolve));
    assert.equal(req.usuarioPainel.id, 'Lucas-Barbara');
    await handlers[1](req, res);
    assert.equal(resposta.ok, true);
    const post = chamadas.find((c) => c.opcoes && c.opcoes.method === 'POST');
    assert.equal(JSON.parse(post.opcoes.body)[0].id, 'credenciais:lucas-barbara');
  } finally { global.fetch = fetchOriginal; }
});

test('salvar sem usuario identificado falha claro sem chamar Supabase', async () => {
  process.env.SUPABASE_URL = 'https://exemplo.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'chave-ficticia';
  const fetchOriginal = global.fetch;
  let chamou = false;
  global.fetch = async () => { chamou = true; return { ok: true, status: 200, text: async () => '[]' }; };
  try {
    await assert.rejects(() => cred.salvarAsync(undefined, { mlCookie: 'ssid=ficticio' }),
      (e) => e.codigoTecnico === 'SEM_USUARIO' && /login novamente/.test(e.message));
    assert.equal(chamou, false);
  } finally { global.fetch = fetchOriginal; }
});
