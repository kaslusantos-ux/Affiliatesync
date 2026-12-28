const assert=require('assert');
const ml=require('../mercadolivreApi');
const {zipStore}=require('../coletorCookieMl');
// Sessao completa: nenhum cookie da afiliada e descartado (antes whitelist de 10)
const completo=ml.cookieCompletoMl('ssid=a; _csrf=b; orguseridp=1; cookieNovoAfiliados=c; outro=d; ssid=duplicado');
assert.deepStrictEqual(ml.nomesCookieMl(completo),['ssid','_csrf','orguseridp','cookieNovoAfiliados','outro']);
assert.ok(completo.includes('ssid=duplicado'), 'duplicado: ultimo par vence');
// Coletor em JSON tambem e aceito
assert.deepStrictEqual(ml.nomesCookieMl(JSON.stringify([{name:'_csrf',value:'x'},{name:'ssid',value:'y'}])),['_csrf','ssid']);
// Resumo seguro nao vaza valores
const resumo=ml.resumoSeguroMl({polycards:[1,2],error:'x'});
assert.ok(resumo.includes('polycardsLen=2'));
// Parser profundo + foto mlstatic
const produtos=ml.extrairPolycardsMl({polycards:[{components:[{title:{text:'Fone Bluetooth X'}},{price:{amount:49.9}}],permalink:'https://www.mercadolivre.com.br/p/MLB1',pictures:[{url:'https://http2.mlstatic.com/foto.jpg'}]}]},'tag',5);
assert.strictEqual(produtos.length,1);
assert.strictEqual(produtos[0].preco,49.9);
assert.strictEqual(produtos[0].imagem,'https://http2.mlstatic.com/foto.jpg');
// Zip store valido (assinatura PK)
const zip=zipStore([{nome:'a.txt',conteudo:'oi'}]);
assert.strictEqual(zip.slice(0,2).toString(),'PK');
console.log('mercadolivre-sessao-completa ok');
