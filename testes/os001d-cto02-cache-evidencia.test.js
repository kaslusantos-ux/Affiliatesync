'use strict';
/* CTO-02 + cache (28/12, base 3836b85/dce78c3): prova circular.
   createLink so com curto sem origem registrava duravel + cache; a
   2a busca emitia origemAtestada:true fixo do cache e a central
   aceitava sem nenhuma evidencia nova. Regra: evidencia e tupla
   imutavel (conta/etiqueta/item+catalogo/link/alvo/origem
   verificada); cache e registro duravel so transportam, nunca
   criam nem promovem prova. Legado sem comprovacao preservado para
   auditoria, reconfirmacao obrigatoria. Mocks, sem rede/segredo. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
process.env.REGISTRO_OPERACIONAL_ARQUIVO = path.join(os.tmpdir(),
  'registro-cto02-central-' + process.pid + '.json');
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
const ml = require('../mercadolivreApi');
const envioSeguro = require('../envioSeguro');

const ITEM = 'MLB3855497273';
const CAT = 'MLB15458887';
const PERMALINK = 'https://produto.mercadolivre.com.br/MLB-3855497273-produto-exato-_JM';
let seq = 0;
function registroTmp() {
  return { arquivo: path.join(os.tmpdir(),
    'registro-cto02-' + process.pid + '-' + (++seq) + '.json'), env: {} };
}
function resp(status, json, location) {
  return { ok: status >= 200 && status < 300, status, url: '',
    headers: { get: (n) => n.toLowerCase() === 'location' ? (location || null) : null },
    json: async () => json, text: async () => '' };
}
function opcoes(extra) {
  return Object.assign({ usuario: 'lucas-barbara',
    etiqueta: 'tag-cto02-' + (++seq),
    cookie: 'ssid=sessao-ficticia; _csrf=csrf-ficticio',
    identidadeEsperada: { itemId: ITEM, catalogoId: CAT },
    registroOpcoes: registroTmp() }, extra || {});
}
// OS-006 V2: autoridade e a credencial vigente no servidor,
// injetada nas opcoes (nunca a etiqueta gravada na oferta).
function vigente(reg, etiqueta, cookie) {
  return Object.assign({}, reg, { etiqueta,
    credencialHash: envioSeguro.hashCredencialMl(etiqueta, cookie) });
}
function lerLinks(reg) {
  try {
    const d = JSON.parse(fs.readFileSync(reg.arquivo, 'utf8'));
    return Object.values(d.links || {});
  } catch (e) { return []; }
}

test('CTO02/T6: sem origem nao registra, nao cacheia, 2a busca nao promove', async () => {
  const reg = registroTmp(); let chamadas = 0;
  const fetchFn = async () => { chamadas++;
    return resp(200, { urls: [{ short_url: 'https://meli.la/Cto02Curto' }] }); };
  const base = opcoes({ registroOpcoes: reg });
  const diag1 = []; const diag2 = [];
  const m1 = await ml.__criarLinksAfiliadosMlParaTeste([PERMALINK],
    Object.assign({}, base, { diagnosticoTitularidade: diag1 }), fetchFn);
  const m2 = await ml.__criarLinksAfiliadosMlParaTeste([PERMALINK],
    Object.assign({}, base, { diagnosticoTitularidade: diag2 }), fetchFn);
  assert.equal(m1[PERMALINK], 'https://meli.la/Cto02Curto');
  assert.equal(m2[PERMALINK], 'https://meli.la/Cto02Curto');
  assert.equal(chamadas, 2, 'sem evidencia nao ha cache: createLink de novo');
  for (const diag of [diag1, diag2]) {
    assert.ok(diag.some((d) => d.codigo === 'createLink_sem_atestacao_origem' &&
      d.origemAtestada === false));
    assert.ok(!diag.some((d) => d.origemAtestada === true),
      'nenhum diagnostico atestado sem evidencia');
  }
  assert.deepEqual(lerLinks(reg), [], 'nenhum registro duravel sem comprovacao');
  assert.equal(await envioSeguro.titularidadeLinkDuravel(
    'https://meli.la/Cto02Curto', 'lucas-barbara', 'mercadolivre',
    { itemId: ITEM, catalogoId: CAT, etiqueta: base.etiqueta }, reg), false);
});

test('CTO02: atestado grava evidencia vinculada e cache so transporta', async () => {
  const reg = registroTmp(); let chamadas = 0;
  const fetchFn = async () => { chamadas++;
    return resp(200, { urls: [{ url: PERMALINK,
      short_url: 'https://meli.la/Cto02Atestado' }] }); };
  const base = opcoes({ registroOpcoes: reg });
  await ml.__criarLinksAfiliadosMlParaTeste([PERMALINK], base, fetchFn);
  const links = lerLinks(reg);
  assert.equal(links.length, 1);
  const ev = links[0].evidencia;
  assert.ok(ev, 'registro duravel carrega a tupla de evidencia');
  assert.equal(ev.usuario, 'lucas-barbara');
  assert.equal(ev.etiqueta, base.etiqueta);
  assert.equal(ev.itemId, ITEM);
  // CTO-03: permalink declarado prova o item; catalogo nao declarado
  // nao e completado com o esperado na evidencia.
  assert.equal(ev.catalogoId, null);
  assert.equal(ev.linkGerado, 'https://meli.la/Cto02Atestado');
  assert.equal(ev.alvoPedido, PERMALINK);
  assert.equal(ev.origemVerificada, 'createLink_origem_declarada');
  assert.ok(ev.verificadoEm);
  assert.equal(links[0].comprovacao, 'comprovada');
  // Cache hit mesma conta/etiqueta/sessao: sem nova chamada, com a
  // mesma origem verificada (transportada, nao fabricada).
  const diag = [];
  const mapa = await ml.__criarLinksAfiliadosMlParaTeste([PERMALINK],
    Object.assign({}, base, { diagnosticoTitularidade: diag }), fetchFn);
  assert.equal(mapa[PERMALINK], 'https://meli.la/Cto02Atestado');
  assert.equal(chamadas, 1);
  assert.ok(diag.some((d) => d.codigo === 'createLink_cache_sessao_registrado' &&
    d.origemAtestada === true &&
    d.origemVerificada === 'createLink_origem_declarada'));
  // Titularidade duravel confere a tupla inteira.
  const id = { itemId: ITEM, catalogoId: CAT };
  assert.equal(await envioSeguro.titularidadeLinkDuravel(
    'https://meli.la/Cto02Atestado', 'lucas-barbara', 'mercadolivre', id,
    vigente(reg, base.etiqueta, base.cookie)), true);
  assert.equal(await envioSeguro.titularidadeLinkDuravel(
    'https://meli.la/Cto02Atestado', 'lucas-barbara', 'mercadolivre', id,
    vigente(reg, 'tag-trocada', base.cookie)), false,
    'T1/T11: troca de etiqueta nao herda a prova');
  assert.equal(await envioSeguro.titularidadeLinkDuravel(
    'https://meli.la/Cto02Atestado', 'mariana', 'mercadolivre', id,
    vigente(reg, base.etiqueta, base.cookie)), false,
    'T2: troca de conta nao herda a prova');
  assert.equal(await envioSeguro.titularidadeLinkDuravel(
    'https://meli.la/Cto02Atestado', 'lucas-barbara', 'mercadolivre',
    { itemId: 'MLB9999999999', catalogoId: CAT },
    vigente(reg, base.etiqueta, base.cookie)), false,
    'T4: mesmo catalogo, item diferente (buy-box) nao prova');
});

test('CTO02: isolamento cache troca etiqueta/conta/sessao/anuncio', async () => {
  const reg = registroTmp(); let chamadas = 0;
  const fetchFn = async (url, init) => { chamadas++;
    const alvo = JSON.parse(init.body).urls[0];
    return resp(200, { urls: [{ url: alvo,
      short_url: 'https://meli.la/Cto02Iso' + chamadas }] }); };
  const base = opcoes({ registroOpcoes: reg });
  await ml.__criarLinksAfiliadosMlParaTeste([PERMALINK], base, fetchFn);
  assert.equal(chamadas, 1);
  await ml.__criarLinksAfiliadosMlParaTeste([PERMALINK],
    Object.assign({}, base, { etiqueta: base.etiqueta + '-outra' }), fetchFn);
  assert.equal(chamadas, 2, 'troca de etiqueta: miss');
  await ml.__criarLinksAfiliadosMlParaTeste([PERMALINK],
    Object.assign({}, base, { usuario: 'mariana' }), fetchFn);
  assert.equal(chamadas, 3, 'troca de conta: miss');
  await ml.__criarLinksAfiliadosMlParaTeste([PERMALINK],
    Object.assign({}, base, { cookie: 'ssid=outra-sessao; _csrf=outro-csrf' }), fetchFn);
  assert.equal(chamadas, 4, 'troca de sessao: miss');
  const outro = 'https://produto.mercadolivre.com.br/MLB-9999999999-outro-_JM';
  await ml.__criarLinksAfiliadosMlParaTeste([outro],
    Object.assign({}, base, { identidadeEsperada:
      { itemId: 'MLB9999999999', catalogoId: null } }), fetchFn);
  assert.equal(chamadas, 5, 'anuncio diferente: miss');
});

test('CTO02/T3+T12: cache expirado e miss; tupla relida apos restart comprova', async () => {
  const reg = registroTmp(); let chamadas = 0;
  const fetchFn = async () => { chamadas++;
    return resp(200, { urls: [{ url: PERMALINK,
      short_url: 'https://meli.la/Cto02Expira' }] }); };
  const base = opcoes({ registroOpcoes: reg });
  await ml.__criarLinksAfiliadosMlParaTeste([PERMALINK], base, fetchFn);
  assert.equal(chamadas, 1);
  const agoraReal = Date.now;
  try {
    Date.now = () => agoraReal() + 11 * 60 * 1000; // TTL 10 min vencido
    await ml.__criarLinksAfiliadosMlParaTeste([PERMALINK], base, fetchFn);
  } finally { Date.now = agoraReal; }
  assert.equal(chamadas, 2, 'cache antigo/expirado nao aceita: nova verificacao');
  // Restart: modulos recarregados releem a tupla do registro duravel.
  for (const m of ['../envioSeguro', '../registroOperacional']) {
    delete require.cache[require.resolve(m)];
  }
  const envioNovo = require('../envioSeguro');
  assert.equal(await envioNovo.titularidadeLinkDuravel(
    'https://meli.la/Cto02Expira', 'lucas-barbara', 'mercadolivre',
    { itemId: ITEM, catalogoId: CAT },
    vigente(reg, base.etiqueta, base.cookie)), true);
  assert.equal(await envioNovo.titularidadeLinkDuravel(
    'https://meli.la/Cto02Expira', 'lucas-barbara', 'mercadolivre',
    { itemId: ITEM, catalogoId: CAT, etiqueta: 'tag-divergente' }, reg), false,
    'divergencia de um campo da tupla bloqueia');
});

test('CTO02/T5: legado sem comprovacao preservado, bloqueia, reconfirmacao completa', async () => {
  const reg = registroTmp();
  const link = 'https://meli.la/Cto02Legado';
  const hash = crypto.createHash('sha256').update(link).digest('hex');
  fs.writeFileSync(reg.arquivo, JSON.stringify({ links: { [hash]: {
    hash, link, usuario: 'lucas-barbara', marketplace: 'mercadolivre',
    itemId: ITEM, catalogoId: CAT,
    fonte: 'createLink-conta-autenticada',
    geradoEm: '2026-12-27T00:00:00.000Z' } } }));
  const id = { itemId: ITEM, catalogoId: CAT, etiqueta: 'tag-legado' };
  assert.equal(await envioSeguro.titularidadeLinkDuravel(
    link, 'lucas-barbara', 'mercadolivre', id, reg), false,
    'legado sem evidencia nao comprova: reconfirmacao obrigatoria');
  assert.equal(lerLinks(reg).length, 1, 'legado preservado para auditoria');
  // Registrar de novo sem evidencia tambem nao promove.
  await envioSeguro.registrarLinkGeradoServidor({ link,
    usuario: 'lucas-barbara', marketplace: 'mercadolivre',
    itemId: ITEM, catalogoId: CAT,
    fonte: 'createLink-conta-autenticada' }, reg);
  assert.equal(await envioSeguro.titularidadeLinkDuravel(
    link, 'lucas-barbara', 'mercadolivre', id, reg), false);
  assert.equal(lerLinks(reg)[0].comprovacao, 'sem_comprovacao');
  // Reconfirmacao com evidencia valida completa o mesmo registro.
  await envioSeguro.registrarLinkGeradoServidor({ link,
    usuario: 'lucas-barbara', marketplace: 'mercadolivre',
    itemId: ITEM, catalogoId: CAT, etiqueta: 'tag-legado',
    fonte: 'createLink-conta-autenticada',
    evidencia: { usuario: 'lucas-barbara', etiqueta: 'tag-legado',
      itemId: ITEM, catalogoId: CAT, linkGerado: link,
      alvoPedido: PERMALINK,
      origemVerificada: 'createLink_origem_declarada',
      credencialHash: envioSeguro.hashCredencialMl(
        'tag-legado', 'cookie-legado'),
      verificadoEm: new Date().toISOString() } }, reg);
  assert.equal(await envioSeguro.titularidadeLinkDuravel(
    link, 'lucas-barbara', 'mercadolivre', id,
    vigente(reg, 'tag-legado', 'cookie-legado')), true);
  assert.equal(lerLinks(reg).length, 1, 'mesmo registro, sem duplicar/apagar');
  assert.equal(lerLinks(reg)[0].geradoEm, '2026-12-27T00:00:00.000Z',
    'auditoria original preservada');
});

test('CTO02: evidencia divergente nao registra como comprovada', async () => {
  const reg = registroTmp();
  const link = 'https://meli.la/Cto02Divergente';
  await envioSeguro.registrarLinkGeradoServidor({ link,
    usuario: 'lucas-barbara', marketplace: 'mercadolivre',
    itemId: ITEM, catalogoId: CAT, etiqueta: 'tag-a',
    fonte: 'createLink-conta-autenticada',
    evidencia: { usuario: 'lucas-barbara', etiqueta: 'tag-b',
      itemId: ITEM, catalogoId: CAT, linkGerado: link,
      alvoPedido: PERMALINK,
      origemVerificada: 'createLink_origem_declarada',
      verificadoEm: new Date().toISOString() } }, reg);
  assert.equal(await envioSeguro.titularidadeLinkDuravel(
    link, 'lucas-barbara', 'mercadolivre',
    { itemId: ITEM, catalogoId: CAT, etiqueta: 'tag-a' }, reg), false,
    'etiqueta da evidencia divergente da conta verificada bloqueia');
});

/* Central por link (produtoPorLinkMl): createLink so curto sem
   origem; redirect do regenerado decide. */
function cenarioCentral(pousoRegenerado, etiqueta) {
  const destino = 'https://www.mercadolivre.com.br/p/' + CAT +
    '?pdp_filters=item_id%3A' + ITEM;
  const html = '<html><head><meta property="og:title" content="Produto Exato Teste | Mercado Livre">' +
    '<meta property="og:image" content="https://http2.mlstatic.com/foto.jpg"></head><body>' +
    '<div class="ui-pdp-price"><span class="andes-money-amount">' +
    '<span class="andes-money-amount__fraction">100</span>' +
    '<span class="andes-money-amount__cents">00</span></span></div> ' + ITEM + '</body></html>';
  const respC = (status, url, body, location) => ({ status,
    ok: status >= 200 && status < 300, url,
    headers: { get: (h) => h === 'location' ? location || null : null },
    text: async () => body || '',
    json: async () => { try { return JSON.parse(body || '{}'); } catch (e) { return {}; } } });
  let createCalls = 0;
  const fetchFn = async (url, op) => {
    op = op || {}; const u = String(url);
    if (u.includes('/affiliate-program/api/v2/affiliates/createLink')) {
      createCalls++;
      return respC(200, u, JSON.stringify(
        { urls: [{ short_url: 'https://meli.la/Cto02Central' }] }));
    }
    if (u.includes('/affiliate-program/api/hub/search'))
      return respC(200, u, JSON.stringify({ polycard_client_model: { polycards: [] } }));
    if (u.includes('api.mercadolibre.com/items/')) return respC(403, u, '{}');
    if (u.includes('api.mercadolibre.com/products/'))
      return respC(200, u, JSON.stringify({ id: CAT, name: 'Produto Exato Teste',
        pictures: [{ url: 'https://http2.mlstatic.com/foto.jpg' }] }));
    if (op.redirect === 'manual') {
      if (u.includes('meli.la/Cto02Central'))
        return respC(302, u, '', pousoRegenerado);
      if (u.includes('meli.la/'))
        return respC(302, u, '', 'https://www.mercadolivre.com.br/social/conta-teste?matt_word=tag');
      if (u.includes('/social/conta-teste?matt_word'))
        return respC(302, u, '', 'https://www.mercadolivre.com.br/account-verification?go=' +
          encodeURIComponent(destino));
      if (u.includes('/social/')) return respC(200, u, '<html>perfil social</html>');
      if (u.includes('account-verification')) return respC(302, u, '', destino);
      return respC(200, destino, html);
    }
    return respC(200, destino, html);
  };
  const opcoesCentral = { etiqueta, cookie: 'ssid=sessao-ficticia; _csrf=csrf-ficticio',
    usuario: 'lucas-barbara', oauthUsuario: 'lucas-barbara', fetch: fetchFn,
    registroOpcoes: registroTmp() };
  return { fetchFn, opcoesCentral, destino,
    createCalls: () => createCalls };
}

test('CTO02/T6 central: sem origem + redirect social bloqueia nas duas buscas', async () => {
  const c = cenarioCentral(
    'https://www.mercadolivre.com.br/social/conta-teste', 'tag-cto02-central-' + (++seq));
  const r1 = await ml.produtoPorLinkMl('https://meli.la/23SSafv', c.opcoesCentral);
  const p1 = r1.produto || r1.produtos[0];
  assert.equal(p1.titularidadeComprovada, false);
  if (ml.__limparCacheMlParaTeste) ml.__limparCacheMlParaTeste();
  const r2 = await ml.produtoPorLinkMl('https://meli.la/23SSafv', c.opcoesCentral);
  const p2 = r2.produto || r2.produtos[0];
  assert.equal(p2.titularidadeComprovada, false,
    '2a busca sem evidencia nova continua bloqueada (sem prova circular)');
  assert.ok(c.createCalls() >= 2, 'createLink chamado de novo, sem cache promotor');
  assert.ok(!(p2.diagnosticoTitularidadeDetalhe || [])
    .some((d) => d.origemAtestada === true));
});

test('CTO02 central: redirect regenerado confere registra evidencia e comprova', async () => {
  const destino = 'https://www.mercadolivre.com.br/p/' + CAT +
    '?pdp_filters=item_id%3A' + ITEM;
  const c = cenarioCentral(destino, 'tag-cto02-redirect-' + (++seq));
  const r = await ml.produtoPorLinkMl('https://meli.la/23SSafv', c.opcoesCentral);
  const p = r.produto || r.produtos[0];
  assert.equal(p.titularidadeComprovada, true);
  assert.equal(p.linkAfiliado, 'https://meli.la/Cto02Central');
  const links = lerLinks(c.opcoesCentral.registroOpcoes);
  assert.equal(links.length, 1);
  assert.equal(links[0].evidencia.origemVerificada, 'redirect_regenerado_confere');
  assert.equal(links[0].evidencia.etiqueta, c.opcoesCentral.etiqueta);
  assert.equal(links[0].evidencia.itemId, ITEM);
  assert.equal(links[0].evidencia.catalogoId, CAT);
  assert.ok(links[0].evidencia.alvoPedido);
  assert.equal(await envioSeguro.titularidadeLinkDuravel(
    'https://meli.la/Cto02Central', 'lucas-barbara', 'mercadolivre',
    { itemId: ITEM, catalogoId: CAT },
    vigente(c.opcoesCentral.registroOpcoes, c.opcoesCentral.etiqueta,
      c.opcoesCentral.cookie)), true);
});
