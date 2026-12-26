'use strict';

// Regressão ERR_HTTP_HEADERS_SENT em POST /api/whatsapp-auto/teste-preview
// (server.js): a rota respondia e depois tentava responder de novo no catch,
// derrubando o servidor na simulação. Este teste executa o handler real
// extraído do server.js com dependências simuladas (sem enviar nada) e um
// `res` que imita o Express: responder após headersSent lança
// ERR_HTTP_HEADERS_SENT.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const codigoServidor = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const inicio = codigoServidor.indexOf("app.post('/api/whatsapp-auto/teste-preview'");
const fim = codigoServidor.indexOf("\napp.post('/api/whatsapp-auto/pausar'", inicio);
assert.ok(inicio >= 0 && fim > inicio, 'rota teste-preview não encontrada em server.js');
const codigoRota = codigoServidor.slice(inicio, fim);

function criarCenario(opcoes = {}) {
  const chamadas = { enviarLote: [], erros: [], handler: null };
  const whatsappAuto = {
    status: () => ({ conectado: opcoes.conectado === true, grupoNome: 'AffiliateSync_TESTE', grupoJid: '123@g.us' }),
    destinoTesteValido: () => opcoes.destinoValido !== false,
    listarGrupos: async () => [],
    enviarLote: async (_ofertas, args) => {
      chamadas.enviarLote.push(args);
      if (opcoes.erroEnviar) throw new Error(opcoes.erroEnviar);
      return { ok: true, simulacao: args.simulacao, enviados: 0, destinoJid: args.destinoJid || '123@g.us', grupoNome: 'AffiliateSync_TESTE' };
    },
    normalizarNomeGrupo: (nome) => String(nome || '').trim(),
  };
  const app = {
    post: (rota, _middleware, handler) => {
      assert.equal(rota, '/api/whatsapp-auto/teste-preview');
      chamadas.handler = handler;
    },
  };
  const registrarErro = (contexto, erro) => chamadas.erros.push([contexto, erro.message]);
  const verificarOferta = async () => true;
  const exigirAdmin = (_req, _res, next) => next();
  const loginAtual = (req) => (req.conta && req.conta.login) || 'lucas-barbara';
  const destinoDoCorpo = (corpo) => {
    const pedido = corpo && (corpo.destinoJid || corpo.grupoJid);
    return pedido ? String(pedido) : null;
  };
  new Function('app', 'exigirAdmin', 'whatsappAuto', 'verificarOferta', 'registrarErro', 'loginAtual', 'destinoDoCorpo', codigoRota)(
    app, exigirAdmin, whatsappAuto, verificarOferta, registrarErro, loginAtual, destinoDoCorpo
  );
  assert.equal(typeof chamadas.handler, 'function');
  return chamadas;
}

function criarResposta() {
  return {
    headersSent: false,
    statusCode: 200,
    corpo: null,
    respostas: 0,
    status(codigo) {
      this.statusCode = codigo;
      return this;
    },
    json(corpo) {
      if (this.headersSent) {
        const erro = new Error('Cannot set headers after they are sent to the client');
        erro.code = 'ERR_HTTP_HEADERS_SENT';
        throw erro;
      }
      this.headersSent = true;
      this.corpo = corpo;
      this.respostas += 1;
      return this;
    },
  };
}

const ofertaValida = {
  plataforma: 'shopee',
  titulo: 'Cabo Lightning',
  preco: 'R$ 10,00',
  loja: 'Shopee', link: 'https://shopee.com.br/item-de-teste', linkAfiliado: 'https://shopee.com.br/item-de-teste',
};

async function executar(opcoes, corpo) {
  const chamadas = criarCenario(opcoes);
  const res = criarResposta();
  await chamadas.handler({ body: corpo }, res);
  return { chamadas, res };
}

test('simulação responde uma única vez, sem ERR_HTTP_HEADERS_SENT', async () => {
  const { chamadas, res } = await executar(
    { conectado: false },
    { oferta: ofertaValida, simulacao: true }
  );
  assert.equal(res.respostas, 1);
  assert.equal(res.statusCode, 200);
  assert.equal(res.corpo.ok, true);
  assert.equal(res.corpo.textoPuro, true);
  assert.equal(res.corpo.grupoNome, 'AffiliateSync_TESTE');
  assert.equal(chamadas.enviarLote.length, 1);
  assert.equal(chamadas.enviarLote[0].simulacao, true);
  assert.equal(chamadas.erros.length, 0);
});

test('validação de oferta inválida responde 400 uma única vez e não envia', async () => {
  const { chamadas, res } = await executar({}, { oferta: {}, simulacao: true });
  assert.equal(res.respostas, 1);
  assert.equal(res.statusCode, 400);
  assert.equal(chamadas.enviarLote.length, 0);
});

test('validação de plataforma responde 400 uma única vez e não envia', async () => {
  const { chamadas, res } = await executar(
    {},
    { oferta: { ...ofertaValida, plataforma: 'mercadolivre', loja: 'Mercado Livre', link: 'https://mercadolivre.com.br/item-de-teste', linkAfiliado: 'https://mercadolivre.com.br/item-de-teste' }, simulacao: true }
  );
  assert.equal(res.respostas, 1);
  assert.equal(res.statusCode, 400);
  assert.equal(chamadas.enviarLote.length, 0);
});

test('sem simulação e desconectado responde 409 uma única vez e não envia', async () => {
  const { chamadas, res } = await executar(
    { conectado: false },
    { oferta: ofertaValida, simulacao: false }
  );
  assert.equal(res.respostas, 1);
  assert.equal(res.statusCode, 409);
  assert.equal(chamadas.enviarLote.length, 0);
});

test('destino de teste inválido responde 409 uma única vez e não envia', async () => {
  const { chamadas, res } = await executar(
    { destinoValido: false },
    { oferta: ofertaValida, simulacao: true }
  );
  assert.equal(res.respostas, 1);
  assert.equal(res.statusCode, 409);
  assert.equal(chamadas.enviarLote.length, 0);
});

test('erro na simulação responde 400 uma única vez com a mensagem original', async () => {
  const { chamadas, res } = await executar(
    { erroEnviar: 'falha simulada ao simular' },
    { oferta: ofertaValida, simulacao: true }
  );
  assert.equal(res.respostas, 1);
  assert.equal(res.statusCode, 400);
  assert.equal(res.corpo.erro, 'falha simulada ao simular');
  assert.equal(chamadas.erros.length, 1);
});

test('toda resposta da rota é precedida de return e não há relançamento fora de escopo', () => {
  assert.doesNotMatch(codigoRota, /try\s*\{\s*throw e;\s*\}/);
  for (const ocorrencia of codigoRota.matchAll(/(return\s+)?res\.(?:status|json)\b/g)) {
    assert.ok(ocorrencia[1], `resposta sem return: ...${codigoRota.slice(Math.max(0, ocorrencia.index - 30), ocorrencia.index + 20)}`);
  }
});
