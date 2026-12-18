(function (global) {
  'use strict';

  // Mistura aleatoria de categorias do lote (casa/esporte/bebe/limpeza...).
  // Evita mesma categoria seguida quando possivel. So reordena as
  // selecionadas entre si; nao selecionada mantem posicao. A ordem nova
  // e salva na fila do servidor por usuario pelo fluxo existente
  // (filaAprovadasSalvar -> PUT /api/whatsapp-auto/fila). Desfazer usa
  // _ordemOriginal gravado antes da primeira mistura.

  var REGRAS = [
    ['bebe', /\b(bebe|fralda|mamadeira|chupeta|carrinho de bebe|body infantil|roupa infantil|berco|mordedor)\b/],
    ['limpeza', /\b(detergente|sabao|desinfetante|esponja|aspirador|mop|amaciante|alvejante|limpeza|vassoura|rodo|pano de chao)\b/],
    ['esporte', /\b(halter|academia|yoga|futebol|bicicleta|corrida|musculacao|treino|garrafa termica|tenis esportivo|bola|rede de protecao esportiva)\b/],
    ['casa', /\b(cozinha|panela|organizador|toalha|lencol|cortina|tapete|cadeira|mesa|armario|sofa|travesseiro|edredom|pote|utensilio|prateleira|ventilador|abajur)\b/]
  ];

  function semAcento(texto) {
    return String(texto || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }

  function categoriaDoItem(item) {
    var p = (item && (item.p || item)) || {};
    var explicita = semAcento(p.categoria || p.category || p.departamento || (item && item.categoria) || '');
    if (explicita) return explicita;
    var titulo = semAcento(p.productName || p.titulo || p.nome || (item && item.titulo) || '');
    for (var i = 0; i < REGRAS.length; i += 1) {
      if (REGRAS[i][1].test(titulo)) return REGRAS[i][0];
    }
    return 'outros';
  }

  function embaralhar(lista, aleatorio) {
    var copia = lista.slice();
    for (var i = copia.length - 1; i > 0; i -= 1) {
      var j = Math.floor(aleatorio() * (i + 1));
      var tmp = copia[i]; copia[i] = copia[j]; copia[j] = tmp;
    }
    return copia;
  }

  function misturarCategorias(fila, opcoes) {
    var aleatorio = (opcoes && opcoes.aleatorio) || Math.random;
    var itens = Array.isArray(fila) ? fila : [];
    var resultado = itens.slice();
    var posicoes = [];
    var grupos = {};
    itens.forEach(function (item, indice) {
      if (!item || !item.selecionada) return;
      if (item._ordemOriginal == null) item._ordemOriginal = indice;
      item._categoriaMistura = categoriaDoItem(item);
      posicoes.push(indice);
      if (!grupos[item._categoriaMistura]) grupos[item._categoriaMistura] = [];
      grupos[item._categoriaMistura].push(item);
    });
    Object.keys(grupos).forEach(function (categoria) {
      grupos[categoria] = embaralhar(grupos[categoria], aleatorio);
    });
    var ultima = null;
    var ordem = [];
    while (ordem.length < posicoes.length) {
      var candidatas = Object.keys(grupos).filter(function (c) { return grupos[c].length && c !== ultima; });
      if (!candidatas.length) candidatas = Object.keys(grupos).filter(function (c) { return grupos[c].length; });
      var maior = Math.max.apply(null, candidatas.map(function (c) { return grupos[c].length; }));
      var empatadas = embaralhar(candidatas.filter(function (c) { return grupos[c].length === maior; }), aleatorio);
      var escolhida = empatadas[0];
      ordem.push(grupos[escolhida].shift());
      ultima = escolhida;
    }
    posicoes.forEach(function (posicao, indice) { resultado[posicao] = ordem[indice]; });
    return { fila: resultado, ordemFinal: ordem };
  }

  function restaurarOrdemOriginal(fila) {
    return (Array.isArray(fila) ? fila : []).slice().sort(function (a, b) {
      var oa = a && a._ordemOriginal != null ? a._ordemOriginal : Number.MAX_SAFE_INTEGER;
      var ob = b && b._ordemOriginal != null ? b._ordemOriginal : Number.MAX_SAFE_INTEGER;
      return oa - ob;
    });
  }

  function temOrdemOriginal(fila) {
    return (Array.isArray(fila) ? fila : []).some(function (item) { return item && item._ordemOriginal != null; });
  }

  var api = {
    categoriaDoItem: categoriaDoItem,
    misturarCategorias: misturarCategorias,
    restaurarOrdemOriginal: restaurarOrdemOriginal,
    temOrdemOriginal: temOrdemOriginal
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.MisturarCategorias = api;
})(typeof window !== 'undefined' ? window : globalThis);
