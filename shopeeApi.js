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

function obterCredenciaisShopee(credenciais) {
  // OS-001A: secret/appSecret unificados; credencial da conta nunca cai para ambiente de outra conta.
  const segredo = credenciais && (credenciais.secret || credenciais.appSecret);
  if (credenciais && credenciais.appId && segredo) { const s=String(segredo).trim(); return { appId: String(credenciais.appId).trim(), secret: s, appSecret: s }; }
  if (credenciais) { const erro=new Error('Credenciais Shopee da conta incompletas.'); erro.code='SHOPEE_SEM_CREDENCIAIS'; throw erro; }
    const appId = process.env.SHOPEE_APP_ID?.trim();
    const appSecret = process.env.SHOPEE_APP_SECRET?.trim();

    if (!appId || !appSecret) {
        const erro = new Error('Defina SHOPEE_APP_ID e SHOPEE_APP_SECRET.');
        erro.code = 'SHOPEE_SEM_CREDENCIAIS';
        throw erro;
    }

    return { appId, secret: appSecret, appSecret };
}

function gerarAssinaturaShopee(appId, timestamp, corpo, appSecret) {
    return crypto
        .createHash('sha256')
        .update(`${appId}${timestamp}${corpo}${appSecret}`)
        .digest('hex');
}

async function chamarShopeeGraphQL(query, credenciais) {
    if (typeof query !== 'string' || query.trim() === '') {
        throw new TypeError('A consulta GraphQL deve ser uma string não vazia.');
    }

    const { appId, appSecret } = obterCredenciaisShopee(credenciais);
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const corpo = JSON.stringify({ query });
    const assinatura = gerarAssinaturaShopee(appId, timestamp, corpo, appSecret);

    const resposta = await fetch(SHOPEE_GRAPHQL_URL, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `SHA256 Credential=${appId}, Timestamp=${timestamp}, Signature=${assinatura}`
        },
        body: corpo, signal: AbortSignal.timeout(10000)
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

async function buscarOfertasShopee({ credenciais = null, itemId = null, shopId = null,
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
        ${itemId ? 'itemId: ' + Number(itemId) : ''}
        ${shopId ? 'shopId: ' + Number(shopId) : ''}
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

    return chamarShopeeGraphQL(query, credenciais);
}

async function gerarLinkCurtoShopee(originUrl, subIds, credenciais = null) {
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
    const resultado = await chamarShopeeGraphQL(query, credenciais);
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

async function buscarLojasShopee({ credenciais = null, keyword = '', page = 1, limit = 10, sortType = 1 } = {}) {
validarInteiro('page', page);
validarInteiro('limit', limit);
  const query = [
    'query {',
    '  shopOfferV2(',
    '    keyword: ' + JSON.stringify(keyword),
    '    page: ' + page,
    '    limit: ' + limit,
    '  ) {',
    '    nodes {',
    '      shopId',
    '      shopName',
    '      commissionRate',
    '      imageUrl',
    '      offerLink',
    '      ratingStar',
    '    }',
    '  }',
    '}'
  ].join(String.fromCharCode(10));
  const resultado = await chamarShopeeGraphQL(query, credenciais);
  const nodes = resultado && resultado.shopOfferV2 && Array.isArray(resultado.shopOfferV2.nodes) ? resultado.shopOfferV2.nodes : [];
  if (!nodes.length && keyword) {
    const busca = await buscarOfertasShopee({ keyword, limit: 50, credenciais });
    const produtos = busca && busca.dados && busca.dados.data && busca.dados.data.productOfferV2 ? busca.dados.data.productOfferV2.nodes || [] : [];
    const mapa = {};
    produtos.forEach(function (p) { if (p.shopId && !mapa[p.shopId]) mapa[p.shopId] = { shopId: p.shopId, nome: p.shopName, comissao: p.commissionRate, imagem: p.imageUrl, link: p.offerLink, avaliacao: p.ratingStar }; });
    const termo = String(keyword).toLowerCase();
    const lojas = Object.values(mapa);
    lojas.sort(function (a, b) { const am = String(a.nome || '').toLowerCase().indexOf(termo) >= 0 ? 0 : 1; const bm = String(b.nome || '').toLowerCase().indexOf(termo) >= 0 ? 0 : 1; return am - bm; });
    return lojas.slice(0, limit);
  }
  return nodes.map((n) => ({ shopId: n.shopId, nome: n.shopName, comissao: n.commissionRate, imagem: n.imageUrl, link: n.offerLink, avaliacao: n.ratingStar }));
}

async function testarCredenciaisShopee(credenciais) {
  try {
    const busca = await buscarOfertasShopee({ keyword: "oferta", limit: 1, credenciais });
    const nodes = busca && busca.dados && busca.dados.data && busca.dados.data.productOfferV2 ? busca.dados.data.productOfferV2.nodes || [] : [];
    const url = nodes[0] && (nodes[0].offerLink || nodes[0].productLink) ? nodes[0].offerLink || nodes[0].productLink : "https://shopee.com.br";
    const curto = await gerarLinkCurtoShopee(url, [], credenciais);
    const link = curto && curto.dados && curto.dados.shortLink ? curto.dados.shortLink : "";
    if (!link) throw new Error("sem link");
    return { ok: true };
  } catch (e) {
    // OS-001A: diferenciar sem credenciais / invalidas / indisponivel.
    if (e && (e.code === 'SHOPEE_SEM_CREDENCIAIS' || e.codigo === 'SHOPEE_SEM_CREDENCIAIS')) throw e;
    if (e && (e.code === 'SHOPEE_RESPOSTA_INVALIDA' || /fetch|timeout|abort|network|ECONN|ENOTFOUND/i.test(String(e.message || e)))) {
      const erro = new Error('Shopee indisponível agora.');
      erro.codigo = 'SHOPEE_INDISPONIVEL';
      throw erro;
    }
    const erro = new Error("Nao conseguimos confirmar sua Shopee. Confira se copiou o App ID e o Secret completos, sem espacos, e tente de novo.");
    erro.codigo = "CREDENCIAIS_INVALIDAS";
    throw erro;
  }
}

module.exports = {
    obterCredenciaisShopee,
    gerarAssinaturaShopee,
    chamarShopeeGraphQL,
    buscarOfertasShopee,
    gerarLinkCurtoShopee,
  testarCredenciaisShopee
};
module.exports.buscarLojasShopee = buscarLojasShopee;
