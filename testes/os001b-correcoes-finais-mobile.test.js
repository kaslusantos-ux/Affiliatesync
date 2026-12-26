'use strict';
// OS-001B correcoes finais pos-homologacao mobile (CTO 26/12):
// percentual oficial/floor, Pix+parcelas, painel persistente,
// simulacao exatamente da selecao e card do Garimpo uniforme.
process.env.REGISTRO_OPERACIONAL_ARQUIVO = require('node:path').join(require('node:os').tmpdir(), 'affiliatesync-registro-' + process.pid + '-' + Math.random().toString(36).slice(2) + '.json');
delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SERVICE_ROLE_KEY;
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const motor = require('../precoMotor');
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


async function registrarLinksTeste() { const es = require('../envioSeguro'); for (const [link, usuario, marketplace, itemId] of [['https://meli.la/galaxy', 'lucas-barbara', 'mercadolivre', 'MLB1234567890']]) { await es.registrarLinkGeradoServidor({ link, usuario, marketplace, itemId, fonte: 'teste-servidor' }); } }
const ml = require('../mercadolivreApi');

const raiz = path.join(__dirname, '..');
const indexHtml = fs.readFileSync(path.join(raiz, 'public', 'index.html'), 'utf8');
const painelJs = fs.readFileSync(path.join(raiz, 'public', 'js', 'homologacao-simulacao.js'), 'utf8');
const garimpoJs = fs.readFileSync(path.join(raiz, 'public', 'js', 'garimpo-plataformas.js'), 'utf8');

function extrairFuncao(nome) {
  const i = indexHtml.indexOf('function ' + nome);
  assert.ok(i >= 0, nome + ' existe no front');
  let profundidade = 0, fim = -1;
  for (let j = indexHtml.indexOf('{', i); j < indexHtml.length; j++) {
    if (indexHtml[j] === '{') profundidade++;
    else if (indexHtml[j] === '}') { profundidade--; if (!profundidade) { fim = j + 1; break; } }
  }
  return eval('(' + indexHtml.slice(i, fim) + ')');
}

const galaxy = {
  titulo: 'Celular Samsung Galaxy A17, 128GB, 4GB RAM - Preto',
  marketplace: 'mercadolivre', preco: 920.55, precoAntigo: 1499,
  percentualOff: 38, percentualComprovado: true, fontePercentual: 'pagina-ml',
  condicaoPagamento: { tipo: 'pix', fonte: 'pagina-ml', precoAlternativo: 969, parcelas: { quantidade: 10, valor: 96.9, semJuros: true } },
  precoAlternativo: 969, parcelas: { quantidade: 10, valor: 96.9, semJuros: true },
  link: 'https://meli.la/galaxy', itemId: 'MLB1234567890', selecionada: true
};

test('percentual: oficial 38 manda; calculado usa floor, nunca 39', () => {
  const oficial = motor.normalizarOferta(galaxy);
  assert.equal(oficial.percentualOff, 38);
  assert.equal(oficial.percentualOrigem, 'oficial_marketplace');
  assert.equal(oficial.percentualFonte, 'pagina-ml');
  const calculado = motor.normalizarOferta({ marketplace: 'mercadolivre', preco: 920.55, precoAntigo: 1499, link: 'https://meli.la/x' });
  assert.equal(calculado.percentualOff, 38); // 38,59% -> floor
  assert.equal(calculado.percentualOrigem, 'calculado_de_por_comprovados');
});

test('formato comercial exato do Galaxy A17 (CTO)', () => {
  const msg = motor.montarMensagem(motor.normalizarOferta(galaxy));
  assert.equal(msg,
    '*Celular Samsung Galaxy A17, 128GB, 4GB RAM - Preto*\n\n' +
    '~De R$ 1.499,00~\n\n' +
    'Por *R$ 920,55* (38% OFF) no Pix\n\n' +
    'Ou R$ 969,00 em 10x sem juros.\n\n' +
    'https://meli.la/galaxy\n\n' +
    '_Esta oferta pode acabar a qualquer momento!_');
});

test('ML html: Pix, alternativo, parcelas e percentual oficial', () => {
  const html = '<s><span class="andes-money-amount__fraction">1.499</span><span class="andes-money-amount__cents">00</span></s>' +
    '<span class="andes-money-amount__fraction">920</span><span class="andes-money-amount__cents">55</span>' +
    ' 38% OFF R$ 920,55 no Pix ou R$ 969,00 em 10x de R$ 96,90 sem juros';
  const r = ml.extrairPrecosMlHtml(html);
  assert.equal(r.percentualOff, 38);
  assert.equal(r.fontePercentual, 'pagina-ml');
  assert.deepEqual(r.parcelas, { quantidade: 10, valor: 96.9, semJuros: true });
  assert.equal(r.condicaoPagamento.parcelas.quantidade, 10);
});

test('front mobile: limparMensagemOferta Galaxy sem 39% e com Pix/parcelas', () => {
  const limpar = extrairFuncao('limparMensagemOferta');
  const msg = limpar('*Samsung Galaxy A17*\n\n~De R$ 1.499,00~\n\nPor apenas: *R$ 920,55!* (39% OFF)\nhttps://meli.la/galaxy', galaxy);
  assert.match(msg, /Por \*R\$ 920,55\* \(38% OFF\) no Pix/);
  assert.match(msg, /Ou R\$ 969,00 em 10x sem juros\./);
  assert.doesNotMatch(msg, /39%|Por apenas/);
});

test('card Garimpo: relogio com faixa = A partir de em todos os cards', () => {
  const rotulo = extrairFuncao('rotuloPrecoGarimpo');
  assert.equal(rotulo({ price: 13.99, priceMin: 13.99, priceMax: 28.99 }), 'A partir de R$ 13,99');
  assert.equal(rotulo(galaxy), 'Por R$ 920,55 (38% OFF) no Pix');
  // Regressao monetaria: centavos nunca multiplicados de novo e
  // decimal com ponto nao vira milhar (espelho do precoMotor).
  assert.equal(rotulo({ precoCentavos: 6760 }), 'Por R$ 67,60');
  assert.equal(rotulo({ preco: '67.60' }), 'Por R$ 67,60');
  assert.equal(rotulo({ preco: '67,60' }), 'Por R$ 67,60');
  assert.equal(rotulo({ preco: '1.299,90' }), 'Por R$ 1.299,90');
  assert.equal(rotulo({ preco: '1,299.90' }), 'Por R$ 1.299,90');
  assert.equal(rotulo({ precoCentavos: 129990, precoAntigoCentavos: 149900 }), 'Por R$ 1.299,90 (13% OFF)');
  assert.equal(rotulo({ precoMinCentavos: 1399, precoMaxCentavos: 2899 }), 'A partir de R$ 13,99');
  assert.equal(rotulo({ precoSnapshot: { precoCentavos: 6760 } }), 'Por R$ 67,60');
  // Card Shopee, card por link e card ML/Amazon usam o mesmo rotulo.
  assert.ok((indexHtml.match(/rotuloPrecoGarimpo\(p\)/g) || []).length >= 3);
  assert.match(garimpoJs, /rotuloPrecoGarimpo\(x\)/);
  assert.doesNotMatch(indexHtml, /"<br>Por R\$ "\+Number\(p\.price\)/);
});

test('laboratorio homologacao: tela propria, sem flutuante, so homologacao', () => {
  assert.doesNotMatch(painelJs, /position:fixed/);
  assert.match(painelJs, /Laboratório de Testes/);
  assert.match(painelJs, /data-page|dataset\.page = 'laboratorio'/);
  assert.match(painelJs, /navCelularMenu/);
  assert.match(painelJs, /homologacaoSelo/);
  assert.match(painelJs, /laboratorioTestesResultado/);
  assert.match(painelJs, /if \(!d \|\| !d\.homologacao\) return;/);
  assert.match(indexHtml, /homologacao-simulacao\.js\?v=os001c-laboratorio/);
});

test('simulacao: exatamente selecionadas; vazia nao usa ficticias', async () => {
  let chamadas = 0;
  const verificar = async (o) => { chamadas++; return { ok: true, snapshotAtual: require('../precoMotor').normalizarOferta(o) }; };
  const vazia = (await registrarLinksTeste(), await ambiente.simularFilaSelecionada('lucas-barbara', [], verificar));
  assert.equal(vazia.selecionadas, 0);
  assert.equal(vazia.resultados.length, 0);
  assert.equal(chamadas, 0);
  const r = (await registrarLinksTeste(), await ambiente.simularFilaSelecionada('lucas-barbara', [
    galaxy,
    Object.assign({}, galaxy, { titulo: 'Nao selecionada', selecionada: false }),
    { titulo: 'Sem campo', preco: 10, link: 'https://meli.la/y' }
  ], verificar));
  assert.equal(r.selecionadas, 1);
  assert.deepEqual(r.produtos, [galaxy.titulo]);
  assert.equal(r.simuladas, 1);
  assert.match(r.resultados[0].mensagemFinal, /38% OFF\) no Pix/);
});

test('simulacao: ficticia nao consulta API externa', async () => {
  let chamadas = 0;
  const sim = ambiente.ofertasSimuladas().map((o) => Object.assign({}, o, { selecionada: true }));
  const r = (await registrarLinksTeste(), await ambiente.simularFilaSelecionada('lucas-barbara', sim, async () => { chamadas++; return { ok: false }; }));
  assert.equal(chamadas, 0);
  assert.equal(r.simuladas, 2);
  assert.equal(r.puladas, 1);
});

test('simulacao: Pix so no texto antigo bloqueia e exige nova aprovacao', async () => {
  const fila = [{
    p: { titulo: 'Galaxy antigo', marketplace: 'mercadolivre', preco: 920.55, precoAntigo: 1499, link: 'https://meli.la/galaxy' },
    msg: '*Galaxy antigo*\n\nPor *R$ 920,55* no Pix\n\nhttps://meli.la/galaxy',
    selecionada: true
  }];
  const r = (await registrarLinksTeste(), await ambiente.simularFilaSelecionada('lucas-barbara', fila, async (o) => ({ ok: true, snapshotAtual: require('../precoMotor').normalizarOferta(o) })));
  assert.equal(r.simuladas, 0);
  assert.equal(r.puladas, 1);
  assert.match(r.resultados[0].motivoDetalhe || '', /nova aprovação/);
});

test('simulacao: formato alterado exige nova aprovacao', async () => {
  const fila = [{ p: galaxy, msg: '*Galaxy*\n\nPor apenas: *R$ 920,55!*\n\nhttps://meli.la/galaxy', selecionada: true }];
  const r = (await registrarLinksTeste(), await ambiente.simularFilaSelecionada('lucas-barbara', fila, async (o) => ({ ok: true, snapshotAtual: require('../precoMotor').normalizarOferta(o) })));
  assert.equal(r.resultados[0].formatoAlterado, true);
  assert.equal(r.resultados[0].exigeNovaAprovacao, true);
});

test('fila: selecao local recente nao e sobrescrita na sincronizacao', () => {
  global.window = {};
  global.localStorage = { getItem: () => null, setItem: () => {} };
  delete require.cache[require.resolve('../public/js/fila-usuario.js')];
  require('../public/js/fila-usuario.js');
  const servidor = [{ p: { productName: 'A', offerLink: 'https://s.shopee.com.br/a' }, selecionada: true, selecionadaEm: '2026-12-26T10:00:00Z' }];
  const local = [{ p: { productName: 'A', offerLink: 'https://s.shopee.com.br/a' }, selecionada: false, selecionadaEm: '2026-12-26T11:00:00Z' }];
  const mesclada = global.window.FilaUsuario.mesclar(servidor, local, '2026-12-26T10:00:00Z');
  assert.equal(mesclada[0].selecionada, false);
});

test('front: selecao estrita e item novo nasce selecionado explicito', () => {
  assert.doesNotMatch(indexHtml, /selecionada!==false/);
  assert.match(indexHtml, /selecionada:true,selecionadaEm:new Date\(\)\.toISOString\(\)/);
  assert.match(painelJs, /Simulando exatamente/);
  assert.match(painelJs, /Nenhuma oferta selecionada/);
});
