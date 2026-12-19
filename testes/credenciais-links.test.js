const assert=require('assert');const fs=require('fs');const os=require('os');const path=require('path');
process.env.CREDENCIAIS_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'cred-'));process.env.LINKS_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'links-'));
const c=require('../credenciaisUsuario');const l=require('../linksUsuario');const barbara={id:'lucas-barbara',papel:'admin'};const patricia={id:'patricia',papel:'operadora'};
let st=c.salvar(barbara,{mlEtiqueta:'etiqueta-teste',mlCookie:'cookie-teste',amazonTag:'tag-teste-20'});assert.deepStrictEqual([st.mlEtiqueta,st.mlCookie,st.amazonTag],[true,true,true]);
assert.strictEqual(c.status(patricia).amazonTag,false);assert.ok(c.linkAmazon(barbara,'https://amazon.com.br/dp/X').includes('tag=tag-teste-20'));
let lista=l.adicionar(barbara,{id:'a',titulo:'A',url:'https://x',preco:'10'});lista=l.adicionar(barbara,{id:'b',titulo:'B',url:'https://y'});assert.strictEqual(l.listar(patricia).length,0);
lista=l.reordenar(barbara,['b','a']);assert.deepStrictEqual(lista.map(x=>x.id),['b','a']);lista=l.excluir(barbara,['b']);assert.deepStrictEqual(lista.map(x=>x.id),['a']);
const ui=fs.readFileSync('public/js/credenciais-links.js','utf8');assert.ok(ui.includes('Selecionar visiveis'));assert.ok(ui.includes('Revalidar preco'));assert.ok(ui.includes('Excluir selecionados'));
assert.ok(ui.includes('menu-credenciais-links'));assert.ok(ui.includes('Credenciais e Meus Links'));assert.ok(ui.includes('tituloConfig'));console.log('OK credenciais links');
