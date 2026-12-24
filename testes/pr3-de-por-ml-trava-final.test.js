const assert=require('assert');
const fs=require('fs');
const wa=require('../whatsappAuto');
assert.strictEqual(typeof wa.__completarDeMlFinal,'function');
const codigo=fs.readFileSync(require('path').join(__dirname,'..','whatsappAuto.js'),'utf8');
assert.ok(/de-por-pr3/.test(codigo));
assert.ok(/buscarPrecoAntigoReal/.test(codigo));
(async()=>{const t=await wa.__completarDeMlFinal('Produto Shopee\nPor R$ 10,00');assert.ok(!/De R\$/.test(t));console.log('pr3 ok');})();
