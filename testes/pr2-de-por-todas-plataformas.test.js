const assert=require('assert');
const wa=require('../whatsappAuto');
assert.strictEqual(typeof wa.__inserirDeReal,'function');
let o={titulo:'Micro-ondas Electrolux',preco:460.06,precoOriginal:699.9,mensagem:'Micro-ondas\nPor R$ 460,06'};
wa.__inserirDeReal(o);
assert.strictEqual(o.mensagem,'Micro-ondas\nPor R$ 460,06'); // OS-001B: trava nao insere De; motor central decide
o={preco:10,mensagem:'X\nPor R$ 10,00'};wa.__inserirDeReal(o);assert.ok(!/De R\$/.test(o.mensagem));
o={preco:10,precoAntigo:9,mensagem:'X\nPor R$ 10,00'};wa.__inserirDeReal(o);assert.ok(!/De R\$/.test(o.mensagem));
console.log('pr2-de-por-todas-plataformas ok');
