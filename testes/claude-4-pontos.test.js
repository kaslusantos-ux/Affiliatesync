'use strict';
// Regressao 2026-12-25 (revisao Claude): 4 pontos, sem nova camada.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ml = require('../mercadolivreApi');
const cred = require('../credenciaisUsuario');
const usuariosConsultados = [];
cred.obterAsync = async (usuario) => { usuariosConsultados.push(usuario); return {}; };
ml.produtoPorLinkMl = async (link) => {
  if (/sem-preco/.test(link)) return null;
  return { produto: { preco: 67.6, precoAntigo: 145, itemId: 'MLB1' } };
};
const wa = require('../whatsappAuto');
const envioSeguro = require('../envioSeguro');
async function aprovar(o, usuario) {
  const ap = await envioSeguro.registrarAprovacaoServidor(Object.assign({}, o, { marketplace: 'mercadolivre', itemId: 'MLB1', linkAfiliado: o.link, _usuario: usuario }), usuario);
  await envioSeguro.registrarLinkGeradoServidor({ link: o.link, usuario, marketplace: 'mercadolivre', itemId: 'MLB1', fonte: 'teste' });
  return ap;
}
const uniq = Date.now().toString(36);

test('1. item ML sem preco confirmado e pulado; os demais seguem', async () => {
  const ofertas = [
    { titulo: 'Sem preco', preco: 10, link: 'https://meli.la/sem-preco', imagem: 'https://http2.mlstatic.com/a.jpg', mensagemPronta: 'Sem preco\n\nPor R$ 10,00\n\nhttps://meli.la/sem-preco' },
    { titulo: 'Fone Inova', preco: 67.6, precoAntigo: 145, deComprovado: true, link: 'https://meli.la/fone'+uniq, imagem: 'https://http2.mlstatic.com/b.jpg', mensagemPronta: 'Fone Inova\n\nPor R$ 67,60\n\nhttps://meli.la/fone'+uniq },
  ];
  const aprovadas = []; for (const o of ofertas) aprovadas.push(await aprovar(o, 'mariana'));
  const r = await wa.enviarLote(aprovadas, { simulacao: true, usuario: 'mariana' });
  const pulada = (r.resultados || []).find((x) => x.titulo === 'Sem preco');
  assert.ok(pulada, 'item sem preco aparece no resumo');
  assert.equal(pulada.status, 'preco_nao_confirmado');
  assert.equal(r.resumo.puladas, 1);
  assert.equal(r.resumo.simuladas, 1); assert.equal(r.resumo.enviadas, 0);
});

test('2. reconferencia usa opcoes.usuario, nunca lucas-barbara p/ outra conta', async () => {
  usuariosConsultados.length = 0;
  const ofertas = [
    { titulo: 'Fone Inova', preco: 67.6, link: 'https://meli.la/fone2'+uniq, imagem: 'https://http2.mlstatic.com/b.jpg', mensagemPronta: 'Fone Inova\n\nPor R$ 67,60\n\nhttps://meli.la/fone2'+uniq },
  ];
  await wa.enviarLote([await aprovar(ofertas[0], 'mariana')], { simulacao: true, usuario: 'mariana' });
  assert.ok(usuariosConsultados.length > 0);
  assert.ok(usuariosConsultados.every((u) => u === 'mariana'), 'consultou: ' + usuariosConsultados.join(','));
});

test('3. cupom valido da oferta ML e preservado na mensagem', async () => {
  const oferta = {
    titulo: 'Fone Inova', preco: 67.6, cupom: 'CASA10',
    link: 'https://meli.la/1CqM2Hn',
    mensagemPronta: 'Fone Inova\n\nPor R$ 67,60\n\nCupom: CASA10\n\nhttps://meli.la/1CqM2Hn\n\nEsta oferta pode acabar a qualquer momento!',
  };
  await wa.__reconfirmarMlParaTeste(oferta, async () => ({ preco: 67.6, precoAntigo: 145 }));
  const p = wa.montarPayloadOferta(Object.assign({}, oferta, { imagem: 'https://http2.mlstatic.com/b.jpg' }), { textoPuro: true });
  assert.match(p.text || p.caption || '', /CASA10/);
});

test('4. sem De calculado da Shopee na tela', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  assert.doesNotMatch(html, /preco\/\(1-descShopee\/100\)/);
  assert.doesNotMatch(html, /original estimado/);
  assert.doesNotMatch(html, /precoOriginal:p\.priceMax/);
});
