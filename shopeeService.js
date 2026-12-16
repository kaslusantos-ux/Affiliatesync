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