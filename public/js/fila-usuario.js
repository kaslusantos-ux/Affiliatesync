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
      var alvo = String(resultado.titulo || '').trim();
      var indice = restante.findIndex(function (item) {
        var p = produto(item);
        if (aprovacaoAlvo) {
          return String(item.aprovacaoId || p.aprovacaoId || '') ===
            String(aprovacaoAlvo);
        }
        return titulo(item) === alvo;
      });
      if (indice >= 0) removidas.push(restante.splice(indice, 1)[0]);
    });
    return { fila: limpar(restante), removidas: removidas };
  }

  // Servidor manda; item local novo (aprovado depois da ultima sincronizacao
  // do servidor) entra no fim para nao perder trabalho feito offline.
  function mesclar(servidor, local, servidorAtualizadoEm) {
    servidor = reidratarFilaTransporte(servidor);
    local = reidratarFilaTransporte(local);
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
  // Compactacao v2 dentro de p: omite campo nulo e alias exatamente
  // igual a outro campo de p (mensagens repetidas, titulo/nome,
  // link/linkAfiliado, imagem/foto). Divergencia nunca e omitida;
  // o servidor reidrata o listado em transporteCompactoP e a forma
  // persistida nao muda. Limite de 512kb do servidor inalterado.
  var ALIASES_P = {
    nome: 'titulo', productName: 'titulo',
    msg: 'mensagemAprovada', mensagemPreview: 'mensagemAprovada',
    mensagemPronta: 'mensagemAprovada', mensagemProposta: 'mensagemAprovada',
    link: 'linkAfiliado', offerLink: 'linkAfiliado',
    foto: 'imagem', imageUrl: 'imagem', urlOriginal: 'productLink'
  };
  function compactarPTransporte(p) {
    if (!p || typeof p !== 'object' || Array.isArray(p) ||
        Object.prototype.hasOwnProperty.call(p, 'transporteCompactoP')) return p;
    var nulos = [], iguais = [];
    Object.keys(p).forEach(function (campo) {
      if (p[campo] === null) { nulos.push(campo); return; }
      var fonte = ALIASES_P[campo];
      if (fonte && p[fonte] !== undefined && p[fonte] !== null &&
          iguaisTransporte(p[campo], p[fonte])) iguais.push([campo, fonte]);
    });
    var dc = p.dadosComerciais;
    // V2 (CTO): so omitir se OUTRA fonte explicita tiver a mesma
    // mensagem. Se dadosComerciais.mensagem for a unica fonte,
    // mensagemCanonica(p) e ela mesma e a reidratacao a perderia.
    var fonteExplicita = p.mensagemAprovada || p.mensagemPronta ||
      p.mensagemProposta || p.mensagemPreview || '';
    var omitirDc = Boolean(dc && typeof dc === 'object' &&
      typeof dc.mensagem === 'string' && dc.mensagem &&
      fonteExplicita && dc.mensagem === fonteExplicita);
    if (!nulos.length && !iguais.length && !omitirDc) return p;
    var copia = Object.assign({}, p);
    nulos.forEach(function (c) { delete copia[c]; });
    iguais.forEach(function (par) { delete copia[par[0]]; });
    if (omitirDc) {
      copia.dadosComerciais = Object.assign({}, dc);
      delete copia.dadosComerciais.mensagem;
    }
    copia.transporteCompactoP = { n: nulos, i: iguais, d: omitirDc ? 1 : 0 };
    return copia;
  }
  function reidratarPTransporte(p) {
    if (!p || typeof p !== 'object' || Array.isArray(p)) return p;
    var m = p.transporteCompactoP;
    if (!m || typeof m !== 'object' || !Array.isArray(m.n) ||
        !Array.isArray(m.i)) return p;
    var valido = m.n.every(function (c) {
        return typeof c === 'string' &&
          !Object.prototype.hasOwnProperty.call(p, c);
      }) && m.i.every(function (par) {
        return Array.isArray(par) && par.length === 2 &&
          ALIASES_P[par[0]] === par[1] &&
          !Object.prototype.hasOwnProperty.call(p, par[0]) &&
          Object.prototype.hasOwnProperty.call(p, par[1]);
      });
    if (!valido) return p;
    var fonteReidratar = p.mensagemAprovada || p.mensagemPronta ||
      p.mensagemProposta || p.mensagemPreview || '';
    if (m.d && (!p.dadosComerciais || !fonteReidratar ||
        Object.prototype.hasOwnProperty.call(p.dadosComerciais, 'mensagem'))) return p;
    m.n.forEach(function (c) { p[c] = null; });
    m.i.forEach(function (par) { p[par[0]] = p[par[1]]; });
    if (m.d) p.dadosComerciais.mensagem = fonteReidratar;
    delete p.transporteCompactoP;
    return p;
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
    var pCompacto = compactarPTransporte(p);
    if (!omitidos.length && pCompacto === p) return item;
    var copia = Object.assign({}, item);
    omitidos.forEach(function (campo) { delete copia[campo]; });
    if (omitidos.length) copia.transporteCompacto = omitidos;
    copia.p = pCompacto;
    return copia;
  }
  function compactarFilaTransporte(fila) {
    return (Array.isArray(fila) ? fila : []).map(compactarItemTransporte);
  }
  // Espelho defensivo da reidratacao do servidor: se uma resposta
  // ainda trouxer transporteCompacto, restaura so o listado a partir
  // de p. Resposta normal do servidor ja vem reidratada (no-op).
  function reidratarItemTransporte(item) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
    if (item.p && typeof item.p === 'object') reidratarPTransporte(item.p);
    if (!Array.isArray(item.transporteCompacto) ||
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
  function aplicarFilaServidor(filaServidor, filaLocal, atualizadoEm) {
    var fila = mesclar(filaServidor || [], filaLocal || lerLocalAtual(), atualizadoEm);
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
      baseAtualizadoEm = r.dados.atualizadoEm;
      var fila = mesclar(r.dados.fila || [], lerLocalAtual(),
        r.dados.atualizadoEm);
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
    if (!intervalo) intervalo = setInterval(sincronizarTempoReal, 5000);
    var local = [];
    try { local = opcoes.lerLocal() || []; } catch (e) { local = []; }
    promessaInicio = pedir('GET').then(function (r) {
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
      baseAtualizadoEm = r.dados.atualizadoEm || null;
      /* A fila local recebida ja e a chave da conta autenticada.
         O marcador legado so comprova a fila antiga sem namespace;
         sem o mesmo dono ela nao entra nem e atribuida a esta conta. */
      var filaFinal = mesclar(r.dados.fila || [], local, baseAtualizadoEm);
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
