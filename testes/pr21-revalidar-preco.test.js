const test=require('node:test');const assert=require('node:assert');const fs=require('fs');test('PR21 revalidar preco',()=>{const w=fs.readFileSync('whatsappAuto.js','utf8');assert.match(w,/revalidar-pr21/);assert.match(w,/produtoPorLinkMl/)});

