const assert=require('assert');
const wa=require('../whatsappAuto');
assert.strictEqual(typeof wa.__inserirDeReal,'function');
let o={titulo:'Micro-ondas Electrolux',preco:460.06,precoOriginal:699.9,mensagem:'Micro-ondas\nPor R$ 460,06'};
wa.__inserirDeReal(o);
assert.ok(/~De R\$ 699,90~\nPor R\$ 460,06/.test(o.mensagem),o.mensagem);
o={preco:10,mensagem:'X\nPor R$ 10,00'};wa.__inserirDeReal(o);assert.ok(!/De R\$/.test(o.mensagem));
o={preco:10,precoAntigo:9,mensagem:'X\nPor R$ 10,00'};wa.__inserirDeReal(o);assert.ok(!/De R\$/.test(o.mensagem));
console.log('pr2-de-por-todas-plataformas ok');
