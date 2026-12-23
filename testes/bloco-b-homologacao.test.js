const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const js=fs.readFileSync('public/js/bloco-b.js','utf8');
const html=fs.readFileSync('public/index.html','utf8');
const itens=[...js.matchAll(/Item: ([^*]+)/g)];
test('Bloco B somente 5 itens',()=>{assert.equal(itens.length,5);for(const t of ['card ML','fila uma vez','grupos barra preta','Ofertas so aprovadas','Gerador ML'])assert.ok(js.includes(t),t)});
test('sem Bloco C nem pacote antigo',()=>{for(const t of ['Garimpo: sem','sem barra Buscar','jitter','URGENTE_ML_LINK','homologacao-pacote','contadores Lotes'])assert.equal(js.includes(t),false,t);assert.ok(html.includes('/js/bloco-b.js'));assert.equal(html.includes('homologacao-pacote'),false)});
test('sem envio WhatsApp',()=>{assert.equal(/sendMessage|enviarMensagem/.test(js),false)});

test('timeout periodico Meu WhatsApp',()=>{const wa=fs.readFileSync('public/js/whatsapp-usuario.js','utf8');assert.ok(wa.includes('waDesde')&&wa.includes('waEl!==s')&&wa.includes('>=8000')&&wa.includes('},1000);'));assert.equal(wa.includes("setTimeout(function(){var s=document.getElementById('wa-status')"),false);});
