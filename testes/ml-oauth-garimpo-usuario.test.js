const test=require('node:test');const assert=require('node:assert/strict');const fs=require('fs');const g=require('../garimpoPlataformas');
test('garimpo ML passa usuario da sessao ao fallback OAuth',async()=>{
  let recebido=null;
  const deps={credenciais:{obterAsync:async(u,k)=>k==='mlEtiqueta'?'etiqueta':'cookie'},produtoPorLinkMl:async(link,op)=>{recebido=op;return{produtos:[{titulo:'Forno exato',preco:439.9,precoOriginal:599.9,imagem:'https://img/forno.jpg',link,linkAfiliado:link,itemId:'MLB3545061637'}]};}};
  const r=await g.buscar('mercadolivre','https://meli.la/2MPPX8X',{usuario:'lucas-barbara'},deps);
  assert.equal(recebido.oauthUsuario,'lucas-barbara');
  assert.equal(r[0].titulo,'Forno exato');assert.equal(r[0].preco,439.9);assert.equal(r[0].precoOriginal,599.9);assert.equal(r[0].imagem,'https://img/forno.jpg');
});
test('rota garimpo aceita usuarioDaSessao com campo usuario',()=>{
  const s=fs.readFileSync('garimpoPlataformas.js','utf8');
  assert.match(s,/u\.id \|\| u\.usuario \|\| u\.email/);
  const server=fs.readFileSync('server.js','utf8');
  assert.match(server,/garimpoPlataformas.*id:loginAtual\(req\),usuario:loginAtual\(req\)/s);
});
