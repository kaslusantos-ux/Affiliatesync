'use strict';
/* Indicadores ML separados: sessao/cookie, OAuth e integracao
   operacional (createLink/titularidade). Nenhum presume o outro;
   createLink falho com sessao ativa/OAuth ok nao manda recoletar
   cookie; previa bloqueada nao apresenta link colado como seu. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const oauth = require('../mercadolivreOAuth');
const credenciais = require('../credenciaisUsuario');

const ler = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const env = {
  MERCADOLIVRE_CLIENT_ID: 'cliente-teste',
  MERCADOLIVRE_CLIENT_SECRET: 'segredo-de-teste',
  PANEL_PASSWORD: 'senha-painel-teste-123456'
};
function servicoComBundle(bundle, agora) {
  const cifrado = bundle ? oauth.cifrarBundle(bundle, env) : '';
  return oauth.criarServico({
    env,
    agora: () => agora,
    fetch: async () => { throw new Error('nao chamar rede'); },
    credenciais: {
      obterOAuthAsync: async () => cifrado,
      salvarOAuthAsync: async () => {}
    }
  });
}

test('OAuth: access expirado sem refresh nao e autorizado vigente', async () => {
  const agora = 1800000000000;
  const svc = servicoComBundle(
    { accessToken: 'a', refreshToken: '', expiraEm: agora - 1000 }, agora);
  const st = await svc.status('lucas-barbara');
  assert.equal(st.autorizado, false);
  assert.equal(st.conectado, false);
  assert.equal(st.integracaoOperacional, null);
});

test('OAuth: refresh salvo autoriza leitura, nao operacional', async () => {
  const agora = 1800000000000;
  const svc = servicoComBundle(
    { accessToken: 'a', refreshToken: 'r', expiraEm: agora - 1000 }, agora);
  const st = await svc.status('lucas-barbara');
  assert.equal(st.autorizado, true);
  assert.equal(st.oauthAutorizado, true);
  assert.equal(st.integracaoOperacional, null);
  assert.match(st.mensagem, /não comprova a sessão\/cookie nem a geração do link/);
  assert.equal(JSON.stringify(st).includes('refreshToken'), false);
});

test('sessao: sem cookie e estado proprio, sem presumir OAuth/operacional', async () => {
  const r = await credenciais.testarCookieML('teste-indicadores-sem-cookie');
  assert.equal(r.sessaoAtiva, false);
  assert.equal(r.cookieValido, false);
  assert.equal(r.estadoSessao, 'ausente');
  assert.equal(r.etiquetaComprovada, false);
  assert.equal(r.integracaoOperacional, null);
  assert.match(r.mensagem, /OAuth autorizado, sozinho, não gera o link/);
});

test('sessao: mensagens distinguem ativa, expirada e rede inconclusiva', () => {
  const src = ler('credenciaisUsuario.js');
  assert.match(src, /estadoSessao:expirado\?"expirada_ou_recusada":"ativa"/);
  assert.match(src, /sessaoAtiva:null,cookieValido:null,estadoSessao:"desconhecida"/);
  assert.match(src, /não recolete o cookie só por esta falha/);
  assert.match(src, /Se o createLink falhar com a sessão ativa, não recolete o cookie/);
  assert.doesNotMatch(src, /Etiqueta e cookie válidos/);
});

test('createLink falho nao manda recoletar cookie (sessao/OAuth ok)', () => {
  const src = ler('mercadolivreApi.js');
  assert.match(src, /falha é da integração operacional \(createLink\)/);
  assert.match(src, /se a sessão estiver ativa e\/ou o OAuth autorizado, não recolete o cookie por esta falha/);
  assert.match(src, /integração operacional não comprovada, mesmo que a sessão esteja ativa/);
  assert.match(src, /não recolete o cookie por esta falha isolada/);
  // Recoleta so no diagnostico comprovado de cookie ausente/incompleto.
  assert.match(src, /cookie salvo está ausente\/incompleto[\s\S]{0,220}recolete o cookie no tablet/);
  assert.doesNotMatch(src, /confira etiqueta e cookie salvos/);
});

test('previa bloqueada: link colado nao volta como link/mensagem da conta', () => {
  const src = ler('mercadolivreApi.js');
  assert.doesNotMatch(src, /produto\.link = link;\s*\n\s*produto\.linkAfiliado = link;/);
  assert.match(src, /Qualquer meli\.la nao regenerado nesta conta/);
  assert.match(src, /produto\.linkAfiliado = '';/);
  assert.match(src, /integracaoOperacionalMl = \{ createLink: 'nao_comprovado'/);
  assert.match(src, /integracaoOperacionalMl = \{ createLink: 'comprovado'/);
  // Enriquecimento bloqueado sem mensagem pronta apresentavel.
  assert.match(src, /o\.mensagemProposta = ''; o\.mensagemPronta = '';/);
});

test('UI: tres indicadores, sem ML conectado por presenca salva', () => {
  const core = ler('public/js/app/core.js');
  const config = ler('public/js/app/configuracoes.js');
  const operacao = ler('public/js/app/operacao.js');
  assert.match(core, /function mlIndicadores\(\)/);
  assert.match(core, /Cookie salvo não é cookie válido/);
  assert.match(core, /createLink gerou e o servidor comprovou o link da conta/);
  assert.match(config, /linhaMl\('Sessão \/ cookie', mlInd\.sessao\)/);
  assert.match(config, /linhaMl\('OAuth \(leitura oficial\)', mlInd\.oauth\)/);
  assert.match(config, /Integração operacional \(createLink\/titularidade\)/);
  assert.match(config, /E\.mlSessaoStatus = r;/);
  assert.doesNotMatch(config, /'ML conectado'/);
  assert.doesNotMatch(operacao,
    /integracao\('Mercado Livre', cred\.mlEtiqueta && cred\.mlCookie/);
  assert.match(operacao, /mlInd\.resumo/);
});

test('RO-002: codigo regenerado diferente do colado e valido (identidade+titularidade)', async () => {
  const ml = require('../mercadolivreApi');
  const destino = 'https://www.mercadolivre.com.br/p/MLB28529446' +
    '?pdp_filters=item_id%3AMLB3545061637';
  const fetchFake = async (url, init) => {
    if (init && init.redirect === 'manual') {
      return { status: 302, headers: { get: (h) => (h === 'location' ? destino : null) },
        text: async () => '', json: async () => ({}) };
    }
    return { status: 403, ok: false, url: destino, headers: { get: () => null },
      text: async () => 'bloqueado', json: async () => ({}) };
  };
  const buscarHub = async () => ({ produtos: [{
    id: 'MLB3545061637', nome: 'Forno Elétrico Philco 50L', preco: 443.8,
    precoAntigo: 529, imagem: 'https://http2.mlstatic.com/forno.jpg',
    urlOriginal: destino, linkAfiliado: 'https://meli.la/ORIG123',
    mensagemPreview: 'Forno\nPor *R$ 443,80*\nhttps://meli.la/ORIG123'
  }] });
  // Mesmo mecanismo central (criarLinksAfiliadosMl injetado no
  // teste): regenera codigo DIFERENTE para o anuncio exato.
  const criarLinksAfiliados = async (alvos) => {
    const mapa = {};
    alvos.forEach((a) => { mapa[a] = 'https://meli.la/NOVO999'; });
    return mapa;
  };
  const r = await ml.produtoPorLinkMl('https://meli.la/ORIG123', {
    usuario: 'lucas-barbara', etiqueta: 'tag', cookie: 'ssid=x; _csrf=y',
    buscarHub, fetch: fetchFake, criarLinksAfiliados
  });
  assert.equal(r.produto.titularidadeComprovada, true);
  assert.equal(r.produto.linkAfiliado, 'https://meli.la/NOVO999');
  assert.equal(r.produto.integracaoOperacionalMl.createLink, 'comprovado');
  assert.equal(r.produto.integracaoOperacionalMl.criterio,
    'identidade_exata_e_titularidade');
  assert.equal(r.produto.integracaoOperacionalMl.codigoIgualAoColado, false);
  assert.equal(
    r.produto.integracaoOperacionalMl.codigoRegeneradoDiferenteDoColado, true);
  assert.match(r.produto.mensagemPreview, /meli\.la\/NOVO999/);
  assert.doesNotMatch(r.produto.mensagemPreview, /ORIG123/);
  assert.equal(r.produto.motivoTitularidade, undefined);
});

test('RO-002: igualdade de codigo e so diagnostico, nunca falha', () => {
  const src = ler('mercadolivreApi.js');
  assert.match(src, /codigo curto regenerado NAO precisa ser identico/);
  assert.match(src, /c !== 'createLink_mesmo_codigo_colado'/);
  assert.match(src, /Código curto diferente do colado, por si só, não é falha/);
  const core = ler('public/js/app/core.js');
  assert.match(core, /código curto pode ser diferente do colado/);
});
