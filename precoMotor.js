'use strict';
// OS-001B: fonte unica de verdade de preco e formatacao comercial.
// Garimpo, Gerador, Lotes, aprovacao, reconfirmacao e disparo leem o
// snapshot daqui. Dinheiro sempre em centavos inteiros. De e percentual
// OFF somente comprovados para o mesmo anuncio/variacao; nunca deduzir
// De de percentual, nunca preco de produto semelhante.

const URGENCIA = 'Esta oferta pode acabar a qualquer momento!';

function parseCentavos(valor) {
  if (valor == null || valor === '') return null;
  if (typeof valor === 'object') {
    // {centavos: 6760} ou {amount: 67.6}
    if (Number.isInteger(valor.centavos)) return valor.centavos > 0 ? valor.centavos : null;
    if (valor.amount != null) return parseCentavos(valor.amount);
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
  return ['s.shopee.com.br', 'shp.ee', 'meli.la'].includes(hostDe(url));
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
  if (host === 'shp.ee' || host === 'shopee.com.br' || host.endsWith('.shopee.com.br')) return 'shopee';
  if (host === 'amazon.com.br' || host.endsWith('.amazon.com.br') || host === 'amzn.to' || host === 'a.co') return 'amazon';
  return bruto || null;
}

// De comprovado: flag/fonte explicita, ou (ML) precoAntigo do proprio
// anuncio ja validado pelo caminho exato da OS-001A. Shopee sem prova
// explicita nunca exibe De (era calculado do percentual).
function deComprovado(oferta, marketplace) {
  if (oferta.deComprovado === true || oferta.precoOriginalComprovado === true) return true;
  if (primeiro(oferta, ['fonteDe', 'precoOriginalFonte', 'deFonte', 'fontePrecoOriginal'])) return true;
  if (marketplace === 'mercadolivre') return true;
  return false;
}

function percentualComprovado(oferta) {
  const bruto = primeiro(oferta, ['percentualOff', 'percentualDesconto', 'descontoPercentual', 'priceDiscountRate', 'discountPercent']);
  if (bruto == null) return null;
  const n = Number(String(bruto).replace('%', '').replace(',', '.'));
  if (!Number.isFinite(n) || n <= 0 || n >= 100) return null;
  const fonte = primeiro(oferta, ['fontePercentual', 'percentualFonte', 'percentualOrigem']);
  const provado = oferta.percentualComprovado === true || (Boolean(fonte) && fonte !== 'precoMotor');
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
  const rotulo = /pix/i.test(String(tipo || '')) ? 'Pix' : (tipo ? semEmoji(String(tipo)) : null);
  if (!rotulo || precoCentavos == null) return { condicao: null, erro: 'condicao_pagamento_nao_comprovada' };
  return {
    condicao: {
      tipo: rotulo.toLowerCase() === 'pix' ? 'pix' : rotulo,
      rotulo,
      precoCentavos,
      precoAlternativoCentavos: alternativo != null && alternativo !== precoCentavos ? alternativo : null,
      parcelas: alternativo != null && alternativo !== precoCentavos ? parcelasNorm : null,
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
  if (!bruto || typeof bruto !== 'object') return null;
  const textoBruto = (v, n) => String(v == null ? '' : v).replace(/\r\n/g, '\n').trim().slice(0, n);
  // Defesa no motor: texto de modelo com preco/desconto/cupom/link
  // nunca entra na mensagem, mesmo se vier fora da rota de modelos.
  const comercial = /R\$\s*[\d.,]+|\b\d{1,3}\s*%|\bcupom\b|https?:\/\/|www\./i;
  const texto = (v, n) => { const t = textoBruto(v, n); return comercial.test(t) ? '' : t; };
  // Convite somente destinos autorizados (mesma lista de
  // modelosMensagens.HOSTS_CONVITE_AUTORIZADOS).
  const hostsConvite = ['chat.whatsapp.com', 'whatsapp.com', 'instagram.com',
    'facebook.com', 'youtube.com', 'youtu.be', 'tiktok.com', 'threads.net',
    'x.com', 'twitter.com', 'kwai.com'];
  const links = (Array.isArray(bruto.conviteLinks) ? bruto.conviteLinks : [])
    .map((l) => String(l || '').trim())
    .filter((l) => {
      try {
        const u = new URL(l);
        return u.protocol === 'https:' && !u.username && !u.password &&
          hostsConvite.some((h) => u.hostname === h || u.hostname.endsWith('.' + h));
      } catch (e) { return false; }
    }).slice(0, 3);
  const modelo = {
    id: bruto.id ? String(bruto.id) : null,
    nome: bruto.nome ? texto(bruto.nome, 60) : null,
    versao: Number(bruto.versao || 1),
    cabecalho: texto(bruto.cabecalho, 280),
    rodape: texto(bruto.rodape, 280),
    urgencia: bruto.urgencia == null ? URGENCIA : texto(bruto.urgencia, 140),
    conviteAtivo: bruto.conviteAtivo === true,
    conviteTexto: texto(bruto.conviteTexto, 280),
    conviteLinks: links
  };
  const vazio = !modelo.cabecalho && !modelo.rodape && !modelo.conviteAtivo &&
    modelo.urgencia === URGENCIA;
  return vazio && !modelo.id ? null : modelo;
}

function normalizarOferta(ofertaEntrada, opcoes) {
  const oferta = Object.assign({}, ofertaEntrada || {});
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
  const anuncioId = primeiro(oferta, ['anuncioId', 'itemId', 'listingId', 'idAnuncio', 'catalogoId']);
  const shopId = primeiro(oferta, ['shopId', 'lojaId', 'sellerId']);

  const faixaObj = oferta.faixaCentavos && typeof oferta.faixaCentavos === 'object' ? oferta.faixaCentavos : {};
  const faixaMin = centavosInteiros(faixaObj.min) != null ? centavosInteiros(faixaObj.min)
    : valorMonetario(oferta, ['precoMinCentavos'], ['precoMin', 'priceMin', 'precoFaixaMin']);
  const faixaMax = centavosInteiros(faixaObj.max) != null ? centavosInteiros(faixaObj.max)
    : valorMonetario(oferta, ['precoMaxCentavos'], ['precoMax', 'priceMax', 'precoFaixaMax']);
  const temFaixa = faixaMin != null && faixaMax != null && faixaMax > faixaMin;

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
  if (precoCentavos != null && tipoPreco === 'por' && deComprovado(oferta, marketplace)) {
    const de = valorMonetario(oferta, ['precoOriginalCentavos'], ['precoAntigo', 'precoOriginal', 'precoDe', 'originalPrice', 'priceOriginal', 'precoCheio', 'original_price', 'previous_price', 'list_price', 'regular_amount', 'previous_amount']);
    if (de != null && de > precoCentavos) precoOriginalCentavos = de;
  }

  let percentualOff = null;
  let percentualOrigem = null;
  let percentualFonte = null;
  if (tipoPreco === 'por' && precoCentavos != null) {
    // Oficial comprovado manda; calculado sempre floor, nunca para cima.
    const calculado = precoOriginalCentavos != null
      ? Math.floor(((precoOriginalCentavos - precoCentavos) * 100) / precoOriginalCentavos) : null;
    const oficial = percentualComprovado(oferta);
    if (oficial && (calculado == null || Math.abs(oficial.valor - calculado) <= 1)) {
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
  const cupomBruto = primeiro(oferta, ['cupom', 'cupomCodigo', 'coupon']);
  const cupom = cupomBruto && !/^(nenhum|sem cupom)$/i.test(String(cupomBruto).trim())
    ? semEmoji(String(cupomBruto).replace(/^cupom:?\s*/i, '')) : null;

  return {
    versao: 'os001b-1',
    usuario: primeiro(oferta, ['_usuario', 'usuario', 'login']) || opts.usuario || null,
    marketplace,
    anuncioId: anuncioId != null ? String(anuncioId) : null,
    shopId: shopId != null ? String(shopId) : null,
    vendedorId: primeiro(oferta, ['vendedorId', 'sellerId', 'shopId', 'lojaId']) != null ? String(primeiro(oferta, ['vendedorId', 'sellerId', 'shopId', 'lojaId'])) : null,
    variacaoId: variacaoId != null ? String(variacaoId) : null,
    titulo: semEmoji(primeiro(oferta, ['titulo', 'nome', 'productName', 'title']) || opts.titulo || ''),
    precoCentavos,
    precoOriginalCentavos,
    faixaCentavos: temFaixa ? { min: faixaMin, max: faixaMax } : null,
    tipoPreco,
    percentualOff,
    percentualOrigem,
    percentualFonte,
    condicaoPagamento: condicaoInfo.condicao,
    precoAlternativoCentavos: condicaoInfo.condicao ? condicaoInfo.condicao.precoAlternativoCentavos : null,
    erroPreco: condicaoInfo.erro || (oferta.condicaoIndeterminada === true && !condicaoInfo.condicao
      ? 'condicao_pagamento_indeterminada' : null),
    cupom: cupom || null,
    extras: (Array.isArray(oferta.extras) ? oferta.extras : []).map((e) => semEmoji(e))
      .filter((e) => e && !/por apenas|#publicidade|link de afiliado|https?:\/\/|vemdescontinho|descontinhos da babi/i.test(e)),
    fonte: primeiro(oferta, ['fontePreco', 'fonte', 'origemPreco']) || opts.fonte || null,
    consultadoEm: primeiro(oferta, ['consultadoEm', 'precoConsultadoEm', 'capturadoEm']) || opts.consultadoEm || null,
    linkAfiliado: link || null,
    modeloMensagem: normalizarModeloMensagem(oferta.modeloMensagem),
    imagem: primeiro(oferta, ['imagem', 'imageUrl', 'foto', 'imagemUrl']) || null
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
  const extrasLimpos = (Array.isArray(extras) ? extras : (Array.isArray(s.extras) ? s.extras : []))
    .map((e) => semEmoji(e))
    .filter((e) => e && !/por apenas|#publicidade|link de afiliado/i.test(e) && !(s.condicaoPagamento && /pix/i.test(e)));
  if (s.cupom && !extrasLimpos.some((e) => /cupom/i.test(e))) extrasLimpos.push('Cupom: ' + s.cupom);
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
  if (a.anuncioId && b.anuncioId && a.anuncioId !== b.anuncioId) divergencias.push('anuncio');
  if (a.variacaoId && b.variacaoId && a.variacaoId !== b.variacaoId) divergencias.push('variacao');
  if ((a.shopId || a.vendedorId || null) !== (b.shopId || b.vendedorId || null) && (a.shopId || a.vendedorId) && (b.shopId || b.vendedorId)) divergencias.push('vendedor');
  if (canonico(a.faixaCentavos || null) !== canonico(b.faixaCentavos || null)) divergencias.push('faixa_precos');
  if ((a.marketplace || null) !== (b.marketplace || null)) divergencias.push('marketplace');
  if ((a.cupom || null) !== (b.cupom || null)) divergencias.push('cupom');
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
  compararAprovado,
  normalizarModeloMensagem
};
