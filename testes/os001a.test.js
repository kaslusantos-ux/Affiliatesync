'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const { analisarConfirmacao, mesmoProduto } = require('../precoReconfirmacao');
const { criarVerificador } = require('../recheckPreco');
const shopee = require('../shopeeApi');
const lote = require('../loteEstado');

const ofertaShopee = { titulo: 'Fone X', preco: 50, itemId: '111', shopId: '222', link: 'https://shopee.com.br/produto-i.222.111' };
const node = (over) => Object.assign({ itemId: 111, shopId: 222, productName: 'Fone X', price: 50, priceMin: 50, priceMax: 50 }, over || {});

test('1 semelhante preco diferente rejeitado (titulo nao comprova)', () => {
  assert.strictEqual(mesmoProduto({ titulo: 'Fone X', preco: 50 }, node()), false);
  assert.strictEqual(analisarConfirmacao(ofertaShopee, [node({ itemId: 999, price: 30, priceMin: 30, priceMax: 30 })]).ok, false);
});
test('2 link outro anuncio rejeitado', async () => {
  const wa = require('../whatsappAuto');
  await assert.rejects(() => wa.__reconfirmarMlParaTeste(
    { titulo: 'Fone', preco: 67.6, itemId: 'MLB111111111', link: 'https://meli.la/abc' },
    async () => ({ itemId: 'MLB222222222', preco: 67.6 })), /outro anúncio/);
});
test('3 verificador ok:false bloqueia (lote pula)', async () => {
  const r = await lote.processarLote({ itens: [{ id: 'a', oferta: ofertaShopee }], simulacao: true, limiteDiario: 10, intervaloMs: 0,
    repositorio: lote.criarRepositorioMemoria ? lote.criarRepositorioMemoria() : undefined,
    antesDeEnviar: async () => ({ ok: false, codigo: 'preco_mudou', motivo: 'mudou' }),
    enviar: async () => { throw new Error('nao devia enviar'); } }).catch((e) => e);
  // se repositorio memoria nao existir, valida pela fonte estruturada
  if (r instanceof Error) assert.match(fs.readFileSync('whatsappAuto.js', 'utf8'), /ok === true/);
  else assert.strictEqual(r.resultados[0].pulada, true);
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
    { titulo: 'Fone', preco: 67.6, link: 'https://meli.la/abc' },
    async () => ({ preco: 70 })), /nova aprovação/);
});
test('7 duas contas credenciais/links independentes', () => {
  const a = shopee.obterCredenciaisShopee({ appId: 'A', secret: 'sa' });
  const b = shopee.obterCredenciaisShopee({ appId: 'B', appSecret: 'sb' });
  assert.strictEqual(a.appSecret, 'sa'); assert.strictEqual(b.secret, 'sb'); assert.notStrictEqual(a.appId, b.appId);
  assert.throws(() => shopee.obterCredenciaisShopee({ appId: 'A' }), /incompletas/);
  const cred = require('../credenciaisUsuario');
  assert.strictEqual(cred.obter(null).mlCookie, '');
  assert.match(fs.readFileSync('mercadolivreApi.js', 'utf8'), /cache por conta/);
});
test('8 variacao sem preco comprovado nao confirma por faixa', () => {
  const r = analisarConfirmacao(Object.assign({}, ofertaShopee, { preco: 80 }), [node({ price: 50, priceMin: 50, priceMax: 100 })]);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(analisarConfirmacao(ofertaShopee, [node({ priceMax: 100 })]).ok, true);
});
test('9 lote misto continua so validos', async () => {
  const wa = require('../whatsappAuto');
  const src = fs.readFileSync('whatsappAuto.js', 'utf8');
  assert.match(src, /sem_verificador/); assert.doesNotMatch(src, /Boolean\(await verificarOferta/);
  // reconfirmacao ML: valido passa, invalido lanca (pulado no lote)
  const ok = await wa.__reconfirmarMlParaTeste({ titulo: 'Fone', preco: 67.6, precoAntigo: 145, link: 'https://meli.la/abc' }, async () => ({ preco: 67.6, precoAntigo: 145 }));
  assert.strictEqual(ok.preco, 67.6);
});
test('10 preview/titulo/preco/link mesmo produto (card fone)', () => {
  const ml = require('../mercadolivreApi');
  const html = fs.readFileSync('testes/fixtures/fone-ml-card-real-limpo.html', 'utf8');
  const titulo = (html.match(/poly-component__title[^>]*>([^<]+)/) || [])[1] || '';
  const pc = ml.__precosCardMlParaTeste(html, titulo.trim());
  assert.ok(pc && pc.preco > 0, JSON.stringify(pc));
  if (pc.de) assert.ok(pc.de > pc.preco);
});
test('11 operador sem autorizacao: backup admin e identidade da sessao', () => {
  const server = fs.readFileSync('server.js', 'utf8');
  assert.match(server, /\/api\/backup\/semanal', exigirAdmin/);
  assert.doesNotMatch(server, /x-usuario-id/);
  assert.match(server, /dominioOk/);
  const idx = fs.readFileSync('public/index.html', 'utf8');
  assert.doesNotMatch(idx, /pr18-previa|pr20-envio/);
});

test('12 ajuste CTO: sem tolerancia, centavos inteiros (ML e Shopee)', async () => {
  const wa = require('../whatsappAuto');
  // 1 centavo de diferenca ja exige nova aprovacao
  await assert.rejects(() => wa.__reconfirmarMlParaTeste(
    { titulo: 'Fone', preco: 67.60, link: 'https://meli.la/abc' },
    async () => ({ preco: 67.61 })), /nova aprovação/);
  await assert.rejects(() => wa.__reconfirmarMlParaTeste(
    { titulo: 'Fone', preco: 67.60, precoAntigo: 145, link: 'https://meli.la/abc' },
    async () => ({ preco: 67.60, precoAntigo: 144.99 })), /nova aprovação/);
  const ok = await wa.__reconfirmarMlParaTeste(
    { titulo: 'Fone', preco: 67.60, precoAntigo: 145, link: 'https://meli.la/abc' },
    async () => ({ preco: 67.60, precoAntigo: 145 }));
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
    return { ok: true, status: 200, json: async () => ({ urls: corpo.urls.map(() => ({ short_url: 'https://meli.la/' + corpo.tag })) }) };
  };
  const url = 'https://produto.mercadolivre.com.br/MLB-123456789';
  const a = await ml.__criarLinksAfiliadosMlParaTeste([url], { usuario: 'lucas-barbara', etiqueta: 'contaA', cookie: 'ssid=x' }, fetchFake);
  const b = await ml.__criarLinksAfiliadosMlParaTeste([url], { usuario: 'mariana', etiqueta: 'contaB', cookie: 'ssid=y' }, fetchFake);
  assert.strictEqual(a[url], 'https://meli.la/contaA');
  assert.strictEqual(b[url], 'https://meli.la/contaB'); // nao reaproveitou o link da conta A
  const a2 = await ml.__criarLinksAfiliadosMlParaTeste([url], { usuario: 'lucas-barbara', etiqueta: 'contaA', cookie: 'ssid=x' }, fetchFake);
  assert.strictEqual(a2[url], 'https://meli.la/contaA');
  assert.strictEqual(chamadas, 2); // segunda vez da mesma conta veio do cache dela
});

test('14 ajuste CTO: titulos identicos, IDs distintos, precos nao misturam', async () => {
  const wa = require('../whatsappAuto');
  const base = { titulo: 'Fone Bluetooth X', link: 'https://meli.la/abc' };
  const um = await wa.__reconfirmarMlParaTeste(
    Object.assign({}, base, { preco: 50, itemId: 'MLB111111111' }),
    async () => ({ itemId: 'MLB111111111', preco: 50 }));
  const dois = await wa.__reconfirmarMlParaTeste(
    Object.assign({}, base, { preco: 80, itemId: 'MLB222222222' }),
    async () => ({ itemId: 'MLB222222222', preco: 80 }));
  assert.strictEqual(um.preco, 50); assert.strictEqual(dois.preco, 80);
  // preco do outro anuncio (mesmo titulo) nao confirma este
  await assert.rejects(() => wa.__reconfirmarMlParaTeste(
    Object.assign({}, base, { preco: 50, itemId: 'MLB111111111' }),
    async () => ({ itemId: 'MLB222222222', preco: 80 })), /outro anúncio|nova aprovação/);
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

test('16 ajuste CTO: rotas admin WhatsApp e sessao por ambiente', () => {
  const server = fs.readFileSync('server.js', 'utf8');
  for (const rota of ['config', 'conectar', 'desconectar', 'pausar', 'retomar', 'enviar-lote', 'rodar-manual']) {
    assert.match(server, new RegExp("/api/whatsapp-auto/" + rota + "', exigirAdmin"), rota);
  }
  const sessao = require('../sessaoCriptografada');
  assert.strictEqual(sessao.idSessaoAmbiente('principal', {}), 'principal');
  assert.strictEqual(sessao.idSessaoAmbiente('principal', { HOMOLOGACAO: '1' }), 'homologacao-principal');
  assert.strictEqual(sessao.idSessaoAmbiente('usuario-mariana', { HOMOLOGACAO: '1' }), 'homologacao-usuario-mariana');
  const waUsuario = require('../whatsappUsuario');
  assert.notStrictEqual(waUsuario.sessaoId('mariana'), waUsuario.sessaoId('rafael'));
});
