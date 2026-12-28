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
//
// Latencia da simulacao (homologacao): cache curto + dedupe em voo +
// timeout SOMENTE quando a oferta foi marcada pelo servidor como
// simulacao (__simulacaoHomologacao, posto em simularFilaSelecionada)
// E o ambiente e HOMOLOGACAO=1. Flag injetada pelo cliente num envio
// real (producao, sem HOMOLOGACAO=1) nunca ativa cache/timeout: o
// envio real reconfirma sempre, sem prazo artificial. A chave do
// cache e hash de conta+aprovacao+link+snapshot integral+mensagem
// aprovada: qualquer divergencia de identidade/preco/condicao e miss
// e reconsulta a plataforma. So sucesso (ok:true) fica em cache pelo
// TTL; falha/divergencia nunca e cacheada (nova simulacao reconsulta).
const crypto = require('crypto');
const envioSeguro = require('./envioSeguro');
const motor = require('./precoMotor');

const TTL_CACHE_SIMULACAO_MS = 45000;
const TIMEOUT_SIMULACAO_MS = 45000;
const MAX_CACHE_SIMULACAO = 200;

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

function canonico(valor) {
  if (Array.isArray(valor)) return '[' + valor.map(canonico).join(',') + ']';
  if (valor && typeof valor === 'object') {
    return '{' + Object.keys(valor).sort()
      .filter((k) => valor[k] !== undefined)
      .map((k) => JSON.stringify(k) + ':' + canonico(valor[k])).join(',') + '}';
  }
  return JSON.stringify(valor === undefined ? null : valor);
}
function clonar(valor) {
  if (valor == null || typeof valor !== 'object') return valor;
  if (typeof structuredClone === 'function') return structuredClone(valor);
  return JSON.parse(JSON.stringify(valor));
}
function sanitizarCodigo(valor) {
  return String(valor || '').replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 64) || 'sem-codigo';
}
function limitarNumero(valor, padrao, min, max) {
  const n = Number(valor);
  if (!Number.isFinite(n)) return padrao;
  return Math.min(max, Math.max(min, Math.round(n)));
}

// Cache da simulacao: chave -> { promessa, expiraEm|null }.
// expiraEm null = consulta em voo (dedupe de concorrentes identicos);
// preenchido so apos sucesso. Falha remove a entrada ao assentar.
const cacheReconfirmacaoSimulacao = new Map();

function criarVerificadorOperacional(deps) {
  const d = deps || {};
  const verificarShopee = d.verificarShopee;
  const reconfirmarMl = d.reconfirmarMl;
  const agora = typeof d.agora === 'function' ? d.agora : () => Date.now();
  const registrar = typeof d.registrar === 'function'
    ? d.registrar : (linha) => console.log(linha);
  const ttlCacheMs = limitarNumero(d.ttlCacheSimulacaoMs,
    TTL_CACHE_SIMULACAO_MS, 0, 120000);

  function ehSimulacaoHomologacao(oferta) {
    const env = d.env || process.env;
    return Boolean(oferta && oferta.__simulacaoHomologacao === true &&
      String(env.HOMOLOGACAO || '') === '1');
  }
  function timeoutSimulacaoMs() {
    const env = d.env || process.env;
    return limitarNumero(
      d.timeoutMsSimulacao != null ? d.timeoutMsSimulacao
        : env.HOMOLOGACAO_SIMULACAO_TIMEOUT_MS,
      TIMEOUT_SIMULACAO_MS, 10, 120000);
  }
  function chaveCache(marketplace, oferta, usuario, link) {
    return crypto.createHash('sha256').update(canonico([
      marketplace, String(usuario || '').trim().toLowerCase(),
      oferta.aprovacaoId || '', link,
      oferta.precoSnapshot || null, oferta.mensagemAprovada || ''
    ])).digest('hex');
  }
  function podarCache() {
    const t = agora();
    for (const [chave, entrada] of cacheReconfirmacaoSimulacao) {
      if (entrada.expiraEm != null && entrada.expiraEm <= t) {
        cacheReconfirmacaoSimulacao.delete(chave);
      }
    }
    while (cacheReconfirmacaoSimulacao.size > MAX_CACHE_SIMULACAO) {
      const maisAntiga = cacheReconfirmacaoSimulacao.keys().next().value;
      cacheReconfirmacaoSimulacao.delete(maisAntiga);
    }
  }
  // Executa produzir() com cache/dedupe/timeout quando simulacao;
  // fora dela chama direto, sem cache e sem prazo (envio real igual).
  async function executar(marketplace, oferta, usuario, link, produzir) {
    if (!ehSimulacaoHomologacao(oferta) || !oferta.precoSnapshot) {
      return produzir();
    }
    const inicio = agora();
    const chave = chaveCache(marketplace, oferta, usuario, link);
    let entrada = cacheReconfirmacaoSimulacao.get(chave);
    let origemCache = 'miss';
    if (entrada && entrada.expiraEm != null && entrada.expiraEm <= agora()) {
      cacheReconfirmacaoSimulacao.delete(chave);
      entrada = null;
    }
    if (entrada) {
      origemCache = entrada.expiraEm != null ? 'hit' : 'compartilhada';
    } else {
      podarCache();
      entrada = { promessa: null, expiraEm: null };
      entrada.promessa = Promise.resolve().then(produzir);
      cacheReconfirmacaoSimulacao.set(chave, entrada);
      // Assentamento: sucesso ganha TTL; falha sai do cache. Este
      // handler tambem evita rejeicao nao tratada quando o chamador
      // ja desistiu por timeout e a consulta termina depois (o
      // sucesso tardio ainda alimenta o cache da proxima simulacao).
      entrada.promessa.then((r) => {
        if (r && r.ok === true) {
          if (cacheReconfirmacaoSimulacao.get(chave) === entrada) {
            entrada.expiraEm = agora() + ttlCacheMs;
          }
        } else if (cacheReconfirmacaoSimulacao.get(chave) === entrada) {
          cacheReconfirmacaoSimulacao.delete(chave);
        }
      }, () => {
        if (cacheReconfirmacaoSimulacao.get(chave) === entrada) {
          cacheReconfirmacaoSimulacao.delete(chave);
        }
      });
    }
    const prazoMs = timeoutSimulacaoMs();
    let temporizador = null;
    try {
      const resultado = await Promise.race([
        entrada.promessa,
        new Promise((resolve) => {
          temporizador = setTimeout(() => resolve({
            ok: false, codigo: 'reconfirmacao_timeout_simulacao',
            motivo: 'A reconfirmação na plataforma demorou mais de ' +
              (prazoMs >= 1000 ? Math.round(prazoMs / 1000) + 's'
                : prazoMs + 'ms') + ' nesta simulação; oferta ' +
              'pulada sem travar o lote e sem inventar preço. Simule ' +
              'novamente em instantes.'
          }), prazoMs);
          // Sem unref: no Node 20 o processo encerraria antes do timeout.
        })
      ]);
      // Log sanitizado de duracao: sem conta, link, titulo ou preco.
      registrar('[simulacao-reconfirmacao] marketplace=' + marketplace +
        ' cache=' + origemCache +
        ' ok=' + (resultado && resultado.ok === true ? 'sim' : 'nao') +
        ' codigo=' + sanitizarCodigo(resultado && resultado.codigo) +
        ' duracaoMs=' + Math.max(0, agora() - inicio));
      return clonar(resultado);
    } catch (e) {
      registrar('[simulacao-reconfirmacao] marketplace=' + marketplace +
        ' cache=' + origemCache + ' ok=nao' +
        ' codigo=' + sanitizarCodigo(e && e.codigo) +
        ' duracaoMs=' + Math.max(0, agora() - inicio));
      throw e;
    } finally {
      if (temporizador) clearTimeout(temporizador);
    }
  }

  return async function verificarOfertaOperacional(oferta) {
    const snap = (oferta && oferta.precoSnapshot) || null;
    // Simplificacao CTO: simulacao logo apos garimpo/aprovacao
    // reutiliza evidencia fresca (<=15min) ja vinculada a aprovacao;
    // titularidade duravel continua exigida em autorizarEnvio e o
    // envio real sempre reconfirma na plataforma.
    if (ehSimulacaoHomologacao(oferta) && snap && oferta.aprovacaoId &&
        snap.consultadoEm && snap.precoCentavos != null && !snap.erroPreco) {
      const idadeMs = agora() - Date.parse(snap.consultadoEm);
      if (Number.isFinite(idadeMs) && idadeMs >= 0 && idadeMs <= 15 * 60 * 1000) {
        registrar('[simulacao-reconfirmacao] marketplace=' +
          sanitizarCodigo(snap.marketplace) +
          ' cache=evidencia-fresca ok=sim codigo=evidencia_recente idadeMs=' + idadeMs);
        return { ok: true, codigo: 'evidencia_recente_reutilizada',
          snapshotAtual: clonar(snap) };
      }
    }
    const link = String((snap && snap.linkAfiliado) ||
      (oferta && (oferta.linkAfiliado || oferta.link)) || '');
    const usuario = oferta && (oferta._usuario || oferta.usuario);
    if (!usuario) {
      return { ok: false, codigo: 'sem_usuario',
        motivo: 'Usuario nao identificado; sem fallback de conta.' };
    }
    if (envioSeguro.urlMlAutorizada(link)) {
      return executar('mercadolivre', oferta, usuario, link, async () => {
        try {
          const rec = await reconfirmarMl(oferta, usuario);
          const atualMl = rec && rec.__snapshotReconfirmado;
          if (!atualMl) {
            return { ok: false, codigo: 'reconfirmacao_sem_evidencia',
              motivo: 'Reconfirmacao ML sem dados comparaveis; oferta nao enviada.' };
          }
          return { ok: true, codigo: 'ml_reconfirmado', snapshotAtual: atualMl };
        } catch (e) {
          return { ok: false, codigo: e.codigo || 'preco_nao_confirmado',
            motivo: e.message, divergencias: e.divergencias || null, novaVersaoSomentePor: e.novaVersaoSomentePor || null };
        }
      });
    }
    if (envioSeguro.urlShopeeAutorizada(link) || (oferta && (oferta.itemId || oferta.shopId))) {
      if (!snap || snap.precoCentavos == null) {
        return { ok: false, codigo: 'reconfirmacao_sem_evidencia',
          motivo: 'Oferta Shopee sem snapshot aprovado para reconfirmar; oferta nao enviada.' };
      }
      return executar('shopee', oferta, usuario, link, async () => {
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
      });
    }
    return { ok: false, codigo: 'sem_verificador_marketplace',
      motivo: 'Sem reconfirmacao de preco para este marketplace; oferta nao enviada.' };
  };
}

module.exports = {
  criarVerificadorOperacional, snapshotAtualShopee,
  TTL_CACHE_SIMULACAO_MS, TIMEOUT_SIMULACAO_MS,
  _tamanhoCacheSimulacao: () => cacheReconfirmacaoSimulacao.size,
  _limparCacheSimulacao: () => cacheReconfirmacaoSimulacao.clear()
};
