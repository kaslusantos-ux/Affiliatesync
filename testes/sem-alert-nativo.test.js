const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

function arquivos(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? arquivos(p) : [p];
  });
}

test('interface nao usa alert, confirm ou prompt do navegador', () => {
  const achados = [];
  for (const arq of arquivos(path.join(__dirname, '..', 'public'))) {
    if (!/\.(html|js)$/.test(arq)) continue;
    const texto = fs.readFileSync(arq, 'utf8');
    texto.split('\n').forEach((linha, i) => {
      if (/\b(alert|confirm|prompt)\s*\(/.test(linha)) {
        achados.push(path.basename(arq) + ':' + (i + 1) + ' ' + linha.trim().slice(0, 220));
      }
    });
  }
  assert.deepEqual(achados, [], 'Use a caixinha padrao:\n' + achados.join('\n'));
});

test('caixinha padrao e ordem do Garimpo existem', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  assert.match(html, /function avisoCaixinha\(/);
  assert.match(html, /function confirmarCaixinha\(/);
  const btnLoja = html.indexOf('onclick="buscarLojaGarimpo()">');
  const campoLoja = html.indexOf('placeholder="Nome da loja na Shopee"');
  assert.ok(btnLoja > -1 && campoLoja > btnLoja, 'Buscar pela loja deve vir antes do campo nome da loja');
});
