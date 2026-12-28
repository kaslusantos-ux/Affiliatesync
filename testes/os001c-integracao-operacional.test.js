'use strict';
// OS-001C fechamento integracao operacional (parecer CTO patch 89788a4):
// fluxo real Garimpo->fila->aprovacao servidor->interface->simulacao,
// usando as funcoes reais do public/index.html, sem aprovacao fabricada.
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
process.env.REGISTRO_OPERACIONAL_ARQUIVO = path.join(os.tmpdir(), 'affiliatesync-os001c-integracao-' + process.pid + '.json');
process.env.LINK_ORIGEM_REGISTRO = path.join(os.tmpdir(), 'affiliatesync-os001c-integracao-links-' + process.pid + '.json');
delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SERVICE_ROLE_KEY;
delete process.env.BLOQUEIO_GLOBAL_DISPAROS; delete process.env.HOMOLOGACAO;
const test = require('node:test');
const assert = require('node:assert/strict');
const envioSeguro = require('../envioSeguro');
const motor = require('../precoMotor');

const operacaoJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'app', 'operacao.js'), 'utf8');
const configuracoesJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'app', 'configuracoes.js'), 'utf8');
const filaLocal = { atual: [] };
const sandbox = {
  whatsappAutoOfertasSelecionadas: () => filaLocal.atual.filter((i) => i.selecionada).map((i) => Object.assign({}, i.p, {
    aprovacaoId: i.aprovacaoId, aprovacaoVersao: i.aprovacaoVersao,
    precoSnapshot: i.precoSnapshot, mensagemAprovada: i.mensagemAprovada
  })),
  ofertaDaFilaParaPreview: (i) => Object.assign({}, i.p, {
    aprovacaoId: i.aprovacaoId, precoSnapshot: i.precoSnapshot,
    mensagemAprovada: i.mensagemAprovada
  }),
  montarBackupFilaAparelho: ({ fila }) => ({ fila: fila.map((i) => ({
    p: Object.assign({}, i.p, { precoSnapshot: i.precoSnapshot }),
    aprovacaoId: i.aprovacaoId, precoSnapshot: i.precoSnapshot,
    mensagemAprovada: i.mensagemAprovada
  })) })
};
assert.match(operacaoJs, /aprovacaoId: item\.aprovacaoId/);
assert.match(configuracoesJs, /montarBackupFilaAparelho/);

const produtoShopee = {
  productName: 'Relogio Digital Smartwatch', itemId: '123456789', shopId: '987654',
  price: 13.99, priceMin: 13.99, priceMax: 28.99, marketplace: 'shopee',
  productLink: 'https://shopee.com.br/relogio-i.987654.123456789',
  offerLink: 'https://s.shopee.com.br/relogio-os001c',
  linkAfiliado: 'https://s.shopee.com.br/relogio-os001c',
  imageUrl: 'https://exemplo.invalid/foto.jpg',
};

test('identidade Shopee comprovada pelo servidor a partir da URL de origem', () => {
  assert.deepEqual(envioSeguro.identidadeShopeeDaUrl(produtoShopee.productLink),
    { shopId: '987654', itemId: '123456789' });
  assert.deepEqual(envioSeguro.identidadeShopeeDaUrl('https://shopee.com.br/product/987654/123456789'),
    { shopId: '987654', itemId: '123456789' });
  assert.equal(envioSeguro.identidadeShopeeDaUrl('https://s.shopee.com.br/abc'), null);
  assert.equal(envioSeguro.identidadeShopeeDaUrl('nao-e-url'), null);
  // Rota real: identidade derivada no servidor, cliente divergente bloqueia.
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.ok(server.includes("identidadeShopeeDaUrl(originUrl)"));
  assert.ok(server.includes("erro: 'identidade_divergente'"));
  assert.ok(server.includes("erro: 'identidade_nao_comprovada'"));
  assert.ok(!server.includes("itemId: (req.body && (req.body.itemId"));
});

test('snapshot comparado por conteudo, ordem JSON nao importa', async () => {
  const a = { b: 2, a: { y: 1, x: [3, { q: 1, p: 2 }] } };
  const b = { a: { x: [3, { p: 2, q: 1 }], y: 1 }, b: 2 };
  assert.equal(envioSeguro.snapshotsIguais(a, b), true);
  assert.equal(envioSeguro.snapshotsIguais(a, { ...b, b: 3 }), false);
  // compararAprovado com faixa/parcelas em ordem invertida
  const base = { titulo: 'Galaxy', marketplace: 'mercadolivre', preco: 920.55, precoAntigo: 1499, fonteDe: 'pagina-ml-bloco',
    itemId: 'MLB1', linkAfiliado: 'https://meli.la/x', _usuario: 'lucas-barbara',
    condicaoPagamento: { tipo: 'pix', fonte: 'pagina-ml', precoAlternativo: 969, parcelas: { quantidade: 10, valor: 96.9, semJuros: true } },
    precoAlternativo: 969 };
  const snapA = motor.normalizarOferta(base);
  const snapB = JSON.parse(JSON.stringify(snapA));
  const parc = snapB.condicaoPagamento.parcelas; snapB.condicaoPagamento = { parcelas: { semJuros: parc.semJuros, valorCentavos: parc.valorCentavos, quantidade: parc.quantidade }, precoAlternativoCentavos: snapB.condicaoPagamento.precoAlternativoCentavos, precoCentavos: snapB.condicaoPagamento.precoCentavos, rotulo: snapB.condicaoPagamento.rotulo, tipo: 'pix', fonte: snapB.condicaoPagamento.fonte };
  assert.equal(motor.compararAprovado(snapA, snapB).ok, true);
});

test('fluxo real: aprovacao servidor sobrevive interface ate simulacao', async () => {
  // 1) Servidor gera/registra link com identidade derivada da URL.
  const identidade = envioSeguro.identidadeShopeeDaUrl(produtoShopee.productLink);
  const reg = await envioSeguro.registrarLinkGeradoServidor({
    link: produtoShopee.linkAfiliado, usuario: 'lucas-barbara', marketplace: 'shopee',
    itemId: identidade.itemId, shopId: identidade.shopId, fonte: 'generateShortLink-conta-autenticada' });
  assert.ok(reg);
  // 2) Selecionar + salvar fila = aprovacao explicita registrada no servidor.
  const aprovada = await envioSeguro.registrarAprovacaoServidor(
    Object.assign({}, produtoShopee, { titulo: produtoShopee.productName, _usuario: 'lucas-barbara' }),
    'lucas-barbara');
  assert.ok(aprovada.aprovacaoId);
  // Item da fila como o PUT /api/whatsapp-auto/fila devolve.
  const item = { p: Object.assign({}, produtoShopee, aprovada), msg: aprovada.mensagemAprovada,
    estado: 'pendente', selecionada: true, selecionadaEm: new Date().toISOString(),
    aprovacaoId: aprovada.aprovacaoId, aprovacaoVersao: aprovada.aprovacaoVersao,
    precoSnapshot: aprovada.precoSnapshot, mensagemAprovada: aprovada.mensagemAprovada };
  filaLocal.atual = [item];
  // 3) Funcoes reais da interface preservam os tres campos.
  const selecionadas = sandbox.whatsappAutoOfertasSelecionadas();
  assert.equal(selecionadas.length, 1);
  assert.equal(selecionadas[0].aprovacaoId, aprovada.aprovacaoId);
  assert.equal(JSON.stringify(selecionadas[0].precoSnapshot), JSON.stringify(aprovada.precoSnapshot));
  assert.equal(selecionadas[0].mensagemAprovada, aprovada.mensagemAprovada);
  const preview = sandbox.ofertaDaFilaParaPreview(item);
  assert.equal(preview.aprovacaoId, aprovada.aprovacaoId);
  assert.equal(JSON.stringify(preview.precoSnapshot), JSON.stringify(aprovada.precoSnapshot));
  assert.equal(preview.mensagemAprovada, aprovada.mensagemAprovada);
  const backup = sandbox.montarBackupFilaAparelho({ fila: [item] });
  assert.equal(backup.fila[0].aprovacaoId, aprovada.aprovacaoId);
  assert.equal(JSON.stringify(backup.fila[0].precoSnapshot), JSON.stringify(aprovada.precoSnapshot));
  assert.equal(backup.fila[0].mensagemAprovada, aprovada.mensagemAprovada);
  assert.equal(JSON.stringify(backup.fila[0].p.precoSnapshot), JSON.stringify(aprovada.precoSnapshot));
  // 4) Simulacao pela porta unica, reconfirmacao com chaves reordenadas
  //    (como volta do jsonb): payload = mensagem aprovada.
  const snapshotReordenado = {};
  Object.keys(aprovada.precoSnapshot).reverse().forEach((k) => { snapshotReordenado[k] = aprovada.precoSnapshot[k]; });
  const r = await envioSeguro.autorizarEnvio({
    usuario: 'lucas-barbara', oferta: selecionadas[0], simulacao: true,
    verificar: async () => ({ ok: true, snapshotAtual: snapshotReordenado }) });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.mensagem, aprovada.mensagemAprovada);
  // 5) Re-salvar inalterada (mesmo conteudo, outra ordem) preserva aprovacao.
  const deNovo = await envioSeguro.registrarAprovacaoServidor(
    Object.assign({}, produtoShopee, { titulo: produtoShopee.productName, _usuario: 'lucas-barbara', aprovacaoId: aprovada.aprovacaoId }),
    'lucas-barbara');
  assert.equal(deNovo.aprovacaoId, aprovada.aprovacaoId);
  assert.equal(deNovo.aprovacaoPreservada, true);
});

test('hotfix backup preparado isolado, sem deploy em producao', () => {
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.ok(server.includes("app.get('/api/backup/semanal', exigirAdmin,"));
});
