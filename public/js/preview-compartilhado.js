(function (root) {
  'use strict';
  function limpar(v) { return String(v == null ? '' : v).trim(); }
  function extrairLink(texto) { var m = limpar(texto).match(/https:\/\/[^\s]+/gi) || []; return m.find(function (u) { return /shopee/i.test(u); }) || ''; }
  function montarPedido(dados) {
    dados = dados || {};
    var texto = limpar(dados.texto || dados.mensagem);
    return { rota: limpar(dados.rota) || 'gerador-rapido', oferta: { texto: texto, mensagem: texto, titulo: limpar(dados.titulo), loja: limpar(dados.loja), preco: limpar(dados.preco), link: limpar(dados.link) || extrairLink(texto), imagem: limpar(dados.imagem) } };
  }
  function aplicarResposta(textoOriginal, resposta) {
    if (resposta && resposta.preview && limpar(resposta.texto)) return { texto: limpar(resposta.texto), preview: true, motivo: 'ok', url: limpar(resposta.url) };
    return { texto: limpar(textoOriginal), preview: false, motivo: limpar(resposta && resposta.motivo) || 'fallback' };
  }
  function valor(id) { var el = root.document && root.document.getElementById(id); return el ? limpar(el.value || el.textContent) : ''; }
  function dadosGerador(rota) {
    return montarPedido({ rota: rota || 'gerador-rapido', texto: valor('mensagemFinal'), titulo: valor('titulo'), loja: limpar(root.lojaOfertaShopeeSelecionada), preco: valor('precoPor'), link: valor('linkAfiliado'), imagem: valor('imagemProduto') });
  }
  function transformar(pedido) {
    var textoOriginal = pedido.oferta.texto;
    if (!textoOriginal || typeof root.fetch !== 'function') return Promise.resolve(aplicarResposta(textoOriginal, null));
    return root.fetch('/api/whatsapp-auto/preview-compartilhado', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(pedido) })
      .then(function (r) { return r.json(); })
      .then(function (j) { return aplicarResposta(textoOriginal, j); })
      .catch(function () { return aplicarResposta(textoOriginal, null); });
  }
  function atualizarMensagem(texto) { var el = root.document && root.document.getElementById('mensagemFinal'); if (el) { el.value = texto; el.textContent = texto; } }
  function abrirWhatsApp(texto, janela) {
    var url = 'https://wa.me/?text=' + encodeURIComponent(texto);
    if (janela && !janela.closed) { janela.location.href = url; return; }
    root.open(url, '_blank');
  }
  function instalar() {
    if (!root.document || root.__previewCompartilhadoInstalado) return;
    root.__previewCompartilhadoInstalado = true;
    root.document.addEventListener('click', function (ev) {
      var alvo = ev.target && ev.target.closest ? ev.target.closest('button, a') : null;
      if (!alvo) return;
      var onclick = alvo.getAttribute('onclick') || '';
      if (alvo.id === 'btnEnviarWhatsApp') {
        ev.preventDefault(); ev.stopImmediatePropagation();
        var janela = root.open('about:blank', '_blank');
        transformar(dadosGerador('gerador-rapido')).then(function (r) { atualizarMensagem(r.texto); abrirWhatsApp(r.texto, janela); });
      } else if (alvo.id === 'btnEnviarFotoWhatsApp') {
        ev.preventDefault(); ev.stopImmediatePropagation();
        transformar(dadosGerador('gerador-rapido-foto')).then(function (r) {
          atualizarMensagem(r.texto);
          if (root.navigator && root.navigator.share) root.navigator.share({ title: valor('titulo'), text: r.texto }).catch(function () {});
          else abrirWhatsApp(r.texto, null);
        });
      } else if (/copiarMensagem\s*\(/.test(onclick)) {
        ev.preventDefault(); ev.stopImmediatePropagation();
        transformar(dadosGerador('gerador-rapido-copiar')).then(function (r) {
          atualizarMensagem(r.texto);
          if (root.navigator && root.navigator.clipboard) root.navigator.clipboard.writeText(r.texto).catch(function () {});
        });
      }
    }, true);
    var original = root.mostrarOpcoesEnvioWhatsApp;
    if (typeof original === 'function' && !original.__previewCompartilhado) {
      var embrulhada = function (texto, imagem) {
        var resto = Array.prototype.slice.call(arguments, 2);
        return transformar(montarPedido({ rota: 'publicar-rapido', texto: texto, imagem: imagem })).then(function (r) {
          return original.apply(root, [r.texto, imagem].concat(resto));
        });
      };
      embrulhada.__previewCompartilhado = true;
      root.mostrarOpcoesEnvioWhatsApp = embrulhada;
    }
  }
  var api = { extrairLink: extrairLink, montarPedido: montarPedido, aplicarResposta: aplicarResposta, dadosGerador: dadosGerador, transformar: transformar, instalar: instalar };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.PreviewCompartilhado = api;
  if (root.document) {
    if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', instalar);
    else instalar();
  }
})(typeof window !== 'undefined' ? window : globalThis);
