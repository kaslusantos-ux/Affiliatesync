'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const { analisarConfirmacao, mesmoProduto } = require('../precoReconfirmacao');
const { criarVerificador } = require('../recheckPreco');
const shopee = require('../shopeeApi');
const lote = require('../loteEstado');
const motorOs001a = require('../precoMotor');
function comSnapshot(o){ o.linkAfiliado=o.linkAfiliado||o.link; o.marketplace='mercadolivre'; o.precoSnapshot=motorOs001a.normalizarOferta(o); return o; }
// Repositorio em memoria (simulacao): nenhum envio real, nenhum banco.
function repoMemoria() {
  const itens = new Map();
  return {
    async garantirItens(lista) { for (const [i, item] of lista.entries()) if (!itens.has(item.id)) itens.set(item.id, { id: item.id, posicao: i, oferta: item.oferta || {}, usuario: (item.oferta && item.oferta._usuario) || null, status: 'pendente' }); return lista.map((item) => itens.get(item.id)); },
    async reivindicar(id) { const it = itens.get(id); if (!it || !['pendente', 'erro', 'simulada'].includes(it.status)) return false; it.status = 'enviando'; return true; },
    async atualizarItem(id, status) { const it = itens.get(id); if (it) it.status = status; },
    async contador() { return 0; },
    async incrementarContador() { return 1; },
    _itens: itens,
  };
}

const ofertaShopee = { titulo: 'Fone X', preco: 50, itemId: '111', shopId: '222', link: 'https://shopee.com.br/produto-i.222.111' };
const node = (over) => Object.assign({ itemId: 111, shopId: 222, productName: 'Fone X', price: 50, priceMin: 50, priceMax: 50 }, over || {});

test('1 semelhante preco diferente rejeitado (titulo nao comprova)', () => {
  assert.strictEqual(mesmoProduto({ titulo: 'Fone X', preco: 50 }, node()), false);
  assert.strictEqual(analisarConfirmacao(ofertaShopee, [node({ itemId: 999, price: 30, priceMin: 30, priceMax: 30 })]).ok, false);
});
test('2 link outro anuncio rejeitado', async () => {
  const wa = require('../whatsappAuto');
  await assert.rejects(() => wa.__reconfirmarMlParaTeste(
    comSnapshot({ titulo: 'Fone', preco: 67.6, itemId: 'MLB111111111', link: 'https://meli.la/abc' }),
    async () => ({ itemId: 'MLB222222222', preco: 67.6 })), /outro anúncio/);
});
test('3 verificador ok:false bloqueia (lote pula)', async () => {
  const repo = repoMemoria(); let envios = 0;
  const r = await lote.processarLote({ itens: [{ id: 'a', oferta: ofertaShopee }], simulacao: true, limiteDiario: 10, intervaloMs: 0,
    repositorio: repo,
    antesDeEnviar: async () => ({ ok: false, codigo: 'preco_mudou', motivo: 'mudou' }),
    enviar: async () => { envios++; } });
  assert.strictEqual(envios, 0);
  assert.strictEqual(r.resultados[0].pulada, true);
  assert.strictEqual(r.resultados[0].codigo, 'preco_mudou');
});
test('4 API indisponivel pula', async () => {
  const v = criarVerificador({ buscar: async () => { throw new Error('rede'); }, credenciais: async () => ({ appId: 'a', secret: 's' }), registrar: () => {}, esperar: async () => {}, maxTentativas: 1 });
  const r = await v(ofertaShopee); assert.strictEqual(r.ok, false); assert.strictEqual(r.codigo, 'api_indisponivel');
});
test('5 sem preco pula', async () => {
  assert.strictEqual(analisarConfirmacao({ titulo: 'X', itemId: '1', shopId: '2' }, [node()]).ok, false);
  assert.strictEqual(analisarConfirmacao(ofertaShopee, [node({ price: 0, priceMin: 0, priceMax: 0 })]).ok, false);
});
test('6 preco alterado apos aprovacao exige nova aprovacao', async () => {
  assert.strictEqual(analisarConfirmacao(ofertaShopee, [node({ price: 60, priceMin: 60, priceMax: 60 })]).codigo, 'preco_mudou');
  const wa = require('../whatsappAuto');
  await assert.rejects(() => wa.__reconfirmarMlParaTeste(
    comSnapshot({ titulo: 'Fone', preco: 67.6, itemId: 'MLB123456', link: 'https://meli.la/abc' }),
    async () => ({ titulo: 'Fone', itemId: 'MLB123456', preco: 70 })), /nova aprovação/);
});
test('7 duas contas credenciais/links independentes', () => {
  const a = shopee.obterCredenciaisShopee({ appId: 'A', secret: 'sa' });
  const b = shopee.obterCredenciaisShopee({ appId: 'B', appSecret: 'sb' });
  assert.strictEqual(a.appSecret, 'sa'); assert.strictEqual(b.secret, 'sb'); assert.notStrictEqual(a.appId, b.appId);
  assert.throws(() => shopee.obterCredenciaisShopee({ appId: 'A' }), /incompletas/);
  const cred = require('../credenciaisUsuario');
  assert.strictEqual(cred.obter(null).mlCookie, '');
  assert.match(fs.readFileSync('mercadolivreApi.js', 'utf8'), /Cache Hub por conta/);
});
test('8 variacao sem preco comprovado nao confirma por faixa', () => {
  const r = analisarConfirmacao(Object.assign({}, ofertaShopee, { preco: 80 }), [node({ price: 50, priceMin: 50, priceMax: 100 })]);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(analisarConfirmacao(ofertaShopee, [node({ priceMax: 100 })]).ok, true);
});
test('9 lote misto real em simulacao continua so validos', async () => {
  const repo = repoMemoria(); const enviados = [];
  const itens = [
    { id: 'valido-1', oferta: Object.assign({}, ofertaShopee, { titulo: 'Valido 1' }) },
    { id: 'invalido', oferta: Object.assign({}, ofertaShopee, { titulo: 'Invalido', preco: 999 }) },
    { id: 'valido-2', oferta: Object.assign({}, ofertaShopee, { titulo: 'Valido 2' }) },
  ];
  const r = await lote.processarLote({ itens, simulacao: true, limiteDiario: 10, intervaloMs: 0, repositorio: repo,
    antesDeEnviar: async (item) => item.id === 'invalido' ? { ok: false, codigo: 'preco_mudou', motivo: 'preco alterado' } : { ok: true, codigo: 'confirmado' },
    enviar: async (item) => { enviados.push(item.id); } });
  assert.deepStrictEqual(enviados, ['valido-1', 'valido-2']);
  assert.deepStrictEqual(r.resultados.map((x) => x.status), ['simulada', 'pendente', 'simulada']);
  assert.strictEqual(r.resultados[1].pulada, true);
  assert.strictEqual(repo._itens.get('invalido').status, 'pendente');
});
test('10 preview/titulo/preco/link mesmo produto (card fone De 145 Por 67,60)', () => {
  const ml = require('../mercadolivreApi');
  const html = fs.readFileSync('testes/fixtures/fone-ml-card-real-limpo.html', 'utf8');
  const titulo = 'Fone de Ouvido Bluetooth Inova Clip-ear com Microfone e IPX5 Roxo';
  assert.ok(html.includes('poly-component__title">' + titulo + '</a>'), 'titulo exato do card');
  const pc = ml.__precosCardMlParaTeste(html, titulo);
  assert.deepStrictEqual(pc, { preco: 67.60, de: 145 });
  // identidade: outro titulo nao pega o preco deste card
  assert.strictEqual(ml.__precosCardMlParaTeste(html, 'Outro Produto Qualquer'), null);
});
test('11 operador sem autorizacao: backup admin e identidade da sessao', async () => {
  const server = fs.readFileSync('server.js', 'utf8');
  assert.match(server, /\/api\/backup\/semanal', exigirAdmin/);
  assert.doesNotMatch(server, /x-usuario-id/);
  // Allowlist de resolucao de link centralizada em envioSeguro
  // (hop a hop), nao mais regex solta na rota.
  assert.match(server, /resolverLinkMarketplace/);
  assert.match(fs.readFileSync('envioSeguro.js', 'utf8'),
    /hostResolucaoAutorizado/);
  const idx = fs.readFileSync('public/index.html', 'utf8');
  assert.doesNotMatch(idx, /pr18-previa|pr20-envio/);
  await comServidorSimulado(async ({ base, admin, operador }) => {
    const rOp = await fetch(base + '/api/backup/semanal', { headers: { cookie: operador } });
    assert.strictEqual(rOp.status, 403);
    const rAdmin = await fetch(base + '/api/backup/semanal', { headers: { cookie: admin } });
    assert.notStrictEqual(rAdmin.status, 403); // admin passa da trava (sem Supabase simulado pode falhar depois)
    const semLogin = await fetch(base + '/api/backup/semanal');
    assert.strictEqual(semLogin.status, 401);
  });
});
// Servidor local em simulacao com contas simuladas admin/operador (sem WhatsApp, sem banco).
async function comServidorSimulado(fn) {
  const { spawn } = require('child_process');
  const crypto = require('crypto'); const os = require('os'); const path = require('path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'os001a-'));
  const salt = 'saltsimulado'; const hash = crypto.scryptSync('senha-operador-123', salt, 64).toString('hex');
  fs.writeFileSync(path.join(dir, 'contas.json'), JSON.stringify({ mariana: { senhaHash: salt + ':' + hash } }));
  const porta = await new Promise((resolve, reject) => { const srv = require('net').createServer(); srv.once('error', reject); srv.listen(0, '127.0.0.1', () => { const p = srv.address().port; srv.close(() => resolve(p)); }); });
  const env = Object.assign({}, process.env, { PORT: String(porta), PANEL_PASSWORD: 'senha-admin-simulada', CONTAS_ARQUIVO: path.join(dir, 'contas.json'), HOMOLOGACAO: '1', NODE_ENV: 'test' });
  delete env.SUPABASE_URL; delete env.SUPABASE_SERVICE_ROLE_KEY; delete env.SHOPEE_APP_ID; delete env.SHOPEE_APP_SECRET;
  const proc = spawn(process.execPath, ['server.js'], { cwd: path.join(__dirname, '..'), env, stdio: ['ignore', 'pipe', 'pipe'] });
  const base = 'http://127.0.0.1:' + porta;
  try {
    for (let i = 0; i < 150; i++) { try { const r = await fetch(base + '/saude'); if (r.ok) break; } catch (e) {} await new Promise((r) => setTimeout(r, 200)); }
    async function login(usuario, senha) {
      const r = await fetch(base + '/login', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario, senha }).toString() });
      const cookie = (r.headers.get('set-cookie') || '').split(';')[0];
      assert.ok(cookie.includes('affiliatesync_session='), 'login ' + usuario + ' status ' + r.status);
      return cookie;
    }
    const admin = await login('lucas-barbara', 'senha-admin-simulada');
    const operador = await login('mariana', 'senha-operador-123');
    await fn({ base, admin, operador });
  } finally { proc.kill('SIGKILL'); fs.rmSync(dir, { recursive: true, force: true }); }
}

test('12 ajuste CTO: sem tolerancia, centavos inteiros (ML e Shopee)', async () => {
  const wa = require('../whatsappAuto');
  // 1 centavo de diferenca ja exige nova aprovacao
  await assert.rejects(() => wa.__reconfirmarMlParaTeste(
    comSnapshot({ titulo: 'Fone', preco: 67.60, itemId: 'MLB123456', link: 'https://meli.la/abc' }),
    async () => ({ titulo: 'Fone', itemId: 'MLB123456', preco: 67.61 })), /nova aprovação/);
  await assert.rejects(() => wa.__reconfirmarMlParaTeste(
    comSnapshot({ titulo: 'Fone', preco: 67.60, precoAntigo: 145, marketplace: 'mercadolivre', itemId: 'MLB123456', fonteDe: 'hub-ml-card', link: 'https://meli.la/abc' }),
    async () => ({ titulo: 'Fone', itemId: 'MLB123456', fonteDe: 'hub-ml-item-exato', preco: 67.60, precoAntigo: 144.99 })), /nova aprovação/);
  const ok = await wa.__reconfirmarMlParaTeste(
    comSnapshot({ titulo: 'Fone', preco: 67.60, precoAntigo: 145, marketplace: 'mercadolivre', itemId: 'MLB123456', fonteDe: 'hub-ml-card', link: 'https://meli.la/abc' }),
    async () => ({ titulo: 'Fone', itemId: 'MLB123456', fonteDe: 'hub-ml-item-exato', preco: 67.60, precoAntigo: 145 }));
  assert.strictEqual(ok.preco, 67.60);
  assert.strictEqual(analisarConfirmacao(ofertaShopee, [node({ price: 50.01, priceMin: 50.01, priceMax: 50.01 })]).ok, false);
  assert.strictEqual(analisarConfirmacao(ofertaShopee, [node()]).ok, true);
  assert.doesNotMatch(fs.readFileSync('whatsappAuto.js', 'utf8'), />0\.99/);
});

test('13 ajuste CTO: cacheLinksMl isolado por conta', async () => {
  const ml = require('../mercadolivreApi');
  let chamadas = 0;
  const fetchFake = async (url, init) => {
    chamadas++;
    const corpo = JSON.parse(init.body);
    return { ok: true, status: 200, json: async () => ({ urls: corpo.urls.map((u) => ({ url: u, short_url: 'https://meli.la/' + corpo.tag })) }) };
  };
  const url = 'https://produto.mercadolivre.com.br/MLB-123456789';
  const a = await ml.__criarLinksAfiliadosMlParaTeste([url], { usuario: 'lucas-barbara', etiqueta: 'contaA', cookie: 'ssid=x; _csrf=c' }, fetchFake);
  const b = await ml.__criarLinksAfiliadosMlParaTeste([url], { usuario: 'mariana', etiqueta: 'contaB', cookie: 'ssid=y; _csrf=c' }, fetchFake);
  assert.strictEqual(a[url], 'https://meli.la/contaA');
  assert.strictEqual(b[url], 'https://meli.la/contaB'); // nao reaproveitou o link da conta A
  const a2 = await ml.__criarLinksAfiliadosMlParaTeste([url], { usuario: 'lucas-barbara', etiqueta: 'contaA', cookie: 'ssid=x; _csrf=c' }, fetchFake);
  assert.strictEqual(a2[url], 'https://meli.la/contaA');
  assert.strictEqual(chamadas, 2); // segunda vez da mesma conta veio do cache dela
});

test('14 ajuste CTO: titulos identicos, IDs distintos, precos nao misturam', async () => {
  const wa = require('../whatsappAuto');
  const base = { titulo: 'Fone Bluetooth X', link: 'https://meli.la/abc' };
  const um = await wa.__reconfirmarMlParaTeste(
    comSnapshot(Object.assign({}, base, { preco: 50, itemId: 'MLB111111111' })),
    async () => ({ titulo: 'Fone Bluetooth X', itemId: 'MLB111111111', preco: 50 }));
  const dois = await wa.__reconfirmarMlParaTeste(
    comSnapshot(Object.assign({}, base, { preco: 80, itemId: 'MLB222222222' })),
    async () => ({ titulo: 'Fone Bluetooth X', itemId: 'MLB222222222', preco: 80 }));
  assert.strictEqual(um.preco, 50); assert.strictEqual(dois.preco, 80);
  // preco do outro anuncio (mesmo titulo) nao confirma este
  await assert.rejects(() => wa.__reconfirmarMlParaTeste(
    comSnapshot(Object.assign({}, base, { preco: 50, itemId: 'MLB111111111' })),
    async () => ({ titulo: 'Fone Bluetooth X', itemId: 'MLB222222222', preco: 80 })), /outro anúncio|nova aprovação/);
  // Shopee: mesmo titulo, itemId diferente nao confirma
  assert.strictEqual(analisarConfirmacao(ofertaShopee, [node({ itemId: 999 })]).ok, false);
  assert.strictEqual(analisarConfirmacao(ofertaShopee, [node({ itemId: 999, price: 30, priceMin: 30, priceMax: 30 }), node()]).ok, true);
});

test('15 ajuste CTO: _usuario da sessao, nunca do navegador', async () => {
  const fila = require('../filaUsuario');
  const servico = fila.__test.criarServicoFila({});
  const salva = await servico.salvarFila('mariana', [
    { titulo: 'Fone', _usuario: 'lucas-barbara', oferta: { _usuario: 'lucas-barbara', titulo: 'Fone', link: 'https://shopee.com.br/x-i.1.2' } },
  ]);
  assert.strictEqual(salva.fila[0]._usuario, 'mariana');
  assert.strictEqual(salva.fila[0].oferta._usuario, 'mariana');
  const server = fs.readFileSync('server.js', 'utf8');
  assert.match(server, /rodar-manual[\s\S]{0,200}usuario: loginAtual\(req\)/);
  assert.match(server, /oferta\._usuario = loginAtual\(req\)/);
});

test('16 ajuste CTO: rotas admin WhatsApp e sessao por ambiente', async () => {
  const server = fs.readFileSync('server.js', 'utf8');
  for (const rota of ['config', 'conectar', 'desconectar', 'pausar', 'rodar-manual']) {
    assert.match(server, new RegExp("/api/whatsapp-auto/" + rota + "', exigirAdmin"), rota);
  }
  // Enviar-lote: admin, ou excecao controlada Mariana em homologacao
  // (1 oferta, socket individual dela; servidor decide).
  assert.match(server, /enviar-lote', async/);
  assert.match(server, /origemOperacao: 'individual-manual'/);
  // Retomar e por operador (sessao + dono do lote), nao admin.
  assert.match(server, /\/api\/whatsapp-auto\/retomar', async/);
  const sessao = require('../sessaoCriptografada');
  assert.strictEqual(sessao.idSessaoAmbiente('principal', {}), 'principal');
  assert.strictEqual(sessao.idSessaoAmbiente('principal', { HOMOLOGACAO: '1' }), 'homologacao-principal');
  assert.strictEqual(sessao.idSessaoAmbiente('usuario-mariana', { HOMOLOGACAO: '1' }), 'homologacao-usuario-mariana');
  const waUsuario = require('../whatsappUsuario');
  assert.notStrictEqual(waUsuario.sessaoId('mariana'), waUsuario.sessaoId('rafael'));
  await comServidorSimulado(async ({ base, admin, operador }) => {
    for (const rota of ['config', 'pausar']) {
      const rOp = await fetch(base + '/api/whatsapp-auto/' + rota, { method: 'POST', headers: { cookie: operador, 'content-type': 'application/json' }, body: '{}' });
      assert.strictEqual(rOp.status, 403, rota + ' operador');
    }
    const rRetomarOp = await fetch(base + '/api/whatsapp-auto/retomar', { method: 'POST', headers: { cookie: operador, 'content-type': 'application/json' }, body: '{}' });
    assert.strictEqual(rRetomarOp.status, 200, 'operador retoma somente o proprio lote');
    const rAdmin = await fetch(base + '/api/whatsapp-auto/pausar', { method: 'POST', headers: { cookie: admin, 'content-type': 'application/json' }, body: '{}' });
    assert.notStrictEqual(rAdmin.status, 403); // admin passa da trava, sem conectar WhatsApp
  });
});
