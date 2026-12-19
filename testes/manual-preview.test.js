const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const whatsappAuto = require('../whatsappAuto');

const index = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const filaUsuario = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'fila-usuario.js'), 'utf8');
const loteAtual = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'lote-atual.js'), 'utf8');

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
  assert.match(index, /onclick="garimpoRealEnviar\(\$\{i\}\)"/);
  assert.match(index, /Enviar com foto/);
  assert.match(index, /onclick="filaAprovadasAlternar\(\$\{i\}\)"/);
  assert.match(index, /Marcar enviada/);
  assert.match(index, /function filaAprovadasAlternar\(i\)/);
  assert.match(index, /function mensagemErroAmigavel\(e\)/);
  assert.doesNotMatch(index, /alert\(mensagemErroAmigavel/);
  assert.doesNotMatch(index, /if\(!confirm\('Enviar esta oferta com preview/);
});

test('confirmacao individual usa modal proprio com destino e preview', () => {
  assert.match(index, /function confirmarEnvioPreview\(destino,oferta\)/);
  assert.match(index, /modalConfirmarEnvioPreview/);
  assert.match(index, /preview clicável/);
  assert.match(index, /modal-envio-cancelar[^>]*>Cancelar/);
  assert.match(index, /modal-envio-confirmar[^>]*>Enviar/);
  assert.match(index, /function avisoEnvioPreview\(titulo,mensagem\)/);
});

test('sucesso remove da fila e erro permanece', () => {
  assert.match(index, /f\.splice\(i,1\);filaAprovadasSalvar\(f\);renderFilaAprovadas\(\);/);
  assert.match(index, /function loteRemoverAtualAposEnvio\(\)/);
  assert.match(index, /if\(d\)loteRemoverAtualAposEnvio\(\);/);
  assert.match(index, /if\(it\)fila\.splice\(fila\.indexOf\(it\),1\);/);
  assert.doesNotMatch(index, /setTimeout\(function\(\)\{renderFilaAprovadas\(\);\},10000\)/);
});

test('fila e painel atualizam em tempo real sem refresh', () => {
  assert.match(filaUsuario, /function sincronizarTempoReal\(\)/);
  assert.match(filaUsuario, /setInterval\(sincronizarTempoReal, 5000\)/);
  assert.match(filaUsuario, /window\.renderFilaAprovadas/);
  assert.match(loteAtual, /window\.loteAtualAtualizar = atualizar/);
  assert.match(loteAtual, /setInterval\(atualizar, 5000\)/);
});

test('envio manual exige WhatsApp conectado e destino explicito', async () => {
  assert.equal(typeof whatsappAuto.enviarOfertaPreview, 'function');
  await assert.rejects(
    () => whatsappAuto.enviarOfertaPreview({ titulo: 'Teste' }, { grupoJid: '123@g.us', grupoNome: 'AffiliateSync_TESTE' }),
    /desconectado|Destino|Grupo/
  );
});
