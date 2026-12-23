/**
 * Conector e Formatador para a Shopee
 * AffiliateSync v2.0 - Descontinhos da Babi­ (Babi)
 */

function formatarOfertaShopee(produto, linkAfiliado, cupom) {
    let cupomTexto = 'Nenhum';
    if (typeof cupom === 'string' && cupom.trim() !== '') {
        cupomTexto = cupom.trim();
    }
    const loja = typeof produto.loja === 'string'
        ? produto.loja.trim()
        : typeof produto.shopName === 'string'
            ? produto.shopName.trim()
            : '';
    const mensagemPronta = [
        `*${produto.titulo}*`,
        loja ? `Loja Oficial ${loja} na Shopee!` : '',
        `Por apenas: *R$ ${produto.precoPor}!*`,
        linkAfiliado
    ].filter(Boolean).join('\n\n');
    
    return {
        marketplace: 'Shopee',
        titulo: produto.titulo,
        precoOriginal: produto.precoOriginal,
        precoPor: produto.precoPor,
        desconto: produto.desconto,
        freteGratis: produto.freteGratis !== undefined ? produto.freteGratis : true,
        cupom: cupomTexto,
        linkAfiliado: linkAfiliado,
        mensagemPronta
    };
}

module.exports = { formatarOfertaShopee };
;(function(){const o=formatarOfertaShopee;formatarOfertaShopee=function(produto,linkAfiliado,cupom){const p=produto||{};const preco=Number(p.precoPor||p.preco||p.price||0);const orig=Number(p.precoOriginal||p.precoAntigo||0);const link=linkAfiliado||p.linkAfiliado||p.link||'';const brl=v=>'R$ '+Number(v||0).toFixed(2).replace('.',',');const titulo=p.titulo||p.nome||'';const l=[];if(titulo)l.push('🔥 '+titulo);if(orig>preco&&preco>0)l.push('De '+brl(orig));if(preco>0)l.push('Por apenas '+brl(preco));if(link)l.push('👉 '+link);l.push('_Esta oferta pode acabar a qualquer momento!_');let r;try{r=o(Object.assign({},p,{titulo:titulo,precoPor:preco.toFixed(2).replace('.',','),precoOriginal:orig||p.precoOriginal}),link,cupom);}catch(e){r={};}r=Object.assign({},r,{marketplace:'Shopee',titulo:titulo,nome:titulo,preco:preco,precoPor:preco,precoOriginal:orig>preco?orig:null,linkAfiliado:link,mensagemPronta:l.join('\n\n'),mensagemPreview:l.join('\n\n')});return r;};module.exports.formatarOfertaShopee=formatarOfertaShopee;})();

;(function(){try{var f=require('./ofertaFormato');var orig=module.exports.formatarOfertaShopee;module.exports.formatarOfertaShopee=function(produto,linkAfiliado,cupom){var r=orig(produto,linkAfiliado,cupom);try{var txt=r.mensagemPronta;if(cupom&&String(cupom).trim()&&!/nenhum/i.test(cupom)&&txt.indexOf(cupom)<0)txt=txt+'\n\nCupom: '+cupom;r.mensagemPronta=f.formatarMensagemOferta(txt,{linkOriginal:linkAfiliado});}catch(e){}return r;};}catch(e){}})();
