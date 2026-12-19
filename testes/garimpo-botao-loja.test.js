const fs = require('fs');
const path = require('path');
const raiz = path.join(__dirname, '..');
const ler = p => fs.readFileSync(path.join(raiz, p), 'utf8');
const tablet = ler('public/css/tablet.css');
const notebook = ler('public/css/notebook.css');
const celular = ler('public/css/celular.css');
const index = ler('public/index.html');
let falhas = 0;
function ok(cond, msg) { if (!cond) { console.error('FALHA: ' + msg); falhas++; } else console.log('OK: ' + msg); }

// Tablet isolado: faixa propria, sem vazar para celular/notebook
ok(tablet.includes('@media (min-width:641px) and (max-width:1180px), (min-width:1181px) and (max-width:1366px) and (pointer:coarse)'), 'tablet: media query isolada do Garimpo');
ok(notebook.includes('@media (min-width:1181px) and (pointer:fine), (min-width:1367px)'), 'notebook: media query isolada do Garimpo');
ok(!celular.includes('garimpoLojaNome') && !celular.includes('garimpo-acao'), 'celular: padrao empilhado preservado, sem regra nova da loja');
ok(celular.includes('max-width:640px'), 'celular: faixa ate 640px preservada');

for (const [nome, css] of [['tablet', tablet], ['notebook', notebook]]) {
  ok(css.includes('--garimpo-acao-largura:196px'), nome + ': largura unica dos dois botoes');
  ok(css.includes('--garimpo-acao-altura:56px'), nome + ': altura unica de botoes e campos');
  ok(css.includes('#garimpoRealTopo .campo-link > button'), nome + ': Buscar pelo link no tamanho unico');
  ok(css.includes('div:has(> #garimpoLojaNome) > button'), nome + ': Buscar pela loja no mesmo tamanho, a direita');
  ok(css.includes('flex:0 0 var(--garimpo-acao-largura) !important'), nome + ': botao nao vira faixa largura total');
  ok(css.includes('#garimpoLojaNome { order:1 !important; }'), nome + ': Nome da loja a esquerda');
  ok(css.includes('> button { order:2 !important; }'), nome + ': botao da loja na mesma linha, a direita sob o link');
  ok(css.includes('flex-direction:row !important; flex-wrap:wrap !important'), nome + ': linha campo + botao da loja');
  ok(css.includes('#linkOfertaGarimpo, #garimpoLojaNome'), nome + ': campos do link e da loja uniformes');
}

// Nome completo preservado (ja estava ok)
ok(tablet.includes('Descontinhos da Babi') && tablet.includes('white-space:normal !important'), 'tablet: Descontinhos da Babi completo preservado');
ok(index.includes('Descontinhos da Babi'), 'index: nome completo presente');
ok(index.includes('Buscar pela loja') && index.includes('Buscar pelo link') && index.includes('garimpoLojaNome'), 'index: botoes e campo da loja presentes');

if (falhas) { console.error(falhas + ' falha(s)'); process.exit(1); }
console.log('Todos os testes do botao da loja passaram.');
