const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const raiz = path.join(__dirname, '..');
function arquivos(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? arquivos(p) : [p];
  });
}
function ler(rel) { return fs.readFileSync(path.join(raiz, rel), 'utf8'); }

test('interface nao usa alert, confirm ou prompt do navegador', () => {
  const achados = [];
  for (const arq of arquivos(path.join(raiz, 'public'))) {
    if (!/\.(html|js)$/.test(arq)) continue;
    fs.readFileSync(arq, 'utf8').split('\n').forEach((linha, i) => {
      if (/\b(alert|confirm|prompt)\s*\(/.test(linha)) achados.push(path.relative(raiz, arq) + ':' + (i + 1) + ' ' + linha.trim().slice(0, 200));
    });
  }
  assert.equal(achados.length, 0, 'Use a caixinha padrao:\n' + achados.join('\n'));
});

test('caixinha padrao, Garimpo e nome completo travados', () => {
  const html = ler('public/index.html');
  assert.ok(html.includes('function avisoCaixinha('), 'avisoCaixinha');
  assert.ok(html.includes('function confirmarCaixinha('), 'confirmarCaixinha');
  assert.ok(html.includes('Descontinhos da Babi'), 'nome completo');
  const btnLoja = html.indexOf('onclick="buscarLojaGarimpo()">');
  const campoLoja = html.indexOf('placeholder="Nome da loja na Shopee"');
  assert.ok(btnLoja > -1 && campoLoja > btnLoja, 'Buscar pela loja logo abaixo do Buscar pelo link e antes do campo nome da loja');
  for (const css of ['public/css/celular.css', 'public/css/tablet.css', 'public/css/notebook.css']) assert.ok(fs.existsSync(path.join(raiz, css)), css);
  assert.ok(ler('docs/PADROES-APROVADOS.md').includes('Sem deploy com lote ativo'), 'documento de padroes');
});
