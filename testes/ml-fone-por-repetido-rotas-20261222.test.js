const test=require('node:test');const assert=require('node:assert/strict');const wa=require('../whatsappAuto');const prev=require('../ofertaPreview');const garimpo=require('../garimpoPlataformas');
const texto='Fone Bluetooth ML\n💰 Por apenas R$ 27,93\nPor apenas: *R$27,93!*\n👉 https://meli.la/fone\n_Esta oferta pode acabar a qualquer momento!_';
function oferta(){return{titulo:'Fone Bluetooth ML',nome:'Fone Bluetooth ML',preco:27.93,precoOriginal:49.9, marketplace: 'mercadolivre', itemId: 'MLB123456', fonteDe: 'hub-ml-card',linkAfiliado:'https://meli.la/fone',link:'https://meli.la/fone',imagem:'https://img.example/f.jpg',mensagemPronta:texto,mensagemPreview:texto,texto:texto,textoPuro:texto};}
function conferir(t){assert.equal((t.match(/Por \*R\$/g)||[]).length,1,t);assert.equal((t.match(/27,93/g)||[]).length,1,t);assert.match(t,/De R\$ 49,90/);assert.ok(t.indexOf('De R$')<t.indexOf('Por *R$'));assert.equal((t.match(/meli\.la/g)||[]).length,1);}
test('individual payload fone Por uma vez',()=>{const p=wa.montarPayloadOferta(oferta());conferir(p.caption||p.text||'');});
test('normalizar fila antiga fone',()=>{conferir(wa.normalizarTextoOferta(texto,oferta()));});
test('gerador preview fone',()=>{conferir(prev.gerarTextoOferta(oferta()));});
test('garimpo norm fone',()=>{conferir(garimpo.norm(oferta(),'mercadolivre').mensagemPreview);});
test('preview compartilhado lote fila fone',()=>{const r=wa.aplicarPreviewCompartilhado(oferta());conferir((r.payload&&(r.payload.text||r.payload.caption))||'');});
