/* Sugestões do Rafael (via Lucas) — regras puras, sem interface.
   1) Variáveis ligáveis nos templates existentes: {precoCheio}, {precoComDesconto},
      {desconto}, {cupom}, {lojaOficial} (+ aliases antigos). Também aceita {{var}}.
   2) Disparo em vários grupos: planejamento com intervalo entre grupos, sem duplicar.
   3) Foto oficial reenquadrada sem cortar (contain + moldura). IA nunca altera o
      produto real; no máximo fundo/moldura — aqui nem isso é gerado.
   4) Modo automático: estrutura preparada, com revalidação de preço e cupom só
      oficial registrado. Envio real BLOQUEADO até banco na nuvem + número de teste. */
(function (global) {
  'use strict';
  var ENVIO_REAL_BLOQUEADO = true;
  var MOTIVO_BLOQUEIO = 'Envio real bloqueado até banco na nuvem e número de teste primeiro.';

  function numero(v) {
    if (v === null || v === undefined || v === '') return null;
    if (typeof v === 'number') return isFinite(v) ? v : null;
    var n = parseFloat(String(v).replace(/[^0-9,.-]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
    return isFinite(n) ? n : null;
  }
  function moeda(v) {
    var n = numero(v); if (n === null) return '';
    return 'R$ ' + n.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }
  function texto(v) { return v === null || v === undefined ? '' : String(v).trim(); }

  /* Cupom só entra se for oficial E registrado (nunca inventar, ex.: Shopee). */
  function cupomOficialRegistrado(dados, agora) {
    dados = dados || {};
    var codigo = texto(dados.cupom || dados.cupomCodigo || dados.coupon);
    if (!codigo) return '';
    var oficial = dados.cupomOficialRegistrado === true || dados.cupomOficial === true && dados.cupomRegistrado === true ||
      /oficial.*registrado|registrado.*oficial/i.test(texto(dados.cupomFonte || dados.fonteCupom));
    if (!oficial) return '';
    var validade = dados.cupomValidade || dados.cupomExpiraEm;
    if (validade) {
      var fim = new Date(validade).getTime();
      var ref = agora ? new Date(agora).getTime() : Date.now();
      if (isFinite(fim) && fim < ref) return '';
    }
    return codigo;
  }
  function ehLojaOficial(dados) {
    dados = dados || {};
    return dados.lojaOficial === true || dados.isOfficialShop === true || dados.officialShop === true ||
      /loja oficial/i.test(texto(dados.seloLoja || dados.badgeLoja));
  }

  function variaveisOferta(dados, opcoes) {
    dados = dados || {}; opcoes = opcoes || {};
    var mostrar = {
      precoCheio: opcoes.mostrarPrecoCheio !== false,
      desconto: opcoes.mostrarDesconto !== false,
      cupom: opcoes.mostrarCupom !== false,
      lojaOficial: opcoes.mostrarLojaOficial !== false
    };
    var preco = numero(dados.precoComDesconto != null ? dados.precoComDesconto : (dados.preco != null ? dados.preco : dados.price));
    var cheio = numero(dados.precoCheio != null ? dados.precoCheio : (dados.precoAntigo != null ? dados.precoAntigo : dados.originalPrice));
    if (cheio !== null && preco !== null && cheio <= preco) cheio = null;
    var pct = numero(dados.descontoPct != null ? dados.descontoPct : dados.desconto);
    if (pct === null && cheio !== null && preco !== null && cheio > 0) pct = Math.round((1 - preco / cheio) * 100);
    var cupom = mostrar.cupom ? cupomOficialRegistrado(dados, opcoes.agora) : '';
    var loja = texto(dados.loja || dados.shopName || dados.nomeLoja);
    var oficial = ehLojaOficial(dados);
    return {
      produto: texto(dados.produto || dados.titulo || dados.nome || dados.productName),
      preco: moeda(preco), precoComDesconto: moeda(preco),
      precoCheio: mostrar.precoCheio ? moeda(cheio) : '',
      precoAntigo: mostrar.precoCheio ? moeda(cheio) : '',
      desconto: mostrar.desconto && pct ? pct + '% OFF' : '',
      descontoPct: mostrar.desconto && pct ? String(pct) : '',
      economia: mostrar.precoCheio && cheio !== null && preco !== null ? moeda(cheio - preco) : '',
      cupom: cupom,
      loja: loja,
      lojaOficial: mostrar.lojaOficial && oficial ? (loja ? loja + ' (Loja Oficial)' : 'Loja Oficial') : '',
      link: texto(dados.link || dados.url || dados.offerLink),
      cta: texto(dados.cta) || 'Garanta o seu aqui'
    };
  }

  /* Aplica o template removendo linhas cuja variável ficou vazia/desligada,
     para não sobrar "Cupom:" ou "De:" sem valor. */
  function aplicarTemplate(template, dados, opcoes) {
    var vars = variaveisOferta(dados, opcoes);
    var linhas = String(template || '').split('\n').map(function (linha) {
      var vazia = false;
      var out = linha.replace(/\{\{?\s*(\w+)\s*\}?\}/g, function (m, nome) {
        if (!(nome in vars)) return m;
        if (!vars[nome]) vazia = true;
        return vars[nome];
      });
      return vazia && !out.replace(/[^\wÀ-ÿ]/g, '').replace(/^(de|por|cupom|loja|desconto|economia|preço|preco)/i, '') ? '' : out;
    });
    return linhas.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  /* Reenquadramento sem corte: retângulo contain dentro do quadro alvo. */
  function reenquadrarImagem(imagem, opcoes) {
    imagem = imagem || {}; opcoes = opcoes || {};
    var lw = numero(imagem.largura || imagem.width), lh = numero(imagem.altura || imagem.height);
    var aw = numero(opcoes.larguraAlvo) || 1080, ah = numero(opcoes.alturaAlvo) || 1080;
    var margem = Math.max(0, numero(opcoes.margem) || 0);
    if (!lw || !lh || lw <= 0 || lh <= 0) return null;
    var escala = Math.min((aw - margem * 2) / lw, (ah - margem * 2) / lh);
    var w = Math.round(lw * escala), h = Math.round(lh * escala);
    return { quadro: { largura: aw, altura: ah }, desenho: { x: Math.round((aw - w) / 2), y: Math.round((ah - h) / 2), largura: w, altura: h }, escala: escala, semCorte: true, produtoAlterado: false, fundo: 'moldura' };
  }
  /* Desenha a foto oficial inteira sobre moldura sólida (sem IA no produto). */
  function desenharFotoReenquadrada(canvas, img, opcoes) {
    if (!canvas || !img || typeof canvas.getContext !== 'function') return null;
    var r = reenquadrarImagem({ largura: img.naturalWidth || img.width, altura: img.naturalHeight || img.height }, opcoes);
    if (!r) return null;
    canvas.width = r.quadro.largura; canvas.height = r.quadro.altura;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = (opcoes && opcoes.corMoldura) || '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, r.desenho.x, r.desenho.y, r.desenho.largura, r.desenho.altura);
    return r;
  }

  function chaveEnvio(oferta, grupo) {
    var oid = texto(oferta && (oferta.id || oferta.itemId || oferta.link || oferta.url || oferta.produto || oferta.titulo));
    var gid = texto(grupo && (grupo.id || grupo.jid || grupo.nome || grupo));
    return oid + '|' + gid;
  }

  /* Plano de disparo em vários grupos: cada grupo recebe em sequência,
     com intervalo entre grupos e entre ofertas; duplicados são descartados. */
  function planejarDisparoGrupos(entrada) {
    entrada = entrada || {};
    var ofertas = Array.isArray(entrada.ofertas) ? entrada.ofertas : [];
    var grupos = Array.isArray(entrada.grupos) ? entrada.grupos : [];
    var entreGrupos = Math.max(0, numero(entrada.intervaloEntreGruposSeg) || 0);
    var entreOfertas = Math.max(0, numero(entrada.intervaloEntreOfertasSeg) || 0);
    var inicio = entrada.inicio ? new Date(entrada.inicio).getTime() : Date.now();
    if (!isFinite(inicio)) inicio = Date.now();
    var vistos = {};
    (entrada.jaEnviadas || []).forEach(function (c) { vistos[String(c)] = true; });
    var itens = [], descartados = 0;
    grupos.forEach(function (grupo, gi) {
      ofertas.forEach(function (oferta, oi) {
        var chave = chaveEnvio(oferta, grupo);
        if (vistos[chave]) { descartados++; return; }
        vistos[chave] = true;
        itens.push({
          chave: chave, oferta: oferta, grupo: grupo,
          agendadoPara: new Date(inicio + (gi * entreGrupos + oi * entreOfertas) * 1000).toISOString(),
          status: 'aguardando-revalidacao', revalidarPreco: true,
          cupom: cupomOficialRegistrado(oferta, entrada.agora),
          envioRealBloqueado: ENVIO_REAL_BLOQUEADO, motivoBloqueio: MOTIVO_BLOQUEIO
        });
      });
    });
    itens.sort(function (a, b) { return a.agendadoPara < b.agendadoPara ? -1 : 1; });
    return { itens: itens, duplicadosDescartados: descartados, envioRealBloqueado: ENVIO_REAL_BLOQUEADO, motivoBloqueio: MOTIVO_BLOQUEIO };
  }

  /* Modo automático (estrutura): só ofertas monitoradas/aprovadas entram,
     sempre com revalidação de preço e cupom oficial registrado. */
  function prepararModoAutomatico(entrada) {
    entrada = entrada || {};
    var monitoradas = (entrada.monitoradas || entrada.ofertas || []).filter(function (o) {
      return o && (o.monitorada === true || o.aprovada === true || o.status === 'aprovada' || o.status === 'monitorada');
    });
    var plano = planejarDisparoGrupos({
      ofertas: monitoradas, grupos: entrada.grupos || [],
      intervaloEntreGruposSeg: entrada.intervaloEntreGruposSeg,
      intervaloEntreOfertasSeg: entrada.intervaloEntreOfertasSeg,
      inicio: entrada.inicio, jaEnviadas: entrada.jaEnviadas, agora: entrada.agora
    });
    plano.modo = 'automatico-preparado';
    plano.ignoradasNaoMonitoradas = (entrada.monitoradas || entrada.ofertas || []).length - monitoradas.length;
    return plano;
  }

  /* Porta de saída: nada sai sem revalidar preço; e o envio real segue bloqueado. */
  function validarAntesDoEnvio(item, verificacao) {
    item = item || {}; verificacao = verificacao || {};
    var bloqueios = [];
    var esperado = numero(item.oferta && (item.oferta.preco != null ? item.oferta.preco : item.oferta.price));
    var atual = numero(verificacao.precoAtual);
    if (atual === null) bloqueios.push('preco-nao-revalidado');
    else if (esperado !== null && Math.abs(atual - esperado) > (numero(verificacao.tolerancia) || 0.01)) bloqueios.push('preco-mudou');
    if (item.cupom && !cupomOficialRegistrado(Object.assign({}, item.oferta, { cupom: item.cupom }), verificacao.agora)) bloqueios.push('cupom-nao-oficial-registrado');
    if (verificacao.duplicado) bloqueios.push('duplicado');
    if (ENVIO_REAL_BLOQUEADO) bloqueios.push('envio-real-bloqueado');
    return { podeEnviar: bloqueios.length === 0, bloqueios: bloqueios, motivoBloqueio: MOTIVO_BLOQUEIO };
  }

  var api = { ENVIO_REAL_BLOQUEADO: ENVIO_REAL_BLOQUEADO, MOTIVO_BLOQUEIO: MOTIVO_BLOQUEIO, numero: numero, moeda: moeda, cupomOficialRegistrado: cupomOficialRegistrado, ehLojaOficial: ehLojaOficial, variaveisOferta: variaveisOferta, aplicarTemplate: aplicarTemplate, reenquadrarImagem: reenquadrarImagem, desenharFotoReenquadrada: desenharFotoReenquadrada, chaveEnvio: chaveEnvio, planejarDisparoGrupos: planejarDisparoGrupos, prepararModoAutomatico: prepararModoAutomatico, validarAntesDoEnvio: validarAntesDoEnvio };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.OfertasRegras = api;
})(typeof window !== 'undefined' ? window : globalThis);
