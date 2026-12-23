"use strict";
// Pagina publica por oferta (estilo Maricota): Open Graph com foto/titulo e
// redirecionamento humano para o link de afiliado, sem alterar a comissao.
// O token e stateless (base64url) e so aceita link Shopee + imagem Shopee,
// para nao virar open redirect.
function escaparHtml(v) {
  return String(v || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
function urlHttps(v) {
  try {
    const u = new URL(String(v || ""));
    return u.protocol === "https:" ? u : null;
  } catch (e) {
    return null;
  }
}
function hostShopee(host) {
  return host === "shopee.com.br" || host.endsWith(".shopee.com.br");
}
function hostMercadoLivre(host) { return host === "meli.la" || host === "mercadolivre.com.br" || host.endsWith(".mercadolivre.com.br") || host === "mercadolibre.com" || host.endsWith(".mercadolibre.com"); } function hostImagem(host) {
  return (
    hostShopee(host) ||
    host.endsWith(".susercontent.com") ||
    host.endsWith(".shopeeusercontent.com") || host === "mlstatic.com" || host.endsWith(".mlstatic.com") || hostMercadoLivre(host)
  );
}
function validarDados(d) {
  if (!d) return null;
  const titulo = String(d.titulo || "").trim().slice(0, 200);
  const descricao = String(d.descricao || "").trim().slice(0, 300);
  const link = urlHttps(d.link);
  let imagem = urlHttps(d.imagem); if (imagem && /mlstatic\.com$/i.test(imagem.hostname)) imagem.pathname = imagem.pathname.replace(/\.webp$/i, '.jpg');
  if (!titulo || !link || !(hostShopee(link.hostname) || hostMercadoLivre(link.hostname))) return null;
  if (imagem && !hostImagem(imagem.hostname)) return null;
  return { titulo, descricao, link: link.href, imagem: imagem ? imagem.href : '' };
}
function codificar(dados) {
  const v = validarDados(dados);
  if (!v) return null;
  const json = JSON.stringify({ t: v.titulo, d: v.descricao, l: v.link, i: v.imagem });
  return Buffer.from(json, "utf8").toString("base64url");
}
function decodificar(token) {
  try {
    if (!/^[A-Za-z0-9_-]+$/.test(String(token || "")) || String(token).length > 4000) return null;
    const j = JSON.parse(Buffer.from(String(token), "base64url").toString("utf8"));
    return validarDados({ titulo: j.t, descricao: j.d, link: j.l, imagem: j.i });
  } catch (e) {
    return null;
  }
}
function montarUrlPreview(base, dados) {
  const token = codificar(dados);
  if (!token) return null;
  return String(base || "").replace(/\/+$/, "") + "/oferta/" + token;
}
function htmlPreviewOferta(dados, urlPropria, opcoes = {}) {
  const v = validarDados(dados);
  if (!v) return null;
  const t = escaparHtml(v.titulo);
  const d = escaparHtml(v.descricao || v.titulo);
  const i = escaparHtml(v.imagem);
  const l = escaparHtml(v.link);
  const u = escaparHtml(urlPropria || "");
  const destino = JSON.stringify(v.link).replace(/</g, "\\u003c");
  return (
    "<!doctype html><html lang=\"pt-BR\"><head><meta charset=\"utf-8\">" +
    "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">" +
    "<title>" + t + "</title>" +
    "<meta property=\"og:type\" content=\"product\">" +
    "<meta property=\"og:title\" content=\"" + t + "\">" +
    "<meta property=\"og:description\" content=\"" + d + "\">" +
    "<meta property=\"og:image\" content=\"" + i + "\">" +     "<meta property=\"og:image:secure_url\" content=\"" + i + "\">" +     "<meta property=\"og:site_name\" content=\"Descontinhos da Babi\">" +     "<meta name=\"description\" content=\"" + d + "\">" +
    "<meta property=\"og:url\" content=\"" + u + "\">" +
    "<meta name=\"twitter:card\" content=\"summary_large_image\">" +
    "<meta name=\"twitter:title\" content=\"" + t + "\">" +
    "<meta name=\"twitter:description\" content=\"" + d + "\">" +
    "<meta name=\"twitter:image\" content=\"" + i + "\">" +
    "</head><body>" +
    "<p>Redirecionando para a oferta...</p>" +
    "<p><a href=\"" + l + "\"><img src=\"" + i + "\" alt=\"" + t + "\" style=\"max-width:100%\"></a></p>" +
    "<p><a href=\"" + l + "\">" + t + "</a></p>" +
    (opcoes.semRedirect ? "" : "<script>location.replace(" + destino + ");</script>") +
    "</body></html>"
  );
}
module.exports = { escaparHtml, validarDados, codificar, decodificar, montarUrlPreview, htmlPreviewOferta };


// URGENTE_ML_PREVIEW_20261221
;(function(){
  const ehMeli=u=>/^https?:\/\/(www\.)?meli\.la\//i.test(String(u||''));
  const ehMlLongo=u=>/mercadolivre|mercadolibre|matt_|\/social\//i.test(String(u||''))&&!ehMeli(u);
  if(typeof validarDados==='function'){
    const original=validarDados;
    validarDados=function(dados){const v=original(dados);if(!v)return null;if(ehMlLongo(v.link||v.destino))return null;return v;};
    if(module.exports)module.exports.validarDados=validarDados;
  }
  function numero(v){if(typeof v==='number')return v;const s=String(v||'').replace(/[^0-9,.-]/g,'');if(!s)return 0;return Number(s.includes(',')?s.replace(/\./g,'').replace(',','.'):s)||0;}
  function brl(v){return 'R$ '+numero(v).toFixed(2).replace('.',',');}
  function textoOferta(oferta={}){
    const preco=numero(oferta.preco??oferta.price??oferta.precoPromocional);
    const original=numero(oferta.precoOriginal??oferta.precoDe??oferta.precoAntigo??oferta.originalPrice??oferta.priceOriginal??oferta.preco_original);
    const bruto=oferta.linkAfiliado||oferta.link||oferta.url||'';
    const link=ehMlLongo(bruto)?'':bruto;
    const linhas=[];
    if(oferta.nome||oferta.titulo)linhas.push('🔥 '+(oferta.nome||oferta.titulo));
    if(original>preco&&preco>0){linhas.push('De '+brl(original));linhas.push('Por apenas '+brl(preco));}
    else if(preco>0)linhas.push('Por apenas '+brl(preco));
    if(link)linhas.push('👉 '+link);
    linhas.push('_Esta oferta pode acabar a qualquer momento!_');
    return linhas.join('\n');
  }
  if(module.exports)module.exports.gerarTextoOferta=textoOferta;
  if(typeof htmlPreviewOferta==='function'){
    const original=htmlPreviewOferta;
    htmlPreviewOferta=function(dados,urlPropria,...r){
      let html=original(dados,urlPropria,...r);
      if(urlPropria&&typeof html==='string'){
        const img=String(urlPropria).replace(/\/$/,'')+'/imagem.jpg';
        if(!/og:image:width/i.test(html))html=html.replace(/(<meta property="og:image"[^>]*>)/i,'$1<meta property="og:image:width" content="1200"><meta property="og:image:height" content="1200">');
      }
      html = html.replace('max-width:100%', 'width:100%;max-width:900px;height:auto;display:block;margin:0 auto;border-radius:16px').replace('Redirecionando para a oferta...', 'Toque para abrir a oferta').replace(/<script>location\.replace\([^<]*<\/script>/, ''); if (dados.link && !html.includes('Toque para abrir</a>')) html = html.replace('</a></p>', '</a></p><p><a href="' + dados.link + '" style="display:inline-block;background:#ffe600;color:#111;font-weight:bold;font-size:20px;padding:16px 28px;border-radius:999px;text-decoration:none">Toque para abrir</a></p>'); return html; };
    };
    if(module.exports)module.exports.htmlPreviewOferta=htmlPreviewOferta;
  }
})();


/* Bloco D: gerarTextoOferta no formato Rafael, link original sem intermediaria. */
;(function(){function semE(t){return String(t||'').replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F\u200D]/gu,'').replace(/\s+/g,' ').trim();}function num(v){if(typeof v==='number')return v;var s=String(v||'').replace(/[^0-9,.-]/g,'');if(!s)return 0;return Number(s.includes(',')?s.replace(/\./g,'').replace(',','.'):s)||0;}function brl(v){return 'R$ '+num(v).toFixed(2).replace('.',',');}if(module.exports&&typeof module.exports.gerarTextoOferta==='function'){module.exports.gerarTextoOferta=function(oferta){oferta=oferta||{};var preco=num(oferta.preco!=null?oferta.preco:(oferta.price!=null?oferta.price:oferta.precoPromocional));var original=num(oferta.precoOriginal!=null?oferta.precoOriginal:(oferta.precoDe!=null?oferta.precoDe:oferta.precoAntigo));var link=String(oferta.linkAfiliado||oferta.link||oferta.url||'');if(/mercadolivre|mercadolibre|matt_|\/social\//i.test(link)&&!/meli\.la/i.test(link))link='';var b=[];var titulo=semE(oferta.nome||oferta.titulo||'');if(titulo)b.push('*'+titulo+'*');if(original>preco&&preco>0)b.push('~De: '+brl(original)+'~ *Por: '+brl(preco)+'*');else if(preco>0)b.push('*Por: '+brl(preco)+'*');if(link)b.push('🔗 '+link);b.push('_Esta oferta pode acabar a qualquer momento!_');return b.join('\n\n');};}})();
