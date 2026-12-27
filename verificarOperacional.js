'use strict';
// OS-001C fechamento: verificador operacional unico (simulacao e envio
// real usam exatamente este). A evidencia atual da Shopee e reconstruida
// SOMENTE com dados reconfirmados pela plataforma nesta consulta:
// identidade, faixa de preco e percentual oficial do node atual.
// Condicoes comerciais antigas da oferta aprovada (cupom, Pix, De,
// percentual) nunca sao copiadas como prova atual: se a mensagem
// aprovada afirma algo que a plataforma nao reconfirmou, a comparacao
// diverge e exige nova aprovacao. O unico campo reaproveitado e o link
// de afiliado aprovado, que e identidade (titularidade ja comprovada
// pelo servidor), nao condicao comercial.
const envioSeguro = require('./envioSeguro');
const motor = require('./precoMotor');

function snapshotAtualShopee(oferta, resultado) {
  const snapAprovado = oferta.precoSnapshot || {};
  const evidencia = (resultado && resultado.evidenciaAtual) || {};
  const atual = {
    _usuario: oferta._usuario || oferta.usuario || snapAprovado.usuario || null,
    marketplace: 'shopee',
    titulo: evidencia.productName || '',
    itemId: evidencia.itemId || resultado.itemId || null,
    shopId: evidencia.shopId || resultado.shopId || null,
    precoMin: evidencia.priceMin != null ? evidencia.priceMin : resultado.precoAtualMin,
    precoMax: evidencia.priceMax != null ? evidencia.priceMax : resultado.precoAtualMax,
    preco: evidencia.price != null ? evidencia.price
      : (evidencia.priceMin != null ? evidencia.priceMin : resultado.precoAtualMin),
    // Desconto/original reconfirmados NESTA consulta entram com a
    // mesma interpretacao do Garimpo (motor): De so com campo
    // original estruturado ou priceMax conferindo com o desconto
    // oficial; percentual oficial sem De fabricado.
    priceDiscountRate: evidencia.priceDiscountRate != null
      ? evidencia.priceDiscountRate : null,
    percentualOff: evidencia.priceDiscountRate != null
      ? evidencia.priceDiscountRate : null,
    fontePercentual: evidencia.priceDiscountRate != null ? 'shopee-api' : null,
    priceBeforeDiscount: evidencia.priceBeforeDiscount != null
      ? evidencia.priceBeforeDiscount : null,
    priceMinBeforeDiscount: evidencia.priceMinBeforeDiscount != null
      ? evidencia.priceMinBeforeDiscount : null,
    priceMaxBeforeDiscount: evidencia.priceMaxBeforeDiscount != null
      ? evidencia.priceMaxBeforeDiscount : null,
    precoOriginal: evidencia.originalPrice != null
      ? evidencia.originalPrice : null,
    fonteDe: (evidencia.priceBeforeDiscount != null ||
      evidencia.originalPrice != null ||
      (evidencia.priceMinBeforeDiscount != null &&
       evidencia.priceMinBeforeDiscount === evidencia.priceMaxBeforeDiscount))
      ? 'shopee-api-item-exato' : null,
    imagem: evidencia.imageUrl || null,
    fontePreco: 'shopee-api-reconfirmacao',
    consultadoEm: new Date().toISOString(),
    linkAfiliado: snapAprovado.linkAfiliado || null
  };
  return motor.normalizarOferta(atual);
}

const cacheReconfirmacaoSimulacao = new Map();
function criarVerificadorOperacional(deps) {
  const d = deps || {};
  const verificarShopee = d.verificarShopee;
  const reconfirmarMl = d.reconfirmarMl;

  return async function verificarOfertaOperacional(oferta) {
    const snap = (oferta && oferta.precoSnapshot) || null;
    const link = String((snap && snap.linkAfiliado) ||
      (oferta && (oferta.linkAfiliado || oferta.link)) || '');
    const usuario = oferta && (oferta._usuario || oferta.usuario);
    if (!usuario) {
      return { ok: false, codigo: 'sem_usuario',
        motivo: 'Usuario nao identificado; sem fallback de conta.' };
    }
    if (envioSeguro.urlMlAutorizada(link)) {
      // Cache curto SOMENTE simulacao homologacao (individual -> lote
      // em seguida): mesma conta/aprovacao/link/identidade/preco.
      // Envio real nunca usa cache; reconfirma sempre.
      const chaveCache = oferta.__simulacaoHomologacao === true && snap
        ? [usuario, oferta.aprovacaoId || '', link,
            snap.anuncioId || '', snap.catalogoId || '',
            snap.precoCentavos || '', snap.precoOriginalCentavos || '']
            .join('|') : '';
      if (chaveCache) {
        const hit = cacheReconfirmacaoSimulacao.get(chaveCache);
        if (hit && hit.expiraEm > Date.now()) {
          return { ok: true, codigo: 'ml_reconfirmado',
            snapshotAtual: JSON.parse(JSON.stringify(hit.snapshotAtual)) };
        }
        if (hit) cacheReconfirmacaoSimulacao.delete(chaveCache);
      }
      try {
        const rec = await reconfirmarMl(oferta, usuario);
        const atualMl = rec && rec.__snapshotReconfirmado;
        if (!atualMl) {
          return { ok: false, codigo: 'reconfirmacao_sem_evidencia',
            motivo: 'Reconfirmacao ML sem dados comparaveis; oferta nao enviada.' };
        }
        if (chaveCache) cacheReconfirmacaoSimulacao.set(chaveCache, {
          expiraEm: Date.now() + 45000,
          snapshotAtual: JSON.parse(JSON.stringify(atualMl)) });
        return { ok: true, codigo: 'ml_reconfirmado', snapshotAtual: atualMl };
      } catch (e) {
        return { ok: false, codigo: e.codigo || 'preco_nao_confirmado',
          motivo: e.message, divergencias: e.divergencias || null, novaVersaoSomentePor: e.novaVersaoSomentePor || null };
      }
    }
    if (envioSeguro.urlShopeeAutorizada(link) || (oferta && (oferta.itemId || oferta.shopId))) {
      if (!snap || snap.precoCentavos == null) {
        return { ok: false, codigo: 'reconfirmacao_sem_evidencia',
          motivo: 'Oferta Shopee sem snapshot aprovado para reconfirmar; oferta nao enviada.' };
      }
      // Alvo da reconsulta e o snapshot aprovado (identidade + preco em
      // centavos), nao campos soltos/velhos da oferta.
      const alvo = {
        _usuario: usuario,
        titulo: snap.titulo || oferta.titulo || '',
        itemId: snap.anuncioId || oferta.itemId || null,
        shopId: snap.shopId || oferta.shopId || null,
        preco: snap.precoCentavos / 100
      };
      const r = await verificarShopee(alvo);
      if (!r || r.ok !== true) {
        return { ok: false,
          codigo: (r && r.codigo) || 'reconfirmacao_sem_evidencia',
          motivo: (r && r.motivo) ||
            'Reconfirmacao Shopee sem dados comparaveis; oferta nao enviada.',
          precoAtualMin: r && r.precoAtualMin, precoAtualMax: r && r.precoAtualMax,
          itemId: r && r.itemId, shopId: r && r.shopId };
      }
      const snapshotAtual = snapshotAtualShopee(oferta, r);
      const cmp = motor.compararAprovado(snap, snapshotAtual);
      if (!cmp.ok) {
        return { ok: false, codigo: 'exige_nova_aprovacao',
          motivo: 'Dados reconfirmados divergem do aprovado (' +
            cmp.divergencias.join(', ') + '); exige nova aprovacao.',
          divergencias: cmp.divergencias, snapshotAtual };
      }
      return Object.assign({}, r, { snapshotAtual });
    }
    return { ok: false, codigo: 'sem_verificador_marketplace',
      motivo: 'Sem reconfirmacao de preco para este marketplace; oferta nao enviada.' };
  };
}

module.exports = { criarVerificadorOperacional, snapshotAtualShopee };
