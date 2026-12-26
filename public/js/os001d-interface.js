'use strict';
/* OS-001D: temas, tipografia e Modelos de Mensagens.
   Interface nova sobre as funcionalidades reais existentes: nenhum
   mecanismo paralelo de preco/aprovacao/disparo. O modelo escolhido
   vai como modeloId na aprovacao explicita; o servidor carrega o
   modelo da conta e congela no snapshot aprovado. */
(function () {
  var TEMAS = [
    ['neon', 'Neon roxo/azul (padrao)'],
    ['claro', 'Claro'],
    ['grafite', 'Escuro grafite']
  ];
  var FONTES = [
    ['moderna', 'Moderna'],
    ['arredondada', 'Arredondada'],
    ['classica', 'Classica']
  ];
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function aplicarAparencia() {
    var tema = localStorage.getItem('affiliatesyncTema') || 'neon';
    var fonte = localStorage.getItem('affiliatesyncTipografia') || 'moderna';
    document.documentElement.setAttribute('data-tema', tema);
    document.documentElement.setAttribute('data-tipografia', fonte);
  }
  aplicarAparencia();

  var modelosCache = null;
  function buscarModelos() {
    return fetch('/api/modelos-mensagens').then(function (r) { return r.json(); })
      .then(function (j) {
        if (!j.ok) throw new Error(j.erro || 'Modelos indisponiveis.');
        modelosCache = j.modelos || [];
        return modelosCache;
      });
  }
  function opcoesHtml(lista, atual) {
    return lista.map(function (item) {
      return '<option value="' + esc(item[0]) + '"' +
        (item[0] === atual ? ' selected' : '') + '>' + esc(item[1]) + '</option>';
    }).join('');
  }
  function previewTexto(m) {
    var partes = [];
    if (m.cabecalho) partes.push(m.cabecalho);
    partes.push('*Produto de exemplo*');
    partes.push('~De R$ 145,00~');
    partes.push('Por *R$ 67,60* (53% OFF)');
    partes.push('https://meli.la/exemplo');
    if (m.rodape) partes.push(m.rodape);
    if (m.conviteAtivo && (m.conviteTexto || (m.conviteLinks || []).length)) {
      partes.push([m.conviteTexto].concat(m.conviteLinks || []).filter(Boolean).join('\n'));
    }
    if (m.urgencia) partes.push('_' + m.urgencia + '_');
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
      conviteLinks: valor('os001dConviteLinks').split('\n').map(function (l) { return l.trim(); }).filter(Boolean),
      padrao: Boolean(raiz.querySelector('#os001dPadrao') && raiz.querySelector('#os001dPadrao').checked)
    };
  }
  function preencher(raiz, m) {
    function por(id, v) { var e = raiz.querySelector('#' + id); if (e) e.value = v || ''; }
    por('os001dNome', m.nome); por('os001dCabecalho', m.cabecalho);
    por('os001dRodape', m.rodape);
    por('os001dUrgencia', m.urgencia == null ? 'Esta oferta pode acabar a qualquer momento!' : m.urgencia);
    por('os001dConviteTexto', m.conviteTexto);
    por('os001dConviteLinks', (m.conviteLinks || []).join('\n'));
    raiz.querySelector('#os001dConviteAtivo').checked = m.conviteAtivo === true;
    raiz.querySelector('#os001dPadrao').checked = m.padrao === true;
    raiz.dataset.editando = m.id || '';
    atualizarPreview(raiz);
  }
  function atualizarPreview(raiz) {
    var alvo = raiz.querySelector('#os001dPreview');
    if (alvo) alvo.textContent = previewTexto(lerFormulario(raiz));
  }
  function avisar(texto) {
    if (typeof window.avisoCaixinha === 'function') window.avisoCaixinha(texto);
    else console.log(texto);
  }
  function chamar(rota, metodo, corpo) {
    return fetch(rota, {
      method: metodo, headers: { 'Content-Type': 'application/json' },
      body: corpo ? JSON.stringify(corpo) : undefined
    }).then(function (r) { return r.json(); }).then(function (j) {
      if (!j.ok) throw new Error(j.erro || 'Operacao recusada.');
      return j;
    });
  }

  function montarConfiguracoes(pagina) {
    if (pagina.querySelector('#os001dModelos')) return;
    var secao = document.createElement('section');
    secao.className = 'os001d-secao';
    secao.id = 'os001dModelos';
    secao.innerHTML =
      '<h2>Aparencia</h2><p>Tema e tipografia deste aparelho.</p>' +
      '<div class="os001d-grade">' +
      '<label class="os001d-campo">Tema<select id="os001dTema">' +
      opcoesHtml(TEMAS, localStorage.getItem('affiliatesyncTema') || 'neon') + '</select></label>' +
      '<label class="os001d-campo">Tipografia<select id="os001dFonte">' +
      opcoesHtml(FONTES, localStorage.getItem('affiliatesyncTipografia') || 'moderna') + '</select></label>' +
      '</div>' +
      '<h2 style="margin-top:22px">Modelos de Mensagens</h2>' +
      '<p>Cabecalho, rodape, urgencia e convite sao seus. Preco, desconto, cupom e ' +
      'link de afiliado continuam vindo do motor central e entram na aprovacao.</p>' +
      '<div class="os001d-lista" id="os001dLista">Carregando modelos...</div>' +
      '<div class="os001d-grade">' +
      '<label class="os001d-campo">Nome do modelo<input id="os001dNome" maxlength="60"></label>' +
      '<label class="os001d-campo">Cabecalho<textarea id="os001dCabecalho" rows="2" maxlength="280"></textarea></label>' +
      '<label class="os001d-campo">Rodape<textarea id="os001dRodape" rows="2" maxlength="280"></textarea></label>' +
      '<label class="os001d-campo">Mensagem de urgencia<input id="os001dUrgencia" maxlength="140" ' +
      'value="Esta oferta pode acabar a qualquer momento!"></label>' +
      '<label class="os001d-campo">Convite (grupos e redes sociais)<textarea id="os001dConviteTexto" rows="2" maxlength="280"></textarea></label>' +
      '<label class="os001d-campo">Links do convite (um por linha, ate 3)<textarea id="os001dConviteLinks" rows="2"></textarea></label>' +
      '<label class="os001d-campo"><span><input type="checkbox" id="os001dConviteAtivo"> Mostrar convite</span></label>' +
      '<label class="os001d-campo"><span><input type="checkbox" id="os001dPadrao"> Modelo padrao</span></label>' +
      '<div class="os001d-campo">Pre-visualizacao<div class="os001d-preview" id="os001dPreview"></div></div>' +
      '</div>' +
      '<div class="os001d-acoes">' +
      '<button type="button" class="primario" id="os001dSalvar">Salvar modelo</button>' +
      '<button type="button" id="os001dNovo">Novo modelo</button></div>';
    pagina.appendChild(secao);

    secao.querySelector('#os001dTema').addEventListener('change', function (e) {
      localStorage.setItem('affiliatesyncTema', e.target.value); aplicarAparencia();
    });
    secao.querySelector('#os001dFonte').addEventListener('change', function (e) {
      localStorage.setItem('affiliatesyncTipografia', e.target.value); aplicarAparencia();
    });
    secao.addEventListener('input', function () { atualizarPreview(secao); });
    secao.querySelector('#os001dNovo').addEventListener('click', function () {
      preencher(secao, { nome: '', urgencia: 'Esta oferta pode acabar a qualquer momento!' });
    });
    secao.querySelector('#os001dSalvar').addEventListener('click', function () {
      var dados = lerFormulario(secao);
      var id = secao.dataset.editando;
      chamar(id ? '/api/modelos-mensagens/' + encodeURIComponent(id) : '/api/modelos-mensagens',
        id ? 'PUT' : 'POST', dados)
        .then(function () { avisar('Modelo salvo. Ofertas ja aprovadas nao mudam.'); return recarregarLista(secao); })
        .catch(function (e) { avisar(e.message); });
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
          (m.padrao ? '<span>Padrao</span>' : '') +
          '<span>' +
          '<button type="button" data-acao="editar" data-id="' + esc(m.id) + '">Editar</button> ' +
          '<button type="button" data-acao="duplicar" data-id="' + esc(m.id) + '">Duplicar</button> ' +
          '<button type="button" data-acao="padrao" data-id="' + esc(m.id) + '">Padrao</button> ' +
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

  function montarSeletorLote() {
    var controles = document.querySelector('.fila-controles');
    if (!controles || document.querySelector('#os001dModeloLote')) return;
    var caixa = document.createElement('div');
    caixa.className = 'os001d-modelo-lote';
    caixa.id = 'os001dModeloLote';
    caixa.innerHTML = '<label for="os001dModeloSelect"><strong>Modelo da mensagem</strong></label>' +
      '<select id="os001dModeloSelect"><option value="">Padrao da conta</option></select>';
    controles.parentNode.insertBefore(caixa, controles);
    var select = caixa.querySelector('#os001dModeloSelect');
    select.value = localStorage.getItem('affiliatesyncModeloLote') || '';
    select.addEventListener('change', function () {
      localStorage.setItem('affiliatesyncModeloLote', select.value);
    });
    buscarModelos().then(function (modelos) {
      modelos.forEach(function (m) {
        var op = document.createElement('option');
        op.value = m.id;
        op.textContent = m.nome + (m.padrao ? ' (padrao)' : '');
        select.appendChild(op);
      });
      select.value = localStorage.getItem('affiliatesyncModeloLote') || '';
    }).catch(function () { /* sem modelos: aprovacao usa formato padrao */ });
  }

  function verificar() {
    var pagina = document.querySelector('.settings-page');
    if (pagina) montarConfiguracoes(pagina);
    montarSeletorLote();
  }
  new MutationObserver(verificar).observe(document.body, { childList: true, subtree: true });
  verificar();
})();
