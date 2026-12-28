'use strict';
// OS-001C: integracao HTTP real (servidor filho), sessoes distintas,
// transporte falso por homologacao/simulacao. Nenhum envio real.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SENHA = 'senha-teste-http';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'affiliatesync-http-'));
const PORTA = 31000 + (process.pid % 2000);
let filho = null;

function cookieSessao(contaId) {
  const payload = Buffer.from(JSON.stringify({
    exp: Date.now() + 3600000, conta: contaId ? { id: contaId } : null
  })).toString('base64url');
  const assinatura = crypto.createHmac('sha256', SENHA).update(payload).digest('base64url');
  return 'affiliatesync_session=' + encodeURIComponent(payload + '.' + assinatura);
}
async function chamar(metodo, rota, contaId, corpo) {
  const r = await fetch('http://127.0.0.1:' + PORTA + rota, {
    method: metodo,
    headers: { 'content-type': 'application/json', cookie: cookieSessao(contaId) },
    body: corpo === undefined ? undefined : JSON.stringify(corpo)
  });
  const texto = await r.text();
  let json = null; try { json = JSON.parse(texto); } catch (e) {}
  return { status: r.status, json, texto };
}

test.before(async () => {
  await require('../registroOperacional').salvarLink({ link: 'https://s.shopee.com.br/relogio-http',
    usuario: 'lucas-barbara', marketplace: 'shopee', itemId: '123456789', shopId: '987654' },
    { arquivo: path.join(tmp, 'registro.json'), env: {} });
  filho = spawn(process.execPath, ['server.js'], {
    cwd: path.join(__dirname, '..'),
    env: Object.assign({}, process.env, {
      PORT: String(PORTA), PANEL_PASSWORD: SENHA, HOMOLOGACAO: '1',
      REGISTRO_OPERACIONAL_ARQUIVO: path.join(tmp, 'registro.json'),
      CONTAS_ARQUIVO: path.join(tmp, 'contas.json'),
      SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: '', BLOQUEIO_GLOBAL_DISPAROS: ''
    }),
    stdio: ['ignore', 'pipe', 'pipe']
  });
  const limite = Date.now() + 20000;
  for (;;) {
    try {
      const r = await chamar('GET', '/api/homologacao/status', 'lucas-barbara');
      if (r.status === 200) break;
    } catch (e) {}
    if (Date.now() > limite) throw new Error('servidor de teste nao subiu');
    await new Promise((r) => setTimeout(r, 250));
  }
});
test.after(() => { if (filho) filho.kill('SIGKILL'); fs.rmSync(tmp, { recursive: true, force: true }); });

const ofertaShopee = {
  titulo: 'Relogio Digital', nome: 'Relogio Digital', marketplace: 'shopee',
  preco: 13.99, priceMin: 13.99, priceMax: 28.99, itemId: '123456789', shopId: '987654',
  link: 'https://s.shopee.com.br/relogio-http', linkAfiliado: 'https://s.shopee.com.br/relogio-http',
  imagem: 'https://exemplo.invalid/foto.jpg'
};

test('HTTP: salvar fila nao aprova; aprovar explicito registra; outra sessao isolada', async () => {
  const item = { p: Object.assign({}, ofertaShopee), oferta: Object.assign({}, ofertaShopee),
    titulo: ofertaShopee.titulo, estado: 'pendente', selecionada: true };
  const salva = await chamar('PUT', '/api/whatsapp-auto/fila', 'lucas-barbara', { fila: [item] });
  assert.equal(salva.status, 200, salva.texto);
  const gravado = JSON.stringify(salva.json);
  assert.ok(!gravado.includes('aprovacaoId'), 'salvar nao pode aprovar: ' + gravado.slice(0, 400));

  const previa = await chamar('POST', '/api/modelos-mensagens/previsualizar-oferta',
    'lucas-barbara', { oferta: ofertaShopee, escolhaModelo: { tipo: 'sem' } });
  assert.equal(previa.status, 200, previa.texto);
  const aprovacao = await chamar('POST', '/api/ofertas/aprovar', 'lucas-barbara',
    { oferta: ofertaShopee, escolhaModelo: { tipo: 'sem' }, previaId: previa.json.previaId });
  assert.equal(aprovacao.status, 200, aprovacao.texto);
  assert.ok(aprovacao.json.oferta.aprovacaoId);
  assert.match(aprovacao.json.oferta.mensagemAprovada, /A partir de \*R\$ 13,99\*/);

  // Sessao distinta nao ve a fila do admin.
  const filaMariana = await chamar('GET', '/api/whatsapp-auto/fila', 'mariana');
  assert.equal(filaMariana.status, 200, filaMariana.texto);
  assert.ok(!JSON.stringify(filaMariana.json).includes('relogio-http'),
    'fila de outra conta vazou');
});

test('HTTP: rotas alternativas desativadas e envio real bloqueado em homologacao', async () => {
  for (const rota of ['/api/meu-whatsapp/teste', '/api/meu-whatsapp/oficial', '/api/meu-whatsapp/lote-multi']) {
    const r = await chamar('POST', rota, 'lucas-barbara', {});
    assert.equal(r.status, 403, rota + ' ' + r.texto);
    assert.equal(r.json.codigo, 'rota_desativada_mvp');
  }
  const real = await chamar('POST', '/api/whatsapp-auto/enviar-manual-preview', 'lucas-barbara',
    { oferta: ofertaShopee, simulacao: false });
  assert.equal(real.status, 403, real.texto);
  assert.equal(real.json.codigo, 'HOMOLOGACAO_ENVIO_REAL_BLOQUEADO');
});

test('HTTP: simulacao sem aprovacao pula; nao aprova sozinha', async () => {
  const item = { p: Object.assign({}, ofertaShopee), oferta: Object.assign({}, ofertaShopee),
    titulo: ofertaShopee.titulo, estado: 'pendente', selecionada: true };
  await chamar('PUT', '/api/whatsapp-auto/fila', 'mariana', { fila: [item] });
  const sim = await chamar('POST', '/api/homologacao/simular-fila', 'mariana', {});
  assert.equal(sim.status, 200, sim.texto);
  assert.equal(sim.json.simuladas, 0, sim.texto);
  assert.ok(sim.json.puladas >= 1, sim.texto);
});
