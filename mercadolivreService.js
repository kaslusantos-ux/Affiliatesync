'use strict';
/* Saneamento RO-001/RO-002: nenhum formatador comercial paralelo.
   Compatibilidade de nome apenas; a mensagem nasce exclusivamente
   do motor central (precoMotor via ofertaFormato). */
const formato = require('./ofertaFormato');

function formatarOfertaMercadoLivre(produto, linkAfiliado, cupom) {
  const oferta = Object.assign({}, produto || {}, {
    marketplace: 'mercadolivre',
    titulo: (produto && (produto.titulo || produto.nome || produto.title)) || '',
    linkAfiliado: linkAfiliado || (produto && (produto.linkAfiliado || produto.link)) || ''
  });
  if (cupom && typeof cupom === 'object') oferta.cupomInfo = cupom;
  formato.aplicarFormatoOferta(oferta);
  return oferta.mensagemProposta || oferta.mensagemPronta || '';
}

module.exports = { formatarOfertaMercadoLivre };
