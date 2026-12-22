/* Bloco A (22/12/2026) - base aprovada 20/12 em homologacao.
   Base: commit 666e7914a7cefdefc1b275d1a80f36353fadf65e, tag ui-aprovada-20261220.
   Travas: hash de tablet.css e notebook.css (mudanca so com aprovacao do Lucas
   e atualizacao deliberada do hash neste teste) e escopo de cada ambiente:
   toda regra de topo de cada CSS fica dentro da faixa @media exclusiva do
   aparelho ou sob o seletor raiz html[data-ambiente="<aparelho>"].
   Rodar: node --test testes/bloco-a-base-aprovada.test.js (CI roda testes/). */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const raiz = path.join(__dirname, '..');
function ler(p) { return fs.readFileSync(path.join(raiz, p), 'utf8'); }
function sha256(p) {
  return crypto.createHash('sha256').update(fs.readFileSync(path.join(raiz, p))).digest('hex');
}

test('hash travado: tablet.css e notebook.css iguais a base aprovada 20/12', () => {
  assert.strictEqual(
    sha256('public/css/tablet.css'),
    '79e7b70dd3b5311eb26f6298f64f373af2452f56775954638138eb9980a49bb1',
    'tablet.css mudou: so com aprovacao do Lucas e novo hash deliberado aqui'
  );
  assert.strictEqual(
    sha256('public/css/notebook.css'),
    '73227e6aec256717e58de772f4582e1e38038dbe00e5b87176adb1e484b33e5e',
    'notebook.css mudou: so com aprovacao do Lucas e novo hash deliberado aqui'
  );
});

/* Preludios das regras de topo (fora de qualquer bloco). */
function preludiosDeTopo(css) {
  const semComentarios = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const preludios = [];
  let profundidade = 0;
  let inicio = 0;
  for (let i = 0; i < semComentarios.length; i++) {
    const ch = semComentarios[i];
    if (ch === '{') {
      if (profundidade === 0) preludios.push(semComentarios.slice(inicio, i).trim());
      profundidade++;
    } else if (ch === '}') {
      profundidade--;
      if (profundidade === 0) inicio = i + 1;
    }
  }
  assert.strictEqual(profundidade, 0, 'chaves desbalanceadas');
  return preludios.filter(Boolean);
}

const ambientes = {
  celular: {
    arquivo: 'public/css/celular.css',
    mediaOk: (p) => {
      const m = p.match(/^@media\s*\(\s*max-width:\s*(\d+)px\s*\)$/);
      return !!m && Number(m[1]) <= 640;
    }
  },
  tablet: {
    arquivo: 'public/css/tablet.css',
    mediaOk: (p) => /^@media/.test(p) && (p.includes('min-width:641px') || p.includes('min-width: 641px'))
  },
  notebook: {
    arquivo: 'public/css/notebook.css',
    mediaOk: (p) => /^@media/.test(p) && (p.includes('min-width:1181px') || p.includes('min-width: 1181px') || p.includes('min-width:1367px') || p.includes('min-width: 1367px'))
  }
};

for (const [ambiente, cfg] of Object.entries(ambientes)) {
  test('escopo ' + ambiente + ': nenhuma regra fora da faixa/seletor raiz', () => {
    const preludios = preludiosDeTopo(ler(cfg.arquivo));
    assert.ok(preludios.length > 0, cfg.arquivo + ' sem regras');
    for (const preludio of preludios) {
      if (preludio.startsWith('@media')) {
        assert.ok(cfg.mediaOk(preludio), cfg.arquivo + ': @media fora da faixa exclusiva: ' + preludio);
      } else {
        const seletores = preludio.split(',').map((s) => s.trim()).filter(Boolean);
        for (const seletor of seletores) {
          assert.ok(
            seletor.startsWith('html[data-ambiente="' + ambiente + '"]'),
            cfg.arquivo + ': seletor sem raiz do ambiente: ' + seletor
          );
        }
      }
    }
  });
}

test('index da base: tres CSS, ambientes.js e paginas, sem pacote antigo', () => {
  const index = ler('public/index.html');
  for (const href of ['/css/celular.css', '/css/tablet.css', '/css/notebook.css', '/js/ambientes.js']) {
    assert.ok(index.includes(href), 'index sem ' + href);
  }
  assert.ok(!index.includes('homologacao-pacote'), 'index ainda carrega o pacote antigo empilhado');
  assert.ok(
    !fs.existsSync(path.join(raiz, 'public/js/homologacao-pacote.js')),
    'public/js/homologacao-pacote.js deveria ter saido no Bloco A (volta por blocos aprovados)'
  );
  for (const pagina of ['Dashboard', 'Garimpo', 'Ofertas', 'Lotes', 'Gerador']) {
    assert.ok(index.includes(pagina), 'index sem pagina ' + pagina);
  }
  assert.ok(index.includes('Descontinhos da Babi'), 'index sem Descontinhos da Babi');
});
