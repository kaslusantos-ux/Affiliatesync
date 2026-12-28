'use strict';
const test = require('node:test'); const assert = require('node:assert/strict');
const fs = require('node:fs'); const path = require('node:path');
const motor = require('../precoMotor'); const fila = require('../filaUsuario');
const garimpo = require('../garimpoPlataformas');
const raiz = path.join(__dirname, '..'); const ler = f => fs.readFileSync(path.join(raiz, f), 'utf8');

test('titulo limpo sem preco colado e link exato fonte estruturada', () => {
  assert.equal(garimpo.limparTituloProduto('Moto g34 5G 256GB - R$ 1.163'), 'Moto g34 5G 256GB');
  const n = garimpo.norm({ titulo: 'Moto g34 - R$ 1.163,00', preco: 1163, itemId: 'MLB5523722395', catalogoId: 'MLB29736240', fontePreco: 'hub-ml-item-exato', linkAfiliado: 'https://meli.la/2KyBSeH', imagem: 'https://x/y.jpg', titularidadeComprovada: true }, 'mercadolivre');
  assert.equal(n.titulo, 'Moto g34'); assert.equal(n.precoSnapshot.fonte, 'hub-ml-item-exato');
  assert.equal(n.selecionavel, true);
});

test('legado aprovado divergente capturado antes de sobrescrever', async () => {
  const snap = motor.normalizarOferta({ titulo: 'Motorola Edge 60 Fusion', marketplace: 'mercadolivre', itemId: 'MLB1234567890', preco: 1799, condicaoPagamento: { tipo: 'pix', fonte: 'pagina-ml' }, linkAfiliado: 'https://meli.la/edge' });
  const item = { selecionada: true, aprovacaoId: 'apr_fabricada', precoSnapshot: snap, mensagemAprovada: 'velha Pix', msg: 'velha Pix', p: { titulo: 'Motorola Edge 60 Fusion 5G 256GB 8GB Ram Camera Sony', marketplace: 'mercadolivre', itemId: 'MLB1234567890', precoCentavos: 179910, condicaoPagamento: { tipo: 'pix', fonte: 'pagina-ml' }, precoSnapshot: snap, mensagemAprovada: 'velha Pix', dadosComerciais: { precoCentavos: 179910, condicaoPagamento: null, rotuloPreco: 'Por R$ 1.799,10' } } };
  const [s] = await fila.sanearAprovacoes([item], 'lucas-barbara');
  assert.equal(s.exigeNovaAprovacao, true);
  assert.equal(s.p.precoCentavos, 179910); assert.equal(s.p.condicaoPagamento, null);
  assert.ok(s.p.titulo.includes('256GB')); assert.ok(!/no Pix/.test(s.msg));
  assert.ok(s.msg.includes('1.799,10'));
});

test('contratos UI: lote isolado, fila servidor aplicada, Shopee, historico, Gerador', () => {
  const op = ler('public/js/app/operacao.js'); const core = ler('public/js/app/core.js');
  const cfg = ler('public/js/app/configuracoes.js'); const css = ler('public/css/prototipo.css');
  const server = ler('server.js');
  assert.ok(op.includes('Falha isolada: item bloqueado nao derruba'));
  assert.ok(op.includes('E.revisaoFalhas'));
  assert.ok(core.includes('salvarFilaLocal(resultado.dados.fila)'));
  assert.ok(cfg.includes("E.shopeeStatus = await A.api('/api/shopee/status')"));
  assert.ok(server.includes('conectada: configurada'));
  assert.ok(server.includes("registrarAtividade({ tipo: 'aprovacao'"));
  assert.ok(server.includes("registrarAtividade({ tipo: 'simulacao'"));
  assert.ok(server.includes('supabaseHistorico').valueOf());
  assert.ok(css.includes('.modal .product .product-head'));
  assert.ok(ler('public/index.html').includes('os001d-integral-25'));
});

test('fonte estruturada preservada e exigencia obsoleta limpa', async () => {
  const n = garimpo.norm({ titulo: 'Moto g34 - R$ 1.163', preco: 1163.03, itemId: 'MLB5523722395', catalogoId: 'MLB29736240', fonte: 'hub-ml-titulo-exato', linkAfiliado: 'https://meli.la/2KyBSeH', imagem: 'https://x/y.jpg', titularidadeComprovada: true }, 'mercadolivre');
  assert.equal(n.fontePreco, 'hub-ml-titulo-exato'); assert.equal(n.precoSnapshot.fonte, 'hub-ml-titulo-exato');
  const item = { exigeNovaAprovacao: true, motivoNovaAprovacao: 'snapshot_legado_divergente', precoSnapshot: n.precoSnapshot, p: Object.assign({}, n) };
  const [s2] = await fila.sanearAprovacoes([item], 'lucas-barbara');
  assert.equal(s2.exigeNovaAprovacao, undefined);
  assert.ok(ler('registroOperacional.js').includes('catalogo_id'));
  assert.ok(ler('envioSeguro.js').includes("get('item_id')"));
});
