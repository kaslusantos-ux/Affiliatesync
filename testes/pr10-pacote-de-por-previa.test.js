'use strict';
// OS-001C saneamento: comportamento no motor central, sem travas legadas.

const assert=require('assert');const fs=require('fs');const path=require('path');
const ml=fs.readFileSync(path.join(__dirname,'..','mercadolivreApi.js'),'utf8');
const wa=fs.readFileSync(path.join(__dirname,'..','whatsappAuto.js'),'utf8');
assert.ok(/De por titulo\/semelhante proibido/.test(ml));
assert.ok(!/de-por-pr9|__protegerDePr28|sendMessage\s*=/.test(wa),'sem travas legadas');
const previa=require('../whatsappAuto').normalizarTextoOferta('Geladeira Electrolux IF44S\n~De R$ 3.559,00~\nPor R$ 2.999,00\nhttps://meli.la/gel',{titulo:'Geladeira Electrolux IF44S',preco:2999,precoAntigo:3559, marketplace: 'mercadolivre', itemId: 'MLB123456', fonteDe: 'hub-ml-card',linkAfiliado:'https://meli.la/gel'});
assert.ok(/~De R\$ 3\.559,00~/.test(previa),previa);assert.ok(!/Por apenas/.test(previa));
console.log('pr10 previa central ok');
