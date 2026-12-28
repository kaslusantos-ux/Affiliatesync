'use strict';
const { evidenciaTeste } = require('./evidencia-teste'); // CTO-02
// OS-001D: Modelos de Mensagens + interface (temas/tipografia).
// CRUD isolado por conta, informacao comercial protegida, modelo
// congelado no snapshot aprovado e rotas HTTP reais com sessoes
// distintas. Nenhum disparo real.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

const modelos = require('../modelosMensagens');
const motor = require('../precoMotor');
const envioSeguro = require('../envioSeguro');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'affiliatesync-os001d-'));
const opcoes = { arquivo: path.join(tmp, 'modelos.json'), env: {} };
const opcoesRegistro = { arquivo: path.join(tmp, 'registro.json'), env: {} };

test('CRUD isolado por conta, padrao unico, duplicar e excluir promove padrao', async () => {
  const a = await modelos.criar('lucas-barbara', { nome: 'Padrao Babi', cabecalho: 'Oferta do dia' }, opcoes);
  assert.equal(a.padrao, true, 'primeiro modelo vira padrao');
  const b = await modelos.criar('lucas-barbara', { nome: 'Fim de semana', padrao: true }, opcoes);
  const lista = await modelos.listar('lucas-barbara', opcoes);
  assert.equal(lista.filter((m) => m.padrao).length, 1);
  assert.equal(lista.find((m) => m.padrao).id, b.id);
  assert.equal((await modelos.listar('mariana', opcoes)).length, 0, 'outra conta nao ve');
  assert.equal(await modelos.buscar('mariana', a.id, opcoes), null);
  await assert.rejects(() => modelos.atualizar('mariana', a.id, { nome: 'Invasao' }, opcoes),
    /nao encontrado/);
  const copia = await modelos.duplicar('lucas-barbara', a.id, opcoes);
  assert.match(copia.nome, /copia/);
  assert.equal(copia.padrao, false);
  const editado = await modelos.atualizar('lucas-barbara', copia.id, { rodape: 'Corre', versaoEsperada: copia.versao }, opcoes);
  assert.equal(editado.versao, copia.versao + 1);
  await modelos.excluir('lucas-barbara', b.id, opcoes);
  const restantes = await modelos.listar('lucas-barbara', opcoes);
  assert.equal(restantes.filter((m) => m.padrao).length, 1, 'excluir padrao promove outro');
});

test('modelo nao carrega preco, percentual nem link fora do convite', async () => {
  await assert.rejects(() => modelos.criar('lucas-barbara',
    { nome: 'X', cabecalho: 'So R$ 10,00 hoje' }, opcoes), /motor de precos/);
  await assert.rejects(() => modelos.criar('lucas-barbara',
    { nome: 'X', rodape: '50% OFF garantido' }, opcoes), /motor de precos/);
  await assert.rejects(() => modelos.criar('lucas-barbara',
    { nome: 'X', cabecalho: 'Veja https://exemplo.com' }, opcoes), /convite/);
  await assert.rejects(() => modelos.criar('lucas-barbara',
    { nome: 'X', conviteAtivo: true, conviteLinks: ['http://inseguro.example'] }, opcoes), /https/);
});

test('mensagem com modelo: comercial do motor, convite diferenciado, urgencia editavel', () => {
  const snap = motor.normalizarOferta({
    titulo: 'Fone Bluetooth', preco: 67.6, precoAntigo: 145, fonteDe: 'hub-ml-card', itemId: 'MLB123456',
    marketplace: 'mercadolivre', linkAfiliado: 'https://meli.la/fone',
    modeloMensagem: {
      id: 'mod_1', nome: 'Babi', versao: 2, cabecalho: 'Oferta do dia',
      rodape: 'Aproveite', urgencia: 'Corre que acaba!',
      conviteAtivo: true, conviteTexto: 'Entre no grupo',
      conviteLinks: ['https://chat.whatsapp.com/abc']
    }
  });
  const msg = motor.montarMensagem(snap);
  assert.equal(msg, [
    'Oferta do dia', '*Fone Bluetooth*', '~De R$ 145,00~',
    'Por *R$ 67,60* (53% OFF)', 'https://meli.la/fone', 'Aproveite',
    '_Corre que acaba!_', 'Entre no grupo\nhttps://chat.whatsapp.com/abc'
  ].join('\n\n'));
  assert.equal(msg.split('https://meli.la/fone').length - 1, 1,
    'convite nunca repete o link de afiliado');
});

test('sem modelo, formato aprovado permanece identico', () => {
  const msg = motor.montarMensagem(motor.normalizarOferta({
    titulo: 'Fone', preco: 67.6, linkAfiliado: 'https://meli.la/fone'
  }));
  assert.equal(msg, '*Fone*\n\nPor *R$ 67,60*\n\nhttps://meli.la/fone\n\n' +
    '_Esta oferta pode acabar a qualquer momento!_');
});

test('alterar modelo depois nao reescreve oferta aprovada', async () => {
  const modelo = await modelos.criar('rafael',
    { nome: 'Rafa', cabecalho: 'Cabecalho original' }, opcoes);
  await require('../registroOperacional').salvarLink({ link: 'https://meli.la/rafa',
    usuario: 'rafael', marketplace: 'mercadolivre', itemId: 'MLB123456',
    ...evidenciaTeste('https://meli.la/rafa', 'rafael', 'MLB123456') }, opcoesRegistro);
  const aprovada = await envioSeguro.registrarAprovacaoServidor({
    titulo: 'Fone', preco: 50, marketplace: 'mercadolivre', itemId: 'MLB123456',
    linkAfiliado: 'https://meli.la/rafa',
    modeloMensagem: modelos.snapshotModelo(modelo)
  }, 'rafael', opcoesRegistro);
  assert.match(aprovada.mensagemAprovada, /Cabecalho original/);
  await modelos.atualizar('rafael', modelo.id, { cabecalho: 'Cabecalho novo', versaoEsperada: modelo.versao }, opcoes);
  const validacao = envioSeguro.validarAprovacao(aprovada);
  assert.equal(validacao.ok, true);
  assert.equal(validacao.mensagem, aprovada.mensagemAprovada);
  assert.doesNotMatch(validacao.mensagem, /Cabecalho novo/);
});

test('interface integral: temas, tipografia, modelos e seletor em Lotes', () => {
  const raiz = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(raiz, 'public', 'index.html'), 'utf8');
  const js = ['core', 'operacao', 'configuracoes'].map((n) =>
    fs.readFileSync(path.join(raiz, 'public', 'js', 'app', n + '.js'), 'utf8')).join('\n');
  const css = fs.readFileSync(path.join(raiz, 'public', 'css', 'prototipo.css'), 'utf8');
  assert.match(html, /js\/app\/configuracoes\.js/);
  assert.match(html, /css\/prototipo\.css/);
  for (const tema of ['neon', 'black', 'white']) assert.ok(js.includes("'" + tema + "'"), tema);
  for (const fonte of ['original', 'inter', 'roboto']) assert.ok(js.includes("'" + fonte + "'"), fonte);
  assert.match(js, /Modelos de mensagens/);
  assert.match(js, /Prévia em tempo real/);
  assert.match(js, /Modelo da mensagem/);
  assert.match(css, /data-theme=white]/);
  assert.match(css, /data-font=roboto]/);
  const migracao = fs.readFileSync(path.join(raiz, 'supabase-os001d-modelos-mensagens.sql'), 'utf8');
  assert.match(migracao, /enable row level security/);
  assert.match(migracao, /revoke all on public\.modelos_mensagens from anon/);
  assert.ok(!/drop table/i.test(migracao));
});

// --- HTTP real, sessoes distintas ---
const SENHA = 'senha-teste-os001d';
const PORTA = 33000 + (process.pid % 2000);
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
  const reg = require('../registroOperacional');
  for (const link of ['https://meli.la/http-modelo', 'https://meli.la/http-padrao']) {
    await reg.salvarLink({ link, usuario: 'lucas-barbara', marketplace: 'mercadolivre', itemId: 'MLB123456',
      ...evidenciaTeste(link, 'lucas-barbara', 'MLB123456') },
      { arquivo: path.join(tmp, 'registro-http.json'), env: {} });
  }
  filho = spawn(process.execPath, ['server.js'], {
    cwd: path.join(__dirname, '..'),
    env: Object.assign({}, process.env, {
      PORT: String(PORTA), PANEL_PASSWORD: SENHA, HOMOLOGACAO: '1',
      REGISTRO_OPERACIONAL_ARQUIVO: path.join(tmp, 'registro-http.json'),
      MODELOS_MENSAGENS_ARQUIVO: path.join(tmp, 'modelos-http.json'),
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

test('HTTP: CRUD de modelos isolado e aprovacao com modelo selecionado/padrao', async () => {
  const criado = await chamar('POST', '/api/modelos-mensagens', 'lucas-barbara', {
    nome: 'Babi HTTP', cabecalho: 'Achadinho do dia', urgencia: 'Corre!',
    conviteAtivo: true, conviteTexto: 'Grupo oficial',
    conviteLinks: ['https://chat.whatsapp.com/xyz']
  });
  assert.equal(criado.status, 200, criado.texto);
  const modeloId = criado.json.modelo.id;
  assert.equal(criado.json.modelo.padrao, true);

  const listaMariana = await chamar('GET', '/api/modelos-mensagens', 'mariana');
  assert.equal(listaMariana.json.modelos.length, 0, 'modelo de outra conta vazou');
  const invasao = await chamar('PUT', '/api/modelos-mensagens/' + modeloId, 'mariana',
    { nome: 'Invasao' });
  assert.equal(invasao.status, 404, invasao.texto);

  const oferta = {
    titulo: 'Fone HTTP', marketplace: 'mercadolivre', itemId: 'MLB123456', preco: 67.6,
    linkAfiliado: 'https://meli.la/http-modelo'
  };
  const previa = await chamar('POST', '/api/modelos-mensagens/previsualizar-oferta',
    'lucas-barbara', { oferta, escolhaModelo: { tipo: 'especifico', modeloId } });
  assert.equal(previa.status, 200, previa.texto);
  assert.ok(previa.json.previaId);
  const aprovada = await chamar('POST', '/api/ofertas/aprovar', 'lucas-barbara',
    { oferta, escolhaModelo: { tipo: 'especifico', modeloId }, previaId: previa.json.previaId });
  assert.equal(aprovada.status, 200, aprovada.texto);
  assert.match(aprovada.json.oferta.mensagemAprovada, /Achadinho do dia/);
  assert.match(aprovada.json.oferta.mensagemAprovada, /Grupo oficial/);
  assert.match(aprovada.json.oferta.mensagemAprovada, /_Corre!_\n\nGrupo oficial\nhttps:\/\/chat\.whatsapp\.com\/xyz$/);
  assert.equal(aprovada.json.oferta.precoSnapshot.modeloMensagem.id, modeloId);

  // Escolha padrao explicita resolve no servidor; modelo de outra conta bloqueia.
  const ofertaPadrao = Object.assign({}, oferta, { linkAfiliado: 'https://meli.la/http-padrao' });
  const previaPadrao = await chamar('POST', '/api/modelos-mensagens/previsualizar-oferta',
    'lucas-barbara', { oferta: ofertaPadrao, escolhaModelo: { tipo: 'padrao' } });
  const padrao = await chamar('POST', '/api/ofertas/aprovar', 'lucas-barbara',
    { oferta: ofertaPadrao, escolhaModelo: { tipo: 'padrao' }, previaId: previaPadrao.json.previaId });
  assert.match(padrao.json.oferta.mensagemAprovada, /Achadinho do dia/);
  const alheio = await chamar('POST', '/api/ofertas/aprovar', 'mariana',
    { oferta, escolhaModelo: { tipo: 'especifico', modeloId } });
  assert.equal(alheio.status, 400, alheio.texto);
  assert.equal(alheio.json.codigo, 'modelo_nao_encontrado');
});
