/* AffiliateSync - separacao de ambientes (14/12/2026)
   Marca <html data-ambiente="celular|tablet|notebook"> com as MESMAS faixas
   dos arquivos public/css/celular.css, tablet.css e notebook.css.
   Regra de um aparelho nunca deve ser escrita fora do seu arquivo/faixa. */
(function () {
  var qCelular = window.matchMedia('(max-width: 640px)');
  var qTablet = window.matchMedia('(min-width: 641px) and (max-width: 1180px), (min-width: 1181px) and (max-width: 1366px) and (pointer: coarse)');
  function aplicar() {
    document.documentElement.dataset.ambiente = qCelular.matches ? 'celular' : (qTablet.matches ? 'tablet' : 'notebook');
  }
  aplicar();
  [qCelular, qTablet].forEach(function (q) { if (q.addEventListener) q.addEventListener('change', aplicar); });
  window.addEventListener('resize', aplicar);
})();
