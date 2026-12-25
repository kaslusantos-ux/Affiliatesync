const test = require('node:test');
const assert = require('node:assert/strict');
const oauth = require('../mercadolivreOAuth');

const env = {
  MERCADOLIVRE_CLIENTE_ID: '2810616303355242',
  MERCADOLIVRE_CLIENTE_SECRET: 'segredo-de-teste',
  PANEL_PASSWORD: 'senha-painel-teste-123456',
};
function credenciaisFake() {
  let salvo = '';
  return {
    obterOAuthAsync: async () => salvo,
    salvarOAuthAsync: async (u, v) => { salvo = v; },
    get salvo() { return salvo; },
  };
}
function respostaJson(status, dados) {
  return { ok: status >= 200 && status < 300, status, json: async () => dados, headers: { get: () => '' } };
}

test('aliases CLIENTE_ID/SECRET e redirect raiz', () => {
  const cfg = oauth.configuracao(env);
  assert.equal(cfg.clientId, '2810616303355242');
  assert.equal(cfg.clientSecret, 'segredo-de-teste');
  assert.equal(oauth.redirectUri({ headers: { host: 'affiliatesync.onrender.com', 'x-forwarded-proto': 'https' } }, env), 'https://affiliatesync.onrender.com/');
});

test('state assinado valida usuario e expira', () => {
  const state = oauth.assinarState({ usuario: 'lucas-barbara', nonce: 'abc', exp: Date.now() + 60000 }, env);
  assert.equal(oauth.validarState(state, env).usuario, 'lucas-barbara');
  assert.equal(oauth.validarState(state + 'x', env), null);
});

test('troca code salva bundle cifrado sem token em claro', async () => {
  const cred = credenciaisFake();
  const fetchFake = async (url, op) => {
    assert.match(String(url), /oauth\/token/);
    assert.match(String(op.body), /grant_type=authorization_code/);
    return respostaJson(200, { access_token: 'access-secreto', refresh_token: 'refresh-secreto', expires_in: 21600, user_id: 123 });
  };
  const svc = oauth.criarServico({ env, fetch: fetchFake, credenciais: cred });
  await svc.trocarCodigo('lucas-barbara', 'code-teste', 'https://affiliatesync.onrender.com/');
  assert.ok(cred.salvo.startsWith('v1.'));
  assert.equal(cred.salvo.includes('access-secreto'), false);
  assert.equal((await svc.status('lucas-barbara')).conectado, true);
});

test('refresh rotaciona token e item exato aceita so mesmo MLB', async () => {
  const cred = credenciaisFake();
  let chamadasToken = 0;
  const fetchFake = async (url, op) => {
    if (String(url).includes('/oauth/token')) {
      chamadasToken++;
      return respostaJson(200, chamadasToken === 1
        ? { access_token: 'a1', refresh_token: 'r1', expires_in: 61 }
        : { access_token: 'a2', refresh_token: 'r2', expires_in: 21600 });
    }
    assert.match(String(op.headers.Authorization), /Bearer a2/);
    return respostaJson(200, { id: 'MLB3545061637', title: 'Forno Eletrico Philco 50L', price: 439.9, original_price: 599.9, permalink: 'https://produto.mercadolivre.com.br/MLB-3545061637', pictures: [{ secure_url: 'https://http2.mlstatic.com/forno.jpg' }] });
  };
  let agora = Date.now();
  const svc = oauth.criarServico({ env, fetch: fetchFake, credenciais: cred, agora: () => agora });
  await svc.trocarCodigo('lucas-barbara', 'code', 'https://affiliatesync.onrender.com/');
  agora += 120000;
  const produto = await svc.buscarItemExato('lucas-barbara', 'MLB3545061637');
  assert.equal(produto.preco, 439.9);
  assert.equal(produto.precoAntigo, 599.9);
  assert.equal(chamadasToken, 2);
});

test('item diferente ou sem preco e rejeitado', async () => {
  const cred = credenciaisFake();
  const fetchFake = async (url) => String(url).includes('/oauth/token')
    ? respostaJson(200, { access_token: 'a', refresh_token: 'r', expires_in: 21600 })
    : respostaJson(200, { id: 'MLB7021317370', title: 'Lixeira', price: 0 });
  const svc = oauth.criarServico({ env, fetch: fetchFake, credenciais: cred });
  await svc.trocarCodigo('lucas-barbara', 'code', 'https://affiliatesync.onrender.com/');
  await assert.rejects(() => svc.buscarItemExato('lucas-barbara', 'MLB7021317370'), /Não consegui ler este anúncio exato/);
  await assert.rejects(() => svc.buscarItemExato('lucas-barbara', 'MLBU6333669670'), /inválido/);
});

test('sem secret status aponta Render producao', async () => {
  const svc = oauth.criarServico({ env: { PANEL_PASSWORD: env.PANEL_PASSWORD }, fetch: async () => { throw new Error('nao chamar'); }, credenciais: credenciaisFake() });
  const st = await svc.status('lucas-barbara');
  assert.equal(st.faltaSecretProducao, true);
  assert.match(st.mensagem, /Render de produção/);
});

test('item de terceiro recusado individual usa multiget do mesmo MLB', async () => {
  const cred = credenciaisFake(); const caminhos=[];
  const fetchFake = async (url) => {
    const u=String(url); caminhos.push(u);
    if (u.includes('/oauth/token')) return respostaJson(200,{access_token:'a1',refresh_token:'r1',expires_in:21600,scope:'read offline_access'});
    if (u.includes('/items?ids=MLB7021317370')) return respostaJson(200,[{code:200,body:{id:'MLB7021317370',title:'Lixeira exata',price:129.9,original_price:179.9,pictures:[{secure_url:'https://img/lixeira.jpg'}]}}]);
    return respostaJson(403,{error:'forbidden'});
  };
  const svc=oauth.criarServico({env,fetch:fetchFake,credenciais:cred});
  await svc.trocarCodigo('lucas-barbara','code','https://affiliatesync.onrender.com/');
  const p=await svc.buscarItemExato('lucas-barbara','MLB7021317370');
  assert.equal(p.titulo,'Lixeira exata');assert.equal(p.preco,129.9);assert.equal(p.precoAntigo,179.9);
  assert.equal((await svc.status('lucas-barbara')).escopos,'read offline_access');
});

test('catalogo MLBU aceita somente oferta do mesmo MLB', async () => {
  const cred = credenciaisFake();
  const fetchFake = async (url) => {
    const u = String(url);
    if (u.includes('/oauth/token')) return respostaJson(200,{access_token:'a',refresh_token:'r',expires_in:21600,scope:'read offline_access'});
    if (u.includes('/products/MLBU6333669670/items')) return respostaJson(200,{results:[{item_id:'MLB9999999999',price:1},{item_id:'MLB8150797590',price:89.9,original_price:129.9}]});
    if (u.includes('/products/MLBU6333669670')) return respostaJson(200,{id:'MLBU6333669670',name:'Kit Bolsa de Praia e Chapeu',pictures:[{secure_url:'https://img/kit.jpg'}],buy_box_winner:{item_id:'MLB9999999999',price:1}});
    return respostaJson(403,{error:'forbidden',blocked_by:'PolicyAgent'});
  };
  const svc=oauth.criarServico({env,fetch:fetchFake,credenciais:cred});
  await svc.trocarCodigo('lucas-barbara','code','https://affiliatesync.onrender.com/');
  const p=await svc.buscarItemExato('lucas-barbara','MLB8150797590',{catalogoId:'MLBU6333669670'});
  assert.equal(p.preco,89.9);assert.equal(p.precoAntigo,129.9);assert.equal(p.imagem,'https://img/kit.jpg');
});

test('catalogo curto /p/ aceita somente oferta do mesmo item (forno)', async () => {
  const cred = credenciaisFake(); const caminhos=[];
  const fetchFake = async (url) => {
    const u=String(url); caminhos.push(u);
    if (u.includes('/oauth/token')) return respostaJson(200,{access_token:'a',refresh_token:'r',expires_in:21600,scope:'read offline_access'});
    if (u.includes('/products/MLB28529446/items')) return respostaJson(200,{results:[{item_id:'MLB9999999999',price:1},{item_id:'MLB3545061637',sale_price:{amount:443.8,regular_amount:529}}]});
    if (u.includes('/products/MLB28529446')) return respostaJson(200,{id:'MLB28529446',name:'Forno Eletrico Philco 50L',pictures:[{secure_url:'https://img/forno.jpg'}],buy_box_winner:{item_id:'MLB9999999999',price:1}});
    return respostaJson(403,{error:'forbidden',blocked_by:'PolicyAgent'});
  };
  const svc=oauth.criarServico({env,fetch:fetchFake,credenciais:cred});
  await svc.trocarCodigo('lucas-barbara','code','https://affiliatesync.onrender.com/');
  const p=await svc.buscarItemExato('lucas-barbara','MLB3545061637',{catalogoId:'MLB28529446'});
  assert.equal(p.preco,443.8);assert.equal(p.precoAntigo,529);assert.equal(p.imagem,'https://img/forno.jpg');
  assert.ok(caminhos.some(u=>u.includes('/products/MLB28529446/items')));
});

test('redirect /p/ e /up/ separa catalogo do item em pdp_filters/wid', () => {
  const api=require('../mercadolivreApi');
  assert.deepEqual(api.__analisarRedirectMlParaTeste('https://www.mercadolivre.com.br/p/MLB28529446?attributes=VOLTAGE%3AMLB28529446&pdp_filters=item_id%3AMLB3545061637#wid=MLB3545061637'),{itemIds:['MLB3545061637'],catalogoId:'MLB28529446'});
  assert.deepEqual(api.__analisarRedirectMlParaTeste('https://www.mercadolivre.com.br/p/MLB72198894?attributes=COLOR%3AMLB86475593%2CVOLUME_CAPACITY%3AMLB72198894&pdp_filters=item_id%3AMLB7021317370#wid=MLB7021317370'),{itemIds:['MLB7021317370'],catalogoId:'MLB72198894'});
  assert.deepEqual(api.__analisarRedirectMlParaTeste('https://www.mercadolivre.com.br/up/MLBU6333669670?pdp_filters=item_id%3AMLB8150797590#wid=MLB8150797590'),{itemIds:['MLB8150797590'],catalogoId:'MLBU6333669670'});
});
