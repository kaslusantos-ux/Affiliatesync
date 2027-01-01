'use strict';
/* OS-001D integral — Configurações: aparência, conta, integrações,
   WhatsApp, Modelos de Mensagens, segurança e backup. */
(function () {
  var A = window.AffiliateSyncApp;
  var E = A.estado;
  var esc = A.esc;
  var modeloEditando = null;
  var consultaQrTimer = null;
  var consultaQrPrazo = 0;
  var consultaQrViuAtiva = false;
  var consultaQrInicio = 0;
  var consultaQrPareamentoIniciado = false;
  function pararConsultaQr() {
    if (consultaQrTimer) clearInterval(consultaQrTimer);
    consultaQrTimer = null;
  }
  function iniciarConsultaQr() {
    pararConsultaQr();
    consultaQrViuAtiva = false;
    consultaQrPareamentoIniciado = false;
    consultaQrInicio = Date.now();
    consultaQrPrazo = Date.now() + 120000;
    var consultar = async function () {
      if (!document.querySelector('[data-action="meu-wa-conectar"]')) {
        pararConsultaQr(); return;
      }
      if (Date.now() >= consultaQrPrazo) {
        // Timeout visual nao encerra pareamento ja iniciado (QR visto):
        // prorroga em janelas de 60s ate o teto seguro de 600s.
        if (consultaQrPareamentoIniciado && Date.now() - consultaQrInicio < 600000) {
          consultaQrPrazo = Date.now() + 60000;
        } else {
        pararConsultaQr();
        var fim = null;
        try { fim = await A.api('/api/meu-whatsapp/encerrar', 'POST', {}); } catch (e) {}
        if (fim && fim.conectado) {
          E.meuWa = Object.assign({}, E.meuWa, { qr: null, fase: 'conectado', conectado: true });
          A.render(); return;
        }
        E.meuWa = Object.assign({}, E.meuWa, { qr: null, fase: 'encerrada', conectado: false });
        A.toast('Tentativa encerrada. Toque em Conectar para tentar novamente.');
        A.render(); return;
        }
      }
      var anterior = JSON.stringify([E.meuWa && E.meuWa.qr, E.meuWa && E.meuWa.fase,
        E.meuWa && E.meuWa.conectado]);
      try { E.meuWa = await A.api('/api/meu-whatsapp'); } catch (e) { return; }
      if (E.meuWa.fase === 'aguardando-qr' || E.meuWa.fase === 'qr') {
        consultaQrViuAtiva = true;
        if (E.meuWa.fase === 'qr') consultaQrPareamentoIniciado = true;
      }
      var atual = JSON.stringify([E.meuWa.qr, E.meuWa.fase, E.meuWa.conectado]);
      if (atual !== anterior) A.render();
      if (E.meuWa.conectado || (consultaQrViuAtiva && E.meuWa.fase === 'encerrada')) {
        pararConsultaQr();
        A.toast(E.meuWa.conectado ? 'WhatsApp conectado.' :
          'Tentativa encerrada. Toque em Conectar para tentar novamente.');
      }
    };
    consultar();
    consultaQrTimer = setInterval(consultar, 2000);
  }

  function nav() {
    var secoes = [
      ['aparencia', 'Aparência'], ['conta', 'Conta e equipe'],
      ['integracoes', 'Integrações'], ['whatsapp', 'WhatsApp'],
      ['modelos', 'Modelos de mensagens'], ['seguranca', 'Segurança'],
      ['backup', 'Backup']
    ];
    return '<nav class="card setting-nav" aria-label="Seções de Configurações">' +
      secoes.map(function (s) {
        return '<button type="button" class="' +
          (E.configSecao === s[0] ? 'active' : '') +
          '" data-action="config-secao" data-valor="' + s[0] + '">' + s[1] + '</button>';
      }).join('') + '</nav>';
  }
  function temaCard(valor, nome, descricao, fundo, texto, acento) {
    var ativo = E.aparencia.tema === valor;
    return '<button type="button" class="theme-card' + (ativo ? ' active' : '') +
      '" data-action="tema" data-valor="' + valor + '" aria-pressed="' + ativo + '">' +
      '<span class="theme-sample" style="background:' + fundo + '">' +
      '<i style="background:' + acento + '"></i><i style="background:' + texto + '"></i>' +
      '<i style="background:' + acento + '"></i></span><strong>' + nome +
      '</strong><span>' + descricao + '</span></button>';
  }
  function aparencia() {
    return '<section class="card"><div class="card-head"><h2>Aparência</h2></div>' +
      '<div class="grid theme-grid">' +
      temaCard('neon', 'Neon Tech', 'Original AffiliateSync', '#0b1020', '#cbd5e1', '#8b5cf6') +
      temaCard('black', 'Black Pro', 'Preto elegante', '#050505', '#d4d4d8', '#38bdf8') +
      temaCard('white', 'White Clean', 'Claro e leve', '#f5f7fb', '#64748b', '#6d28d9') +
      '</div><div class="form-grid" style="margin-top:18px">' +
      '<div class="field"><label for="cfg-fonte">Tipografia</label>' +
      '<select id="cfg-fonte" data-change="fonte">' +
      [['original', 'Original'], ['inter', 'Inter'], ['roboto', 'Roboto']].map(function (f) {
        return '<option value="' + f[0] + '"' +
          (E.aparencia.fonte === f[0] ? ' selected' : '') + '>' + f[1] + '</option>';
      }).join('') + '</select></div>' +
      '<div class="field"><label for="cfg-tamanho">Tamanho do texto</label>' +
      '<select id="cfg-tamanho" data-change="tamanho">' +
      [['normal', 'Normal'], ['grande', 'Grande']].map(function (f) {
        return '<option value="' + f[0] + '"' +
          (E.aparencia.tamanho === f[0] ? ' selected' : '') + '>' + f[1] + '</option>';
      }).join('') + '</select></div></div>' +
      '<p class="muted">A preferência é salva para esta conta neste aparelho.</p></section>';
  }
  function conta() {
    var c = E.conta || {};
    return '<section class="card"><div class="card-head"><h2>Conta e equipe</h2></div>' +
      '<div class="line"><div><h3>' + esc(c.nome || c.login || 'Minha conta') +
      '</h3><p class="muted">Login ' + esc(c.login || '') + ' · ' +
      esc(c.admin ? 'administrador' : (c.papel || 'operador')) + '</p></div>' +
      A.statusHtml(E.homologacao ? 'Homologação' : 'Produção',
        E.homologacao ? 'pending' : 'ok') + '</div>' +
      (A.ehAdmin() ? '<h3 style="margin-top:18px">Equipe</h3>' +
        (E.contas.length ? E.contas.map(function (x) {
          return '<div class="line"><div><h3>' + esc(x.nome || x.login) +
            '</h3><p class="muted">' + esc(x.login) + ' · ' + esc(x.admin ? 'administrador' : 'operador') +
            (x.primeiroAcessoPendente ? ' · primeiro acesso pendente' : ' · senha definida') +
            '</p></div><div class="row">' +
            (x.primeiroAcessoPendente && !x.admin
              ? '<button type="button" class="btn primary" ' +
                'data-action="conta-convidar" data-login="' + esc(x.login) +
                '">Gerar convite</button>'
              : '') +
            '<button type="button" class="btn secondary" ' +
            'data-action="conta-resetar" data-login="' + esc(x.login) +
            '">Resetar senha</button></div></div>';
        }).join('') : '<p class="muted">Nenhuma conta listada pelo servidor.</p>') +
        '<p class="tiny">O código de convite vale por 7 dias, aparece uma única vez e gerar um novo invalida o anterior.</p>'
        : '<p class="muted">Sua conta opera somente o seu ambiente, grupos e credenciais.</p>') +
      '</section>';
  }
  function integracoes() {
    var cred = E.credenciais || {};
    var shopee = E.shopeeStatus || {};
    var oauth = E.oauthStatus || {};
    var mlInd = A.mlIndicadores();
    function linhaMl(titulo, ind) {
      return '<div class="line"><div><h3>' + esc(titulo) + '</h3>' +
        '<p class="muted">' + esc(ind.detalhe) + '</p></div>' +
        A.statusHtml(ind.rotulo, ind.tom) + '</div>';
    }
    return '<div class="stack">' +
      '<section class="card"><div class="card-head"><h2>Shopee</h2>' +
      A.statusHtml((shopee.conectada || shopee.conectado || shopee.configurada) ? 'Conectada' : 'Não conectada',
        (shopee.conectada || shopee.conectado || shopee.configurada) ? 'ok' : 'pending') + '</div>' +
      '<p class="muted">Credenciais próprias desta conta, guardadas criptografadas no servidor. ' +
      'Nunca envie App ID ou Secret pelo chat.</p>' +
      '<form data-form="shopee-conectar" class="form-grid">' +
      '<div class="field"><label for="shopee-app">App ID</label>' +
      '<input id="shopee-app" name="appId" autocomplete="off" required></div>' +
      '<div class="field"><label for="shopee-secret">Secret</label>' +
      '<input id="shopee-secret" name="secret" type="password" autocomplete="new-password" required></div>' +
      '<div class="row wide"><button type="submit" class="btn primary">Conectar Shopee</button>' +
      ((shopee.propria || shopee.conectada) ? '<button type="button" class="btn danger-btn" data-action="shopee-remover">Remover Shopee</button>' : '') +
      '</div></form></section>' +
      '<section class="card"><div class="card-head"><h2>Mercado Livre e Amazon</h2>' +
      A.statusHtml(mlInd.operacionalOk ? 'ML operacional'
          : (cred.mlEtiqueta || cred.mlCookie) ? 'ML não comprovado' : 'ML pendente',
        mlInd.operacionalOk ? 'ok' : 'pending') + '</div>' +
      linhaMl('Sessão / cookie', mlInd.sessao) +
      linhaMl('OAuth (leitura oficial)', mlInd.oauth) +
      linhaMl('Integração operacional (createLink/titularidade)', mlInd.operacional) +
      '<p class="muted">Salvo nesta conta: etiqueta ' +
      esc(cred.mlEtiquetaMascarada || 'não cadastrada') + ' · cookie ' +
      esc(cred.mlCookieMascarado || 'não cadastrado') + ' · Amazon ' +
      esc(cred.amazonTagMascarada || 'não cadastrada') +
      '. Valores completos nunca são exibidos.</p>' +
      '<form data-form="credenciais-salvar" class="form-grid">' +
      '<div class="field"><label for="ml-etiqueta">Etiqueta do Hub</label>' +
      '<input id="ml-etiqueta" name="mlEtiqueta" autocomplete="off" ' +
      'placeholder="Preencha só para trocar"></div>' +
      '<div class="field wide"><label for="ml-cookie">Cookie da sessão</label>' +
      '<textarea id="ml-cookie" name="mlCookie" rows="3" autocomplete="off" ' +
      'placeholder="Cole somente aqui, nunca no chat"></textarea></div>' +
      '<div class="field"><label for="amazon-tag">Tag Amazon</label>' +
      '<input id="amazon-tag" name="amazonTag" autocomplete="off" ' +
      'placeholder="Preencha só para trocar"></div>' +
      '<div class="row wide"><button type="submit" class="btn primary">Salvar credenciais</button>' +
      '<button type="button" class="btn secondary" data-action="ml-testar">Testar Mercado Livre</button>' +
      '<a class="btn secondary" href="/api/coletor-cookie-ml.zip">Baixar coletor de cookie</a></div>' +
      '</form>' +
      (A.ehAdmin() ? '<div class="line" style="margin-top:14px"><div><h3>OAuth Mercado Livre</h3>' +
        '<p class="muted">' + ((oauth.autorizado || oauth.conectado)
          ? 'Autorizado para a conta administradora (leitura oficial). Não comprova sessão/cookie nem o link da conta.'
          : 'Ainda não autorizado.') + '</p></div><div class="row">' +
        ((oauth.autorizado || oauth.conectado)
          ? '<button type="button" class="btn danger-btn" data-action="oauth-desconectar">Desconectar OAuth</button>'
          : '<a class="btn primary" href="/api/mercadolivre/oauth/autorizar">Autorizar Mercado Livre</a>') +
        '</div></div>' : '') +
      '</section></div>';
  }
  function whatsapp() {
    var st = E.waStatus || {};
    var meu = E.meuWa || {};
    var qrAdmin = st.qr ? '<img class="qr" alt="QR Code do WhatsApp" src="' +
      esc(st.qr) + '">' : '';
    var qrMeu = meu.qr && meu.fase === 'qr' && !meu.conectado
      ? '<img class="qr" alt="QR Code do meu WhatsApp" src="' + esc(meu.qr) + '">' : '';
    var estadoQrTexto = meu.conectado ? 'Conectado.'
      : meu.fase === 'aguardando-qr' ? 'Aguardando QR…'
      : meu.fase === 'qr' ? 'Escaneie o QR com seu WhatsApp.'
      : meu.fase === 'encerrada'
        ? 'Tentativa encerrada. Toque em Conectar para tentar novamente.' : '';
    var pilotoQr = E.homologacao && meu.aceiteRisco &&
      ((E.conta && E.conta.login === 'lucas-teste') || E.excecaoConexaoPermitida || meu.excecaoConexaoPermitida);
    return '<div class="stack">' +
      (E.homologacao ? '<div class="notice">' + (pilotoQr
        ? 'Homologação: exceção temporária para conectar o WhatsApp individual por QR. ' +
          'Disparos reais continuam bloqueados; nenhum WhatsApp oficial é conectado aqui.'
        : 'Homologação: conexão de WhatsApp bloqueada. ' +
          'Use o Laboratório de Testes; nenhum WhatsApp oficial é conectado aqui.') + '</div>' : '') +
      (A.ehAdmin() ? '<section class="card"><div class="card-head"><h2>WhatsApp principal</h2>' +
        A.statusHtml(st.conectado ? 'Conectado' : 'Desconectado',
          st.conectado ? 'ok' : 'pending') + '</div>' +
        '<p class="muted">Destino configurado: ' + esc(st.grupoNome || 'nenhum') +
        ' · ' + esc(st.enviadosHoje || 0) + '/' + esc(st.limiteDiario || 0) +
        ' hoje · intervalo ' + esc(st.intervaloSegundos || 45) + 's.</p>' +
        (st.ultimoErro ? '<div class="alert" role="alert">' + esc(st.ultimoErro) + '</div>' : '') +
        qrAdmin +
        '<div class="row" style="margin-top:14px">' +
        '<button type="button" class="btn primary" data-action="wa-conectar"' +
        (E.homologacao ? ' disabled' : '') + '>Conectar / mostrar QR</button>' +
        '<button type="button" class="btn danger-btn" data-action="wa-desconectar">Desconectar</button>' +
        '<button type="button" class="btn secondary" data-action="atualizar-operacao">Atualizar estado</button></div>' +
        '<div class="field" style="margin-top:14px"><label for="cfg-limite-diario">Limite diário de envios (padrão)</label>' +
        '<input id="cfg-limite-diario" type="number" min="1" max="400" value="' + esc(st.limiteDiario || 100) + '" data-change="lote-limite"></div>' +
        [['lucas-barbara','Lucas-Bárbara'],['patricia','Patrícia'],['mariana','Mariana'],['rafael','Rafael']].map(function (c) {
          var v = (st.limitesPorOperador && st.limitesPorOperador[c[0]]) || st.limiteDiario || 100;
          var hoje = (st.contadoresDiarios && st.contadoresDiarios[c[0]]) || 0;
          return '<div class="field"><label>Limite diário — ' + c[1] + ' (' + esc(hoje) + ' enviados hoje)</label>' +
            '<input type="number" min="1" max="400" value="' + esc(v) + '" data-change="lote-limite-operador" data-conta="' + c[0] + '"></div>';
        }).join('') +
        '<p class="tiny">Alteração de limite vale a partir do próximo lote; lote em andamento mantém o limite com que começou e os envios já feitos hoje são preservados.</p>' +
        '<p class="tiny">O QR é lido uma vez na conexão. Se a sessão cair, o painel avisa e pede novo QR, sem reconectar em repetição.</p></section>' : '') +
      '<section class="card"><div class="card-head"><h2>Meu WhatsApp</h2>' +
      A.statusHtml(meu.conectado ? 'Conectado' : 'Desconectado',
        meu.conectado ? 'ok' : 'pending') + '</div>' +
      '<p class="muted">Ambiente separado desta conta: seus grupos, seu QR e sua comissão.</p>' +
      (!meu.aceiteRisco
        ? '<div class="alert" role="alert">A conexão usa modelo não oficial e pode gerar ' +
          'restrição ou banimento do número. Continue somente se você aceita esse risco.</div>' +
          '<button type="button" class="btn primary" data-action="meu-wa-aceitar">Entendi e aceito o risco</button>'
        : qrMeu + (estadoQrTexto ? '<p class="muted" role="status">' + estadoQrTexto + '</p>' : '') + '<div class="row" style="margin-top:14px">' +
          '<button type="button" class="btn primary" data-action="meu-wa-conectar"' +
          (E.homologacao && !pilotoQr ? ' disabled' : '') + '>Conectar meu WhatsApp</button>' +
          '<button type="button" class="btn secondary" data-action="atualizar-operacao">Atualizar grupos</button>' +
          (meu.bloqueado401 ? '<button type="button" class="btn danger-btn" data-action="meu-wa-redefinir">Redefinir minha sessão</button>' : '') + '</div>' +
          (meu.bloqueado401 ? '<p class="muted">Sessão inválida (401). Redefina somente a sua sessão para conectar novamente.</p>' : '') +
          ((meu.grupos || []).length ? '<h3 style="margin-top:16px">Meus grupos</h3>' +
            meu.grupos.map(function (g) {
              var jid = g.jid || g.id;
              var destino = (meu.destinos || []).some(function (d) {
                return (d.jid || d) === jid;
              });
              return '<div class="line"><div><h3>' + esc(g.nome) + '</h3>' +
                '<p class="muted">' + esc(g.participantes || 0) + ' participantes</p></div>' +
                (destino ? A.statusHtml('Destino', 'ok') : '') + '</div>';
            }).join('') : '<p class="muted">Nenhum grupo carregado ainda.</p>')) +
      '</section></div>';
  }
  function previaModeloTexto(m) {
    // Mesma ordem do motor (montarMensagem): cabecalho, produto,
    // De, Por, link, rodape, urgencia, convite por ultimo.
    // Urgencia vazia explicita e respeitada; convite aparece com
    // texto ou somente com links, em bloco unico.
    var partes = [];
    if (m.cabecalho) partes.push(m.cabecalho);
    partes.push('*Produto de exemplo*', '~De R$ 99,90~', 'Por *R$ 49,90* (50% OFF)',
      'https://exemplo.invalid/produto');
    if (m.rodape) partes.push(m.rodape);
    var urgencia = m.urgencia === undefined
      ? 'Esta oferta pode acabar a qualquer momento!' : m.urgencia;
    if (urgencia) partes.push('_' + urgencia + '_');
    var linksConvite = (m.conviteLinks || []).filter(Boolean);
    if (m.conviteAtivo && (m.conviteTexto || linksConvite.length)) {
      partes.push([m.conviteTexto].concat(linksConvite)
        .filter(Boolean).join('\n'));
    }
    return partes.join('\n\n');
  }
  function modelos() {
    var m = modeloEditando || {};
    return '<div class="stack"><section class="card">' +
      '<div class="card-head"><h2>Modelos de mensagens</h2>' +
      '<button type="button" class="btn primary" data-action="modelo-novo">＋ Novo modelo</button></div>' +
      (E.modeloAviso ? '<div class="alert" role="alert">' + esc(E.modeloAviso) + '</div>' : '') +
      (E.modelos.length ? E.modelos.map(function (x) {
        return '<div class="line"><div><h3>' + esc(x.nome) +
          (x.padrao ? ' · padrão' : '') + '</h3><p class="muted">Versão ' +
          esc(x.versao) + ' · atualizado ' + A.dataHora(x.atualizadoEm) + '</p></div>' +
          '<div class="row">' +
          (x.padrao ? '' : '<button type="button" class="btn secondary" data-action="modelo-padrao" data-id="' +
            esc(x.id) + '">Tornar padrão</button>') +
          '<button type="button" class="btn secondary" data-action="modelo-editar" data-id="' +
          esc(x.id) + '">Editar</button>' +
          '<button type="button" class="btn secondary" data-action="modelo-duplicar" data-id="' +
          esc(x.id) + '">Duplicar</button>' +
          '<button type="button" class="btn danger-btn" data-action="modelo-remover" data-id="' +
          esc(x.id) + '">Excluir</button></div></div>';
      }).join('') : A.vazio('Nenhum modelo cadastrado',
        'Sem modelo, o formato padrão aprovado continua disponível em Lotes.')) +
      '</section>' +
      (modeloEditando ? '<section class="card"><div class="card-head"><h2>' +
        (m.id ? 'Editar modelo' : 'Novo modelo') + '</h2></div>' +
        '<form data-form="modelo-salvar" class="form-grid">' +
        '<div class="field wide"><label for="modelo-nome">Nome</label>' +
        '<input id="modelo-nome" name="nome" required value="' + esc(m.nome || '') + '"></div>' +
        '<div class="field wide"><label for="modelo-cabecalho">Cabeçalho</label>' +
        '<textarea id="modelo-cabecalho" name="cabecalho" rows="2" data-input="modelo-campo">' +
        esc(m.cabecalho || '') + '</textarea></div>' +
        '<div class="field wide"><label for="modelo-rodape">Rodapé</label>' +
        '<textarea id="modelo-rodape" name="rodape" rows="2" data-input="modelo-campo">' +
        esc(m.rodape || '') + '</textarea></div>' +
        '<div class="field wide"><label for="modelo-urgencia">Urgência</label>' +
        '<input id="modelo-urgencia" name="urgencia" data-input="modelo-campo" value="' +
        esc(m.id ? (m.urgencia || '') : (m.urgencia === undefined ? 'Esta oferta pode acabar a qualquer momento!' : m.urgencia)) + '"></div>' +
        '<label class="checkline"><input type="checkbox" name="conviteAtivo" data-change="modelo-convite"' +
        (m.conviteAtivo ? ' checked' : '') + '>Convite de grupo/rede social</label>' +
        '<label class="checkline"><input type="checkbox" name="padrao"' +
        (m.padrao ? ' checked' : '') + '>Modelo padrão</label>' +
        '<div class="field wide"><label for="modelo-convite">Texto do convite</label>' +
        '<textarea id="modelo-convite" name="conviteTexto" rows="2" data-input="modelo-campo">' +
        esc(m.conviteTexto || '') + '</textarea></div>' +
        [0, 1, 2].map(function (i) {
          return '<div class="field"><label for="modelo-link-' + i + '">Link do convite ' +
            (i + 1) + '</label><input id="modelo-link-' + i + '" name="conviteLink' + i +
            '" type="url" data-input="modelo-campo" value="' +
            esc((m.conviteLinks || [])[i] || '') + '" placeholder="https://…"></div>';
        }).join('') +
        '<div class="field wide"><label>Prévia em tempo real</label>' +
        '<div class="preview" id="modelo-previa">' + esc(previaModeloTexto(m)) + '</div>' +
        '<p class="tiny">Preço, desconto, cupom e link de afiliado são exclusivos do motor central ' +
        'e não podem ser escritos no modelo.</p></div>' +
        '<div class="modal-actions wide"><button type="button" class="btn secondary" ' +
        'data-action="modelo-cancelar">Cancelar</button>' +
        '<button type="submit" class="btn primary">Salvar modelo</button></div></form></section>' : '') +
      '</div>';
  }
  function seguranca() {
    var bloqueio = { ativo: E.bloqueioGlobal === true };
    return '<section class="card"><div class="card-head"><h2>Segurança</h2></div>' +
      '<div class="line"><div><h3>Conta</h3><p class="muted">' +
      esc(E.conta ? E.conta.login : '') + ' · ' + esc(E.conta && E.conta.admin ? 'administrador' : 'operador') +
      '</p></div><a class="btn secondary" href="/logout">Sair</a></div>' +
      '<div class="line"><div><h3>Bloqueio global de disparos</h3>' +
      '<p class="muted">' + (bloqueio.ativo
        ? 'Ativo: nenhum disparo real sai.' : 'Inativo.') + '</p></div>' +
      (A.ehAdmin()
        ? '<button type="button" class="btn ' + (bloqueio.ativo ? 'primary' : 'danger-btn') +
          '" data-action="bloqueio-global">' +
          (bloqueio.ativo ? 'Liberar disparos' : 'Bloquear disparos') + '</button>'
        : A.statusHtml(bloqueio.ativo ? 'Bloqueado' : 'Liberado',
            bloqueio.ativo ? 'err' : 'ok')) +
      '</div><p class="muted">Credenciais ficam mascaradas, por conta, e nunca aparecem ' +
      'em tela, chat ou registro.</p></section>';
  }
  function backup() {
    return '<section class="card"><div class="card-head"><h2>Backup</h2></div>' +
      (A.ehAdmin()
        ? '<div class="line"><div><h3>Backup operacional</h3>' +
          '<p class="muted">Arquivo sensível do servidor. Guarde fora do aparelho e nunca compartilhe.</p></div>' +
          '<button type="button" class="btn primary" data-action="backup-baixar">Baixar backup</button></div>'
        : '<p class="muted">O backup operacional é restrito ao administrador.</p>') +
      '<div class="line"><div><h3>Backup da fila deste aparelho</h3>' +
      '<p class="muted">Exporta somente a fila salva localmente; não substitui o backup operacional.</p></div>' +
      '<div class="row"><button type="button" class="btn secondary" data-action="fila-exportar">Exportar fila</button>' +
      '<label class="btn secondary">Importar fila<input type="file" accept=".json,application/json" ' +
      'data-change="fila-importar" hidden></label></div></div></section>';
  }
  function paginaConfig() {
    var conteudo = E.configSecao === 'conta' ? conta() :
      E.configSecao === 'integracoes' ? integracoes() :
      E.configSecao === 'whatsapp' ? whatsapp() :
      E.configSecao === 'modelos' ? modelos() :
      E.configSecao === 'seguranca' ? seguranca() :
      E.configSecao === 'backup' ? backup() : aparencia();
    return A.cabecalhoPagina('Configurações', 'Aparência, integrações e segurança da sua conta') +
      '<div class="grid settings-grid">' + nav() + '<div>' + conteudo + '</div></div>';
  }
  async function recarregarModelos() {
    var r = await A.api('/api/modelos-mensagens');
    E.modelos = r.modelos || [];
    E.modeloInvalido = false;
    E.modeloAviso = '';
    var salvo = A.lerPreferencia('affiliatesyncModeloLoteEscolha', '');
    if (salvo) {
      try { A.aplicarEscolhaModelo(JSON.parse(salvo)); } catch (e) {}
    }
  }


  function montarBackupFilaAparelho(entrada) {
    entrada = entrada || {};
    var camposProduto = ['itemId', 'catalogoId', 'shopId', 'productName', 'titulo', 'nome',
      'price', 'priceMin', 'priceMax', 'preco', 'precoCentavos', 'precoAntigoCentavos',
      'imageUrl', 'imagem', 'offerLink', 'productLink', 'linkAfiliado', 'link',
      'shopName', 'loja', 'ratingStar', 'sales', 'marketplace', 'plataforma',
      'anuncioId', 'variacaoId', 'cupom'];
    var fila = (Array.isArray(entrada.fila) ? entrada.fila : []).map(function (item) {
      var produto = {};
      var origem = item.p || item.oferta || {};
      camposProduto.forEach(function (campo) {
        if (origem[campo] !== undefined) produto[campo] = origem[campo];
      });
      return {
        p: produto,
        msg: item.msg || item.mensagem || '',
        estado: item.estado || 'pendente',
        criadaEm: item.criadaEm || null,
        selecionada: Boolean(item.selecionada),
        selecionadaEm: item.selecionadaEm || null,
        aprovacaoId: item.aprovacaoId || null,
        aprovacaoVersao: item.aprovacaoVersao || null,
        precoSnapshot: item.precoSnapshot || null,
        mensagemAprovada: item.mensagemAprovada || null
      };
    });
    var contagens = { total: fila.length, selecionadas: 0, pendentes: 0,
      enviando: 0, enviadas: 0, erros: 0, outrosEstados: 0 };
    fila.forEach(function (item) {
      if (item.selecionada) contagens.selecionadas++;
      if (item.estado === 'pendente') contagens.pendentes++;
      else if (item.estado === 'enviando') contagens.enviando++;
      else if (item.estado === 'enviada') contagens.enviadas++;
      else if (item.estado === 'erro') contagens.erros++;
      else contagens.outrosEstados++;
    });
    return {
      tipo: 'affiliatesync-fila-aparelho', versao: 1,
      exportadoEm: entrada.exportadoEm || new Date().toISOString(),
      origem: 'fila-local',
      conta: entrada.conta ? {
        id: entrada.conta.id || entrada.conta.login || null,
        nome: entrada.conta.nome || null
      } : null,
      agendamento: entrada.agendamento && entrada.agendamento.horario ? {
        horario: entrada.agendamento.horario,
        alertado: Boolean(entrada.agendamento.alertado)
      } : null,
      intervaloSegundos: entrada.intervaloSegundos == null
        ? null : Number(entrada.intervaloSegundos),
      contagens: contagens, fila: fila
    };
  }
  function nomeArquivoBackupFila(data) {
    function dois(n) { return String(n).padStart(2, '0'); }
    return 'affiliatesync-fila-aparelho-' + data.getFullYear() +
      dois(data.getMonth() + 1) + dois(data.getDate()) + '-' +
      dois(data.getHours()) + dois(data.getMinutes()) + '.json';
  }

  A.registrarPagina('config', paginaConfig);
  A.registrarAcoes({
    'limpar-estado-local': function () { modeloEditando = null; },
    'config-secao': function (btn) { E.configSecao = btn.dataset.valor; A.render(); },
    'tema': function (btn) {
      A.definirAparencia({ tema: btn.dataset.valor });
      A.render();
    },
    'change:fonte': function (campo) {
      try {
        A.definirAparencia({ fonte: campo.value });
      } catch (e) {
        campo.value = E.aparencia.fonte;
        throw e;
      }
    },
    'change:tamanho': function (campo) {
      try {
        A.definirAparencia({ tamanho: campo.value });
      } catch (e) {
        campo.value = E.aparencia.tamanho;
        throw e;
      }
    },
    'conta-convidar': async function (btn) {
      var ok = await A.confirmar('Gerar convite?',
        'Um novo código para ' + btn.dataset.login +
        ' invalida o código anterior e vale por 7 dias.', 'Gerar convite');
      if (!ok) return;
      var r = await A.api('/api/contas/convite', 'POST', { usuario: btn.dataset.login });
      A.aviso('Convite criado',
        'Login: ' + r.login + '\nCódigo de primeiro acesso: ' + r.codigoConvite +
        '\nEntregue somente à pessoa. O código não será mostrado novamente.');
    },
    'conta-resetar': async function (btn) {
      var ok = await A.confirmar('Resetar senha?',
        'A senha atual de ' + btn.dataset.login + ' deixará de funcionar.',
        'Resetar senha');
      if (!ok) return;
      await A.api('/api/contas/resetar', 'POST', { usuario: btn.dataset.login });
      var r2 = await A.api('/api/contas');
      E.contas = r2.contas || [];
      A.render();
      A.aviso('Senha resetada',
        'Gere um convite para ' + btn.dataset.login +
        ' criar uma nova senha no primeiro acesso.');
    },
    'form:shopee-conectar': async function (form) {
      var d = Object.fromEntries(new FormData(form));
      await A.api('/api/minha-shopee/conectar', 'POST', d);
      E.shopeeStatus = await A.api('/api/shopee/status');
      form.reset();
      A.toast('Shopee conectada nesta conta.');
      A.render();
    },
    'shopee-remover': async function () {
      var ok = await A.confirmar('Remover Shopee?',
        'As credenciais Shopee desta conta serão removidas do servidor.', 'Remover');
      if (!ok) return;
      await A.api('/api/minha-shopee/remover', 'POST', {});
      E.shopeeStatus = await A.api('/api/shopee/status');
      A.render();
    },
    'form:credenciais-salvar': async function (form) {
      var d = Object.fromEntries(new FormData(form));
      var corpo = {};
      ['mlEtiqueta', 'mlCookie', 'amazonTag'].forEach(function (campo) {
        if (String(d[campo] || '').trim()) corpo[campo] = String(d[campo]).trim();
      });
      if (!Object.keys(corpo).length) {
        throw new Error('Preencha pelo menos um campo para salvar.');
      }
      var r = await A.api('/api/minhas-credenciais', 'POST', corpo);
      E.credenciais = r.status || r.credenciais || r;
      if (corpo.mlCookie || corpo.mlEtiqueta) E.mlSessaoStatus = null;
      if (A.atualizarComprovacaoMl) await A.atualizarComprovacaoMl();
      form.reset();
      A.toast('Credenciais salvas com segurança.');
      A.render();
    },
    'ml-testar': async function () {
      var r = await A.api('/api/minhas-credenciais/testar-ml', 'POST', {});
      E.mlSessaoStatus = r;
      A.render();
      A.aviso('Mercado Livre — sessão/cookie', r.mensagem || (r.sessaoAtiva
        ? 'Sessão ativa. Isso não comprova etiqueta nem o link da conta.'
        : 'Não foi possível confirmar a sessão.'));
    },
    'oauth-desconectar': async function () {
      var ok = await A.confirmar('Desconectar OAuth?',
        'A autorização oficial do Mercado Livre será removida.', 'Desconectar');
      if (!ok) return;
      await A.api('/api/mercadolivre/oauth/desconectar', 'POST', {});
      E.oauthStatus = { autorizado: false, conectado: false };
      A.render();
    },
    'wa-conectar': async function () {
      var st = await A.api('/api/whatsapp-auto/config', 'POST', { enabled: true });
      E.waStatus = st;
      E.waStatus = await A.api('/api/whatsapp-auto/conectar', 'POST', {});
      A.toast('Se aparecer QR, leia uma vez com o WhatsApp principal.');
      A.render();
    },
    'wa-desconectar': async function () {
      var ok = await A.confirmar('Desconectar WhatsApp principal?',
        'Novos disparos param até conectar novamente.', 'Desconectar');
      if (!ok) return;
      E.waStatus = await A.api('/api/whatsapp-auto/desconectar', 'POST', {});
      A.render();
    },
    'meu-wa-aceitar': async function () {
      await A.api('/api/meu-whatsapp/aceite', 'POST', { aceite: true });
      E.meuWa = await A.api('/api/meu-whatsapp');
      A.toast('Risco aceito. Agora você pode conectar seu WhatsApp.');
      A.render();
    },
    'meu-wa-conectar': async function () {
      E.meuWa = Object.assign({}, E.meuWa, { qr: null, fase: 'aguardando-qr', conectado: false });
      A.render();
      iniciarConsultaQr();
      try {
        await A.api('/api/meu-whatsapp/conectar', 'POST', {});
      } catch (e) {
        pararConsultaQr();
        E.meuWa = Object.assign({}, E.meuWa, { qr: null, fase: 'encerrada' });
        A.render();
        throw e;
      }
    },
    'meu-wa-redefinir': async function () {
      var ok = await A.confirmar('Redefinir minha sessão?',
        'Somente a sessão do seu WhatsApp individual será apagada. Conta, aceite e filas são preservados.', 'Redefinir');
      if (!ok) return;
      E.meuWa = await A.api('/api/meu-whatsapp/redefinir-sessao', 'POST', { confirmacao: true });
      A.toast('Sessão redefinida. Toque em Conectar para novo QR.');
      A.render();
    },
    'modelo-novo': function () {
      modeloEditando = {
        nome: '', cabecalho: '', rodape: '',
        urgencia: 'Esta oferta pode acabar a qualquer momento!',
        conviteAtivo: false, conviteTexto: '', conviteLinks: [], padrao: false
      };
      A.render();
    },
    'modelo-editar': function (btn) {
      var m = E.modelos.find(function (x) { return x.id === btn.dataset.id; });
      modeloEditando = m ? JSON.parse(JSON.stringify(m)) : null;
      A.render();
    },
    'modelo-cancelar': function () { modeloEditando = null; A.render(); },
    'input:modelo-campo': function () {
      var form = document.querySelector('[data-form="modelo-salvar"]');
      var previa = document.getElementById('modelo-previa');
      if (!form || !previa) return;
      var d = Object.fromEntries(new FormData(form));
      previa.textContent = previaModeloTexto({
        cabecalho: d.cabecalho, rodape: d.rodape, urgencia: d.urgencia,
        conviteAtivo: d.conviteAtivo === 'on', conviteTexto: d.conviteTexto,
        conviteLinks: [d.conviteLink0, d.conviteLink1, d.conviteLink2]
          .map(function (l) { return String(l || '').trim(); }).filter(Boolean)
      });
    },
    'change:modelo-convite': function () {
      var acao = A.acoes['input:modelo-campo'];
      if (acao) acao();
    },
    'form:modelo-salvar': async function (form) {
      var d = Object.fromEntries(new FormData(form));
      var corpo = {
        nome: d.nome.trim(), cabecalho: d.cabecalho.trim(),
        rodape: d.rodape.trim(), urgencia: d.urgencia.trim(),
        conviteAtivo: d.conviteAtivo === 'on',
        conviteTexto: d.conviteTexto.trim(),
        conviteLinks: [d.conviteLink0, d.conviteLink1, d.conviteLink2]
          .map(function (l) { return String(l || '').trim(); }).filter(Boolean)
      };
      if (modeloEditando && modeloEditando.id) {
        corpo.versaoEsperada = modeloEditando.versao;
        if (Boolean(d.padrao === 'on') !== Boolean(modeloEditando.padrao)) {
          corpo.padrao = d.padrao === 'on';
          corpo.padraoEsperado = Boolean(modeloEditando.padrao);
        }
        await A.api('/api/modelos-mensagens/' +
          encodeURIComponent(modeloEditando.id), 'PUT', corpo);
      } else {
        corpo.padrao = d.padrao === 'on';
        await A.api('/api/modelos-mensagens', 'POST', corpo);
      }
      modeloEditando = null;
      await recarregarModelos();
      A.toast('Modelo salvo.');
      A.render();
    },
    'modelo-padrao': async function (btn) {
      await A.api('/api/modelos-mensagens/' + encodeURIComponent(btn.dataset.id) +
        '/padrao', 'POST', {});
      await recarregarModelos();
      A.toast('Modelo padrão atualizado.');
      A.render();
    },
    'modelo-duplicar': async function (btn) {
      await A.api('/api/modelos-mensagens/' + encodeURIComponent(btn.dataset.id) +
        '/duplicar', 'POST', {});
      await recarregarModelos();
      A.toast('Modelo duplicado.');
      A.render();
    },
    'modelo-remover': async function (btn) {
      var ok = await A.confirmar('Excluir modelo?',
        'Ofertas já aprovadas não mudam. Novas aprovações não usarão este modelo.',
        'Excluir');
      if (!ok) return;
      await A.api('/api/modelos-mensagens/' + encodeURIComponent(btn.dataset.id), 'DELETE');
      await recarregarModelos();
      A.toast('Modelo excluído.');
      A.render();
    },
    'bloqueio-global': async function () {
      var ativo = E.bloqueioGlobal === true;
      var ok = await A.confirmar(ativo ? 'Liberar disparos?' : 'Bloquear disparos?',
        ativo ? 'Disparos reais voltam a ser permitidos pelas demais proteções.'
          : 'Nenhum disparo real sairá enquanto o bloqueio estiver ativo.',
        ativo ? 'Liberar' : 'Bloquear');
      if (!ok) return;
      var r = await A.api('/api/disparos/bloqueio-global', 'POST', { bloqueado: !ativo });
      E.bloqueioGlobal = Boolean(r.bloqueioGlobal);
      A.render();
    },
    'backup-baixar': async function () {
      var resposta = await fetch('/api/backup/semanal', { credentials: 'same-origin' });
      if (!resposta.ok) {
        var dados = await resposta.json().catch(function () { return {}; });
        throw new Error(dados.erro || 'Não foi possível baixar o backup.');
      }
      var blob = await resposta.blob();
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'backup-affiliatesync.json';
      a.click();
      URL.revokeObjectURL(url);
      A.toast('Backup baixado. Guarde como arquivo secreto.');
    },
    'fila-exportar': function () {
      var backupFila = montarBackupFilaAparelho({
        fila: E.fila, conta: E.conta,
        agendamento: A.lerJson('affiliatesyncLoteAgendadoV1', {}),
        intervaloSegundos: E.waStatus ? E.waStatus.intervaloSegundos : null
      });
      A.baixar(nomeArquivoBackupFila(new Date()),
        JSON.stringify(backupFila, null, 2), 'application/json');
    },
    'change:fila-importar': async function (campo) {
      var arquivo = campo.files && campo.files[0];
      if (!arquivo) return;
      var dados = JSON.parse(await arquivo.text());
      var lista = Array.isArray(dados) ? dados : dados.fila;
      if (!Array.isArray(lista)) throw new Error('Arquivo de fila inválido.');
      var contaArquivo = dados && dados.conta &&
        (dados.conta.id || dados.conta.login);
      var contaAtual = E.conta && (E.conta.id || E.conta.login);
      if (contaArquivo && contaAtual &&
          String(contaArquivo).toLowerCase() !== String(contaAtual).toLowerCase()) {
        throw new Error('Este backup é de outra conta e não pode ser importado aqui.');
      }
      var ok = await A.confirmar('Importar fila?',
        lista.length + ' item(ns) substituirão a fila salva desta conta.', 'Importar');
      if (!ok) return;
      A.salvarFilaLocal(lista);
      await A.salvarFilaAgora();
      A.toast('Fila importada e salva no servidor.');
      A.render();
    }
  });

  var parametros = new URLSearchParams(location.search);
  if (parametros.has('ml_oauth')) {
    E.pagina = 'config';
    E.configSecao = 'integracoes';
    history.replaceState({}, '', location.pathname);
    setTimeout(function () {
      A.aviso('Mercado Livre', parametros.get('ml_oauth') === 'ok'
        ? 'OAuth autorizado com sucesso (leitura oficial). Sessão/cookie e link da conta são indicadores separados.'
        : 'A autorização OAuth não foi concluída.');
    }, 800);
  }
  window.AffiliateSyncConfiguracoes = { previaModeloTexto: previaModeloTexto, montarBackupFilaAparelho: montarBackupFilaAparelho, nomeArquivoBackupFila: nomeArquivoBackupFila };
})();
