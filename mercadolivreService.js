/**
 * Conector e Formatador para o Mercado Livre
 * AffiliateSync v2.0 - Descontinhos da Babi�
 */

// Função para formatar a oferta do Mercado Livre com o domínio oficial
function formatarOfertaMercadoLivre(produto, linkAfiliado, cupom) {
    const dominioBase = process.env.BASE_URL || 'https://vemdescontinhoai.com.br';
    const loja = typeof produto.loja === 'string'
        ? produto.loja.trim()
        : typeof produto.shopName === 'string'
            ? produto.shopName.trim()
            : '';
    const mensagemPronta = [
        `*${produto.titulo}*`,
        loja ? `Loja Oficial da ${loja} no MercadoLivre!` : '',
        `Por apenas: *R$ ${produto.precoPor}!*`,
        linkAfiliado
    ].filter(Boolean).join('\n\n');
    
    return {
        titulo: produto.titulo,
        precoOriginal: produto.precoOriginal,
        precoPor: produto.precoPor,
        desconto: produto.desconto,
        score: produto.score || 92,
        cupom: cupom || 'Nenhum',
        // Aqui simulamos o link encurtado com o domínio oficial cedido pelo seu cunhado
        linkAfiliado: linkAfiliado,
        mensagemPronta
    };
}

module.exports = { formatarOfertaMercadoLivre };