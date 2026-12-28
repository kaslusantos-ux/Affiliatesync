'use strict';
/* Latencia da simulacao Shopee/ML (homologacao): cache curto e dedupe
   em voo somente simulacao+HOMOLOGACAO=1, timeout que pula o item sem
   travar o lote, paralelismo com payload identico ao aprovado e
   titularidade continua barrando (sem relaxar identidade/preco).
   Nenhum disparo, nenhuma API real: verificadores sao dublês locais. */
process.env.REGISTRO_OPERACIONAL_ARQUIVO = require('node:path').join(
  require('node:os').tmpdir(),
  'affiliatesync-latencia-' + process.pid + '-' +
    Math.random().toString(36).slice(2) + '.json');
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
delete process.env.BLOQUEIO_GLOBAL_DISPAROS;

const test = require('node:test');
const assert = require('node:assert/strict');
const motor = require('../precoMotor');
const ambiente = require('../ambienteHomologacao');
const envioSeguro = require('../envioSeguro');
const { criarVerificadorOperacional, _limparCacheSimulacao } =
  require('../verificarOperacional');

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

function ofertaShopee(extra) {
  const base = {
    _usuario: 'lucas-barbara', marketplace: 'shopee',
    itemId: '111', shopId: '222', titulo: 'Fone P9 Latencia',
    preco: 24.87, linkAfiliado: 'https://s.shopee.com.br/p9lat'
  };
  const oferta = Object.assign({}, base, extra || {});
  oferta.precoSnapshot = motor.normalizarOferta(oferta);
  oferta.mensagemAprovada = motor.montarMensagem(oferta.precoSnapshot);
  oferta.aprovacaoId = 'apr_latencia_shopee';
  oferta.__simulacaoHomologacao = true;
  return oferta;
}
function respostaShopeeOk() {
  return { ok: true, codigo: 'confirmado', evidenciaAtual: {
    itemId: '111', shopId: '222', productName: 'Fone P9 Latencia',
    priceMin: 24.87, priceMax: 24.87, price: 24.87 } };
}
function ofertaMl(extra) {
  const base = {
    _usuario: 'lucas-barbara', marketplace: 'mercadolivre',
    itemId: 'MLB1', titulo: 'Fone Rosa Latencia', preco: 44.4,
    precoAntigo: 49.9, fonteDe: 'hub-ml-card',
    linkAfiliado: 'https://meli.la/latencia'
  };
  const oferta = Object.assign({}, base, extra || {});
  oferta.precoSnapshot = motor.normalizarOferta(oferta);
  oferta.mensagemAprovada = motor.montarMensagem(oferta.precoSnapshot);
  oferta.aprovacaoId = 'apr_latencia_ml';
  oferta.__simulacaoHomologacao = true;
  return oferta;
}

test('Shopee: cache curto so na simulacao em homologacao', async () => {
  _limparCacheSimulacao();
  let chamadas = 0;
  const logs = [];
  const verificar = criarVerificadorOperacional({
    env: { HOMOLOGACAO: '1' },
    registrar: (l) => logs.push(l),
    verificarShopee: async () => { chamadas++; return respostaShopeeOk(); },
    reconfirmarMl: async () => { throw new Error('nao deveria chamar ML'); }
  });
  const oferta = ofertaShopee();
  const r1 = await verificar(oferta);
  assert.equal(r1.ok, true);
  r1.snapshotAtual.precoCentavos = 1; // mutacao nao contamina o cache
  const r2 = await verificar(oferta);
  assert.equal(r2.ok, true);
  assert.equal(r2.snapshotAtual.precoCentavos, 2487);
  assert.equal(chamadas, 1, 'segunda simulacao reaproveita reconfirmacao');
  assert.ok(logs.some((l) => /cache=hit/.test(l) && /duracaoMs=\d+/.test(l)));
  // Log sanitizado: sem conta, titulo, link ou preco.
  for (const l of logs) {
    assert.doesNotMatch(l, /lucas|Fone|shopee\.com|24,87|2487/);
  }
  // Preco aprovado diferente = chave diferente = reconsulta.
  const outra = ofertaShopee({ preco: 19.9 });
  outra.aprovacaoId = 'apr_latencia_shopee_2';
  const r3 = await verificar(outra);
  assert.equal(chamadas, 2);
  assert.equal(r3.ok, false, 'preco divergente nao passa pelo cache');
});

test('sem HOMOLOGACAO=1 ou sem flag do servidor: nunca usa cache', async () => {
  _limparCacheSimulacao();
  let chamadas = 0;
  const deps = {
    verificarShopee: async () => { chamadas++; return respostaShopeeOk(); },
    reconfirmarMl: async () => ({})
  };
  // Flag injetada, mas ambiente nao e homologacao (envio real): sem cache.
  const producao = criarVerificadorOperacional(
    Object.assign({ env: {} }, deps));
  await producao(ofertaShopee());
  await producao(ofertaShopee());
  assert.equal(chamadas, 2);
  // Homologacao sem flag de simulacao (caminho real): sem cache.
  const real = criarVerificadorOperacional(
    Object.assign({ env: { HOMOLOGACAO: '1' } }, deps));
  const semFlag = ofertaShopee();
  delete semFlag.__simulacaoHomologacao;
  await real(semFlag);
  await real(semFlag);
  assert.equal(chamadas, 4);
});

test('ML: dedupe em voo + cache; falha nao fica em cache', async () => {
  _limparCacheSimulacao();
  let chamadas = 0;
  const verificar = criarVerificadorOperacional({
    env: { HOMOLOGACAO: '1' }, registrar: () => {},
    verificarShopee: async () => { throw new Error('nao deveria chamar Shopee'); },
    reconfirmarMl: async (oferta) => {
      chamadas++;
      await esperar(40);
      return { __snapshotReconfirmado: oferta.precoSnapshot };
    }
  });
  const oferta = ofertaMl();
  const [a, b] = await Promise.all([verificar(oferta), verificar(oferta)]);
  assert.equal(a.ok, true);
  assert.equal(b.ok, true);
  assert.equal(chamadas, 1, 'concorrentes identicos compartilham a consulta');
  await verificar(oferta);
  assert.equal(chamadas, 1, 'dentro do TTL nao reconsulta');

  _limparCacheSimulacao();
  let tentativas = 0;
  const verificarFalha = criarVerificadorOperacional({
    env: { HOMOLOGACAO: '1' }, registrar: () => {},
    verificarShopee: async () => {
      tentativas++;
      return tentativas === 1
        ? { ok: false, codigo: 'api_indisponivel', motivo: 'fora do ar' }
        : respostaShopeeOk();
    },
    reconfirmarMl: async () => ({})
  });
  assert.equal((await verificarFalha(ofertaShopee())).ok, false);
  assert.equal((await verificarFalha(ofertaShopee())).ok, true);
  assert.equal(tentativas, 2, 'falha nao e cacheada');
});

test('timeout da simulacao pula o item e sucesso tardio alimenta cache', async () => {
  _limparCacheSimulacao();
  let chamadas = 0;
  let liberar;
  const verificar = criarVerificadorOperacional({
    env: { HOMOLOGACAO: '1' }, registrar: () => {},
    timeoutMsSimulacao: 30,
    verificarShopee: () => {
      chamadas++;
      return new Promise((resolve) => {
        liberar = () => resolve(respostaShopeeOk());
      });
    },
    reconfirmarMl: async () => ({})
  });
  const r = await verificar(ofertaShopee());
  assert.equal(r.ok, false);
  assert.equal(r.codigo, 'reconfirmacao_timeout_simulacao');
  // Sem assert de duracao absoluta: timeout de 30ms ja prova que nao
  // trava; relogio sob carga do CI e flaky (precedente b85244a).
  liberar();
  for (let i = 0; i < 50 && chamadas < 1; i++) await esperar(10);
  await esperar(50);
  const r2 = await verificar(ofertaShopee());
  assert.equal(r2.ok, true);
  assert.equal(chamadas, 1, 'sucesso tardio virou cache, sem nova consulta');
});

async function itemAprovado(i, registrarLink) {
  const p = {
    marketplace: 'shopee', itemId: String(1000 + i), shopId: '222',
    titulo: 'Produto Latencia ' + i, preco: 10 + i,
    link: 'https://s.shopee.com.br/lat' + i,
    linkAfiliado: 'https://s.shopee.com.br/lat' + i
  };
  if (registrarLink) {
    await envioSeguro.registrarLinkGeradoServidor({
      link: p.linkAfiliado, usuario: 'lucas-barbara',
      marketplace: 'shopee', itemId: p.itemId, shopId: p.shopId,
      fonte: 'teste-servidor'
    });
  }
  const aprovada = await envioSeguro.registrarAprovacaoServidor(
    Object.assign({}, p, { _usuario: 'lucas-barbara' }), 'lucas-barbara')
    .catch(() => null);
  return { p, aprovada };
}

test('fila: paralelo (teto 3), payload identico ao aprovado', async () => {
  process.env.HOMOLOGACAO = '1';
  try {
    const fila = [];
    const mensagens = [];
    for (let i = 0; i < 6; i++) {
      const { aprovada } = await itemAprovado(i, true);
      assert.ok(aprovada, 'aprovacao registrada do item ' + i);
      mensagens.push(aprovada.mensagemAprovada);
      fila.push(Object.assign({}, aprovada, {
        selecionada: true, estado: 'pendente'
      }));
    }
    let emVoo = 0;
    let maxEmVoo = 0;
    let chamadas = 0;
    const verificar = async (o) => {
      chamadas++;
      emVoo++;
      maxEmVoo = Math.max(maxEmVoo, emVoo);
      await esperar(50);
      emVoo--;
      return { ok: true, snapshotAtual: o.precoSnapshot };
    };
    const inicio = Date.now();
    const r = await ambiente.simularFilaSelecionada(
      'lucas-barbara', fila, verificar, {});
    const duracao = Date.now() - inicio;
    assert.equal(r.simuladas, 6);
    assert.equal(r.puladas, 0);
    assert.equal(chamadas, 6);
    assert.ok(maxEmVoo >= 2 && maxEmVoo <= 3,
      'paralelo com teto 3, max=' + maxEmVoo);
    // paralelismo provado por maxEmVoo; duracao absoluta e flaky sob carga CI
    r.resultados.forEach((res, i) => {
      assert.equal(res.payload.text, mensagens[i],
        'payload byte a byte igual a mensagem aprovada');
    });
  } finally { delete process.env.HOMOLOGACAO; }
});

test('duplicata da mesma aprovacao reconfirma uma vez so', async () => {
  process.env.HOMOLOGACAO = '1';
  try {
    const { aprovada } = await itemAprovado(50, true);
    const fila = [0, 1].map(() => Object.assign({}, aprovada, {
      selecionada: true, estado: 'pendente'
    }));
    let chamadas = 0;
    const r = await ambiente.simularFilaSelecionada(
      'lucas-barbara', fila,
      async (o) => {
        chamadas++;
        return { ok: true, snapshotAtual: o.precoSnapshot };
      }, {});
    assert.equal(r.simuladas, 2);
    assert.equal(chamadas, 1);
    assert.equal(r.resultados[0].payload.text, aprovada.mensagemAprovada);
    assert.equal(r.resultados[1].payload.text, aprovada.mensagemAprovada);
  } finally { delete process.env.HOMOLOGACAO; }
});

test('titularidade continua barrando sem pre-checagem duplicada', async () => {
  process.env.HOMOLOGACAO = '1';
  try {
    // Aprovacao registrada exige titularidade; para montar o caso,
    // registra link+aprovacao e depois simula com link trocado por
    // outro curto sem registro (mesmo item/preco/mensagem adaptada
    // nao confere com o registro: deve pular, sem reconfirmar).
    const { aprovada } = await itemAprovado(60, true);
    const adulterada = Object.assign({}, aprovada, {
      selecionada: true, estado: 'pendente',
      link: 'https://s.shopee.com.br/sem-registro',
      linkAfiliado: 'https://s.shopee.com.br/sem-registro'
    });
    let chamadas = 0;
    const r = await ambiente.simularFilaSelecionada(
      'lucas-barbara', [adulterada],
      async (o) => {
        chamadas++;
        return { ok: true, snapshotAtual: o.precoSnapshot };
      }, {});
    assert.equal(r.simuladas, 0);
    assert.equal(r.puladas, 1);
    assert.equal(chamadas, 0, 'sem titularidade/aprovacao valida nao reconfirma');
  } finally { delete process.env.HOMOLOGACAO; }
});
