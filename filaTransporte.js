'use strict';
// Transporte da fila (PUT /api/whatsapp-auto/fila): o cliente omite
// campos do item somente quando sao exatamente iguais aos de `p`
// (oferta === p, msg/mensagem === mensagem canonica de p, aprovacao/
// snapshot repetidos no item) e lista o que omitiu em
// `transporteCompacto`. Aqui o servidor reidrata apenas o listado,
// antes de enriquecimento/saneamento, de modo que a forma persistida
// e identica a do payload antigo sem compactacao. Divergencia nunca
// e descartada: campo divergente nem e omitido pelo cliente; marcador
// desconhecido ou sem `p` deixa o item intocado (nada e inventado).
// O limite do servidor (express.json 512kb) nao muda.

const CAMPOS = [
  'oferta', 'titulo', 'msg', 'mensagem', 'aprovacaoId',
  'aprovacaoVersao', 'precoSnapshot', 'mensagemAprovada'
];

function mensagemCanonica(p) {
  return p.mensagemAprovada || p.mensagemPronta || p.mensagemProposta ||
    p.mensagemPreview ||
    (p.dadosComerciais && p.dadosComerciais.mensagem) || '';
}

function cloneJson(valor) {
  return valor === undefined ? undefined
    : JSON.parse(JSON.stringify(valor));
}

function valorReidratado(campo, p) {
  switch (campo) {
    // Clone: no payload antigo oferta/precoSnapshot chegavam como
    // objetos separados de p; mutar p nao pode mutar a copia.
    case 'oferta': return cloneJson(p);
    case 'precoSnapshot': return cloneJson(p.precoSnapshot);
    case 'msg':
    case 'mensagem': return mensagemCanonica(p);
    default: return p[campo];
  }
}

// Compactacao v2 dentro de `p` (incidente 01/01/2027: fila de ~100
// ofertas estourou 512kb mesmo com a v1): o cliente omite campos
// nulos de p e aliases exatamente iguais a outro campo de p,
// listando tudo em p.transporteCompactoP = { n: [campos nulos],
// i: [[campo, fonte], ...], d: 1 se dadosComerciais.mensagem foi
// omitida por ser igual a mensagem canonica }. Aqui reidratamos
// somente o listado; marcador invalido ou campo presente no corpo
// deixa p intocado (nada e inventado, divergencia nunca descartada).
const ALIASES_P = {
  nome: 'titulo', productName: 'titulo',
  msg: 'mensagemAprovada', mensagemPreview: 'mensagemAprovada',
  mensagemPronta: 'mensagemAprovada', mensagemProposta: 'mensagemAprovada',
  link: 'linkAfiliado', offerLink: 'linkAfiliado',
  foto: 'imagem', imageUrl: 'imagem', urlOriginal: 'productLink'
};
function reidratarPTransporte(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return p;
  const m = p.transporteCompactoP;
  if (!m || typeof m !== 'object' || Array.isArray(m)) return p;
  const nulos = Array.isArray(m.n) ? m.n : null;
  const iguais = Array.isArray(m.i) ? m.i : null;
  if (!nulos || !iguais) return p;
  const valido = nulos.every((c) => typeof c === 'string' &&
      !Object.prototype.hasOwnProperty.call(p, c)) &&
    iguais.every((par) => Array.isArray(par) && par.length === 2 &&
      ALIASES_P[par[0]] === par[1] &&
      !Object.prototype.hasOwnProperty.call(p, par[0]) &&
      Object.prototype.hasOwnProperty.call(p, par[1]));
  if (!valido) return p;
  // V2: d so e valido com fonte explicita fora de dadosComerciais;
  // sem ela a mensagem seria inventada vazia (unica fonte omitida).
  const fonteExplicita = p.mensagemAprovada || p.mensagemPronta ||
    p.mensagemProposta || p.mensagemPreview || '';
  if (m.d && (!p.dadosComerciais || !fonteExplicita ||
      Object.prototype.hasOwnProperty.call(p.dadosComerciais, 'mensagem'))) return p;
  nulos.forEach((c) => { p[c] = null; });
  iguais.forEach(([campo, fonte]) => { p[campo] = p[fonte]; });
  if (m.d) p.dadosComerciais.mensagem = fonteExplicita;
  delete p.transporteCompactoP;
  return p;
}

function reidratarItemTransporte(item) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
  if (item.p && typeof item.p === 'object' && !Array.isArray(item.p)) {
    reidratarPTransporte(item.p);
  }
  const marcador = item.transporteCompacto;
  if (!Array.isArray(marcador)) return item;
  const p = item.p;
  if (!p || typeof p !== 'object' || Array.isArray(p)) return item;
  const campos = [...new Set(marcador)];
  if (campos.some((campo) => !CAMPOS.includes(campo))) return item;
  // Campo listado mas presente no corpo e divergencia de protocolo:
  // nao sobrescreve o que veio; mantem item e marcador intocados.
  if (campos.some((campo) =>
    Object.prototype.hasOwnProperty.call(item, campo))) return item;
  for (const campo of campos) item[campo] = valorReidratado(campo, p);
  delete item.transporteCompacto;
  return item;
}

function reidratarFilaTransporte(fila) {
  if (Array.isArray(fila)) fila.forEach(reidratarItemTransporte);
  return fila;
}

module.exports = {
  CAMPOS_TRANSPORTE: CAMPOS.slice(),
  mensagemCanonica,
  reidratarItemTransporte,
  reidratarPTransporte,
  reidratarFilaTransporte
};
