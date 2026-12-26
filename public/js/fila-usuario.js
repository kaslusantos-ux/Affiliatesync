// Fila aprovada sincronizada com o servidor por conta logada.
// Sem layout/DOM: so reconcilia dados. Enviada confirmada sai da fila;
// pendente, erro, duvidosa e nao selecionada permanecem.
(function () {
  'use strict';
  var iniciado = false;
  var pronto = false;
  var usuarioServidor = '';
  var baseAtualizadoEm = null;
  var temporizador = null;
  var pendenteSalvar = null;
  var salvando = false;  var aplicarAtual = null; var lerLocalAtual = function () { return []; };  var sincronizando = false;

  function produto(item) { return (item && (item.p || item.oferta || item)) || {}; }
  function titulo(item) {
    var p = produto(item);
    return String(p.productName || p.titulo || p.nome || (item && item.titulo) || '').trim();
  }
  function chave(item) {
    var p = produto(item);
    return String(p.id || p.productLink || p.offerLink || p.link || p.url || titulo(item) || '').trim();
  }
  function estado(item) { return String((item && (item.estado || item.status)) || 'pendente').toLowerCase(); }

  function limpar(fila) {
    var vistos = {};
    return (Array.isArray(fila) ? fila : []).filter(function (item) {
      if (!item || estado(item) === 'enviada' || !chave(item)) return false;
      var k = chave(item);
      if (vistos[k]) return false;
      vistos[k] = true;
      return true;
    });
  }

  function reconciliar(fila, resultados) {
    var restante = (Array.isArray(fila) ? fila : []).slice();
    var removidas = [];
    (Array.isArray(resultados) ? resultados : []).forEach(function (resultado) {
      if (!resultado || estado(resultado) !== 'enviada') return;
      var alvo = String(resultado.titulo || '').trim();
      var indice = restante.findIndex(function (item) { return titulo(item) === alvo; });
      if (indice >= 0) removidas.push(restante.splice(indice, 1)[0]);
    });
    return { fila: limpar(restante), removidas: removidas };
  }

  // Servidor manda; item local novo (aprovado depois da ultima sincronizacao
  // do servidor) entra no fim para nao perder trabalho feito offline.
  function mesclar(servidor, local, servidorAtualizadoEm) {
    var base = limpar(servidor);
    var chaves = {};
    var porChave = {};
    base.forEach(function (item) { chaves[chave(item)] = true; porChave[chave(item)] = item; });
    // Selecao local mais recente nao e sobrescrita pela sincronizacao.
    limpar(local).forEach(function (item) {
      var atual = porChave[chave(item)];
      if (!atual) return;
      var tLocal = item.selecionadaEm ? Date.parse(item.selecionadaEm) : 0;
      var tServidor = atual.selecionadaEm ? Date.parse(atual.selecionadaEm) : 0;
      if (tLocal > tServidor) {
        atual.selecionada = item.selecionada === true;
        atual.selecionadaEm = item.selecionadaEm;
      }
    });
    var limite = servidorAtualizadoEm ? Date.parse(servidorAtualizadoEm) : 0;
    limpar(local).forEach(function (item) {
      if (chaves[chave(item)]) return;
      var aprovado = item.aprovadoEm ? Date.parse(item.aprovadoEm) : 0;
      if (!base.length || !limite || aprovado > limite) base.push(item);
    });
    return base;
  }

  function pedir(metodo, corpo) {
    return fetch('/api/whatsapp-auto/fila', {
      method: metodo,
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: corpo ? JSON.stringify(corpo) : undefined
    }).then(function (resposta) {
      return resposta.json().catch(function () { return {}; }).then(function (dados) {
        return { ok: resposta.ok, status: resposta.status, dados: dados };
      });
    });
  }

  function precisamNovaAprovacao(fila) {
    return limpar(fila).filter(function (item) {
      var p = produto(item);
      return item.exigeNovaAprovacao === true || p.exigeNovaAprovacao === true ||
        Boolean(item.motivoNovaAprovacao || p.motivoNovaAprovacao);
    }).map(function (item) {
      var p = produto(item);
      return { titulo: titulo(item), motivo: item.motivoNovaAprovacao || p.motivoNovaAprovacao || 'exige_nova_aprovacao' };
    });
  }
  function aplicarFilaServidor(filaServidor, filaLocal, atualizadoEm) {
    var fila = mesclar(filaServidor || [], filaLocal || lerLocalAtual(), atualizadoEm);
    try { if (aplicarAtual) aplicarAtual(fila); } catch (e) {}
    try { window.__ofertasPrecisamNovaAprovacao = precisamNovaAprovacao(fila); } catch (e) {}
    if (window.renderFilaAprovadas) window.renderFilaAprovadas();
    if (window.loteAtualAtualizar) window.loteAtualAtualizar();
    return fila;
  }

  function salvarAgora(fila) {
    if (!pronto) { pendenteSalvar = fila; return Promise.resolve(null); }
    if (salvando) { pendenteSalvar = fila; return Promise.resolve(null); }
    salvando = true;
    return pedir('PUT', { fila: limpar(fila), baseAtualizadoEm: baseAtualizadoEm })
      .then(function (r) {
        if (r.ok && r.dados) {
          baseAtualizadoEm = r.dados.atualizadoEm || baseAtualizadoEm;
          // Aplica imediatamente a fila enriquecida retornada pelo
          // servidor (Garimpo/Gerador/Lotes/simulacao, mesmos dados),
          // preservando selecao/identidade/aprovacao via mesclar.
          if (Array.isArray(r.dados.fila)) {
            r.filaAplicada = aplicarFilaServidor(r.dados.fila, fila, r.dados.atualizadoEm);
            r.precisamNovaAprovacao = precisamNovaAprovacao(r.filaAplicada);
          }
        } else if (r && r.status === 409 && r.dados && r.dados.atual && Array.isArray(r.dados.atual.fila)) {
          baseAtualizadoEm = r.dados.atual.atualizadoEm || baseAtualizadoEm;
          r.filaAplicada = aplicarFilaServidor(r.dados.atual.fila, fila, r.dados.atual.atualizadoEm);
          r.precisamNovaAprovacao = precisamNovaAprovacao(r.filaAplicada);
        }
        return r;
      })
      .catch(function () { return null; })
      .then(function (r) {
        salvando = false;
        if (pendenteSalvar) {
          var proxima = pendenteSalvar;
          pendenteSalvar = null;
          return salvarAgora(proxima);
        }
        return r;
      });
  }

  function agendarSalvar(fila) {
    pendenteSalvar = limpar(fila);
    if (!pronto) return;
    clearTimeout(temporizador);
    temporizador = setTimeout(function () {
      var atual = pendenteSalvar;
      pendenteSalvar = null;
      if (atual) salvarAgora(atual);
    }, 600);
  }

  // Chamado uma vez pela leitura local da fila. Se outra conta usou este
  // aparelho, a fila do servidor da conta atual substitui a local.
  function sincronizarTempoReal(){if(!pronto||sincronizando||salvando||pendenteSalvar||document.hidden)return;sincronizando=true;pedir('GET').then(function(r){if(!r.ok||!r.dados||!r.dados.atualizadoEm)return;if(r.dados.atualizadoEm===baseAtualizadoEm)return;baseAtualizadoEm=r.dados.atualizadoEm;var fila=mesclar(r.dados.fila||[],lerLocalAtual(),r.dados.atualizadoEm);try{if(aplicarAtual)aplicarAtual(fila);}catch(e){}if(window.renderFilaAprovadas)window.renderFilaAprovadas();if(window.loteAtualAtualizar)window.loteAtualAtualizar();}).catch(function(){}).then(function(){sincronizando=false;});} function sincronizarTempoRealDesativado(){if(!pronto||sincronizando||salvando||pendenteSalvar||document.hidden)return;sincronizando=true;pedir('GET').then(function(r){if(!r.ok||!r.dados||!r.dados.atualizadoEm)return;if(r.dados.atualizadoEm===baseAtualizadoEm)return;baseAtualizadoEm=r.dados.atualizadoEm;var fila=mesclar(r.dados.fila||[],lerLocalAtual(),r.dados.atualizadoEm);try{if(aplicarAtual)aplicarAtual(fila);}catch(e){}if(window.renderFilaAprovadas)window.renderFilaAprovadas();if(window.loteAtualAtualizar)window.loteAtualAtualizar();}).catch(function(){}).then(function(){sincronizando=false;});} function sincronizarTempoReal(){if(!pronto||sincronizando||salvando||pendenteSalvar||document.hidden)return;sincronizando=true;pedir('GET').then(function(r){if(!r.ok||!r.dados||!r.dados.atualizadoEm)return;if(r.dados.atualizadoEm===baseAtualizadoEm)return;baseAtualizadoEm=r.dados.atualizadoEm;var fila=mesclar(r.dados.fila||[],lerLocalAtual(),r.dados.atualizadoEm);try{if(aplicarAtual)aplicarAtual(fila);}catch(e){}if(window.renderFilaAprovadas)window.renderFilaAprovadas();if(window.loteAtualAtualizar)window.loteAtualAtualizar();}).catch(function(){}).then(function(){sincronizando=false;});} function sincronizarTempoRealDesativadoDesativado(){if(!pronto||sincronizando||salvando||pendenteSalvar||document.hidden)return;sincronizando=true;pedir('GET').then(function(r){if(!r.ok||!r.dados||!r.dados.atualizadoEm)return;if(r.dados.atualizadoEm===baseAtualizadoEm)return;baseAtualizadoEm=r.dados.atualizadoEm;var fila=mesclar(r.dados.fila||[],lerLocalAtual(),r.dados.atualizadoEm);try{if(aplicarAtual)aplicarAtual(fila);}catch(e){}if(window.renderFilaAprovadas)window.renderFilaAprovadas();if(window.loteAtualAtualizar)window.loteAtualAtualizar();}).catch(function(){}).then(function(){sincronizando=false;});} function sincronizarTempoRealDesativado() {     if (!pronto || sincronizando || salvando || pendenteSalvar || document.hidden) return;     sincronizando = true;     pedir('GET').then(function (r) {       if (!r.ok || !r.dados || !r.dados.atualizadoEm) return;       if (r.dados.atualizadoEm === baseAtualizadoEm) return;       baseAtualizadoEm = r.dados.atualizadoEm;       var fila = mesclar(r.dados.fila || [], lerLocalAtual(), r.dados.atualizadoEm);       try { if (aplicarAtual) aplicarAtual(fila); } catch (e) {}       if (window.renderFilaAprovadas) window.renderFilaAprovadas();       if (window.loteAtualAtualizar) window.loteAtualAtualizar();     }).catch(function () {}).then(function () { sincronizando = false; });   }    function iniciar(opcoes) {
    }  function iniciar(opcoes) {    if (iniciado || !opcoes) return;
    iniciado = true;     aplicarAtual = opcoes.aplicar || null; if (opcoes.lerLocal) lerLocalAtual = opcoes.lerLocal;     setInterval(sincronizarTempoReal, 5000);
    var local = [];
    try { local = opcoes.lerLocal() || []; } catch (e) { local = []; }
    pedir('GET').then(function (r) {
      if (!r.ok || !r.dados) { pronto = false; return; }
      usuarioServidor = r.dados.usuario || '';
      baseAtualizadoEm = r.dados.atualizadoEm || null;
      var donoLocal = '';
      try { donoLocal = localStorage.getItem('affiliatesyncFilaUsuarioV1') || ''; } catch (e) {}
      var mesmaConta = !donoLocal || donoLocal === usuarioServidor;
      var filaFinal = mesmaConta
        ? mesclar(r.dados.fila || [], local, baseAtualizadoEm)
        : limpar(r.dados.fila || []);
      try { localStorage.setItem('affiliatesyncFilaUsuarioV1', usuarioServidor); } catch (e) {}
      pronto = true;
      try { opcoes.aplicar(filaFinal); } catch (e) {}
      if (pendenteSalvar) {
        var pendente = pendenteSalvar;
        pendenteSalvar = null;
        salvarAgora(mesmaConta ? mesclar(filaFinal, pendente, baseAtualizadoEm) : filaFinal);
      } else if (JSON.stringify(filaFinal) !== JSON.stringify(limpar(r.dados.fila || []))) {
        salvarAgora(filaFinal);
      }
    }).catch(function () { pronto = false; });
  }

  window.FilaUsuario = {
    limpar: limpar,
    reconciliar: reconciliar,
    mesclar: mesclar,
    iniciar: iniciar,
    agendarSalvar: agendarSalvar,
    salvarAgora: salvarAgora,
    precisamNovaAprovacao: precisamNovaAprovacao,
    aplicarFilaServidor: aplicarFilaServidor,
    usuario: function () { return usuarioServidor; },
    pronto: function () { return pronto; }
  };
})();
