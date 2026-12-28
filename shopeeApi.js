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
// Schema publico de afiliados nao expoe preco original/flash sale/
// variacao: priceMin/priceMax sao faixa atual e priceDiscountRate e
// taxa oficial sem variacao vinculada. Pedir campos inexistentes
// dobrava latencia e mascarava erro de autenticacao/429.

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

const cacheBuscaShopee = new Map();
function cloneJson(v) { return v == null ? v : JSON.parse(JSON.stringify(v)); }
async function chamarShopeeGraphQL(query, credenciais, opcoes) {
    const opts = opcoes || {};
    if (opts.cacheKey) {
        const hit = cacheBuscaShopee.get(opts.cacheKey);
        if (hit && hit.expiraEm > Date.now()) return cloneJson(hit.valor);
        if (hit) cacheBuscaShopee.delete(opts.cacheKey);
    }
    const tentativas = opts.retry ? 3 : 1;
    let ultimoErro = null;
    for (let tentativa = 0; tentativa < tentativas; tentativa++) {
      try {
        const resultado = await chamarShopeeGraphQLUmaVez(query, credenciais);
        const erroResposta = erroDaRespostaShopee(resultado, 'marketplace');
        const transitorio = resultado.httpStatus === 429 || resultado.httpStatus >= 500 ||
          (erroResposta && erroResposta.codigo === 'SHOPEE_INDISPONIVEL');
        if (transitorio && tentativa < tentativas - 1) {
          console.log('[shopee] retry tentativa=' + (tentativa + 2) + '/' + tentativas +
            ' http=' + resultado.httpStatus);
          await new Promise((r) => setTimeout(r, tentativa === 0 ? 1200 : 3000));
          continue;
        }
        // Resultado vazio nao cacheia: vazio transitorio prendia o
        // reteste por 60s mesmo com a API ja respondendo o produto.
        const nodesCache = resultado.dados && resultado.dados.data &&
          resultado.dados.data.productOfferV2 &&
          resultado.dados.data.productOfferV2.nodes;
        const vazioCache = Array.isArray(nodesCache) && nodesCache.length === 0;
        if (opts.cacheKey && !erroResposta && !vazioCache &&
            resultado.httpStatus >= 200 && resultado.httpStatus < 300) {
          cacheBuscaShopee.set(opts.cacheKey, {
            expiraEm: Date.now() + 60000, valor: cloneJson(resultado)
          });
          if (cacheBuscaShopee.size > 100) {
            cacheBuscaShopee.delete(cacheBuscaShopee.keys().next().value);
          }
        }
        return resultado;
      } catch (erro) {
        ultimoErro = erro;
        const codigo = String((erro && (erro.codigo || erro.code)) || '');
        const transitorio = codigo === 'SHOPEE_RESPOSTA_INVALIDA' ||
          /fetch|timeout|timed out|abort|network|ECONN|ENOTFOUND|ETIMEDOUT/i
            .test(String((erro && (erro.name + ' ' + erro.message)) || erro));
        if (!transitorio || tentativa >= tentativas - 1) throw erro;
        console.log('[shopee] retry tentativa=' + (tentativa + 2) + '/' + tentativas +
          ' codigo=' + (codigo || 'rede'));
        await new Promise((r) => setTimeout(r, tentativa === 0 ? 1200 : 3000));
      }
    }
    throw ultimoErro;
}

async function chamarShopeeGraphQLUmaVez(query, credenciais) {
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
        erro.httpStatus = resposta.status;
        erro.etapa = 'marketplace';
        throw erro;
    }

    return { httpStatus: resposta.status, dados };
}

function validarInteiro(nome, valor, minimo, maximo) {
    if (!Number.isInteger(valor) || (minimo != null && valor < minimo) ||
        (maximo != null && valor > maximo)) {
        const erro = new TypeError(`${nome} fora da faixa valida.`);
        erro.codigo = 'PARAMETRO_INVALIDO'; erro.httpStatus = 400;
        throw erro;
    }
}
function validarIdShopee(nome, valor) {
    if (valor == null || valor === '') return null;
    const texto = String(valor).trim();
    if (!/^\d+$/.test(texto) || !(Number(texto) > 0) || !Number.isSafeInteger(Number(texto))) {
        const erro = new TypeError(`${nome} invalido.`);
        erro.codigo = 'PARAMETRO_INVALIDO'; erro.httpStatus = 400;
        throw erro;
    }
    return Number(texto);
}


function sanitizarCodigoTecnicoShopee(valor) {
    return String(valor || '').replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 64);
}

// Erro GraphQL/HTTP da Shopee sem expor resposta bruta: so etapa,
// codigo tecnico sanitizado e HTTP. Autenticacao recusada vira
// CREDENCIAIS_INVALIDAS; na etapa do link curto, falha propria.
function erroDaRespostaShopee(resultado, etapa) {
    const dados = resultado && resultado.dados;
    const erros = dados && Array.isArray(dados.errors) ? dados.errors : [];
    const http = Number(resultado && resultado.httpStatus) || 0;
    if (!erros.length && http < 400) return null;
    const texto = erros.map((e) => String((e && (e.message || (e.extensions && e.extensions.code))) || '')).join(' ');
    const tecnico = sanitizarCodigoTecnicoShopee(erros[0] && erros[0].extensions && erros[0].extensions.code);
    const autenticacao = http === 401 || http === 403 ||
        /assinatura|signature|credential|unauthorized|forbidden|invalid.*(app|secret|token)/i.test(texto);
    let erro;
    if (autenticacao) {
        erro = new Error('Credenciais Shopee recusadas pela Shopee.');
        erro.codigo = 'CREDENCIAIS_INVALIDAS'; erro.etapa = 'autenticacao';
    } else if (etapa === 'link_curto') {
        erro = new Error('A Shopee nao gerou o link curto.');
        erro.codigo = 'SHOPEE_LINK_INVALIDO'; erro.etapa = 'link_curto';
    } else {
        erro = new Error('Shopee indisponivel agora.');
        erro.codigo = 'SHOPEE_INDISPONIVEL'; erro.etapa = etapa || 'marketplace';
    }
    erro.httpStatus = http;
    erro.codigoTecnico = tecnico;
    console.log('[shopee] etapa=' + erro.etapa + ' codigo=' + erro.codigo + ' http=' + http + ' tecnico=' + (tecnico || 'sem-codigo'));
    return erro;
}

async function buscarOfertasShopee({ credenciais = null, itemId = null, shopId = null, semCache = false,
    keyword = '',
    page = 1,
    limit = 20,
    sortType = 2 /* productOfferV2 sem ordenação por mais recentes: 1=relevância, 2=vendidos; não inventar data */,
    listType = 0
} = {}) {
    if (typeof keyword !== 'string') {
        throw new TypeError('keyword deve ser uma string.');
    }
    validarInteiro('page', page, 1, 100);
    validarInteiro('limit', limit, 1, 50);
    validarInteiro('sortType', sortType, 1, 5);
    validarInteiro('listType', listType, 0, 5);
    itemId = validarIdShopee('itemId', itemId);
    shopId = validarIdShopee('shopId', shopId);

    // Forma da consulta: keyword vazia NUNCA vai como keyword:""
    // (a busca exata mandava isso em todas as variacoes, duas com
    // sortType=1/relevancia sem keyword) e sort/list podem ser
    // omitidos na forma minima exata. Keyword real segue igual.
    const montarQuery = (campos, forma) => {
      const f = forma || {};
      const itemQ = 'itemId' in f ? f.itemId : itemId;
      const shopQ = 'shopId' in f ? f.shopId : shopId;
      const listQ = 'listType' in f ? f.listType : listType;
      const sortQ = 'sortType' in f ? f.sortType : sortType;
      const keywordQ = 'keyword' in f ? f.keyword : keyword;
      const pageQ = 'page' in f ? f.page : page;
      const limitQ = 'limit' in f ? f.limit : limit;
      return `
      query {
        productOfferV2(
        ${keywordQ && keywordQ.trim() ? 'keyword: ' + JSON.stringify(keywordQ) : ''}
        ${itemQ ? 'itemId: ' + Number(itemQ) : ''}
        ${shopQ ? 'shopId: ' + Number(shopQ) : ''}
          page: ${pageQ}
          limit: ${limitQ}
        ${sortQ != null ? 'sortType: ' + sortQ : ''}
        ${listQ != null ? 'listType: ' + listQ : ''}
        ) {
          nodes {
            ${campos}
          }
          pageInfo {
            page
            limit
            hasNextPage
          }
        }
      }
    `;
    };

    const cred = obterCredenciaisShopee(credenciais);
    const fingerprint = crypto.createHash('sha256')
      .update(cred.appId + ':' + cred.secret).digest('hex').slice(0, 16);
    const cacheKey = ['ofertas', fingerprint, keyword.trim().toLowerCase(),
      itemId || '', shopId || '', page, limit, sortType, listType].join('|');
    const nodesDe = (r) => (r && r.dados && r.dados.data &&
      r.dados.data.productOfferV2 && r.dados.data.productOfferV2.nodes) || [];
    if (!itemId) {
      return chamarShopeeGraphQL(montarQuery(PRODUCT_OFFER_FIELDS),
        credenciais, { retry: true, cacheKey: semCache ? null : cacheKey });
    }
    // Busca exata: forma minima primeiro (item+shop, sem keyword/
    // sort/list). Vazia OU erro GraphQL nao-autenticacao roda
    // variacoes de forma mantendo itemId exato — antes o erro
    // repetia a mesma consulta 3x e a variacao nunca rodava.
    // Servidor filtra shopId/itemId de novo; semelhante nao entra.
    const noExato = (r) => nodesDe(r).find((n) =>
      String(n && n.itemId) === String(itemId) &&
      (!shopId || String(n && n.shopId) === String(shopId)));
    const temExato = (r) => Boolean(noExato(r));
    const soExato = (r) => {
      const no = noExato(r);
      if (no && r.dados && r.dados.data && r.dados.data.productOfferV2) {
        r.dados.data.productOfferV2.nodes = [no];
      }
      return r;
    };
    const tecnicoDe = (r) => sanitizarCodigoTecnicoShopee(
      r && r.dados && Array.isArray(r.dados.errors) && r.dados.errors[0] &&
      r.dados.errors[0].extensions && r.dados.errors[0].extensions.code);
    const erroAutenticacao = (r) => {
      const http = Number(r && r.httpStatus) || 0;
      const texto = ((r && r.dados && r.dados.errors) || [])
        .map((e) => String((e && e.message) || '')).join(' ');
      return http === 401 || http === 403 ||
        /assinatura|signature|credential|unauthorized|forbidden/i.test(texto);
    };
    // A API exata as vezes volta vazia para anuncio que a busca por
    // palavra/loja devolve (links product/slug do reteste). O slug
    // vira keyword de apoio e a loja e paginada, mas so o par
    // itemId+shopId exato e aceito/devolvido; semelhante e descartado.
    const termoExato = String(keyword || '').trim().slice(0, 120);
    const formas = [
      ...(termoExato ? [
        { rotulo: 'item-shop-keyword', forma: { keyword: termoExato, sortType: 2, listType: 0, limit: 50 } },
        { rotulo: 'shop-keyword', forma: { keyword: termoExato, itemId: null, sortType: 2, listType: 0, limit: 50 } }
      ] : []),
      { rotulo: 'item-shop-minima', forma: { keyword: '', sortType: null, listType: null, limit: 50 } },
      { rotulo: 'item-minima', forma: { keyword: '', shopId: null, sortType: null, listType: null, limit: 50 } },
      { rotulo: 'item-shop-sort2-list0', forma: { keyword: '', sortType: 2, listType: 0, limit: 50 } },
      ...(shopId ? [1, 2, 3].map((paginaLoja) => ({
        rotulo: 'shop-pagina-' + paginaLoja,
        forma: { keyword: termoExato, itemId: null, sortType: 2, listType: 0, limit: 50, page: paginaLoja }
      })) : [])
    ];
    let resultado = null;
    for (let i = 0; i < formas.length; i++) {
      const alt = await chamarShopeeGraphQL(
        montarQuery(PRODUCT_OFFER_FIELDS, formas[i].forma),
        credenciais, { retry: false, cacheKey: null });
      console.log('[shopee-buscar] exato forma=' + formas[i].rotulo +
        ' itemId=' + itemId + ' shopId=' + (shopId || '-') +
        ' http=' + (Number(alt.httpStatus) || 0) +
        ' nodes=' + nodesDe(alt).length +
        ' tecnico=' + (tecnicoDe(alt) || '-'));
      if (temExato(alt)) return soExato(alt);
      if (!resultado) resultado = alt;
      if (erroAutenticacao(alt)) break;
    }
    const comErro = resultado && resultado.dados &&
      Array.isArray(resultado.dados.errors) && resultado.dados.errors.length;
    resultado.codigoExato = comErro
      ? 'produto_exato_erro_api' : 'produto_exato_sem_oferta_afiliada';
    console.log('[shopee-buscar] exato_falhou codigo=' + resultado.codigoExato +
      ' itemId=' + itemId + ' shopId=' + (shopId || '-') +
      ' http=' + (Number(resultado.httpStatus) || 0) +
      ' tecnico=' + (tecnicoDe(resultado) || '-'));
    return resultado;
}

async function gerarLinkCurtoShopee(originUrl, subIds, credenciais = null, opcoes = null) {
    if (typeof originUrl !== 'string' || originUrl.trim() === '') {
        throw new TypeError('originUrl deve ser uma string não vazia.');
    }
    if (!Array.isArray(subIds) || subIds.length > 5 ||
        subIds.some(id => typeof id !== 'string' || id.trim() === '')) {
        throw new TypeError('subIds deve ser um array de ate 5 strings nao vazias.');
    }
    // Origem canonica limpa (envioSeguro): nunca encurtar link curto
    // de afiliado nem URL rastreada/wrapper — destino virava
    // error_page. Identidade esperada divergente bloqueia sem chamar
    // a Shopee; link gerado so volta se o longLink pousa no anuncio
    // exato (nunca error_page/outro anuncio), senao nada e registrado.
    const envioSeguro = require('./envioSeguro');
    const identidadeEsperada = opcoes && opcoes.identidade
        ? opcoes.identidade : null;
    const origem = envioSeguro.origemGeracaoShopee(
        originUrl.trim(), identidadeEsperada);
    if (!origem.ok) {
        const erro = new Error('Origem nao utilizavel para gerar link Shopee (' +
            origem.motivo + '); gere a partir do anuncio exato do Garimpo.');
        erro.codigo = 'SHOPEE_LINK_INVALIDO';
        erro.etapa = 'link_curto';
        erro.motivo = origem.motivo;
        console.log('[shopee-link] geracao_bloqueada motivo=' + origem.motivo);
        throw erro;
    }

    // Tenta a origem exata (slug longo preservado) e, se o destino
    // real do curto falhar, a canonica alternativa. longLink exato
    // declarado nao basta: curto gerado ja pousou em error_page
    // (5q5Wc9gL8r). So devolve curto cujo destino, resolvido sem
    // registro, pousa no anuncio exato; invalido nunca e registrado.
    const origens = [origem.url];
    if (origem.alternativa && origem.alternativa !== origem.url) {
        origens.push(origem.alternativa);
    }
    let ultimoErro = null;
    for (let tentativa = 0; tentativa < origens.length; tentativa++) {
        const origemTentativa = origens[tentativa];
        const query = `
      mutation {
        generateShortLink(input: {
          originUrl: ${JSON.stringify(origemTentativa)}
          subIds: ${JSON.stringify(subIds)}
        }) {
          shortLink
          longLink
        }
      }
    `;
        const resultado = await chamarShopeeGraphQL(query, credenciais);
        const erroResposta = erroDaRespostaShopee(resultado, 'link_curto');
        if (erroResposta) throw erroResposta;
        const link = resultado.dados?.data?.generateShortLink;
        if (!link || typeof link.shortLink !== 'string' || !link.shortLink || typeof link.longLink !== 'string') {
            const erro = new Error('A resposta da Shopee não contém shortLink e longLink.');
            erro.codigo = 'SHOPEE_LINK_INVALIDO';
            erro.etapa = 'link_curto';
            erro.httpStatus = resultado.httpStatus;
            throw erro;
        }
        let validacao = envioSeguro.validarLinkGeradoShopee(
            link.shortLink, link.longLink, origem.identidade);
        if (validacao.ok && origem.identidade &&
            (!opcoes || opcoes.validarDestino !== false)) {
            validacao = await envioSeguro.validarDestinoLinkGeradoShopee(
                link.shortLink, origem.identidade, opcoes || {});
        }
        let shortHost = '-', longHost = '-';
        try { shortHost = new URL(link.shortLink).hostname; } catch (e) {}
        try { longHost = new URL(link.longLink).hostname; } catch (e) {}
        console.log('[shopee-link] origemForma=' + origem.forma +
            ' tentativa=' + (tentativa + 1) + '/' + origens.length +
            ' shortHost=' + shortHost + ' longHost=' + longHost +
            ' valido=' + (validacao.ok ? 'sim' : 'nao') +
            (validacao.ok ? '' : ' motivo=' + validacao.motivo));
        if (validacao.ok) {
            return { httpStatus: resultado.httpStatus, dados: link,
                origem: origemTentativa };
        }
        ultimoErro = new Error('A Shopee gerou link que nao pousa no anuncio exato (' +
            validacao.motivo + '); link nao registrado nem utilizavel.');
        ultimoErro.codigo = 'SHOPEE_LINK_INVALIDO';
        ultimoErro.etapa = 'link_curto';
        ultimoErro.motivo = validacao.motivo;
        ultimoErro.httpStatus = resultado.httpStatus;
    }
    throw ultimoErro;
}

async function buscarLojasShopee({ credenciais = null, keyword = '', page = 1, limit = 10, sortType = 1 } = {}) {
validarInteiro('page', page, 1, 100);
validarInteiro('limit', limit, 1, 50);
validarInteiro('sortType', sortType, 1, 5);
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
  const resultado = await chamarShopeeGraphQL(query, credenciais, { retry: true });
  const erroLojas = erroDaRespostaShopee(resultado, 'marketplace');
  if (erroLojas) throw erroLojas;
  const nodes = resultado && resultado.dados && resultado.dados.data &&
    resultado.dados.data.shopOfferV2 && Array.isArray(resultado.dados.data.shopOfferV2.nodes)
    ? resultado.dados.data.shopOfferV2.nodes : [];
  if (!nodes.length && keyword) {
    const busca = await buscarOfertasShopee({ keyword, limit: 50, credenciais });
    const erroBusca = erroDaRespostaShopee(busca, 'marketplace');
    if (erroBusca) throw erroBusca;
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
    const busca = await buscarOfertasShopee({ keyword: "oferta", limit: 1, credenciais, semCache: true });
    const erroBusca = erroDaRespostaShopee(busca, 'autenticacao');
    if (erroBusca) throw erroBusca;
    const nodes = busca && busca.dados && busca.dados.data && busca.dados.data.productOfferV2 ? busca.dados.data.productOfferV2.nodes || [] : [];
    // Nunca encurtar o offerLink (curto de afiliado -> error_page):
    // productLink do anuncio, canonica shop/item, ou pagina inicial.
    const no = nodes[0] || {};
    const canonica = require('./envioSeguro')
      .urlProdutoShopeeCanonica(no.shopId, no.itemId);
    const url = no.productLink || canonica || "https://shopee.com.br";
    const curto = await gerarLinkCurtoShopee(url, [], credenciais);
    const link = curto && curto.dados && curto.dados.shortLink ? curto.dados.shortLink : "";
    if (!link) {
      const erro = new Error("A Shopee nao gerou o link curto.");
      erro.codigo = "SHOPEE_LINK_INVALIDO"; erro.etapa = "link_curto";
      throw erro;
    }
    return { ok: true };
  } catch (e) {
    const codigo = e && (e.codigo || e.code);
    // Preserva categorias ja diferenciadas (sem credenciais, invalidas,
    // link curto, indisponivel), com etapa/HTTP/codigo tecnico.
    if (['SHOPEE_SEM_CREDENCIAIS', 'CREDENCIAIS_INVALIDAS', 'SHOPEE_LINK_INVALIDO', 'SHOPEE_INDISPONIVEL'].includes(codigo)) {
      if (!e.codigo) e.codigo = codigo;
      throw e;
    }
    if (codigo === 'SHOPEE_RESPOSTA_INVALIDA' || /fetch|timeout|timed out|abort|network|ECONN|ENOTFOUND|ETIMEDOUT/i.test(String((e && (e.name + ' ' + e.message)) || e))) {
      const erro = new Error('Shopee indisponível agora.');
      erro.codigo = 'SHOPEE_INDISPONIVEL';
      erro.etapa = 'marketplace';
      erro.httpStatus = Number(e && e.httpStatus) || 0;
      erro.codigoTecnico = sanitizarCodigoTecnicoShopee(codigo);
      console.log('[shopee] etapa=marketplace codigo=SHOPEE_INDISPONIVEL http=' + erro.httpStatus + ' tecnico=' + (erro.codigoTecnico || 'rede'));
      throw erro;
    }
    const erro = new Error("Nao conseguimos confirmar sua Shopee. Confira se copiou o App ID e o Secret completos, sem espacos, e tente de novo.");
    erro.codigo = "CREDENCIAIS_INVALIDAS";
    erro.etapa = "autenticacao";
    erro.httpStatus = Number(e && e.httpStatus) || 0;
    erro.codigoTecnico = sanitizarCodigoTecnicoShopee(codigo);
    throw erro;
  }
}

module.exports = {
    obterCredenciaisShopee,
    gerarAssinaturaShopee,
    chamarShopeeGraphQL,
    buscarOfertasShopee,
    gerarLinkCurtoShopee,
  testarCredenciaisShopee,
  erroDaRespostaShopee
};
module.exports.buscarLojasShopee = buscarLojasShopee;
module.exports.__limparCacheShopeeParaTeste = () => cacheBuscaShopee.clear();
module.exports.validarIdShopee = validarIdShopee;
