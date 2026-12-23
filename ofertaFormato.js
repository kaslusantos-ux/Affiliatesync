'use strict';
// Etapa 1 (produção, só servidor): formato padrão da oferta + aviso de afiliado.
// Reversão sem deploy de código: OFERTA_FORMATO_V2=off no Render e reiniciar o serviço.
// Manter a variável por 24h após o deploy; depois remover a chave e este comentário.
const AVISO = '⚠️ Link de afiliado — #publicidade. Preço e estoque podem mudar; confira no site.';
function formatoAtivo(env) {
  const v = String((env || process.env).OFERTA_FORMATO_V2 || '').trim();
  return !/^(0|off|false|nao|não)$/i.test(v);
}
function urls(texto) { return String(texto || '').match(/https?:\/\/[^\s)]+/g) || []; }
function ehIntermediaria(u) { return /\/(oferta|o)\//.test(String(u || '')); }
function linkOriginalDe(texto, preferido) {
  const visivel = urls(texto).find((u) => !ehIntermediaria(u)); if (visivel) return visivel; if (preferido && /^https?:\/\//.test(preferido) && !ehIntermediaria(preferido)) return preferido;
  return urls(texto).find((u) => !ehIntermediaria(u)) || '';
}
function formatarMensagemOferta(texto, opcoes) {
  const bruto = String(texto || '').trim();
  if (!bruto) return bruto;
  const link = linkOriginalDe(bruto, opcoes && opcoes.linkOriginal);
  let titulo = '';
  const precos = [], extras = [], urgencia = [], vistas = new Set();
  for (const linhaBruta of bruto.split(/\r?\n/)) {
    const linha = linhaBruta.replace(/https?:\/\/[^\s)]+/g, '').replace(/\s{2,}/g, ' ').trim();
    if (!linha) continue; const chave = linha.replace(/[_*]/g, '').toLowerCase(); if (vistas.has(chave)) continue; vistas.add(chave); vistas.add(chave); vistas.add(chave);
    if (/#publicidade|link de afiliado/i.test(linha)) continue;
    if (/^(shopee|mercado livre|mercadolivre)$/i.test(linha) || /loja oficial/i.test(linha)) continue;
    if (/R\$\s?[\d.,]+/.test(linha) || /^(de|por)\b/i.test(linha)) { precos.push(linha.replace(/^[^\p{L}\p{N}]+/u, '').replace(/^por apenas/i, 'Por')); continue; }
    if (/corre|acaba|últimas|ultimas|estoque limitado|🔥|⏰/i.test(linha)) { urgencia.push(linha); continue; }
    if (!titulo) { titulo = linha.replace(/^[^\p{L}\p{N}*]+/u, ''); continue; }
    extras.push(linha);
  }
  if (!link && !precos.length) return bruto; const blocos = [titulo, precos.join('\n'), link, extras.join('\n'), AVISO, urgencia.join('\n')];
  return blocos.filter(Boolean).join('\n\n');
}
function aplicarFormatoOferta(oferta) {
  if (!oferta || typeof oferta !== 'object' || !formatoAtivo()) return oferta;
  const copia = oferta;
  const link = linkOriginalDe(copia.mensagem || copia.texto || copia.caption || '', copia.link || copia.url || copia.linkAfiliado);
  for (const campo of ['mensagemPronta', 'mensagem', 'texto', 'caption']) {
    if (typeof copia[campo] === 'string' && copia[campo].trim()) copia[campo] = formatarMensagemOferta(copia[campo], { linkOriginal: link });
  }
  return copia;
}
function aplicarFormatoPayload(payload, oferta) {
  if (!payload || typeof payload !== 'object' || !formatoAtivo()) return payload;
  const copia = payload;
  const base = copia.text || copia.caption || '';
  const link = linkOriginalDe(base, oferta && (oferta.link || oferta.url || oferta.linkAfiliado));
  if (typeof copia.text === 'string') copia.text = formatarMensagemOferta(copia.text, { linkOriginal: link });
  if (typeof copia.caption === 'string') copia.caption = formatarMensagemOferta(copia.caption, { linkOriginal: link });
  if (copia.linkPreview && link) {
    copia.linkPreview.matchedText = link; copia.linkPreview.canonicalUrl = link; copia.linkPreview.title = String(base).split(/
?
/)[0].replace(/[*_]/g, '').replace(/^[^\p{L}\p{N}]+/u, '').trim(); copia.linkPreview.description = 'Toque para abrir';
  }
  return copia;
}
module.exports = { AVISO, formatoAtivo, linkOriginalDe, formatarMensagemOferta, aplicarFormatoOferta, aplicarFormatoPayload };
