'use strict';
/* OS-001D complementacao: interface PRINCIPAL do prototipo aprovado
   (ZIP AffiliateSync_Prototipo_Aprovado 00c6895). A casca antiga foi
   abandonada: sidebar com secoes, cabecalho compacto, navegacao
   inferior no celular, Dashboard com hero/metricas reais, Garimpo com
   abas Descobrir/Na fila (Ofertas integradas), Lotes com destino
   recolhivel de um unico grupo e revisao da mensagem final, temas
   Neon original/Preto/Claro, fontes Original/Inter/Roboto e tamanho.
   Funcionalidades, preco, aprovacao e disparo continuam os reais. */
(function () {
  var TEMAS = [
    ['neon', 'Neon original', '#111321', '#191c31', '#7952e7'],
    ['black', 'Preto', '#101014', '#17171c', '#6550c6'],
    ['white', 'Claro', '#ffffff', '#f0eff7', '#7048d5']
  ];
  var FONTES = [['original', 'Original'], ['inter', 'Inter'], ['roboto', 'Roboto']];
  var TAMANHOS = [['normal', 'Normal'], ['grande', 'Grande']];
  var PAGINAS = {
    dashboard: 'Dashboard', garimpo: 'Garimpo', ofertas: 'Garimpo › Ofertas salvas',
    lotes: 'Lotes', cupons: 'Cupons', links: 'Meus links',
    estatisticas: 'Estatísticas', config: 'Configurações',
    configuracoes: 'Configurações', laboratorio: 'Laboratório de Testes'
  };
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function migrar(chave, mapa, padrao) {
    var v = localStorage.getItem(chave);
    if (mapa[v]) { localStorage.setItem(chave, mapa[v]); return mapa[v]; }
    return v || padrao;
  }
  function aplicarAparencia() {
    var tema = migrar('affiliatesyncTema', { claro: 'white', grafite: 'black' }, 'neon');
    var fonte = migrar('affiliatesyncTipografia',
      { moderna: 'original', arredondada: 'inter', classica: 'roboto' }, 'original');
    var tamanho = localStorage.getItem('affiliatesyncTamanhoFonte') || 'normal';
    document.documentElement.setAttribute('data-theme', tema);
    document.documentElement.setAttribute('data-font', fonte);
    document.documentElement.setAttribute('data-font-size', tamanho);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content',
      tema === 'white' ? '#f6f7fb' : tema === 'black' ? '#0b0b0e' : '#0f1120');
  }
  aplicarAparencia();
  function avisar(texto) {
    if (typeof window.avisoCaixinha === 'function') window.avisoCaixinha(texto);
    else console.log(texto);
  }
  function chamar(rota, metodo, corpo) {
    return fetch(rota, {
      method: metodo, headers: { 'Content-Type': 'application/json' },
      body: corpo ? JSON.stringify(corpo) : undefined
    }).then(function (r) { return r.json().then(function (j) { return { r: r, j: j }; }); })
      .then(function (x) {
        if (!x.r.ok || !x.j.ok) throw new Error(x.j.erro || 'Operacao recusada.');
        return x.j;
      });
  }

  /* ---------- Casca: sidebar, cabecalho, navegacao inferior ---------- */
  var ICONES = { dashboard: '⌂', garimpo: '⌕', lotes: '▤', cupons: '▱',
    links: '↗', estatisticas: '▥', configuracoes: '⚙', laboratorio: '⚗' };
  function montarSidebar() {
    var sidebar = document.querySelector('.sidebar');
    if (!sidebar) return;
    sidebar.dataset.os001d = '1';
    var brand = sidebar.querySelector('.brand');
    if (brand && !brand.querySelector('.os001d-logo')) {
      brand.innerHTML = '<img class="os001d-logo" src="/icons/logo-vemdescontinhoai.png" ' +
        'alt="Logo Descontinhos da Babi"><div class="brand-text">' +
        '<strong>Descontinhos<br>da Babi</strong><small>Tecnologia AffiliateSync</small></div>';
    }
    var menu = sidebar.querySelector('.nav-menu');
    if (menu) {
      var ordem = [
        ['Operação', ['dashboard', 'garimpo', 'lotes']],
        ['Gestão', ['cupons', 'links', 'estatisticas']],
        ['Sistema', ['configuracoes', 'laboratorio']]
      ];
      var itens = {};
      menu.querySelectorAll('.nav-item[data-page]').forEach(function (li) {
        itens[li.dataset.page] = li;
        var icone = li.querySelector('.nav-icon');
        if (icone && ICONES[li.dataset.page] &&
            icone.textContent !== ICONES[li.dataset.page]) {
          icone.textContent = ICONES[li.dataset.page];
        }
        var rotulo = li.querySelector('.nav-label');
        var nomePagina = { links: 'Meus links', laboratorio: 'Laboratório de Testes' }[li.dataset.page];
        if (rotulo && nomePagina && rotulo.textContent !== nomePagina) {
          rotulo.textContent = nomePagina;
        }
      });
      ['ofertas', 'contatos', 'templates', 'webhooks'].forEach(function (p) {
        if (itens[p] && itens[p].style.display !== 'none') itens[p].style.display = 'none';
      });
      // Ordem/visibilidade sincronizadas sem reordenar a cada mutacao:
      // so mexe no DOM se a sequencia atual divergir da desejada.
      var desejados = [];
      ordem.forEach(function (secao) {
        var rotuloSecao = Array.prototype.find.call(
          menu.querySelectorAll('.os001d-section-label'),
          function (li) { return li.textContent === secao[0]; });
        if (!rotuloSecao) {
          rotuloSecao = document.createElement('li');
          rotuloSecao.className = 'os001d-section-label';
          rotuloSecao.textContent = secao[0];
        }
        desejados.push(rotuloSecao);
        secao[1].forEach(function (p) { if (itens[p]) desejados.push(itens[p]); });
      });
      ['ofertas', 'contatos', 'templates', 'webhooks'].forEach(function (p) {
        if (itens[p]) desejados.push(itens[p]);
      });
      var atuais = Array.prototype.slice.call(menu.children);
      var mesmaOrdem = atuais.length === desejados.length &&
        atuais.every(function (el, i) { return el === desejados[i]; });
      if (!mesmaOrdem) desejados.forEach(function (el) { menu.appendChild(el); });
    }
    var footer = sidebar.querySelector('.sidebar-footer');
    if (footer && !footer.querySelector('.os001d-side-bottom')) {
      var status = document.getElementById('statusText');
      var baixo = document.createElement('div');
      baixo.className = 'os001d-side-bottom';
      baixo.innerHTML = '<img src="/logo-affiliatesync.png" alt="Logo AffiliateSync">' +
        '<div><strong>AffiliateSync</strong><small id="os001dStatusSistema">' +
        esc(status ? status.textContent : '') + '</small></div>';
      footer.appendChild(baixo);
    }
  }
  function paginaAtual() { return window.__paginaAtual || 'dashboard'; }
  function montarTopbar() {
    var main = document.querySelector('.main-content');
    if (!main) return;
    var topo = document.getElementById('os001dTopbar');
    if (!topo) {
      topo = document.createElement('header');
      topo.className = 'os001d-topbar';
      topo.id = 'os001dTopbar';
      topo.innerHTML =
        '<div class="os001d-crumb"><span>AffiliateSync</span><span>›</span>' +
        '<b id="os001dCrumbPagina">Dashboard</b></div>' +
        '<div class="os001d-mobile-brand"><img src="/icons/logo-vemdescontinhoai.png" alt="">' +
        '<div><strong>Descontinhos da Babi</strong><small>AffiliateSync</small></div></div>' +
        '<div class="os001d-head-right" id="os001dHeadRight"></div>';
      main.insertBefore(topo, main.firstChild);
    } else if (topo.parentNode !== main || main.firstChild !== topo) {
      main.insertBefore(topo, main.firstChild);
    }
    var crumb = document.getElementById('os001dCrumbPagina');
    var nomeCrumb = PAGINAS[paginaAtual()] || paginaAtual();
    if (crumb && crumb.textContent !== nomeCrumb) crumb.textContent = nomeCrumb;
    var direita = document.getElementById('os001dHeadRight');
    var selo = document.getElementById('homologacaoSelo');
    if (direita && selo && selo.parentNode !== direita) {
      selo.className = 'os001d-selo';
      direita.insertBefore(selo, direita.firstChild);
    }
    var topoDireita = document.getElementById('topoDireita');
    if (direita && topoDireita && topoDireita.parentNode !== direita) {
      direita.appendChild(topoDireita);
    }
    // Garimpo continua ativo quando Ofertas salvas esta aberta.
    document.querySelectorAll('.sidebar .nav-item[data-page]').forEach(function (li) {
      if (li.dataset.page === 'garimpo') {
        li.classList.toggle('active',
          paginaAtual() === 'garimpo' || paginaAtual() === 'ofertas');
      }
    });
  }
  function montarNavCelular() {
    var nav = document.getElementById('navCelular');
    if (!nav) return;
    nav.dataset.os001d = '1';
    var rotulos = { dashboard: '⌂<span>Início</span>', garimpo: '⌕<span>Garimpo</span>',
      lotes: '▤<span>Lotes</span>' };
    nav.querySelectorAll('button[data-pagina]').forEach(function (b) {
      if (b.dataset.pagina === 'ofertas') {
        b.dataset.pagina = 'lotes';
        b.onclick = function () {
          var m = document.getElementById('navCelularMenu');
          if (m) m.style.display = 'none';
          if (typeof window.mudarAba === 'function') window.mudarAba('lotes');
        };
      }
      if (rotulos[b.dataset.pagina] && b.parentNode === nav &&
          b.innerHTML !== rotulos[b.dataset.pagina]) {
        b.innerHTML = rotulos[b.dataset.pagina];
      }
    });
    var mais = document.getElementById('navCelularMais');
    if (mais && mais.innerHTML !== '⋯<span>Mais</span>') mais.innerHTML = '⋯<span>Mais</span>';
    var menu = document.getElementById('navCelularMenu');
    if (menu) {
      menu.querySelectorAll(
        'button[data-pagina="lotes"],button[data-pagina="ofertas"],' +
        'button[data-pagina="contatos"],button[data-pagina="templates"],' +
        'button[data-pagina="webhooks"]').forEach(function (b) { b.remove(); });
      var nomes = { cupons: '▱ Cupons', links: '↗ Meus links',
        estatisticas: '▥ Estatísticas', configuracoes: '⚙ Configurações',
        laboratorio: '⚗ Laboratório de Testes' };
      var ordemMenu = ['cupons', 'links', 'estatisticas', 'configuracoes', 'laboratorio'];
      var botoes = {};
      menu.querySelectorAll('button[data-pagina]').forEach(function (b) {
        botoes[b.dataset.pagina] = b;
        if (nomes[b.dataset.pagina] && b.textContent !== nomes[b.dataset.pagina]) {
          b.textContent = nomes[b.dataset.pagina];
        }
      });
      var desejadosMenu = ordemMenu.map(function (p) { return botoes[p]; }).filter(Boolean);
      var atuaisMenu = Array.prototype.slice.call(menu.children);
      var mesmaOrdemMenu = atuaisMenu.length === desejadosMenu.length &&
        atuaisMenu.every(function (el, i) { return el === desejadosMenu[i]; });
      if (!mesmaOrdemMenu) desejadosMenu.forEach(function (el) { menu.appendChild(el); });
    }
  }

  /* ---------- Dashboard: hero e metricas reais ---------- */
  function montarDashboard() {
    if (paginaAtual() !== 'dashboard') return;
    var main = document.querySelector('.main-content');
    if (!main || document.getElementById('os001dHero')) return;
    var fila = [];
    try { fila = typeof window.filaAprovadasLer === 'function' ? window.filaAprovadasLer() : []; }
    catch (e) { fila = []; }
    var aprovadas = fila.filter(function (i) { return i && i.aprovacaoId; }).length;
    var enviadas = fila.filter(function (i) { return i && i.estado === 'enviada'; }).length;
    var revisar = fila.filter(function (i) {
      return i && i.estado !== 'enviada' && !i.aprovacaoId;
    }).length;
    var caixa = document.createElement('div');
    caixa.id = 'os001dHero';
    caixa.innerHTML =
      '<div class="os001d-hero"><div><h2>Seu próximo lote começa aqui.</h2>' +
      '<p>Garimpe, revise e envie ofertas com controle de cada etapa.</p>' +
      '<div class="os001d-row">' +
      '<button type="button" class="btn-oficial-grande" id="os001dHeroGarimpo">⌕ Garimpar ofertas</button>' +
      '<button type="button" class="btn-oficial-sec" id="os001dHeroLotes">Abrir Lotes</button>' +
      '<button type="button" class="btn-oficial-sec" id="os001dHeroNova">＋ Nova oferta</button>' +
      '</div></div><img src="/logo-affiliatesync.png" alt="Logo original AffiliateSync"></div>' +
      '<div class="os001d-metrics">' +
      [['Na fila', fila.length, 'Ofertas preparadas'], ['Aprovadas', aprovadas, 'Prontas para revisar destino'],
       ['Enviadas', enviadas, 'Confirmadas na fila'], ['A revisar', revisar, 'Aguardam aprovação']]
        .map(function (m) {
          return '<div class="os001d-metric"><div class="os001d-muted">' + m[0] +
            '</div><div class="os001d-value">' + m[1] +
            '</div><div class="os001d-muted">' + m[2] + '</div></div>';
        }).join('') + '</div>';
    var topo = document.getElementById('os001dTopbar');
    if (topo && topo.nextSibling) main.insertBefore(caixa, topo.nextSibling);
    else main.appendChild(caixa);
    caixa.querySelector('#os001dHeroGarimpo').onclick = function () { window.mudarAba('garimpo'); };
    caixa.querySelector('#os001dHeroLotes').onclick = function () { window.mudarAba('lotes'); };
    caixa.querySelector('#os001dHeroNova').onclick = function () {
      if (typeof window.abrirGerador === 'function') window.abrirGerador();
    };
  }

  /* ---------- Garimpo integrado a Ofertas (abas) ---------- */
  function montarAbasGarimpo() {
    var pagina = paginaAtual();
    if (pagina !== 'garimpo' && pagina !== 'ofertas') return;
    var main = document.querySelector('.main-content');
    if (!main || document.getElementById('os001dAbasGarimpo')) return;
    var abas = document.createElement('div');
    abas.className = 'os001d-tabs';
    abas.id = 'os001dAbasGarimpo';
    abas.innerHTML =
      '<button type="button" data-aba="garimpo"' + (pagina === 'garimpo' ? ' class="active"' : '') +
      '>Descobrir</button>' +
      '<button type="button" data-aba="ofertas"' + (pagina === 'ofertas' ? ' class="active"' : '') +
      '>Na fila · Ofertas salvas</button>' +
      '<button type="button" data-aba="gerador">＋ Colar link (Gerador)</button>';
    var topo = document.getElementById('os001dTopbar');
    if (topo && topo.nextSibling) main.insertBefore(abas, topo.nextSibling);
    else main.appendChild(abas);
    abas.querySelectorAll('button').forEach(function (b) {
      b.onclick = function () {
        if (b.dataset.aba === 'gerador') {
          if (typeof window.abrirGerador === 'function') window.abrirGerador();
        } else if (b.dataset.aba !== paginaAtual()) {
          window.mudarAba(b.dataset.aba);
        }
      };
    });
  }

  /* ---------- Modelos de Mensagens ---------- */
  var modelosCache = null;
  function buscarModelos() {
    return chamar('/api/modelos-mensagens', 'GET').then(function (j) {
      modelosCache = j.modelos || [];
      return modelosCache;
    });
  }
  function previewTexto(m) {
    var partes = [];
    if (m.cabecalho) partes.push(m.cabecalho);
    partes.push('*Produto de exemplo*');
    partes.push('~De R$ 145,00~');
    partes.push('Por *R$ 67,60* (53% OFF)');
    partes.push('https://meli.la/exemplo');
    if (m.rodape) partes.push(m.rodape);
    if (m.urgencia) partes.push('_' + m.urgencia + '_');
    if (m.conviteAtivo && (m.conviteTexto || (m.conviteLinks || []).length)) {
      partes.push([m.conviteTexto].concat(m.conviteLinks || []).filter(Boolean).join('\n'));
    }
    return partes.join('\n\n');
  }
  function lerFormulario(raiz) {
    function valor(id) { var e = raiz.querySelector('#' + id); return e ? e.value.trim() : ''; }
    return {
      nome: valor('os001dNome'), cabecalho: valor('os001dCabecalho'),
      rodape: valor('os001dRodape'), urgencia: valor('os001dUrgencia'),
      conviteAtivo: Boolean(raiz.querySelector('#os001dConviteAtivo') &&
        raiz.querySelector('#os001dConviteAtivo').checked),
      conviteTexto: valor('os001dConviteTexto'),
      conviteLinks: valor('os001dConviteLinks').split('\n')
        .map(function (l) { return l.trim(); }).filter(Boolean),
      padrao: Boolean(raiz.querySelector('#os001dPadrao') &&
        raiz.querySelector('#os001dPadrao').checked)
    };
  }
  function preencher(raiz, m) {
    function por(id, v) { var e = raiz.querySelector('#' + id); if (e) e.value = v || ''; }
    por('os001dNome', m.nome); por('os001dCabecalho', m.cabecalho);
    por('os001dRodape', m.rodape);
    por('os001dUrgencia', m.urgencia == null
      ? 'Esta oferta pode acabar a qualquer momento!' : m.urgencia);
    por('os001dConviteTexto', m.conviteTexto);
    por('os001dConviteLinks', (m.conviteLinks || []).join('\n'));
    raiz.querySelector('#os001dConviteAtivo').checked = m.conviteAtivo === true;
    raiz.querySelector('#os001dPadrao').checked = m.padrao === true;
    raiz.dataset.editando = m.id || '';
    raiz.dataset.versaoEditando = m.id ? String(Number(m.versao || 1)) : '';
    raiz.dataset.padraoEditando = m.id ? String(m.padrao === true) : '';
    atualizarPreview(raiz);
  }
  function atualizarPreview(raiz) {
    var alvo = raiz.querySelector('#os001dPreview');
    if (alvo) alvo.textContent = previewTexto(lerFormulario(raiz));
  }
  function opcoesHtml(lista, atual) {
    return lista.map(function (item) {
      return '<option value="' + esc(item[0]) + '"' +
        (item[0] === atual ? ' selected' : '') + '>' + esc(item[1]) + '</option>';
    }).join('');
  }
  function montarConfiguracoes(pagina) {
    if (pagina.querySelector('#os001dModelos')) return;
    var temaAtual = document.documentElement.getAttribute('data-theme') || 'neon';
    var secao = document.createElement('section');
    secao.className = 'os001d-secao';
    secao.id = 'os001dModelos';
    secao.innerHTML =
      '<h2>Aparência</h2><p>Tema, fonte e tamanho deste aparelho.</p>' +
      '<div class="os001d-theme-grid">' + TEMAS.map(function (t) {
        return '<button type="button" class="os001d-theme-card' +
          (t[0] === temaAtual ? ' active' : '') + '" data-tema="' + t[0] + '">' +
          '<span class="os001d-theme-sample" style="background:' + t[3] + '">' +
          '<span style="background:' + t[2] + '"></span>' +
          '<span class="mock"><span style="background:' + t[4] + '"></span>' +
          '<span style="background:' + t[2] + '"></span>' +
          '<span style="background:' + t[2] + '"></span></span></span>' +
          '<span><strong>' + t[1] + '</strong></span></button>';
      }).join('') + '</div>' +
      '<div class="os001d-grade" style="margin-top:14px">' +
      '<label class="os001d-campo">Fonte<select id="os001dFonte">' +
      opcoesHtml(FONTES, document.documentElement.getAttribute('data-font') || 'original') +
      '</select></label>' +
      '<label class="os001d-campo">Tamanho da fonte<select id="os001dTamanho">' +
      opcoesHtml(TAMANHOS, document.documentElement.getAttribute('data-font-size') || 'normal') +
      '</select></label></div>' +
      '<h2 style="margin-top:22px">Modelos de Mensagens</h2>' +
      '<p>Cabeçalho, rodapé, urgência e convite são seus. Preço, desconto, cupom e ' +
      'link de afiliado continuam vindo do motor central e entram na aprovação. ' +
      'O convite aparece depois da urgência e só aceita links de grupos e redes ' +
      'sociais autorizados.</p>' +
      '<div class="os001d-lista" id="os001dLista">Carregando modelos...</div>' +
      '<div class="os001d-grade">' +
      '<label class="os001d-campo">Nome do modelo<input id="os001dNome" maxlength="60"></label>' +
      '<label class="os001d-campo">Cabeçalho<textarea id="os001dCabecalho" rows="2" maxlength="280"></textarea></label>' +
      '<label class="os001d-campo">Rodapé<textarea id="os001dRodape" rows="2" maxlength="280"></textarea></label>' +
      '<label class="os001d-campo">Mensagem de urgência<input id="os001dUrgencia" maxlength="140" ' +
      'value="Esta oferta pode acabar a qualquer momento!"></label>' +
      '<label class="os001d-campo">Convite (grupos e redes sociais)<textarea id="os001dConviteTexto" rows="2" maxlength="280"></textarea></label>' +
      '<label class="os001d-campo">Links do convite (um por linha, até 3, só destinos autorizados)' +
      '<textarea id="os001dConviteLinks" rows="2" placeholder="https://chat.whatsapp.com/..."></textarea></label>' +
      '<label class="os001d-campo"><span><input type="checkbox" id="os001dConviteAtivo"> Mostrar convite</span></label>' +
      '<label class="os001d-campo"><span><input type="checkbox" id="os001dPadrao"> Modelo padrão</span></label>' +
      '<div class="os001d-campo">Pré-visualização<div class="os001d-preview" id="os001dPreview"></div></div>' +
      '</div>' +
      '<div class="os001d-acoes">' +
      '<button type="button" class="primario" id="os001dSalvar">Salvar modelo</button>' +
      '<button type="button" id="os001dNovo">Novo modelo</button></div>';
    pagina.appendChild(secao);
    secao.querySelectorAll('.os001d-theme-card').forEach(function (card) {
      card.addEventListener('click', function () {
        localStorage.setItem('affiliatesyncTema', card.dataset.tema);
        aplicarAparencia();
        secao.querySelectorAll('.os001d-theme-card').forEach(function (c) {
          c.classList.toggle('active', c === card);
        });
      });
    });
    secao.querySelector('#os001dFonte').addEventListener('change', function (e) {
      localStorage.setItem('affiliatesyncTipografia', e.target.value); aplicarAparencia();
    });
    secao.querySelector('#os001dTamanho').addEventListener('change', function (e) {
      localStorage.setItem('affiliatesyncTamanhoFonte', e.target.value); aplicarAparencia();
    });
    secao.addEventListener('input', function () { atualizarPreview(secao); });
    secao.querySelector('#os001dNovo').addEventListener('click', function () {
      preencher(secao, { nome: '', urgencia: 'Esta oferta pode acabar a qualquer momento!' });
    });
    secao.querySelector('#os001dSalvar').addEventListener('click', function () {
      var dados = lerFormulario(secao);
      var id = secao.dataset.editando;
      if (id) {
        dados.versaoEsperada = Number(secao.dataset.versaoEditando || 0);
        dados.padraoEsperado = secao.dataset.padraoEditando === 'true';
      }
      chamar(id ? '/api/modelos-mensagens/' + encodeURIComponent(id) : '/api/modelos-mensagens',
        id ? 'PUT' : 'POST', dados)
        .then(function (j) {
          avisar('Modelo salvo. Ofertas já aprovadas não mudam.');
          if (j.modelo) preencher(secao, j.modelo);
          return recarregarLista(secao);
        })
        .catch(function (e) {
          avisar(e.message);
          recarregarLista(secao);
        });
    });
    atualizarPreview(secao);
    recarregarLista(secao);
  }
  function recarregarLista(secao) {
    return buscarModelos().then(function (modelos) {
      var lista = secao.querySelector('#os001dLista');
      if (!modelos.length) {
        lista.innerHTML = '<div class="os001d-item">Nenhum modelo ainda. Crie o primeiro abaixo.</div>';
        return;
      }
      lista.innerHTML = modelos.map(function (m) {
        return '<div class="os001d-item"><strong>' + esc(m.nome) + '</strong>' +
          (m.padrao ? '<span>Padrão</span>' : '') + '<span>v' + esc(m.versao) + '</span>' +
          '<span>' +
          '<button type="button" data-acao="editar" data-id="' + esc(m.id) + '">Editar</button> ' +
          '<button type="button" data-acao="duplicar" data-id="' + esc(m.id) + '">Duplicar</button> ' +
          '<button type="button" data-acao="padrao" data-id="' + esc(m.id) + '">Padrão</button> ' +
          '<button type="button" data-acao="excluir" data-id="' + esc(m.id) + '">Excluir</button>' +
          '</span></div>';
      }).join('');
      lista.querySelectorAll('button').forEach(function (botao) {
        botao.addEventListener('click', function () {
          var id = botao.dataset.id;
          if (botao.dataset.acao === 'editar') {
            var m = (modelosCache || []).find(function (x) { return x.id === id; });
            if (m) preencher(secao, m);
            return;
          }
          var rota = '/api/modelos-mensagens/' + encodeURIComponent(id) +
            (botao.dataset.acao === 'duplicar' ? '/duplicar' :
              botao.dataset.acao === 'padrao' ? '/padrao' : '');
          var metodo = botao.dataset.acao === 'excluir' ? 'DELETE' : 'POST';
          chamar(rota, metodo).then(function () { return recarregarLista(secao); })
            .catch(function (e) { avisar(e.message); });
        });
      });
    }).catch(function (e) {
      var lista = secao.querySelector('#os001dLista');
      if (lista) lista.innerHTML = '<div class="os001d-item">' + esc(e.message) + '</div>';
    });
  }

  /* ---------- Lotes: modelo, revisao final, destino recolhivel ---------- */
  function escolhaSalva() {
    try { return JSON.parse(localStorage.getItem('affiliatesyncModeloLoteEscolha') || 'null'); }
    catch (e) { return null; }
  }
  function aplicarEscolha(escolha, modelos) {
    // Tres escolhas explicitas e distintas ate o servidor: padrao da
    // conta (resolvido no servidor), modelo especifico e sem modelo.
    // Padrao nunca vira id especifico no cliente; sem modelo nunca cai
    // no padrao; modelo especifico que sumiu bloqueia.
    if (!escolha || escolha.tipo === 'padrao') {
      window.__os001dModeloEscolhido = { escolhaModelo: { tipo: 'padrao' } };
      window.__os001dModeloInvalido = false;
      window.__os001dModeloAviso = '';
      return;
    }
    if (escolha.tipo === 'sem') {
      window.__os001dModeloEscolhido = { escolhaModelo: { tipo: 'sem' } };
      window.__os001dModeloInvalido = false;
      window.__os001dModeloAviso = '';
      return;
    }
    var modelo = (modelos || []).find(function (m) { return m.id === escolha.id; });
    window.__os001dModeloEscolhido =
      { escolhaModelo: { tipo: 'especifico', modeloId: escolha.id } };
    window.__os001dModeloInvalido = !modelo;
    window.__os001dModeloAviso = modelo ? '' :
      'O modelo escolhido não existe mais. Escolha outro antes de aprovar — nada será substituído em silêncio.';
  }
  function montarSeletorLote() {
    var controles = document.querySelector('.fila-controles');
    if (!controles || document.querySelector('#os001dModeloLote')) return;
    var caixa = document.createElement('div');
    caixa.className = 'os001d-modelo-lote';
    caixa.id = 'os001dModeloLote';
    caixa.innerHTML = '<label for="os001dModeloSelect"><strong>Modelo da mensagem</strong></label>' +
      '<select id="os001dModeloSelect"><option value="padrao">Padrão da conta</option>' +
      '<option value="sem">Sem modelo (formato padrão)</option></select>' +
      '<button type="button" class="btn-oficial-sec" id="os001dVerFinal">' +
      'Ver mensagem final completa</button>' +
      '<span id="os001dModeloAviso" role="alert"></span>' +
      '<div id="os001dRevisaoFinal" style="flex-basis:100%"></div>';
    controles.parentNode.insertBefore(caixa, controles);
    var select = caixa.querySelector('#os001dModeloSelect');
    select.addEventListener('change', function () {
      var escolha;
      if (select.value === 'padrao' || select.value === 'sem') {
        escolha = { tipo: select.value };
      } else {
        var m = (modelosCache || []).find(function (x) { return x.id === select.value; });
        escolha = { tipo: 'modelo', id: select.value, versao: m ? Number(m.versao || 1) : null };
      }
      localStorage.setItem('affiliatesyncModeloLoteEscolha', JSON.stringify(escolha));
      window.__os001dRevisaoVista = null;
      window.__os001dPreviasSelecionadas = [];
      aplicarEscolha(escolha, modelosCache || []);
      mostrarAvisoModelo(caixa);
    });
    caixa.querySelector('#os001dVerFinal').addEventListener('click', function () {
      revisarMensagemFinal(caixa);
    });
    buscarModelos().then(function (modelos) {
      modelos.forEach(function (m) {
        var op = document.createElement('option');
        op.value = m.id;
        op.textContent = m.nome + ' (v' + m.versao + ')' + (m.padrao ? ' — padrão' : '');
        select.appendChild(op);
      });
      var escolha = escolhaSalva();
      if (escolha && escolha.tipo === 'modelo') select.value = escolha.id;
      else if (escolha && escolha.tipo === 'sem') select.value = 'sem';
      else select.value = 'padrao';
      if (escolha && escolha.tipo === 'modelo' && select.value !== escolha.id) {
        var op = document.createElement('option');
        op.value = escolha.id;
        op.textContent = 'Modelo escolhido não existe mais — escolha outro';
        select.appendChild(op);
        select.value = escolha.id;
      }
      aplicarEscolha(escolha, modelos);
      mostrarAvisoModelo(caixa);
    }).catch(function () {
      // Sem fallback silencioso: falha de carregamento bloqueia aprovar.
      window.__os001dModeloEscolhido = null;
      window.__os001dModeloInvalido = true;
      window.__os001dModeloAviso =
        'Não foi possível carregar os modelos. Aprovação bloqueada até recarregar — nada será substituído em silêncio.';
      mostrarAvisoModelo(caixa);
    });
  }
  function mostrarAvisoModelo(caixa) {
    var aviso = caixa.querySelector('#os001dModeloAviso');
    if (aviso) {
      var textoAviso = window.__os001dModeloInvalido
        ? (window.__os001dModeloAviso ||
          'O modelo escolhido não existe mais. Escolha outro antes de aprovar — nada será substituído em silêncio.')
        : '';
      if (aviso.textContent !== textoAviso) aviso.textContent = textoAviso;
    }
  }
  function ofertasSelecionadas() {
    var fila = window.garimpoFila || [];
    return fila.filter(function (it) {
      return it && it.selecionada === true && it.estado !== 'enviada';
    });
  }
  function chaveRevisao() {
    var sel = ofertasSelecionadas().map(function (it) {
      var p = it.p || it.oferta || it;
      return [p.anuncioId || p.itemId || '', p.shopId || p.lojaId || '',
        p.variacaoId || p.modelId || '', p.titulo || p.productName || '',
        p.precoCentavos || p.preco || p.price || '', p.precoAntigo || p.precoOriginal || '',
        p.linkAfiliado || p.link || p.offerLink || ''].join(':');
    }).join('|');
    return sel + '::' + JSON.stringify(window.__os001dModeloEscolhido || {});
  }
  function revisarMensagemFinal(caixa) {
    caixa = caixa || document.querySelector('#os001dModeloLote');
    if (!caixa) return Promise.resolve(false);
    if (window.__os001dModeloInvalido) {
      avisar('O modelo escolhido não existe mais. Escolha outro antes de aprovar.');
      return Promise.resolve(false);
    }
    var sel = ofertasSelecionadas();
    var alvo = caixa.querySelector('#os001dRevisaoFinal');
    if (!sel.length) {
      if (alvo) alvo.innerHTML = '<p>Selecione pelo menos uma oferta para ver a mensagem final.</p>';
      return Promise.resolve(false);
    }
    if (alvo) alvo.innerHTML = '<p>Montando a mensagem final completa...</p>';
    var escolha = window.__os001dModeloEscolhido;
    if (!escolha) {
      avisar(window.__os001dModeloAviso || 'Não foi possível carregar os modelos.');
      return Promise.resolve(false);
    }
    return Promise.all(sel.map(function (it) {
      var p = it.p || it.oferta || it;
      return chamar('/api/modelos-mensagens/previsualizar-oferta', 'POST',
        Object.assign({ oferta: p }, escolha));
    })).then(function (resultados) {
      if (alvo) {
        alvo.innerHTML = '<h3>Mensagem final completa (confira antes de aprovar)</h3>' +
          resultados.map(function (r) {
            return '<div class="os001d-final">' + esc(r.mensagemFinal) + '</div>';
          }).join('');
      }
      // Vincula a aprovacao as previas integrais registradas no servidor.
      window.__os001dPreviasSelecionadas = resultados.map(function (r) {
        return r.previaId || null;
      });
      window.__os001dRevisaoVista = chaveRevisao();
      return true;
    }).catch(function (e) {
      window.__os001dPreviasSelecionadas = [];
      window.__os001dRevisaoVista = null;
      if (alvo) alvo.innerHTML = '<p role="alert">' + esc(e.message) + '</p>';
      return false;
    });
  }
  // Aprovar exige ter visto a mensagem final desta selecao+modelo.
  document.addEventListener('click', function (e) {
    var botao = e.target.closest && e.target.closest('button');
    if (!botao || !/Aprovar selecionadas/.test(botao.textContent || '')) return;
    if (window.__os001dModeloInvalido) {
      e.preventDefault(); e.stopImmediatePropagation();
      avisar(window.__os001dModeloAviso || 'O modelo escolhido não existe mais. Escolha outro antes de aprovar.');
      return;
    }
    if (window.__os001dRevisaoVista !== chaveRevisao()) {
      e.preventDefault(); e.stopImmediatePropagation();
      revisarMensagemFinal().then(function (ok) {
        if (ok) avisar('Confira a mensagem final completa acima. Se estiver certa, toque em Aprovar selecionadas de novo.');
      });
    }
  }, true);

  function montarDestinoRecolhivel() {
    var select = document.getElementById('waAutoGrupo');
    var caixa = document.getElementById('os001dDestino');
    if (!select) {
      if (caixa) caixa.remove();
      return;
    }
    if (!caixa) {
      caixa = document.createElement('div');
      caixa.className = 'os001d-destino';
      caixa.id = 'os001dDestino';
      caixa.innerHTML =
        '<label><strong>Grupo de destino</strong></label>' +
        '<button type="button" class="os001d-selectgroup" id="os001dDestinoBtn" ' +
        'aria-expanded="false"><span id="os001dDestinoNome">Selecionar grupo de destino</span><b>⌄</b></button>' +
        '<div class="os001d-group-list" id="os001dDestinoLista" hidden></div>' +
        '<p class="os001d-notice">Um único destino por lote. O envio para vários ' +
        'grupos continua indisponível até as proteções operacionais serem aprovadas.</p>';
      var btnNovo = caixa.querySelector('#os001dDestinoBtn');
      var listaNova = caixa.querySelector('#os001dDestinoLista');
      btnNovo.addEventListener('click', function () {
        var aberto = listaNova.hidden;
        listaNova.hidden = !aberto;
        btnNovo.setAttribute('aria-expanded', String(aberto));
        btnNovo.querySelector('b').textContent = aberto ? '⌃' : '⌄';
      });
      listaNova.addEventListener('change', function (e) {
        var check = e.target;
        if (!check || check.type !== 'checkbox') return;
        var atual = document.getElementById('waAutoGrupo');
        listaNova.querySelectorAll('input[type=checkbox]').forEach(function (outro) {
          if (outro !== check) outro.checked = false;
        });
        if (atual) atual.value = check.checked ? check.dataset.jid : '';
        caixa.querySelector('#os001dDestinoNome').textContent = check.checked
          ? check.parentNode.textContent.trim() : 'Selecionar grupo de destino';
        caixa.dataset.assinatura = '';
        if (atual) atual.dispatchEvent(new Event('change', { bubbles: true }));
      });
    }
    if (caixa.parentNode !== select.parentNode || caixa.nextSibling !== select) {
      select.parentNode.insertBefore(caixa, select);
    }
    if (select.style.display !== 'none') select.style.display = 'none';
    // Sincroniza com a lista REAL de grupos (options do select), mas so
    // reescreve o DOM quando opcoes/selecao mudam: sem ciclo de update.
    var opcoes = Array.prototype.map.call(select.options, function (op) {
      return { valor: op.value, texto: op.textContent, selecionada: op.selected };
    });
    var assinatura = JSON.stringify({ valor: select.value, opcoes: opcoes });
    if (caixa.dataset.assinatura === assinatura) return;
    caixa.dataset.assinatura = assinatura;
    var lista = caixa.querySelector('#os001dDestinoLista');
    lista.innerHTML = opcoes.filter(function (op) { return op.valor; })
      .map(function (op) {
        return '<label class="os001d-checklabel"><input type="checkbox" ' +
          'data-jid="' + esc(op.valor) + '"' +
          (op.valor === select.value ? ' checked' : '') + '>' +
          esc(op.texto) + '</label>';
      }).join('') ||
      '<p class="os001d-notice">Nenhum grupo carregado ainda. Liste os grupos do número conectado.</p>';
    var escolhida = opcoes.find(function (op) { return op.valor && op.valor === select.value; });
    var nome = escolhida ? escolhida.texto : 'Selecionar grupo de destino';
    var rotulo = caixa.querySelector('#os001dDestinoNome');
    if (rotulo.textContent !== nome) rotulo.textContent = nome;
  }

  function verificar() {
    montarSidebar();
    montarTopbar();
    montarNavCelular();
    montarDashboard();
    montarAbasGarimpo();
    var pagina = document.querySelector('.settings-page');
    if (pagina) montarConfiguracoes(pagina);
    montarSeletorLote();
    montarDestinoRecolhivel();
  }
  var agendado = false;
  new MutationObserver(function () {
    if (agendado) return;
    agendado = true;
    setTimeout(function () { agendado = false; verificar(); }, 60);
  }).observe(document.body, { childList: true, subtree: true });
  verificar();
})();
