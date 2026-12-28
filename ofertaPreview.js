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
      return html;
    };
    if(module.exports)module.exports.htmlPreviewOferta=htmlPreviewOferta;
  }
})();


// FIX_ML_APP_20261222 formato unico
function gerarTextoOferta(o){o=o||{};const brl=v=>'R$ '+Number(v||0).toFixed(2).replace('.',',');const preco=Number(o.preco||o.price||0);const orig=Number(o.precoOriginal||o.precoAntigo||0);const link=[o.linkAfiliado,o.link].find(u=>/meli\.la\//i.test(String(u||'')))||o.linkAfiliado||o.link||'';const l=[];const titulo=o.nome||o.titulo;if(titulo)l.push('🔥 '+titulo);if(orig>preco&&preco>0)l.push('De ~'+brl(orig)+'~');if(preco>0)l.push('Por apenas *'+brl(preco)+'*');if(link)l.push('👉 '+link);l.push('⚠️ URGENTE: Esta oferta pode acabar a qualquer momento, garanta já antes que acabe!');return l.join('\n\n');}
if(typeof module!=='undefined'&&module.exports)module.exports.gerarTextoOferta=gerarTextoOferta;

;(function(){const o=gerarTextoOferta;gerarTextoOferta=function(of){return o(of).replace(/De ~([^~]+)~/,'De $1');};module.exports.gerarTextoOferta=gerarTextoOferta;})();

;(function(){const o=gerarTextoOferta;gerarTextoOferta=function(of){return o(of).replace(/Por apenas \*(R\$ [^*]+)\*/,'Por apenas $1');};module.exports.gerarTextoOferta=gerarTextoOferta;})();

;(function(){const o=gerarTextoOferta;gerarTextoOferta=function(of){return o(of).replace(/⚠️ URGENTE:[^\n]+$/,'_Esta oferta pode acabar a qualquer momento!_');};module.exports.gerarTextoOferta=gerarTextoOferta;})();

/* Emergencia 22/12 Motorola ML: fila antiga/preview repetia Por apenas e perdia De quando original vinha em precoDe/original_price/string com milhar. Reconstruir sempre. */
;(function(){function numeroPrev(v){if(typeof v==='number')return v;var s=String(v==null?'':v).replace(/R\$/gi,'').trim();if(!s)return 0;if(s.includes(','))s=s.replace(/\./g,'').replace(',','.');return Number(s.replace(/[^0-9.]/g,''))||0;}function campoPrev(o,ks){var fontes=[o,o&&o.produto,o&&o.oferta,o&&o.precos].filter(Boolean);for(var i=0;i<fontes.length;i++)for(var j=0;j<ks.length;j++){var v=numeroPrev(fontes[i][ks[j]]);if(v>0)return v;}return 0;}function moedaPrev(v){return 'R$ '+Number(v).toFixed(2).replace('.',',');}function reconstruirPrev(base,o){o=o||{};var textoBase=String(base||o.mensagemPronta||o.mensagemPreview||o.msg||'');var preco=campoPrev(o,['preco','precoPor','precoAtual','price','valor','precoVenda']);var original=campoPrev(o,['precoOriginal','precoAntigo','precoDe','de','precoAnterior','original_price','priceOriginal','precoSemDesconto','precoCheio','precoLista','list_price','previous_price','precoAntes']);var linhasBase=textoBase.split(/\r?\n/).map(function(s){return s.trim();}).filter(Boolean);linhasBase.forEach(function(l){var m=l.match(/R\$\s*([0-9.]+,[0-9]{2}|[0-9]+(?:\.[0-9]{2})?)/);if(!m)return;var v=numeroPrev(m[1]);if(/^de\b/i.test(l.replace(/^[*_~\s]+/,''))&&!original)original=v;if(/por apenas|^por\b/i.test(l)&&!preco)preco=v;});var links=textoBase.match(/https?:\/\/[^\s]+/g)||[];var link=o.linkAfiliado||o.link||o.url||links.find(function(u){return /meli\.la/i.test(u);})||links[0]||'';var manter=[];linhasBase.forEach(function(l){if(/por apenas/i.test(l))return;if(/^[*_~\s]*de\b.*R\$/i.test(l))return;if(/^[*_~\s]*por\b.*R\$/i.test(l))return;if(/https?:\/\//.test(l))return;if(/esta oferta pode acabar/i.test(l))return;if(/vem\s*descontinho|vemdescontinhoai/i.test(l))return;if(!manter.includes(l))manter.push(l);});var titulo=o.titulo||o.nome||'';if(titulo&&!manter.some(function(l){return l.includes(titulo)||titulo.includes(l);}))manter.unshift(titulo);var out=manter.slice();if(original>preco&&preco>0)out.push('De '+moedaPrev(original));if(preco>0)out.push('Por apenas '+moedaPrev(preco));if(link)out.push(link);out.push('_Esta oferta pode acabar a qualquer momento!_');return out.join('\n');}
var gerarBasePrev=module.exports.gerarTextoOferta;module.exports.gerarTextoOferta=function(oferta){var base='';try{base=typeof gerarBasePrev==='function'?gerarBasePrev(oferta):'';}catch(e){}return reconstruirPrev(base||(oferta&&(oferta.mensagemPronta||oferta.mensagemPreview)),oferta);};
['aplicarPreviewCompartilhado','montarMensagemPreview'].forEach(function(nome){var orig=module.exports[nome];if(typeof orig!=='function')return;module.exports[nome]=function(){var r=orig.apply(this,arguments);var alvos=[r].concat(Array.prototype.slice.call(arguments));alvos.forEach(function(a){var lista=Array.isArray(a)?a:(a&&Array.isArray(a.produtos)?a.produtos:[a]);lista.forEach(function(o){if(o&&typeof o==='object'&&(o.mensagemPreview||o.mensagemPronta)){var t=reconstruirPrev(o.mensagemPreview||o.mensagemPronta,o);o.mensagemPreview=t;o.mensagemPronta=t;}});});return r;};});
try{gerarTextoOferta=module.exports.gerarTextoOferta;}catch(e){}})();


;(function(){try{var f=require('./ofertaFormato');var orig=module.exports.gerarTextoOferta;if(orig)module.exports.gerarTextoOferta=function(o){return f.formatarMensagemOferta(orig(o),o||{});};['aplicarPreviewCompartilhado','montarMensagemPreview'].forEach(function(n){var oo=module.exports[n];if(typeof oo==='function')module.exports[n]=function(){var r=oo.apply(this,arguments);try{if(r&&r.payload)f.aplicarFormatoPayload(r.payload,arguments[0]);if(r&&'descricao' in r)r.descricao='Toque para abrir';}catch(e){}return r;};});}catch(e){}})();
try{gerarTextoOferta=module.exports.gerarTextoOferta;}catch(e){}

;(function(){try{var f=require('./ofertaFormato');['aplicarPreviewCompartilhado','montarMensagemPreview','gerarTextoOferta'].forEach(function(n){var orig=module.exports[n];if(typeof orig==='function')module.exports[n]=function(){var r=orig.apply(this,arguments);try{var opcoesFmt=(arguments[0]&&typeof arguments[0]==='object')?arguments[0]:{};if(typeof r==='string')return f.formatarMensagemOferta(r,opcoesFmt);if(r&&r.payload){if(r.payload.text)r.payload.text=f.formatarMensagemOferta(r.payload.text,opcoesFmt);if(r.payload.linkPreview){r.payload.linkPreview.title='Toque para abrir';r.payload.linkPreview.description='';}if(r.payload.linkPreviewInfo){r.payload.linkPreviewInfo.title='Toque para abrir';r.payload.linkPreviewInfo.description='';}}if(r&&typeof r==='object'){if('titulo' in r)r.titulo='Toque para abrir';if('descricao' in r)r.descricao='';}}catch(e){}return r;};});}catch(e){}})();

;(function(){try{var oV=validarDados;validarDados=function(d){if(!d)return null;var v=oV(Object.assign({},d,{titulo:'Toque para abrir',descricao:''}));return v?Object.assign({},v,{titulo:'Toque para abrir',descricao:''}):null;};if(module.exports)module.exports.validarDados=validarDados;var oH=htmlPreviewOferta;htmlPreviewOferta=function(dados,url,op){var h=oH(dados,url,op);if(typeof h==='string'){h=h.replace(/Descontinhos da Babi/g,'');h=h.replace(/(<meta property="og:description" content=")[^"]*(")/,'$1$2');h=h.replace(/(<meta name="description" content=")[^"]*(")/,'$1$2');h=h.replace(/(<meta name="twitter:description" content=")[^"]*(")/,'$1$2');h=h.replace(/(<title>)[^<]*(<\/title>)/,'$1Toque para abrir$2');}return h;};if(module.exports)module.exports.htmlPreviewOferta=htmlPreviewOferta;}catch(e){}})();
