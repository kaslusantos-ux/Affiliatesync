const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const html = fs.readFileSync('public/index.html', 'utf8');
const inicio = html.indexOf('/* BACKUP_FILA_INICIO */');
const fim = html.indexOf('/* BACKUP_FILA_FIM */');
assert.ok(inicio >= 0 && fim > inicio, 'bloco do backup deve existir');
const bloco = html.slice(inicio, fim);
const api = vm.runInNewContext(bloco + ';({ montarBackupFilaAparelho, nomeArquivoBackupFila });');
const normalizar = (valor) => JSON.parse(JSON.stringify(valor));

test('monta backup por allowlist, sem comissão nem segredos', () => {
  const backup = normalizar(api.montarBackupFilaAparelho({
    exportadoEm: '2026-12-17T13:05:00.000Z',
    conta: { id: 'conta-teste', nome: 'Conta Teste', senha: 'SEGREDO-SENHA', token: 'SEGREDO-TOKEN', plano: 'pro', logo: 'x' },
    agendamento: { horario: '2026-12-17T18:00:00.000Z', alertado: true, jid: 'SEGREDO-JID', chave: 'SEGREDO-CHAVE' },
    intervaloSegundos: 45,
    sessao: { token: 'SEGREDO-SESSAO' },
    usuarios: [{ id: 'outra', nome: 'Outra Conta', senha: 'SEGREDO-OUTRA' }],
    tenantProfile: { qr: 'SEGREDO-QR' },
    fila: [
      {
        p: {
          itemId: '123', productName: 'Produto Teste', price: 49.9, priceMin: 49.9, priceMax: 59.9,
          priceDiscountRate: 17, imageUrl: 'https://exemplo.test/foto.jpg',
          offerLink: 'https://exemplo.test/oferta', productLink: 'https://exemplo.test/produto',
          shopId: 'loja-1', shopName: 'Loja Teste', ratingStar: 4.8, sales: 120,
          commission: 9.99, commissionRate: 0.2, score: 99, token: 'SEGREDO-PRODUTO',
          credenciais: { chave: 'SEGREDO-CREDENCIAL' }
        },
        msg: 'Mensagem da oferta', estado: 'pendente', criadaEm: '2026-12-17T12:00:00.000Z', selecionada: true,
        jid: 'SEGREDO-JID-ITEM', hash: 'SEGREDO-HASH'
      },
      {
        p: { itemId: '456', productName: 'Segundo Produto', price: 10, offerLink: 'https://exemplo.test/2', commission: 1 },
        msg: 'Segunda mensagem', estado: 'enviada', criadaEm: 123456, selecionada: false
      }
    ]
  }));

  assert.equal(backup.tipo, 'affiliatesync-fila-aparelho');
  assert.equal(backup.versao, 1);
  assert.equal(backup.exportadoEm, '2026-12-17T13:05:00.000Z');
  assert.equal(backup.origem, 'fila-local');
  assert.deepEqual(backup.conta, { id: 'conta-teste', nome: 'Conta Teste' });
  assert.deepEqual(backup.agendamento, { horario: '2026-12-17T18:00:00.000Z', alertado: true });
  assert.equal(backup.intervaloSegundos, 45);
  assert.deepEqual(backup.contagens, { total: 2, selecionadas: 1, pendentes: 1, enviando: 0, enviadas: 1, erros: 0, outrosEstados: 0 });
  assert.deepEqual(Object.keys(backup.fila[0]), ['p', 'msg', 'estado', 'criadaEm', 'selecionada', 'selecionadaEm', 'aprovacaoId', 'aprovacaoVersao', 'precoSnapshot', 'mensagemAprovada']);
  assert.equal(backup.fila[0].p.productName, 'Produto Teste');
  assert.equal(backup.fila[0].p.offerLink, 'https://exemplo.test/oferta');
  assert.equal(backup.fila[0].p.shopName, 'Loja Teste');
  const texto = JSON.stringify(backup);
  for (const proibido of ['SEGREDO', 'commission', 'commissionRate', 'score', 'sessao', 'usuarios', 'tenantProfile', 'Outra Conta', 'jid', 'hash', 'credenciais', 'qr']) {
    assert.ok(!texto.includes(proibido), 'backup não deve conter ' + proibido);
  }
});

test('fila vazia gera arquivo válido com contagens zero', () => {
  const backup = normalizar(api.montarBackupFilaAparelho({ exportadoEm: '2026-12-17T13:05:00.000Z', fila: [] }));
  assert.deepEqual(backup.fila, []);
  assert.deepEqual(backup.contagens, { total: 0, selecionadas: 0, pendentes: 0, enviando: 0, enviadas: 0, erros: 0, outrosEstados: 0 });
  assert.equal(backup.conta, null);
  assert.equal(backup.agendamento, null);
  assert.equal(backup.intervaloSegundos, null);
  assert.doesNotThrow(() => JSON.parse(JSON.stringify(backup)));
});

test('nome do arquivo segue affiliatesync-fila-aparelho-AAAAMMDD-HHMM.json', () => {
  assert.equal(api.nomeArquivoBackupFila(new Date(2026, 11, 17, 10, 5)), 'affiliatesync-fila-aparelho-20261217-1005.json');
});

test('seção fica entre Integrações reais e Sessão neste aparelho, sem envio nem alteração da fila', () => {
  const integracoes = html.indexOf('Integrações reais');
  const backup = html.indexOf('Backup neste aparelho');
  const sessao = html.indexOf('Sessão neste aparelho');
  assert.ok(integracoes >= 0 && integracoes < backup && backup < sessao);
  assert.ok(html.includes('Baixa um arquivo com ofertas, links e status salvos neste aparelho. Não envia nada.'));
  assert.ok(html.includes('onclick="baixarBackupFilaAparelho()">Exportar fila deste aparelho</button>'));
  assert.ok(!/fetch\s*\(|XMLHttpRequest|sendBeacon|localStorage\.(setItem|removeItem|clear)/.test(bloco));
  assert.ok(!bloco.includes('affiliatesyncSessaoLocalV1'));
});
