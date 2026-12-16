const crypto = require('crypto');

const SHOPEE_GRAPHQL_URL = 'https://open-api.affiliate.shopee.com.br/graphql';
const PRODUCT_OFFER_FIELDS = `
  itemId
  commissionRate
  commission
  price
  sales
  imageUrl
  productName
  shopName
  productLink
  offerLink
  priceMin
  priceMax
  ratingStar
  priceDiscountRate
  shopId
  shopType
`;

function obterCredenciaisShopee() {
    const appId = process.env.SHOPEE_APP_ID?.trim();
    const appSecret = process.env.SHOPEE_APP_SECRET?.trim();

    if (!appId || !appSecret) {
        const erro = new Error('Defina SHOPEE_APP_ID e SHOPEE_APP_SECRET.');
        erro.code = 'SHOPEE_SEM_CREDENCIAIS';
        throw erro;
    }

    return { appId, appSecret };
}

function gerarAssinaturaShopee(appId, timestamp, corpo, appSecret) {
    return crypto
        .createHash('sha256')
        .update(`${appId}${timestamp}${corpo}${appSecret}`)
        .digest('hex');
}

async function chamarShopeeGraphQL(query) {
    if (typeof query !== 'string' || query.trim() === '') {
        throw new TypeError('A consulta GraphQL deve ser uma string não vazia.');
    }

    const { appId, appSecret } = obterCredenciaisShopee();
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const corpo = JSON.stringify({ query });
    const assinatura = gerarAssinaturaShopee(appId, timestamp, corpo, appSecret);

    const resposta = await fetch(SHOPEE_GRAPHQL_URL, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `SHA256 Credential=${appId}, Timestamp=${timestamp}, Signature=${assinatura}`
        },
        body: corpo
    });

    let dados;
    try {
        dados = await resposta.json();
    } catch (causa) {
        const erro = new Error(`A Shopee retornou uma resposta inválida (HTTP ${resposta.status}).`);
        erro.code = 'SHOPEE_RESPOSTA_INVALIDA';
        erro.cause = causa;
        throw erro;
    }

    return { httpStatus: resposta.status, dados };
}

function validarInteiro(nome, valor) {
    if (!Number.isInteger(valor)) {
        throw new TypeError(`${nome} deve ser um número inteiro.`);
    }
}

async function buscarOfertasShopee({
    keyword = '',
    page = 1,
    limit = 20,
    sortType = 2 /* productOfferV2 sem ordenação por mais recentes: 1=relevância, 2=vendidos; não inventar data */,
    listType = 0
} = {}) {
    if (typeof keyword !== 'string') {
        throw new TypeError('keyword deve ser uma string.');
    }
    validarInteiro('page', page);
    validarInteiro('limit', limit);
    validarInteiro('sortType', sortType);
    validarInteiro('listType', listType);

    const query = `
      query {
        productOfferV2(
          keyword: ${JSON.stringify(keyword)}
          page: ${page}
          limit: ${limit}
          sortType: ${sortType}
          listType: ${listType}
        ) {
          nodes {
            ${PRODUCT_OFFER_FIELDS}
          }
          pageInfo {
            page
            limit
            hasNextPage
          }
        }
      }
    `;

    return chamarShopeeGraphQL(query);
}

async function gerarLinkCurtoShopee(originUrl, subIds = []) {
    if (typeof originUrl !== 'string' || originUrl.trim() === '') {
        throw new TypeError('originUrl deve ser uma string não vazia.');
    }
    if (!Array.isArray(subIds) || subIds.some(id => typeof id !== 'string')) {
        throw new TypeError('subIds deve ser um array de strings.');
    }

    const query = `
      mutation {
        generateShortLink(input: {
          originUrl: ${JSON.stringify(originUrl)}
          subIds: ${JSON.stringify(subIds)}
        }) {
          shortLink
          longLink
        }
      }
    `;
    const resultado = await chamarShopeeGraphQL(query);
    const link = resultado.dados?.data?.generateShortLink;

    if (!link || typeof link.shortLink !== 'string' || typeof link.longLink !== 'string') {
        const erro = new Error('A resposta da Shopee não contém shortLink e longLink.');
        erro.code = 'SHOPEE_LINK_INVALIDO';
        erro.httpStatus = resultado.httpStatus;
        erro.dados = resultado.dados;
        throw erro;
    }

    return { httpStatus: resultado.httpStatus, dados: link };
}

module.exports = {
    obterCredenciaisShopee,
    gerarAssinaturaShopee,
    chamarShopeeGraphQL,
    buscarOfertasShopee,
    gerarLinkCurtoShopee
};