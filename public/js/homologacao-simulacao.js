// OS-001A: somente em homologacao. Identifica a simulacao, bloqueia a
// expectativa de envio real e disponibiliza ofertas simuladas para
// Gerador e Lotes sem depender de API externa. Em producao nao faz nada.
(function () {
  'use strict';
  function el(id) { return document.getElementById(id); }
  function mostrar(texto) { var s = el('homologacaoSimulacaoStatus'); if (s) s.textContent = texto; }
  function escapar(t) { return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function mostrarResultados(r) {
    var s = el('homologacaoSimulacaoStatus'); if (!s) return;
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
    s.innerHTML = html;
  }
  fetch('/api/homologacao/status', { credentials: 'same-origin' })
    .then(function (r) { return r.json(); })
    .then(function (d) {
      if (!d || !d.homologacao) return;
      var main = document.querySelector('.main-content') || document.body;
      if (el('homologacaoSimulacao')) return;
      // Painel flutuante, fora do fluxo: body e flex (sidebar +
      // .main-content); inserir o painel como irmao criava uma terceira
      // coluna, deslocava o conteudo na horizontal e travava a rolagem
      // vertical no tablet. Fixo + recolhivel nao altera layout, menu
      // lateral nem overflow de nenhuma tela. Em producao o status
      // responde homologacao=false e nada e inserido.
      if (!el('homologacaoSimulacaoEstilo')) {
        var estilo = document.createElement('style');
        estilo.id = 'homologacaoSimulacaoEstilo';
        estilo.textContent =
          '#homologacaoSimulacao{position:fixed;right:12px;bottom:12px;z-index:9990;' +
          'width:min(400px,calc(100vw - 24px));max-height:min(70dvh,640px);overflow-y:auto;overflow-x:hidden;' +
          'box-sizing:border-box;padding:10px 12px;border:2px solid #f59e0b;border-radius:14px;' +
          'background:rgba(30,24,8,.97);color:#fff;box-shadow:0 12px 32px rgba(0,0,0,.5)}' +
          '#homologacaoSimulacao *{box-sizing:border-box;max-width:100%}' +
          '#homologacaoSimulacaoToggle{width:100%;min-height:44px;background:none;border:0;color:#fff;' +
          'font:inherit;font-weight:800;text-align:left;cursor:pointer;padding:4px 2px}' +
          '#homologacaoSimulacao .hml-botoes{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}' +
          '#homologacaoSimulacao .hml-botoes button{flex:1 1 150px;min-height:44px;padding:10px 12px;font-size:14px}' +
          '#homologacaoSimulacaoStatus{margin-top:8px;overflow-wrap:anywhere}' +
          '@media(max-width:768px){#homologacaoSimulacao{right:8px;left:8px;width:auto;' +
          'bottom:calc(92px + env(safe-area-inset-bottom));max-height:55dvh}}';
        document.head.appendChild(estilo);
      }
      var faixa = document.createElement('div');
      faixa.id = 'homologacaoSimulacao';
      faixa.innerHTML =
        '<button type="button" id="homologacaoSimulacaoToggle" aria-expanded="false" ' +
        'aria-controls="homologacaoSimulacaoCorpo">HOMOLOGAÇÃO — SIMULAÇÃO ▸</button>' +
        '<div id="homologacaoSimulacaoCorpo" hidden>' +
        'Envio real bloqueado e WhatsApp desconectado de propósito (número oficial não conectado aqui). ' +
        'Produtos reais dependem de credenciais cadastradas neste ambiente.' +
        '<div class="hml-botoes">' +
        '<button type="button" id="btnCarregarSimuladas" class="btn-oficial-grande">Carregar ofertas simuladas em Lotes</button>' +
        '<button type="button" id="btnSimuladaGerador" class="btn-oficial-sec">Abrir simulada no Gerador</button>' +
        '<button type="button" id="btnSimularLote" class="btn-oficial-grande">Simular lote completo</button>' +
        '<button type="button" id="btnSimularFila" class="btn-oficial-grande">Simular fila selecionada</button></div>' +
        '<div id="homologacaoSimulacaoStatus"></div></div>';
      function posicionar() {
        if (!faixa.isConnected) document.body.appendChild(faixa);
      }
      posicionar();
      new MutationObserver(posicionar).observe(document.body, { childList: true, subtree: true });

      var alternar = el('homologacaoSimulacaoToggle');
      var corpo = el('homologacaoSimulacaoCorpo');
      function definirAberto(aberto) {
        corpo.hidden = !aberto;
        alternar.setAttribute('aria-expanded', aberto ? 'true' : 'false');
        alternar.textContent = 'HOMOLOGAÇÃO — SIMULAÇÃO ' + (aberto ? '▾' : '▸');
        try { sessionStorage.setItem('homologacaoSimulacaoAberto', aberto ? '1' : '0'); } catch (e) {}
      }
      var abertoSalvo = false;
      try { abertoSalvo = sessionStorage.getItem('homologacaoSimulacaoAberto') === '1'; } catch (e) {}
      definirAberto(abertoSalvo);
      alternar.addEventListener('click', function () { definirAberto(corpo.hidden); });
      // Resultado de simulacao precisa ficar visivel mesmo recolhido.
      var mostrarOriginal = mostrar;
      mostrar = function (texto) { definirAberto(true); mostrarOriginal(texto); };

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
            if (!r.ok) throw new Error(r.erro || 'Falha na simulação.');
            mostrarResultados(r);
          })
          .catch(function (e) { mostrar(e.message); });
      });


      el('btnSimularFila').addEventListener('click', function () {
        var ofertas = window.whatsappAutoOfertasSelecionadas ? window.whatsappAutoOfertasSelecionadas() : [];
        if (!ofertas.length) {
          mostrar('Nenhuma oferta selecionada. Marque pelo menos uma oferta em Lotes; nenhuma oferta fictícia será usada.');
          return;
        }
        mostrar('Simulando exatamente ' + ofertas.length + ' oferta(s) selecionada(s), sem WhatsApp: ' +
          ofertas.map(function (o) { return o.titulo || 'sem título'; }).join(' · '));
        fetch('/api/homologacao/simular-fila', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ofertas: ofertas }) })
          .then(function (r) { return r.json(); })
          .then(function (r) {
            if (!r.ok) throw new Error(r.erro || 'Falha na simulação da fila.');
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
    })
    .catch(function () {});
})();
