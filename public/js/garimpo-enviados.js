(function (global) {
  "use strict";
  var CHAVE = "affiliatesyncProdutosEnviadosV1";
  function texto(v) { return String(v == null ? "" : v).trim(); }
  function urlProduto(p) { p = p || {}; return texto(p.offerLink || p.productLink || p.url || p.link); }
  function chaveProduto(p) {
    p = p || {};
    if (p.chave) return texto(p.chave);
    var item = texto(p.itemId || p.item_id || p.id);
    var shop = texto(p.shopId || p.shop_id);
    if (item) return "shopee:" + shop + ":" + item;
    var url = urlProduto(p).split("?")[0].replace(/\/$/, "");
    return url ? "url:" + url.toLowerCase() : "";
  }
  function normalizar(p, agora) {
    p = p || {};
    var url = urlProduto(p);
    var quando = agora || new Date().toISOString();
    return {
      chave: chaveProduto(p),
      itemId: texto(p.itemId || p.item_id || p.id),
      shopId: texto(p.shopId || p.shop_id),
      titulo: texto(p.productName || p.titulo || p.nome || "Produto Shopee"),
      url: url,
      foto: texto(p.imageUrl || p.foto || p.imagem),
      preco: p.price != null ? p.price : (p.preco != null ? p.preco : null),
      marketplace: "Shopee", canal: "WhatsApp", status: "enviado",
      criadaEm: texto(p.criadaEm || quando), enviadoEm: texto(p.enviadoEm || quando), origem: "garimpo"
    };
  }
  function ler(storage) {
    try {
      var bruto = (storage || global.localStorage).getItem(CHAVE);
      var lista = bruto ? JSON.parse(bruto) : [];
      return Array.isArray(lista) ? lista.filter(function (p) { return chaveProduto(p); }) : [];
    } catch (e) { return []; }
  }
  function marcarEnviados(produtos, storage, agora) {
    var mapa = {};
    ler(storage).forEach(function (p) { mapa[chaveProduto(p)] = normalizar(p, p.enviadoEm); });
    (produtos || []).forEach(function (p) {
      var n = normalizar(p, agora);
      if (n.chave && n.url) mapa[n.chave] = n;
    });
    var lista = Object.keys(mapa).map(function (k) { return mapa[k]; });
    lista.sort(function (a, b) { return String(b.enviadoEm).localeCompare(String(a.enviadoEm)); });
    try { (storage || global.localStorage).setItem(CHAVE, JSON.stringify(lista.slice(0, 1000))); } catch (e) {}
    return lista;
  }
  function filtrarNovos(produtos, enviados) {
    var vistos = {};
    (enviados || []).forEach(function (p) { var c = chaveProduto(p); if (c) vistos[c] = true; });
    var novos = [], pulados = [];
    (produtos || []).forEach(function (p) {
      var c = chaveProduto(p);
      if (c && vistos[c]) pulados.push(p); else novos.push(p);
      if (c) vistos[c] = true;
    });
    return { novos: novos, pulados: pulados };
  }
  var api = { CHAVE: CHAVE, chaveProduto: chaveProduto, normalizar: normalizar, ler: ler, marcarEnviados: marcarEnviados, filtrarNovos: filtrarNovos };
  global.GarimpoEnviados = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
