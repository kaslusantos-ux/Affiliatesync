const test=require('node:test');const assert=require('node:assert');const wa=require('../whatsappAuto');
// 2026-12-25: regra "De repetido em outro link" removida (apagava De real).
// Shopee sem De continua garantido pela pr35 no envio.
test('pr28 nao omite De repetido; pr35 mantem Shopee so Por',()=>{const p=wa.__protegerDePr28;const a=p('*Micro*\n\n~De R$ 659,00~\nPor *R$ 460,06!*\n\nhttps://meli.la/micro\n\n_Urgente_');assert.match(a,/De R\$ 659/);const b=p('*Outro ML*\n\n~De R$ 659,00~\nPor *R$ 500,00!*\n\nhttps://meli.la/outro\n\n_Urgente_');assert.match(b,/De R\$ 659/);const kit=wa.__semDePr35('*Kit*\n\n~De R$ 659,00~\nPor *R$ 103,48!*\n\nhttps://s.shopee.com.br/kit\n\n_Urgente_');assert.doesNotMatch(kit,/De R\$ 659/);assert.match(kit,/Por \*R\$ 103,48/);});
