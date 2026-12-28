'use strict';
const { evidenciaTeste } = require('./evidencia-teste'); // CTO-02
// OS-001D fechamento pontual: tres achados do CTO exercitados pelo
// contrato HTTP real que a interface integral usa, em homologacao.
// Nenhum disparo real; producao intocada.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const vm = require('node:vm');
const { spawn } = require('node:child_process');

const modelos = require('../modelosMensagens');
const motor = require('../precoMotor');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'affiliatesync-os001d-pontual-'));
const SENHA = 'senha-teste-os001d-pontual';
const PORTA = 39000 + (process.pid % 1000);
let filho = null;
const ofertaBase = {
  titulo: 'Fone Pontual', marketplace: 'mercadolivre', itemId: 'MLB321321',
  shopId: 'loja1', preco: 67.6, linkAfiliado: 'https://meli.la/pontual'
};

function cookieSessao(contaId) {
  const payload = Buffer.from(JSON.stringify({
    exp: Date.now() + 3600000, conta: { id: contaId }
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
async function esperarServidor() {
  const limite = Date.now() + 20000;
  for (;;) {
    try {
      const r = await chamar('GET', '/api/homologacao/status', 'lucas-barbara');
      if (r.status === 200) return;
    } catch (e) {}
    if (Date.now() > limite) throw new Error('servidor de teste nao subiu');
    await new Promise((r) => setTimeout(r, 250));
  }
}
async function esperar(condicao, rotulo) {
  const limite = Date.now() + 10000;
  while (!condicao()) {
    if (Date.now() > limite) throw new Error('tempo esgotado esperando: ' + rotulo);
    await new Promise((r) => setTimeout(r, 25));
  }
}

let modeloA = null;
let modeloB = null;
const operacaoJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'app', 'operacao.js'), 'utf8');
const configuracoesJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'app', 'configuracoes.js'), 'utf8');
assert.match(operacaoJs, /escolhaModelo: E\.escolhaModelo/);
assert.match(operacaoJs, /aprovarEntrada\(entrada, previa\)/);
assert.match(configuracoesJs, /versaoEsperada = modeloEditando\.versao/);
assert.match(configuracoesJs, /padraoEsperado = Boolean\(modeloEditando\.padrao\)/);
const IDS_PONTUAL = { padrao: 'MLB111111', especifico: 'MLB222222', sem: 'MLB333333' };
function novaOferta(sufixo) {
  return Object.assign({}, ofertaBase, {
    titulo: 'Fone Pontual ' + sufixo, itemId: IDS_PONTUAL[sufixo],
    linkAfiliado: 'https://meli.la/pontual-' + sufixo
  });
}
async function previaEaprova(oferta, escolhaModelo) {
  const previa = await chamar('POST', '/api/modelos-mensagens/previsualizar-oferta',
    'lucas-barbara', { oferta, escolhaModelo });
  assert.equal(previa.status, 200, previa.texto);
  const aprovacao = await chamar('POST', '/api/ofertas/aprovar', 'lucas-barbara',
    { oferta, escolhaModelo, previaId: previa.json.previaId });
  return { previa, aprovacao };
}

test.before(async () => {
  const reg = require('../registroOperacional');
  for (const sufixo of ['', 'padrao', 'especifico', 'sem']) {
    await reg.salvarLink({ link: 'https://meli.la/pontual' + (sufixo ? '-' + sufixo : ''),
      usuario: 'lucas-barbara', marketplace: 'mercadolivre',
      itemId: sufixo ? IDS_PONTUAL[sufixo] : ofertaBase.itemId,
      ...evidenciaTeste('https://meli.la/pontual' + (sufixo ? '-' + sufixo : ''),
        'lucas-barbara', sufixo ? IDS_PONTUAL[sufixo] : ofertaBase.itemId) },
      { arquivo: path.join(tmp, 'registro.json'), env: {} });
  }
  filho = spawn(process.execPath, ['server.js'], {
    cwd: path.join(__dirname, '..'),
    env: Object.assign({}, process.env, {
      PORT: String(PORTA), PANEL_PASSWORD: SENHA, HOMOLOGACAO: '1',
      REGISTRO_OPERACIONAL_ARQUIVO: path.join(tmp, 'registro.json'),
      MODELOS_MENSAGENS_ARQUIVO: path.join(tmp, 'modelos.json'),
      CONTAS_ARQUIVO: path.join(tmp, 'contas.json'),
      SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: '', BLOQUEIO_GLOBAL_DISPAROS: ''
    }),
    stdio: ['ignore', 'pipe', 'pipe']
  });
  await esperarServidor();
  const a = await chamar('POST', '/api/modelos-mensagens', 'lucas-barbara',
    { nome: 'Padrao A', cabecalho: 'Cabecalho A' });
  const b = await chamar('POST', '/api/modelos-mensagens', 'lucas-barbara',
    { nome: 'Modelo B', cabecalho: 'Cabecalho B' });
  assert.equal(a.status, 200, a.texto);
  assert.equal(b.status, 200, b.texto);
  modeloA = a.json.modelo; modeloB = b.json.modelo;
  assert.equal(modeloA.padrao, true);
});
test.after(() => {
  if (filho) filho.kill('SIGKILL');
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('interface integral: padrao/especifico/sem distintos, padrao no servidor', async () => {
  const ofertaPadrao = novaOferta('padrao');
  let previa = await chamar('POST', '/api/modelos-mensagens/previsualizar-oferta',
    'lucas-barbara', { oferta: ofertaPadrao, escolhaModelo: { tipo: 'padrao' } });
  assert.equal(previa.status, 200, previa.texto);
  assert.match(previa.json.mensagemFinal, /Cabecalho A/);
  const troca = await chamar('POST', '/api/modelos-mensagens/' + modeloB.id + '/padrao',
    'lucas-barbara', {});
  assert.equal(troca.status, 200, troca.texto);
  let aprovacao = await chamar('POST', '/api/ofertas/aprovar', 'lucas-barbara', {
    oferta: ofertaPadrao, escolhaModelo: { tipo: 'padrao' },
    previaId: previa.json.previaId
  });
  assert.notEqual(aprovacao.status, 200, 'padrao trocado apos previa bloqueia');
  const refeita = await previaEaprova(ofertaPadrao, { tipo: 'padrao' });
  assert.match(refeita.previa.json.mensagemFinal, /Cabecalho B/);
  assert.equal(refeita.aprovacao.status, 200, refeita.aprovacao.texto);
  assert.deepEqual(refeita.aprovacao.json.oferta.precoSnapshot.escolhaModelo,
    { tipo: 'padrao', modeloId: modeloB.id });

  const especifica = await previaEaprova(novaOferta('especifico'),
    { tipo: 'especifico', modeloId: modeloA.id });
  assert.match(especifica.previa.json.mensagemFinal, /Cabecalho A/);
  assert.equal(especifica.aprovacao.status, 200, especifica.aprovacao.texto);
  assert.deepEqual(especifica.aprovacao.json.oferta.precoSnapshot.escolhaModelo,
    { tipo: 'especifico', modeloId: modeloA.id });

  const sem = await previaEaprova(novaOferta('sem'), { tipo: 'sem' });
  assert.doesNotMatch(sem.previa.json.mensagemFinal, /Cabecalho [AB]/);
  assert.equal(sem.aprovacao.status, 200, sem.aprovacao.texto);
  assert.deepEqual(sem.aprovacao.json.oferta.precoSnapshot.escolhaModelo,
    { tipo: 'sem', modeloId: null });

  for (const corpo of [
    { oferta: ofertaBase },
    { oferta: ofertaBase, modeloId: modeloA.id },
    { oferta: ofertaBase, semModelo: true },
    { oferta: ofertaBase, escolhaModelo: { tipo: 'padrao', modeloId: modeloA.id } },
    { oferta: ofertaBase, escolhaModelo: { tipo: 'sem', modeloId: modeloA.id } }
  ]) {
    const r = await chamar('POST', '/api/modelos-mensagens/previsualizar-oferta',
      'lucas-barbara', corpo);
    assert.equal(r.status, 400, r.texto);
    assert.equal(r.json.codigo, 'escolha_modelo_invalida');
  }
});

test('interface integral: edicao desatualizada nao reverte o padrao', async () => {
  let lista = await chamar('GET', '/api/modelos-mensagens', 'lucas-barbara');
  const aAntes = lista.json.modelos.find((m) => m.id === modeloA.id);
  assert.equal(aAntes.padrao, false);
  const volta = await chamar('POST', '/api/modelos-mensagens/' + modeloA.id + '/padrao',
    'lucas-barbara', {});
  assert.equal(volta.status, 200, volta.texto);
  const stale = await chamar('PUT', '/api/modelos-mensagens/' + modeloA.id,
    'lucas-barbara', {
      cabecalho: 'Cabecalho desatualizado', versaoEsperada: aAntes.versao,
      padrao: false, padraoEsperado: false
    });
  assert.equal(stale.status, 409, stale.texto);
  lista = await chamar('GET', '/api/modelos-mensagens', 'lucas-barbara');
  const aAtual = lista.json.modelos.find((m) => m.id === modeloA.id);
  const bAtual = lista.json.modelos.find((m) => m.id === modeloB.id);
  assert.equal(aAtual.padrao, true);
  assert.equal(bAtual.padrao, false);
  assert.equal(aAtual.cabecalho, 'Cabecalho A');
  const soConteudo = await chamar('PUT', '/api/modelos-mensagens/' + modeloB.id,
    'lucas-barbara', { cabecalho: 'Cabecalho B2', versaoEsperada: bAtual.versao });
  assert.equal(soConteudo.status, 200, soConteudo.texto);
  assert.equal(soConteudo.json.modelo.padrao, false);
});

test('concorrencia local e Supabase: troca de padrao invalida edicao antiga', async () => {
  const op = { arquivo: path.join(tmp, 'modelos-local.json'), env: {} };
  const a = await modelos.criar('corrida', { nome: 'A', cabecalho: 'A' }, op);
  const b = await modelos.criar('corrida', { nome: 'B', cabecalho: 'B' }, op);
  await modelos.definirPadrao('corrida', b.id, op);
  // Edicao aberta quando A era padrao v1: conflita, B segue padrao.
  await assert.rejects(() => modelos.atualizar('corrida', a.id, {
    cabecalho: 'Velho', padrao: true, padraoEsperado: true,
    versaoEsperada: a.versao
  }, op), (e) => e.codigo === 'modelo_conflito_versao');
  // Edicao aberta de B antes de virar padrao tambem conflita.
  await assert.rejects(() => modelos.atualizar('corrida', b.id, {
    cabecalho: 'Velho B', padrao: false, padraoEsperado: false,
    versaoEsperada: b.versao
  }, op), (e) => e.codigo === 'modelo_conflito_versao');
  let lista = await modelos.listar('corrida', op);
  assert.equal(lista.find((m) => m.padrao).id, b.id);
  assert.equal(lista.find((m) => m.id === a.id).cabecalho, 'A');
  // Ordem inversa local B -> A e repeticao idempotente.
  const voltaLocal = await modelos.definirPadrao('corrida', a.id, op);
  assert.equal(voltaLocal.padrao, true);
  lista = await modelos.listar('corrida', op);
  assert.equal(lista.filter((m) => m.padrao).length, 1);
  assert.equal(lista.find((m) => m.id === b.id).padrao, false);
  const versaoA = voltaLocal.versao;
  const repeteLocal = await modelos.definirPadrao('corrida', a.id, op);
  assert.equal(repeteLocal.versao, versaoA, 'ja padrao nao incrementa versao');

  // Supabase: RPC simulada com a semantica da migracao (trava + CAS de
  // versao/padrao + versao incrementada de quem muda de padrao).
  const linhas = new Map([
    ['mod_a', { id: 'mod_a', usuario: 'rpc', nome: 'A', cabecalho: 'A', rodape: '',
      urgencia: 'Corre!', convite_ativo: false, convite_texto: '', convite_links: [],
      padrao: true, versao: 1, criado_em: '2026-12-26T00:00:00Z', atualizado_em: '2026-12-26T00:00:00Z' }],
    ['mod_b', { id: 'mod_b', usuario: 'rpc', nome: 'B', cabecalho: 'B', rodape: '',
      urgencia: 'Corre!', convite_ativo: false, convite_texto: '', convite_links: [],
      padrao: false, versao: 1, criado_em: '2026-12-26T00:00:00Z', atualizado_em: '2026-12-26T00:00:00Z' }]
  ]);
  const responder = (status, dados) => ({
    ok: status < 400, status, text: async () => JSON.stringify(dados)
  });
  const fetchFalso = async (url, opcoes) => {
    const corpo = opcoes && opcoes.body ? JSON.parse(opcoes.body) : null;
    if (url.includes('/rpc/definir_modelo_padrao')) {
      // Semantica corrigida da migracao sob indice unico parcial:
      // primeiro limpa quem perde, depois marca o alvo. Se em algum
      // passo houver dois padrao=true, simula o 23505 do banco real.
      const alvo = linhas.get(corpo.p_id);
      const conferirUnico = () => {
        if (Array.from(linhas.values()).filter((l) => l.padrao).length > 1) {
          throw new Error('23505 modelos_mensagens_um_padrao_por_usuario');
        }
      };
      if (alvo && !alvo.padrao) {
        for (const linha of linhas.values()) {
          if (linha.id !== corpo.p_id && linha.padrao) {
            linha.padrao = false; linha.versao += 1; conferirUnico();
          }
        }
        alvo.padrao = true; alvo.versao += 1; conferirUnico();
      }
      return responder(200, [alvo]);
    }
    if (url.includes('/rpc/atualizar_modelo_mensagem')) {
      const atual = linhas.get(corpo.p_id);
      if (atual.versao !== corpo.p_versao_esperada ||
          (corpo.p_padrao !== null &&
            (corpo.p_padrao_esperado === null ||
              atual.padrao !== corpo.p_padrao_esperado))) {
        return responder(400, { message: 'modelo_conflito_versao' });
      }
      const padraoFinal = corpo.p_padrao === null ? atual.padrao : corpo.p_padrao;
      if (padraoFinal) {
        for (const linha of linhas.values()) {
          if (linha.id !== corpo.p_id && linha.padrao) {
            linha.padrao = false; linha.versao += 1;
          }
        }
      }
      Object.assign(atual, { cabecalho: corpo.p_cabecalho, padrao: padraoFinal,
        versao: corpo.p_versao_esperada + 1 });
      return responder(200, [atual]);
    }
    return responder(200, Array.from(linhas.values()));
  };
  const opRpc = {
    env: { SUPABASE_URL: 'https://exemplo.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'teste' },
    fetch: fetchFalso
  };
  const definido = await modelos.definirPadrao('rpc', 'mod_b', opRpc);
  assert.equal(definido.padrao, true);
  assert.equal(definido.versao, 2, 'ganhar o padrao incrementa a versao');
  await assert.rejects(() => modelos.atualizar('rpc', 'mod_a', {
    cabecalho: 'Velho', padrao: true, padraoEsperado: true, versaoEsperada: 1
  }, opRpc), (e) => e.codigo === 'modelo_conflito_versao');
  assert.equal(linhas.get('mod_b').padrao, true, 'padrao nao revertido no Supabase');
  // Ordem inversa B -> A: era a que falhava com 23505 no banco real
  // quando um unico UPDATE alternava todas as linhas.
  const deVolta = await modelos.definirPadrao('rpc', 'mod_a', opRpc);
  assert.equal(deVolta.padrao, true);
  assert.equal(deVolta.versao, 3, 'A perdeu (v2) e ganhou de volta (v3)');
  assert.equal(linhas.get('mod_b').padrao, false);
  assert.equal(linhas.get('mod_b').versao, 3, 'B ganhou (v2) e perdeu (v3)');
  assert.equal(Array.from(linhas.values()).filter((l) => l.padrao).length, 1,
    'exatamente um padrao apos B -> A');
  // Alvo ja padrao: idempotente, nenhuma versao incrementa.
  const deNovo = await modelos.definirPadrao('rpc', 'mod_a', opRpc);
  assert.equal(deNovo.versao, 3);
  assert.equal(linhas.get('mod_b').versao, 3);
  const migracao = fs.readFileSync(
    path.join(__dirname, '..', 'supabase-os001d-modelos-mensagens.sql'), 'utf8');
  assert.match(migracao, /p_padrao_esperado boolean/);
  assert.match(migracao, /padrao_final := coalesce\(p_padrao, atual\.padrao\)/);
  assert.match(migracao, /escolha_modelo jsonb/);
  // Contrato SQL de definir_modelo_padrao: trava ordenada, limpa quem
  // perde ANTES de marcar o alvo, sem UPDATE unico alternando todos.
  const fnPadrao = migracao.slice(
    migracao.indexOf('create function public.definir_modelo_padrao'),
    migracao.indexOf('revoke all on function public.definir_modelo_padrao'));
  assert.ok(!/set padrao = \(id = p_id\)/.test(fnPadrao),
    'sem UPDATE unico alternando padrao (causa do 23505)');
  const iTrava = fnPadrao.indexOf('order by id');
  const iLimpa = fnPadrao.indexOf('set padrao = false');
  const iMarca = fnPadrao.indexOf('set padrao = true');
  assert.ok(iTrava >= 0 && iTrava < iLimpa && iLimpa < iMarca,
    'trava ordenada -> limpa perdedor -> marca alvo');
  assert.match(fnPadrao, /if not alvo\.padrao then/);
  assert.match(migracao,
    /grant execute on function public\.definir_modelo_padrao\(text, text\) to service_role/);
});

test('validacao central: bloqueia comercial/link disfarcado e preserva convite legitimo', async () => {
  const op = { arquivo: path.join(tmp, 'modelos-validacao.json'), env: {} };
  const bloqueados = [
    { nome: 'Pix' },
    { nome: 'X', cabecalho: 'em ate 10x' },
    { nome: 'X', cabecalho: 'cinquenta reais' },
    { nome: 'X', rodape: '50 por cento hoje' },
    { nome: 'X', cabecalho: 'veja bit.ly/grupo' },
    { nome: 'X', cabecalho: 'acesse amzn.to/oferta' },
    { nome: 'X', cabecalho: 'entre em bit . ly/grupo' },
    { nome: 'X', conviteAtivo: true, conviteTexto: 'Grupo bit.ly/abc' },
    { nome: 'X', conviteAtivo: true, conviteTexto: 'Grupo https://meli.la/abc' },
    { nome: 'X', conviteAtivo: true,
      conviteLinks: ['https://instagram.com/cupom-babi'] },
    { nome: 'X', rodape: 'frete calculado na loja' },
    { nome: 'X', cabecalho: 'leve 2 pague 1' },
    { nome: 'X', cabecalho: '49,90 BRL' },
    { nome: 'X', rodape: 'BRL 49.90' },
    { nome: 'Oferta 1.299,90 BRL' },
    { nome: 'X', cabecalho: 'Por 49,90' },
    { nome: 'X', urgencia: 'Por 49.90' },
    { nome: 'X', rodape: 'Saiu por: 50' }
  ];
  for (const entrada of bloqueados) {
    await assert.rejects(() => modelos.criar('validacao', entrada, op),
      (e) => e.codigo === 'modelo_invalido', JSON.stringify(entrada));
    assert.throws(() => motor.normalizarOferta(Object.assign({}, ofertaBase, {
      modeloMensagem: Object.assign({ id: 'mod_x', versao: 1 }, entrada)
    })), (e) => e.codigo === 'modelo_invalido', 'motor: ' + JSON.stringify(entrada));
  }
  const legitimos = [
    { nome: 'Achadinho', cabecalho: 'Achadinho do dia', rodape: 'Aproveite' },
    { nome: 'Grupo', conviteAtivo: true,
      conviteTexto: 'Entre no nosso grupo do WhatsApp',
      conviteLinks: ['https://chat.whatsapp.com/abc'] },
    { nome: 'Social', conviteAtivo: true,
      conviteTexto: 'Siga instagram.com/descontinhosdababi e entre no grupo ' +
        'https://chat.whatsapp.com/xyz' },
    { nome: 'Versao', cabecalho: 'Versao 2.0 do achadinho' },
    { nome: 'Grupo', cabecalho: 'Obrigada por 2 anos de grupo' }
  ];
  for (const entrada of legitimos) {
    const criado = await modelos.criar('validacao', entrada, op);
    assert.ok(criado.id, JSON.stringify(entrada));
    const snap = motor.normalizarOferta(Object.assign({}, ofertaBase, {
      modeloMensagem: modelos.snapshotModelo(criado)
    }));
    assert.ok(snap.modeloMensagem, JSON.stringify(entrada));
  }

  // Pelo contrato do formulario de Configuracoes: link disfarcado e
  // residuais comerciais nao salvam; convite legitimo salva.
  for (const entrada of [
    { nome: 'Formulario', cabecalho: 'Veja bit.ly/grupo' },
    { nome: 'Formulario', cabecalho: 'Por 49,90' },
    { nome: 'Formulario', cabecalho: '49,90 BRL' }
  ]) {
    const r = await chamar('POST', '/api/modelos-mensagens', 'lucas-barbara', entrada);
    assert.equal(r.status, 400, r.texto);
  }
  let lista = await chamar('GET', '/api/modelos-mensagens', 'lucas-barbara');
  assert.ok(!lista.json.modelos.some((m) => m.nome === 'Formulario'));
  const legitimo = await chamar('POST', '/api/modelos-mensagens', 'lucas-barbara', {
    nome: 'Formulario', cabecalho: 'Achadinho do dia', conviteAtivo: true,
    conviteTexto: 'Entre no grupo https://chat.whatsapp.com/formulario',
    conviteLinks: ['https://chat.whatsapp.com/formulario']
  });
  assert.equal(legitimo.status, 200, legitimo.texto);
  lista = await chamar('GET', '/api/modelos-mensagens', 'lucas-barbara');
  assert.ok(lista.json.modelos.some((m) => m.nome === 'Formulario'));
});
