'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const raiz = path.join(__dirname, '..');
const ler = (p) => fs.readFileSync(path.join(raiz, p), 'utf8');
test('resumo do lote explica limite diario sem falha silenciosa', () => {
  const servidor = ler('whatsappAuto.js');
  assert.match(servidor, /resumoFeedbackLote/);
  assert.match(servidor, /Nada foi enviado: limite diario atingido/);
  assert.match(servidor, /restantesHoje/);
  assert.match(servidor, /mensagem: resumo\.mensagem/);
});
test('tela avisa selecionadas, limite e restantes antes de disparar', () => {
  const tela = ler('public/index.html');
  assert.match(tela, /Nada foi enviado: limite diário atingido/);
  assert.match(tela, /Restantes hoje/);
  assert.match(tela, /motivosLote/);
  assert.match(tela, /__waAutoFeedbackHtml/);
});
test('celular empilha horario e Agendar lote sem sobreposicao', () => {
  const css = ler('public/css/celular.css');
  assert.match(css, /fila-controles:has\(#loteHorario\)/);
  assert.match(css, /grid-template-columns:minmax\(0,1fr\)!important/);
  assert.match(css, /min-height:48px!important/);
});
