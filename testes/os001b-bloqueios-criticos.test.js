'use strict';
const { evidenciaTeste } = require('./evidencia-teste'); // CTO-02
// OS-001B bloqueios criticos (CTO 26/12): regressao de cada falha
// reproduzida na auditoria independente do patch 9741011.
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
process.env.LINK_ORIGEM_REGISTRO = path.join(os.tmpdir(), 'affiliatesync-link-registro-teste-' + process.pid + '.json');
process.env.REGISTRO_OPERACIONAL_ARQUIVO = path.join(os.tmpdir(), 'affiliatesync-registro-operacional-teste-' + process.pid + '.json');
delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SERVICE_ROLE_KEY;
const test = require('node:test');
const assert = require('node:assert/strict');
const motor = require('../precoMotor');
const formato = require('../ofertaFormato');
const envioSeguro = require('../envioSeguro');
const ambiente = require('../ambienteHomologacao');
// Saneamento: simulacao exige aprovacao explicita; testes aprovam antes.
const __simOrig = ambiente.simularFilaSelecionada;
ambiente.simularFilaSelecionada = async (u, fila, verificar, op) => {
  for (const it of (Array.isArray(fila) ? fila : [])) {
    if (!it || it.selecionada !== true) continue;
    const p = it.p || it.oferta || it;
    if (p.simuladaHomologacao || it.simuladaHomologacao || p.aprovacaoId) continue;
    try {
      const ap = await require('../envioSeguro').registrarAprovacaoServidor(Object.assign({}, p, { _usuario: u }), u);
      Object.assign(p, ap); it.precoSnapshot = ap.precoSnapshot;
      it.mensagemAprovada = ap.mensagemAprovada; it.aprovacaoId = ap.aprovacaoId;
    } catch (e) { /* sem aprovacao: simulacao deve pular */ }
  }
  return __simOrig(u, fila, verificar, op);
};

const ml = require('../mercadolivreApi');
const whatsappAuto = require('../whatsappAuto');
const whatsappUsuario = require('../whatsappUsuario');
const loteEstado = require('../loteEstado');

const galaxyHtml = `<div class="ui-pdp-price"><span class="andes-money-amount andes-money-amount--previous"><span class="andes-money-amount__fraction">1.499</span><span class="andes-money-amount__cents">00</span></span><span class="andes-money-amount"><span class="andes-money-amount__fraction">920</span><span class="andes-money-amount__cents">55</span></span><span class="ui-pdp-price__discount">38% OFF</span><p>no Pix</p><p>ou R$ 969,00</p><p>em 10x de R$ 96,90 sem juros</p></div>`;
const galaxy = () => ({ titulo: 'Celular Samsung Galaxy A17, 128GB, 4GB RAM - Preto', marketplace: 'mercadolivre',
  preco: 920.55, precoAntigo: 1499, fonteDe: 'pagina-ml-bloco', percentualOff: 38, percentualComprovado: true, fontePercentual: 'pagina-ml',
  condicaoPagamento: { tipo: 'pix', fonte: 'pagina-ml', precoAlternativo: 969, parcelas: { quantidade: 10, valor: 96.9, semJuros: true } },
  precoAlternativo: 969, itemId: 'MLB1234567890', linkAfiliado: 'https://meli.la/galaxy-teste', _usuario: 'lucas-barbara' });
async function aprovada(usuario) {
  const entrada = galaxy();
  await envioSeguro.registrarLinkGeradoServidor({ link: entrada.linkAfiliado, usuario: usuario || 'lucas-barbara', marketplace: 'mercadolivre', itemId: 'MLB1234567890', fonte: 'teste-servidor', ...evidenciaTeste(entrada.linkAfiliado, usuario || 'lucas-barbara', 'MLB1234567890') });
  const o = await envioSeguro.registrarAprovacaoServidor(entrada, usuario || 'lucas-barbara');
  return o;
}
const verificarOk = async (o) => ({ ok: true, snapshotAtual: o.precoSnapshot });

test('P0 enriquecer: destino externo nao recebe cookie nem e chamado', async () => {
  let chamadas = 0;
  const fetchFn = async () => { chamadas++; return { status: 200, url: 'https://evil.example/x', text: async () => galaxyHtml }; };
  await assert.rejects(ml.enriquecerOfertaMl(
    { titulo: 'X', preco: 1, itemId: 'MLB1234567890', linkAfiliado: 'https://evil.example/mercadolivre' },
    { cookie: 'segredo-ficticio' }, fetchFn), (e) => e.codigo === 'url_nao_autorizada');
  assert.equal(chamadas, 0);
  await assert.rejects(ml.enriquecerOfertaMl(
    { titulo: 'X', preco: 1, itemId: 'MLB1234567890', linkAfiliado: 'http://meli.la/x' },
    { cookie: 'segredo-ficticio' }, fetchFn), (e) => e.codigo === 'url_nao_autorizada');
  assert.equal(chamadas, 0);
});

test('P0 enriquecer: redirect externo validado antes, cookie nao vaza', async () => {
  const vistos = [];
  const fetchFn = async (url, op) => {
    vistos.push({ url, cookie: op.headers.Cookie || null });
    return { status: 302, headers: { get: () => 'https://evil.example/roubar' }, text: async () => '' };
  };
  await assert.rejects(ml.enriquecerOfertaMl(
    { titulo: 'X', preco: 1, itemId: 'MLB1234567890', linkAfiliado: 'https://meli.la/galaxy-teste' },
    { cookie: 'segredo-ficticio' }, fetchFn), (e) => e.codigo === 'url_nao_autorizada');
  assert.equal(vistos.length, 1);
  assert.equal(vistos[0].url, 'https://meli.la/galaxy-teste');
});

test('P0 enriquecer: HTTP 403 e identidade nao confirmada nao enriquecem', async () => {
  const f403 = async () => ({ status: 403, ok: false, url: 'https://www.mercadolivre.com.br/galaxy/p/MLB1234567890', text: async () => galaxyHtml });
  await assert.rejects(ml.enriquecerOfertaMl(galaxy(), { cookie: 'x' }, f403),
    (e) => e.codigo === 'preco_nao_encontrado' && e.httpStatus === 403);
  const fOutro = async () => ({ status: 200, url: 'https://www.mercadolivre.com.br/outro/p/MLB9999999999', text: async () => galaxyHtml });
  await assert.rejects(ml.enriquecerOfertaMl(galaxy(), {}, fOutro), (e) => e.codigo === 'identidade_divergente');
  const fSemId = async () => ({ status: 200, url: 'https://www.mercadolivre.com.br/galaxy', text: async () => galaxyHtml });
  await assert.rejects(ml.enriquecerOfertaMl(galaxy(), {}, fSemId), (e) => e.codigo === 'identidade_nao_confirmada');
});

test('P0 centavos: reais x centavos separados e normalizacao idempotente', () => {
  assert.equal(motor.normalizarOferta({ precoCentavos: 6760 }).precoCentavos, 6760);
  const snap = motor.normalizarOferta(galaxy());
  assert.deepEqual(motor.normalizarOferta(snap), snap);
  const faixa = motor.normalizarOferta({ titulo: 'Relogio', marketplace: 'shopee', precoMinCentavos: 1399, precoMaxCentavos: 2899, link: 'https://s.shopee.com.br/x' });
  assert.equal(faixa.precoCentavos, 1399);
  assert.deepEqual(motor.normalizarOferta(faixa), faixa);
  const variacao = motor.normalizarOferta({ titulo: 'X', marketplace: 'mercadolivre', itemId: 'MLB123456', fonteDe: 'hub-ml-card', variacaoId: 'v1', precoVariacaoCentavos: 1234, precoOriginalCentavos: 2000, link: 'https://meli.la/x' });
  assert.equal(variacao.precoCentavos, 1234);
  assert.equal(variacao.precoOriginalCentavos, 2000);
});

test('P0 aprovacao imutavel: snapshot R$ 50 vence texto R$ 10/95% OFF', async () => {
  const snapshot50 = motor.normalizarOferta({ titulo: 'X', preco: 50, marketplace: 'mercadolivre', linkAfiliado: 'https://meli.la/x' });
  const msg = formato.formatarMensagemOferta('*X*\n\nPor *R$ 10,00* (95% OFF)\n\nhttps://meli.la/x',
    { titulo: 'X', preco: 50, marketplace: 'mercadolivre', linkAfiliado: 'https://meli.la/x',
      precoSnapshot: snapshot50, mensagemAprovada: motor.montarMensagem(snapshot50) });
  assert.ok(msg.includes('Por *R$ 50,00*'));
  assert.ok(!msg.includes('10,00') && !msg.includes('95%'));
  const o = await aprovada();
  const antes = o.mensagemAprovada;
  o.msg = '*Alterado*\n\nPor *R$ 1,00*\n\nhttps://meli.la/galaxy-teste';
  formato.aplicarFormatoOferta(o);
  assert.equal(o.msg, antes);
  const payload = formato.aplicarFormatoPayload({ text: 'texto divergente' }, o);
  assert.equal(payload.text, antes);
  const divergente = Object.assign({}, o, { mensagemAprovada: antes.replace('920,55', '10,00') });
  assert.throws(() => formato.aplicarFormatoPayload({ text: 'x' }, divergente), (e) => e.codigo === 'aprovacao_divergente');
});

test('P0 enriquecimento nao modifica oferta aprovada', async () => {
  const o = await aprovada();
  await assert.rejects(ml.enriquecerOfertaMl(o, {}, async () => { throw new Error('nao deveria chamar'); }),
    (e) => e.codigo === 'exige_nova_aprovacao');
});

test('P0 disparo: alternativo 969 -> 999 bloqueia na reconfirmacao ML', async () => {
  const buscar = async () => ({ titulo: 'Celular Samsung Galaxy A17, 128GB, 4GB RAM - Preto', preco: 920.55, precoAntigo: 1499, fonteDe: 'pagina-ml-bloco', itemId: 'MLB1234567890', percentualOff: 38, fontePercentual: 'pagina-ml',
    condicaoPagamento: { tipo: 'pix', fonte: 'pagina-ml', precoAlternativo: 999, parcelas: { quantidade: 10, valor: 96.9, semJuros: true } },
    precoAlternativo: 999 });
  await assert.rejects(whatsappAuto.__reconfirmarMlParaTeste(await aprovada(), buscar, 'lucas-barbara'),
    (e) => e.codigo === 'preco_alternativo_alterado' || e.codigo === 'exige_nova_aprovacao');
});

test('P0 autorizarEnvio: payload igual ao aprovado, divergente e outra conta bloqueiam', async () => {
  const o = await aprovada();
  const ok = await envioSeguro.autorizarEnvio({ usuario: 'lucas-barbara', oferta: o, destinoJid: '123@g.us',
    destinosValidos: ['123@g.us'], verificar: verificarOk, payloadTexto: o.mensagemAprovada });
  assert.equal(ok.ok, true);
  assert.equal(ok.payload.text, o.mensagemAprovada);
  const divergente = await envioSeguro.autorizarEnvio({ usuario: 'lucas-barbara', oferta: o, destinoJid: '123@g.us', destinosValidos: ['123@g.us'],
    verificar: verificarOk, payloadTexto: o.mensagemAprovada.replace('920,55', '10,00') });
  assert.equal(divergente.ok, false); assert.equal(divergente.codigo, 'payload_divergente');
  const outra = await envioSeguro.autorizarEnvio({ usuario: 'mariana', oferta: o, destinoJid: '123@g.us', destinosValidos: ['123@g.us'], verificar: verificarOk });
  assert.equal(outra.ok, false);
  const mudou = await envioSeguro.autorizarEnvio({ usuario: 'lucas-barbara', oferta: o, destinoJid: '123@g.us', destinosValidos: ['123@g.us'],
    verificar: async () => ({ ok: true, ofertaAtual: Object.assign({}, galaxy(), { precoAlternativo: 999,
      condicaoPagamento: { tipo: 'pix', fonte: 'pagina-ml', precoAlternativo: 999, parcelas: { quantidade: 10, valor: 96.9, semJuros: true } } }) }) });
  assert.equal(mudou.ok, false); assert.equal(mudou.codigo, 'exige_nova_aprovacao');
  assert.ok(mudou.divergencias.includes('preco_alternativo'));
});

test('P0 links: hostname real, indicador do cliente nao prova titularidade, isolamento', async () => {
  assert.equal(envioSeguro.linkCurtoShopeeValido('https://evil.example/s.shopee.com.br/x'), false);
  assert.equal(envioSeguro.linkCurtoShopeeValido('https://s.shopee.com.br.evil.example/x'), false);
  assert.equal(envioSeguro.linkCurtoShopeeValido('https://s.shopee.com.br/abc'), true);
  const verificar = async (o) => ({ ok: true, snapshotAtual: require('../precoMotor').normalizarOferta(o) });
  const externa = [{ p: { titulo: 'Relogio', preco: 13.99, marketplace: 'shopee', itemId: 1, shopId: 2,
      link: 'https://evil.example/s.shopee.com.br/x', linkAfiliadoOrigem: 'cliente-disse-que-sim' },
    msg: '*Relogio*\n\nPor *R$ 13,99*\n\nhttps://evil.example/s.shopee.com.br/x', selecionada: true }];
  const r1 = await ambiente.simularFilaSelecionada('lucas-barbara', externa, verificar,
    { comprovarLink: (l, u, m) => envioSeguro.titularidadeLinkComprovada(l, u, m) });
  assert.equal(r1.simuladas, 0);
  assert.equal(r1.resultados[0].codigo, 'link_afiliado_nao_comprovado');
  await envioSeguro.registrarLinkGeradoServidor({ link: 'https://s.shopee.com.br/isolamento', usuario: 'mariana', marketplace: 'shopee', itemId: '7' });
  assert.equal(envioSeguro.titularidadeLinkComprovada('https://s.shopee.com.br/isolamento', 'mariana', 'shopee'), true);
  assert.equal(envioSeguro.titularidadeLinkComprovada('https://s.shopee.com.br/isolamento', 'rafael', 'shopee'), false);
});

test('P0 compararAprovado: variacao, vendedor e faixa divergentes', () => {
  const base = { titulo: 'X', marketplace: 'shopee', preco: 13.99, precoMin: 13.99, precoMax: 28.99,
    shopId: '10', variacaoId: 'v1', link: 'https://s.shopee.com.br/x' };
  const a = motor.normalizarOferta(base);
  assert.equal(motor.compararAprovado(a, Object.assign({}, base, { variacaoId: 'v2' })).ok, false);
  assert.equal(motor.compararAprovado(a, Object.assign({}, base, { shopId: '11' })).ok, false);
  assert.equal(motor.compararAprovado(a, Object.assign({}, base, { precoMax: 30 })).ok, false);
});

test('P0 whatsappUsuario: texto solto oficial bloqueia; aprovada envia byte a byte (transporte falso)', async () => {
  const arquivoEstado = path.join(__dirname, '..', 'whatsapp-usuario-estado.json');
  const anterior = fs.existsSync(arquivoEstado) ? fs.readFileSync(arquivoEstado, 'utf8') : null;
  try {
    const enviados = [];
    const e = whatsappUsuario.estado('lucas-barbara');
    e.conectado = true;
    e.grupos = [{ id: '999@g.us', nome: 'Teste' }];
    e.sock = { sendMessage: async (jid, conteudo) => { enviados.push({ jid, conteudo }); return {}; } };
    whatsappUsuario.gravar('lucas-barbara', { aceiteRisco: true });
    await assert.rejects(whatsappUsuario.enviar('lucas-barbara', 'admin', '999@g.us',
      '*X*\n\nPor *R$ 10,00*\n\nhttps://meli.la/x', true), (err) => err.codigo === 'oferta_nao_aprovada');
    assert.equal(enviados.length, 0);
    const o = await aprovada();
    const r = await whatsappUsuario.enviar('lucas-barbara', 'admin', '999@g.us', o.mensagemAprovada, true,
      { oferta: o, buscarMl: async () => ({ titulo: o.titulo, preco: 920.55, precoAntigo: 1499, fonteDe: 'pagina-ml-bloco', itemId: 'MLB1234567890', percentualOff: 38, fontePercentual: 'pagina-ml',
        condicaoPagamento: { tipo: 'pix', fonte: 'pagina-ml', precoAlternativo: 969, parcelas: { quantidade: 10, valor: 96.9, semJuros: true } }, precoAlternativo: 969 }) });
    assert.equal(r.ok, true);
    assert.equal(enviados.length, 1);
    assert.equal(enviados[0].conteudo.text, o.mensagemAprovada);
    await assert.rejects(whatsappUsuario.iniciarLoteMulti('lucas-barbara', 'admin',
      { jids: ['999@g.us'], textos: [o.mensagemAprovada] }), (err) => err.codigo === 'oferta_nao_aprovada');
  } finally {
    if (anterior == null) { try { fs.unlinkSync(arquivoEstado); } catch (e) {} }
    else fs.writeFileSync(arquivoEstado, anterior);
  }
});

test('P0 lote: preco muda durante o lote, item bloqueia sem parar os demais', async () => {
  const ofertas = [await aprovada(), await aprovada(), await aprovada()];
  ofertas.forEach((o, i) => { o.titulo = 'Galaxy ' + i; });
  let chamada = 0;
  const repo = { fonte: 'fake',
    garantirItens: async (lista) => lista.map((i) => ({ id: i.id, status: 'pendente', usuario: 'lucas-barbara' })),
    reivindicar: async () => true, atualizarItem: async () => {}, contador: async () => 0, incrementarContador: async () => 0 };
  const saida = await loteEstado.processarLote({
    itens: ofertas.map((o, i) => ({ id: 'item-' + i, oferta: o })), repositorio: repo,
    simulacao: true, limiteDiario: 0, intervaloMs: 0, aguardar: async () => {},
    antesDeEnviar: async (item) => {
      chamada++;
      const atual = chamada === 2
        ? Object.assign({}, galaxy(), { precoAlternativo: 999,
            condicaoPagamento: { tipo: 'pix', fonte: 'pagina-ml', precoAlternativo: 999, parcelas: { quantidade: 10, valor: 96.9, semJuros: true } } })
        : galaxy();
      const r = await envioSeguro.autorizarEnvio({ usuario: 'lucas-barbara', oferta: item.oferta, simulacao: true,
        verificar: async () => ({ ok: true, ofertaAtual: atual }) });
      return r.ok ? { ok: true } : r;
    },
    enviar: async (item) => ({ text: item.oferta.mensagemAprovada })
  });
  assert.equal(saida.resultados.filter((r) => r.status === 'simulada').length, 2);
  assert.equal(saida.resultados[1].pulada, true);
  assert.equal(saida.resultados[1].codigo, 'exige_nova_aprovacao');
});

test('P1 fila-usuario: salvarAgora aplica fila enriquecida e expoe nova aprovacao', async () => {
  const vm = require('node:vm');
  const codigo = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'fila-usuario.js'), 'utf8');
  let aplicadas = [];
  const filaEnriquecida = [{ p: { titulo: 'Galaxy A17', preco: 920.55, enriquecidoEm: '2026-12-26T14:00:00Z',
      exigeNovaAprovacao: true, motivoNovaAprovacao: 'enriquecimento_apos_aprovacao' },
    msg: '*Galaxy A17*', selecionada: true, estado: 'pendente' }];
  const sandbox = {
    console, setTimeout, clearTimeout, setInterval: () => 0,
    localStorage: { getItem: () => 'lucas-barbara', setItem: () => {} },
    document: { hidden: false },
    fetch: async (url, op) => {
      if (!op || op.method === 'GET') return { ok: true, status: 200, json: async () => ({ usuario: 'lucas-barbara', fila: [], atualizadoEm: '2026-12-26T13:00:00Z' }) };
      return { ok: true, status: 200, json: async () => ({ fila: filaEnriquecida, atualizadoEm: '2026-12-26T14:00:01Z' }) };
    }
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(codigo, sandbox);
  sandbox.FilaUsuario.iniciar({ lerLocal: () => [], aplicar: (fila) => { aplicadas.push(JSON.parse(JSON.stringify(fila))); } });
  await new Promise((r) => setTimeout(r, 20));
  const r = await sandbox.FilaUsuario.salvarAgora([{ p: { titulo: 'Galaxy A17', preco: 920.55 }, selecionada: true }]);
  assert.ok(r.filaAplicada.some((i) => i.p && i.p.enriquecidoEm));
  assert.ok(aplicadas[aplicadas.length - 1].some((i) => i.p && i.p.enriquecidoEm));
  assert.equal(r.precisamNovaAprovacao.length, 1);
  assert.equal(sandbox.__ofertasPrecisamNovaAprovacao.length, 1);
});

test('rotas servidor: encurtar autenticado, verificador ML real, sem placeholder', () => {
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.ok(!server.includes("codigo: 'ml_reconfirmado_no_envio'"));
  assert.ok(server.includes('__reconfirmarMlParaTeste(oferta, null, usuario)'));
  assert.ok(server.includes("app.post('/api/shopee/encurtar'"));
  assert.ok(server.includes('registrarLinkGeradoServidor'));
  assert.ok(server.includes('whatsappUsuario.definirVerificador(verificarOfertaOperacional)'));
});
