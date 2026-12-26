(function () {
  'use strict';
  // Painel lote atual por usuario + botoes Misturar/Desfazer na barra
  // existente da fila (mesmo componente mining-button). Nao altera layout
  // aprovado: painel usa CSS isolado .lote-atual-*.
  function escapar(texto) { return String(texto == null ? '' : texto).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function hora(iso) { if (!iso) return '-'; var d = new Date(iso); return isNaN(d) ? '-' : d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }); }
  function num(v){var n=Number(v);return isFinite(n)&&n>0?n:0;} function filaLocal() { try { return typeof window.filaAprovadasLer === 'function' ? window.filaAprovadasLer() : []; } catch (e) { return []; } }
  function titulo(item) { var p = (item && (item.p || item)) || {}; return p.productName || p.titulo || p.nome || ''; }
  function ordemFinalHtml() {
    var selecionadas = filaLocal().filter(function (i) { return i && i.selecionada; });
    if (!selecionadas.length) return '';
    return '<div class="lote-atual-ordem"><strong>Ordem final antes de enviar:</strong> ' + selecionadas.map(function (item, indice) { var cat = window.MisturarCategorias ? window.MisturarCategorias.categoriaDoItem(item) : ''; return (indice + 1) + '. ' + escapar(titulo(item)) + (cat ? ' (' + escapar(cat) + ')' : ''); }).join(' · ') + '</div>';
  }
  function render(dados) {
    var painel = document.getElementById('loteAtualPainel');
    if (!painel) return;
    if (!dados || !dados.ok) { painel.innerHTML = '<div class="lote-atual-titulo">Lote atual</div><div>Sem dados do lote agora.</div>' + ordemFinalHtml(); return; }
    var progresso = dados.progresso || { texto: '0/0', percentual: 0 };
    var itens = (dados.itens || []).map(function (item) { return '<li><span class="lote-atual-status">' + escapar(item.status) + '</span> ' + escapar(item.titulo) + ' — ' + hora(item.horario) + '</li>'; }).join('');
    painel.innerHTML = '<div class="lote-atual-titulo">Lote atual — ' + escapar(dados.destino || 'destino nao configurado') + '</div>' +
      '<div class="lote-atual-resumo"><span>Progresso <strong>' + escapar(progresso.texto||'0/0') + '</strong></span><span>Selecionado ' + num(dados.totalSelecionado) + '</span><span>Enviadas ' + num(dados.enviadas) + '</span><span>Pendentes ' + num(dados.pendentes) + '</span><span>Erro ' + num(dados.erros) + '</span><span>Duvidosa ' + num(dados.duvidosas) + '</span><span>' + (dados.conectado ? 'Conectado' : 'Desconectado') + (dados.processando ? ' · processando' : '') + '</span><span>Proximo envio estimado ' + hora(dados.proximoEnvioEstimado) + '</span><span>Intervalo ' + (dados.intervaloSegundos || '-') + 's</span><span>Limite/contador ' + (dados.contadorDiario == null ? '-' : dados.contadorDiario) + '/' + (dados.limiteDiario == null ? '-' : dados.limiteDiario) + '</span></div>' +
      '<div class="lote-atual-progresso"><div class="lote-atual-progresso-barra" style="width:' + Math.max(0, Math.min(100, progresso.percentual || 0)) + '%"></div></div>' +
      ordemFinalHtml() + (itens ? '<ol class="lote-atual-itens">' + itens + '</ol>' : '');
  }
  function atualizar() { fetch('/api/whatsapp-auto/lote-atual', { credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(render).catch(function () { render(null); }); }
  function salvarERender(fila) { if (typeof window.filaAprovadasSalvar === 'function') window.filaAprovadasSalvar(fila); if (typeof window.renderFilaAprovadas === 'function') window.renderFilaAprovadas(); atualizar(); }
  function ligar() {
    document.addEventListener('click', function (ev) { if (!window.MisturarCategorias) return; if (ev.target && ev.target.id === 'misturarCategoriasFila') salvarERender(window.MisturarCategorias.misturarCategorias(filaLocal()).fila); if (ev.target && ev.target.id === 'desfazerMisturaFila') salvarERender(window.MisturarCategorias.restaurarOrdemOriginal(filaLocal())); });
    if (window.MutationObserver) new MutationObserver(function () { var p = document.getElementById('loteAtualPainel'); if (p && !p.innerHTML) atualizar(); }).observe(document.body, { childList: true, subtree: true });
    
    
    atualizar();
    window.loteAtualAtualizar = atualizar; setInterval(atualizar, 5000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ligar); else ligar();
})();
