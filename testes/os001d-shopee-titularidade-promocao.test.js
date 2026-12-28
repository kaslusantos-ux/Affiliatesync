'use strict';
/* Reteste 46d45e1: curto Shopee abre no anuncio exato (comissao
   presente), mas titularidade bloqueava aprovacao/simulacao inclusive
   por palavra-chave. Causa: offerLink do garimpo nasce
   pendente_conferencia_destino e a promocao so existia na rota de
   encurtar; aprovacao direta da fila nunca conferia o destino nem
   promovia o registro. Correcao: previa/aprovacao/envio conferem o
   destino real sem registro e promovem o pendente da mesma
   conta/anuncio somente com destino exato; divergente bloqueia. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const envioSeguro = require('../envioSeguro');
const registro = require('../registroOperacional');

function respRedirect(location) {
  return { status: 302, ok: false,
    headers: { get: (n) => n.toLowerCase() === 'location' ? location : null },
    text: async () => '' };
}
function opcoes(destino) {
  const arquivo = path.join(fs.mkdtempSync(
    path.join(os.tmpdir(), 'aff-shopee-promocao-')), 'registro.json');
  return { arquivo, env: {},
    fetchFn: async () => respRedirect(destino) };
}
const OFERTA = {
  titulo: 'Kit 5 Suporte Organizador', marketplace: 'shopee',
  itemId: '22397353238', shopId: '1007375842', preco: 13.98,
  link: 'https://s.shopee.com.br/GarimpoExato',
  linkAfiliado: 'https://s.shopee.com.br/GarimpoExato',
  offerLink: 'https://s.shopee.com.br/GarimpoExato',
  _usuario: 'lucas-barbara'
};
async function semearPendente(op) {
  await envioSeguro.registrarLinkGeradoServidor({
    link: OFERTA.linkAfiliado, usuario: 'lucas-barbara',
    marketplace: 'shopee', itemId: OFERTA.itemId, shopId: OFERTA.shopId,
    fonte: 'shopee-api-offerLink-conta' }, op);
  const reg = await registro.buscarLink(OFERTA.linkAfiliado, op);
  assert.equal(reg.comprovacao, 'pendente_conferencia_destino');
}

test('aprovacao direta do garimpo promove pendente com destino exato', async () => {
  const op = opcoes(
    'https://shopee.com.br/kit-i.1007375842.22397353238');
  await semearPendente(op);
  const aprovada = await envioSeguro.registrarAprovacaoServidor(
    Object.assign({}, OFERTA), 'lucas-barbara', op);
  assert.ok(aprovada.aprovacaoId);
  const reg = await registro.buscarLink(OFERTA.linkAfiliado, op);
  assert.equal(reg.comprovacao, 'geracao_servidor');
  assert.equal(await envioSeguro.titularidadeLinkDuravel(
    OFERTA.linkAfiliado, 'lucas-barbara', 'shopee',
    { itemId: OFERTA.itemId, shopId: OFERTA.shopId }, op), true);
});

test('destino divergente nao promove nem aprova', async () => {
  const op = opcoes('https://shopee.com.br/outro-i.999.888');
  await semearPendente(op);
  await assert.rejects(
    envioSeguro.registrarAprovacaoServidor(
      Object.assign({}, OFERTA), 'lucas-barbara', op),
    (e) => e.codigo === 'link_afiliado_nao_comprovado');
  const reg = await registro.buscarLink(OFERTA.linkAfiliado, op);
  assert.equal(reg.comprovacao, 'pendente_conferencia_destino');
});

test('registro promovido com fonte antiga do garimpo comprova', async () => {
  const buscar = async () => ({
    usuario: 'lucas-barbara', marketplace: 'shopee',
    itemId: OFERTA.itemId, shopId: OFERTA.shopId,
    comprovacao: 'geracao_servidor',
    fonte: 'shopee-api-offerLink-conta' });
  assert.equal(await envioSeguro.titularidadeLinkDuravel(
    OFERTA.linkAfiliado, 'lucas-barbara', 'shopee',
    { itemId: OFERTA.itemId, shopId: OFERTA.shopId },
    { buscarRegistro: buscar }), true);
  const estado = await envioSeguro.registroLinkShopeeConta(
    OFERTA.linkAfiliado, 'lucas-barbara',
    { itemId: OFERTA.itemId, shopId: OFERTA.shopId },
    { buscarRegistro: buscar });
  assert.equal(estado.estado, 'geracao_servidor');
});
