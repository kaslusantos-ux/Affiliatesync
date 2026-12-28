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

function reidratarItemTransporte(item) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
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
  reidratarFilaTransporte
};
