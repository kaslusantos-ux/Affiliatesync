const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const whatsappAuto = require('../whatsappAuto');

const index = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

test('garimpo por link entra na criacao da fila aprovada', () => {
  assert.match(index, /garimpoRealSelecionado:checked/);
  assert.match(index, /window\.garimpoRealProdutos/);
});

test('envios manuais individuais usam preview Baileys, nao foto compartilhada', () => {
  assert.match(index, /function garimpoRealEnviar\(i\)\{enviarPreviewFila\(i\);\}/);
  assert.match(index, /enviarPreviewManual\(oferta,'lote-assistido'\)/);
  assert.match(index, /onclick="enviarPreviewGerador\(\)"/);
  assert.match(index, /\/api\/whatsapp-auto\/enviar-manual-preview/);
  assert.match(server, /\/api\/whatsapp-auto\/enviar-manual-preview/);
});

test('botoes da fila nao chamam funcao ausente nem mostram erro tecnico', () => {
  assert.doesNotMatch(index, /garimpoRealMarcar/);
  assert.match(index, /onclick="garimpoRealEnviar\(\$\{i\}\)"[^>]*>Enviar com foto/);
  assert.match(index, /onclick="filaAprovadasAlternar\(\$\{i\}\)"[^>]*>Marcar enviada/);
  assert.match(index, /function filaAprovadasAlternar\(i\)/);
  assert.match(index, /f\[i\]\.estado='enviada';filaAprovadasSalvar\(f\);renderFilaAprovadas\(\);/);
  assert.match(index, /function mensagemErroAmigavel\(e\)/);
  assert.doesNotMatch(index, /alert\(e\.message\|\|'Nao foi possivel enviar com preview\.'\)/);
});

test('envio manual exige WhatsApp conectado e destino explicito', async () => {
  assert.equal(typeof whatsappAuto.enviarOfertaPreview, 'function');
  await assert.rejects(
    () => whatsappAuto.enviarOfertaPreview({ titulo: 'Teste' }, { grupoJid: '123@g.us', grupoNome: 'AffiliateSync_TESTE' }),
    /desconectado|Destino|Grupo/
  );
});
