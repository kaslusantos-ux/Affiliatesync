'use strict';
// OS-003 liberacao (revisao 8b3eadc): separacao real/simulado,
// conciliacao protegida, paginacao otimizada, historico preservado,
// operadores OS-002, fluxo interface/API + 40/27/13 simulado.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
process.env.LINKS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'os003-lib-links-'));
const { processarLote } = require('../loteEstado');
const filaU = require('../filaUsuario');
const links = require('../linksUsuario');
const registro = require('../registroOperacional');
const { selecionarPendentesRetomada, conciliarEnviadas, modoDoItem } =
  require('../conciliacaoLote');

const item = (id, usuario, lote, modo, status) => ({
  id, status: status || 'pendente', usuario,
  oferta: { _usuario: usuario, _loteId: lote, _modo: modo,
    _destinoJid: modo === 'simulacao' ? 'homologacao-simulacao' : 'grupo@g.us',
    aprovacaoId: 'ap-' + id, titulo: 'P' + id,
    linkAfiliado: 'https://exemplo/' + id }
});

test('separacao rigorosa: real nao retoma simulado e vice-versa; desconhecido fora', () => {
  const itens = [
    item('r1', 'mariana', 'mariana:real', 'real'),
    item('r2', 'mariana', 'mariana:real', 'real', 'enviada'),
    item('s1', 'mariana', 'mariana:sim', 'simulacao'),
    item('s2', 'mariana', 'mariana:sim', 'simulacao', 'simulada'),
    { id: 'x1', status: 'pendente', usuario: 'mariana',
      oferta: { _usuario: 'mariana', _loteId: 'mariana:real' } }
  ];
  const real = selecionarPendentesRetomada(itens, 'mariana', 'real');
  assert.deepEqual(real.pendentes.map((i) => i.id), ['r1']);
  assert.equal(real.pendentesForaDoModo, 2);
  const sim = selecionarPendentesRetomada(itens, 'mariana', 'simulacao');
  assert.deepEqual(sim.pendentes.map((i) => i.id), ['s1']);
  assert.equal(modoDoItem(itens[4]), 'desconhecido');
});

test('conciliacao nao registra simulada em Meus Links nem remove da fila', async () => {
  const registrados = [];
  const r = await conciliarEnviadas('mariana', {
    itens: [item('s9', 'mariana', 'm:sim', 'simulacao', 'enviada'),
      item('r9', 'mariana', 'm:real', 'real', 'enviada')],
    removerEnviadas: async (u, res) => ({ removidas: res }),
    registrarLink: async (u, reg) => { registrados.push(reg); return { registrado: true }; }
  });
  assert.equal(r.enviadas, 1);
  assert.equal(registrados.length, 1);
  assert.equal(registrados[0].aprovacaoId, 'ap-r9');
});

test('conciliacao x alteracao simultanea do operador: nada se perde', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'os003-lib-reg-'));
  const regOpcoes = { arquivo: path.join(dir, 'registro.json'), env: {} };
  const servico = filaU.__test.criarServicoFila({ env: {}, registroOpcoes: regOpcoes });
  const snap = (i) => ({ marketplace: 'shopee', titulo: 'Produto ' + i,
    precoCentavos: 1000 + i, precoOriginalCentavos: null,
    linkAfiliado: 'https://exemplo/' + i, fonte: 'shopee-api',
    consultadoEm: '2026-12-30T10:00:00Z' });
  const filaItem = async (i) => {
    await registro.salvarAprovacao({ id: 'ap' + i, usuario: 'mariana',
      marketplace: 'shopee', itemId: 'i' + i, snapshot: snap(i),
      mensagem: 'msg ' + i, aprovadoEm: '2026-12-30T10:00:00Z' }, regOpcoes);
    return { selecionada: true, aprovacaoId: 'ap' + i,
      precoSnapshot: snap(i), mensagemAprovada: 'msg ' + i,
      p: { id: 'i' + i, titulo: 'Produto ' + i, aprovacaoId: 'ap' + i,
        precoSnapshot: snap(i), mensagemAprovada: 'msg ' + i } };
  };
  await servico.salvarFila('mariana', [await filaItem(1), await filaItem(2)]);
  // Simultaneo: operador adiciona item 3 enquanto a conciliacao
  // remove a enviada ap1. Trava por operador + CAS/releitura.
  const [remocao] = await Promise.all([
    servico.removerEnviadas('mariana',
      [{ status: 'enviada', aprovacaoId: 'ap1' }]),
    (async () => {
      // Fluxo real da interface: salva com baseAtualizadoEm; se a
      // conciliacao gravou antes (409 FILA_DESATUALIZADA), relê e
      // reaplica a adicao sobre a fila nova, sem ressuscitar enviada.
      const novo = await filaItem(3);
      for (let t = 0; t < 4; t++) {
        const atual = await servico.carregarFila('mariana');
        try {
          await servico.salvarFila('mariana', atual.fila.concat([novo]),
            { baseAtualizadoEm: atual.atualizadoEm });
          break;
        } catch (e) {
          if (e.codigo !== 'FILA_DESATUALIZADA') throw e;
        }
      }
    })()
  ]);
  const final = await servico.carregarFila('mariana');
  const ids = final.fila.map((i) => filaU.aprovacaoDoItem ?
    i.aprovacaoId : i.aprovacaoId).sort();
  assert.ok(!ids.includes('ap1'), 'enviada removida');
  assert.ok(ids.includes('ap2') && ids.includes('ap3'),
    'pendente e adicao simultanea preservadas: ' + ids);
  assert.equal(remocao.removidas.length, 1);
});

test('paginacao otimizada: cache por operador, invalida na escrita, legado preservado', async () => {
  links.__test.limparCache();
  const env = { SUPABASE_URL: 'https://fake.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'x' };
  let chamadas = 0;
  const eventos = Array.from({ length: 120 }, (_, i) => ({
    id: 'e' + i, tipo: 'meus_link', usuario: 'patricia',
    criado_em: '2026-12-30T10:00:00Z',
    detalhe: { id: 'l' + i, titulo: 'Link ' + i,
      url: 'https://exemplo/' + i, usuario: 'patricia' } }));
  const fetchFake = async (url) => {
    chamadas += 1;
    const u = String(url);
    let dados = [];
    if (u.includes('/historico_eventos')) {
      const off = Number((u.match(/offset=(\d+)/) || [])[1] || 0);
      dados = eventos.slice(off, off + 500);
    }
    return { ok: true, status: 200, text: async () => JSON.stringify(dados) };
  };
  // Historico legado no arquivo: entra na mescla, nunca apagado.
  links.salvarLista({ id: 'patricia' },
    [{ id: 'leg1', titulo: 'Legado', url: 'https://exemplo/legado' }]);
  const deps = { env, fetch: fetchFake };
  const antes = links.__test.consultasDuraveis();
  const p1 = await links.listarAsync({ id: 'patricia' }, { pagina: 1, porPagina: 50 }, deps);
  const p2 = await links.listarAsync({ id: 'patricia' }, { pagina: 2, porPagina: 50 }, deps);
  const p3 = await links.listarAsync({ id: 'patricia' }, { pagina: 3, porPagina: 50 }, deps);
  assert.equal(p1.total, 121);
  assert.equal(p3.links.length, 21);
  assert.ok(p1.links.concat(p2.links, p3.links)
    .some((x) => x.titulo === 'Legado'), 'legado preservado');
  assert.equal(links.__test.consultasDuraveis() - antes, 1,
    '3 paginas = 1 consulta duravel (cache)');
  assert.ok(chamadas <= 2, 'sem reler historico por pagina: ' + chamadas);
  // Escrita invalida: proxima leitura reconsulta.
  await links.registrarEnviadaAsync({ id: 'patricia' },
    { titulo: 'Nova', link: 'https://exemplo/nova', aprovacaoId: 'apNova' },
    { env, fetch: async () => ({ ok: true, status: 200,
      text: async () => JSON.stringify([{ id: 'novo' }]) }) });
  await links.listarAsync({ id: 'patricia' }, { pagina: 1 }, deps);
  assert.equal(links.__test.consultasDuraveis() - antes, 2);
  // Arquivo legado intacto apos tudo.
  assert.equal(links.listar({ id: 'patricia' })[0].titulo, 'Legado');
});

test('operadores OS-002: mariana/rafael isolados em retomada, fila e links', async () => {
  for (const op of ['mariana', 'rafael']) {
    const itens = [item(op + '1', op, op + ':1', 'real'),
      item('outro1', op === 'mariana' ? 'rafael' : 'mariana', 'x:1', 'real')];
    const s = selecionarPendentesRetomada(itens, op, 'real');
    assert.deepEqual(s.pendentes.map((i) => i.id), [op + '1']);
    await links.registrarEnviadaAsync({ id: op },
      { titulo: 'De ' + op, link: 'https://exemplo/' + op,
        aprovacaoId: 'ap-' + op }, { env: {} });
  }
  assert.deepEqual(links.listar({ id: 'mariana' }).map((x) => x.titulo),
    ['De mariana']);
  assert.deepEqual(links.listar({ id: 'rafael' }).map((x) => x.titulo),
    ['De rafael']);
});

test('integrado interface/API + 40: desconexao apos 27, reinicio, retoma 13, zero duplicidade', async () => {
  // Motor com transporte simulado (mesmo processarLote da interface).
  const usuario = 'lucas-barbara';
  const banco = new Map();
  const repo = {
    async garantirItens(itens) {
      itens.forEach((it, i) => { if (!banco.has(it.id)) banco.set(it.id,
        { id: it.id, posicao: i, status: 'pendente', oferta: it.oferta, usuario }); });
      return itens.map((it) => banco.get(it.id));
    },
    async reivindicar(id) { const r = banco.get(id);
      if (r.status !== 'pendente') return false; r.status = 'enviando'; return true; },
    async atualizarItem(id, status) { banco.get(id).status = status; },
    async marcarDuvidosas() { banco.forEach((r) => {
      if (r.status === 'enviando') r.status = 'duvidosa'; }); },
    async contador() { return 0; }, async incrementarContador() { return 1; }
  };
  const itens = Array.from({ length: 40 }, (_, i) =>
    item('i' + i, usuario, usuario + ':lote40', 'real'));
  itens.forEach((it) => { it.oferta.aprovacaoId = 'ap40-' + it.id; });
  let fila = itens.map((it) => ({ aprovacaoId: it.oferta.aprovacaoId,
    p: { titulo: it.oferta.titulo, aprovacaoId: it.oferta.aprovacaoId } }));
  const enviados = [];
  const registrar = async (it, status) => {
    if (status !== 'enviada') return;
    await conciliarEnviadas(usuario, {
      itens: [{ status: 'enviada', usuario, oferta: it.oferta }],
      removerEnviadas: async (u, res) => {
        const rec = filaU.reconciliarResultados(fila, res);
        fila = rec.fila; return { removidas: rec.removidas }; },
      registrarLink: (u, r) => links.registrarEnviadaAsync(u, r, { env: {} })
    });
  };
  await processarLote({ itens, repositorio: repo, limiteDiario: 100,
    deveParar: () => (enviados.length >= 27 ? 'desconectado' : null),
    enviar: async (it) => { enviados.push(it.id); return { key: { id: it.id } }; },
    registrar });
  assert.equal(enviados.length, 27);
  assert.equal(fila.length, 13);
  // Reinicio do servidor: estado relido do banco persistido.
  await repo.marcarDuvidosas();
  const selecao = selecionarPendentesRetomada([...banco.values()], usuario, 'real');
  assert.equal(selecao.pendentes.length, 13);
  assert.equal(selecao.enviadasPreservadas, 27);
  await processarLote({
    itens: selecao.pendentes.map((i) => ({ id: i.id, oferta: i.oferta })),
    repositorio: repo, limiteDiario: 100,
    enviar: async (it) => { enviados.push(it.id); return { key: { id: it.id } }; },
    registrar });
  assert.equal(enviados.length, 40);
  assert.equal(new Set(enviados).size, 40, 'zero duplicidades');
  assert.equal(fila.length, 0);
  assert.equal(links.listar({ id: usuario })
    .filter((x) => String(x.aprovacaoId || '').startsWith('ap40-')).length, 40);

  // Fluxo efetivo da interface/API: servidor local homologacao.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'os003-lib-http-'));
  const salt = 'saltlib';
  const hash = crypto.scryptSync('senha-op-123', salt, 64).toString('hex');
  fs.writeFileSync(path.join(dir, 'contas.json'),
    JSON.stringify({ mariana: { senhaHash: salt + ':' + hash } }));
  const porta = 18779;
  const base = 'http://127.0.0.1:' + porta;
  const env = Object.assign({}, process.env, {
    PORT: String(porta), PANEL_PASSWORD: 'senha-admin-lib',
    CONTAS_ARQUIVO: path.join(dir, 'contas.json'), HOMOLOGACAO: '1',
    SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: '',
    LINKS_DIR: path.join(dir, 'links'),
    REGISTRO_OPERACIONAL_ARQUIVO: path.join(dir, 'registro.json'),
    NODE_ENV: 'test',
    NODE_PATH: [path.join(__dirname, '..', 'node_modules'),
      path.join(os.homedir(), 'workspace/agents/os002/repo/node_modules')]
      .join(path.delimiter) });
  const proc = spawn(process.execPath, ['server.js'],
    { cwd: path.join(__dirname, '..'), env, stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    let ok = false;
    for (let i = 0; i < 100 && !ok; i++) {
      try { const r = await fetch(base + '/saude'); ok = r.ok; } catch (e) {}
      if (!ok) await new Promise((r) => setTimeout(r, 200));
    }
    assert.ok(ok, 'servidor local subiu');
    const login = async (u, s) => {
      const r = await fetch(base + '/login', { method: 'POST',
        redirect: 'manual',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ usuario: u, senha: s }).toString() });
      const cookie = (r.headers.get('set-cookie') || '').split(';')[0];
      assert.ok(cookie.includes('affiliatesync_session='), 'login ' + u);
      return cookie;
    };
    const admin = await login('lucas-barbara', 'senha-admin-lib');
    const operadora = await login('mariana', 'senha-op-123');
    // Interface servida contem o botao Retomar pendentes.
    const js = await (await fetch(base + '/js/app/operacao.js',
      { headers: { cookie: admin } })).text();
    assert.match(js, /Retomar pendentes/);
    // API Meus Links paginada por operador.
    const ml = await (await fetch(base + '/api/meus-links?pagina=1&porPagina=2',
      { headers: { cookie: operadora } })).json();
    assert.equal(ml.ok, true);
    assert.equal(typeof ml.total, 'number');
    assert.ok(Array.isArray(ml.links) && ml.links.length <= 2);
    // API Retomar (admin): sem pendentes reais, nada e enviado.
    const ret = await fetch(base + '/api/whatsapp-auto/retomar',
      { method: 'POST', headers: { cookie: admin,
        'content-type': 'application/json' }, body: '{}' });
    const retJson = await ret.json().catch(() => ({}));
    assert.ok(ret.status === 200 || ret.status === 400 || ret.status === 409,
      'retomar respondeu ' + ret.status);
    if (ret.status === 200) {
      assert.equal(retJson.retomada.iniciada, false);
    }
    // Operadora retoma somente o proprio lote (sem pendentes: nada sai).
    const retOp = await fetch(base + '/api/whatsapp-auto/retomar',
      { method: 'POST', headers: { cookie: operadora,
        'content-type': 'application/json' }, body: '{}' });
    const retOpJson = await retOp.json().catch(() => ({}));
    assert.equal(retOp.status, 200, 'operadora retoma o proprio lote');
    assert.equal(retOpJson.retomada.iniciada, false);
  } finally {
    proc.kill('SIGTERM');
  }
});
