'use strict';
/* OS-001D — substituição integral da interface pelo protótipo
   aprovado 00c6895. Núcleo: estado, contratos HTTP existentes,
   casca (sidebar/cabeçalho/navegação inferior), modais e toasts
   do protótipo. Nenhum dado fictício: tudo vem das rotas reais,
   da fila sincronizada ou do armazenamento local já existente. */
(function () {
  var PAGINAS = {
    inicio: 'Dashboard', garimpo: 'Garimpo', lotes: 'Lotes',
    cupons: 'Cupons', links: 'Meus links', estatisticas: 'Estatísticas',
    config: 'Configurações', laboratorio: 'Laboratório de Testes', mais: 'Mais'
  };
  var ICONES = {
    inicio: '⌂', garimpo: '⌕', lotes: '▤', cupons: '▱', links: '↗',
    estatisticas: '▥', config: '⚙', laboratorio: '⚗', mais: '⋯',
    novo: '＋', bell: '♧', check: '✓', calendar: '▣', clock: '◷',
    copy: '▧', play: '▷', stop: 'Ⅱ', user: '◉', close: '×'
  };
  function ico(nome) {
    return '<span class="ico" aria-hidden="true">' + (ICONES[nome] || nome) + '</span>';
  }
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function identidadeLocal() {
    return estado && estado.conta
      ? String(estado.conta.login || estado.conta.id || '').trim().toLowerCase()
      : '';
  }
  function chaveUsuario(base) {
    var login = identidadeLocal();
    return login ? base + ':' + encodeURIComponent(login) : null;
  }
  function lerJsonBruto(chave, padrao) {
    try {
      var bruto = localStorage.getItem(chave);
      var valor = bruto ? JSON.parse(bruto) : padrao;
      return valor == null ? padrao : valor;
    } catch (e) { return padrao; }
  }
  /* Dados operacionais locais sao sempre da conta autenticada.
     Chaves legadas sem dono nao sao lidas nem atribuidas a quem
     entrar depois: permanecem preservadas e inacessiveis ate um
     vinculo legitimo. */
  function lerJson(chave, padrao) {
    var chaveAtual = chaveUsuario(chave);
    return chaveAtual ? lerJsonBruto(chaveAtual, padrao) : padrao;
  }
  function gravarJson(chave, valor) {
    var chaveAtual = chaveUsuario(chave);
    if (!chaveAtual) return false;
    try {
      localStorage.setItem(chaveAtual, JSON.stringify(valor));
      return true;
    } catch (e) { return false; }
  }
  function moedaCentavos(centavos) {
    var c = Math.round(Number(centavos) || 0);
    return 'R$ ' + Math.floor(c / 100).toString()
      .replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' +
      String(Math.abs(c % 100)).padStart(2, '0');
  }
  function centavosInteiros(v) {
    var n = Number(v);
    return Number.isInteger(n) && n > 0 ? n : null;
  }
  /* Interface apenas exibe dados comerciais normalizados pelo
     servidor (snapshot em centavos + rotulos/mensagem). Nenhuma
     conversao de reais, calculo de percentual ou formatacao
     comercial paralela no navegador. */
  function precoInfo(p) {
    p = p || {};
    var snap = p.precoSnapshot || {};
    var dados = p.dadosComerciais || {};
    var faixa = snap.faixaCentavos && typeof snap.faixaCentavos === 'object'
      ? { min: centavosInteiros(snap.faixaCentavos.min),
          max: centavosInteiros(snap.faixaCentavos.max) } : null;
    if (faixa && faixa.min == null) faixa = null;
    // Snapshot presente manda sozinho: dadosComerciais legado nunca
    // ressuscita Pix/alternativo/centavos que o snapshot nao tem
    // (Edge legado 1799,10 sem Pix virava 1799,00 no Pix em Lotes).
    var temSnap = centavosInteiros(snap.precoCentavos) != null;
    var por = centavosInteiros(snap.precoCentavos);
    if (por == null) por = centavosInteiros(dados.precoCentavos);
    var de = centavosInteiros(snap.precoOriginalCentavos);
    if (de == null && !temSnap) de = centavosInteiros(dados.precoOriginalCentavos);
    if (de != null && por != null && de <= por) de = null;
    var pct = snap.percentualOff != null ? Number(snap.percentualOff)
      : (!temSnap && dados.percentualOff != null ? Number(dados.percentualOff) : null);
    if (!isFinite(pct) || pct <= 0) pct = null;
    var cond = temSnap ? (snap.condicaoPagamento || null)
      : (snap.condicaoPagamento || dados.condicaoPagamento || null);
    var alternativo = centavosInteiros(snap.precoAlternativoCentavos);
    if (alternativo == null && !temSnap) alternativo = centavosInteiros(dados.precoAlternativoCentavos);
    if (alternativo == null && cond) {
      alternativo = centavosInteiros(cond.precoAlternativoCentavos);
    }
    var tipoPreco = snap.tipoPreco || dados.tipoPreco || 'por';
    var parcelas = cond && cond.parcelas ? cond.parcelas : null;
    /* Unica fonte de verdade: rotulos nascem dos centavos do
       snapshot/dadosComerciais. String rotuloDe/rotuloPreco velha
       ou divergente (ex.: "De R$ 32,99" com De real de 329900
       centavos) nunca vence o snapshot no card. */
    var rotulo = por != null
      ? ((tipoPreco === 'a_partir_de' ? 'A partir de ' : 'Por ') +
        moedaCentavos(por) + (pct ? ' (' + pct + '% OFF)' : '') +
        (cond ? ' no ' + (cond.rotulo || (cond.tipo === 'pix' ? 'Pix' : cond.tipo)) : ''))
      : (p.rotuloPreco || dados.rotuloPreco || '');
    var rotuloAlternativo = '';
    if (cond && alternativo != null && alternativo !== por) {
      rotuloAlternativo = 'Ou ' + moedaCentavos(alternativo);
      if (parcelas && parcelas.quantidade) {
        rotuloAlternativo += ' em ' + parcelas.quantidade + 'x' +
          (parcelas.semJuros ? ' sem juros' : '');
      } else {
        rotuloAlternativo += ' nos demais meios de pagamento';
      }
    }
    return {
      por: por, de: de, porCentavos: por, deCentavos: de,
      faixaCentavos: faixa,
      tipoPreco: tipoPreco,
      alternativoCentavos: alternativo,
      parcelas: parcelas,
      condicaoPagamento: cond,
      erroPreco: temSnap ? (snap.erroPreco || null)
        : (snap.erroPreco || dados.erroPreco || p.erroPreco || null),
      motivoBloqueio: p.motivoBloqueio || p.motivoTitularidade || '',
      pct: pct, percentual: pct, faixa: Boolean(faixa),
      pix: Boolean(cond && cond.tipo === 'pix'),
      rotulo: rotulo,
      rotuloAlternativo: rotuloAlternativo,
      rotuloDe: (de != null && por != null && de > por)
        ? 'De ' + moedaCentavos(de) : ''
    };
  }
  function limparTituloProduto(titulo) {
    return String(titulo || '').replace(/\s*[-–—|]\s*R\$\s*[\d.]+(?:,\d{2})?\s*$/i, '')
      .replace(/\s+R\$\s*[\d.]+(?:,\d{2})?\s*$/i, '').trim();
  }
  function tituloProduto(p) {
    p = p || {};
    var snap = p.precoSnapshot || {};
    return [p.productName, p.titulo, p.nome, p.title, snap.titulo]
      .map(limparTituloProduto)
      .filter(Boolean).sort(function (a, b) { return b.length - a.length; })[0] || '';
  }
  function linkProduto(p) {
    p = p || {};
    var snap = p.precoSnapshot || {};
    return String(p.linkAfiliado || p.link || snap.linkAfiliado ||
      p.offerLink || p.productLink || p.url || '').trim();
  }
  function imagemProduto(p) {
    p = p || {};
    return String(p.imageUrl || p.imagem || p.foto || p.image || '').trim();
  }
  function marketplaceProduto(p) {
    p = p || {};
    var m = String(p.marketplace || p.plataforma || '').toLowerCase();
    if (m === 'mercadolivre' || m === 'mercado livre' || m === 'ml') return 'mercadolivre';
    if (m === 'amazon') return 'amazon';
    if (m === 'shopee') return 'shopee';
    var link = linkProduto(p);
    if (/meli\.la|mercadolivre/i.test(link)) return 'mercadolivre';
    if (/amazon/i.test(link)) return 'amazon';
    if (/shopee|shp\.ee/i.test(link)) return 'shopee';
    return m || '';
  }
  function nomeMarketplace(m) {
    return { shopee: 'Shopee', mercadolivre: 'Mercado Livre', amazon: 'Amazon' }[m] || 'Marketplace';
  }
  function itemProduto(item) {
    return (item && (item.p || item.oferta || item)) || {};
  }
  function chaveItem(item, indice) {
    var p = itemProduto(item);
    return String(p.id || p.itemId || linkProduto(p) || tituloProduto(p) || indice);
  }
  function aprovada(item) {
    var p = itemProduto(item);
    var aprovacaoId = (item && item.aprovacaoId) || p.aprovacaoId;
    var snapshot = (item && item.precoSnapshot) || p.precoSnapshot;
    var mensagem = (item && item.mensagemAprovada) || p.mensagemAprovada;
    return Boolean(aprovacaoId && snapshot && mensagem &&
      !precisaNovaAprovacao(item));
  }
  function precisaNovaAprovacao(item) {
    var p = itemProduto(item);
    return Boolean(item && (item.exigeNovaAprovacao || item.motivoNovaAprovacao) ||
      p.exigeNovaAprovacao || p.motivoNovaAprovacao);
  }
  function dataHora(v) {
    if (!v) return '';
    var d = new Date(v);
    return isNaN(d.getTime()) ? String(v) : d.toLocaleString('pt-BR');
  }
  function dataCurta(v) {
    if (!v) return '';
    var d = new Date(v);
    return isNaN(d.getTime()) ? String(v) : d.toLocaleDateString('pt-BR');
  }

  var estado = {
    pagina: 'inicio', garTab: 'descobrir', lotTab: 'montar',
    settingsTab: 'aparencia', conta: null, homologacao: false,
    carregando: true, erroCarga: '', fila: [], produtos: [],
    produtosStatus: '', produtosErro: '', escolhidos: new Set(),
    mercado: 'todos', categoria: 'todas', ordenacao: 'relevancia',
    termo: '', linkBusca: '', lojaBusca: '', lojas: [], filtrosAbertos: false,
    cupomSelecionado: '', modelos: [], modelosErro: '',
    escolhaModelo: null, modeloInvalido: false, modeloAviso: '',
    previas: [], revisaoChave: '', revisaoErro: '', revisando: false,
    destino: null, destinoAberto: false, grupos: [], gruposErro: '',
    waStatus: null, meuWa: null, loteAtual: null, log: [],
    agendamentosServidor: [], agendamentosErro: '',
    credenciais: null, shopeeStatus: null, oauthStatus: null,
    mlSessaoStatus: null,
    linksServidor: [], linksPagina: null, bloqueioGlobal: null, labResultado: null,
    labStatus: '', geradorProduto: null, geradorStatus: '', geradorLink: '', geradorSeq: 0, buscaSeq: 0, simulando: false,
    contas: [], expandidos: new Set(), ultimoResultadoLote: null,
    filaPendentePersistencia: false, filaErroPersistencia: '',
    notificacoes: []
  };
  if (!Array.isArray(estado.notificacoes)) estado.notificacoes = [];
  var paginas = {};
  var acoes = {};
  var limpezasEstadoLocal = [];
  var toastTimer = null;
  var ultimoToast = { texto: '', em: 0 };
  var ultimaNotificacao = { texto: '', em: 0 };
  var modalAtual = null;

  function registrarPagina(nome, fn) { paginas[nome] = fn; }
  function registrarAcoes(mapa) {
    mapa = mapa || {};
    if (mapa['limpar-estado-local']) {
      limpezasEstadoLocal.push(mapa['limpar-estado-local']);
      delete mapa['limpar-estado-local'];
    }
    Object.assign(acoes, mapa);
  }
  function toast(texto) {
    var agora = Date.now();
    if (ultimoToast.texto === String(texto) && agora - ultimoToast.em < 5000) return;
    ultimoToast = { texto: String(texto), em: agora };
    var el = document.getElementById('toast');
    if (!el) return;
    el.textContent = texto;
    el.style.display = 'block';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.style.display = 'none'; }, 3200);
  }
  function notificar(texto) {
    var agora = Date.now();
    if (ultimaNotificacao.texto === String(texto) &&
        agora - ultimaNotificacao.em < 5000) return;
    ultimaNotificacao = { texto: String(texto), em: agora };
    estado.notificacoes.unshift({
      texto: String(texto), em: new Date().toISOString(), lida: false
    });
    estado.notificacoes = estado.notificacoes.slice(0, 50);
    gravarJson('affiliatesyncNotificacoesReaisV1', estado.notificacoes);
  }
  function api(rota, metodo, corpo) {
    return fetch(rota, {
      method: metodo || 'GET', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: corpo === undefined ? undefined : JSON.stringify(corpo)
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (r.status === 401 && rota !== '/api/contas/eu') {
          window.location.href = '/login';
        }
        if (!r.ok) {
          var e = new Error(j.erro || j.mensagem ||
            'Não foi possível concluir agora. Tente novamente em instantes.');
          e.codigo = j.codigo; e.status = r.status; e.dados = j;
          throw e;
        }
        return j;
      });
    }).catch(function (e) {
      if (e && e.status) throw e;
      throw new Error('Não consegui falar com o servidor agora. ' +
        'Confira sua internet e tente novamente; nada foi confirmado.');
    });
  }
  function apiOpcional(rota) {
    return api(rota).catch(function (e) { return { __erro: e }; });
  }
  function ehAdmin() {
    return Boolean(estado.conta && estado.conta.admin);
  }
  function loginConta() {
    return estado.conta ? (estado.conta.login || estado.conta.id || '') : '';
  }
  function nomeConta() {
    return estado.conta ? (estado.conta.nome || estado.conta.login || 'Minha conta') : 'Minha conta';
  }
  /* Aparencia e preferencia da conta autenticada neste aparelho.
     Chave legada sem dono nunca e lida nem atribuida a quem
     entrar depois: fica preservada e inacessivel. */
  var basesAparencia = {
    affiliatesyncTema: 'tema', affiliatesyncTipografia: 'fonte',
    affiliatesyncTamanhoFonte: 'tamanho'
  };
  function chavePreferencia(base) {
    var login = loginConta();
    if (login) return base + ':' + encodeURIComponent(login);
    return null;
  }
  function lerPreferencia(base, padrao) {
    var chave = chavePreferencia(base);
    if (!chave) return padrao;
    try {
      var v = localStorage.getItem(chave);
      return v == null ? padrao : v;
    } catch (e) { return padrao; }
  }
  function gravarPreferencia(base, valor) {
    var chave = chavePreferencia(base);
    if (!chave) return false;
    try {
      localStorage.setItem(chave, valor);
      return localStorage.getItem(chave) === String(valor);
    } catch (e) { return false; }
  }
  /* Persiste (com leitura de volta) ANTES de aplicar. Se a
     gravacao falhar, nada e aplicado, o estado anterior e
     restaurado e o erro sobe para a tela avisar sem fingir
     sucesso. */
  function definirAparencia(parcial) {
    parcial = parcial || {};
    var validos = {
      tema: ['neon', 'black', 'white'],
      fonte: ['original', 'inter', 'roboto'],
      tamanho: ['normal', 'grande']
    };
    var bases = {
      tema: 'affiliatesyncTema', fonte: 'affiliatesyncTipografia',
      tamanho: 'affiliatesyncTamanhoFonte'
    };
    var anterior = estado.aparencia || aplicarAparencia();
    var gravadas = [];
    for (var campo in bases) {
      if (parcial[campo] == null) continue;
      if (!validos[campo].includes(parcial[campo])) {
        throw new Error('Opção de aparência inválida.');
      }
      if (!gravarPreferencia(bases[campo], parcial[campo])) {
        gravadas.forEach(function (g) {
          gravarPreferencia(bases[g], anterior[g]);
        });
        aplicarAparencia();
        throw new Error('Não foi possível salvar a preferência ' +
          'neste aparelho. Nada foi alterado; confira o espaço ' +
          'do navegador e tente novamente.');
      }
      gravadas.push(campo);
    }
    return aplicarAparencia();
  }
  function aplicarAparencia() {
    var tema = lerPreferencia('affiliatesyncTema', 'neon');
    if (tema === 'claro') tema = 'white';
    if (tema === 'grafite') tema = 'black';
    if (!['neon', 'black', 'white'].includes(tema)) tema = 'neon';
    var fonte = lerPreferencia('affiliatesyncTipografia', 'original');
    if (fonte === 'moderna') fonte = 'original';
    if (fonte === 'arredondada') fonte = 'inter';
    if (fonte === 'classica') fonte = 'roboto';
    if (!['original', 'inter', 'roboto'].includes(fonte)) fonte = 'original';
    var tamanho = lerPreferencia('affiliatesyncTamanhoFonte', 'normal');
    if (!['normal', 'grande'].includes(tamanho)) tamanho = 'normal';
    document.documentElement.dataset.theme = tema;
    document.documentElement.dataset.font = fonte;
    document.documentElement.dataset.fontSize = tamanho;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = tema === 'white' ? '#f6f7fb' :
      tema === 'black' ? '#0b0b0e' : '#0f1120';
    estado.aparencia = { tema: tema, fonte: fonte, tamanho: tamanho };
    return estado.aparencia;
  }
  function salvarFilaLocal(fila) {
    estado.fila = Array.isArray(fila) ? fila : [];
    gravarJson('affiliatesyncFilaAprovadasV1', estado.fila);
    if (window.GarimpoEnviados) {
      window.GarimpoEnviados.marcarEnviados(estado.fila
        .filter(function (i) { return i && i.estado === 'enviada'; })
        .map(function (i) { return itemProduto(i); }));
    }
  }
  function erroPersistenciaFila(resultado) {
    var dados = (resultado && resultado.dados) || {};
    var detalhe = dados.erro || dados.aviso ||
      (resultado && resultado.erro) || null;
    var codigoServidor = dados.codigo || (resultado && resultado.codigo) || null;
    var statusServidor = resultado && resultado.status
      ? Number(resultado.status) : null;
    var referencia = [statusServidor ? 'HTTP ' + statusServidor : '',
      codigoServidor || ''].filter(Boolean).join(' · ');
    var erro = new Error(
      'A fila ainda não foi salva no servidor' +
      (referencia ? ' (' + referencia + ')' : '') +
      (detalhe ? ': ' + detalhe : '.') +
      ' As ofertas continuam neste aparelho, sem duplicar. ' +
      'Toque em “Salvar fila novamente” em Lotes.');
    erro.codigo = 'fila_nao_persistida';
    erro.codigoServidor = codigoServidor;
    erro.statusServidor = statusServidor;
    erro.resultado = resultado || null;
    return erro;
  }
  function salvarFilaAgora() {
    salvarFilaLocal(estado.fila);
    if (!window.FilaUsuario) {
      estado.filaPendentePersistencia = true;
      estado.filaErroPersistencia = 'Módulo de salvamento indisponível.';
      return Promise.reject(erroPersistenciaFila(null));
    }
    return Promise.resolve()
      .then(function () { return window.FilaUsuario.salvarAgora(estado.fila); })
      .then(function (resultado) {
        if (!resultado || resultado.ok !== true || !resultado.dados ||
            !Array.isArray(resultado.dados.fila) || resultado.dados.aviso ||
            resultado.dados.fonte === 'memoria' || resultado.dados.duravel === false) {
          throw erroPersistenciaFila(resultado);
        }
        if (resultado.dados.descartados) {
          toast(resultado.dados.descartados +
            ' item(ns) não entraram na fila salva (duplicados ou limite de ' +
            (resultado.dados.limiteItens || 100) + ').');
        }
        salvarFilaLocal(resultado.dados.fila);
        estado.filaPendentePersistencia = false;
        estado.filaErroPersistencia = '';
        return resultado;
      })
      .catch(function (erro) {
        estado.filaPendentePersistencia = true;
        estado.filaErroPersistencia = erro.message || String(erro);
        if (!estado.carregando) render();
        throw erro.codigo === 'fila_nao_persistida'
          ? erro : erroPersistenciaFila(erro.resultado || null);
      });
  }
  function persistirFila() {
    salvarFilaLocal(estado.fila);
    if (!window.FilaUsuario) {
      estado.filaPendentePersistencia = true;
      toast('A fila ainda não foi salva no servidor. Toque em “Salvar fila novamente” em Lotes.');
      return Promise.resolve(false);
    }
    return Promise.resolve()
      .then(function () { return window.FilaUsuario.agendarSalvar(estado.fila); })
      .then(function (resultado) {
        if (!resultado || resultado.ok !== true || !resultado.dados ||
            !Array.isArray(resultado.dados.fila) || resultado.dados.aviso ||
            resultado.dados.fonte === 'memoria' || resultado.dados.duravel === false) {
          throw erroPersistenciaFila(resultado);
        }
        if (resultado.dados.descartados) {
          toast(resultado.dados.descartados +
            ' item(ns) não entraram na fila salva (duplicados ou limite).');
        }
        salvarFilaLocal(resultado.dados.fila);
        estado.filaPendentePersistencia = false;
        estado.filaErroPersistencia = '';
        return true;
      })
      .catch(function (erro) {
        estado.filaPendentePersistencia = true;
        estado.filaErroPersistencia = erro.message || String(erro);
        toast('A fila ainda não foi salva no servidor. Toque em “Salvar fila novamente” em Lotes.');
        if (!estado.carregando) render();
        return false;
      });
  }
  function invalidarRevisao() {
    estado.previas = [];
    estado.revisaoChave = '';
    estado.revisaoErro = '';
    gravarJson('affiliatesyncRevisaoPreviaV1', null);
  }

  function botaoNav(pagina) {
    var contagem = pagina === 'lotes' && estado.fila.length
      ? '<span class="count">' + estado.fila.length + '</span>' : '';
    return '<button type="button" class="' +
      (estado.pagina === pagina ? 'active' : '') + '" data-go="' + pagina +
      '" title="' + esc(PAGINAS[pagina]) + '">' + ico(pagina) +
      '<span>' + esc(PAGINAS[pagina]) + '</span>' + contagem + '</button>';
  }
  function cabecalho() {
    var naoLidas = estado.notificacoes.filter(function (n) { return !n.lida; }).length;
    var inicial = nomeConta().trim().charAt(0).toUpperCase() || 'A';
    return '<header class="topbar">' +
      '<div class="crumb"><span>AffiliateSync</span><span aria-hidden="true">›</span>' +
      '<b>' + esc(PAGINAS[estado.pagina] || estado.pagina) + '</b></div>' +
      '<div class="mobile-brand"><img src="/icons/logo-vemdescontinhoai.png" alt="">' +
      '<div><strong>Descontinhos da Babi</strong><small>AffiliateSync</small></div></div>' +
      '<div class="head-right">' +
      (estado.homologacao ? '<span class="prototype">Homologação</span>' : '') +
      '<span class="icon-wrap"><button type="button" class="iconbtn" data-action="notificacoes" ' +
      'aria-label="Abrir notificações">' + ico('bell') + '</button>' +
      (naoLidas ? '<span class="badge-dot" aria-label="' + naoLidas +
        ' não lidas">' + naoLidas + '</span>' : '') + '</span>' +
      '<button type="button" class="profile" data-action="perfil" aria-label="Abrir perfil">' +
      '<span class="avatar" aria-hidden="true">' + esc(inicial) + '</span>' +
      '<span class="profile-name">' + esc(nomeConta()) +
      '<small>Minha conta</small></span><span class="caret" aria-hidden="true">⌄</span></button>' +
      '</div></header>';
  }
  function barraLateral() {
    return '<aside class="sidebar" aria-label="Navegação principal">' +
      '<div class="brand"><img src="/icons/logo-vemdescontinhoai.png" alt="Logo Descontinhos da Babi">' +
      '<div><strong>Descontinhos da Babi</strong><small>Tecnologia AffiliateSync</small></div></div>' +
      '<div class="section-label">Operação</div><nav class="nav">' +
      botaoNav('inicio') + botaoNav('garimpo') + botaoNav('lotes') + '</nav>' +
      '<div class="section-label">Gestão</div><nav class="nav">' +
      botaoNav('cupons') + botaoNav('links') + botaoNav('estatisticas') + '</nav>' +
      '<div class="section-label">Sistema</div><nav class="nav">' +
      botaoNav('config') +
      (estado.homologacao ? botaoNav('laboratorio') : '') + '</nav>' +
      '<div class="side-bottom"><img src="/logo-affiliatesync.png" alt="Logo AffiliateSync">' +
      '<div><strong>AffiliateSync</strong><small class="muted" style="display:block">' +
      (estado.homologacao ? 'Homologação' : 'Operação') + '</small></div></div></aside>';
  }
  function navegacaoInferior() {
    function item(pagina, rotulo) {
      return '<button type="button" class="' +
        (estado.pagina === pagina ? 'active' : '') + '" data-go="' + pagina + '">' +
        ico(pagina) + '<span>' + rotulo + '</span></button>';
    }
    return '<nav class="bottom" aria-label="Navegação do celular">' +
      item('inicio', 'Início') + item('garimpo', 'Garimpo') +
      '<button type="button" class="add" data-action="acesso-rapido" ' +
      'aria-haspopup="dialog" ' +
      'aria-label="Garimpo rápido: palavra-chave, link ou loja">＋</button>' +
      item('lotes', 'Lotes') + item('mais', 'Mais') + '</nav>';
  }
  function paginaMais() {
    var itens = ['cupons', 'links', 'estatisticas', 'config']
      .concat(estado.homologacao ? ['laboratorio'] : []);
    return '<div class="page-head"><div><h1>Mais</h1>' +
      '<p class="muted">Gestão e sistema</p></div></div>' +
      '<section class="card menu-card">' + itens.map(function (p) {
        return '<button type="button" data-go="' + p + '">' + ico(p) +
          '<span>' + esc(PAGINAS[p]) + '</span></button>';
      }).join('') + '</section>';
  }
  function render() {
    var app = document.getElementById('app');
    if (!app) return;
    app.setAttribute('aria-busy', estado.carregando ? 'true' : 'false');
    var conteudo;
    if (estado.carregando) {
      conteudo = '<section class="card"><h1>Carregando sua operação…</h1>' +
        '<p class="muted" style="margin-top:8px">Buscando conta, fila e integrações reais.</p></section>';
    } else if (estado.erroCarga) {
      conteudo = '<section class="card"><h1>Não foi possível carregar</h1>' +
        '<p class="muted" style="margin:8px 0 16px">' + esc(estado.erroCarga) + '</p>' +
        '<button type="button" class="btn primary" data-action="recarregar">Tentar novamente</button></section>';
    } else if (estado.pagina === 'mais') {
      conteudo = paginaMais();
    } else if (paginas[estado.pagina]) {
      conteudo = paginas[estado.pagina]();
    } else {
      conteudo = '<section class="card"><h1>Página indisponível</h1></section>';
    }
    app.innerHTML = '<div class="layout">' + barraLateral() +
      '<div class="main">' + cabecalho() +
      '<main class="content">' + conteudo +
      '<p class="footer-note">AffiliateSync · Descontinhos da Babi' +
      (estado.homologacao ? ' · ambiente de homologação, sem envio real' : '') +
      '</p></main></div></div>' + navegacaoInferior();
  }
  function ir(pagina) {
    if (!PAGINAS[pagina]) return;
    if (pagina === 'laboratorio' && !estado.homologacao) {
      toast('O Laboratório existe somente em homologação.');
      return;
    }
    estado.pagina = pagina;
    fecharModal();
    var destinoHash = pagina === 'config' && estado.settingsTab !== 'aparencia'
      ? '#config/' + estado.settingsTab : '#' + pagina;
    if (window.location.hash !== destinoHash) {
      history.replaceState(null, '', destinoHash);
    }
    render();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }
  function aplicarHash() {
    var bruto = String(window.location.hash || '').replace(/^#/, '');
    if (!bruto) return;
    var partes = bruto.split('/');
    var pagina = partes[0];
    if (pagina === 'config' && partes[1]) estado.settingsTab = partes[1];
    if (PAGINAS[pagina] && pagina !== estado.pagina) ir(pagina);
    else if (pagina === 'config') render();
  }
  function abrirModal(titulo, corpo, opcoes) {
    opcoes = opcoes || {};
    modalAtual = opcoes;
    var overlay = document.getElementById('overlay');
    overlay.innerHTML = '<div class="modal-bg" data-action="fechar-modal-fundo">' +
      '<section class="modal" role="dialog" aria-modal="true" aria-label="' +
      esc(titulo) + '"><div class="card-head"><h2>' + esc(titulo) + '</h2>' +
      '<button type="button" class="iconbtn" data-action="fechar-modal" ' +
      'aria-label="Fechar">' + ico('close') + '</button></div>' + corpo +
      (opcoes.acoes ? '<div class="modal-actions">' + opcoes.acoes + '</div>' : '') +
      '</section></div>';
    var foco = overlay.querySelector('[autofocus], input, select, textarea, button');
    if (foco) foco.focus();
    if (typeof opcoes.aoAbrir === 'function') opcoes.aoAbrir(overlay);
  }
  function fecharModal() {
    var overlay = document.getElementById('overlay');
    if (overlay) overlay.innerHTML = '';
    modalAtual = null;
  }
  function confirmar(titulo, mensagem, rotuloConfirmar) {
    return new Promise(function (resolve) {
      abrirModal(titulo, '<p class="muted">' + esc(mensagem) + '</p>', {
        acoes: '<button type="button" class="btn secondary" data-confirmar="nao">Cancelar</button>' +
          '<button type="button" class="btn primary" data-confirmar="sim">' +
          esc(rotuloConfirmar || 'Confirmar') + '</button>',
        aoAbrir: function (overlay) {
          overlay.querySelectorAll('[data-confirmar]').forEach(function (b) {
            b.addEventListener('click', function () {
              var sim = b.dataset.confirmar === 'sim';
              fecharModal();
              resolve(sim);
            });
          });
        }
      });
    });
  }
  function aviso(titulo, mensagem) {
    abrirModal(titulo, '<p class="muted">' + esc(mensagem) + '</p>', {
      acoes: '<button type="button" class="btn primary" data-action="fechar-modal">Entendi</button>'
    });
  }
  function cabecalhoPagina(titulo, subtitulo, acoesHtml) {
    return '<div class="page-head"><div><h1>' + esc(titulo) + '</h1>' +
      (subtitulo ? '<p class="muted">' + esc(subtitulo) + '</p>' : '') +
      '</div>' + (acoesHtml ? '<div class="row">' + acoesHtml + '</div>' : '') + '</div>';
  }
  function abas(itens, atual, acao) {
    return '<div class="tabs" role="tablist">' + itens.map(function (item) {
      return '<button type="button" role="tab" aria-selected="' +
        (item[0] === atual) + '" class="' + (item[0] === atual ? 'active' : '') +
        '" data-action="' + acao + '" data-valor="' + esc(item[0]) + '">' +
        esc(item[1]) + '</button>';
    }).join('') + '</div>';
  }
  function metrica(rotulo, valor, detalhe, icone) {
    return '<section class="card metric">' + ico(icone || 'check') +
      '<div class="muted">' + esc(rotulo) + '</div><div class="value">' +
      esc(valor) + '</div><div class="muted">' + esc(detalhe) + '</div></section>';
  }
  function statusHtml(texto, tipo) {
    return '<span class="status ' + esc(tipo || '') + '">' + esc(texto) + '</span>';
  }
  // Mercado Livre em 3 indicadores separados (nunca um unico
  // "conectado"): 1) sessao/cookie testada no Hub; 2) OAuth
  // autorizado (leitura oficial, conta administradora);
  // 3) integracao operacional: createLink gerou e o servidor
  // registrou/comprovou o link da conta nesta sessao do painel.
  // Cookie/etiqueta apenas salvos nao provam nenhum dos tres.
  function mlIndicadores() {
    var cred = estado.credenciais || {};
    var sessao = estado.mlSessaoStatus || null;
    var oauth = estado.oauthStatus || null;
    var produtos = (estado.produtos || []).concat(
      estado.geradorProduto ? [estado.geradorProduto] : []);
    var ml = produtos.filter(function (x) {
      return x && marketplaceProduto(x) === 'mercadolivre';
    });
    var duravel = cred.integracaoOperacionalMl || null;
    // OS-006 V2 (CTO 5): servidor informou o estado atual -> ele
    // prevalece; produto antigo em memoria nunca mostra
    // "Operacional" contra comprovacao invalidada/expirada.
    // Memoria da sessao so vale se o servidor nao informou nada.
    var operacionalOk = duravel
      ? duravel.comprovada === true
      : ml.some(function (x) {
        return x.titularidadeComprovada === true &&
          (!x.integracaoOperacionalMl ||
            x.integracaoOperacionalMl.titularidadeComprovada !== false);
        });
    var operacionalFalhou = !operacionalOk && ml.some(function (x) {
      return x.titularidadeComprovada === false;
    });
    var sessaoInd;
    if (sessao && sessao.sessaoAtiva === true) {
      sessaoInd = { rotulo: 'Sessão ativa', tom: 'ok',
        detalhe: 'Cookie válido no último teste do Hub. Não comprova etiqueta nem link da conta.' };
    } else if (sessao && sessao.estadoSessao === 'desconhecida') {
      sessaoInd = { rotulo: 'Indisponível', tom: 'pending',
        detalhe: 'Teste inconclusivo (rede/indisponível). Não prova cookie expirado; não recolete só por isso.' };
    } else if (sessao && sessao.sessaoAtiva === false) {
      sessaoInd = { rotulo: sessao.estadoSessao === 'ausente'
          ? 'Sem cookie' : sessao.estadoSessao === 'incompleta'
            ? 'Cookie incompleto' : 'Sessão expirada/recusada',
        tom: 'err',
        detalhe: sessao.mensagem || 'Atualize o cookie em Configurações.' };
    } else if (cred.mlCookie) {
      sessaoInd = { rotulo: 'Não testada', tom: 'pending',
        detalhe: 'Cookie salvo não é cookie válido: toque em Testar Mercado Livre.' };
    } else {
      sessaoInd = { rotulo: 'Sem cookie', tom: 'pending',
        detalhe: 'Nenhum cookie salvo nesta conta.' };
    }
    var oauthOk = Boolean(oauth && (oauth.autorizado || oauth.conectado));
    var oauthInd = !ehAdmin()
      ? { rotulo: 'Conta administradora', tom: 'pending',
          detalhe: 'OAuth é da conta administradora; sua conta usa etiqueta e cookie próprios.' }
      : oauthOk
        ? { rotulo: 'OAuth autorizado', tom: 'ok',
            detalhe: 'Leitura oficial autorizada. Não comprova sessão/cookie nem link da conta.' }
        : { rotulo: 'OAuth não autorizado', tom: 'pending',
            detalhe: 'Autorização oficial de leitura ainda não concedida.' };
    var operacionalInd = duravel && duravel.estado === 'indisponivel'
      ? { rotulo: 'Indisponível', tom: 'pending',
          detalhe: 'Não foi possível consultar a comprovação no servidor agora. O estado anterior não vale como prova; tente atualizar em instantes.' }
      : operacionalOk
      ? { rotulo: 'Operacional', tom: 'ok',
          detalhe: duravel && duravel.comprovada ? 'createLink comprovado no registro do servidor' + (duravel.comprovadoEm ? ' em ' + duravel.comprovadoEm.slice(0, 10) : '') + ' (sobrevive a recarregar). Preço e anúncio são reconfirmados antes de cada envio.' : 'createLink gerou e o servidor comprovou o link da conta nesta sessão. O código curto pode ser diferente do colado: vale identidade do anúncio exato + titularidade.' }
      : operacionalFalhou
        ? { rotulo: 'Não comprovada', tom: 'err',
            detalhe: 'Último link bloqueado: identidade exata/titularidade não comprovadas (código diferente do colado, por si só, não é falha). Sessão ativa e OAuth autorizado, sozinhos, não comprovam o link; não recolete o cookie se a sessão estiver ativa.' }
        : { rotulo: 'Não comprovada', tom: 'pending',
            detalhe: duravel && (duravel.motivo === 'credenciais_alteradas_recomprovar_garimpo' || duravel.motivo === 'evidencia_legada_sem_vinculo_recomprovar_garimpo') ? 'Credenciais alteradas desde a última comprovação: gere uma oferta pelo garimpo/busca pelo link para recomprovar automaticamente.' : duravel && duravel.motivo === 'comprovacao_expirada_recomprovar_garimpo' ? 'Comprovação expirada: gere uma oferta pelo garimpo/busca pelo link para recomprovar automaticamente.' : 'Só é comprovada quando o createLink gera e o servidor registra o link da conta (garimpo/busca pelo link).' };
    return { sessao: sessaoInd, oauth: oauthInd,
      operacional: operacionalInd, operacionalOk: operacionalOk,
      resumo: 'Sessão: ' + sessaoInd.rotulo.toLowerCase() +
        ' · OAuth: ' + (oauthOk ? 'autorizado' : 'não autorizado') +
        ' · Link da conta: ' +
        (operacionalOk ? 'comprovado' : 'não comprovado') };
  }
  function vazio(titulo, texto, acaoHtml) {
    return '<div class="empty"><h3>' + esc(titulo) + '</h3><p>' + esc(texto) +
      '</p>' + (acaoHtml || '') + '</div>';
  }
  function thumb(p, pequena) {
    var img = imagemProduto(p);
    return '<div class="thumb' + (pequena ? ' small' : '') + '">' +
      (img ? '<img src="' + esc(img) + '" alt="" loading="lazy" ' +
        'onerror="this.remove()">' : '<span aria-hidden="true">◇</span>') + '</div>';
  }
  function copiar(texto, mensagem) {
    function pronto() { toast(mensagem || 'Copiado.'); }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(texto).then(pronto)
        .catch(function () { aviso('Copiar', 'Não foi possível copiar automaticamente. Selecione o texto e copie manualmente.'); });
    }
    var area = document.createElement('textarea');
    area.value = texto;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    try { document.execCommand('copy'); pronto(); }
    catch (e) { aviso('Copiar', 'Não foi possível copiar automaticamente.'); }
    area.remove();
    return Promise.resolve();
  }
  function baixar(nome, conteudo, tipo) {
    var blob = new Blob([conteudo], { type: tipo || 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = nome;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }
  function escaparCsv(v) {
    return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
  }

  function escolhaModeloSalva() {
    var bruto = lerPreferencia('affiliatesyncModeloLoteEscolha', '');
    try { return bruto ? JSON.parse(bruto) : null; } catch (e) { return null; }
  }
  function aplicarEscolhaModelo(escolha) {
    estado.modeloInvalido = false;
    estado.modeloAviso = '';
    if (!escolha || escolha.tipo === 'padrao') {
      estado.escolhaModelo = { tipo: 'padrao' };
      return;
    }
    if (escolha.tipo === 'sem') {
      estado.escolhaModelo = { tipo: 'sem' };
      return;
    }
    var id = escolha.id || escolha.modeloId;
    estado.escolhaModelo = { tipo: 'especifico', modeloId: id };
    if (!estado.modelos.some(function (m) { return m.id === id; })) {
      estado.modeloInvalido = true;
      estado.modeloAviso = 'O modelo escolhido não existe mais. Escolha outro ' +
        'antes de aprovar — nada será substituído em silêncio.';
    }
  }
  function gruposReais() {
    var lista = [];
    var vistos = {};
    function adicionar(g, origem) {
      if (!g) return;
      var jid = g.jid || g.id;
      if (!jid || vistos[jid]) return;
      vistos[jid] = true;
      lista.push({
        jid: jid, nome: g.nome || g.name || g.subject || jid,
        participantes: g.participantes || g.size || null, origem: origem
      });
    }
    if (ehAdmin()) {
      estado.grupos.forEach(function (g) { adicionar(g, 'principal'); });
      if (estado.waStatus && estado.waStatus.grupoJid) {
        adicionar({ jid: estado.waStatus.grupoJid, nome: estado.waStatus.grupoNome }, 'principal');
      }
    } else if (estado.meuWa) {
      (estado.meuWa.grupos || []).forEach(function (g) { adicionar(g, 'meu'); });
    }
    return lista.sort(function (a, b) { return a.nome.localeCompare(b.nome); });
  }
  function limparEstadoOperacional() {
    estado.fila = [];
    estado.produtos = [];
    estado.produtosStatus = '';
    estado.produtosErro = '';
    estado.escolhidos = new Set();
    estado.mercado = 'todos';
    estado.categoria = 'todas';
    estado.ordenacao = 'relevancia';
    estado.termo = '';
    estado.linkBusca = '';
    estado.lojaBusca = '';
    estado.lojas = [];
    estado.filtrosAbertos = false;
    estado.cupomSelecionado = '';
    estado.modelos = [];
    estado.modelosErro = '';
    estado.escolhaModelo = null;
    estado.modeloInvalido = false;
    estado.modeloAviso = '';
    estado.previas = [];
    estado.revisaoChave = '';
    estado.revisaoErro = '';
    estado.revisando = false;
    estado.destino = null;
    estado.destinoAberto = false;
    estado.grupos = [];
    estado.gruposErro = '';
    estado.waStatus = null;
    estado.meuWa = null;
    estado.loteAtual = null;
    estado.log = [];
    estado.agendamentosServidor = [];
    estado.agendamentosErro = '';
    estado.credenciais = null;
    estado.comprovacaoMlSeq = (estado.comprovacaoMlSeq || 0) + 1;
    estado.shopeeStatus = null;
    estado.oauthStatus = null;
    estado.mlSessaoStatus = null;
    estado.linksServidor = []; estado.linksPagina = null;
    estado.bloqueioGlobal = null;
    estado.labResultado = null;
    estado.labStatus = '';
    estado.geradorProduto = null;
    estado.geradorStatus = '';
    estado.geradorLink = '';
    estado.geradorSeq = (estado.geradorSeq || 0) + 1;
    estado.contas = [];
    estado.expandidos = new Set();
    estado.ultimoResultadoLote = null;
    estado.filaPendentePersistencia = false;
    estado.filaErroPersistencia = '';
    estado.notificacoes = [];
    if (window.GarimpoEnviados) window.GarimpoEnviados.definirUsuario('');
    if (window.FilaUsuario && window.FilaUsuario.encerrarSessaoLocal) {
      window.FilaUsuario.encerrarSessaoLocal();
    }
    limpezasEstadoLocal.forEach(function (fn) { try { fn(); } catch (e) {} });
  }
  function carregarDadosLocaisUsuario() {
    var notificacoes = lerJson('affiliatesyncNotificacoesReaisV1', []);
    estado.notificacoes = Array.isArray(notificacoes) ? notificacoes : [];
    if (window.GarimpoEnviados) {
      window.GarimpoEnviados.definirUsuario(loginConta());
    }
    var filaLocal = lerJson('affiliatesyncFilaAprovadasV1', null);
    if (!Array.isArray(filaLocal)) {
      var donoLegado = '';
      try {
        donoLegado = localStorage.getItem('affiliatesyncFilaUsuarioV1') || '';
      } catch (e) {}
      if (donoLegado && donoLegado.toLowerCase() ===
          loginConta().toLowerCase()) {
        var legado = lerJsonBruto('affiliatesyncFilaAprovadasV1', []);
        filaLocal = Array.isArray(legado) ? legado : [];
        gravarJson('affiliatesyncFilaAprovadasV1', filaLocal);
      } else {
        filaLocal = [];
      }
    }
    salvarFilaLocal(filaLocal);
  }
  // OS-003: enviada confirmada no lote atual sai da fila ativa mesmo
  // quando o lote roda assincrono (sem depender do retorno do POST).
  // Pendente/erro/duvidosa permanecem; historico fica no servidor/log.
  function reconciliarEnviadasLote() {
    var itens = (estado.loteAtual && estado.loteAtual.itens) || [];
    var enviadas = itens.filter(function (i) { return i.status === 'enviada'; });
    if (!enviadas.length || !window.FilaUsuario) return 0;
    var rec = window.FilaUsuario.reconciliar(estado.fila, enviadas);
    if (!rec.removidas.length) return 0;
    estado.fila = rec.fila;
    salvarFilaLocal(rec.fila);
    if (window.GarimpoEnviados) {
      window.GarimpoEnviados.marcarEnviados(rec.removidas
        .map(function (i) { return itemProduto(i); }));
    }
    persistirFila();
    return rec.removidas.length;
  }
  var atualizandoIndicadores = false;
  async function atualizarIndicadores() {
    if (atualizandoIndicadores || estado.carregando || document.hidden) return;
    if (estado.pagina !== 'inicio' && estado.pagina !== 'estatisticas' &&
        estado.pagina !== 'lotes') return;
    atualizandoIndicadores = true;
    try {
      var r = await Promise.all([
        apiOpcional('/api/whatsapp-auto/status'),
        apiOpcional('/api/whatsapp-auto/lote-atual'),
        apiOpcional('/api/disparos/bloqueio-global')
      ]);
      if (r[0] && !r[0].__erro) estado.waStatus = r[0];
      if (r[1] && !r[1].__erro) estado.loteAtual = r[1];
      if (r[2] && !r[2].__erro) estado.bloqueioGlobal = Boolean(r[2].bloqueioGlobal);
      reconciliarEnviadasLote();
      render();
    } finally { atualizandoIndicadores = false; }
  }
  async function carregarTudo() {
    estado.carregando = true;
    estado.erroCarga = '';
    render();
    var contaResp = await apiOpcional('/api/contas/eu');
    if (contaResp.__erro) {
      estado.carregando = false;
      estado.erroCarga = contaResp.__erro.status === 401
        ? 'Sua sessão expirou. Faça login novamente.'
        : 'Não foi possível confirmar sua conta agora.';
      render();
      return;
    }
    var contaNova = contaResp.conta || contaResp;
    var loginNovo = String(contaNova.login || contaNova.id || '')
      .trim().toLowerCase();
    if (loginConta().toLowerCase() !== loginNovo) limparEstadoOperacional();
    estado.conta = contaNova;
    aplicarAparencia();
    carregarDadosLocaisUsuario();
    if (window.FilaUsuario) {
      Promise.resolve(window.FilaUsuario.iniciar({
        usuario: loginConta(),
        lerLocal: function () { return lerJson('affiliatesyncFilaAprovadasV1', []); },
        confirmarRecuperacaoLegado: function (legado) {
          return confirmar('Recuperar ofertas antigas?',
            'Foram encontradas ' + legado.length + ' oferta(s) antigas neste ' +
            'aparelho e a fila do servidor está vazia. Recuperar essas ' +
            'ofertas para a fila?', 'Recuperar');
        },
        aplicar: function (fila) {
          salvarFilaLocal(fila);
          if (!estado.carregando) render();
        }
      })).then(function (resultadoInicio) {
        if (resultadoInicio && resultadoInicio.ok === false) {
          var erroInicio = erroPersistenciaFila(resultadoInicio);
          estado.filaPendentePersistencia = true;
          estado.filaErroPersistencia = erroInicio.message;
          if (!estado.carregando) render();
        }
      }).catch(function () {});
    }
    // OS-003: carga progressiva. Dashboard abre apos os essenciais;
    // grupos/credenciais/links/contas chegam em segundo plano e
    // atualizam a tela sem bloquear a abertura (~20s relatados).
    var essenciais = await Promise.all([
      apiOpcional('/api/homologacao/status'),
      apiOpcional('/api/whatsapp-auto/status'),
      apiOpcional('/api/whatsapp-auto/lote-atual'),
      apiOpcional('/api/whatsapp-auto/log?limite=20'),
      apiOpcional('/api/meu-whatsapp'),
      apiOpcional('/api/modelos-mensagens'),
      apiOpcional('/api/disparos/bloqueio-global')
    ]);
    estado.homologacao = Boolean(essenciais[0] && !essenciais[0].__erro && essenciais[0].homologacao);
    estado.excecaoConexaoPermitida = Boolean(essenciais[0] && !essenciais[0].__erro && essenciais[0].excecaoConexaoPermitida);
    estado.excecaoTransportePermitida = Boolean(essenciais[0] && !essenciais[0].__erro && essenciais[0].excecaoTransportePermitida);
    estado.waStatus = essenciais[1] && !essenciais[1].__erro ? essenciais[1] : null;
    estado.loteAtual = essenciais[2] && !essenciais[2].__erro ? essenciais[2] : null;
    estado.log = essenciais[3] && !essenciais[3].__erro ? (essenciais[3].log || []) : [];
    estado.meuWa = essenciais[4] && !essenciais[4].__erro ? essenciais[4] : null;
    if (essenciais[5] && !essenciais[5].__erro) {
      estado.modelos = essenciais[5].modelos || [];
      estado.modelosErro = '';
    } else {
      estado.modelos = [];
      estado.modelosErro = 'Não foi possível carregar os modelos. ' +
        'Aprovação bloqueada até recarregar — nada será substituído em silêncio.';
      estado.modeloInvalido = true;
      estado.modeloAviso = estado.modelosErro;
    }
    estado.bloqueioGlobal = essenciais[6] && !essenciais[6].__erro
      ? Boolean(essenciais[6].bloqueioGlobal) : null;
    if (!estado.modelosErro) aplicarEscolhaModelo(escolhaModeloSalva());
    reconciliarEnviadasLote();
    estado.carregando = false;
    render();
    var secundarios = [
      apiOpcional('/api/whatsapp-auto/grupos'),
      apiOpcional('/api/minhas-credenciais'),
      apiOpcional('/api/shopee/status'),
      apiOpcional('/api/meus-links')
    ];
    if (ehAdmin()) {
      secundarios.push(apiOpcional('/api/mercadolivre/oauth/status'));
      secundarios.push(apiOpcional('/api/contas'));
    } else {
      secundarios.push(Promise.resolve(null));
      secundarios.push(Promise.resolve(null));
    }
    secundarios.push(apiOpcional('/api/agendamentos'));
    Promise.all(secundarios).then(function (r) {
      if (r[0] && !r[0].__erro) { estado.grupos = r[0].grupos || []; estado.gruposErro = ''; }
      else if (r[0] && r[0].__erro) estado.gruposErro = r[0].__erro.message;
      estado.credenciais = r[1] && !r[1].__erro ? (r[1].status || r[1]) : estado.credenciais;
      estado.shopeeStatus = r[2] && !r[2].__erro ? r[2] : estado.shopeeStatus;
      estado.linksServidor = r[3] && !r[3].__erro ? (r[3].links || []) : estado.linksServidor;
      estado.linksPagina = r[3] && !r[3].__erro ? { pagina: r[3].pagina || 1, total: r[3].total != null ? r[3].total : estado.linksServidor.length, totalPaginas: r[3].totalPaginas || 1, temProxima: !!r[3].temProxima, temAnterior: !!r[3].temAnterior } : estado.linksPagina;
      estado.oauthStatus = r[4] && !r[4].__erro ? r[4] : estado.oauthStatus;
      estado.contas = r[5] && !r[5].__erro ? (r[5].contas || []) : estado.contas;
      if (r[6] && !r[6].__erro) { estado.agendamentosServidor = r[6].agendamentos || []; estado.agendamentosErro = ''; }
      else if (r[6] && r[6].__erro) estado.agendamentosErro = r[6].__erro.message;
      if (!estado.carregando) render();
    }).catch(function () {});
  }
  // OS-006 V3 (CTO 2): apos garimpo/busca pelo link/recomprovacao/
  // troca de credenciais, o estado do SERVIDOR prevalece sobre a
  // memoria antiga do painel.
  async function atualizarComprovacaoMl() {
    // OS-006 V4 (CTO 2): falha na consulta nao mantem o verde
    // anterior: estado vira "Indisponivel". Resposta antiga apos
    // troca de conta (login ou sequencia mudaram) e descartada.
    var login = loginConta();
    var seq = (estado.comprovacaoMlSeq || 0) + 1;
    estado.comprovacaoMlSeq = seq;
    var r = await apiOpcional('/api/minhas-credenciais');
    if (seq !== estado.comprovacaoMlSeq || loginConta() !== login) {
      return estado.credenciais;
    }
    var status = r && !r.__erro ? (r.status || r) : null;
    if (status && status.integracaoOperacionalMl) {
      estado.credenciais = status;
    } else {
      estado.credenciais = Object.assign({}, estado.credenciais, {
        integracaoOperacionalMl: { comprovada: false,
          estado: 'indisponivel', motivo: 'consulta_servidor_falhou' }
      });
    }
    render();
    return estado.credenciais;
  }
  async function atualizarOperacao() {
    var r = await Promise.all([
      apiOpcional('/api/whatsapp-auto/status'),
      apiOpcional('/api/whatsapp-auto/grupos'),
      apiOpcional('/api/whatsapp-auto/lote-atual'),
      apiOpcional('/api/whatsapp-auto/log?limite=20'),
      apiOpcional('/api/meu-whatsapp'),
      apiOpcional('/api/agendamentos')
    ]);
    if (r[0] && !r[0].__erro) estado.waStatus = r[0];
    if (r[1] && !r[1].__erro) { estado.grupos = r[1].grupos || []; estado.gruposErro = ''; }
    else if (r[1] && r[1].__erro) estado.gruposErro = r[1].__erro.message;
    if (r[2] && !r[2].__erro) estado.loteAtual = r[2];
    if (r[3] && !r[3].__erro) estado.log = r[3].log || [];
    if (r[4] && !r[4].__erro) estado.meuWa = r[4];
    if (r[5] && !r[5].__erro) { estado.agendamentosServidor = r[5].agendamentos || []; estado.agendamentosErro = ''; }
    else if (r[5] && r[5].__erro) estado.agendamentosErro = r[5].__erro.message;
    reconciliarEnviadasLote();
    render();
  }
  function abrirNotificacoes() {
    var lista = estado.notificacoes;
    abrirModal('Notificações',
      lista.length ? '<div class="stack">' + lista.map(function (n) {
        return '<div class="line"><div><h3>' + esc(n.texto) + '</h3>' +
          '<p class="muted">' + esc(dataHora(n.em)) + '</p></div>' +
          (n.lida ? '' : statusHtml('Nova', 'pending')) + '</div>';
      }).join('') + '</div>'
        : vazio('Nenhuma notificação ainda',
          'Avisos reais do painel aparecem aqui.'),
      { acoes: '<button type="button" class="btn primary" data-action="fechar-modal">Fechar</button>' });
    estado.notificacoes.forEach(function (n) { n.lida = true; });
    gravarJson('affiliatesyncNotificacoesReaisV1', estado.notificacoes);
    gravarJson('affiliatesync_notificacoes_lidas', '1');
    setTimeout(render, 0);
  }
  function abrirPerfil() {
    abrirModal('Minha conta',
      '<div class="stack"><div class="line"><div><h3>' + esc(nomeConta()) +
      '</h3><p class="muted">@' + esc(loginConta()) + ' · ' +
      (ehAdmin() ? 'Administrador' : 'Operador') + '</p></div>' +
      statusHtml(estado.homologacao ? 'Homologação' : 'Operação',
        estado.homologacao ? 'pending' : 'ok') + '</div>' +
      '<p class="muted">Descontinhos da Babi · AffiliateSync</p></div>',
      { acoes: '<button type="button" class="btn secondary" data-action="perfil-config">Configurações</button>' +
        '<button type="button" class="btn danger-btn" data-action="sair">Sair</button>' });
  }
  document.addEventListener('click', function (e) {
    var irBtn = e.target.closest && e.target.closest('[data-go]');
    if (irBtn) { ir(irBtn.dataset.go); return; }
    var btn = e.target.closest && e.target.closest('[data-action]');
    if (!btn) return;
    var acao = btn.dataset.action;
    if (acao === 'fechar-modal') { fecharModal(); return; }
    if (acao === 'fechar-modal-fundo' && e.target === btn) { fecharModal(); return; }
    if (acao === 'notificacoes') { abrirNotificacoes(); return; }
    if (acao === 'perfil') { abrirPerfil(); return; }
    if (acao === 'perfil-config') { fecharModal(); ir('config'); return; }
    if (acao === 'sair') {
      limparEstadoOperacional();
      estado.conta = null;
      aplicarAparencia();
      fecharModal();
      window.location.href = '/logout';
      return;
    }
    if (acao === 'recarregar') { carregarTudo(); return; }
    if (acoes[acao]) {
      try {
        var resultado = acoes[acao](btn, e);
        if (resultado && resultado.catch) {
          resultado.catch(function (erro) {
            aviso('Não foi possível concluir', erro.message ||
              'Tente novamente em instantes.');
          });
        }
      } catch (erro) {
        aviso('Não foi possível concluir', erro.message ||
          'Tente novamente em instantes.');
      }
    }
  });
  document.addEventListener('change', function (e) {
    var campo = e.target.closest && e.target.closest('[data-change]');
    if (!campo) return;
    var fn = acoes['change:' + campo.dataset.change];
    if (fn) {
      try {
        var resultado = fn(campo, e);
        if (resultado && resultado.catch) {
          resultado.catch(function (erro) { aviso('Não foi possível concluir', erro.message); });
        }
      } catch (erro) {
        aviso('Não foi possível concluir', erro.message ||
          'Tente novamente em instantes.');
      }
    }
  });
  document.addEventListener('input', function (e) {
    var campo = e.target.closest && e.target.closest('[data-input]');
    if (!campo) return;
    var fn = acoes['input:' + campo.dataset.input];
    if (fn) fn(campo, e);
  });
  document.addEventListener('submit', function (e) {
    var form = e.target.closest && e.target.closest('[data-form]');
    if (!form) return;
    e.preventDefault();
    var fn = acoes['form:' + form.dataset.form];
    if (fn) {
      var resultado = fn(form, e);
      if (resultado && resultado.catch) {
        resultado.catch(function (erro) { aviso('Não foi possível concluir', erro.message); });
      }
    }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') fecharModal();
  });
  aplicarAparencia();
  window.AffiliateSyncApp = {
    estado: estado, esc: esc, ico: ico, api: api, apiOpcional: apiOpcional,
    render: render, ir: ir, toast: toast, notificar: notificar,
    abrirModal: abrirModal, fecharModal: fecharModal, confirmar: confirmar,
    aviso: aviso, cabecalhoPagina: cabecalhoPagina, abas: abas,
    metrica: metrica, statusHtml: statusHtml, mlIndicadores: mlIndicadores,
    vazio: vazio, thumb: thumb,
    copiar: copiar, baixar: baixar, escaparCsv: escaparCsv,
    lerJson: lerJson, gravarJson: gravarJson, chaveUsuario: chaveUsuario,
    limparEstadoOperacional: limparEstadoOperacional, moedaCentavos: moedaCentavos,
    precoInfo: precoInfo, tituloProduto: tituloProduto,
    linkProduto: linkProduto, imagemProduto: imagemProduto,
    marketplaceProduto: marketplaceProduto, nomeMarketplace: nomeMarketplace,
    itemProduto: itemProduto, chaveItem: chaveItem, aprovada: aprovada,
    precisaNovaAprovacao: precisaNovaAprovacao, dataHora: dataHora,
    dataCurta: dataCurta, ehAdmin: ehAdmin, loginConta: loginConta,
    nomeConta: nomeConta, lerPreferencia: lerPreferencia,
    gravarPreferencia: gravarPreferencia, aplicarAparencia: aplicarAparencia,
    definirAparencia: definirAparencia,
    persistirFila: persistirFila, salvarFilaAgora: salvarFilaAgora,
    salvarFilaLocal: salvarFilaLocal, invalidarRevisao: invalidarRevisao,
    aplicarEscolhaModelo: aplicarEscolhaModelo, gruposReais: gruposReais,
    carregarTudo: carregarTudo, atualizarOperacao: atualizarOperacao,
    atualizarComprovacaoMl: atualizarComprovacaoMl,
    atualizarIndicadores: atualizarIndicadores,
    registrarPagina: registrarPagina, registrarAcoes: registrarAcoes
  };
  window.addEventListener('hashchange', aplicarHash);
  aplicarHash();
  window.addEventListener('DOMContentLoaded', carregarTudo);
  if (typeof setInterval === 'function') {
    var timerIndicadores = setInterval(atualizarIndicadores, 10000);
    if (timerIndicadores && timerIndicadores.unref) timerIndicadores.unref();
  }
})();
