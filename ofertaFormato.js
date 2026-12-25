'use strict';
const AVISO = '⚠️ Link de afiliado — #publicidade. Preço e estoque podem mudar; confira no site.';
function formatoAtivo(env) { const v = String((env || process.env).OFERTA_FORMATO_V2 || '').trim(); return !/^(0|off|false|nao|não)$/i.test(v); }
function urls(texto) { return String(texto || '').match(/https?:\/\/[^\s)]+/g) || []; }
function ehIntermediaria(u) { return /\/(oferta|o)\//.test(String(u || '')); }
function linkOriginalDe(texto, preferido) { const visivel = urls(texto).find((u) => !ehIntermediaria(u)); if (visivel) return visivel; if (preferido && /^https?:\/\//.test(preferido) && !ehIntermediaria(preferido)) return preferido; return ''; }
// Formato ML aprovado (2026-12-25): titulo sem preco, De real (so maior que o
// Por, nunca inventado/repetido) e Por uma unica vez.
function valorPreco(v) { if (typeof v === 'number') return v; const s = String(v == null ? '' : v).replace(/[^0-9,.-]/g, ''); if (!s) return 0; if (s.indexOf(',') >= 0) return Number(s.replace(/\./g, '').replace(',', '.')) || 0; if (/^\d{1,3}(\.\d{3})+$/.test(s)) return Number(s.replace(/\./g, '')) || 0; return Number(s) || 0; }
function fmtPreco(v) { return 'R$ ' + Number(v).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }
function tituloSemPreco(linha) {
  const limpa = String(linha || '').replace(/[*_]/g, '').trim();
  const m = limpa.match(/^(.+?)\s*[-–—:]\s*(?:por\s+(?:apenas\s+)?)?R\$\s*([\d.]+(?:,\d{2})?)\s*!?\s*$/i) || limpa.match(/^(.+?)\s+R\$\s*([\d.]+(?:,\d{2})?)\s*!?\s*$/i);
  if (!m) return null;
  const titulo = m[1].replace(/^[^\p{L}\p{N}]+/u, '').trim();
  if (titulo.length < 3 || /^(de|por)\b/i.test(titulo) || /R\$/.test(titulo)) return null;
  return { titulo, preco: valorPreco(m[2]) };
}
function opcoesDaOferta(oferta, link) {
  const o = oferta || {};
  const preco = valorPreco(o.preco != null ? o.preco : (o.precoAtual != null ? o.precoAtual : (o.precoPromocional != null ? o.precoPromocional : o.price)));
  const antigo = valorPreco(o.precoAntigo != null ? o.precoAntigo : (o.precoOriginal != null ? o.precoOriginal : (o.precoDe != null ? o.precoDe : (o.originalPrice != null ? o.originalPrice : (o.priceOriginal != null ? o.priceOriginal : (o.precoCheio != null ? o.precoCheio : (o.original_price != null ? o.original_price : (o.previous_price != null ? o.previous_price : (o.list_price != null ? o.list_price : (o.regular_amount != null ? o.regular_amount : o.previous_amount))))))))));
  const plataforma = String(o.plataforma || o.marketplace || o.loja || '');
  const ehMl = /meli\.la|mercadolivre/i.test(String(link || '')) || /mercado\s*livre/i.test(plataforma);
  return { linkOriginal: link, preco, precoAntigo: antigo, ehMl };
}
function formatarMensagemOferta(texto, opcoes) {
  const bruto = String(texto || '').trim(); if (!bruto) return bruto;
  const link = linkOriginalDe(bruto, opcoes && opcoes.linkOriginal);
  let titulo = '', precoTitulo = 0, de = null, por = null, solto = null;
  const extras = [], urgencia = [], vistas = new Set();
  for (const linhaBruta of bruto.split(String.fromCharCode(10))) {
    const linha = linhaBruta.replace(/https?:\/\/[^\s)]+/g, '').replace(/\s{2,}/g, ' ').trim();
    if (!linha) continue;
    const chave = linha.replace(/[_*~]/g, '').toLowerCase(); if (vistas.has(chave)) continue; vistas.add(chave);
    if (/#publicidade|link de afiliado/i.test(linha)) continue;
    if (/^(shopee|mercado livre|mercadolivre)$/i.test(linha) || /loja oficial/i.test(linha)) continue;
    // Titulo com preco no fim ("Produto - R$ 1.129"): preco sai do titulo e
    // so vira Por se nenhuma linha Por existir. Nunca repete o valor.
    if (!titulo && !/^[~*_]*\s*(de|por)\b/i.test(linha)) {
      const semPreco = tituloSemPreco(linha);
      if (semPreco) { titulo = semPreco.titulo; precoTitulo = semPreco.preco; continue; }
    }
    if (/cupom|pix|boleto|parcela|cartão|cartao|frete|economize|sem juros/i.test(linha) && !/^[~*_]*\s*(de|por)\b/i.test(linha)) { extras.push(linha); continue; }
    if (/R\$\s?[\d.,]+/.test(linha) || /^[~*_]*\s*(de|por)\b/i.test(linha)) {
      const limpa = linha.replace(/[*_]/g, '').trim();
      const mDe = limpa.match(/(~?)\s*de:?\s*(~?)R\$\s*([\d.]+(?:,\d{2})?)/i);
      const mPor = limpa.match(/por(?:\s+apenas)?:?\s*R\$\s*([\d.]+(?:,\d{2})?)/i);
      if (mDe && !de && valorPreco(mDe[3]) > 0) de = { valor: valorPreco(mDe[3]), riscado: mDe[1] === '~' || mDe[2] === '~', texto: mDe[3] };
      if (mPor && !por && valorPreco(mPor[1]) > 0) por = { valor: valorPreco(mPor[1]), texto: mPor[1] };
      if (!mDe && !mPor && !por) {
        const brutoPreco = (limpa.match(/R\$\s*([\d.]+(?:,\d{2})?)/) || [])[1];
        const valor = valorPreco(brutoPreco);
        if (valor > 0 && !solto) solto = { valor, texto: brutoPreco }; // preco solto preservado, sem repetir Por/De
      }
      continue;
    }
    if (/corre|acaba|últimas|ultimas|estoque limitado/i.test(linha)) { urgencia.push(linha); continue; }
    if (!titulo) { titulo = linha.replace(/^[^\p{L}\p{N}*]+/u, ''); continue; }
    extras.push(linha);
  }
  if (!por && !solto && precoTitulo > 0) por = { valor: precoTitulo };
  const op = opcoes || {};
  if (!por && !solto && op.preco > 0) por = { valor: op.preco };
  // De real do ML vindo dos campos da propria oferta, so se maior que o Por.
  const precoAtual = por ? por.valor : (solto ? solto.valor : 0);
  if (!de && op.ehMl && precoAtual > 0 && op.precoAntigo > precoAtual) de = { valor: op.precoAntigo, riscado: true };
  if (de && precoAtual > 0 && !(de.valor > precoAtual)) de = null;
  if (de && (op.ehMl || /meli\.la|mercadolivre/i.test(link || ''))) de.riscado = true;
  const precos = [];
  const fmtTexto = (item) => item.texto ? 'R$ ' + (item.texto.indexOf(',') >= 0 ? item.texto : item.texto + ',00') : fmtPreco(item.valor);
  if (de) precos.push(de.riscado ? '~De ' + fmtTexto(de) + '~' : 'De ' + fmtTexto(de));
  if (por) precos.push('Por ' + fmtTexto(por));
  if (solto && (!por || solto.valor !== por.valor) && (!de || solto.valor !== de.valor)) precos.push(fmtTexto(solto));
  if (!link && !precos.length) return bruto;
  const nl = String.fromCharCode(10);
  return [titulo, precos.join(nl), link, extras.join(nl), AVISO, urgencia.join(nl)].filter(Boolean).join(nl + nl);
}
function aplicarFormatoOferta(oferta) {
  if (!oferta || typeof oferta !== 'object' || !formatoAtivo()) return oferta;
  const link = linkOriginalDe(oferta.msg || oferta.mensagemPronta || oferta.mensagemPreview || oferta.mensagem || oferta.texto || oferta.caption || '', oferta.link || oferta.url || oferta.linkAfiliado);
  for (const campo of ['titulo', 'nome']) { const semPreco = typeof oferta[campo] === 'string' ? tituloSemPreco(oferta[campo]) : null; if (semPreco) oferta[campo] = semPreco.titulo; }
  // Fila do lote guarda o texto em msg/mensagemPreview/mensagemPronta: todos
  // passam pelo formatador central, igual ao Gerador (2026-12-25).
  for (const campo of ['msg', 'mensagemPronta', 'mensagemPreview', 'mensagem', 'texto', 'caption']) { if (typeof oferta[campo] === 'string' && oferta[campo].trim()) oferta[campo] = formatarMensagemOferta(oferta[campo], opcoesDaOferta(oferta, link)); }
  return oferta;
}
function aplicarFormatoPayload(payload, oferta) {
  if (!payload || typeof payload !== 'object' || !formatoAtivo()) return payload;
  const base = payload.text || payload.caption || '';
  const link = linkOriginalDe(base, oferta && (oferta.link || oferta.url || oferta.linkAfiliado));
  if (typeof payload.text === 'string') payload.text = formatarMensagemOferta(payload.text, opcoesDaOferta(oferta, link));
  if (typeof payload.caption === 'string') payload.caption = formatarMensagemOferta(payload.caption, opcoesDaOferta(oferta, link));
  if (payload.linkPreview && link) { payload.linkPreview.matchedText = link; if(payload.linkPreviewInfo){payload.linkPreviewInfo.title=payload.linkPreview.title;payload.linkPreviewInfo.description='Toque para abrir';} payload.linkPreview.title = String(payload.text || base).split(String.fromCharCode(10))[0].replace(/[*_]/g, '').replace(/^[^\p{L}\p{N}]+/u, '').trim(); payload.linkPreview.description = 'Toque para abrir'; if(payload.linkPreviewInfo){payload.linkPreviewInfo.title=payload.linkPreview.title;payload.linkPreviewInfo.description='Toque para abrir';} }
  return payload;
}
module.exports = { AVISO, formatoAtivo, linkOriginalDe, formatarMensagemOferta, aplicarFormatoOferta, aplicarFormatoPayload, tituloSemPreco };

;(function(){var orig=module.exports.aplicarFormatoPayload;module.exports.aplicarFormatoPayload=function(payload,oferta){var r=orig(payload,oferta);try{var base=(payload&&(payload.text||payload.caption))||'';var link=linkOriginalDe(base,oferta&&(oferta.link||oferta.url||oferta.linkAfiliado));if(payload&&payload.linkPreview&&link){payload.linkPreview.canonicalUrl=link;payload.linkPreview.matchedText=link;}if(payload&&payload.linkPreviewInfo&&link){payload.linkPreviewInfo.canonicalUrl=link;}}catch(e){}return r;};})();

;(function(){var origFmt=module.exports.formatarMensagemOferta;module.exports.formatarMensagemOferta=function(texto,opcoes){var r=origFmt(texto,opcoes);return String(r).split('\n').filter(function(l){return !/Descontinhos da Babi/i.test(l)&&!/Link de afiliado/i.test(l)&&!/#publicidade/i.test(l)&&!/Preço e estoque podem mudar/i.test(l);}).join('\n').replace(/\n{3,}/g,'\n\n').trim();};var origPayload=module.exports.aplicarFormatoPayload;module.exports.aplicarFormatoPayload=function(payload,oferta){var r=origPayload(payload,oferta);try{if(payload){if(payload.text)payload.text=module.exports.formatarMensagemOferta(payload.text,{});if(payload.caption)payload.caption=module.exports.formatarMensagemOferta(payload.caption,{});if(payload.linkPreview){payload.linkPreview.title='Toque para abrir';payload.linkPreview.description='';}if(payload.linkPreviewInfo){payload.linkPreviewInfo.title='Toque para abrir';payload.linkPreviewInfo.description='';}}}catch(e){}return r;};module.exports.AVISO='';})();

;(function(){function estilo(t){t=String(t||'');if(!/https?:\/\//.test(t)&&!/R\$\s?[\d.,]+/.test(t))return t;var linhas=t.split(String.fromCharCode(10));var tituloFeito=false;return linhas.map(function(linha){var l=linha.trim();if(!l)return linha;if(/https?:\/\//.test(l))return l;var limpa=l.replace(/\*/g,'').replace(/^_+|_+$/g,'').trim();if(!tituloFeito&&!/^(de|por)\b/i.test(limpa)&&!/R\$/.test(limpa)&&!/corre|acaba|últimas|ultimas|estoque limitado|pode acabar/i.test(limpa)){tituloFeito=true;return '*'+limpa.replace(/_/g,'')+'*';}if(/corre|acaba|últimas|ultimas|estoque limitado|pode acabar/i.test(limpa)){return '_'+limpa.replace(/_/g,'')+'_';}return limpa;}).join(String.fromCharCode(10));}var oF=module.exports.formatarMensagemOferta;module.exports.formatarMensagemOferta=function(texto,op){return estilo(oF(texto,op));};try{formatarMensagemOferta=module.exports.formatarMensagemOferta;}catch(e){}var oP=module.exports.aplicarFormatoPayload;module.exports.aplicarFormatoPayload=function(p,o){var r=oP(p,o);try{if(r&&typeof r.text==='string')r.text=estilo(r.text);if(r&&typeof r.caption==='string')r.caption=estilo(r.caption);}catch(e){}return r;};module.exports.estiloTituloUrgencia=estilo;})();
