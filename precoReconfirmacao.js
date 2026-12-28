'use strict';
// Reconfirmação de preço Shopee.
// Diagnóstico do teste de 18/12 14:11 (5 selecionadas, 1 enviada, 4 puladas):
// a busca antiga usava sortType=1 com keyword, que a API responde com
// erro GraphQL 10000 ("System Error") na maioria das chamadas, repetia a
// mesma busca 2x por variação (até 10 chamadas/oferta) e engolia o erro
// retornando só false, sem log. Aqui a análise é pura e explicável: quem
// chama decide as consultas (itemId/shopId primeiro, keyword sem sortType
// como reserva) e registra o motivo em português.
const TOLERANCIA = 0; // OS-001A ajuste CTO: comparacao em centavos inteiros, sem tolerancia
function centavos(v){return Math.round(Number(v)*100);}

function parsePreco(valor) {
  if (typeof valor === 'number') return Number.isFinite(valor) && valor > 0 ? valor : null;
  if (typeof valor !== 'string') return null;
  const m = valor.replace(/\s/g, '').match(/\d[\d.,]*/);
  if (!m) return null;
  let s = m[0].replace(/[.,]+$/, '');
  if (s.includes('.') && s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (s.includes(',')) s = s.replace(',', '.');
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function precoDaOferta(oferta) {
  if (!oferta || typeof oferta !== 'object') return null;
  for (const campo of ['preco', 'precoMin', 'priceMin', 'price']) {
    const n = parsePreco(oferta[campo]);
    if (n !== null) return n;
  }
  const texto = String(oferta.msg || oferta.mensagem || '');
  const valores = Array.from(texto.matchAll(/R\$\s*([\d.,]+)/g), (m) => parsePreco(m[1])).filter((n) => n !== null);
  return valores.length ? Math.min.apply(null, valores) : null;
}

function tituloDaOferta(oferta) {
  if (!oferta || typeof oferta !== 'object') return '';
  return String(oferta.titulo || oferta.nome || oferta.productName || (oferta.bruto && oferta.bruto.productName) || '').trim();
}

// IDs reais da API: campo direto, objeto bruto do garimpo ou o próprio
// productLink (…-i.<shopId>.<itemId> ou /product/<shopId>/<itemId>).
function idsDaOferta(oferta) {
  const bruto = (oferta && oferta.bruto) || {};
  let itemId = oferta && (oferta.itemId || bruto.itemId);
  let shopId = oferta && (oferta.shopId || bruto.shopId);
  if (!itemId || !shopId) {
    const links = [oferta && oferta.productLink, oferta && oferta.linkProduto, bruto.productLink, oferta && oferta.link];
    for (const link of links) {
      const m = String(link || '').match(/(?:-i\.|\/product\/)(\d+)[./](\d+)/);
      if (m) { shopId = shopId || m[1]; itemId = itemId || m[2]; break; }
    }
  }
  return {
    itemId: itemId ? String(itemId) : null,
    shopId: shopId ? String(shopId) : null,
  };
}

function normalizarTitulo(titulo) {
  return String(titulo || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function mesmoProduto(oferta, node) {
  if (!oferta || !node) return false;
  const ids = idsDaOferta(oferta);
  if (ids.itemId && node.itemId) {
    if (String(ids.itemId) !== String(node.itemId)) return false;
    return !ids.shopId || !node.shopId || String(ids.shopId) === String(node.shopId);
  }
  // OS-001A: titulo auxilia busca, nunca comprova identidade sem itemId/shopId.
  return false;
}

function formatarReal(valor) {
  return valor == null ? 'sem preço' : 'R$ ' + Number(valor).toFixed(2).replace('.', ',');
}

// Faixa atual das variantes: o preço salvo confirma se for o mínimo OU
// qualquer valor dentro de [priceMin, priceMax] (variação equivalente
// real da API). Fora da faixa, não confirma: enviar seria anunciar
// preço desatualizado, e inventar/atualizar a mensagem não é permitido.
function faixaAtual(node) {
  const min = parsePreco(node.priceMin) || parsePreco(node.price);
  const max = parsePreco(node.priceMax) || min;
  if (min === null) return null;
  return { min: Math.min(min, max), max: Math.max(min, max) };
}

// Evidencia comercial atual: somente campos que a plataforma devolveu
// NESTA reconsulta. Nada e herdado da oferta aprovada (cupom, condicao
// de pagamento ou percentual antigos nao provam o presente).
function evidenciaAtualDoNode(node) {
  if (!node) return null;
  return {
    itemId: node.itemId != null ? String(node.itemId) : null,
    shopId: node.shopId != null ? String(node.shopId) : null,
    productName: node.productName || null,
    shopName: node.shopName || null,
    priceMin: parsePreco(node.priceMin) || parsePreco(node.price),
    priceMax: parsePreco(node.priceMax) || parsePreco(node.priceMin) || parsePreco(node.price),
    price: parsePreco(node.price),
    priceDiscountRate: node.priceDiscountRate != null ? Number(node.priceDiscountRate) : null,
    priceBeforeDiscount: parsePreco(node.priceBeforeDiscount),
    priceMinBeforeDiscount: parsePreco(node.priceMinBeforeDiscount),
    priceMaxBeforeDiscount: parsePreco(node.priceMaxBeforeDiscount),
    originalPrice: parsePreco(node.originalPrice),
    imageUrl: node.imageUrl || null
  };
}

function analisarConfirmacao(oferta, nodes) {
  const precoSalvo = precoDaOferta(oferta);
  const ids = idsDaOferta(oferta);
  const base = { precoSalvo, itemId: ids.itemId, shopId: ids.shopId, tolerancia: TOLERANCIA };
  if (precoSalvo === null) {
    return Object.assign(base, { ok: false, codigo: 'sem_preco_salvo', motivo: 'A oferta salva não tem preço para reconfirmar; não enviada para não anunciar preço inventado.' });
  }
  const lista = nodesDaResposta(nodes);
  const encontrados = lista.filter((node) => mesmoProduto(oferta, node));
  if (!encontrados.length) {
    return Object.assign(base, {
      ok: false, codigo: 'produto_nao_encontrado', resultados: lista.length,
      motivo: 'Produto não encontrado na resposta atual da Shopee (' + lista.length + ' resultado(s) consultado(s)); preço salvo de ' + formatarReal(precoSalvo) + ' não confirmado, oferta não enviada.',
    });
  }
  for (const node of encontrados) {
    const faixa = faixaAtual(node);
    if (!faixa) continue;
    // OS-001A: faixa nao comprova preco de variacao; so o minimo (Por exibido) confirma.
    if (centavos(precoSalvo) === centavos(faixa.min)) {
      const variante = false;
      return Object.assign(base, {
        ok: true, codigo: variante ? 'confirmado_variante' : 'confirmado',
        itemId: node.itemId ? String(node.itemId) : ids.itemId,
        shopId: node.shopId ? String(node.shopId) : ids.shopId,
        precoAtualMin: faixa.min, precoAtualMax: faixa.max,
        evidenciaAtual: evidenciaAtualDoNode(node),
        motivo: variante
          ? 'Preço salvo de ' + formatarReal(precoSalvo) + ' confirmado como variação atual do produto (faixa de ' + formatarReal(faixa.min) + ' a ' + formatarReal(faixa.max) + ' na Shopee).'
          : 'Preço de ' + formatarReal(precoSalvo) + ' confirmado na Shopee agora.',
      });
    }
  }
  const faixa = faixaAtual(encontrados[0]);
  return Object.assign(base, {
    ok: false, codigo: 'preco_mudou',
    itemId: encontrados[0].itemId ? String(encontrados[0].itemId) : ids.itemId,
    shopId: encontrados[0].shopId ? String(encontrados[0].shopId) : ids.shopId,
    precoAtualMin: faixa ? faixa.min : null, precoAtualMax: faixa ? faixa.max : null,
    evidenciaAtual: evidenciaAtualDoNode(encontrados[0]),
    motivo: 'O preço mudou na Shopee: salvo ' + formatarReal(precoSalvo) + ', atual ' + (faixa ? (faixa.min === faixa.max ? formatarReal(faixa.min) : 'de ' + formatarReal(faixa.min) + ' a ' + formatarReal(faixa.max)) : 'sem preço') + '; oferta não enviada para não anunciar preço desatualizado.',
  });
}

function confirmarPreco(oferta, nodes) {
  return analisarConfirmacao(oferta, nodes).ok;
}

function nodesDaResposta(resultado) {
  if (Array.isArray(resultado)) return resultado;
  const dados = resultado && resultado.dados;
  const nodes = dados && dados.data && dados.data.productOfferV2 && dados.data.productOfferV2.nodes;
  return Array.isArray(nodes) ? nodes : [];
}

// Erro que vale repetir (seguro: consulta de leitura, nada é enviado):
// erro GraphQL da Shopee (ex.: 10000 System Error), HTTP != 200 ou
// resposta sem dados. Produto ausente/preço mudado NÃO se repete igual.
function erroRepetivel(resultado) {
  if (!resultado || typeof resultado !== 'object') return 'resposta vazia da Shopee';
  const dados = resultado.dados;
  if (dados && Array.isArray(dados.errors) && dados.errors.length) {
    const e = dados.errors[0] || {};
    return 'erro da Shopee ' + (e.extensions && e.extensions.code ? e.extensions.code : '') + ' ' + (e.message || '');
  }
  if (resultado.httpStatus && resultado.httpStatus !== 200) return 'HTTP ' + resultado.httpStatus + ' da Shopee';
  if (!dados || !dados.data) return 'resposta sem dados da Shopee';
  return null;
}

module.exports = { evidenciaAtualDoNode, parsePreco, precoDaOferta, tituloDaOferta, idsDaOferta, normalizarTitulo, mesmoProduto, faixaAtual, formatarReal, analisarConfirmacao, confirmarPreco, nodesDaResposta, erroRepetivel, TOLERANCIA };
