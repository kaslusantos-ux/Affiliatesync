'use strict';
const { evidenciaTeste } = require('./evidencia-teste'); // CTO-02
// OS-001D complementacao (CTO, commit ebb62e0): interface principal do
// prototipo aprovado + correcoes de Modelos de Mensagens.
// Funcional, concorrencia e integracao HTTP com transporte ficticio;
// nenhum disparo real, producao intocada.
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
const whatsappAuto = require('../whatsappAuto');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'affiliatesync-os001d-comp-'));
const opcoes = { arquivo: path.join(tmp, 'modelos.json'), env: {} };
const opcoesRegistro = { arquivo: path.join(tmp, 'registro.json'), env: {} };

test('validacao comercial fecha desvios: desconto, cupom, pix, link sem https', async () => {
  const proibidos = [
    '50% de desconto hoje', 'metade do preco', 'use o cupom BABI10',
    'pague no pix', 'em 10x sem juros', 'frete gratis', 'so 50 reais',
    'de 100 por 50', 'veja www.exemplo.com', 'acesse meli.la/abc',
    'promocao imperdivel', '20% OFF'
  ];
  for (const texto of proibidos) {
    await assert.rejects(
      () => modelos.criar('lucas-barbara', { nome: 'X', cabecalho: texto }, opcoes),
      /motor de precos|convite/, texto);
  }
  const ok = await modelos.criar('lucas-barbara',
    { nome: 'Saudavel', cabecalho: 'Achadinho do dia', rodape: 'Aproveite' }, opcoes);
  assert.ok(ok.id);
});

test('convite so destinos autorizados: afiliado/marketplace/encurtador bloqueados', async () => {
  const bloqueados = [
    'https://meli.la/abc', 'https://www.mercadolivre.com.br/p/1',
    'https://s.shopee.com.br/abc', 'https://shope.ee/abc',
    'https://www.amazon.com.br/dp/1', 'https://amzn.to/abc',
    'https://bit.ly/abc', 'https://exemplo.com/grupo',
    'https://chat.whatsapp.com.evil.com/abc'
  ];
  for (const link of bloqueados) {
    await assert.rejects(() => modelos.criar('lucas-barbara', {
      nome: 'X', conviteAtivo: true, conviteLinks: [link]
    }, opcoes), /destinos autorizados/, link);
  }
  const ok = await modelos.criar('lucas-barbara', {
    nome: 'Social', conviteAtivo: true, conviteTexto: 'Entre no grupo',
    conviteLinks: ['https://chat.whatsapp.com/abc', 'https://www.instagram.com/descontinhos']
  }, opcoes);
  assert.equal(ok.conviteLinks.length, 2);
});

test('padrao unico atomico sob concorrencia (local) e migracao com indice+RPC', async () => {
  const a = await modelos.criar('concorrente', { nome: 'A' }, opcoes);
  const b = await modelos.criar('concorrente', { nome: 'B' }, opcoes);
  const c = await modelos.criar('concorrente', { nome: 'C' }, opcoes);
  await Promise.all([
    modelos.definirPadrao('concorrente', a.id, opcoes),
    modelos.definirPadrao('concorrente', b.id, opcoes),
    modelos.definirPadrao('concorrente', c.id, opcoes),
    modelos.criar('concorrente', { nome: 'D', padrao: true }, opcoes)
  ]);
  const lista = await modelos.listar('concorrente', opcoes);
  assert.equal(lista.filter((m) => m.padrao).length, 1, 'exatamente um padrao');
  const migracao = fs.readFileSync(
    path.join(__dirname, '..', 'supabase-os001d-modelos-mensagens.sql'), 'utf8');
  assert.match(migracao, /create unique index if not exists modelos_mensagens_um_padrao_por_usuario/);
  assert.match(migracao, /where padrao/);
  assert.match(migracao, /create function public\.definir_modelo_padrao/);
  assert.match(migracao, /grant execute on function public\.definir_modelo_padrao\(text, text\) to service_role/);
  assert.ok(!/drop table/i.test(migracao));
});

test('convite apos urgencia e previa clicavel aponta para o produto', () => {
  const snap = motor.normalizarOferta({
    titulo: 'Fone', preco: 67.6, marketplace: 'mercadolivre',
    linkAfiliado: 'https://meli.la/fone',
    modeloMensagem: {
      id: 'mod_1', versao: 1, urgencia: 'Corre!', conviteAtivo: true,
      conviteTexto: 'Grupo oficial', conviteLinks: ['https://chat.whatsapp.com/abc']
    }
  });
  const msg = motor.montarMensagem(snap);
  assert.ok(msg.indexOf('_Corre!_') < msg.indexOf('Grupo oficial'),
    'convite depois da urgencia');
  assert.equal((msg.match(/https?:\/\/[^\s]+/g) || [])[0], 'https://meli.la/fone',
    'primeiro link e o de afiliado');
  const preview = whatsappAuto.aplicarPreviewCompartilhado({
    titulo: 'Fone', preco: 67.6, linkAfiliado: 'https://meli.la/fone',
    imagem: 'https://http2.mlstatic.com/fone.jpg', mensagem: msg,
    mensagemAprovada: msg, precoSnapshot: snap, marketplace: 'mercadolivre'
  }, {});
  assert.equal(preview.preview, true);
  assert.equal(preview.payload.linkPreviewInfo['matched-text'], 'https://meli.la/fone',
    'previa clicavel no produto, nao no convite');
  assert.match(preview.payload.text, /chat\.whatsapp\.com\/abc/,
    'convite preservado no payload');
  const hq = whatsappAuto.montarLinkPreviewHq(preview.payload,
    { title: 'Toque para abrir' }, preview.urlOg);
  assert.equal(hq.linkPreview['matched-text'], 'https://meli.la/fone');
});

test('aprovacao anterior (convite antes da urgencia) continua valida', async () => {
  const modelo = await modelos.criar('legado', {
    nome: 'Legado', urgencia: 'Corre!', conviteAtivo: true,
    conviteTexto: 'Grupo', conviteLinks: ['https://chat.whatsapp.com/g']
  }, opcoes);
  await require('../registroOperacional').salvarLink({ link: 'https://meli.la/legado',
    usuario: 'legado', marketplace: 'mercadolivre', itemId: 'MLB123456',
    ...evidenciaTeste('https://meli.la/legado', 'legado', 'MLB123456') }, opcoesRegistro);
  const aprovada = await envioSeguro.registrarAprovacaoServidor({
    titulo: 'Fone', preco: 50, marketplace: 'mercadolivre', itemId: 'MLB123456',
    linkAfiliado: 'https://meli.la/legado',
    modeloMensagem: modelos.snapshotModelo(modelo)
  }, 'legado', opcoesRegistro);
  // Simula aprovacao gravada antes da complementacao (ordem antiga).
  const antiga = Object.assign({}, aprovada, {
    mensagemAprovada: motor.montarMensagem(
      aprovada.precoSnapshot, null, { ordemLegada: true })
  });
  assert.notEqual(antiga.mensagemAprovada, aprovada.mensagemAprovada);
  const validacao = envioSeguro.validarAprovacao(antiga);
  assert.equal(validacao.ok, true, 'aprovacao anterior nao quebra');
  assert.equal(validacao.mensagem, antiga.mensagemAprovada, 'payload = aprovado antigo');
});

// --- HTTP real, sessoes distintas, transporte ficticio (simulacao) ---
const SENHA = 'senha-teste-os001d-comp';
const PORTA = 35000 + (process.pid % 2000);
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
  for (const link of ['https://meli.la/http-comp', 'https://meli.la/http-sem']) {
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
test.after(() => { if (filho) filho.kill('SIGKILL'); });

test('HTTP: mensagem final antes de aprovar, versao vinculada, sem substituicao', async () => {
  const criado = await chamar('POST', '/api/modelos-mensagens', 'lucas-barbara', {
    nome: 'Babi', cabecalho: 'Achadinho', urgencia: 'Corre!',
    conviteAtivo: true, conviteTexto: 'Grupo oficial',
    conviteLinks: ['https://chat.whatsapp.com/xyz']
  });
  assert.equal(criado.status, 200, criado.texto);
  const modelo = criado.json.modelo;
  const oferta = {
    titulo: 'Fone HTTP', marketplace: 'mercadolivre', itemId: 'MLB123456', preco: 67.6,
    linkAfiliado: 'https://meli.la/http-comp'
  };
  const previa = await chamar('POST', '/api/modelos-mensagens/previsualizar-oferta',
    'lucas-barbara', { oferta, escolhaModelo: { tipo: 'especifico', modeloId: modelo.id } });
  assert.equal(previa.status, 200, previa.texto);
  assert.equal(previa.json.modeloVersao, modelo.versao);
  assert.match(previa.json.mensagemFinal, /_Corre!_\n\nGrupo oficial/);
  assert.equal(previa.json.linkAfiliado, 'https://meli.la/http-comp');

  // Modelo muda depois da previa: aprovar com a versao vista bloqueia.
  await chamar('PUT', '/api/modelos-mensagens/' + modelo.id, 'lucas-barbara',
    { cabecalho: 'Achadinho novo', versaoEsperada: modelo.versao });
  const desatualizada = await chamar('POST', '/api/ofertas/aprovar', 'lucas-barbara',
    { oferta, escolhaModelo: { tipo: 'especifico', modeloId: modelo.id }, previaId: previa.json.previaId });
  assert.equal(desatualizada.status, 409, desatualizada.texto);
  assert.equal(desatualizada.json.codigo, 'previa_divergente');

  // Nova previa + aprovacao com a versao atual: mensagem identica.
  const previa2 = await chamar('POST', '/api/modelos-mensagens/previsualizar-oferta',
    'lucas-barbara', { oferta, escolhaModelo: { tipo: 'especifico', modeloId: modelo.id } });
  const aprovada = await chamar('POST', '/api/ofertas/aprovar', 'lucas-barbara',
    { oferta, escolhaModelo: { tipo: 'especifico', modeloId: modelo.id }, previaId: previa2.json.previaId });
  assert.equal(aprovada.status, 200, aprovada.texto);
  assert.equal(aprovada.json.oferta.mensagemAprovada, previa2.json.mensagemFinal,
    'mensagem final vista = mensagem aprovada');

  // Modelo excluido/inexistente: bloqueia, nunca substitui pelo padrao.
  const sumido = await chamar('POST', '/api/ofertas/aprovar', 'lucas-barbara',
    { oferta, escolhaModelo: { tipo: 'especifico', modeloId: 'mod_inexistente' } });
  assert.equal(sumido.status, 400, sumido.texto);
  assert.equal(sumido.json.codigo, 'modelo_nao_encontrado');

  // Sem modelo explicito: formato padrao, sem convite do padrao da conta.
  const ofertaSem = Object.assign({}, oferta, { linkAfiliado: 'https://meli.la/http-sem' });
  const previaSem = await chamar('POST', '/api/modelos-mensagens/previsualizar-oferta',
    'lucas-barbara', { oferta: ofertaSem, escolhaModelo: { tipo: 'sem' } });
  const semModelo = await chamar('POST', '/api/ofertas/aprovar', 'lucas-barbara',
    { oferta: ofertaSem, escolhaModelo: { tipo: 'sem' }, previaId: previaSem.json.previaId });
  assert.equal(semModelo.status, 200, semModelo.texto);
  assert.doesNotMatch(semModelo.json.oferta.mensagemAprovada, /Grupo oficial/);

  // Convite com link de afiliado adicional e recusado na criacao.
  const afiliadoExtra = await chamar('POST', '/api/modelos-mensagens', 'lucas-barbara', {
    nome: 'Errado', conviteAtivo: true, conviteLinks: ['https://meli.la/outro']
  });
  assert.equal(afiliadoExtra.status, 400, afiliadoExtra.texto);
});

test('interface integral do prototipo: casca, temas, abas, destino, revisao', () => {
  const raiz = path.join(__dirname, '..');
  const js = ['core', 'operacao', 'gestao', 'configuracoes'].map((n) =>
    fs.readFileSync(path.join(raiz, 'public', 'js', 'app', n + '.js'), 'utf8')).join('\n');
  const css = fs.readFileSync(path.join(raiz, 'public', 'css', 'prototipo.css'), 'utf8');
  const html = fs.readFileSync(path.join(raiz, 'public', 'index.html'), 'utf8');
  for (const trecho of ['Neon Tech', 'Black Pro', 'White Clean', 'Original', 'Inter', 'Roboto',
    'Seu próximo lote começa aqui', 'Descobrir', 'Ofertas salvas',
    'Grupo de destino', 'Um único destino', 'Ver mensagem final completa',
    'Mensagem final completa', 'previsualizar-oferta',
    'logo-vemdescontinhoai', 'logo-affiliatesync',
    'Operação', 'Gestão', 'Sistema', 'Tamanho do texto',
    'Dashboard', 'Garimpo', 'Lotes', 'Cupons', 'Meus links',
    'Estatísticas', 'Configurações', 'Laboratório de Testes']) {
    assert.ok(js.includes(trecho), trecho);
  }
  for (const trecho of ['data-theme=black]', 'data-theme=white]',
    'data-font=inter]', 'data-font=roboto]', 'data-font-size=grande]',
    '.sidebar', '.bottom', '.selectgroup', '.group-list',
    'max-width:1150px', 'max-width:760px']) {
    assert.ok(css.includes(trecho), trecho);
  }
  assert.match(html, /css\/prototipo\.css/);
  assert.match(html, /js\/app\/core\.js/);
  assert.doesNotMatch(html, /os001d-interface|celular\.css|tablet\.css|notebook\.css/);
  const server = fs.readFileSync(path.join(raiz, 'server.js'), 'utf8');
  assert.match(server, /'modelos_mensagens'/);
});
