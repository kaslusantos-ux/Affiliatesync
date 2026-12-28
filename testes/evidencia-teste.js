'use strict';
/* CTO-02: fixture de link ML ja comprovado precisa carregar a tupla
   de evidencia vinculada (conta/etiqueta/item+catalogo/link/alvo/
   origem verificada), como o registro real pos-CTO-02. Uso:
   salvarLink({ link, usuario, marketplace: 'mercadolivre', itemId,
     ...evidenciaTeste(link, usuario, itemId) }, op) */
function evidenciaTeste(link, usuario, itemId, catalogoId, etiqueta) {
  const tag = etiqueta || 'tag-teste';
  // CTO-03: aprovacao/envio conferem a etiqueta ATUAL da conta no
  // servidor; fixture registra a etiqueta da evidencia como atual.
  try {
    require('../credenciaisUsuario').salvar(usuario, { mlEtiqueta: tag });
  } catch (e) {}
  return {
    etiqueta: tag,
    comprovacao: 'comprovada',
    evidencia: {
      usuario: String(usuario || '').trim().toLowerCase(),
      etiqueta: tag,
      itemId: itemId ? String(itemId).toUpperCase() : null,
      catalogoId: catalogoId ? String(catalogoId).toUpperCase() : null,
      linkGerado: link,
      alvoPedido: 'https://produto.mercadolivre.com.br/' +
        String(itemId || catalogoId || 'MLB123456').replace(/^(MLB)(\d+)$/, '$1-$2'),
      origemVerificada: 'createLink_origem_declarada',
      verificadoEm: '2026-12-28T00:00:00.000Z',
      versaoCodigo: 'teste'
    }
  };
}
module.exports = { evidenciaTeste };
