'use strict';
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
function normalizarTitulo(titulo) {
  return String(titulo || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}
function mesmoProduto(oferta, node) {
  if (!oferta || !node) return false;
  if (oferta.itemId && node.itemId) {
    if (String(oferta.itemId) !== String(node.itemId)) return false;
    return !oferta.shopId || !node.shopId || String(oferta.shopId) === String(node.shopId);
  }
  const a = normalizarTitulo(oferta.titulo || oferta.productName);
  const b = normalizarTitulo(node.productName || node.titulo);
  if (!a || !b) return false;
  return a === b || (Math.min(a.length, b.length) >= 20 && (a.startsWith(b) || b.startsWith(a)));
}
function nodesDaResposta(resposta) {
  if (Array.isArray(resposta)) return resposta;
  const dados = (resposta && resposta.dados) || resposta || {};
  const oferta = (dados.data && dados.data.productOfferV2) || dados.productOfferV2 || {};
  return Array.isArray(oferta.nodes) ? oferta.nodes : [];
}
function confirmarPreco(oferta, resposta) {
  const nodes = nodesDaResposta(resposta);
  const esperado = precoDaOferta(oferta);
  if (esperado === null || !Array.isArray(nodes)) return false;
  return nodes.filter((node) => mesmoProduto(oferta, node)).some((node) => {
    const atual = parsePreco(node.priceMin) || parsePreco(node.price);
    return atual !== null && Math.abs(atual - esperado) <= 0.01;
  });
}
module.exports = { parsePreco, precoDaOferta, normalizarTitulo, mesmoProduto, nodesDaResposta, confirmarPreco };
