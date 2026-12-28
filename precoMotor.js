'use strict';
// OS-001B: fonte unica de verdade de preco e formatacao comercial.
// Garimpo, Gerador, Lotes, aprovacao, reconfirmacao e disparo leem o
// snapshot daqui. Dinheiro sempre em centavos inteiros. De e percentual
// OFF somente comprovados para o mesmo anuncio/variacao; nunca deduzir
// De de percentual, nunca preco de produto semelhante.

const validacaoModelo = require('./validacaoModeloMensagem');
const URGENCIA = validacaoModelo.URGENCIA_PADRAO;

function parseCentavos(valor) {
  if (valor == null || valor === '') return null;
  if (typeof valor === 'object') {
    // {centavos: 6760} ou {amount: 67.6}
    if (Number.isInteger(valor.centavos)) return valor.centavos > 0 ? valor.centavos : null;
    // RO-001: objeto monetario do marketplace tem unidade declarada
    // pelo formato: {fraction:165,cents:0} = R$ 165,00 (fraction e
    // reais inteiros, cents e 0-99); {amount:165}/{value:165} = reais.
    // Nunca tratar fraction/amount/value como centavos.
    if (valor.fraction != null) {
      const frac = Number(String(valor.fraction).replace(/\./g, ''));
      const cents = valor.cents != null ? Number(valor.cents) : 0;
      if (Number.isInteger(frac) && frac >= 0 && Number.isInteger(cents) && cents >= 0 && cents <= 99) {
        const total = frac * 100 + cents;
        return total > 0 ? total : null;
      }
      return null;
    }
    if (valor.amount != null) return parseCentavos(valor.amount);
    if (valor.value != null) return parseCentavos(valor.value);
    return null;
  }
  if (typeof valor === 'number') {
    if (!Number.isFinite(valor) || valor <= 0) return null;
    return Math.round(valor * 100);
  }
  let s = String(valor).replace(/R\$/gi, '').replace(/\s/g, '').trim();
  if (!s || !/\d/.test(s)) return null;
  s = s.replace(/[^0-9.,-]/g, '');
  if (s.includes(',') && s.includes('.')) {
    // 1.299,90 (pt-BR) ou 1,299.90: o ultimo separador e o decimal.
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) s = s.replace(/\./g, '').replace(',', '.');
    else s = s.replace(/,/g, '');
  } else if (s.includes(',')) {
    s = s.replace(',', '.'); // 67,60
  } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, ''); // 1.299 = milhar, sem centavos
  }
  const n = Number(s);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 100);
}

// Campos *Centavos ja sao centavos inteiros: nunca multiplicar de novo.
// Normalizacao idempotente: normalizar(normalizar(x)) == normalizar(x).
function centavosInteiros(valor) {
  if (valor == null || valor === '') return null;
  const n = Number(valor);
  if (!Number.isInteger(n) || n <= 0) return null;
  return n;
}
function valorMonetario(oferta, camposCentavos, camposReais) {
  for (const c of camposCentavos || []) {
    const v = centavosInteiros(oferta[c]);
    if (v != null) return v;
  }
  for (const c of camposReais || []) {
    if (oferta[c] != null && oferta[c] !== '') {
      const v = parseCentavos(oferta[c]);
      if (v != null) return v;
    }
  }
  return null;
}
function hostDe(url) { try { return new URL(String(url || '')).hostname.toLowerCase(); } catch (e) { return ''; } }
function ehLinkCurtoConta(url) {
  const host = hostDe(url);
  return ['s.shopee.com.br', 'shp.ee', 'meli.la'].includes(host) ||
    /^[a-z]{2}\.(?:shp|shope)\.ee$/.test(host);
}

function formatarCentavos(centavos) {
  const c = Math.round(Number(centavos));
  if (!Number.isFinite(c)) return '';
  const sinal = c < 0 ? '-' : '';
  const abs = Math.abs(c);
  const reais = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return sinal + 'R$ ' + reais + ',' + String(abs % 100).padStart(2, '0');
}

function semEmoji(texto) {
  return String(texto || '')
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function primeiro(oferta, campos) {
  for (const campo of campos) {
    const v = oferta[campo];
    if (v != null && v !== '') return v;
  }
  return null;
}

function marketplaceDaOferta(oferta, link) {
  const bruto = String(primeiro(oferta, ['marketplace', 'plataforma', 'loja', 'origem']) || '').toLowerCase();
  if (/mercado|meli/.test(bruto)) return 'mercadolivre';
  if (/shopee/.test(bruto)) return 'shopee';
  if (/amazon/.test(bruto)) return 'amazon';
  const host = hostDe(link);
  if (host === 'meli.la' || host === 'mercadolivre.com.br' || host.endsWith('.mercadolivre.com.br')) return 'mercadolivre';
  if (host === 'shp.ee' || /^[a-z]{2}\.(?:shp|shope)\.ee$/.test(host) ||
      host === 'shopee.com.br' || host.endsWith('.shopee.com.br')) return 'shopee';
  if (host === 'amazon.com.br' || host.endsWith('.amazon.com.br') || host === 'amzn.to' || host === 'a.co') return 'amazon';
  return bruto || null;
}

// De comprovado: somente fonte estruturada conhecida, do mesmo
// anuncio (identidade presente) e, quando a fonte declara variacao,
// da mesma variacao. Ser ML, ter link meli.la, texto da mensagem ou
// uma flag/fonte qualquer do cliente nao comprova De. Shopee so
// exibe De com campo original estruturado da API do mesmo
// item/loja (fonte shopee-api-item-exato); percentual sozinho nunca
// deduz De, e nem toda oferta Shopee ganha De.
const FONTES_DE_ESTRUTURADAS = new Set([
  'pagina-ml-bloco', 'json-ml-bloco', 'api-ml-item', 'hub-ml-card',
  'hub-ml-item-exato', 'hub-ml-cookie-item-exato', 'hub-ml-titulo-exato',
  'oauth-ml-item-exato', 'oauth-ml-multiget-exato',
  'oauth-ml-busca-item-exato', 'oauth-ml-catalogo-exato',
  'oauth-ml-catalogo-oferta-exata', 'shopee-api-item-exato'
]);
function fonteEstruturadaValida(fonte) {
  return FONTES_DE_ESTRUTURADAS.has(String(fonte || '').trim().toLowerCase());
}
function deComprovado(oferta, marketplace) {
  const fonte = primeiro(oferta, ['fonteDe', 'precoOriginalFonte', 'deFonte', 'fontePrecoOriginal']);
  if (!fonteEstruturadaValida(fonte)) return false;
  const anuncioId = primeiro(oferta, ['anuncioId', 'itemId', 'listingId', 'idAnuncio']);
  if (marketplace === 'shopee') {
    if (String(fonte || '').trim().toLowerCase() !== 'shopee-api-item-exato') return false;
    const shopId = primeiro(oferta, ['shopId', 'lojaId']);
    if (!anuncioId || !shopId) return false;
  } else if (marketplace !== 'mercadolivre') return false;
  else if (!anuncioId || !/^MLB\d+$/i.test(String(anuncioId).replace('-', ''))) return false;
  const variacaoDe = primeiro(oferta, ['deVariacaoId', 'precoOriginalVariacaoId', 'variacaoDeId']);
  const variacao = primeiro(oferta, ['variacaoId', 'variationId', 'modelId', 'skuId']);
  if (variacaoDe && String(variacaoDe) !== String(variacao || '')) return false;
  return true;
}

function percentualComprovado(oferta) {
  const bruto = primeiro(oferta, ['percentualOff', 'percentualDesconto', 'descontoPercentual', 'priceDiscountRate', 'discountPercent']);
  if (bruto == null) return null;
  let n = Number(String(bruto).replace('%', '').replace(',', '.'));
  if (!Number.isFinite(n) || n <= 0 || n >= 100) return null;
  if (n <= 1) n = n * 100; // taxa fracionaria 0.69 = 69% OFF
  const fonte = primeiro(oferta, ['fontePercentual', 'percentualFonte', 'percentualOrigem']);
  const fontesPercentual = new Set(['pagina-ml', 'pagina-ml-bloco', 'json-ml-bloco',
    'api-ml-item', 'hub-ml-card', 'hub-ml-item-exato', 'shopee-api',
    'shopee-api-reconfirmacao', 'oficial_marketplace']);
  const provado = fontesPercentual.has(String(fonte || '').trim().toLowerCase());
  // Percentual oficial nunca e arredondado para cima.
  return provado ? { valor: Math.floor(n), origem: 'oficial_marketplace', fonte: fonte || 'marketplace' } : null;
}

// Condicao de pagamento (ex.: preco somente no Pix). Preco condicionado
// sem condicao comprovada bloqueia a oferta: nunca divulgar sem informar.
function condicaoPagamentoDaOferta(oferta, precoCentavos) {
  const bruto = primeiro(oferta, ['condicaoPagamento', 'condicaoPreco', 'paymentCondition']);
  let tipo = null, fonte = null, alternativo = null, parcelas = null;
  if (bruto && typeof bruto === 'object') {
    tipo = bruto.tipo || bruto.type || bruto.meio || null;
    fonte = bruto.fonte || bruto.source || null;
    alternativo = bruto.precoAlternativoCentavos != null ? centavosInteiros(bruto.precoAlternativoCentavos) : parseCentavos(bruto.precoAlternativo != null ? bruto.precoAlternativo : bruto.alternativo);
    parcelas = bruto.parcelas || bruto.parcelamento || null;
  } else if (typeof bruto === 'string' && bruto.trim()) {
    tipo = bruto.trim();
  }
  if (!tipo) tipo = primeiro(oferta, ['condicaoPagamentoTipo', 'meioPagamentoPreco', 'precoCondicao']);
  if (!fonte) fonte = primeiro(oferta, ['fonteCondicaoPagamento', 'condicaoPagamentoFonte']);
  if (alternativo == null) {
    alternativo = valorMonetario(oferta, ['precoAlternativoCentavos'], ['precoAlternativo', 'precoSemPix', 'precoOutrosMeios', 'precoCartao']);
  }
  if (!parcelas) parcelas = primeiro(oferta, ['parcelas', 'parcelamento', 'precoAlternativoParcelas']);
  let parcelasNorm = null;
  if (parcelas && typeof parcelas === 'object') {
    const qtd = Number(parcelas.quantidade || parcelas.parcelas || parcelas.vezes || parcelas.count);
    const valorCentavos = parcelas.valorCentavos != null ? centavosInteiros(parcelas.valorCentavos)
      : parseCentavos(parcelas.valor != null ? parcelas.valor : parcelas.valorParcela);
    if (Number.isInteger(qtd) && qtd > 1 && valorCentavos != null) {
      parcelasNorm = { quantidade: qtd, valorCentavos, semJuros: parcelas.semJuros === true || parcelas.sem_juros === true };
    }
  } else if (typeof parcelas === 'string') {
    const m = parcelas.match(/(\d{1,2})\s*x(?:\s+de)?\s+R\$\s*([\d.]+(?:,\d{2})?)([^.]*)/i);
    if (m) parcelasNorm = { quantidade: Number(m[1]), valorCentavos: parseCentavos(m[2]), semJuros: /sem juros/i.test(m[3] || '') };
  }
  if (!parcelasNorm) {
    const qtd = Number(primeiro(oferta, ['parcelasQuantidade', 'quantidadeParcelas', 'precoAlternativoParcelasQuantidade']));
    const valorCentavos = valorMonetario(oferta, ['parcelaValorCentavos', 'valorParcelaCentavos'], ['parcelaValor', 'valorParcela', 'precoAlternativoParcelaValor']);
    if (Number.isInteger(qtd) && qtd > 1 && valorCentavos != null) {
      parcelasNorm = { quantidade: qtd, valorCentavos, semJuros: oferta.parcelasSemJuros === true || oferta.semJuros === true };
    }
  }
  const indicadoCondicionado = oferta.precoCondicionado === true || oferta.somentePix === true ||
    oferta.precoSomentePix === true || /pix/i.test(String(tipo || ''));
  if (!tipo && !indicadoCondicionado) return { condicao: null, erro: null };
  // Condicao comercial exige objeto estruturado com fonte conhecida.
  // Texto da mensagem, string solta ("pix") ou fonte qualquer nao
  // provam Pix/parcelas: bloqueia em vez de anunciar sem informar.
  const fontesCondicao = new Set(['pagina-ml', 'pagina-ml-bloco', 'json-ml-bloco',
    'api-ml-item', 'hub-ml-card', 'hub-ml-item-exato', 'shopee-api',
    'shopee-api-reconfirmacao', 'amazon-api']);
  const estruturada = Boolean(bruto && typeof bruto === 'object') &&
    fontesCondicao.has(String(fonte || '').trim().toLowerCase());
  if (!estruturada) return { condicao: null, erro: 'condicao_pagamento_nao_comprovada' };
  const rotulo = /pix/i.test(String(tipo || '')) ? 'Pix' : (tipo ? semEmoji(String(tipo)) : null);
  if (!rotulo || precoCentavos == null) return { condicao: null, erro: 'condicao_pagamento_nao_comprovada' };
  // Coerencia comercial: no Pix o alternativo (demais meios) e maior
  // que o Por; alternativo menor/igual e leitura de outro bloco e e
  // omitido, nunca exibido invertido. Parcelas so com total coerente
  // com o alternativo (tolerancia de arredondamento por parcela).
  let alternativoOk = alternativo != null && alternativo > precoCentavos
    ? alternativo : null;
  let parcelasOk = null;
  if (alternativoOk != null && parcelasNorm) {
    const total = parcelasNorm.quantidade * parcelasNorm.valorCentavos;
    if (Math.abs(total - alternativoOk) <= parcelasNorm.quantidade) {
      parcelasOk = parcelasNorm;
    }
  }
  return {
    condicao: {
      tipo: rotulo.toLowerCase() === 'pix' ? 'pix' : rotulo,
      rotulo,
      precoCentavos,
      precoAlternativoCentavos: alternativoOk,
      parcelas: parcelasOk,
      fonte: fonte || null
    },
    erro: null
  };
}


// OS-001D: modelo de mensagem congelado no snapshot aprovado.
// Cabecalho/rodape/urgencia/convite sao texto do usuario; preco, De,
// percentual, cupom e link de afiliado continuam exclusivos do motor.
// Convite (divulgacao) e diferenciado e nunca substitui o afiliado.
function normalizarModeloMensagem(bruto) {
  // Mesma validacao central do cadastro de modelos: texto/link
  // personalizado invalido bloqueia, nunca e apagado em silencio.
  return validacaoModelo.normalizarSnapshotModelo(bruto);
}
// Escolha explicita do modelo (OS-001D fechamento pontual): padrao da
// conta, modelo especifico ou ausencia. O snapshot preserva o tipo e
// o modelo efetivamente resolvido; "sem" nunca carrega modelo.
function normalizarEscolhaModelo(bruto, modelo) {
  if (!bruto || typeof bruto !== 'object') {
    return modelo && modelo.id
      ? { tipo: 'especifico', modeloId: modelo.id }
      : { tipo: 'sem', modeloId: null };
  }
  const tipo = String(bruto.tipo || '');
  if (!['padrao', 'especifico', 'sem'].includes(tipo)) {
    throw validacaoModelo.erroModelo(
      'Escolha de modelo invalida; selecione padrao, modelo especifico ou sem modelo.',
      'escolha_modelo_invalida');
  }
  if (tipo === 'sem') {
    if (modelo) {
      throw validacaoModelo.erroModelo(
        'Escolha sem modelo nao pode carregar modelo; operacao bloqueada.',
        'escolha_modelo_invalida');
    }
    return { tipo, modeloId: null };
  }
  const modeloId = modelo && modelo.id ? modelo.id
    : (bruto.modeloId ? String(bruto.modeloId) : null);
  if (tipo === 'especifico' && !modeloId) {
    throw validacaoModelo.erroModelo(
      'Modelo especifico sem identificacao; operacao bloqueada.',
      'escolha_modelo_invalida');
  }
  return { tipo, modeloId };
}


// Cupom vinculado: codigo + marketplace + conta + validade. Cupom de
// outro marketplace/conta, expirado ou sem vinculo nao entra na
// mensagem aprovada; bloqueia para nao anunciar cupom errado.
function marketplaceCupom(valor) {
  const bruto = String(valor || '').trim().toLowerCase();
  if (/mercado|meli|^ml$/.test(bruto)) return 'mercadolivre';
  if (/shopee/.test(bruto)) return 'shopee';
  if (/amazon/.test(bruto)) return 'amazon';
  return bruto || null;
}
function validarCupom(oferta, marketplace, usuario, agora) {
  const bruto = primeiro(oferta, ['cupom', 'cupomCodigo', 'coupon']);
  const codigo = bruto && !/^(nenhum|sem cupom)$/i.test(String(bruto).trim())
    ? semEmoji(String(bruto).replace(/^cupom:?\s*/i, '')) : null;
  if (!codigo) return { cupom: null, cupomInfo: null, erro: null };
  const infoBruta = (oferta.cupomInfo && typeof oferta.cupomInfo === 'object')
    ? oferta.cupomInfo : {};
  const info = {
    codigo,
    marketplace: marketplaceCupom(infoBruta.marketplace || oferta.cupomMarketplace || oferta.cupomLoja),
    usuario: String(infoBruta.usuario || oferta.cupomUsuario || oferta.cupomConta || '').trim().toLowerCase() || null,
    validade: String(infoBruta.validade || oferta.cupomValidade || oferta.cupomExpiraEm || '').trim() || null
  };
  const codigoInfo = infoBruta.codigo || infoBruta.code;
  if (codigoInfo && String(codigoInfo).trim().toUpperCase() !== codigo.toUpperCase()) {
    return { cupom: null, cupomInfo: info, erro: 'cupom_nao_comprovado' };
  }
  if (!info.marketplace || info.marketplace !== marketplace) {
    return { cupom: null, cupomInfo: info, erro: 'cupom_marketplace_divergente' };
  }
  if (!info.usuario || !usuario || info.usuario !== String(usuario).trim().toLowerCase()) {
    return { cupom: null, cupomInfo: info, erro: 'cupom_conta_divergente' };
  }
  if (!info.validade || !/^\d{4}-\d{2}-\d{2}/.test(info.validade)) {
    return { cupom: null, cupomInfo: info, erro: 'cupom_sem_validade' };
  }
  const hoje = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(agora ? new Date(agora) : new Date());
  if (info.validade.slice(0, 10) < hoje) {
    return { cupom: null, cupomInfo: info, erro: 'cupom_expirado' };
  }
  return { cupom: codigo, cupomInfo: info, erro: null };
}
// Extras comerciais em texto livre (cupom, Pix, parcelas, frete, %,
// desconto, preco) nunca entram sem validacao estruturada propria:
// o motor ja emite cupom/condicao/percentual comprovados. Extras
// descritivos nao comerciais podem permanecer.
function extraComercialNaoComprovado(texto) {
  const t = String(texto || '');
  return /cupom|voucher|cashback|\bpix\b|boleto|parcela|sem juros|frete|%\s*off|desconto|economize|por apenas|R\$\s*[\d.,]+|https?:\/\//i.test(t);
}
function limparExtras(extras) {
  return (Array.isArray(extras) ? extras : []).map((e) => semEmoji(e))
    .filter((e) => e && !extraComercialNaoComprovado(e) &&
      !/#publicidade|link de afiliado|vemdescontinho|descontinhos da babi/i.test(e));
}

function normalizarOferta(ofertaEntrada, opcoes) {
  const oferta = Object.assign({}, ofertaEntrada || {});
  // Snapshot aninhado e a fonte unica: proveniencia/identidade dele
  // nao se perdem ao aprovar item da fila (legado re-aprovado perdia
  // fonte/fonteDe/consultadoEm/catalogo e voltava para revisao com
  // resumo 0 aprovadas, mesmo com aprovacao registrada).
  const snapEntrada = oferta.precoSnapshot && typeof oferta.precoSnapshot === 'object'
    ? oferta.precoSnapshot : null;
  if (snapEntrada) {
    const herdar = {
      fonte: snapEntrada.fonte, fontePreco: snapEntrada.fonte,
      fonteDe: snapEntrada.fonteDe, consultadoEm: snapEntrada.consultadoEm,
      catalogoId: snapEntrada.catalogoId, anuncioId: snapEntrada.anuncioId,
      itemId: snapEntrada.anuncioId, shopId: snapEntrada.shopId,
      variacaoId: snapEntrada.variacaoId,
      condicaoPagamento: snapEntrada.condicaoPagamento,
      faixaCentavos: snapEntrada.faixaCentavos,
      precoCentavos: snapEntrada.precoCentavos,
      precoOriginalCentavos: snapEntrada.precoOriginalCentavos
    };
    // Preco novo no topo vence snapshot antigo: centavos so herdam
    // quando nenhum campo de preco foi apresentado (re-aprovar com
    // preco alterado nao pode ressuscitar o valor aprovado antes).
    const temPrecoTopo = ['preco', 'precoPor', 'precoAtual', 'price', 'valor',
      'precoAntigo', 'precoOriginal', 'precoDe'].some((c) => oferta[c] != null);
    for (const [campo, valor] of Object.entries(herdar)) {
      if (temPrecoTopo && (campo === 'precoCentavos' ||
          campo === 'precoOriginalCentavos')) continue;
      if ((oferta[campo] == null || oferta[campo] === '') && valor != null) {
        oferta[campo] = valor;
      }
    }
  }
  const opts = opcoes || {};
  // Link de afiliado aprovado e preservado: link curto da conta
  // (s.shopee/meli.la/shp.ee) vence offerLink longo do produto; nunca
  // substituir silenciosamente o link aprovado.
  const candidatosLink = ['linkAfiliado', 'link', 'offerLink', 'url', 'linkOriginal']
    .map((c) => String(oferta[c] || '').trim()).filter(Boolean);
  const linkCurtoConta = candidatosLink.find((u) => ehLinkCurtoConta(u));
  const link = String(linkCurtoConta || candidatosLink[0] || opts.linkOriginal || '').trim();
  const marketplace = marketplaceDaOferta(oferta, link);
  const variacaoId = primeiro(oferta, ['variacaoId', 'variationId', 'modelId', 'skuId']);
  const catalogoIdBruto = primeiro(oferta, ['catalogoId', 'catalogId']);
  const anuncioId = primeiro(oferta, ['anuncioId', 'itemId', 'listingId', 'idAnuncio']) || catalogoIdBruto;
  const catalogoId = catalogoIdBruto && String(catalogoIdBruto).toUpperCase() !== String(anuncioId).toUpperCase() ? String(catalogoIdBruto).toUpperCase() : (catalogoIdBruto ? String(catalogoIdBruto).toUpperCase() : null);
  const shopId = primeiro(oferta, ['shopId', 'lojaId', 'sellerId']);

  const faixaObj = oferta.faixaCentavos && typeof oferta.faixaCentavos === 'object' ? oferta.faixaCentavos : {};
  const faixaMin = centavosInteiros(faixaObj.min) != null ? centavosInteiros(faixaObj.min)
    : valorMonetario(oferta, ['precoMinCentavos'], ['precoMin', 'priceMin', 'precoFaixaMin']);
  const faixaMax = centavosInteiros(faixaObj.max) != null ? centavosInteiros(faixaObj.max)
    : valorMonetario(oferta, ['precoMaxCentavos'], ['precoMax', 'priceMax', 'precoFaixaMax']);
  let temFaixa = faixaMin != null && faixaMax != null && faixaMax > faixaMin;
  // Shopee: priceMax maior que priceMin nem sempre e faixa de
  // variacoes. Quando o desconto oficial do mesmo anuncio confere
  // exatamente com priceMin -> priceMax e nao ha faixa original
  // separada (min/maxBeforeDiscount), priceMax e o De comprovado da
  // variacao mais barata (ex.: Bolsa Luxor 22,99/75,00/69% OFF):
  // preco unico De/Por/%, nunca "A partir de". Faixa real de
  // variacoes (sem desconto conferindo, ou com faixa original
  // propria) continua "A partir de".
  let deShopeeFaixaCentavos = null;
  if (marketplace === 'shopee' && temFaixa && !variacaoId) {
    const taxaBruta = Number(primeiro(oferta,
      ['priceDiscountRate', 'percentualOff', 'descontoPercentual']));
    const taxa = taxaBruta > 0 && taxaBruta <= 1 ? taxaBruta * 100 : taxaBruta;
    const precoTopo = valorMonetario(oferta, ['precoCentavos'],
      ['preco', 'precoPor', 'price']);
    const temFaixaOriginal = primeiro(oferta,
      ['priceMinBeforeDiscount', 'priceMaxBeforeDiscount',
       'precoMinOriginal', 'precoMaxOriginal']) != null;
    const calculadoFaixa = Math.floor(((faixaMax - faixaMin) * 100) / faixaMax);
    if (!temFaixaOriginal && taxa > 0 && taxa < 100 &&
        Math.floor(taxa) === calculadoFaixa &&
        (precoTopo == null || precoTopo === faixaMin) &&
        primeiro(oferta, ['shopId', 'lojaId']) &&
        primeiro(oferta, ['itemId', 'anuncioId'])) {
      deShopeeFaixaCentavos = faixaMax;
      temFaixa = false;
      oferta.precoOriginalCentavos = faixaMax;
      oferta.fonteDe = 'shopee-api-item-exato';
      oferta.percentualOff = Math.floor(taxa);
      oferta.fontePercentual = 'shopee-api';
    }
  }

  let precoCentavos = null;
  let tipoPreco = 'por';
  if (variacaoId && primeiro(oferta, ['precoVariacao', 'precoVariacaoCentavos']) != null) {
    precoCentavos = valorMonetario(oferta, ['precoVariacaoCentavos'], ['precoVariacao']);
  }
  if (precoCentavos == null) {
    precoCentavos = valorMonetario(oferta, ['precoCentavos'], ['preco', 'precoPor', 'precoAtual', 'precoPromocional', 'price', 'valor']);
  }
  if (temFaixa && !variacaoId) {
    // Faixa sem variacao escolhida: menor valor comprovado, "A partir de".
    precoCentavos = faixaMin;
    tipoPreco = 'a_partir_de';
  } else if (precoCentavos == null && faixaMin != null) {
    precoCentavos = faixaMin;
    tipoPreco = temFaixa ? 'a_partir_de' : 'por';
  }

  let precoOriginalCentavos = null;
  let erroDeInvalido = null;
  let deIgualPor = false;
  if (precoCentavos != null && tipoPreco === 'por' && deComprovado(oferta, marketplace)) {
    const de = valorMonetario(oferta, ['precoOriginalCentavos'], ['precoAntigo', 'precoOriginal', 'precoDe', 'originalPrice', 'priceOriginal', 'precoCheio', 'original_price', 'previous_price', 'list_price', 'regular_amount', 'previous_amount', 'priceBeforeDiscount', 'priceMinBeforeDiscount']);
    if (de != null && de > precoCentavos) precoOriginalCentavos = de;
    else if (de != null && de < precoCentavos) {
      // RO-001: De estruturado afirmado menor que o Por e
      // inconsistencia de unidade/fonte (ex.: 165 reais gravado em
      // campo de centavos vira R$ 1,65). Nao aprovar/simular como
      // valida nem corrigir so na exibicao: bloqueia com erro claro
      // ate a origem entregar a unidade certa. De igual ao Por nao
      // e desconto: De e percentual sao descartados, sem bloqueio.
      erroDeInvalido = 'de_menor_que_por';
    } else if (de != null && de === precoCentavos) deIgualPor = true;
  }

  let percentualOff = null;
  let percentualOrigem = null;
  let percentualFonte = null;
  if (tipoPreco === 'por' && precoCentavos != null) {
    // Oficial comprovado manda; calculado sempre floor, nunca para cima.
    const calculado = precoOriginalCentavos != null
      ? Math.floor(((precoOriginalCentavos - precoCentavos) * 100) / precoOriginalCentavos) : null;
    const oficial = deIgualPor ? null : percentualComprovado(oferta);
    if (oficial && (calculado == null || oficial.valor <= calculado)) {
      percentualOff = oficial.valor;
      percentualOrigem = oficial.origem;
      percentualFonte = oficial.fonte;
    } else if (calculado != null && calculado > 0 && calculado < 100) {
      percentualOff = calculado;
      percentualOrigem = 'calculado_de_por_comprovados';
      percentualFonte = 'precoMotor';
    }
  }

  const condicaoInfo = condicaoPagamentoDaOferta(oferta, precoCentavos);
  const usuarioOferta = primeiro(oferta, ['_usuario', 'usuario', 'login']) || opts.usuario || null;
  const cupomInfoValidado = validarCupom(oferta, marketplace, usuarioOferta, opts.agora);
  const cupom = cupomInfoValidado.cupom;

  const snapshot = {
    versao: 'os001b-1',
    usuario: primeiro(oferta, ['_usuario', 'usuario', 'login']) || opts.usuario || null,
    marketplace,
    anuncioId: anuncioId != null ? (/^MLB-?\d+$/i.test(String(anuncioId)) ? String(anuncioId).toUpperCase().replace('-', '') : String(anuncioId)) : null,
    catalogoId: catalogoId || null,
    shopId: shopId != null ? String(shopId) : null,
    vendedorId: primeiro(oferta, ['vendedorId', 'sellerId', 'shopId', 'lojaId']) != null ? String(primeiro(oferta, ['vendedorId', 'sellerId', 'shopId', 'lojaId'])) : null,
    variacaoId: variacaoId != null ? String(variacaoId) : null,
    titulo: semEmoji(primeiro(oferta, ['titulo', 'nome', 'productName', 'title']) || opts.titulo || ''),
    precoCentavos,
    precoOriginalCentavos,
    faixaCentavos: temFaixa ? { min: faixaMin, max: faixaMax } : null,
    tipoPreco,
    percentualOff,
    percentualOficialNaoExibido: tipoPreco === 'a_partir_de'
      ? (percentualComprovado(oferta) ? percentualComprovado(oferta).valor : null) : null,
    percentualOrigem,
    percentualFonte,
    condicaoPagamento: condicaoInfo.condicao,
    precoAlternativoCentavos: condicaoInfo.condicao ? condicaoInfo.condicao.precoAlternativoCentavos : null,
    erroPreco: erroDeInvalido || condicaoInfo.erro || cupomInfoValidado.erro ||
      (oferta.condicaoIndeterminada === true && !condicaoInfo.condicao
        ? 'condicao_pagamento_indeterminada' : null),
    cupom: cupom || null,
    extras: limparExtras(oferta.extras),
    fonte: primeiro(oferta, ['fontePreco', 'fonte', 'origemPreco']) || opts.fonte || null,
    fonteDe: primeiro(oferta, ['fonteDe', 'precoOriginalFonte', 'deFonte']) || null,
    consultadoEm: primeiro(oferta, ['consultadoEm', 'precoConsultadoEm', 'capturadoEm']) || opts.consultadoEm || null,
    linkAfiliado: link || null,
    modeloMensagem: normalizarModeloMensagem(oferta.modeloMensagem),
    escolhaModelo: null,
    imagem: primeiro(oferta, ['imagem', 'imageUrl', 'foto', 'imagemUrl']) || null
  };
  if (cupom) snapshot.cupomInfo = cupomInfoValidado.cupomInfo;
  snapshot.escolhaModelo = normalizarEscolhaModelo(
    oferta.escolhaModelo, snapshot.modeloMensagem);
  return snapshot;
}

// RO-001: consistencia monetaria de um snapshot ja montado (ex.:
// vindo da fila/backup). De afirmado menor que o Por, percentual
// incompativel com De/Por comprovados ou faixa invertida bloqueiam
// aprovacao/simulacao; percentual oficial arredondado (floor ou
// +-1) e Pix x alternativo nao sao incompatibilidade.
function validarSnapshotConsistente(snap) {
  if (!snap || typeof snap !== 'object') return null;
  const por = centavosInteiros(snap.precoCentavos);
  const de = centavosInteiros(snap.precoOriginalCentavos);
  if (por != null && de != null && de < por) return 'de_menor_que_por';
  if (por != null && de != null && de === por && snap.percentualOff) {
    return 'percentual_incompativel';
  }
  if (por != null && de != null && de > por && snap.percentualOff) {
    const calculado = Math.floor(((de - por) * 100) / de);
    if (Number(snap.percentualOff) > calculado) {
      return 'percentual_incompativel';
    }
  }
  const faixa = snap.faixaCentavos;
  if (faixa && centavosInteiros(faixa.min) != null &&
      centavosInteiros(faixa.max) != null && faixa.max < faixa.min) {
    return 'faixa_invertida';
  }
  return null;
}

// Rotulos exibidos (Garimpo, fila, previa) nascem do MESMO snapshot
// da mensagem aprovada: Pix/alternativo/parcelas nunca ficam ocultos
// nem divergem entre card, dadosComerciais e mensagem.
function rotulosSnapshot(snap) {
  const s = snap || {};
  const rotuloPreco = s.precoCentavos != null
    ? ((s.tipoPreco === 'a_partir_de' ? 'A partir de ' : 'Por ') +
      formatarCentavos(s.precoCentavos) +
      (s.percentualOff ? ' (' + s.percentualOff + '% OFF)' : '') +
      (s.condicaoPagamento ? ' no ' + s.condicaoPagamento.rotulo : ''))
    : null;
  const parc = s.condicaoPagamento && s.condicaoPagamento.parcelas;
  const rotuloAlternativo = (s.condicaoPagamento && s.precoAlternativoCentavos != null)
    ? ('Ou ' + formatarCentavos(s.precoAlternativoCentavos) +
      (parc ? ' em ' + parc.quantidade + 'x' +
        (parc.valorCentavos ? ' de ' + formatarCentavos(parc.valorCentavos) : '') +
        (parc.semJuros ? ' sem juros' : '')
        : ' nos demais meios de pagamento'))
    : null;
  return {
    rotuloPreco,
    // De somente maior que o Por, ambos em centavos do snapshot:
    // snapshot velho com De em reais no campo de centavos (ex.:
    // 3299) nunca vira "De R$ 32,99" no card.
    rotuloDe: (s.precoOriginalCentavos != null && s.precoCentavos != null &&
        s.precoOriginalCentavos > s.precoCentavos)
      ? 'De ' + formatarCentavos(s.precoOriginalCentavos) : null,
    rotuloAlternativo
  };
}

function montarMensagem(snapshotEntrada, extras, opcoes) {
  const s = snapshotEntrada && snapshotEntrada.versao === 'os001b-1'
    ? snapshotEntrada : normalizarOferta(snapshotEntrada);
  const partes = [];
  const modelo = s.modeloMensagem || null;
  if (modelo && modelo.cabecalho) partes.push(modelo.cabecalho);
  if (s.titulo) partes.push('*' + s.titulo.replace(/\*/g, '') + '*');
  if (s.precoOriginalCentavos != null && s.precoCentavos != null && s.precoOriginalCentavos > s.precoCentavos) {
    partes.push('~De ' + formatarCentavos(s.precoOriginalCentavos) + '~');
  }
  if (s.precoCentavos != null && !s.erroPreco) {
    const rotulo = s.tipoPreco === 'a_partir_de' ? 'A partir de' : 'Por';
    const pct = s.percentualOff ? ' (' + s.percentualOff + '% OFF)' : '';
    const cond = s.condicaoPagamento ? ' no ' + s.condicaoPagamento.rotulo : '';
    partes.push(rotulo + ' *' + formatarCentavos(s.precoCentavos) + '*' + pct + cond);
    if (s.condicaoPagamento && s.precoAlternativoCentavos != null) {
      const parc = s.condicaoPagamento.parcelas;
      partes.push(parc
        ? 'Ou ' + formatarCentavos(s.precoAlternativoCentavos) + ' em ' + parc.quantidade + 'x' + (parc.semJuros ? ' sem juros' : '') + '.'
        : 'Ou ' + formatarCentavos(s.precoAlternativoCentavos) + ' nos demais meios de pagamento.');
    }
  }
  const extrasLimpos = limparExtras(
    Array.isArray(extras) ? extras : (Array.isArray(s.extras) ? s.extras : []));
  if (s.cupom) extrasLimpos.push('Cupom: ' + s.cupom);
  if (extrasLimpos.length) partes.push(extrasLimpos.join('\n'));
  if (s.linkAfiliado) partes.push(s.linkAfiliado);
  if (modelo && modelo.rodape) partes.push(modelo.rodape);
  const urgencia = modelo ? modelo.urgencia : URGENCIA;
  const blocoUrgencia = urgencia ? '_' + urgencia + '_' : null;
  // Compatibilidade: aprovacoes anteriores a OS-001D complementar
  // tinham convite antes da urgencia; a mensagem aprovada antiga
  // continua valida byte a byte (nunca reescrita em silencio).
  const ordemLegada = opcoes && opcoes.ordemLegada === true;
  if (blocoUrgencia && !ordemLegada) partes.push(blocoUrgencia);
  if (modelo && modelo.conviteAtivo && (modelo.conviteTexto || modelo.conviteLinks.length)) {
    // Convite de divulgacao: bloco proprio APOS a urgencia (CTO
    // OS-001D), diferenciado e sem repetir o link aprovado da oferta.
    // A previa clicavel continua apontando para o link de afiliado,
    // que e o primeiro link da mensagem.
    const linksConvite = modelo.conviteLinks.filter((l) => l !== s.linkAfiliado);
    const bloco = [modelo.conviteTexto].concat(linksConvite).filter(Boolean).join('\n');
    if (bloco) partes.push(bloco);
  }
  if (blocoUrgencia && ordemLegada) partes.push(blocoUrgencia);
  return partes.join('\n\n');
}

// Aprovado x atual: qualquer centavo, De, identidade ou link diferente
// exige nova aprovacao; nunca substituir silenciosamente.
function canonico(v){if(Array.isArray(v))return '['+v.map(canonico).join(',')+']';if(v&&typeof v==='object')return '{'+Object.keys(v).sort().filter(k=>v[k]!==undefined).map(k=>JSON.stringify(k)+':'+canonico(v[k])).join(',')+'}';return JSON.stringify(v===undefined?null:v);}
function compararAprovado(aprovadoEntrada, atualEntrada) {
  const a = aprovadoEntrada && aprovadoEntrada.versao === 'os001b-1' ? aprovadoEntrada : normalizarOferta(aprovadoEntrada);
  const b = atualEntrada && atualEntrada.versao === 'os001b-1' ? atualEntrada : normalizarOferta(atualEntrada);
  const divergencias = [];
  const idsA = [a.anuncioId, a.catalogoId].filter(Boolean).map((x) => String(x).toUpperCase());
  const idsB = [b.anuncioId, b.catalogoId].filter(Boolean).map((x) => String(x).toUpperCase());
  const identidadeEquivalente = idsA.some((x) => idsB.includes(x));
  if (idsA.length && idsB.length && !identidadeEquivalente) divergencias.push('anuncio');
  if (idsA.length && !idsB.length) divergencias.push('identidade');
  const tituloNorm = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  // Titulo e identidade no ML (catalogo x item); na Shopee a identidade
  // e item+loja e o productName da API pode vir truncado.
  if (a.marketplace === 'mercadolivre' && a.titulo && !identidadeEquivalente && tituloNorm(a.titulo) !== tituloNorm(b.titulo)) divergencias.push('titulo');
  if (a.variacaoId && b.variacaoId && a.variacaoId !== b.variacaoId) divergencias.push('variacao');
  if ((a.shopId || a.vendedorId || null) !== (b.shopId || b.vendedorId || null) && (a.shopId || a.vendedorId) && (b.shopId || b.vendedorId)) divergencias.push('vendedor');
  if (canonico(a.faixaCentavos || null) !== canonico(b.faixaCentavos || null)) divergencias.push('faixa_precos');
  if ((a.marketplace || null) !== (b.marketplace || null)) divergencias.push('marketplace');
  if ((a.cupom || null) !== (b.cupom || null)) divergencias.push('cupom');
  if (a.cupom && canonico(a.cupomInfo || null) !== canonico(b.cupomInfo || null)) divergencias.push('cupom');
  if (canonico(limparExtras(a.extras)) !== canonico(limparExtras(b.extras))) divergencias.push('extras');
  if (a.usuario && b.usuario && a.usuario !== b.usuario) divergencias.push('usuario');
  if (a.precoCentavos == null || b.precoCentavos == null) divergencias.push('preco_nao_confirmado');
  else if (a.precoCentavos !== b.precoCentavos) divergencias.push('preco');
  if ((a.precoOriginalCentavos || null) !== (b.precoOriginalCentavos || null)) divergencias.push('preco_original');
  if (a.tipoPreco !== b.tipoPreco) divergencias.push('tipo_preco');
  const condA = a.condicaoPagamento ? a.condicaoPagamento.tipo : null;
  const condB = b.condicaoPagamento ? b.condicaoPagamento.tipo : null;
  if (condA !== condB) divergencias.push('condicao_pagamento');
  if ((a.precoAlternativoCentavos || null) !== (b.precoAlternativoCentavos || null)) divergencias.push('preco_alternativo');
  // Percentual e afirmacao da mensagem aprovada: se o aprovado afirma
  // X% OFF, a reconfirmacao precisa provar o mesmo X. Percentual atual
  // nao afirmado na mensagem nao a falsifica (o preco e o que foi
  // reconfirmado em centavos); afirmado e nao reconfirmado bloqueia.
  if (a.percentualOff != null && a.percentualOff !== (b.percentualOff || null)) divergencias.push('percentual_off');
  const parcA = a.condicaoPagamento && a.condicaoPagamento.parcelas;
  const parcB = b.condicaoPagamento && b.condicaoPagamento.parcelas;
  if (canonico(parcA || null) !== canonico(parcB || null)) divergencias.push('parcelas');
  if (a.erroPreco || b.erroPreco) divergencias.push('condicao_pagamento_nao_comprovada');
  if (a.linkAfiliado && b.linkAfiliado && a.linkAfiliado !== b.linkAfiliado) divergencias.push('link');
  return {
    ok: divergencias.length === 0,
    exigeNovaAprovacao: divergencias.length > 0,
    divergencias,
    aprovado: a,
    atual: b
  };
}

module.exports = {
  URGENCIA,
  parseCentavos,
  centavosInteiros,
  valorMonetario,
  ehLinkCurtoConta,
  formatarCentavos,
  semEmoji,
  normalizarOferta,
  montarMensagem,
  rotulosSnapshot,
  compararAprovado,
  normalizarModeloMensagem,
  validarCupom,
  limparExtras,
  fonteEstruturadaValida,
  validarSnapshotConsistente
};
