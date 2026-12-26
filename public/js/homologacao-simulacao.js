// OS-001A: somente em homologacao. Identifica a simulacao, bloqueia a
// expectativa de envio real e disponibiliza ofertas simuladas para
// Gerador e Lotes sem depender de API externa. Em producao nao faz nada.
(function () {
  'use strict';
  function el(id) { return document.getElementById(id); }
  function mostrar(texto) { var s = el('homologacaoSimulacaoStatus'); if (s) s.textContent = texto; }
  fetch('/api/homologacao/status', { credentials: 'same-origin' })
    .then(function (r) { return r.json(); })
    .then(function (d) {
      if (!d || !d.homologacao) return;
      var main = document.querySelector('.main-content') || document.body;
      var faixa = document.createElement('div');
      faixa.id = 'homologacaoSimulacao';
      faixa.style.cssText = 'margin:12px;padding:14px;border:2px solid #f59e0b;border-radius:14px;background:rgba(245,158,11,.12);color:#fff';
      faixa.innerHTML = '<strong>HOMOLOGAÇÃO — SIMULAÇÃO</strong><br>' +
        'Envio real bloqueado e WhatsApp desconectado de propósito (número oficial não conectado aqui). ' +
        'Produtos reais dependem de credenciais cadastradas neste ambiente.' +
        '<div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:10px">' +
        '<button type="button" id="btnCarregarSimuladas" class="btn-oficial-grande">Carregar ofertas simuladas em Lotes</button>' +
        '<button type="button" id="btnSimuladaGerador" class="btn-oficial-sec">Abrir simulada no Gerador</button></div>' +
        '<div id="homologacaoSimulacaoStatus" style="margin-top:8px"></div>';
      main.insertBefore(faixa, main.firstChild);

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
            preencher('marketplace', o.marketplace);
            preencher('mensagemFinal', o.mensagemPronta);
            mostrar('Oferta simulada aberta no Gerador. É simulação: não envie de verdade.');
          })
          .catch(function (e) { mostrar(e.message); });
      });
    })
    .catch(function () {});
})();
