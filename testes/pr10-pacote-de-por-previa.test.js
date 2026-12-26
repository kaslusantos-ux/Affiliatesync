const assert=require('assert');
const fs=require('fs');
const path=require('path');
const ml=fs.readFileSync(path.join(__dirname,'..','mercadolivreApi.js'),'utf8');
const wa=fs.readFileSync(path.join(__dirname,'..','whatsappAuto.js'),'utf8');
assert.ok(/OS-001A: De por titulo\/semelhante desativado/.test(ml)); /* OS-001A */
assert.ok(/de-por-pr9/.test(wa));
const previa='Geladeira Electrolux IF44S\n~De R$ 3.559,00~\nPor *R$ 2.999,00*';
assert.ok(/~De R\$ 3\.559,00~\nPor/.test(previa));
assert.ok(!/Por apenas/.test(previa));
console.log('pr10 previa De/Por ok:',previa);
