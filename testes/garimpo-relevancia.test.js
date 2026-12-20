
const test=require('node:test');

const assert=require('node:assert/strict');

const {filtrarERanquear}=require('../garimpoRelevancia');

function nomes(lista){return lista.map((p)=>p.productName);}

test('microondas: produto principal, sem acessorio nem irrelevante',()=>{const r=filtrarERanquear([{productName:'Capa para Microondas',shopName:'A'},{productName:'Prato Giratorio Microondas',shopName:'B'},{productName:'Air Fryer Philco',shopName:'C'},{productName:'Microondas Philco 20L',shopName:'D',sales:500},{productName:'Microondas LG 30L Inox',shopName:'E',sales:100}],'microondas',20);assert.deepEqual(nomes(r).sort(),['Microondas LG 30L Inox','Microondas Philco 20L']);});
test('microondas com marca respeita produto e marca',()=>{const r=filtrarERanquear([{productName:'Microondas Philco 20L',shopName:'A'},{productName:'Capa Microondas LG',shopName:'B'},{productName:'Microondas LG 30L',shopName:'C'}],'microondas lg',20);assert.deepEqual(nomes(r),['Microondas LG 30L']);});
test('tv: sem controle remoto ou cabo como produto principal',()=>{const r=filtrarERanquear([{productName:'Controle Remoto para TV Samsung',shopName:'A'},{productName:'Cabo HDMI para TV',shopName:'B'},{productName:'Suporte de Parede TV 50',shopName:'C'},{productName:'Smart TV Samsung 50 4K',shopName:'D'},{productName:'Smart TV LG 43',shopName:'E'}],'tv',20);assert.deepEqual(nomes(r).sort(),['Smart TV LG 43','Smart TV Samsung 50 4K']);});
test('tv com marca respeita produto e marca',()=>{const r=filtrarERanquear([{productName:'Smart TV LG 50',shopName:'A'},{productName:'Controle Remoto TV Samsung',shopName:'B'},{productName:'Smart TV Samsung 55 4K com controle remoto',shopName:'C'}],'tv samsung',20);assert.deepEqual(nomes(r),['Smart TV Samsung 55 4K com controle remoto']);});

test('microondas: pote/marmita/kit para microondas nao entra',()=>{const r=filtrarERanquear([{productName:'Kit 10 Potes Plastico Marmita para Microondas',shopName:'A'},{productName:'Cera Depilatoria Microondas',shopName:'B'},{productName:'Microondas Britania 20L',shopName:'C'}],'microondas',20);assert.deepEqual(nomes(r),['Microondas Britania 20L']);});

test('tv: rack, painel e box nao entram',()=>{const r=filtrarERanquear([{productName:'Rack para TV ate 65 Polegadas',shopName:'A'},{productName:'Smart Box Tv 4K',shopName:'B'},{productName:'Smart TV Samsung 50',shopName:'C'}],'tv',20);assert.deepEqual(nomes(r),['Smart TV Samsung 50']);});

const relMicro=require("../garimpoRelevancia");const micro=relMicro.filtrarERanquear([{nome:"Membrana Teclado Microondas LG",loja:"x"},{nome:"Magnetron Microondas LG",loja:"x"},{nome:"Microondas LG 30L",loja:"y"}],"microondas lg",20);if(micro.length!==1||micro[0].nome.indexOf("Microondas LG")!==0)throw new Error("acessorio microondas vazou");console.log("OK microondas sem membrana magnetron");
