'use strict';
// OS-001B: formatador central delega ao motor unico de precos
// (precoMotor.js). Garimpo, Gerador, Lotes, aprovacao, reconfirmacao e
// disparo produzem exatamente a mesma mensagem a partir do snapshot.
const motor = require('./precoMotor');

function formatoAtivo(env) { const v = String((env || process.env).OFERTA_FORMATO_V2 || '').trim(); return !/^(0|off|false|nao|não)$/i.test(v); }
function urls(texto) { return String(texto || '').match(/https?:\/\/[^\s)]+/g) || []; }
function ehIntermediaria(u) { return /\/(oferta|o)\//.test(String(u || '')); }
function linkOriginalDe(texto, preferido) { const visivel = urls(texto).find((u) => !ehIntermediaria(u)); if (visivel) return visivel; if (preferido && /^https?:\/\//.test(preferido) && !ehIntermediaria(preferido)) return preferido; return ''; }

function tituloSemPreco(linha) {
  const limpa = String(linha || '').replace(/[*_]/g, '').trim();
  const m = limpa.match(/^(.+?)\s*[-–—:]\s*(?:por\s+(?:apenas\s+)?)?R\$\s*([\d.]+(?:,\d{2})?)\s*!?\s*$/i) || limpa.match(/^(.+?)\s+R\$\s*([\d.]+(?:,\d{2})?)\s*!?\s*$/i);
  if (!m) return null;
  const titulo = motor.semEmoji(m[1].replace(/^[^\p{L}\p{N}]+/u, '').trim());
  if (titulo.length < 3 || /^(de|por)\b/i.test(titulo) || /R\$/.test(titulo)) return null;
  return { titulo, preco: (motor.parseCentavos(m[2]) || 0) / 100 };
}

// Extrai do texto legado apenas titulo, De/Por/A partir de, percentual,
// cupom/pagamento e link. Preco de campo da oferta (snapshot) tem
// prioridade; texto nunca inventa De para Shopee sem prova.
function analisarTexto(texto) {
  const bruto = String(texto || '').trim();
  const link = linkOriginalDe(bruto, null);
  let titulo = '', de = null, por = null, aPartirDe = null, percentual = null, condicaoPix = false, alternativo = null, parcelas = null;
  const extras = [];
  for (const linhaBruta of bruto.split('\n')) {
    const linha = motor.semEmoji(linhaBruta.replace(/https?:\/\/[^\s)]+/g, '').replace(/\s{2,}/g, ' '));
    if (!linha) continue;
    if (/#publicidade|link de afiliado|descontinhos da babi/i.test(linha)) continue;
    if (/^(shopee|mercado livre|mercadolivre)$/i.test(linha) || /loja oficial/i.test(linha)) continue;
    if (/corre|acaba|últimas|ultimas|estoque limitado|pode acabar/i.test(linha) && !/R\$/.test(linha)) continue;
    const limpa = linha.replace(/[*_~]/g, '').trim();
    const mPct = limpa.match(/\((\d{1,2})\s*%\s*OFF\)/i);
    if (mPct && percentual == null) percentual = Number(mPct[1]);
    const mDe = limpa.match(/^de:?\s*R\$\s*([\d.]+(?:,\d{2})?)/i);
    if (mDe) { if (de == null) de = motor.parseCentavos(mDe[1]); continue; }
    const mPartir = limpa.match(/^a partir de:?\s*R\$\s*([\d.]+(?:,\d{2})?)/i);
    if (mPartir) { if (aPartirDe == null) aPartirDe = motor.parseCentavos(mPartir[1]); continue; }
    const mPor = limpa.match(/^por(?:\s+apenas)?:?\s*R\$\s*([\d.]+(?:,\d{2})?)/i);
    if (mPor) { if (por == null) por = motor.parseCentavos(mPor[1]); if (/\bpix\b/i.test(limpa)) condicaoPix = true; continue; }
    const mAlt = limpa.match(/^ou\s+R\$\s*([\d.]+(?:,\d{2})?)(?:\s+em\s+(\d{1,2})\s*x(?:\s+de\s+R\$\s*([\d.]+(?:,\d{2})?))?([^.]*))?/i);
    if (mAlt) {
      if (alternativo == null) alternativo = motor.parseCentavos(mAlt[1]);
      if (!parcelas && mAlt[2]) parcelas = { quantidade: Number(mAlt[2]), valor: mAlt[3] ? motor.parseCentavos(mAlt[3]) / 100 : null, semJuros: /sem juros/i.test(mAlt[4] || '') };
      continue;
    }
    if (/\bpix\b/i.test(limpa) && /R\$/.test(limpa)) {
      const mPix = limpa.match(/R\$\s*([\d.]+(?:,\d{2})?)/);
      if (mPix && por == null) por = motor.parseCentavos(mPix[1]);
      condicaoPix = true; continue;
    }
    if (/cupom|pix|boleto|parcela|cartão|cartao|frete|economize|sem juros/i.test(linha)) {
      if (!extras.includes(linha)) extras.push(linha);
      continue;
    }
    if (/R\$\s?[\d.,]+/.test(linha)) {
      if (!titulo) {
        const semPreco = tituloSemPreco(linha);
        if (semPreco) { titulo = semPreco.titulo; if (por == null) por = motor.parseCentavos(semPreco.preco); continue; }
      }
      if (por == null) {
        const m = limpa.match(/R\$\s*([\d.]+(?:,\d{2})?)/);
        if (m) por = motor.parseCentavos(m[1]);
      }
      continue;
    }
    if (!titulo) { titulo = motor.semEmoji(linha.replace(/^[^\p{L}\p{N}*]+/u, '').replace(/[*_]/g, '')); continue; }
    if (!extras.includes(linha)) extras.push(linha);
  }
  return { titulo, deCentavos: de, porCentavos: por, aPartirDeCentavos: aPartirDe, percentual, condicaoPix, alternativoCentavos: alternativo, parcelas, extras, link };
}

function formatarMensagemOferta(texto, opcoes) {
  const bruto = String(texto || '').trim();
  const op = opcoes || {};
  // Aprovacao imutavel: snapshot+mensagem aprovada consistentes mandam;
  // texto divergente nunca reescreve o aprovado.
  if (op.precoSnapshot && op.mensagemAprovada) {
    const esperada = motor.montarMensagem(op.precoSnapshot);
    const esperadaLegada = motor.montarMensagem(op.precoSnapshot, null, { ordemLegada: true });
    if (op.mensagemAprovada !== esperada && op.mensagemAprovada !== esperadaLegada) {
      const e = new Error('Mensagem aprovada diverge do snapshot aprovado; exige nova aprovacao.');
      e.codigo = 'aprovacao_divergente'; throw e;
    }
    return op.mensagemAprovada;
  }
  if (!bruto && !op.titulo) return bruto;
  const analise = analisarTexto(bruto);
  const link = op.linkAfiliado || linkOriginalDe(bruto, op.linkOriginal || op.link) || analise.link;
  const oferta = Object.assign({}, op);
  if (analise.titulo) oferta.titulo = analise.titulo;
  // Mensagem aprovada nao muda em silencio no disparo. Na simulacao,
  // ambienteHomologacao remove o texto antigo antes de formatar, para
  // a mensagem final nascer dos campos reconfirmados (texto antigo
  // nao e comprovacao de preco/condicao).
  // Campos estruturados mandam sobre o texto: snapshot R$ 50 com texto
  // R$ 10/95% OFF formata R$ 50, nunca o texto divergente.
  const temPrecoEstruturado = [oferta.precoCentavos, oferta.preco, oferta.precoPor, oferta.precoAtual, oferta.precoPromocional, oferta.price, oferta.precoMin, oferta.precoMinCentavos, oferta.faixaCentavos]
    .some((v) => v != null && v !== '' && Number(v && v.min != null ? v.min : v) > 0);
  if (!temPrecoEstruturado) {
    if (analise.aPartirDeCentavos != null) {
      oferta.precoMin = analise.aPartirDeCentavos / 100;
      oferta.precoMax = (analise.aPartirDeCentavos + 1) / 100;
      oferta.preco = analise.aPartirDeCentavos / 100;
    } else if (analise.porCentavos != null) {
      oferta.preco = analise.porCentavos / 100;
    }
  }
  const ehMl = op.ehMl || /meli\.la|mercadolivre/i.test(link || '');
  if (ehMl && !oferta.marketplace && !oferta.plataforma) oferta.marketplace = 'mercadolivre';
  if (oferta.precoAntigo == null && oferta.precoOriginal == null && analise.deCentavos != null) {
    oferta.precoAntigo = analise.deCentavos / 100;
    // De vindo do texto aprovado: ML comprovado pelo anuncio exato;
    // Shopee somente com prova explicita nos campos da oferta.
    if (ehMl) oferta.deComprovado = true;
  }
  // Percentual de texto antigo nao vira oficial: sem campo comprovado,
  // o motor calcula com floor a partir de De/Por estruturados.
  if (!temPrecoEstruturado && !oferta.condicaoPagamento && analise.condicaoPix) {
    oferta.condicaoPagamento = { tipo: 'pix', fonte: 'texto-nao-comprovado',
      precoAlternativo: analise.alternativoCentavos != null ? analise.alternativoCentavos / 100 : oferta.precoAlternativo,
      parcelas: analise.parcelas };
  }
  oferta.linkAfiliado = link || oferta.linkAfiliado;
  if (!Array.isArray(oferta.extras)) oferta.extras = analise.extras;
  const snapshot = motor.normalizarOferta(oferta);
  if (!snapshot.precoCentavos && !link) return bruto;
  if (!snapshot.titulo) return bruto;
  return motor.montarMensagem(snapshot, analise.extras);
}

function aplicarFormatoOferta(oferta) {
  if (!oferta || typeof oferta !== 'object' || !formatoAtivo()) return oferta;
  if (oferta.precoSnapshot && oferta.mensagemAprovada && oferta.reaprovar !== true) {
    const esperada = motor.montarMensagem(oferta.precoSnapshot);
    const esperadaLegada = motor.montarMensagem(oferta.precoSnapshot, null, { ordemLegada: true });
    if (oferta.mensagemAprovada !== esperada && oferta.mensagemAprovada !== esperadaLegada) {
      oferta.exigeNovaAprovacao = true;
      oferta.motivoNovaAprovacao = 'aprovacao_divergente';
      return oferta;
    }
    for (const campo of ['msg', 'mensagemPronta', 'mensagemPreview', 'mensagem', 'texto', 'caption']) {
      if (typeof oferta[campo] === 'string' && oferta[campo].trim()) oferta[campo] = oferta.mensagemAprovada;
    }
    oferta.etapaOferta = oferta.etapaOferta || 'aprovada';
    return oferta;
  }
  const link = oferta.linkAfiliado || linkOriginalDe(oferta.msg || oferta.mensagemPronta || oferta.mensagemPreview || oferta.mensagem || oferta.texto || oferta.caption || '', oferta.link || oferta.url);
  for (const campo of ['titulo', 'nome']) { const semPreco = typeof oferta[campo] === 'string' ? tituloSemPreco(oferta[campo]) : null; if (semPreco) oferta[campo] = semPreco.titulo; }
  const aninhado = (oferta.p && typeof oferta.p === 'object') ? oferta.p
    : (oferta.oferta && typeof oferta.oferta === 'object') ? oferta.oferta : {};
  const opcoes = Object.assign({}, aninhado, oferta, { linkOriginal: link });
  if (!opcoes.titulo && aninhado.productName) opcoes.titulo = aninhado.productName;
  let mensagem = null;
  for (const campo of ['msg', 'mensagemPronta', 'mensagemPreview', 'mensagem', 'texto', 'caption']) {
    if (typeof oferta[campo] === 'string' && oferta[campo].trim()) {
      if (mensagem == null) mensagem = formatarMensagemOferta(oferta[campo], opcoes);
      oferta[campo] = mensagem;
    }
  }
  if (mensagem == null && (oferta.titulo || oferta.nome)) {
    mensagem = formatarMensagemOferta('', opcoes);
    oferta.msg = mensagem;
    oferta.mensagemPronta = mensagem;
  }
  if (mensagem != null) {
    // Snapshot + mensagem aprovada consistentes por construcao: o
    // snapshot nasce dos mesmos dados (estruturados mandam; texto so
    // preenche o que falta) e a aprovada e montarMensagem(snapshot).
    const analiseFinal = analisarTexto(mensagem);
    const baseSnap = Object.assign({}, opcoes, { linkAfiliado: link || oferta.linkAfiliado });
    // Com modelo, a primeira linha e o cabecalho do usuario, nao o
    // titulo: titulo estruturado da oferta manda.
    if (analiseFinal.titulo && !(baseSnap.modeloMensagem && baseSnap.modeloMensagem.cabecalho)) baseSnap.titulo = analiseFinal.titulo;
    const temPreco = [baseSnap.precoCentavos, baseSnap.preco, baseSnap.precoPor, baseSnap.precoAtual, baseSnap.price, baseSnap.precoMin, baseSnap.faixaCentavos]
      .some((v) => v != null && v !== '' && Number(v && v.min != null ? v.min : v) > 0);
    if (!temPreco && analiseFinal.aPartirDeCentavos != null) {
      baseSnap.precoMin = analiseFinal.aPartirDeCentavos / 100;
      baseSnap.precoMax = (analiseFinal.aPartirDeCentavos + 1) / 100;
      baseSnap.preco = analiseFinal.aPartirDeCentavos / 100;
    } else if (analiseFinal.porCentavos != null && !(Number(baseSnap.priceMax||baseSnap.precoMax||0) > Number(baseSnap.priceMin||baseSnap.precoMin||0))) {
      baseSnap.preco = analiseFinal.porCentavos / 100;
      delete baseSnap.precoCentavos;
    }
    if (baseSnap.precoAntigo == null && baseSnap.precoOriginal == null && analiseFinal.deCentavos != null) {
      baseSnap.precoAntigo = analiseFinal.deCentavos / 100;
      if (/meli\.la|mercadolivre/i.test(link || '')) baseSnap.deComprovado = true;
    }
    if (!baseSnap.condicaoPagamento && analiseFinal.condicaoPix) {
      baseSnap.condicaoPagamento = { tipo: 'pix', fonte: 'texto-nao-comprovado',
        precoAlternativo: analiseFinal.alternativoCentavos != null ? analiseFinal.alternativoCentavos / 100 : baseSnap.precoAlternativo,
        parcelas: analiseFinal.parcelas };
    }
    if (!Array.isArray(baseSnap.extras)) baseSnap.extras = analiseFinal.extras;
    oferta.precoSnapshot = motor.normalizarOferta(baseSnap);
    if (oferta.precoSnapshot.precoCentavos != null && oferta.precoSnapshot.titulo) {
      mensagem = motor.montarMensagem(oferta.precoSnapshot);
      for (const campo of ['msg', 'mensagemPronta', 'mensagemPreview', 'mensagem', 'texto', 'caption']) {
        if (typeof oferta[campo] === 'string' && oferta[campo].trim()) oferta[campo] = mensagem;
      }
    }
    // Formatar NAO aprova: mensagem proposta, aprovacao explicita no servidor.
    oferta.mensagemProposta = mensagem;
    if (!oferta.aprovacaoId) delete oferta.mensagemAprovada;
    oferta.etapaOferta = oferta.aprovacaoId ? 'aprovada' : (oferta.enriquecidoEm ? 'enriquecida' : 'coletada');
  }
  return oferta;
}

function aplicarFormatoPayload(payload, oferta) {
  if (!payload || typeof payload !== 'object' || !formatoAtivo()) return payload;
  if (oferta && oferta.precoSnapshot && oferta.mensagemAprovada) {
    const esperada = motor.montarMensagem(oferta.precoSnapshot);
    const esperadaLegada = motor.montarMensagem(oferta.precoSnapshot, null, { ordemLegada: true });
    if (oferta.mensagemAprovada !== esperada && oferta.mensagemAprovada !== esperadaLegada) {
      const e = new Error('Mensagem aprovada diverge do snapshot aprovado; payload bloqueado.');
      e.codigo = 'aprovacao_divergente'; throw e;
    }
    if (typeof payload.text === 'string') payload.text = oferta.mensagemAprovada;
    if (typeof payload.caption === 'string') payload.caption = oferta.mensagemAprovada;
    payload.etapaOferta = 'payload';
    const linkAprovado = oferta.precoSnapshot.linkAfiliado;
    if (linkAprovado) {
      if (payload.linkPreview) { payload.linkPreview.matchedText = linkAprovado; payload.linkPreview.title = 'Toque para abrir'; payload.linkPreview.description = ''; }
      if (payload.linkPreviewInfo) { payload.linkPreviewInfo.title = 'Toque para abrir'; payload.linkPreviewInfo.description = ''; }
    }
    return payload;
  }
  const base = payload.text || payload.caption || '';
  const link = linkOriginalDe(base, oferta && (oferta.link || oferta.url || oferta.linkAfiliado));
  const opcoes = Object.assign({}, oferta || {}, { linkOriginal: link });
  if (typeof payload.text === 'string' && payload.text.trim()) payload.text = formatarMensagemOferta(payload.text, opcoes);
  if (typeof payload.caption === 'string' && payload.caption.trim()) payload.caption = formatarMensagemOferta(payload.caption, opcoes);
  if (link) {
    if (payload.linkPreview) {
      payload.linkPreview.matchedText = link;
      payload.linkPreview.canonicalUrl = link;
      payload.linkPreview.title = 'Toque para abrir';
      payload.linkPreview.description = '';
    }
    if (payload.linkPreviewInfo) {
      payload.linkPreviewInfo.canonicalUrl = link;
      payload.linkPreviewInfo.title = 'Toque para abrir';
      payload.linkPreviewInfo.description = '';
    }
  }
  return payload;
}

function limparDePorFinal(texto) {
  let t = String(texto || '');
  const de = t.match(/~?De:?\s*R\$\s*[\d.,]+~?/i);
  const por = t.match(/\*?Por:?\s*R\$\s*[\d.,]+\*?/i);
  t = t.replace(/~?De:?\s*R\$\s*[\d.,]+~?/gi, '').replace(/\*?Por:?\s*R\$\s*[\d.,]+\*?/gi, '');
  t = t.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (de && por) {
    const deLimpo = '~' + de[0].replace(/~/g, '').replace(/De:/i, 'De') + '~';
    const porLimpo = por[0].replace(/\*/g, '').replace(/Por:/i, 'Por');
    t = t + '\n' + deLimpo + '\n' + porLimpo;
  } else if (por) {
    t = t + '\n' + por[0].replace(/\*/g, '').replace(/Por:/i, 'Por');
  }
  return t.trim();
}

module.exports = {
  limparDePorFinal,
  AVISO: '',
  formatoAtivo,
  linkOriginalDe,
  formatarMensagemOferta,
  aplicarFormatoOferta,
  aplicarFormatoPayload,
  tituloSemPreco,
  analisarTexto,
  motor
};
