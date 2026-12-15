/* AffiliateSync Fase 1 - regras puras (feed, preco, selos, filtros, CTA local)
   Sem historico em banco na nuvem, nenhum historico e inventado:
   selo/grafico so com observacoes reais passadas para estas funcoes. */
(function (raiz, fabrica) {
  var api = fabrica();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  raiz.Fase1Regras = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  function numero(v) { var n = Number(String(v == null ? '' : v).replace(',', '.')); return isFinite(n) ? n : 0; }
  function normalizar(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim(); }
  function moeda(v) { return numero(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }); }
  function detectarLoja(url) {
    var u = normalizar(url);
    if (/shopee\.|s\.shopee\./.test(u)) return { loja: 'Shopee', oficial: true, manual: false };
    if (/mercadolivre\.|mercadolibre\.|meli\./.test(u)) return { loja: 'Mercado Livre', oficial: true, manual: false };
    if (/amazon\.|amzn\./.test(u)) return { loja: 'Amazon', oficial: false, manual: true };
    if (/magazineluiza\.|magalu\./.test(u)) return { loja: 'Magalu', oficial: false, manual: true };
    if (/aliexpress\./.test(u)) return { loja: 'AliExpress', oficial: false, manual: true };
    return { loja: 'Outra loja', oficial: false, manual: true };
  }
  function precoAntigo(preco, descontoPct) {
    preco = numero(preco); descontoPct = numero(descontoPct);
    if (preco <= 0 || descontoPct <= 0 || descontoPct >= 100) return 0;
    return Math.round((preco / (1 - descontoPct / 100)) * 100) / 100;
  }
  function descontoPct(antigo, atual) {
    antigo = numero(antigo); atual = numero(atual);
    if (antigo <= 0 || atual <= 0 || atual >= antigo) return 0;
    return Math.round(((antigo - atual) / antigo) * 1000) / 10;
  }
  function economia(antigo, atual) { return Math.max(0, Math.round((numero(antigo) - numero(atual)) * 100) / 100); }
  function seloPreco(atual, historico) {
    atual = numero(atual);
    var precos = (historico || []).map(function (h) { return numero(h && (h.preco != null ? h.preco : h)); }).filter(function (p) { return p > 0; });
    if (atual <= 0 || precos.length < 1) return { selo: null, estado: 'sem-historico', quedaPct: 0 };
    var menor = Math.min.apply(null, precos);
    var referencia = Math.max.apply(null, precos);
    var queda = descontoPct(referencia, atual);
    if (atual < menor) return { selo: 'Imperdível', estado: 'menor-preco-do-historico', quedaPct: queda };
    if (queda >= 10) return { selo: 'Excelente', estado: 'queda-maior-ou-igual-10', quedaPct: queda };
    if (queda >= 3) return { selo: 'Bom preço', estado: 'queda-maior-ou-igual-3', quedaPct: queda };
    return { selo: null, estado: 'sem-selo', quedaPct: queda };
  }
  function verificada(oferta) {
    /* Criterio honesto: veio de API oficial, com preco e link, e tem captura. */
    return !!(oferta && oferta.fonteOficial && numero(oferta.preco) > 0 && oferta.link && oferta.capturadoEm);
  }
  function filtrarOfertas(lista, filtros, agora) {
    filtros = filtros || {}; agora = agora ? new Date(agora).getTime() : Date.now();
    var busca = normalizar(filtros.busca);
    return (lista || []).filter(function (o) {
      if (busca && normalizar((o.nome || '') + ' ' + (o.loja || '') + ' ' + (o.categoria || '')).indexOf(busca) < 0) return false;
      if (filtros.categoria && normalizar(o.categoria) !== normalizar(filtros.categoria)) return false;
      if (filtros.loja && normalizar(o.loja) !== normalizar(filtros.loja)) return false;
      if (filtros.horas) {
        var cap = o.capturadoEm ? new Date(o.capturadoEm).getTime() : 0;
        if (!cap || agora - cap > numero(filtros.horas) * 3600000) return false;
      }
      if (filtros.cupom && !o.cupom) return false;
      if (filtros.verificadas && !verificada(o)) return false;
      return true;
    });
  }
  function ordenarOfertas(lista, criterio) {
    var copia = (lista || []).slice();
    var tempo = function (o) { return o.capturadoEm ? new Date(o.capturadoEm).getTime() : 0; };
    if (criterio === 'desconto') copia.sort(function (a, b) { return numero(b.descontoPct) - numero(a.descontoPct); });
    else if (criterio === 'comissao') copia.sort(function (a, b) { return numero(b.comissaoPct) - numero(a.comissaoPct); });
    else if (criterio === 'menor-preco') copia.sort(function (a, b) { return numero(a.preco) - numero(b.preco); });
    else if (criterio === 'nome') copia.sort(function (a, b) { return String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR'); });
    else copia.sort(function (a, b) { return tempo(b) - tempo(a); });
    return copia;
  }
  function tempoDesde(capturadoEm, agora) {
    if (!capturadoEm) return 'captura sem data';
    var min = Math.max(0, Math.round(((agora ? new Date(agora).getTime() : Date.now()) - new Date(capturadoEm).getTime()) / 60000));
    if (min < 1) return 'agora mesmo';
    if (min < 60) return 'há ' + min + ' min';
    var h = Math.floor(min / 60);
    if (h < 24) return 'há ' + h + 'h' + (min % 60 ? ' ' + (min % 60) + 'min' : '');
    return 'há ' + Math.floor(h / 24) + ' dia(s)';
  }
  function alertaUltimaPublicacao(preco, ultima) {
    if (!ultima || numero(ultima.preco) <= 0) return { alerta: false, estado: 'sem-publicacao-conhecida' };
    return numero(preco) > numero(ultima.preco)
      ? { alerta: true, estado: 'preco-maior-que-ultima-publicacao', diferenca: economia(preco, ultima.preco) * -1 }
      : { alerta: false, estado: 'preco-igual-ou-menor' };
  }
  function gerarCTA(intensidade, produto) {
    var n = Math.min(10, Math.max(1, Math.round(numero(intensidade) || 5)));
    var nome = (produto && produto.nome) ? ' ' : '';
    var textos = [
      'Confira os detalhes no link.', 'Veja se faz sentido para você no link.',
      'Dá uma olhada no link e compare.', 'Aproveite para conferir no link.',
      'Garanta o seu pelo link antes que acabe.', 'Corre no link e garanta o seu.',
      'Não deixa passar: garanta agora pelo link!', 'Oferta boa assim voa — garanta agora pelo link!',
      'Última chamada: garanta agora pelo link antes que suba!',
      'É agora ou nunca: garanta já pelo link, antes que acabe!'
    ];
    return { texto: textos[n - 1], intensidade: n, origem: 'geração local (sem chave de IA)' };
  }
  function montarMensagem(template, dados) {
    dados = dados || {};
    var mapa = {
      produto: dados.nome || '', preco: moeda(dados.preco), precoAntigo: dados.precoAntigo ? moeda(dados.precoAntigo) : '',
      desconto: dados.descontoPct ? numero(dados.descontoPct) + '% OFF' : '', economia: dados.economia ? moeda(dados.economia) : '',
      link: dados.link || '', cupom: dados.cupom || '', cta: dados.cta || '', loja: dados.loja || ''
    };
    return String(template || '{produto}\n{preco}\n{link}\n{cta}')
      .replace(/\{(produto|preco|precoAntigo|desconto|economia|link|cupom|cta|loja)\}/g, function (_, k) { return mapa[k]; })
      .split('\n').map(function (l) { return l.trim(); }).filter(Boolean).join('\n');
  }
  function pontosGrafico(historico, largura, altura) {
    var precos = (historico || []).map(function (h) { return numero(h && (h.preco != null ? h.preco : h)); }).filter(function (p) { return p > 0; });
    if (precos.length < 2) return null;
    largura = largura || 120; altura = altura || 36;
    var min = Math.min.apply(null, precos), max = Math.max.apply(null, precos), faixa = (max - min) || 1;
    return precos.map(function (p, i) {
      var x = Math.round((i / (precos.length - 1)) * largura);
      var y = Math.round(altura - ((p - min) / faixa) * (altura - 4) - 2);
      return x + ',' + y;
    }).join(' ');
  }
  return { numero: numero, normalizar: normalizar, moeda: moeda, detectarLoja: detectarLoja, precoAntigo: precoAntigo,
    descontoPct: descontoPct, economia: economia, seloPreco: seloPreco, verificada: verificada,
    filtrarOfertas: filtrarOfertas, ordenarOfertas: ordenarOfertas, tempoDesde: tempoDesde,
    alertaUltimaPublicacao: alertaUltimaPublicacao, gerarCTA: gerarCTA, montarMensagem: montarMensagem, pontosGrafico: pontosGrafico };
});
