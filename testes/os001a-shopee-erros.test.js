'use strict';
// OS-001A correcao Shopee (CTO 2026-12-26): erros diferenciados sem
// mascarar configuracao/armazenamento como marketplace indisponivel.
const test = require('node:test');
const assert = require('node:assert/strict');

const amb = require('../ambienteHomologacao');
const shopeeApi = require('../shopeeApi');
const shopeeConta = require('../shopee-conta');

const CHAVE_TESTE = 'a'.repeat(64); // chave ficticia de teste, nao e segredo real

function comAmbiente(vars, fetchFake, fn) {
  const chaves = ['SHOPEE_CREDENCIAIS_CHAVE', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'];
  const antes = Object.fromEntries(chaves.map((k) => [k, process.env[k]]));
  const fetchAntes = global.fetch;
  for (const k of chaves) {
    if (vars[k] === undefined) delete process.env[k]; else process.env[k] = vars[k];
  }
  if (fetchFake) global.fetch = fetchFake;
  return Promise.resolve().then(fn).finally(() => {
    for (const k of chaves) {
      if (antes[k] === undefined) delete process.env[k]; else process.env[k] = antes[k];
    }
    global.fetch = fetchAntes;
  });
}

function respostaJson(status, corpo) {
  return { ok: status >= 200 && status < 300, status, json: async () => corpo, text: async () => JSON.stringify(corpo) };
}

test('classificador separa as seis categorias e loga sem segredo', () => {
  const logs = [];
  const logAntes = console.log;
  console.log = (...a) => logs.push(a.join(' '));
  try {
    assert.equal(amb.classificarErroMarketplace('shopee', { codigo: 'SHOPEE_SEM_CREDENCIAIS' }).codigo, 'sem_credenciais');
    assert.equal(amb.classificarErroMarketplace('shopee', { codigo: 'CREDENCIAIS_INVALIDAS', httpStatus: 401 }).codigo, 'credenciais_invalidas');
    const cfg = amb.classificarErroMarketplace('shopee', { codigo: 'SEM_CHAVE', etapa: 'configuracao' });
    assert.equal(cfg.codigo, 'configuracao_ambiente');
    assert.equal(cfg.httpStatus, 500);
    assert.match(cfg.mensagem, /Não é falha da Shopee/);
    const arm = amb.classificarErroMarketplace('shopee', { codigo: 'ARMAZENAMENTO', etapa: 'armazenamento', httpStatus: 404, codigoTecnico: 'PGRST205' });
    assert.equal(arm.codigo, 'falha_armazenamento');
    assert.equal(arm.httpOriginal, 404);
    assert.equal(arm.codigoTecnico, 'PGRST205');
    assert.equal(amb.classificarErroMarketplace('shopee', { codigo: 'SHOPEE_LINK_INVALIDO', etapa: 'link_curto' }).codigo, 'falha_link_curto');
    assert.equal(amb.classificarErroMarketplace('shopee', { codigo: 'SHOPEE_INDISPONIVEL' }).codigo, 'marketplace_indisponivel');
    amb.classificarErroMarketplace('shopee', { codigo: 'ARMAZENAMENTO', message: 'secret=NAO-PODE-VAZAR cookie=NAO-PODE-VAZAR' });
  } finally { console.log = logAntes; }
  assert.ok(logs.some((l) => /etapa=armazenamento origem=ARMAZENAMENTO http=404 tecnico=PGRST205/.test(l)));
  assert.ok(!logs.join('\n').includes('NAO-PODE-VAZAR'));
});

test('ausencia da chave de criptografia vira configuracao, nao indisponivel', async () => {
  await comAmbiente({}, null, async () => {
    await assert.rejects(() => shopeeConta.salvarCredenciais('lucas-barbara', 'app-teste', 'secret-teste'),
      (e) => e.codigo === 'SEM_CHAVE' && e.etapa === 'configuracao' &&
        amb.classificarErroMarketplace('shopee', e).codigo === 'configuracao_ambiente');
  });
});

test('tabela ausente e falha de permissao viram armazenamento com HTTP/tecnico', async () => {
  for (const [status, code] of [[404, 'PGRST205'], [403, '42501']]) {
    await comAmbiente(
      { SHOPEE_CREDENCIAIS_CHAVE: CHAVE_TESTE, SUPABASE_URL: 'https://homologacao-teste.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'chave-servico-teste' },
      async () => respostaJson(status, { code, message: 'detalhe interno nao expor' }),
      async () => {
        await assert.rejects(() => shopeeConta.salvarCredenciais('lucas-barbara', 'app-teste', 'secret-teste'),
          (e) => e.codigo === 'ARMAZENAMENTO' && e.etapa === 'armazenamento' && e.httpStatus === status &&
            e.codigoTecnico === code && amb.classificarErroMarketplace('shopee', e).codigo === 'falha_armazenamento');
      });
  }
});

test('isolamento entre usuarios e preservacao das credenciais existentes', async () => {
  const registros = new Map();
  const fetchFake = async (url, opcoes = {}) => {
    const login = decodeURIComponent((String(url).match(/login=eq\.([^&]+)/) || [])[1] || '');
    if ((opcoes.method || 'GET') === 'POST') {
      const corpo = JSON.parse(opcoes.body);
      registros.set(corpo.login, corpo);
      return respostaJson(201, [corpo]);
    }
    if ((opcoes.method || 'GET') === 'DELETE') { registros.delete(login); return respostaJson(200, []); }
    return respostaJson(200, registros.has(login) ? [registros.get(login)] : []);
  };
  await comAmbiente(
    { SHOPEE_CREDENCIAIS_CHAVE: CHAVE_TESTE, SUPABASE_URL: 'https://homologacao-teste.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'chave-servico-teste' },
    fetchFake,
    async () => {
      await shopeeConta.salvarCredenciais('lucas-barbara', 'app-a', 'secret-a');
      await shopeeConta.salvarCredenciais('mariana', 'app-b', 'secret-b');
      assert.deepEqual(await shopeeConta.credenciaisDaConta('lucas-barbara'), { appId: 'app-a', secret: 'secret-a' });
      assert.deepEqual(await shopeeConta.credenciaisDaConta('mariana'), { appId: 'app-b', secret: 'secret-b' });
      assert.ok(!JSON.stringify([...registros.values()]).includes('secret-a'));
      // Recadastro de um usuario nao apaga nem altera o outro.
      await shopeeConta.salvarCredenciais('lucas-barbara', 'app-a2', 'secret-a2');
      assert.deepEqual(await shopeeConta.credenciaisDaConta('mariana'), { appId: 'app-b', secret: 'secret-b' });
      assert.deepEqual(await shopeeConta.credenciaisDaConta('lucas-barbara'), { appId: 'app-a2', secret: 'secret-a2' });
    });
});

test('credenciais invalidas: GraphQL com HTTP 200 e assinatura recusada', async () => {
  await comAmbiente({}, async () => respostaJson(200, {
    errors: [{ message: 'Invalid signature', extensions: { code: 'AUTH_ERROR' } }]
  }), async () => {
    await assert.rejects(() => shopeeApi.testarCredenciaisShopee({ appId: 'app-teste', secret: 'secret-teste' }),
      (e) => e.codigo === 'CREDENCIAIS_INVALIDAS' && e.etapa === 'autenticacao' && e.httpStatus === 200 &&
        e.codigoTecnico === 'AUTH_ERROR' && amb.classificarErroMarketplace('shopee', e).codigo === 'credenciais_invalidas');
  });
});

test('GraphQL nao-auth na busca vira indisponivel; no link curto vira falha_link_curto', async () => {
  let chamada = 0;
  await comAmbiente({}, async () => {
    chamada += 1;
    if (chamada === 1) return respostaJson(200, { data: { productOfferV2: { nodes: [{ offerLink: 'https://shopee.com.br/produto-teste' }] } } });
    return respostaJson(200, { errors: [{ message: 'Internal error', extensions: { code: 'INTERNAL' } }] });
  }, async () => {
    await assert.rejects(() => shopeeApi.testarCredenciaisShopee({ appId: 'app-teste', secret: 'secret-teste' }),
      (e) => e.codigo === 'SHOPEE_LINK_INVALIDO' && e.etapa === 'link_curto' &&
        amb.classificarErroMarketplace('shopee', e).codigo === 'falha_link_curto');
  });

  await comAmbiente({}, async () => respostaJson(500, {
    errors: [{ message: 'Internal error', extensions: { code: 'INTERNAL' } }]
  }), async () => {
    await assert.rejects(() => shopeeApi.testarCredenciaisShopee({ appId: 'app-teste', secret: 'secret-teste' }),
      (e) => e.codigo === 'SHOPEE_INDISPONIVEL' && e.httpStatus === 500 &&
        amb.classificarErroMarketplace('shopee', e).codigo === 'marketplace_indisponivel');
  });
});

test('shortLink ausente na resposta vira falha_link_curto sem dados brutos', async () => {
  let chamada = 0;
  await comAmbiente({}, async () => {
    chamada += 1;
    if (chamada === 1) return respostaJson(200, { data: { productOfferV2: { nodes: [{ offerLink: 'https://shopee.com.br/produto-teste' }] } } });
    return respostaJson(200, { data: { generateShortLink: { longLink: 'https://shopee.com.br/produto-teste' } } });
  }, async () => {
    await assert.rejects(() => shopeeApi.testarCredenciaisShopee({ appId: 'app-teste', secret: 'secret-teste' }),
      (e) => e.codigo === 'SHOPEE_LINK_INVALIDO' && e.etapa === 'link_curto' && e.dados === undefined);
  });
});

test('timeout e rede viram marketplace_indisponivel', async () => {
  await comAmbiente({}, async () => { const e = new Error('The operation timed out'); e.name = 'TimeoutError'; throw e; }, async () => {
    await assert.rejects(() => shopeeApi.testarCredenciaisShopee({ appId: 'app-teste', secret: 'secret-teste' }),
      (e) => e.codigo === 'SHOPEE_INDISPONIVEL' && amb.classificarErroMarketplace('shopee', e).codigo === 'marketplace_indisponivel');
  });
});

test('teste de credenciais valido continua passando', async () => {
  let chamada = 0;
  await comAmbiente({}, async () => {
    chamada += 1;
    if (chamada === 1) return respostaJson(200, { data: { productOfferV2: { nodes: [{ offerLink: 'https://shopee.com.br/produto-teste' }] } } });
    return respostaJson(200, { data: { generateShortLink: { shortLink: 'https://s.shopee.com.br/teste', longLink: 'https://shopee.com.br/produto-teste' } } });
  }, async () => {
    assert.deepEqual(await shopeeApi.testarCredenciaisShopee({ appId: 'app-teste', secret: 'secret-teste' }), { ok: true });
  });
});
