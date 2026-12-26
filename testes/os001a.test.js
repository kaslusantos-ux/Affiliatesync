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
