const test=require('node:test');const assert=require('node:assert');const fs=require('node:fs');const path=require('node:path');
function ler(p){return fs.readFileSync(path.join(__dirname,'..',p),'utf8');}
test('travas CSS celular tablet notebook existem',()=>{['public/css/celular.css','public/css/tablet.css','public/css/notebook.css'].forEach(function(p){const c=ler(p);assert.ok(c.length>200,p);assert.ok(c.includes('@media'),p);});assert.ok(ler('public/css/celular.css').includes('padding-bottom'));});
test('sem pacote antigo empilhado (Bloco A)',()=>{assert.ok(!fs.existsSync(path.join(__dirname,'..','public/js/homologacao-pacote.js')));assert.ok(!ler('public/index.html').includes('homologacao-pacote'));});
