// Fila aprovada sincronizada com o servidor por conta logada.
// Sem layout/DOM: so reconcilia dados. Enviada confirmada sai da fila;
// pendente, erro, duvidosa e nao selecionada permanecem.
(function () {
  'use strict';
  var pronto = false;
  var usuarioServidor = '';
  var usuarioEsperado = '';
  var sessaoLocal = 0;
  var baseAtualizadoEm = null;
  var temporizador = null;
  var pendenteSalvar = null;
  var promessaInicio = null;
  var cadeiaSalvar = Promise.resolve();
  var aplicarAtual = null;
  var opcoesInicio = null;
  var lerLocalAtual = function () { return []; };
  var sincronizando = false;
  var intervalo = null;
  var ultimoErroServidor = null;
  var deslocamentoRelogioMs = 0;
  var baseIds = null;

  function produto(item) { return (item && (item.p || item.oferta || item)) || {}; }
  function titulo(item) {
    var p = produto(item);
    return String(p.productName || p.titulo || p.nome || (item && item.titulo) || '').trim();
  }
  function chave(item) {
    var p = produto(item);
    var snap = p.precoSnapshot || (item && item.precoSnapshot) || {};
    var base = String(p.id || p.itemId || p.productLink || p.offerLink ||
      p.linkAfiliado || p.link || p.url || titulo(item) || '').trim();
    var variacao = p.variacaoId || p.modelId || p.variationId ||
      snap.variacaoId || '';
    var shop = p.shopId || snap.shopId || '';
    var aprovacao = (item && item.aprovacaoId) || p.aprovacaoId || '';
    return [base, shop, variacao, aprovacao].join('|');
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
      var aprovacaoAlvo = resultado.aprovacaoId ||
        (resultado.p && resultado.p.aprovacaoId) || null;
      if (!aprovacaoAlvo) return; // sem ID inequivoco, nunca remover por titulo
      var indice = restante.findIndex(function (item) {
        var p = produto(item);
        return String(item.aprovacaoId || p.aprovacaoId || '') ===
          String(aprovacaoAlvo);
      });
      if (indice >= 0) removidas.push(restante.splice(indice, 1)[0]);
    });
    return { fila: limpar(restante), removidas: removidas };
  }

  // Servidor manda; item local novo (aprovado depois da ultima sincronizacao
  // do servidor) entra no fim para nao perder trabalho feito offline.
  function mesclar(servidor, local, servidorAtualizadoEm, opcoes) {
    servidor = reidratarFilaTransporte(servidor);
    local = reidratarFilaTransporte(local);
    opcoes = opcoes || {};
    var deslocamento = Number(opcoes.deslocamentoMs) || 0;
    var idsBase = Array.isArray(opcoes.baseIds) ? opcoes.baseIds : null;
    var chavesLocal = {};
    limpar(local).forEach(function (item) { chavesLocal[chave(item)] = true; });
    // Mescla de tres vias: item que estava na base conhecida do
    // aparelho e sumiu do local foi excluido aqui (exclusao legitima
    // nao se perde em conflito); item do servidor fora da base foi
    // adicionado em outro aparelho e permanece.
    var base = limpar(servidor).filter(function (item) {
      if (!idsBase) return true;
      return chavesLocal[chave(item)] || idsBase.indexOf(chave(item)) < 0;
    });
    var chaves = {};
    var porChave = {};
    base.forEach(function (item) { chaves[chave(item)] = true; porChave[chave(item)] = item; });
    // Selecao local mais recente nao e sobrescrita pela sincronizacao.
    limpar(local).forEach(function (item) {
      var atual = porChave[chave(item)];
      if (!atual) return;
      var tLocal = item.selecionadaEm ? Date.parse(item.selecionadaEm) + deslocamento : 0;
      var tServidor = atual.selecionadaEm ? Date.parse(atual.selecionadaEm) : 0;
      if (tLocal > tServidor) {
        atual.selecionada = item.selecionada === true;
        atual.selecionadaEm = item.selecionadaEm;
      }
    });
    var limite = servidorAtualizadoEm ? Date.parse(servidorAtualizadoEm) : 0;
    limpar(local).forEach(function (item) {
      if (chaves[chave(item)]) return;
      // aprovadoEm e relogio do aparelho: corrige pelo desvio medido
      // contra o servidor para relogio adiantado nao ressuscitar
      // excluido nem atrasado perder trabalho offline legitimo.
      var aprovado = item.aprovadoEm ? Date.parse(item.aprovadoEm) + deslocamento : 0;
      // Servidor manda, inclusive fila vazia (tombstone com
      // atualizadoEm): item local so entra se aprovado DEPOIS da
      // ultima versao do servidor (trabalho offline novo). Item
      // antigo/sem aprovadoEm nunca ressuscita oferta excluida em
      // outro aparelho. Sem versao alguma no servidor (nunca
      // sincronizado), a fila local migra uma unica vez.
      // Com base conhecida, item local fora da base e trabalho novo
      // deste aparelho (entra independente de relogio); item da base
      // ausente no servidor foi excluido em outro aparelho (nao volta).
      if (idsBase && idsBase.indexOf(chave(item)) < 0) base.push(item);
      else if (!idsBase && limite && aprovado > limite) base.push(item);
      else if (!limite && opcoes.nuncaSincronizado === true) base.push(item);
    });
    return base;
  }

  function registrarErroServidor(r) {
    if (!r || r.ok) { ultimoErroServidor = null; return null; }
    ultimoErroServidor = {
      ok: false, status: r.status || 0, dados: r.dados || {},
      codigo: (r.dados && r.dados.codigo) || null,
      erro: (r.dados && (r.dados.erro || r.dados.aviso)) || null,
      duravel: false
    };
    return ultimoErroServidor;
  }
  function erroRedeServidor() {
    ultimoErroServidor = {
      ok: false, status: 0,
      dados: { codigo: 'fila_rede_indisponivel', duravel: false,
        erro: 'Não foi possível falar com o servidor para salvar a fila.' },
      codigo: 'fila_rede_indisponivel',
      erro: 'Não foi possível falar com o servidor para salvar a fila.',
      duravel: false
    };
    return ultimoErroServidor;
  }
  // Compactacao de transporte (HTTP 413 em lote de 60): omite campo
  // do item somente quando exatamente igual ao de `p` e lista o
  // omitido em transporteCompacto; o servidor reidrata o listado
  // (filaTransporte.js) e a forma persistida nao muda. Divergencia
  // nunca e descartada: campo diferente segue inteiro no corpo.
  function canonicoTransporte(v) {
    if (Array.isArray(v)) return v.map(canonicoTransporte);
    if (v && typeof v === 'object') {
      var o = {};
      Object.keys(v).sort().forEach(function (k) {
        if (k === '_usuario' || k === 'usuario') return;
        if (v[k] !== undefined) o[k] = canonicoTransporte(v[k]);
      });
      return o;
    }
    return v;
  }
  function iguaisTransporte(a, b) {
    if (a === b) return true;
    try {
      return JSON.stringify(canonicoTransporte(a)) ===
        JSON.stringify(canonicoTransporte(b));
    } catch (e) { return false; }
  }
  function mensagemCanonica(p) {
    return p.mensagemAprovada || p.mensagemPronta ||
      p.mensagemProposta || p.mensagemPreview ||
      (p.dadosComerciais && p.dadosComerciais.mensagem) || '';
  }
  function compactarItemTransporte(item) {
    if (!item || typeof item !== 'object' || Array.isArray(item) ||
        !item.p || typeof item.p !== 'object' || Array.isArray(item.p) ||
        Object.prototype.hasOwnProperty.call(item, 'transporteCompacto')) {
      return item;
    }
    var p = item.p;
    var canonico = {
      oferta: p, titulo: p.titulo, msg: mensagemCanonica(p),
      mensagem: mensagemCanonica(p), aprovacaoId: p.aprovacaoId,
      aprovacaoVersao: p.aprovacaoVersao,
      precoSnapshot: p.precoSnapshot,
      mensagemAprovada: p.mensagemAprovada
    };
    var omitidos = Object.keys(canonico).filter(function (campo) {
      return Object.prototype.hasOwnProperty.call(item, campo) &&
        iguaisTransporte(item[campo], canonico[campo]);
    });
    if (!omitidos.length) return item;
    var copia = Object.assign({}, item);
    omitidos.forEach(function (campo) { delete copia[campo]; });
    copia.transporteCompacto = omitidos;
    return copia;
  }
  function compactarFilaTransporte(fila) {
    return (Array.isArray(fila) ? fila : []).map(compactarItemTransporte);
  }
  // Espelho defensivo da reidratacao do servidor: se uma resposta
  // ainda trouxer transporteCompacto, restaura so o listado a partir
  // de p. Resposta normal do servidor ja vem reidratada (no-op).
  function reidratarItemTransporte(item) {
    if (!item || typeof item !== 'object' || Array.isArray(item) ||
        !Array.isArray(item.transporteCompacto) ||
        !item.p || typeof item.p !== 'object') return item;
    var p = item.p;
    var canonico = {
      oferta: p, titulo: p.titulo, msg: mensagemCanonica(p),
      mensagem: mensagemCanonica(p), aprovacaoId: p.aprovacaoId,
      aprovacaoVersao: p.aprovacaoVersao,
      precoSnapshot: p.precoSnapshot,
      mensagemAprovada: p.mensagemAprovada
    };
    var campos = item.transporteCompacto;
    var valido = campos.every(function (campo) {
      return Object.prototype.hasOwnProperty.call(canonico, campo) &&
        !Object.prototype.hasOwnProperty.call(item, campo);
    });
    if (!valido) return item;
    campos.forEach(function (campo) {
      item[campo] = campo === 'oferta' || campo === 'precoSnapshot'
        ? JSON.parse(JSON.stringify(canonico[campo] || null))
        : canonico[campo];
      if (campo === 'precoSnapshot' && canonico[campo] === undefined) {
        item[campo] = undefined;
      }
    });
    delete item.transporteCompacto;
    return item;
  }
  function reidratarFilaTransporte(fila) {
    return (Array.isArray(fila) ? fila : []).map(reidratarItemTransporte);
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
  function chaveBaseLocal(usuario) {
    return 'affiliatesyncFilaBaseV1:' + String(usuario || '').toLowerCase();
  }
  function lerBaseLocal(usuario) {
    try {
      var bruto = window.localStorage &&
        window.localStorage.getItem(chaveBaseLocal(usuario));
      var dados = bruto ? JSON.parse(bruto) : null;
      return dados && Array.isArray(dados.ids) ? dados : null;
    } catch (e) { return null; }
  }
  function gravarBaseLocal(usuario, filaServidor, atualizadoEm) {
    baseIds = limpar(filaServidor || []).map(chave);
    try {
      if (window.localStorage) {
        window.localStorage.setItem(chaveBaseLocal(usuario),
          JSON.stringify({ ids: baseIds, atualizadoEm: atualizadoEm || null }));
      }
    } catch (e) {}
  }
  function opcoesMescla() {
    return { deslocamentoMs: deslocamentoRelogioMs, baseIds: baseIds };
  }
  function aplicarFilaServidor(filaServidor, filaLocal, atualizadoEm) {
    var fila = mesclar(filaServidor || [], filaLocal || lerLocalAtual(),
      atualizadoEm, opcoesMescla());
    gravarBaseLocal(usuarioServidor, filaServidor, atualizadoEm);
    try { if (aplicarAtual) aplicarAtual(fila); } catch (e) {}
    try { window.__ofertasPrecisamNovaAprovacao = precisamNovaAprovacao(fila); } catch (e) {}
    if (window.renderFilaAprovadas) window.renderFilaAprovadas();
    if (window.loteAtualAtualizar) window.loteAtualAtualizar();
    return fila;
  }

  function executarSalvar(fila, sessao) {
    if (sessao !== sessaoLocal || !pronto || !usuarioServidor) {
      return Promise.resolve(null);
    }
    return pedir('PUT', {
      fila: compactarFilaTransporte(limpar(fila)),
      baseAtualizadoEm: baseAtualizadoEm
    }).then(function (r) {
      if (sessao !== sessaoLocal) return null;
      registrarErroServidor(r);
      if (r.ok && r.dados) {
        // Memoria nao duravel nao e sucesso de servidor; descartes
        // e limite voltam para a UI avisar (idsConfirmados).
        r.duravel = r.dados.duravel !== false && r.dados.fonte !== 'memoria';
        r.idsConfirmados = r.dados.idsConfirmados || null;
        r.descartados = r.dados.descartados || 0;
        r.limiteAtingido = r.dados.limiteAtingido === true;
        if (!r.duravel) r.ok = false;
        baseAtualizadoEm = r.dados.atualizadoEm || baseAtualizadoEm;
        if (Array.isArray(r.dados.fila)) {
          r.filaAplicada = aplicarFilaServidor(
            r.dados.fila, fila, r.dados.atualizadoEm);
          r.precisamNovaAprovacao = precisamNovaAprovacao(r.filaAplicada);
        }
      } else if (r && r.status === 409 && r.dados && r.dados.atual &&
          Array.isArray(r.dados.atual.fila)) {
        baseAtualizadoEm = r.dados.atual.atualizadoEm || baseAtualizadoEm;
        r.filaAplicada = aplicarFilaServidor(
          r.dados.atual.fila, fila, r.dados.atual.atualizadoEm);
        r.precisamNovaAprovacao = precisamNovaAprovacao(r.filaAplicada);
        // Convergencia: reaplica uma vez a fila mesclada (servidor
        // oficial + aprovado offline depois da versao dele). Aparelho
        // desatualizado nao restaura excluido nem fica travado.
        if (!executarSalvar.__repetindo) {
          executarSalvar.__repetindo = true;
          return executarSalvar(r.filaAplicada, sessao)
            .then(function (r2) {
              executarSalvar.__repetindo = false;
              return r2 && r2.ok ? r2 : r;
            }, function () { executarSalvar.__repetindo = false; return r; });
        }
      }
      return r;
    }).catch(function () { return erroRedeServidor(); });
  }

  function salvarAgora(fila) {
    var sessao = sessaoLocal;
    var filaLimpa = limpar(fila);
    var executar = function () {
      if (sessao !== sessaoLocal) return null;
      if (!pronto) {
        // Retry apos falha inicial (ex.: tabela ausente 404 e migration
        // aplicada depois): reinicia a sincronizacao e tenta o mesmo
        // PUT idempotente, sem duplicar e sem exigir recarregar a tela.
        var reiniciar = opcoesInicio
          ? iniciar(opcoesInicio)
          : (promessaInicio || Promise.resolve(null));
        return reiniciar.then(function (resultadoInicio) {
          return pronto ? executarSalvar(filaLimpa, sessaoLocal)
            : (resultadoInicio && resultadoInicio.ok === false
              ? resultadoInicio : ultimoErroServidor);
        });
      }
      return executarSalvar(filaLimpa, sessao);
    };
    /* Salvamentos concorrentes esperam a vez e devolvem o resultado
       real; nunca null fingindo sucesso. */
    var resultado = cadeiaSalvar.then(executar, executar);
    cadeiaSalvar = resultado.then(function () {}, function () {});
    return resultado;
  }

  var resolverPendente = null;
  function agendarSalvar(fila) {
    var sessao = sessaoLocal;
    pendenteSalvar = limpar(fila);
    clearTimeout(temporizador);
    // Promise substituida resolve (nunca fica pendente para sempre).
    if (resolverPendente) { var anterior = resolverPendente; resolverPendente = null; anterior(null); }
    return new Promise(function (resolve) {
      resolverPendente = resolve;
      temporizador = setTimeout(function () {
        if (resolverPendente === resolve) resolverPendente = null;
        if (sessao !== sessaoLocal) { resolve(null); return; }
        var atual = pendenteSalvar;
        pendenteSalvar = null;
        if (!atual) { resolve(null); return; }
        salvarAgora(atual).then(resolve, function () { resolve(null); });
      }, 600);
    });
  }

  function sincronizarTempoReal() {
    if (!pronto || sincronizando || pendenteSalvar || document.hidden) return;
    var sessao = sessaoLocal;
    sincronizando = true;
    pedir('GET').then(function (r) {
      if (sessao !== sessaoLocal || !r.ok || !r.dados ||
          !r.dados.atualizadoEm || r.dados.usuario !== usuarioServidor) return;
      if (r.dados.atualizadoEm === baseAtualizadoEm) return;
      if (r.dados.servidorAgora) {
        deslocamentoRelogioMs = Date.parse(r.dados.servidorAgora) - Date.now();
      }
      baseAtualizadoEm = r.dados.atualizadoEm;
      var fila = mesclar(r.dados.fila || [], lerLocalAtual(),
        r.dados.atualizadoEm, opcoesMescla());
      gravarBaseLocal(usuarioServidor, r.dados.fila, r.dados.atualizadoEm);
      try { if (aplicarAtual) aplicarAtual(fila); } catch (e) {}
    }).catch(function () {}).then(function () { sincronizando = false; });
  }

  function encerrarSessaoLocal() {
    sessaoLocal += 1;
    pronto = false;
    usuarioServidor = '';
    usuarioEsperado = '';
    baseAtualizadoEm = null;
    pendenteSalvar = null;
    promessaInicio = null;
    cadeiaSalvar = Promise.resolve();
    aplicarAtual = null;
    opcoesInicio = null;
    ultimoErroServidor = null;
    deslocamentoRelogioMs = 0;
    baseIds = null;
    lerLocalAtual = function () { return []; };
    sincronizando = false;
    clearTimeout(temporizador);
    if (intervalo) clearInterval(intervalo);
    intervalo = null;
    try { delete window.__ofertasPrecisamNovaAprovacao; } catch (e) {}
  }

  function iniciar(opcoes) {
    if (!opcoes) return Promise.resolve(null);
    var esperado = String(opcoes.usuario || '').trim().toLowerCase();
    if (pronto && usuarioServidor && esperado &&
        usuarioServidor.toLowerCase() === esperado) {
      aplicarAtual = opcoes.aplicar || aplicarAtual;
      if (opcoes.lerLocal) lerLocalAtual = opcoes.lerLocal;
      return promessaInicio || Promise.resolve(null);
    }
    // Retry da mesma conta apos falha inicial nao encerra a sessao
    // local (preserva fila/opcoes); troca de conta encerra tudo.
    var retryMesmaConta = !pronto && esperado &&
      usuarioEsperado === esperado && opcoesInicio;
    if (!retryMesmaConta) encerrarSessaoLocal();
    var sessao = sessaoLocal;
    usuarioEsperado = esperado;
    opcoesInicio = opcoes;
    aplicarAtual = opcoes.aplicar || null;
    if (opcoes.lerLocal) lerLocalAtual = opcoes.lerLocal;
    if (!intervalo && typeof setInterval === 'function') {
      intervalo = setInterval(sincronizarTempoReal, 5000);
      if (intervalo && intervalo.unref) intervalo.unref();
    }
    var local = [];
    try { local = opcoes.lerLocal() || []; } catch (e) { local = []; }
    promessaInicio = pedir('GET').then(async function (r) {
      if (sessao !== sessaoLocal) return null;
      registrarErroServidor(r);
      if (!r.ok || !r.dados || !r.dados.usuario) {
        pronto = false;
        return ultimoErroServidor || {
          ok: false, status: r.status || 0, dados: r.dados || {},
          codigo: (r.dados && r.dados.codigo) || 'fila_usuario_nao_confirmado',
          erro: (r.dados && r.dados.erro) ||
            'O servidor não confirmou a conta da fila.',
          duravel: false
        };
      }
      var usuario = String(r.dados.usuario || '');
      if (usuarioEsperado &&
          usuario.toLowerCase() !== usuarioEsperado) {
        pronto = false;
        return null;
      }
      usuarioServidor = usuario;
      if (r.dados.servidorAgora) {
        deslocamentoRelogioMs = Date.parse(r.dados.servidorAgora) - Date.now();
      }
      baseAtualizadoEm = r.dados.atualizadoEm || null;
      var baseGuardada = lerBaseLocal(usuario);
      baseIds = baseGuardada ? baseGuardada.ids : null;
      /* A fila local recebida ja e a chave da conta autenticada.
         O marcador legado so comprova a fila antiga sem namespace;
         sem o mesmo dono ela nao entra nem e atribuida a esta conta. */
      var confirmarLegado = async function () {
        if (baseAtualizadoEm || baseGuardada || !limpar(local).length) return false;
        if (opcoes.confirmarRecuperacaoLegado === true) return true;
        if (typeof opcoes.confirmarRecuperacaoLegado === 'function') {
          try { return await opcoes.confirmarRecuperacaoLegado(limpar(local)) === true; }
          catch (e) { return false; }
        }
        return false;
      };
      // Legado local (com ou sem aprovacaoId, inclusive bloqueado)
      // NUNCA migra automaticamente: ausencia de aprovacao nao e
      // oferta offline legitima. Recuperacao exige confirmacao
      // explicita do usuario (opcoes.confirmarRecuperacaoLegado).
      var recuperacaoConfirmada = await confirmarLegado();
      // Troca de usuario durante a confirmacao assincrona: a sessao
      // local mudou e o legado do usuario anterior nao pode ser
      // aplicado nem salvo (PUT) na conta nova. Aborta sem tocar
      // estado, base local ou servidor da sessao atual.
      if (sessao !== sessaoLocal) return null;
      var filaFinal = mesclar(r.dados.fila || [], local, baseAtualizadoEm,
        { deslocamentoMs: deslocamentoRelogioMs, baseIds: baseIds,
          nuncaSincronizado: recuperacaoConfirmada });
      gravarBaseLocal(usuario, r.dados.fila, baseAtualizadoEm);
      pronto = true;
      try { if (aplicarAtual) aplicarAtual(filaFinal); } catch (e) {}
      if (JSON.stringify(filaFinal) !==
          JSON.stringify(limpar(reidratarFilaTransporte(
            r.dados.fila || [])))) {
        return salvarAgora(filaFinal);
      }
      return r;
    }).catch(function () {
      if (sessao === sessaoLocal) pronto = false;
      return erroRedeServidor();
    });
    return promessaInicio;
  }

  window.FilaUsuario = {
    limpar: limpar,
    chaveFila: chave,
    reconciliar: reconciliar,
    mesclar: mesclar,
    iniciar: iniciar,
    encerrarSessaoLocal: encerrarSessaoLocal,
    agendarSalvar: agendarSalvar,
    salvarAgora: salvarAgora,
    compactarFilaTransporte: compactarFilaTransporte,
    precisamNovaAprovacao: precisamNovaAprovacao,
    aplicarFilaServidor: aplicarFilaServidor,
    ultimoErro: function () { return ultimoErroServidor; },
    usuario: function () { return usuarioServidor; },
    pronto: function () { return pronto; }
  };
})();
