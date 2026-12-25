const test=require('node:test');
const assert=require('assert');
const ml=require('../mercadolivreApi');
test('ids exatos MLBU e MLB do link do Lucas',()=>{
const url='https://www.mercadolivre.com.br/up/MLBU6333669670?attributes=COLOR%3AMLBU6333669670&pdp_filters=item_id%3AMLB8150797590&wid=MLB8150797590';
assert.deepStrictEqual(ml.__idsExatosMlParaTeste(url),['MLBU6333669670','MLB8150797590']);
});
test('mensagem curta sem termo tecnico',()=>{
const msg=ml.__mensagemCurtaMlParaTeste(new Error('HTTP 403 Hub etiqueta cookie'));
assert.ok(msg.length<140);
assert.ok(!/403|Hub|cookie|etiqueta|HTTP/i.test(msg));
});
test('nao aceita semelhante, aceita exato',()=>{
assert.strictEqual(ml.__candidatoExatoMlParaTeste([{titulo:'Semelhante',preco:10,link:'https://x/MLB111111111'}],['MLB8150797590','MLBU6333669670']),null);
const exato=ml.__candidatoExatoMlParaTeste([{titulo:'Exato',preco:20,link:'https://x/up/MLBU6333669670?wid=MLB8150797590'}],['MLB8150797590','MLBU6333669670']);
assert.strictEqual(exato.titulo,'Exato');
});
