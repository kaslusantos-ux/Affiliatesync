const assert=require('assert');
const fs=require('fs');
const wa=require('../whatsappAuto');
const limpar=wa.__limparDePorFinal;
assert.strictEqual(typeof limpar,'function');
// duplicado mesma linha com dois-pontos -> uma vez, linhas separadas
let t=limpar('Moto G06\n~De: R$ 1.599,00~ *Por: R$ 698,38*\n~De R$ 1.599,00~ Por R$ 698,38');
assert.strictEqual((t.match(/De:?\s+R\$/g)||[]).length,1,t);
assert.strictEqual((t.match(/Por:?\s*R\$/g)||[]).length,1,t);
assert.ok(/~De R\$ 1\.599,00~\nPor R\$ 698,38/.test(t),t);
// bolsa aprovado
t=limpar('Bolsa\n~De R$ 74,00~ Por R$ 45,90');
assert.ok(/~De R\$ 74,00~\nPor R\$ 45,90/.test(t),t);
// sem De real: nao inventa
t=limpar('Produto\nPor R$ 10,00');
assert.ok(!/De:?\s+R\$/.test(t),t);
// preview/formato travados no codigo
const codigo=fs.readFileSync(require('path').join(__dirname,'..','whatsappAuto.js'),'utf8');
assert.ok(/getUrlInfo|generateHighQualityLinkPreview/.test(codigo));
assert.ok(/Toque para abrir/.test(codigo));
const ml=fs.readFileSync(require('path').join(__dirname,'..','mercadolivreApi.js'),'utf8');
assert.ok(/buscarPrecoAntigoReal/.test(ml));
assert.ok(!/comissao[^\n]*%/.test(ml.toLowerCase()));
console.log('pr1-formato-previa-de-por ok');
