'use strict';
/* OS-006: comprovacao operacional ML duravel (registro servidor),
   nao sessao do painel. Persistencia/reinicio, expiracao, troca de
   credenciais/etiqueta, isolamento entre operadores. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const envio = require('../envioSeguro');
const registro = require('../registroOperacional');

const LINK = 'https://meli.la/2abcXYZ';
const ITEM = 'MLB1234567890';
function evidencia(extra) {
  return Object.assign({
    usuario: 'lucas-barbara', etiqueta: 'ar12347', itemId: ITEM,
    catalogoId: null, linkGerado: LINK,
    alvoPedido: 'https://produto.mercadolivre.com.br/MLB-1234567890-_JM',
    origemVerificada: 'createLink_origem_declarada',
    credencialHash: envio.hashCredencialMl('ar12347', 'cookie-a'),
    verificadoEm: new Date().toISOString()
  }, extra || {});
}
function opcoes(tmp, extra) {
  return Object.assign({ arquivo: path.join(tmp, 'registro.json'),
    env: {}, etiqueta: 'ar12347',
    credencialHash: envio.hashCredencialMl('ar12347', 'cookie-a') }, extra || {});
}
async function registrar(tmp, extra) {
  return envio.registrarLinkGeradoServidor({
    link: LINK, usuario: 'lucas-barbara', marketplace: 'mercadolivre',
    itemId: ITEM, etiqueta: 'ar12347', evidencia: evidencia(),
    fonte: 'createLink-conta-autenticada' }, opcoes(tmp, extra));
}

test('OS006 comprovacao sobrevive a reinicio (registro duravel, sem sessao painel)', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'os006-'));
  await registrar(tmp);
  // "Reinicio": nova leitura so do arquivo duravel.
  const st = await envio.comprovacaoOperacionalMl('lucas-barbara', opcoes(tmp));
  assert.equal(st.comprovada, true);
  assert.equal(st.estado, 'comprovada');
  assert.equal(st.itemId, ITEM);
  assert.ok(st.comprovadoEm);
  const lista = await registro.listarLinksUsuario('lucas-barbara', 'mercadolivre', opcoes(tmp));
  assert.equal(lista.length, 1);
});

test('OS006 isolamento: outro operador nao herda comprovacao', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'os006-'));
  await registrar(tmp);
  const st = await envio.comprovacaoOperacionalMl('mariana',
    opcoes(tmp, { etiqueta: 'outra99' }));
  assert.equal(st.comprovada, false);
});

test('OS006 troca de cookie invalida; recomprovar com credencial nova restaura', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'os006-'));
  await registrar(tmp);
  const trocado = opcoes(tmp,
    { credencialHash: envio.hashCredencialMl('ar12347', 'cookie-b') });
  const st = await envio.comprovacaoOperacionalMl('lucas-barbara', trocado);
  assert.equal(st.comprovada, false);
  assert.equal(st.estado, 'invalidada');
  assert.equal(await envio.titularidadeLinkDuravel(LINK, 'lucas-barbara',
    'mercadolivre', { itemId: ITEM, etiqueta: 'ar12347' }, trocado), false);
  // Recomprovacao automatica: novo createLink com credencial vigente.
  await envio.registrarLinkGeradoServidor({
    link: 'https://meli.la/9novoABC', usuario: 'lucas-barbara',
    marketplace: 'mercadolivre', itemId: ITEM, etiqueta: 'ar12347',
    evidencia: evidencia({ linkGerado: 'https://meli.la/9novoABC',
      credencialHash: envio.hashCredencialMl('ar12347', 'cookie-b') }),
    fonte: 'createLink-conta-autenticada' }, trocado);
  const st2 = await envio.comprovacaoOperacionalMl('lucas-barbara', trocado);
  assert.equal(st2.comprovada, true);
});

test('OS006 troca de etiqueta nao herda prova anterior', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'os006-'));
  await registrar(tmp);
  const st = await envio.comprovacaoOperacionalMl('lucas-barbara',
    opcoes(tmp, { etiqueta: 'nova123',
      credencialHash: envio.hashCredencialMl('nova123', 'cookie-a') }));
  assert.equal(st.comprovada, false);
});

test('OS006 comprovacao expirada (>30d) exige recomprovacao, sem presumir', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'os006-'));
  const antiga = new Date(Date.now() - 31 * 24 * 3600 * 1000).toISOString();
  await envio.registrarLinkGeradoServidor({
    link: LINK, usuario: 'lucas-barbara', marketplace: 'mercadolivre',
    itemId: ITEM, etiqueta: 'ar12347',
    evidencia: evidencia({ verificadoEm: antiga }),
    fonte: 'createLink-conta-autenticada' }, opcoes(tmp));
  const st = await envio.comprovacaoOperacionalMl('lucas-barbara', opcoes(tmp));
  assert.equal(st.comprovada, false);
  assert.equal(st.estado, 'expirada');
});

test('OS006 sem evidencia duravel: bloqueado com motivo claro', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'os006-'));
  const st = await envio.comprovacaoOperacionalMl('lucas-barbara', opcoes(tmp));
  assert.equal(st.comprovada, false);
  assert.match(st.motivo, /recomprovar_garimpo/);
});

test('OS006 painel le comprovacao duravel do servidor, nao so sessao', () => {
  const core = fs.readFileSync(path.join(__dirname, '..', 'public/js/app/core.js'), 'utf8');
  assert.match(core, /integracaoOperacionalMl/);
  assert.match(core, /sobrevive a recarregar/);
  assert.match(core, /reconfirmados antes de cada envio/);
  const cred = fs.readFileSync(path.join(__dirname, '..', 'credenciaisUsuario.js'), 'utf8');
  assert.match(cred, /comprovacaoOperacionalMl/);
});

/* ---- OS-006 V2: cenarios apontados pelo CTO ---- */

test('V2-1 legado sem hash nao comprova, nem apos troca de cookie', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'os006v2-'));
  // Registro legado duravel: evidencia sem credencialHash.
  await registro.salvarLink({ link: LINK, usuario: 'lucas-barbara',
    marketplace: 'mercadolivre', itemId: ITEM, etiqueta: 'ar12347',
    comprovacao: 'comprovada',
    evidencia: evidencia({ credencialHash: null }),
    fonte: 'legado', geradoEm: new Date().toISOString() }, opcoes(tmp));
  const st = await envio.comprovacaoOperacionalMl('lucas-barbara', opcoes(tmp));
  assert.equal(st.comprovada, false);
  assert.equal(st.motivo, 'evidencia_legada_sem_vinculo_recomprovar_garimpo');
  assert.equal(await envio.titularidadeLinkDuravel(LINK, 'lucas-barbara',
    'mercadolivre', { itemId: ITEM }, opcoes(tmp)), false);
  const trocado = opcoes(tmp,
    { credencialHash: envio.hashCredencialMl('ar12347', 'cookie-b') });
  assert.equal((await envio.comprovacaoOperacionalMl(
    'lucas-barbara', trocado)).comprovada, false);
  assert.equal(await envio.titularidadeLinkDuravel(LINK, 'lucas-barbara',
    'mercadolivre', { itemId: ITEM }, trocado), false);
});

test('V2-2 expirada invalida selo E titularidade (criterio unico)', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'os006v2-'));
  const antiga = new Date(Date.now() - 31 * 24 * 3600 * 1000).toISOString();
  await envio.registrarLinkGeradoServidor({
    link: LINK, usuario: 'lucas-barbara', marketplace: 'mercadolivre',
    itemId: ITEM, etiqueta: 'ar12347',
    evidencia: evidencia({ verificadoEm: antiga }),
    fonte: 'createLink-conta-autenticada' }, opcoes(tmp));
  const st = await envio.comprovacaoOperacionalMl('lucas-barbara', opcoes(tmp));
  assert.equal(st.comprovada, false);
  assert.equal(st.estado, 'expirada');
  assert.equal(await envio.titularidadeLinkDuravel(LINK, 'lucas-barbara',
    'mercadolivre', { itemId: ITEM }, opcoes(tmp)), false);
});

test('V2-3 etiqueta antiga da oferta nao aceita; vigente do servidor manda', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'os006v2-'));
  await registrar(tmp);
  // Servidor trocou a etiqueta; oferta ainda carrega a antiga.
  const nova = opcoes(tmp, { etiqueta: 'nova123',
    credencialHash: envio.hashCredencialMl('nova123', 'cookie-a') });
  assert.equal(await envio.titularidadeLinkDuravel(LINK, 'lucas-barbara',
    'mercadolivre', { itemId: ITEM, etiqueta: 'ar12347' }, nova), false);
  // Com a etiqueta vigente igual a da evidencia, comprova.
  assert.equal(await envio.titularidadeLinkDuravel(LINK, 'lucas-barbara',
    'mercadolivre', { itemId: ITEM, etiqueta: 'qualquer-antiga' },
    opcoes(tmp)), true);
});

test('V2-4 recomprovar mesmo link com cookie novo renova; terceiro nao sobrescreve', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'os006v2-'));
  await registrar(tmp);
  const trocado = opcoes(tmp,
    { credencialHash: envio.hashCredencialMl('ar12347', 'cookie-b') });
  assert.equal(await envio.titularidadeLinkDuravel(LINK, 'lucas-barbara',
    'mercadolivre', { itemId: ITEM }, trocado), false);
  // Mesmo link, mesma conta/etiqueta/anuncio, evidencia nova valida.
  await envio.registrarLinkGeradoServidor({
    link: LINK, usuario: 'lucas-barbara', marketplace: 'mercadolivre',
    itemId: ITEM, etiqueta: 'ar12347',
    evidencia: evidencia({
      credencialHash: envio.hashCredencialMl('ar12347', 'cookie-b') }),
    fonte: 'createLink-conta-autenticada' }, trocado);
  const reg = await registro.buscarLink(LINK, opcoes(tmp));
  assert.equal(reg.evidencia.credencialHash,
    envio.hashCredencialMl('ar12347', 'cookie-b'));
  assert.equal(await envio.titularidadeLinkDuravel(LINK, 'lucas-barbara',
    'mercadolivre', { itemId: ITEM }, trocado), true);
  assert.equal((await envio.comprovacaoOperacionalMl(
    'lucas-barbara', trocado)).comprovada, true);
  // Terceiro (outra conta/etiqueta) nao sobrescreve a titularidade.
  await assert.rejects(envio.registrarLinkGeradoServidor({
    link: LINK, usuario: 'mariana', marketplace: 'mercadolivre',
    itemId: ITEM, etiqueta: 'outra99',
    evidencia: evidencia({ usuario: 'mariana', etiqueta: 'outra99',
      credencialHash: envio.hashCredencialMl('outra99', 'cookie-x') }),
    fonte: 'createLink-conta-autenticada' },
    opcoes(tmp, { etiqueta: 'outra99',
      credencialHash: envio.hashCredencialMl('outra99', 'cookie-x') })));
  const reg2 = await registro.buscarLink(LINK, opcoes(tmp));
  assert.equal(reg2.usuario, 'lucas-barbara');
  assert.equal(reg2.evidencia.credencialHash,
    envio.hashCredencialMl('ar12347', 'cookie-b'));
});

test('V2-5 painel: servidor invalidado prevalece sobre produto em memoria', () => {
  const core = fs.readFileSync(
    path.join(__dirname, '..', 'public/js/app/core.js'), 'utf8');
  const ini = core.indexOf('function mlIndicadores()');
  const fim = core.indexOf('\n  function vazio(', ini);
  assert.ok(ini > 0 && fim > ini);
  const fn = core.slice(ini, fim);
  const montar = (credenciais) => {
    const estado = { credenciais, mlSessaoStatus: null,
      oauthStatus: null, geradorProduto: null,
      produtos: [{ marketplace: 'mercadolivre',
        titularidadeComprovada: true }] };
    const marketplaceProduto = (x) => x.marketplace;
    const ehAdmin = () => true;
    return eval(fn + '; mlIndicadores')();
  };
  // Servidor diz invalidada: memoria antiga nao mostra Operacional.
  const inv = montar({ integracaoOperacionalMl: { comprovada: false,
    estado: 'invalidada',
    motivo: 'credenciais_alteradas_recomprovar_garimpo' } });
  assert.equal(inv.operacionalOk, false);
  assert.notEqual(inv.operacional.rotulo, 'Operacional');
  // Servidor comprova: Operacional.
  const ok = montar({ integracaoOperacionalMl: { comprovada: true,
    comprovadoEm: '2027-01-01T00:00:00.000Z' } });
  assert.equal(ok.operacionalOk, true);
  assert.equal(ok.operacional.rotulo, 'Operacional');
});

test('V2-6 hash e o da geracao, nunca o vigente no registro', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'os006v2-'));
  // Evidencia sem hash + credencial vigente no registro: nao anexa.
  const salvo = await envio.registrarLinkGeradoServidor({
    link: LINK, usuario: 'lucas-barbara', marketplace: 'mercadolivre',
    itemId: ITEM, etiqueta: 'ar12347',
    evidencia: evidencia({ credencialHash: null }),
    fonte: 'createLink-conta-autenticada' }, opcoes(tmp));
  assert.equal(salvo.comprovacao, 'sem_comprovacao');
  assert.equal(salvo.evidencia, null);
  // Gerado com cookie-a, registrado ja com cookie-b vigente:
  // prova fica vinculada a cookie-a e nao vale para cookie-b.
  const tmp2 = fs.mkdtempSync(path.join(os.tmpdir(), 'os006v2-'));
  const trocado = opcoes(tmp2,
    { credencialHash: envio.hashCredencialMl('ar12347', 'cookie-b') });
  await envio.registrarLinkGeradoServidor({
    link: LINK, usuario: 'lucas-barbara', marketplace: 'mercadolivre',
    itemId: ITEM, etiqueta: 'ar12347', evidencia: evidencia(),
    fonte: 'createLink-conta-autenticada' }, trocado);
  const reg = await registro.buscarLink(LINK, opcoes(tmp2));
  assert.equal(reg.evidencia.credencialHash,
    envio.hashCredencialMl('ar12347', 'cookie-a'));
  assert.equal(await envio.titularidadeLinkDuravel(LINK, 'lucas-barbara',
    'mercadolivre', { itemId: ITEM }, trocado), false);
  assert.equal(await envio.titularidadeLinkDuravel(LINK, 'lucas-barbara',
    'mercadolivre', { itemId: ITEM }, opcoes(tmp2)), true);
});

/* OS-006 V3 (CTO 1-4): reconfirmarHubExato com hash vigente +
   validade; painel atualiza do servidor; credencial indisponivel
   fail-closed; fluxo geracao->aprovacao->reconfirmacao. */
const CAT = 'MLB9876543210';
let credMock = { mlEtiqueta: 'ar12347', mlCookie: 'cookie-a' };
require('../credenciaisUsuario').obterAsync = async () => credMock;
require('../mercadolivreApi').buscarHubAfiliadosMl = async (termo) => {
  if (String(termo) !== ITEM) return { produtos: [] };
  return { produtos: [{ id: ITEM, itemId: ITEM, catalogoId: CAT,
    titulo: 'Produto V3', preco: 99.9,
    urlOriginal: 'https://produto.mercadolivre.com.br/MLB-1234567890-_JM' }] };
};
async function registrarV3(tmp, extra) {
  process.env.REGISTRO_OPERACIONAL_ARQUIVO = path.join(tmp, 'registro.json');
  return envio.registrarLinkGeradoServidor({
    link: LINK, usuario: 'lucas-barbara', marketplace: 'mercadolivre',
    itemId: ITEM, catalogoId: CAT, etiqueta: 'ar12347',
    evidencia: evidencia(Object.assign({ catalogoId: CAT }, extra || {})),
    fonte: 'createLink-conta-autenticada' }, opcoes(tmp));
}
function ofertaCatalogo() {
  return { titulo: '', usuario: 'lucas-barbara',
    precoSnapshot: { catalogoId: CAT, titulo: '', linkAfiliado: LINK } };
}

test('V3-1 reconfirmarHubExato recupera item com hash vigente', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'os006v3-'));
  credMock = { mlEtiqueta: 'ar12347', mlCookie: 'cookie-a' };
  await registrarV3(tmp);
  const wa = require('../whatsappAuto');
  const r = await wa.__reconfirmarHubExatoParaTeste(
    ofertaCatalogo(), LINK, 'lucas-barbara');
  assert.ok(r && r.preco === 99.9, 'identidade exata recuperada');
});

test('V3-1b evidencia expirada ou cookie trocado nao recupera item', async () => {
  const wa = require('../whatsappAuto');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'os006v3-'));
  credMock = { mlEtiqueta: 'ar12347', mlCookie: 'cookie-a' };
  await registrarV3(tmp, { verificadoEm:
    new Date(Date.now() - 31 * 24 * 3600 * 1000).toISOString() });
  assert.equal(await wa.__reconfirmarHubExatoParaTeste(
    ofertaCatalogo(), LINK, 'lucas-barbara'), null);
  const tmp2 = fs.mkdtempSync(path.join(os.tmpdir(), 'os006v3-'));
  await registrarV3(tmp2);
  credMock = { mlEtiqueta: 'ar12347', mlCookie: 'cookie-b' };
  assert.equal(await wa.__reconfirmarHubExatoParaTeste(
    ofertaCatalogo(), LINK, 'lucas-barbara'), null);
});

test('V3-3 credencial indisponivel nao autoriza comprovacao antiga', async () => {
  const wa = require('../whatsappAuto');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'os006v3-'));
  credMock = { mlEtiqueta: 'ar12347', mlCookie: 'cookie-a' };
  await registrarV3(tmp);
  credMock = { mlEtiqueta: 'ar12347', mlCookie: 'cookie-a',
    __fonteIndisponivel: true };
  assert.equal(await wa.__reconfirmarHubExatoParaTeste(
    ofertaCatalogo(), LINK, 'lucas-barbara'), null);
  const st = await envio.comprovacaoOperacionalMl('lucas-barbara',
    { arquivo: path.join(tmp, 'registro.json'), env: {} });
  assert.equal(st.comprovada, false);
  assert.equal(st.motivo, 'credenciais_indisponiveis');
  credMock = { mlEtiqueta: 'ar12347', mlCookie: 'cookie-a' };
});

test('V3-2 painel atualiza comprovacao do servidor apos garimpo/credenciais', () => {
  const ler = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
  const core = ler('public/js/app/core.js');
  assert.match(core, /atualizarComprovacaoMl/);
  assert.match(core, /apiOpcional\('\/api\/minhas-credenciais'\)/);
  assert.match(ler('public/js/app/operacao.js'),
    /mercadolivre' && A\.atualizarComprovacaoMl/);
  assert.match(ler('public/js/app/configuracoes.js'),
    /A\.atualizarComprovacaoMl\(\)/);
  // POST de credenciais devolve o estado atual do servidor.
  assert.match(ler('credenciaisUsuario.js'),
    /salvarAsync[\s\S]*integracaoOperacionalMl=await/);
});

test('V3-4 fluxo geracao->aprovacao->reconfirmacao sem flexibilizar', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'os006v3-'));
  credMock = { mlEtiqueta: 'ar12347', mlCookie: 'cookie-a' };
  await registrarV3(tmp);
  assert.equal((await envio.comprovacaoOperacionalMl(
    'lucas-barbara', opcoes(tmp))).comprovada, true);
  const oferta = { titulo: 'Produto V3', preco: 99.9,
    marketplace: 'mercadolivre', itemId: ITEM, catalogoId: CAT,
    link: LINK, linkAfiliado: LINK, _usuario: 'lucas-barbara',
    imagem: 'https://http2.mlstatic.com/a.jpg',
    mensagemPronta: 'Produto V3\n\nPor R$ 99,90\n\n' + LINK };
  const aprovada = await envio.registrarAprovacaoServidor(
    oferta, 'lucas-barbara');
  assert.ok(aprovada && aprovada.precoSnapshot);
  const wa = require('../whatsappAuto');
  const r = await wa.__reconfirmarMlParaTeste(
    aprovada, null, 'lucas-barbara');
  assert.equal(r.etapaOferta, 'reconfirmada');
  // Preco divergente na reconfirmacao continua bloqueando.
  require('../mercadolivreApi').buscarHubAfiliadosMl = async (termo) =>
    String(termo) === ITEM || /Produto V3/.test(String(termo))
      ? { produtos: [{ id: ITEM, itemId: ITEM, catalogoId: CAT,
          titulo: 'Produto V3', preco: 120,
          urlOriginal: 'https://produto.mercadolivre.com.br/MLB-1234567890-_JM' }] }
      : { produtos: [] };
  await assert.rejects(
    wa.__reconfirmarMlParaTeste(aprovada, null, 'lucas-barbara'),
    /nova aprovação|divergem/);
});

/* OS-006 V4 (CTO residual 1-2): ausencia no Supabase nao usa cache
   local; falha na consulta do painel vira "Indisponivel" e resposta
   antiga apos troca de conta e descartada. */
test('V4-1 Supabase sem registro: cache local nao comprova titularidade', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'os006v4-'));
  await registrar(tmp); // evidencia duravel valida p/ cookie-a
  const envAntigo = { ...process.env };
  const fetchAntigo = global.fetch;
  try {
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    process.env.CREDENCIAIS_DIR = path.join(tmp, 'cred');
    delete require.cache[require.resolve('../credenciaisUsuario')];
    const cred = require('../credenciaisUsuario');
    // Cache/arquivo local com etiqueta+cookie que casariam a prova.
    cred.salvar('lucas-barbara',
      { mlEtiqueta: 'ar12347', mlCookie: 'cookie-a' });
    assert.equal(cred.obter('lucas-barbara').mlEtiqueta, 'ar12347');
    // Supabase configurado, consulta OK, registro ausente ([]).
    process.env.SUPABASE_URL = 'https://exemplo.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'chave-teste';
    global.fetch = async () => ({ ok: true, status: 200,
      text: async () => '[]' });
    const atual = await cred.obterAsync('lucas-barbara');
    assert.equal(atual.__registroAusenteServidor, true);
    assert.equal(atual.mlEtiqueta, '');
    assert.equal(atual.mlCookie, '');
    assert.equal(await cred.obterAsync('lucas-barbara', 'mlCookie'), '');
    assert.equal(cred.obter('lucas-barbara').mlEtiqueta, '',
      'cache em memoria limpo pela ausencia autoritativa');
    const st = await cred.statusAsync('lucas-barbara');
    assert.equal(st.mlEtiqueta, false);
    assert.equal(st.mlCookie, false);
    // Mesmo com evidencia duravel, sem credencial vigente do
    // servidor nao ha comprovacao (nada presumido do cache local).
    const comp = await envio.comprovacaoOperacionalMl('lucas-barbara',
      { arquivo: path.join(tmp, 'registro.json'), env: {} });
    assert.equal(comp.comprovada, false);
    assert.equal(comp.motivo, 'etiqueta_ausente');
  } finally {
    global.fetch = fetchAntigo;
    for (const k of ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY',
      'CREDENCIAIS_DIR']) {
      if (envAntigo[k] === undefined) delete process.env[k];
      else process.env[k] = envAntigo[k];
    }
    delete require.cache[require.resolve('../credenciaisUsuario')];
    require('../credenciaisUsuario').obterAsync = async () => credMock;
  }
});

function montarPainelV4(apiOpcional) {
  const core = fs.readFileSync(
    path.join(__dirname, '..', 'public/js/app/core.js'), 'utf8');
  const iniInd = core.indexOf('function mlIndicadores()');
  const fimInd = core.indexOf('\n  function vazio(', iniInd);
  const iniAtu = core.indexOf('async function atualizarComprovacaoMl()');
  const fimAtu = core.indexOf('\n  async function atualizarOperacao()', iniAtu);
  assert.ok(iniInd > 0 && fimInd > iniInd && iniAtu > 0 && fimAtu > iniAtu);
  const estado = { conta: { login: 'lucas-barbara', admin: true },
    credenciais: { mlCookie: true, integracaoOperacionalMl:
      { comprovada: true, estado: 'comprovada',
        comprovadoEm: '2027-01-01T00:00:00.000Z' } },
    mlSessaoStatus: null, oauthStatus: null, geradorProduto: null,
    produtos: [{ marketplace: 'mercadolivre',
      titularidadeComprovada: true }] };
  const marketplaceProduto = (x) => x.marketplace;
  const ehAdmin = () => true;
  const loginConta = () =>
    estado.conta ? (estado.conta.login || '') : '';
  const render = () => {};
  const fns = eval(core.slice(iniInd, fimInd) + '\n' +
    core.slice(iniAtu, fimAtu) +
    '; ({ mlIndicadores, atualizarComprovacaoMl })');
  return { estado, ...fns };
}

test('V4-2 falha na consulta: painel mostra Indisponivel, nao o verde anterior', async () => {
  let resposta = { __erro: new Error('rede') };
  const p = montarPainelV4(async () => resposta);
  // apiOpcional e resolvido no escopo do eval via closure abaixo.
  assert.equal(p.mlIndicadores().operacional.rotulo, 'Operacional');
  await p.atualizarComprovacaoMl();
  const ind = p.mlIndicadores();
  assert.equal(ind.operacionalOk, false);
  assert.equal(ind.operacional.rotulo, 'Indisponível');
  // Servidor responde sem o estado (null): tambem indisponivel.
  resposta = { status: { mlCookie: true, integracaoOperacionalMl: null } };
  await p.atualizarComprovacaoMl();
  assert.equal(p.mlIndicadores().operacional.rotulo, 'Indisponível');
  // Servidor comprova de novo: volta a Operacional.
  resposta = { status: { mlCookie: true, integracaoOperacionalMl:
    { comprovada: true, estado: 'comprovada',
      comprovadoEm: '2027-01-01T00:00:00.000Z' } } };
  await p.atualizarComprovacaoMl();
  assert.equal(p.mlIndicadores().operacional.rotulo, 'Operacional');
});

test('V4-3 resposta antiga apos troca de conta e descartada', async () => {
  let liberar;
  const pendente = new Promise((r) => { liberar = r; });
  const p = montarPainelV4(() => pendente);
  const chamada = p.atualizarComprovacaoMl();
  // Troca de conta enquanto a consulta da conta anterior voa.
  p.estado.conta = { login: 'mariana', admin: false };
  p.estado.credenciais = { integracaoOperacionalMl:
    { comprovada: false, estado: 'sem_comprovacao' } };
  liberar({ status: { mlCookie: true, integracaoOperacionalMl:
    { comprovada: true, estado: 'comprovada' } } });
  await chamada;
  assert.equal(p.estado.credenciais.integracaoOperacionalMl.comprovada,
    false, 'verde da conta anterior nao entra na conta nova');
  assert.notEqual(p.mlIndicadores().operacional.rotulo, 'Operacional');
});
