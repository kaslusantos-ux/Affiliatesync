'use strict';
const test = require('node:test'); const assert = require('node:assert/strict');
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const fila = require('../filaUsuario');
const registro = require('../registroOperacional');
const historico = require('../supabaseHistorico');
const garimpo = require('../garimpoPlataformas');
const ml = require('../mercadolivreApi');
const raiz = path.join(__dirname, '..');
const ler = (f) => fs.readFileSync(path.join(raiz, f), 'utf8');

function kitPotes() {
  return garimpo.norm({
    titulo: 'Kit Potes Hermeticos', nome: 'Kit Potes Hermeticos',
    preco: 31.99, precoAntigo: 55.90, fontePreco: 'hub-ml-card',
    fonteDe: 'hub-ml-card', itemId: 'MLB5523722395',
    catalogoId: 'MLB29736240', imagem: 'https://img.example/p.jpg',
    link: 'https://meli.la/kitpotes', linkAfiliado: 'https://meli.la/kitpotes',
    marketplace: 'mercadolivre'
  }, 'mercadolivre');
}

test('ML novo com De nasce com proveniencia e nao cai no saneamento legado', async () => {
  const p = kitPotes();
  assert.ok(p.consultadoEm, 'consultadoEm carimbado na leitura do garimpo');
  assert.equal(p.precoSnapshot.fonte, 'hub-ml-card');
  assert.ok(p.precoSnapshot.consultadoEm);
  assert.equal(p.precoSnapshot.precoOriginalCentavos, 5590);
  const item = { selecionada: true, p };
  const [s] = await fila.sanearAprovacoes([item], 'lucas-barbara', { env: {} });
  assert.notEqual(s.exigeNovaAprovacao, true);
  assert.ok(!/sem origem/.test(String(s.motivo || '')));
});

test('aprovacao ML novo persiste apos salvar/carregar (resumo 1 aprovada)', async () => {
  const arquivo = path.join(os.tmpdir(), 'registro-ro-52e-' + Date.now() + '.json');
  const p = kitPotes();
  const snap = p.precoSnapshot;
  const mensagem = p.mensagemPronta || p.mensagemPreview;
  assert.ok(/De R\$ 55,90/.test(mensagem));
  await registro.salvarAprovacao({ id: 'apr_kit_potes', usuario: 'lucas-barbara',
    marketplace: 'mercadolivre', itemId: snap.itemId || p.itemId, snapshot: snap,
    mensagem, aprovadoEm: new Date().toISOString() }, { arquivo, env: {} });
  const item = { selecionada: true, etapaOferta: 'aprovada',
    aprovacaoId: 'apr_kit_potes', precoSnapshot: JSON.parse(JSON.stringify(snap)),
    mensagemAprovada: mensagem,
    p: Object.assign({}, p, { precoSnapshot: JSON.parse(JSON.stringify(snap)),
      mensagemAprovada: mensagem }) };
  const [s] = await fila.sanearAprovacoes([item], 'lucas-barbara', { arquivo, env: {} });
  assert.notEqual(s.exigeNovaAprovacao, true);
  assert.equal(s.mensagemAprovada, mensagem);
  assert.equal(fila.resumoFila([s]).aprovadas, 1);
  assert.equal(fila.resumoFila([s]).precisamNovaAprovacao, 0);
  fs.rmSync(arquivo, { force: true });
});

test('historico exibicao: aliases, com/sem chave, aprovada x simulada, execucoes distintas', () => {
  const t = '2026-12-27T15:37:00.000Z';
  const eventos = [
    { em: t, tipo: 'aprovacao', status: 'aprovada', titulo: 'Kit Potes',
      usuario: 'lucas-barbara', aprovacaoId: 'a1', chaveEvento: 'aprovacao:lucas-barbara:a1' },
    // mesma aprovacao, copia legada sem chave, minutos depois
    { em: '2026-12-27T15:41:00.000Z', tipo: 'aprovacao', status: 'aprovada',
      titulo: 'Kit Potes', usuario: 'lucas-barbara', aprovacaoId: 'a1' },
    // simulada do mesmo item e evento legitimo distinto
    { em: t, tipo: 'simulacao', status: 'simulada', titulo: 'Kit Potes',
      usuario: 'lucas-barbara', aprovacaoId: 'a1', chaveEvento: 'simulacao:exec1' },
    // segunda simulacao legitima, fora da janela de duplicidade
    { em: '2026-12-27T15:42:30.000Z', tipo: 'simulacao', status: 'simulada', titulo: 'Kit Potes',
      usuario: 'lucas-barbara', aprovacaoId: 'a1', chaveEvento: 'simulacao:exec2' },
    // duplicata so no local, sem chave, 30s depois da simulacao exec1
    { em: '2026-12-27T15:37:30.000Z', tipo: 'simulacao', status: 'simulada',
      titulo: 'Kit Potes', usuario: 'lucas-barbara', aprovacaoId: 'a1' },
    // alias UUID x chave semantica do mesmo evento
    { em: t, status: 'enviada', titulo: 'Outro', usuario: 'lucas-barbara',
      eventoId: 'uuid-1', chaveEvento: 'envio:1' },
    { em: t, status: 'enviada', titulo: 'Outro', usuario: 'lucas-barbara',
      id: 'uuid-1' }
  ];
  const saida = historico.deduplicarExibicao(eventos);
  assert.equal(saida.length, 4);
  assert.equal(saida.filter((e) => e.status === 'aprovada').length, 1);
  assert.equal(saida.filter((e) => e.status === 'simulada').length, 2);
  assert.ok(ler('server.js').includes('deduplicarExibicao'));
});

test('mobile card: preco/meta na coluna larga e cache novo', () => {
  const css = ler('public/css/prototipo.css');
  assert.ok(css.includes('.product h3,.product .price-row,.product .meta{grid-column:2'));
  assert.ok(ler('public/index.html').includes('os001d-integral-30'));
});

test('link ML exato usa OAuth exato ligado ao caminho central', async () => {
  if (ml.__limparCacheMlParaTeste) ml.__limparCacheMlParaTeste();
  const destino = 'https://www.mercadolivre.com.br/p/MLB29736240' +
    '?pdp_filters=item_id:MLB5523722395';
  const fakeFetch = async (url) => {
    const u = String(url);
    if (u.includes('meli.la')) {
      return { ok: false, status: 301,
        headers: { get: (h) => h.toLowerCase() === 'location' ? destino : null },
        text: async () => '' };
    }
    return { ok: false, status: 403, headers: { get: () => null },
      json: async () => ({}), text: async () => '' };
  };
  let oauthChamado = false;
  const oauthServico = { buscarItemExato: async (usuario, itemId, op) => {
    oauthChamado = true;
    assert.equal(itemId, 'MLB5523722395');
    assert.equal(op.catalogoId, 'MLB29736240');
    return { id: itemId, itemId, catalogoId: op.catalogoId,
      titulo: 'Moto G34 5G', nome: 'Moto G34 5G', preco: 1163.03,
      precoOriginal: 2099, fonte: 'oauth-ml-catalogo-oferta-exata',
      fonteDe: 'oauth-ml-catalogo-oferta-exata',
      imagem: 'https://img.example/m.jpg' };
  } };
  const r = await ml.produtoPorLinkMl('https://meli.la/2KyBSeH', {
    usuario: 'lucas-barbara', oauthUsuario: 'lucas-barbara',
    etiqueta: 'etiqueta-teste', cookie: 'session=teste',
    fetch: fakeFetch, oauthServico,
    buscarHub: async () => ({ produtos: [] }),
    criarLinksAfiliados: async (alvos) => ({ [alvos[0]]: 'https://meli.la/gerado1' })
  });
  assert.equal(oauthChamado, true);
  const p = r.produto || r.produtos[0];
  assert.equal(p.itemId, 'MLB5523722395');
  assert.equal(p.preco, 1163.03);
  assert.equal(p.fontePreco, 'oauth-ml-catalogo-oferta-exata');
});
