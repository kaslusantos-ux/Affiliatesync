// OS-001A/C: somente em homologacao. Laboratorio de Testes: tela propria
// (menu lateral tablet/desktop, menu Mais no celular), sem caixa flutuante
// sobre o conteudo operacional. Preserva os quatro comandos, os resultados
// das simulacoes e a fila selecionada durante a navegacao. Nas demais
// telas, apenas identificacao discreta de homologacao no cabecalho.
// Em producao o status responde homologacao=false e nada e inserido.
(function () {
  'use strict';
  function el(id) { return document.getElementById(id); }
  function escapar(t) { return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

  var resultadoHtml = '';
  try { resultadoHtml = sessionStorage.getItem('laboratorioTestesResultado') || ''; } catch (e) {}
  function guardarResultado(html) {
    resultadoHtml = html;
    try { sessionStorage.setItem('laboratorioTestesResultado', html); } catch (e) {}
    var s = el('homologacaoSimulacaoStatus');
    if (s) s.innerHTML = html;
  }
  function mostrar(texto) { guardarResultado('<p>' + escapar(texto) + '</p>'); }
  function mostrarResultados(r) {
    var html = '<p>' + escapar(r.mensagem) + '</p>';
    (r.resultados || []).forEach(function (x) {
      html += '<p><strong>' + escapar(x.status) + ' · ' + escapar(x.titulo) + '</strong>' +
        (x.motivoDetalhe ? ' — ' + escapar(x.motivoDetalhe) : '') + '</p>';
      if (x.mensagemFinal) {
        html += '<p>Mensagem final completa' + ((x.formatoAlterado || x.exigeNovaAprovacao) ? ' (formato atualizado: exige nova aprovação antes de qualquer disparo)' : '') +
          ':</p><pre style="white-space:pre-wrap;background:rgba(0,0,0,.35);padding:10px;border-radius:10px">' +
          escapar(x.mensagemFinal) + '</pre>';
      }
    });
    guardarResultado(html);
  }
  function selecionadas() {
    try { return window.whatsappAutoOfertasSelecionadas ? window.whatsappAutoOfertasSelecionadas() : []; }
    catch (e) { return []; }
  }

  function abrirLaboratorio() {
    var main = document.querySelector('.main-content');
    if (!main) return;
    window.__paginaAtual = 'laboratorio';
    document.querySelectorAll('.nav-item').forEach(function (item) {
      item.classList.toggle('active', item.dataset.page === 'laboratorio');
    });
    var sel = selecionadas();
    main.innerHTML =
      '<section id="laboratorioTestes" style="max-width:900px;margin:0 auto;padding:8px 4px 48px">' +
      '<h1 style="margin:8px 0">Laboratório de Testes</h1>' +
      '<p>Ambiente de <strong>homologação</strong>: envio real bloqueado e WhatsApp desconectado de propósito ' +
      '(número oficial não conectado aqui). Produtos reais dependem de credenciais cadastradas neste ambiente.</p>' +
      '<p id="laboratorioSelecionadas">' + (sel.length
        ? sel.length + ' oferta(s) selecionada(s) na fila: ' + escapar(sel.map(function (o) { return o.titulo || 'sem título'; }).join(' · '))
        : 'Nenhuma oferta selecionada na fila. Selecione em Lotes; a seleção é preservada ao navegar.') + '</p>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin:14px 0">' +
      '<button type="button" id="btnCarregarSimuladas" class="btn-oficial-grande">Carregar ofertas simuladas em Lotes</button>' +
      '<button type="button" id="btnSimuladaGerador" class="btn-oficial-sec">Abrir simulada no Gerador</button>' +
      '<button type="button" id="btnSimularLote" class="btn-oficial-grande">Simular lote completo</button>' +
      '<button type="button" id="btnSimularFila" class="btn-oficial-grande">Simular fila selecionada</button></div>' +
      '<div id="homologacaoSimulacaoStatus" style="overflow-wrap:anywhere">' + resultadoHtml + '</div>' +
      '</section>';
    window.scrollTo(0, 0);
    ligarComandos();
  }
  window.abrirLaboratorioTestes = abrirLaboratorio;

  function ligarComandos() {
    el('btnCarregarSimuladas').addEventListener('click', function () {
      mostrar('Carregando ofertas simuladas...');
      fetch('/api/homologacao/carregar-simuladas', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: '{}' })
        .then(function (r) { return r.json(); })
        .then(function (r) {
          if (!r.ok) throw new Error(r.erro || 'Falha ao carregar simuladas.');
          mostrar(r.adicionadas + ' oferta(s) simulada(s) adicionada(s) à fila. Abra Lotes e use simulação; nada será enviado ao WhatsApp.');
          if (window.renderFilaAprovadas) window.renderFilaAprovadas();
        })
        .catch(function (e) { mostrar(e.message); });
    });
    el('btnSimularLote').addEventListener('click', function () {
      mostrar('Simulando lote completo, sem WhatsApp e sem APIs externas...');
      fetch('/api/homologacao/simular-lote', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: '{}' })
        .then(function (r) { return r.json(); })
        .then(function (r) {
          if (!r.resultados) throw new Error(r.erro || 'Falha na simulação.');
          mostrarResultados(r);
        })
        .catch(function (e) { mostrar(e.message); });
    });
    el('btnSimularFila').addEventListener('click', function () {
      var ofertas = selecionadas();
      if (!ofertas.length) {
        mostrar('Nenhuma oferta selecionada. Marque pelo menos uma oferta em Lotes; nenhuma oferta fictícia será usada.');
        return;
      }
      mostrar('Simulando exatamente ' + ofertas.length + ' oferta(s) selecionada(s), sem WhatsApp: ' +
        ofertas.map(function (o) { return o.titulo || 'sem título'; }).join(' · '));
      fetch('/api/homologacao/simular-fila', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ofertas: ofertas, grupoJid: (document.getElementById('loteGrupoDestino') || document.getElementById('waAutoGrupo') || {}).value || null }) })
        .then(function (r) { return r.json(); })
        .then(function (r) {
          if (!r.resultados) throw new Error(r.erro || 'Falha na simulação da fila.');
          mostrarResultados(r);
        })
        .catch(function (e) { mostrar(e.message); });
    });
    el('btnSimuladaGerador').addEventListener('click', function () {
      fetch('/api/homologacao/ofertas-simuladas', { credentials: 'same-origin' })
        .then(function (r) { return r.json(); })
        .then(function (r) {
          var o = (r.ofertas || [])[1] || (r.ofertas || [])[0];
          if (!o) throw new Error('Sem oferta simulada.');
          if (window.abrirGerador) window.abrirGerador();
          var preencher = function (id, valor) { var c = el(id); if (c) c.value = valor == null ? '' : valor; };
          preencher('titulo', o.titulo);
          preencher('precoOriginal', o.precoAntigo || '');
          preencher('precoPor', o.preco);
          preencher('linkAfiliado', o.link);
          window.__marketplaceGerador = o.marketplace;
          window.lojaOfertaShopeeSelecionada = '';
          var prev = el('mensagemFinal');
          if (prev) { prev.textContent = o.mensagemPronta; prev.value = o.mensagemPronta; }
          window.mensagemGeradorAtual = o.mensagemPronta;
          mostrar('Oferta simulada aberta no Gerador. É simulação: não envie de verdade.');
        })
        .catch(function (e) { mostrar(e.message); });
    });
  }

  function garantirMenusESelo() {
    // Menu lateral (tablet/desktop)
    var menu = document.querySelector('.sidebar .nav-menu');
    if (menu && !menu.querySelector('[data-page="laboratorio"]')) {
      var li = document.createElement('li');
      li.className = 'nav-item';
      li.dataset.page = 'laboratorio';
      li.setAttribute('role', 'button');
      li.setAttribute('tabindex', '0');
      li.setAttribute('aria-label', 'Abrir Laboratório de Testes');
      li.innerHTML = '<span class="nav-icon" aria-hidden="true">🧪</span><span class="nav-label">Laboratório de Testes</span>';
      li.addEventListener('click', abrirLaboratorio);
      li.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrirLaboratorio(); }
      });
      menu.appendChild(li);
    }
    // Menu Mais (celular)
    var menuCelular = el('navCelularMenu');
    if (menuCelular && !menuCelular.querySelector('[data-pagina="laboratorio"]')) {
      var b = document.createElement('button');
      b.type = 'button';
      b.dataset.pagina = 'laboratorio';
      b.textContent = 'Laboratório de Testes';
      b.addEventListener('click', function () {
        menuCelular.style.display = 'none';
        abrirLaboratorio();
      });
      menuCelular.appendChild(b);
    }
    // Identificacao discreta no cabecalho das demais telas
    if (!el('homologacaoSelo')) {
      var selo = document.createElement('span');
      selo.id = 'homologacaoSelo';
      selo.textContent = 'HOMOLOGAÇÃO';
      selo.title = 'Ambiente de homologação: envio real bloqueado';
      selo.style.cssText = 'font-size:11px;font-weight:800;letter-spacing:.06em;color:#f59e0b;' +
        'border:1px solid #f59e0b;border-radius:999px;padding:3px 9px;white-space:nowrap';
      var topo = el('topoDireita');
      var marca = document.querySelector('.sidebar .brand-text');
      if (topo) topo.insertBefore(selo, topo.firstChild);
      else if (marca) marca.appendChild(selo);
    }
  }

  fetch('/api/homologacao/status', { credentials: 'same-origin' })
    .then(function (r) { return r.json(); })
    .then(function (d) {
      if (!d || !d.homologacao) return;
      garantirMenusESelo();
      new MutationObserver(garantirMenusESelo).observe(document.body, { childList: true, subtree: true });
      // Rota propria sem tocar nas demais: mudarAba('laboratorio') abre a
      // tela; qualquer outra pagina segue o fluxo aprovado.
      if (window.mudarAba && !window.mudarAba.__laboratorio) {
        var original = window.mudarAba;
        var nova = function (pagina) {
          if (pagina === 'laboratorio') { abrirLaboratorio(); return; }
          return original.apply(this, arguments);
        };
        nova.__laboratorio = 1;
        window.mudarAba = nova;
      }
    })
    .catch(function () {});
})();
