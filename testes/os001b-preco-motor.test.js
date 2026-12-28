'use strict';
const { evidenciaTeste } = require('./evidencia-teste'); // CTO-02
// OS-001B: motor unico de precos, padrao comercial, contadores e
// simulacao da fila selecionada. Casos reais de referencia do CTO.
process.env.REGISTRO_OPERACIONAL_ARQUIVO = require('node:path').join(require('node:os').tmpdir(), 'affiliatesync-registro-' + process.pid + '-' + Math.random().toString(36).slice(2) + '.json');
delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SERVICE_ROLE_KEY;
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const motor = require('../precoMotor');
const fmt = require('../ofertaFormato');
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


async function registrarLinksTeste() { const es = require('../envioSeguro'); for (const [link, usuario, marketplace, itemId, shopId] of [['https://meli.la/a', 'lucas-barbara', 'mercadolivre', 'MLB111111'], ['https://s.shopee.com.br/p9', 'lucas-barbara', 'shopee', '9', '8'], ['https://s.shopee.com.br/b', 'mariana', 'shopee', '2'], ['https://s.shopee.com.br/a', 'mariana', 'shopee', '1']]) { await es.registrarLinkGeradoServidor({ link, usuario, marketplace, itemId, shopId, fonte: 'teste-servidor', ...(marketplace === 'mercadolivre' ? evidenciaTeste(link, usuario, itemId) : {}) }); } }
const loteAtual = require('../loteAtual');

test('centavos inteiros: 67,60 e 1.299,90', () => {
  assert.equal(motor.parseCentavos('67,60'), 6760);
  assert.equal(motor.parseCentavos('1.299,90'), 129990);
  assert.equal(motor.parseCentavos('R$ 1.299,90'), 129990);
  assert.equal(motor.parseCentavos(67.6), 6760);
  assert.equal(motor.parseCentavos('1299.90'), 129990);
  assert.equal(motor.formatarCentavos(6760), 'R$ 67,60');
  assert.equal(motor.formatarCentavos(129990), 'R$ 1.299,90');
});

test('referencia Shopee: fone P9 R$ 24,87 sem cupom, so Por', () => {
  const snap = motor.normalizarOferta({
    marketplace: 'shopee', itemId: '111', shopId: '222',
    titulo: 'Fone P9 Bluetooth', preco: 24.87,
    precoAntigo: 49.9, // calculado, sem prova: nunca exibe
    linkAfiliado: 'https://s.shopee.com.br/p9'
  });
  assert.equal(snap.precoCentavos, 2487);
  assert.equal(snap.precoOriginalCentavos, null);
  const msg = motor.montarMensagem(snap);
  assert.match(msg, /\*Fone P9 Bluetooth\*\n\nPor \*R\$ 24,87\*\n\nhttps:/);
  assert.doesNotMatch(msg, /De R\$|cupom|Por apenas|🔥|🎟/i);
});

test('referencia Shopee: guarda-chuva faixa 29,90 a 50,00 = A partir de', () => {
  const snap = motor.normalizarOferta({
    marketplace: 'shopee', itemId: '333', shopId: '444',
    titulo: 'Guarda-chuva dobravel', precoMin: 29.9, precoMax: 50,
    linkAfiliado: 'https://s.shopee.com.br/guarda'
  });
  assert.equal(snap.tipoPreco, 'a_partir_de');
  assert.deepEqual(snap.faixaCentavos, { min: 2990, max: 5000 });
  const msg = motor.montarMensagem(snap);
  assert.match(msg, /A partir de \*R\$ 29,90\*/);
  assert.doesNotMatch(msg, /De R\$|% OFF/);
});

test('variacao especifica usa preco da variacao, nao a faixa', () => {
  const snap = motor.normalizarOferta({
    marketplace: 'shopee', itemId: '333', shopId: '444', variacaoId: 'azul',
    titulo: 'Guarda-chuva dobravel', precoMin: 29.9, precoMax: 50,
    precoVariacao: 39.9, linkAfiliado: 'https://s.shopee.com.br/guarda'
  });
  assert.equal(snap.tipoPreco, 'por');
  assert.equal(snap.precoCentavos, 3990);
  assert.match(motor.montarMensagem(snap), /Por \*R\$ 39,90\*/);
});

test('referencia ML: fone infantil rosa De 49,90 Por 44,40 (11% OFF)', () => {
  const snap = motor.normalizarOferta({
    marketplace: 'mercadolivre', itemId: 'MLB67951',
    titulo: 'Fone De Ouvido Infantil Orelhas Gato Gatinho Bluetooth Sem Fio Rosa',
    preco: 44.4, precoAntigo: 49.9, fonteDe: 'hub-ml-card', fontePreco: 'card-ml',
    linkAfiliado: 'https://meli.la/1ZVdoGH'
  });
  assert.equal(snap.precoOriginalCentavos, 4990);
  assert.equal(snap.percentualOff, 11);
  const msg = motor.montarMensagem(snap);
  assert.match(msg, /~De R\$ 49,90~\n\nPor \*R\$ 44,40\* \(11% OFF\)/);
  assert.doesNotMatch(msg, /Por apenas/);
  assert.equal((msg.match(/https?:\/\//g) || []).length, 1);
  assert.match(msg, /_Esta oferta pode acabar a qualquer momento!_$/);
});

test('percentual sem De so com prova da plataforma; nunca deduz De', () => {
  const semProva = motor.normalizarOferta({ marketplace: 'shopee', titulo: 'X', preco: 50, percentualOff: 50, link: 'https://s.shopee.com.br/x' });
  assert.equal(semProva.percentualOff, null);
  assert.equal(semProva.precoOriginalCentavos, null);
  const comProva = motor.normalizarOferta({ marketplace: 'shopee', titulo: 'X', preco: 50, percentualOff: 50, percentualComprovado: true, fontePercentual: 'shopee-api', link: 'https://s.shopee.com.br/x' });
  assert.equal(comProva.percentualOff, 50);
  assert.equal(comProva.precoOriginalCentavos, null);
  assert.match(motor.montarMensagem(comProva), /Por \*R\$ 50,00\* \(50% OFF\)/);
});

test('titulos identicos, anuncios distintos: precos nao se misturam', () => {
  const a = motor.normalizarOferta({ marketplace: 'mercadolivre', itemId: 'MLB111111', titulo: 'Fone Igual', preco: 44.4, precoAntigo: 49.9, fonteDe: 'hub-ml-card', link: 'https://meli.la/a' });
  const b = motor.normalizarOferta({ marketplace: 'mercadolivre', itemId: 'MLB2', titulo: 'Fone Igual', preco: 67.6, precoAntigo: 145, marketplace: 'mercadolivre', itemId: 'MLB123456', fonteDe: 'hub-ml-card', link: 'https://meli.la/b' });
  assert.match(motor.montarMensagem(a), /44,40/);
  assert.doesNotMatch(motor.montarMensagem(a), /67,60|145/);
  assert.match(motor.montarMensagem(b), /67,60/);
  assert.equal(motor.compararAprovado(a, b).ok, false);
});

test('mudanca de 1 centavo apos aprovacao exige nova aprovacao', () => {
  const aprovado = { marketplace: 'mercadolivre', itemId: 'MLB111111', titulo: 'Fone', preco: 67.6, precoAntigo: 145, marketplace: 'mercadolivre', itemId: 'MLB123456', fonteDe: 'hub-ml-card', link: 'https://meli.la/a' };
  assert.equal(motor.compararAprovado(aprovado, Object.assign({}, aprovado)).ok, true);
  const mudou = motor.compararAprovado(aprovado, Object.assign({}, aprovado, { preco: 67.61 }));
  assert.equal(mudou.ok, false);
  assert.equal(mudou.exigeNovaAprovacao, true);
  assert.ok(mudou.divergencias.includes('preco'));
});

test('formatador central: emoji fora, cupom sem emoji, Por em negrito', () => {
  const msg = fmt.formatarMensagemOferta(
    '🔥 Fone Bluetooth\nPor apenas: *R$ 44,40!*\n🎟️ Cupom: FONE10\nhttps://meli.la/abc\n⚠️ URGENTE: corre!',
    { marketplace: 'mercadolivre' }
  );
  assert.doesNotMatch(msg, /🔥|🎟|⚠️|Por apenas/);
  assert.match(msg, /\*Fone Bluetooth\*\n\nPor \*R\$ 44,40\*/);
  // OS-001D: cupom so no texto, sem vinculo, nao e preservado.
  assert.doesNotMatch(msg, /Cupom: FONE10/);
});

test('mensagem proposta = disparo, byte a byte, com snapshot (formatar nao aprova)', () => {
  const oferta = {
    marketplace: 'mercadolivre', itemId: 'MLB67951', titulo: 'Fone Rosa',
    preco: 44.4, precoAntigo: 49.9, fonteDe: 'hub-ml-card', link: 'https://meli.la/1ZVdoGH',
    msg: 'Fone Rosa\nPor apenas R$ 44,40\nhttps://meli.la/1ZVdoGH'
  };
  fmt.aplicarFormatoOferta(oferta);
  assert.equal(oferta.precoSnapshot.precoCentavos, 4440);
  assert.equal(oferta.precoSnapshot.anuncioId, 'MLB67951');
  const payload = fmt.aplicarFormatoPayload({ text: oferta.msg }, oferta);
  assert.equal(oferta.mensagemAprovada, undefined); assert.equal(payload.text, oferta.mensagemProposta);
  assert.equal(fmt.formatarMensagemOferta(oferta.mensagemProposta, oferta), oferta.mensagemProposta);
});

test('contadores Lotes: total presente, nunca undefined', () => {
  const resumo = loteAtual.resumirLoteAtual({
    usuario: 'lucas-barbara', fila: [{ selecionada: true }],
    itens: [{ status: 'enviada', oferta: { _loteId: 'l1', titulo: 'A' } }, { status: 'pendente', oferta: { _loteId: 'l1', titulo: 'B' } }],
    limiteDiario: 100, contadorDiario: 3
  });
  assert.equal(resumo.total, 2);
  assert.equal(resumo.totalSelecionado, 2);
  for (const campo of ['total', 'enviadas', 'pendentes', 'erros']) {
    assert.equal(typeof resumo[campo], 'number', campo);
  }
  const front = fs.readFileSync('public/js/app/operacao.js', 'utf8');
  assert.match(front, /selecionada\(s\)/);
  assert.match(front, /Restantes hoje/);
});

test('simulacao da fila selecionada: valida pula, invalida nao para', async () => {
  const fila = [
    { p: { marketplace: 'mercadolivre', itemId: 'MLB111111', titulo: 'Fone Rosa', preco: 44.4, precoAntigo: 49.9, fonteDe: 'hub-ml-card', link: 'https://meli.la/a' }, msg: 'Fone Rosa\nPor R$ 44,40\nhttps://meli.la/a', selecionada: true },
    { p: { marketplace: 'shopee', titulo: 'Sem preco', preco: 0, link: 'https://s.shopee.com.br/x' }, selecionada: true },
    { p: { marketplace: 'shopee', itemId: '9', shopId: '8', titulo: 'Fone P9', preco: 24.87, link: 'https://s.shopee.com.br/p9' }, selecionada: true }
  ];
  const r = (await registrarLinksTeste(), await ambiente.simularFilaSelecionada('lucas-barbara', fila, async (o) => ({ ok: true, snapshotAtual: require('../precoMotor').normalizarOferta(o) })));
  assert.equal(r.simuladas, 2);
  assert.equal(r.puladas, 1);
  assert.match(r.resultados[0].payload.text, /~De R\$ 49,90~\n\nPor \*R\$ 44,40\* \(11% OFF\)/);
  assert.match(r.resultados[2].payload.text, /Por \*R\$ 24,87\*/);
});

test('simulacao da fila usa reconfirmacao: preco mudou pula com motivo', async () => {
  const fila = [
    { marketplace: 'shopee', itemId: '1', titulo: 'A', preco: 10, link: 'https://s.shopee.com.br/a', selecionada: true },
    { marketplace: 'shopee', itemId: '2', titulo: 'B', preco: 20, link: 'https://s.shopee.com.br/b', selecionada: true }
  ];
  const verificar = async (o) => o.titulo === 'A'
    ? { ok: false, codigo: 'preco_mudou', motivo: 'Preço mudou; precisa de nova aprovação.' }
    : { ok: true, snapshotAtual: require('../precoMotor').normalizarOferta(o) };
  const r = (await registrarLinksTeste(), await ambiente.simularFilaSelecionada('mariana', fila, verificar));
  assert.equal(r.simuladas, 1);
  assert.equal(r.puladas, 1);
  assert.match(r.resultados[0].motivoDetalhe || r.resultados[0].motivo || '', /nova aprovação|preco/);
});

test('isolamento: snapshot guarda usuario dono, sem fallback', () => {
  const a = motor.normalizarOferta({ _usuario: 'mariana', marketplace: 'shopee', titulo: 'X', preco: 10, link: 'https://s.shopee.com.br/x' });
  const b = motor.normalizarOferta({ _usuario: 'rafael', marketplace: 'shopee', titulo: 'X', preco: 10, link: 'https://s.shopee.com.br/x' });
  assert.equal(a.usuario, 'mariana');
  assert.equal(b.usuario, 'rafael');
  const server = fs.readFileSync('server.js', 'utf8');
  assert.match(server, /\/api\/homologacao\/simular-fila/);
  assert.match(server, /loginAtual\(req\)/);
});

test('CI: teste de servidor sem porta aleatoria fixa', () => {
  const t = fs.readFileSync('testes/os001a.test.js', 'utf8');
  assert.doesNotMatch(t, /18700 \+ Math\.random/);
  assert.match(t, /listen\(0, '127\.0\.0\.1'/);
});
