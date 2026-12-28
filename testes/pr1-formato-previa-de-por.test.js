'use strict';
// OS-001C saneamento: comportamento no motor central, sem travas legadas.

const assert=require('assert');const fs=require('fs');const wa=require('../whatsappAuto');
let t=wa.normalizarTextoOferta('Moto G06\n~De: R$ 1.599,00~ *Por: R$ 698,38*\n~De R$ 1.599,00~ Por R$ 698,38\nhttps://meli.la/moto',{titulo:'Moto G06',preco:698.38,precoAntigo:1599, marketplace: 'mercadolivre', itemId: 'MLB123456', fonteDe: 'hub-ml-card',linkAfiliado:'https://meli.la/moto'});
assert.strictEqual((t.match(/De:?\s+R\$/g)||[]).length,1,t);
assert.strictEqual((t.match(/Por \*R\$/g)||[]).length,1,t);
assert.ok(/~De R\$ 1\.599,00~/.test(t),t);
t=wa.normalizarTextoOferta('Produto\nPor R$ 10,00\nhttps://meli.la/p',{titulo:'Produto',preco:10,linkAfiliado:'https://meli.la/p'});
assert.ok(!/De:?\s+R\$/.test(t),t);
const codigo=fs.readFileSync(require('path').join(__dirname,'..','whatsappAuto.js'),'utf8');
assert.ok(/getUrlInfo|generateHighQualityLinkPreview/.test(codigo));
assert.ok(/Toque para abrir/.test(codigo));
assert.strictEqual(wa.__limparDePorFinal,undefined);
console.log('pr1 formato central ok');
