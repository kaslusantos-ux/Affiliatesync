'use strict';
// OS-003 ajustes sobre 8dd7fac: retomada efetiva, conciliacao duravel
// no servidor, Meus Links duravel/paginado sem descarte.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
process.env.LINKS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'os003-ajustes-links-'));
const { processarLote } = require('../loteEstado');
const filaU = require('../filaUsuario');
const links = require('../linksUsuario');
const { selecionarPendentesRetomada, conciliarEnviadas } =
  require('../conciliacaoLote');
const raiz = path.join(__dirname, '..');
const ler = (f) => fs.readFileSync(path.join(raiz, f), 'utf8');

function repoFake() {
  const banco = new Map();
  return {
    banco, _c: 0,
    async garantirItens(itens) {
      itens.forEach((it, i) => {
        if (!banco.has(it.id)) {
          banco.set(it.id, {
            id: it.id, posicao: i, status: 'pendente',
            oferta: it.oferta, usuario: it.oferta._usuario
          });
        }
      });
      return itens.map((it) => banco.get(it.id));
    },
    async reivindicar(id) {
      const r = banco.get(id);
      if (!['pendente', 'erro', 'simulada'].includes(r.status)) return false;
      r.status = 'enviando'; return true;
    },
    async atualizarItem(id, status) { banco.get(id).status = status; },
    async marcarDuvidosas() {
      let n = 0;
      banco.forEach((r) => { if (r.status === 'enviando') { r.status = 'duvidosa'; n++; } });
      return n;
    },
    async contador() { return this._c; },
    async incrementarContador() { return ++this._c; },
    listar(usuario) {
      return [...banco.values()].filter((i) => i.usuario === usuario);
    }
  };
}

test('integrado 40: interrompe apos 27, Retomar recupera so as 13 pendentes, sem selecao manual', async () => {
  const usuario = 'lucas-barbara';
  const itens = Array.from({ length: 40 }, (_, i) => ({
    id: 'item-' + i,
    oferta: {
      _usuario: usuario, _loteId: usuario + ':2026-12-30T16:00',
      _destinoJid: 'grupo@g.us', aprovacaoId: 'ap' + i,
      titulo: 'Produto ' + i, linkAfiliado: 'https://exemplo/' + i, preco: 10 + i
    }
  }));
  const repo = repoFake();
  const enviados = [];
  // Fila de aprovadas no servidor (fake persistido entre "reinicios").
  let filaServidor = itens.map((it) => ({
    aprovacaoId: it.oferta.aprovacaoId, selecionada: true,
    p: { titulo: it.oferta.titulo, aprovacaoId: it.oferta.aprovacaoId }
  }));
  const depsConciliacao = {
    listarItens: async (u) => repo.listar(u).filter((i) => i.status === 'enviada'),
    removerEnviadas: async (u, resultados) => {
      const rec = filaU.reconciliarResultados(filaServidor, resultados);
      filaServidor = rec.fila;
      return { removidas: rec.removidas };
    },
    registrarLink: (u, r) => links.registrarEnviadaAsync(u, r, { env: {} })
  };

  // 1) Lote interrompido (desconexao/pausa) apos 27 confirmados.
  //    Conciliacao por item no servidor, sem navegador.
  await processarLote({
    itens, repositorio: repo, limiteDiario: 100, dia: '2026-12-30',
    deveParar: () => (enviados.length >= 27 ? 'pausado' : null),
    enviar: async (it) => { enviados.push(it.id); return { key: { id: 'm-' + it.id } }; },
    registrar: async (it, status) => {
      if (status === 'enviada') {
        await conciliarEnviadas(usuario, Object.assign({}, depsConciliacao, {
          itens: [{ status: 'enviada', usuario, oferta: it.oferta }]
        }));
      }
    }
  });
  assert.equal(enviados.length, 27);
  assert.equal(filaServidor.length, 13, 'enviadas sairam da fila no servidor');
  assert.equal(links.listar({ id: usuario }).length, 27);

  // 2) "Reinicio do servidor": nova leitura do estado persistido +
  //    conciliacao de recuperacao (idempotente, nao duplica).
  await repo.marcarDuvidosas();
  const rec1 = await conciliarEnviadas(usuario, depsConciliacao);
  assert.equal(rec1.enviadas, 27);
  assert.equal(filaServidor.length, 13);
  assert.equal(links.listar({ id: usuario }).length, 27);

  // 3) Botao Retomar: selecao automatica so dos pendentes do lote.
  const selecao = selecionarPendentesRetomada(repo.listar(usuario), usuario);
  assert.equal(selecao.pendentes.length, 13);
  assert.equal(selecao.enviadasPreservadas, 27);
  const itensRetomada = selecao.pendentes.map((i) => ({ id: i.id, oferta: i.oferta }));
  await processarLote({
    itens: itensRetomada, repositorio: repo, limiteDiario: 100, dia: '2026-12-30',
    enviar: async (it) => { enviados.push(it.id); return { key: { id: 'm-' + it.id } }; },
    registrar: async (it, status) => {
      if (status === 'enviada') {
        await conciliarEnviadas(usuario, Object.assign({}, depsConciliacao, {
          itens: [{ status: 'enviada', usuario, oferta: it.oferta }]
        }));
      }
    }
  });
  assert.equal(enviados.length, 40);
  assert.equal(new Set(enviados).size, 40, 'zero duplicadas');
  assert.equal(filaServidor.length, 0);
  assert.equal(links.listar({ id: usuario }).length, 40);
  // Retomar de novo: nenhum pendente, nada reenviado.
  assert.equal(selecionarPendentesRetomada(repo.listar(usuario), usuario)
    .pendentes.length, 0);
});

test('duvidosa/erro/enviando preservados; outro lote e outro operador fora da retomada', () => {
  const itens = [
    { id: 'a', posicao: 0, status: 'enviada', usuario: 'mariana', oferta: { _usuario: 'mariana', _loteId: 'mariana:1', _modo: 'real', _destinoJid: 'grupo@g.us' } },
    { id: 'b', posicao: 1, status: 'duvidosa', usuario: 'mariana', oferta: { _usuario: 'mariana', _loteId: 'mariana:1', _modo: 'real', _destinoJid: 'grupo@g.us' } },
    { id: 'c', posicao: 2, status: 'erro', usuario: 'mariana', oferta: { _usuario: 'mariana', _loteId: 'mariana:1', _modo: 'real', _destinoJid: 'grupo@g.us' } },
    { id: 'd', posicao: 3, status: 'pendente', usuario: 'mariana', oferta: { _usuario: 'mariana', _loteId: 'mariana:1', _modo: 'real', _destinoJid: 'grupo@g.us' } },
    { id: 'e', posicao: 0, status: 'pendente', usuario: 'rafael', oferta: { _usuario: 'rafael', _loteId: 'rafael:9', _modo: 'real', _destinoJid: 'grupo@g.us' } },
    { id: 'f', posicao: 0, status: 'pendente', usuario: 'mariana', oferta: { _usuario: 'mariana', _loteId: 'mariana:0', _modo: 'real', _destinoJid: 'grupo@g.us' } }
  ];
  const s = selecionarPendentesRetomada(itens, 'mariana');
  assert.deepEqual(s.pendentes.map((i) => i.id), ['d']);
  assert.equal(s.duvidosasPreservadas, 1);
  assert.equal(s.contagem.erro, 1);
});

test('Meus Links sem descarte apos 500 e paginacao com total', async () => {
  const u = { id: 'patricia' };
  const lista = Array.from({ length: 620 }, (_, i) => ({
    id: 'l' + i, titulo: 'Link ' + i, url: 'https://exemplo/' + i, origem: 'manual'
  }));
  links.salvarLista(u, lista);
  assert.equal(links.listar(u).length, 620, 'nenhum registro descartado');
  const p1 = await links.listarAsync(u, { pagina: 1, porPagina: 50 }, { env: {} });
  assert.equal(p1.total, 620);
  assert.equal(p1.totalPaginas, 13);
  assert.equal(p1.links.length, 50);
  assert.equal(p1.temProxima, true);
  const p13 = await links.listarAsync(u, { pagina: 13, porPagina: 50 }, { env: {} });
  assert.equal(p13.links.length, 20);
  assert.equal(p13.temProxima, false);
  // 621o registro (envio confirmado) tambem nao e descartado.
  await links.registrarEnviadaAsync(u,
    { titulo: 'Novo', link: 'https://exemplo/novo', aprovacaoId: 'apNovo' },
    { env: {} });
  assert.equal(links.listar(u).length, 621);
  // Isolamento: outro operador nao ve nada.
  assert.equal(links.listar({ id: 'rafael' }).length, 0);
});

test('Meus Links duravel: eventos + lote_itens + legado, dedupe, exclusao, isolamento', async () => {
  const env = { SUPABASE_URL: 'https://fake.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'chave-teste' };
  const eventos = [
    { id: 'e1', tipo: 'meus_link', usuario: 'mariana', criado_em: '2026-12-30T10:00:00Z',
      detalhe: { id: 'm1', titulo: 'Manual', url: 'https://exemplo/m1', usuario: 'mariana', origem: 'manual' } },
    { id: 'e2', tipo: 'meus_link', usuario: 'mariana', criado_em: '2026-12-30T11:00:00Z',
      detalhe: { id: 's1', titulo: 'Enviada', url: 'https://exemplo/s1', aprovacaoId: 'apS1', usuario: 'mariana', origem: 'envio-confirmado' } },
    { id: 'e3', tipo: 'meus_link_excluido', usuario: 'mariana', criado_em: '2026-12-30T12:00:00Z',
      detalhe: { id: 'm1', usuario: 'mariana' } },
    { id: 'e4', tipo: 'meus_link', usuario: 'rafael', criado_em: '2026-12-30T10:00:00Z',
      detalhe: { id: 'r1', titulo: 'Do Rafael', url: 'https://exemplo/r1', usuario: 'rafael' } }
  ];
  const loteItens = [
    // mesma enviada do evento e2: nao duplica
    { id: 'i1', status: 'enviada', usuario: 'mariana', enviado_em: '2026-12-30T11:00:00Z',
      oferta: { titulo: 'Enviada', linkAfiliado: 'https://exemplo/s1', aprovacaoId: 'apS1' } },
    // enviada antiga, so no registro operacional: entra no historico
    { id: 'i2', status: 'enviada', usuario: 'mariana', enviado_em: '2026-12-29T11:00:00Z',
      oferta: { titulo: 'Antiga', linkAfiliado: 'https://exemplo/antiga', aprovacaoId: 'apAntiga' } }
  ];
  const fetchFake = async (url) => {
    const u = String(url);
    let dados = [];
    if (u.includes('/historico_eventos')) {
      dados = eventos.filter((e) => u.includes('usuario=eq.mariana')
        ? e.usuario === 'mariana' : e.usuario === 'rafael');
    } else if (u.includes('/lote_itens')) {
      dados = u.includes('usuario=eq.mariana') ? loteItens : [];
    }
    return { ok: true, status: 200, text: async () => JSON.stringify(dados) };
  };
  const deps = { env, fetch: fetchFake };
  const lista = await links.listarDuravel({ id: 'mariana' }, deps);
  assert.deepEqual(lista.map((x) => x.titulo).sort(), ['Antiga', 'Enviada']);
  const pagina = await links.listarAsync({ id: 'mariana' },
    { pagina: 1, porPagina: 1 }, deps);
  assert.equal(pagina.total, 2);
  assert.equal(pagina.duravel, true);
  assert.equal(pagina.fonte, 'supabase');
  const doRafael = await links.listarDuravel({ id: 'rafael' }, deps);
  assert.deepEqual(doRafael.map((x) => x.titulo), ['Do Rafael']);
});

test('fluxo da interface: Retomar em Em andamento, rota por operador, paginacao visivel', () => {
  const operacao = ler('public/js/app/operacao.js');
  const andamento = operacao.slice(operacao.indexOf('var andamento'),
    operacao.indexOf('var historico'));
  assert.match(andamento, /data-action="lote-retomar">Retomar pendentes</);
  assert.match(operacao, /retomada/);
  assert.match(operacao, /sem selecao manual|sem reenviar/);
  const server = ler('server.js');
  assert.match(server, /retomarLote\(loginAtual\(req\)\)/);
  const gestao = ler('public/js/app/gestao.js');
  assert.match(gestao, /links-pagina-proxima/);
  assert.match(gestao, /sem descarte/);
  const wa = ler('whatsappAuto.js');
  assert.match(wa, /selecionarPendentesRetomada/);
  assert.match(wa, /destino_retomada_nao_comprovado/);
  assert.match(wa, /conciliarEnviadasServidor/);
  assert.doesNotMatch(ler('linksUsuario.js'), /slice\(0, 500\)/);
});
