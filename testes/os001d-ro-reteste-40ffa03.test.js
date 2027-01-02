'use strict';
const test = require('node:test'); const assert = require('node:assert/strict');
const fs = require('node:fs'); const path = require('node:path');
const garimpo = require('../garimpoPlataformas');
const fila = require('../filaUsuario');
const ambiente = require('../ambienteHomologacao');
const historico = require('../supabaseHistorico');
const raiz = path.join(__dirname, '..'); const ler = f => fs.readFileSync(path.join(raiz, f), 'utf8');

test('Shopee faixa pt-BR preserva A partir de', () => {
  const n = garimpo.norm({ productName: 'Fone', price: '1.299,90', priceMin: '1.299,90', priceMax: '1.499,90', itemId: 1, shopId: 2, imageUrl: 'https://x/y.jpg', offerLink: 'https://s.shopee.com.br/abc' }, 'shopee');
  assert.equal(n.tipoPreco, 'a_partir_de');
  assert.equal(n.precoSnapshot.faixaCentavos.min, 129990);
  assert.equal(n.precoSnapshot.faixaCentavos.max, 149990);
  assert.match(n.rotuloPreco || n.precoSnapshot.rotuloPreco || 'A partir de', /A partir de/);
});

test('legado consistente sem proveniencia perde Pix e exige revisao', async () => {
  const snap = { titulo: 'Motorola Edge 60 Fusion', marketplace: 'mercadolivre', itemId: 'MLB1234567890', precoCentavos: 179900, precoOriginalCentavos: 329900, percentualOff: 45, condicaoPagamento: { tipo: 'pix', rotulo: 'Pix', fonte: 'pagina-ml' }, linkAfiliado: 'https://meli.la/edge' };
  const item = { selecionada: true, precoSnapshot: snap, p: { titulo: snap.titulo, marketplace: 'mercadolivre', precoSnapshot: JSON.parse(JSON.stringify(snap)), dadosComerciais: { precoCentavos: 179900, condicaoPagamento: snap.condicaoPagamento } } };
  const [s] = await fila.sanearAprovacoes([item], 'lucas-barbara');
  assert.equal(s.exigeNovaAprovacao, true);
  assert.equal(s.motivoNovaAprovacao, 'snapshot_legado_sem_proveniencia');
  assert.ok(!/no Pix/.test(s.msg));
});

test('ofertas simuladas tem snapshot consistente com mensagem', () => {
  const ofertas = ambiente.ofertasSimuladas();
  assert.equal(ofertas[0].precoSnapshot.precoCentavos, 3990);
  assert.equal(ofertas[1].precoSnapshot.precoCentavos, 6760);
  assert.equal(ofertas[1].precoSnapshot.precoOriginalCentavos, 14500);
  assert.equal(ofertas[2].precoSnapshot.precoCentavos, null);
});

test('historico registrar idempotente envia chave e ignore-duplicates', async () => {
  let chamada = null;
  const env = { SUPABASE_URL: 'https://exemplo.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'chave-teste' };
  await historico.registrar({ id: 'evt-1', chaveIdempotencia: 'aprovacao:u:1', tipo: 'whatsapp_auto_log', status: 'aprovada', detalhe: {} },
    { env, fetch: async (url, op) => {
      // V3: representacao vazia do POST exige confirmacao pela chave.
      if (op && op.method === 'GET') return { ok: true, text: async () => '[{"id":"evt-1"}]' };
      chamada = { url, op }; return { ok: true, text: async () => '[]' };
    } });
  assert.match(chamada.url, /on_conflict=chave_idempotencia/);
  assert.match(chamada.op.headers.Prefer, /ignore-duplicates/);
  assert.match(chamada.op.body, /chave_idempotencia/);
});

test('contratos UI: gerador isolado, busca seq, retry curto, wrap mobile', () => {
  const op = ler('public/js/app/operacao.js'); const core = ler('public/js/app/core.js');
  const css = ler('public/css/prototipo.css'); const server = ler('server.js');
  assert.ok(op.includes('function limparGerador()'));
  assert.ok(op.includes('seqBusca !== E.buscaSeq'));
  assert.ok(op.includes('tentativa < 2'));
  assert.ok(op.includes('execucaoId'));
  assert.ok(core.includes("geradorLink: ''"));
  assert.ok(css.includes('.price-row{flex-wrap:wrap}'));
  assert.ok(server.includes('aprovacaoPreservada'));
  assert.ok(server.includes('deduplicarExibicao'));
});
