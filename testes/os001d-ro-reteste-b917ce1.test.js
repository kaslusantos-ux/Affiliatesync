'use strict';
const test = require('node:test'); const assert = require('node:assert/strict');
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const fila = require('../filaUsuario');
const registro = require('../registroOperacional');
const motor = require('../precoMotor');
const raiz = path.join(__dirname, '..');
const ler = (f) => fs.readFileSync(path.join(raiz, f), 'utf8');

function snapA17(extra) {
  return Object.assign({
    versao: 'os001b-1', usuario: 'lucas-barbara', marketplace: 'mercadolivre',
    anuncioId: 'MLB1234567890', catalogoId: 'MLB987654321', shopId: null,
    vendedorId: null, variacaoId: null,
    titulo: 'Celular Samsung Galaxy A17', precoCentavos: 92055,
    precoOriginalCentavos: null, faixaCentavos: null, tipoPreco: 'por',
    percentualOff: null, percentualOrigem: null, percentualFonte: null,
    condicaoPagamento: null, precoAlternativoCentavos: null, erroPreco: null,
    cupom: null, extras: [], fonte: null, fonteDe: null, consultadoEm: null,
    linkAfiliado: 'https://meli.la/a17legado', modeloMensagem: null,
    escolhaModelo: { tipo: 'sem', modeloId: null }, imagem: null
  }, extra || {});
}

test('A17 legado limpo sem fonte volta para revisao mesmo aprovado', async () => {
  const arquivo = path.join(os.tmpdir(), 'registro-ro-b917-' + Date.now() + '.json');
  const snap = snapA17();
  const mensagem = motor.montarMensagem(snap);
  await registro.salvarAprovacao({ id: 'apr_a17_b917', usuario: 'lucas-barbara',
    marketplace: 'mercadolivre', itemId: snap.anuncioId, snapshot: snap,
    mensagem, aprovadoEm: '2026-12-27T17:00:00.000Z' }, { arquivo, env: {} });
  const item = { selecionada: true, etapaOferta: 'aprovada',
    aprovacaoId: 'apr_a17_b917', precoSnapshot: JSON.parse(JSON.stringify(snap)),
    mensagemAprovada: mensagem,
    motivo: 'Aprovação antiga sem origem comprovada do preço/condição; confira.',
    p: { titulo: snap.titulo, marketplace: 'mercadolivre',
      itemId: snap.anuncioId, catalogoId: snap.catalogoId,
      precoSnapshot: JSON.parse(JSON.stringify(snap)),
      mensagemAprovada: mensagem } };
  const [s] = await fila.sanearAprovacoes([item], 'lucas-barbara', { arquivo, env: {} });
  assert.equal(s.exigeNovaAprovacao, true);
  assert.equal(s.motivoNovaAprovacao, 'snapshot_legado_sem_proveniencia');
  assert.equal(s.etapaOferta, 'coletada');
  assert.equal(s.mensagemAprovada, undefined);
  assert.ok(s.msg.includes('920,55'));
  assert.ok(!/no Pix|De R\$/.test(s.msg));
  fs.rmSync(arquivo, { force: true });
});

test('A17 reconfirmado pelo servidor mantem aprovada e limpa aviso legado', async () => {
  const arquivo = path.join(os.tmpdir(), 'registro-ro-b917-ok-' + Date.now() + '.json');
  const snap = snapA17({ fonte: 'reconfirmacao-operacional-ml' });
  const mensagem = motor.montarMensagem(snap);
  await registro.salvarAprovacao({ id: 'apr_a17_b917_ok', usuario: 'lucas-barbara',
    marketplace: 'mercadolivre', itemId: snap.anuncioId, snapshot: snap,
    mensagem, aprovadoEm: '2026-12-27T17:10:00.000Z' }, { arquivo, env: {} });
  const item = { selecionada: true, etapaOferta: 'aprovada',
    aprovacaoId: 'apr_a17_b917_ok',
    precoSnapshot: JSON.parse(JSON.stringify(snap)), mensagemAprovada: mensagem,
    motivo: 'Aprovação antiga sem origem comprovada do preço/condição; confira.',
    p: { titulo: snap.titulo, marketplace: 'mercadolivre',
      itemId: snap.anuncioId, catalogoId: snap.catalogoId,
      precoSnapshot: JSON.parse(JSON.stringify(snap)),
      mensagemAprovada: mensagem,
      motivo: 'Preço/condição antigos divergiam do snapshot; confira.' } };
  const [s] = await fila.sanearAprovacoes([item], 'lucas-barbara', { arquivo, env: {} });
  assert.equal(s.exigeNovaAprovacao, undefined);
  assert.equal(s.motivoNovaAprovacao, undefined);
  assert.equal(s.motivo, undefined);
  assert.equal(s.p.motivo, undefined);
  assert.equal(s.etapaOferta, 'aprovada');
  assert.equal(s.mensagemAprovada, mensagem);
  assert.equal(fila.resumoFila([s]).aprovadas, 1);
  fs.rmSync(arquivo, { force: true });
});

test('portao legado ML na previa e aprovacao, sem semelhante', () => {
  const server = ler('server.js');
  assert.ok(server.includes('reconfirmarLegadoMlAntesAprovar'));
  assert.ok((server.match(/reconfirmarLegadoMlAntesAprovar\(usuario, ofertaComModelo\)/g) || []).length >= 2);
  assert.ok(server.includes('permanece em revisão e não foi aprovada'));
  assert.ok(server.includes('Nenhum semelhante foi usado'));
  assert.ok(server.includes("'reconfirmacao-operacional-ml'"));
  const op = ler('public/js/app/operacao.js');
  assert.ok(op.includes('oferta.exigeNovaAprovacao = true'));
  assert.ok(op.includes('oferta.motivoNovaAprovacao = item.motivoNovaAprovacao'));
  const wa = ler('whatsappAuto.js');
  assert.ok(wa.includes('reconfirmarPaginaExata'));
  assert.ok(wa.includes('Sucesso com preco mas sem identidade exata'));
});

test('resumo simulacao unico e resultado antigo limpo ao iniciar', () => {
  const op = ler('public/js/app/operacao.js');
  assert.ok(!op.includes("E.labStatus = r.mensagem || 'Simulação concluída.';"));
  assert.ok(!op.includes("E.labStatus = E.labResultado.mensagem || 'Simulação concluída.';"));
  assert.ok((op.match(/E\.labResultado = null;/g) || []).length >= 3);
  assert.ok((op.match(/E\.labStatus = '';/g) || []).length >= 2);
  assert.ok(op.includes("E.labStatus = 'A simulação não foi concluída.';"));
  assert.ok(ler('public/index.html').includes('os001d-integral-21'));
});

test('links ML exatos: hub-url, sem criar links e fontes com codigo', () => {
  const ml = ler('mercadolivreApi.js');
  assert.ok(ml.includes("tarefa('hub-url'"));
  assert.ok(ml.includes('semCriarLinks: true'));
  assert.ok(ml.includes('opcoes.semCriarLinks?{}:await criarLinksAfiliadosMl'));
  assert.ok(ml.includes("e.codigo='HUB_VAZIO_'+r.status"));
  assert.ok(ml.includes("e.codigo='HUB_HTTP_'+r.status"));
  assert.ok(ml.includes("erroApi.codigo = 'API_ITEM_HTTP_'"));
  assert.ok(ml.includes('Fontes parciais no erro'));
  assert.ok(!/fontes=.*cookie/i.test(ml));
});
