const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const raiz = path.join(__dirname, '..');
function ler(rel) { return fs.readFileSync(path.join(raiz, rel), 'utf8'); }
function vivos() {
  const js = fs.readdirSync(path.join(raiz, 'public', 'js')).filter((n) => n.endsWith('.js')).map((n) => 'public/js/' + n);
  const app = fs.readdirSync(path.join(raiz, 'public', 'js', 'app')).filter((n) => n.endsWith('.js')).map((n) => 'public/js/app/' + n);
  return ['public/index.html', ...js, ...app];
}
function funcaoAntes(texto, pos) {
  const antes = texto.slice(0, pos);
  const re = /(async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/g;
  let m, ultimo = 'sem-funcao';
  while ((m = re.exec(antes))) ultimo = (m[1] ? 'async ' : '') + m[2];
  return ultimo;
}

test('interface nao usa alert, confirm ou prompt do navegador', () => {
  const achados = [];
  for (const rel of vivos()) {
    const texto = ler(rel);
    texto.split('\n').forEach((linha, i) => {
      if (/\b(alert|confirm|prompt)\s*\(/.test(linha)) achados.push(rel + ':' + (i + 1) + ' ' + linha.trim().slice(0, 160));
    });
  }
  assert.equal(achados.length, 0, 'Use a caixinha padrao:\n' + achados.join('\n'));
});

test('scripts da nova interface tem sintaxe valida e shell minimo', () => {
  const html = ler('public/index.html');
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)/);
  for (const rel of vivos().filter((x) => x.endsWith('.js'))) {
    new vm.Script(ler(rel), { filename: rel });
  }
  assert.match(html, /css\/prototipo\.css/);
  assert.match(html, /js\/app\/core\.js/);
});

test('modal do prototipo, Garimpo, nome completo e padroes travados', () => {
  const core = ler('public/js/app/core.js');
  const operacao = ler('public/js/app/operacao.js');
  assert.ok(core.includes('function aviso('), 'aviso');
  assert.ok(core.includes('function confirmar('), 'confirmar');
  assert.ok(core.includes('Descontinhos da Babi'), 'nome completo');
  assert.ok(operacao.indexOf('Buscar pelo link') < operacao.indexOf('Buscar pela loja'));
  assert.ok(fs.existsSync(path.join(raiz, 'public/css/prototipo.css')));
  const doc = ler('docs/PADROES-APROVADOS.md');
  for (const trecho of ['Sem deploy com lote ativo', 'Preview clicável', 'Fila no servidor', 'Misturar', 'Busca por link', 'Destino de envio sempre explícito', 'Descontinhos da Babi']) assert.ok(doc.includes(trecho), 'doc: ' + trecho);
});
