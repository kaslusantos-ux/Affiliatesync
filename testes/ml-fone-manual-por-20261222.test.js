'use strict';
// OS-001C saneamento: comportamento no motor central, sem travas legadas.

const test=require('node:test');const assert=require('node:assert/strict');const wa=require('../whatsappAuto');const wu=require('../whatsappUsuario');
const texto='Fone Bluetooth ML\nDe R$ 49,90\n💰 Por apenas R$ 27,93\nPor apenas: *R$27,93!*\n👉 https://meli.la/fone\n_Esta oferta pode acabar a qualquer momento!_';
function conferir(t){assert.equal((t.match(/Por \*R\$/g)||[]).length,1,t);assert.equal((t.match(/27,93/g)||[]).length,1,t);assert.match(t,/De R\$ 49,90/);assert.ok(t.indexOf('De R$')<t.indexOf('Por *R$'));assert.equal((t.match(/meli\.la/g)||[]).length,1);}
test('manual canonicaliza no motor central; texto livre nao vira oferta',()=>{const manual=wa.normalizarTextoOferta(texto,{});assert.doesNotMatch(manual,/De R\$/,manual);assert.match(manual,/Por \*R\$ 27,93\*/);assert.equal(wu.canonicalizarTextoManual,undefined);});
test('manual preview Gerador textoPuro precoPromocional canonicaliza',()=>{const oferta={titulo:'Fone Bluetooth ML',nome:'Fone Bluetooth ML',precoOriginal:49.9, marketplace: 'mercadolivre', itemId: 'MLB123456', fonteDe: 'hub-ml-card',precoPromocional:27.93,preco:27.93,linkAfiliado:'https://meli.la/fone',imagem:'https://img.example/f.jpg',textoPuro:true,mensagemPronta:texto,texto:texto};const r=wa.aplicarPreviewCompartilhado(Object.assign({},oferta));conferir((r.payload&&(r.payload.text||r.payload.caption))||'');const p=wa.montarPayloadOferta(Object.assign({},oferta));conferir(p.caption||p.text||'');});
