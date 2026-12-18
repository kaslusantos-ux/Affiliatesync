/* AffiliateSync Fase 1 - feed no Garimpo existente (controles aprovados:
   barra de filtros existente + rodape do card). Sem mudar visual/tema:
   reutiliza classes dos controles atuais. Historico/publicacoes locais
   identificados; banco na nuvem ainda nao decidido, nada e inventado. */
(function () {
  'use strict';
  var R = window.Fase1Regras;
  if (!R) return;
  var CH_HIST = 'affiliatesyncFase1HistoricoPrecosV1';
  var CH_PUB = 'affiliatesyncFase1PublicacoesV1';
  var CH_PREF = 'affiliatesyncFase1PreferenciasV1';
  function ler(chave, padrao) { try { return JSON.parse(localStorage.getItem(chave) || 'null') || padrao; } catch (e) { return padrao; } }
  function salvar(chave, valor) { try { localStorage.setItem(chave, JSON.stringify(valor)); } catch (e) {} }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function pref() { return Object.assign({ template: 'padrao', lista: 'Fila de aprovadas', intensidade: 5, subId: '' }, ler(CH_PREF, {})); }
  var TEMPLATES = {
    padrao: '🔥 {produto}\n💰 {preco} ({desconto})\n👉 {link}\n{cta}',
    direto: '{produto}\n{preco}\n{link}',
    cupom: '🎟️ {produto}\n💰 {preco} com cupom {cupom}\n👉 {link}\n{cta}'
  };
  function status(msg, tipo) {
    var el = document.getElementById('fase1Status');
    if (el) { el.textContent = msg; el.dataset.estado = tipo || 'info'; }
  }
  function chaveProduto(p) { return (p.offerLink || p.productLink || p.nome || p.productName || '') + '|' + (p.loja || p.shopName || ''); }
  function normalizarProduto(p, indice) {
    var cupomEl = document.getElementById('garimpoCupom');
    var preco = R.numero(p.price != null ? p.price : p.preco);
    var desconto = R.numero(p.priceDiscountRate != null ? p.priceDiscountRate : p.descontoPct);
    var antigo = R.numero(p.precoAntigo) || R.precoAntigo(preco, desconto);
    return {
      indice: indice, bruto: p, itemId: p.itemId || '', shopId: p.shopId || '', priceMin: p.priceMin, priceMax: p.priceMax, productLink: p.productLink || '', nome: p.productName || p.nome || 'Produto sem nome',
      loja: p.loja || 'Shopee', categoria: p.categoria || (document.getElementById('garimpoRealTermo') || {}).value || '',
      preco: preco, precoAntigo: antigo, descontoPct: desconto || R.descontoPct(antigo, preco),
      economia: R.economia(antigo, preco), comissaoPct: Math.round(R.numero(p.commissionRate) * 1000) / 10,
      cupom: p.cupom || (cupomEl && cupomEl.value ? cupomEl.value : ''),
      link: p.offerLink || p.productLink || p.link || '', imagem: p.imageUrl || p.imagem || '',
      fonteOficial: p.fonteOficial !== false && (p.loja || 'Shopee') === 'Shopee',
      capturadoEm: p.capturadoEm || new Date().toISOString()
    };
  }
  function produtos() {
    var brutos = window.garimpoRealProdutos || [];
    if (brutos.length) return brutos.map(normalizarProduto);
    return Array.prototype.slice.call(document.querySelectorAll('.garimpoRealCard')).map(function (card, i) {
      var texto = card.textContent || '';
      var preco = (texto.match(/Por R\$\s*([0-9.,]+)/) || [])[1];
      var antigo = (texto.match(/original estimado R\$\s*([0-9.,]+)/) || [])[1];
      var loja = (texto.match(/Loja:\s*([^|]+)/) || [])[1];
      var comissao = (texto.match(/Comissão:\s*([0-9.,]+)%/) || [])[1];
      var nomeEl = card.querySelector('strong');
      return normalizarProduto({ productName: nomeEl ? nomeEl.textContent : texto.slice(0, 80),
        price: String(preco || '0').replace('.', '').replace(',', '.'),
        precoAntigo: antigo ? String(antigo).replace('.', '').replace(',', '.') : 0,
        shopName: loja ? loja.trim() : '', loja: 'Shopee', commissionRate: comissao ? Number(comissao.replace(',', '.')) / 100 : 0,
        offerLink: '', fonteOficial: true }, i);
    });
  }
  function registrarHistorico(lista) {
    var hist = ler(CH_HIST, {}); var mudou = false;
    lista.forEach(function (o) {
      var k = chaveProduto(o.bruto); if (!k || o.preco <= 0) return;
      hist[k] = hist[k] || [];
      var ultimo = hist[k][hist[k].length - 1];
      if (!ultimo || ultimo.preco !== o.preco) { hist[k].push({ preco: o.preco, em: o.capturadoEm, fonte: 'captura local do Garimpo' }); mudou = true; }
    });
    if (mudou) salvar(CH_HIST, hist);
    return hist;
  }
  function historicoDe(o) { var h = ler(CH_HIST, {})[chaveProduto(o.bruto)] || []; return h.slice(0, -1); }
  function ultimaPublicacao(o) {
    var pubs = ler(CH_PUB, []);
    for (var i = pubs.length - 1; i >= 0; i--) if (pubs[i].chave === chaveProduto(o.bruto)) return pubs[i];
    return null;
  }
  function mensagemDe(o, opcoes) {
        opcoes = opcoes || {};
        var cta = opcoes.cta != null ? opcoes.cta : R.gerarCTA(opcoes.intensidade || pref().intensidade, o).texto;
        var dados = { nome: o.nome, produto: o.nome, preco: o.preco, precoComDesconto: o.preco, precoAntigo: o.precoAntigo, precoCheio: o.precoAntigo, descontoPct: o.descontoPct, economia: o.economia, link: opcoes.linkAfiliado || o.link, cupom: opcoes.cupom != null ? opcoes.cupom : o.cupom, cupomOficialRegistrado: o.cupomOficialRegistrado, cupomFonte: o.cupomFonte, cupomValidade: o.cupomValidade, cta: cta, loja: o.loja, lojaOficial: o.lojaOficial };
        var template = TEMPLATES[opcoes.template || pref().template] || TEMPLATES.padrao;
        if (window.OfertasRegras) {
            var prefs = {}; try { prefs = JSON.parse(localStorage.getItem('ofertaVariaveis') || '{}') || {}; } catch (e) {}
            return window.OfertasRegras.aplicarTemplate(template, dados, prefs);
        }
        return R.montarMensagem(template, dados);
    })();
