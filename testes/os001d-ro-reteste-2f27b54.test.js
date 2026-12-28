'use strict';
const test = require('node:test'); const assert = require('node:assert/strict');
const fs = require('node:fs'); const path = require('node:path');
const historico = require('../supabaseHistorico');
const ml = require('../mercadolivreApi');
const raiz = path.join(__dirname, '..');
const ler = (f) => fs.readFileSync(path.join(raiz, f), 'utf8');

test('historico: duplicata forte 3s e antiga 15:40/15:41 somem so da exibicao', () => {
  const eventos = [
    { em: '2026-12-27T16:00:00.000Z', tipo: 'simulacao', status: 'simulada',
      titulo: 'Fone Shopee', usuario: 'lucas-barbara', aprovacaoId: 's1',
      eventoId: 'uuid-a', chaveEvento: 'simulacao:u:exec-a:s1:simulada:' },
    { em: '2026-12-27T16:00:03.000Z', tipo: 'simulacao', status: 'simulada',
      titulo: 'Fone Shopee', usuario: 'lucas-barbara', aprovacaoId: 's1',
      eventoId: 'uuid-b', chaveEvento: 'simulacao:u:exec-b:s1:simulada:' },
    { em: '2026-12-27T15:40:00.000Z', tipo: 'simulacao', status: 'simulada',
      titulo: 'Antiga', usuario: 'lucas-barbara', aprovacaoId: 's2',
      eventoId: 'uuid-c' },
    { em: '2026-12-27T15:41:00.000Z', tipo: 'simulacao', status: 'simulada',
      titulo: 'Antiga - R$ 39,90', usuario: 'lucas-barbara',
      aprovacaoId: 's2', eventoId: 'uuid-d' },
    // execucao legitima posterior continua visivel
    { em: '2026-12-27T16:05:00.000Z', tipo: 'simulacao', status: 'simulada',
      titulo: 'Fone Shopee', usuario: 'lucas-barbara', aprovacaoId: 's1',
      eventoId: 'uuid-e', chaveEvento: 'simulacao:u:exec-e:s1:simulada:' }
  ];
  const saida = historico.deduplicarExibicao(eventos);
  assert.equal(saida.length, 3);
  assert.equal(eventos.length, 5, 'auditoria original preservada');
});

test('toast/notificacao duplicados e simulacao individual com payload visivel', () => {
  const core = ler('public/js/app/core.js');
  assert.ok(core.includes('ultimoToast'));
  assert.ok(core.includes('ultimaNotificacao'));
  const op = ler('public/js/app/operacao.js');
  assert.ok(op.includes("A.ir('laboratorio');\n    E.labStatus = 'Simulando a oferta individual"));
  assert.ok(!op.includes('A.toast(E.labStatus);')); // toast unico inline apos reteste eac3fa2
  assert.ok(ler('public/index.html').includes('os001d-integral-25'));
});

test('simulacao lote: pre-autorizacao paralela com cache da execucao', () => {
  const amb = ler('ambienteHomologacao.js');
  assert.ok(amb.includes('concorrenciaPedida'));
  assert.ok(amb.includes('cachePreparacao'));
  assert.ok(amb.includes('__simulacaoHomologacao = true'));
  const ver = ler('verificarOperacional.js');
  assert.ok(ver.includes('cacheReconfirmacaoSimulacao'));
  assert.ok(ver.includes('__simulacaoHomologacao === true'));
});

test('link ML exato: primeiro sucesso vence sem esperar fonte travada', async () => {
  if (ml.__limparCacheMlParaTeste) ml.__limparCacheMlParaTeste();
  const destino = 'https://www.mercadolivre.com.br/p/MLB29736240' +
    '?pdp_filters=item_id:MLB5523722395';
  const fakeFetch = async (url, init) => {
    const u = String(url);
    if (u.includes('meli.la/gerado2')) {
      return { ok: false, status: 301,
        headers: { get: (h) => h.toLowerCase() === 'location' ? destino : null },
        text: async () => '' };
    }
    if (u.includes('meli.la')) {
      return { ok: false, status: 301,
        headers: { get: (h) => h.toLowerCase() === 'location' ? destino : null },
        text: async () => '' };
    }
    // pagina/api travadas ate o timeout do fetch (abort)
    return new Promise((resolve, reject) => {
      const sinal = init && init.signal;
      if (sinal) sinal.addEventListener('abort', () => {
        const e = new Error('abort'); e.name = 'AbortError'; reject(e);
      });
    });
  };
  const inicio = Date.now();
  const r = await ml.produtoPorLinkMl('https://meli.la/2KyBSeH', {
    usuario: 'lucas-barbara', oauthUsuario: 'lucas-barbara',
    etiqueta: 'etiqueta-teste', cookie: 'ssid=teste; _csrf=teste',
    fetch: fakeFetch,
    oauthServico: { buscarItemExato: async () => ({
      id: 'MLB5523722395', itemId: 'MLB5523722395',
      catalogoId: 'MLB29736240', titulo: 'Moto G34 5G',
      nome: 'Moto G34 5G', preco: 1163.03, precoOriginal: 2099,
      fonte: 'oauth-ml-catalogo-oferta-exata',
      fonteDe: 'oauth-ml-catalogo-oferta-exata' }) },
    buscarHub: async () => ({ produtos: [] }),
    criarLinksAfiliados: async (alvos) => ({ [alvos[0]]: 'https://meli.la/gerado2' })
  });
  assert.ok(Date.now() - inicio < 5000, 'nao esperou fonte travada');
  const p = r.produto || r.produtos[0];
  assert.equal(p.itemId, 'MLB5523722395');
  assert.equal(p.preco, 1163.03);
});
