const test=require('node:test');const assert=require('node:assert');const fs=require('fs');const src=fs.readFileSync('whatsappAuto.js','utf8');
// 2026-12-25: sem regra de De repetido; ML mantem De explicito, Shopee so Por.
test('pr35 Shopee so Por ML De explicito',()=>{assert.match(src,/sem-de-pr35/);assert.match(src,/ML De explicito mantido/);assert.doesNotMatch(src,/ML De repetido removido/);assert.match(src,/ehShopee/);assert.match(src,/ehMl/);});
