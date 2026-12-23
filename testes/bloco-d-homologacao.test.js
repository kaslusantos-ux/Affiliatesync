const test=require('node:test');
const assert=require('node:assert/strict');
const {formatarMensagemBlocoD,aplicarPreviewCompartilhado}=require('../whatsappAuto');
const LINK='https://s.shopee.com.br/abc123';
const IMAGEM='https://down-br.img.susercontent.com/file/produto.webp';
test('Bloco D formato Rafael com linhas em branco, sem emojis no titulo, sem marca, De/Por uma vez',()=>{
 const msg=formatarMensagemBlocoD({titulo:'🔥 Kit Organizador ✨',precoDe:'R$ 40,00',preco:'R$ 20,37',link:LINK,urgencia:'Esta oferta pode acabar a qualquer momento!'});
 assert.equal(msg,'*Kit Organizador*\n\n~De: R$ 40,00~ *Por: R$ 20,37*\n\n🔗 '+LINK+'\n\n_Esta oferta pode acabar a qualquer momento!_');
 assert.equal((msg.match(/De:/g)||[]).length,1);
 assert.ok(!msg.includes('Descontinhos da Babi'));
});
test('Bloco D preview sem pagina intermediaria e sem titulo automatico',()=>{
 const r=aplicarPreviewCompartilhado({titulo:'🔥 Kit Organizador',loja:'Shopee',preco:'R$ 20,37',precoDe:'R$ 40,00',link:LINK,imagem:IMAGEM,texto:'Kit Organizador\nLoja Oficial: Shopee\nPor apenas R$ 20,37\n'+LINK+'\nEsta oferta pode acabar a qualquer momento!'},{rota:'individual'});
 assert.equal(r.payload.linkPreviewInfo['matched-text'],LINK);
 assert.equal(r.payload.linkPreviewInfo.canonicalUrl,LINK);
 assert.equal(r.payload.linkPreviewInfo.title,'');
 assert.equal(r.payload.linkPreviewInfo.description,'👆 Toque para abrir 👆');
 assert.ok(!r.payload.text.includes('/oferta/'));
 assert.ok(r.payload.text.includes('🔗 '+LINK));
});
