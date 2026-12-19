const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const raiz = path.join(__dirname, '..');
function ler(rel) { return fs.readFileSync(path.join(raiz, rel), 'utf8'); }
function vivos() {
  const js = fs.readdirSync(path.join(raiz, 'public', 'js')).filter((n) => n.endsWith('.js')).map((n) => 'public/js/' + n);
  return ['public/index.html', ...js];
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

test('scripts inline do index tem sintaxe valida', () => {
  const html = ler('public/index.html');
  const naoAsync = [];
  html.split('\n').forEach((linha, i) => {
    if (/await (confirmar|pedir|naoConfirmou)Caixinha\(/.test(linha)) {
      const pos = html.split('\n').slice(0, i).join('\n').length + 1 + linha.indexOf('await');
      const f = funcaoAntes(html, pos);
      if (!f.startsWith('async ')) naoAsync.push((i + 1) + ' [' + f + '] ' + linha.trim().slice(0, 140));
    }
  });
  assert.equal(naoAsync.length, 0, 'Funcoes com await da caixinha precisam ser async:\n' + naoAsync.join('\n'));
  const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g;
  let m, n = 0;
  while ((m = re.exec(html))) { if (m[1].trim()) { try { new vm.Script(m[1], { filename: 'index-inline-' + n + '.js' }); } catch (e) { assert.fail('TRECHO ' + m[1].split(String.fromCharCode(10)).slice(9465,9495).join(' /// '),(String(e.stack || e).slice(0, 900))); } n++; } }
  assert.ok(n > 0, 'scripts inline');
});

test('caixinha padrao, Garimpo, nome completo e padroes travados', () => {
  const html = ler('public/index.html');
  assert.ok(html.includes('function avisoCaixinha('), 'avisoCaixinha');
  assert.ok(html.includes('function confirmarCaixinha('), 'confirmarCaixinha');
  assert.ok(html.includes('function pedirCaixinha('), 'pedirCaixinha');
  assert.ok(html.includes('Descontinhos da Babi'), 'nome completo');
  const btnLoja = html.indexOf('onclick="buscarLojaGarimpo()">');
  const campoLoja = html.indexOf('placeholder="Nome da loja na Shopee"');
  assert.ok(btnLoja > -1 && campoLoja > btnLoja, 'Buscar pela loja abaixo do Buscar pelo link, antes do campo nome da loja');
  for (const css of ['public/css/celular.css', 'public/css/tablet.css', 'public/css/notebook.css']) assert.ok(fs.existsSync(path.join(raiz, css)), css);
  const doc = ler('docs/PADROES-APROVADOS.md');
  for (const trecho of ['Sem deploy com lote ativo', 'Preview clicável', 'Fila no servidor', 'Misturar', 'Busca por link', 'Destino de envio sempre explícito', 'Descontinhos da Babi']) assert.ok(doc.includes(trecho), 'doc: ' + trecho);
});
