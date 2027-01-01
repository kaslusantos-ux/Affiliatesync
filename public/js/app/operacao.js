'use strict';
/* OS-001D integral — Operação: Dashboard, Garimpo/Ofertas,
   Gerador contextual, Lotes e Laboratório de Testes.
   Estrutura e componentes do protótipo 00c6895 ligados aos
   contratos reais existentes. Seleção/salvamento nunca aprova;
   aprovação exige prévia integral registrada no servidor. */
(function () {
  var A = window.AffiliateSyncApp;
  var E = A.estado;
  var esc = A.esc;

  function cuponsLocais() {
    var lista = A.lerJson('affiliatesyncCuponsReaisV1', []);
    if (!Array.isArray(lista)) return [];
    var hoje = new Date().toISOString().slice(0, 10);
    return lista.map(function (c, i) {
      return {
        id: c.id || ('cupom-' + i), codigo: c.codigo || c.code || '',
        descricao: c.descricao || c.description || c.desc || '',
        marketplace: c.marketplace || c.loja || c.market || 'Shopee',
        validade: c.validade || c.validUntil || c.valid || '',
        favorito: Boolean(c.favorito || c.fav), pausado: Boolean(c.pausado)
      };
    }).filter(function (c) {
      return c.codigo && !c.pausado && !(c.validade && c.validade < hoje);
    });
  }
  function marketplaceCupom(c) {
    var m = String((c && c.marketplace) || '').toLowerCase();
    if (/mercado|meli|^ml$/.test(m)) return 'mercadolivre';
    if (/amazon/.test(m)) return 'amazon';
    return 'shopee';
  }
  function cupomSelecionadoInfo() {
    if (!E.cupomSelecionado) return null;
    var lista = cuponsLocais();
    return lista.find(function (c) {
      return String(c.id) === String(E.cupomSelecionado) ||
        c.codigo === E.cupomSelecionado;
    }) || null;
  }
  function cupomParaProduto(p) {
    var c = cupomSelecionadoInfo();
    if (!c) return null;
    var hoje = new Date().toISOString().slice(0, 10);
    if (!c.validade || c.validade < hoje) return null;
    if (marketplaceCupom(c) !== A.marketplaceProduto(p)) return null;
    return {
      codigo: c.codigo,
      info: { codigo: c.codigo, marketplace: marketplaceCupom(c),
        usuario: E.conta ? E.conta.login : null, validade: c.validade }
    };
  }
  function scoreShopee(p) {
    var comissao = Number(p.commissionRate || 0) * 100;
    var avaliacao = Number(p.ratingStar || p.rating || 0);
    var vendas = Math.min(Number(p.sales || p.vendas || 0), 10000) / 10000 * 20;
    var desconto = Number(p.priceDiscountRate || 0) * 0.3;
    if (!comissao && !avaliacao && !vendas && !desconto) return null;
    return Math.round(Math.min(100, comissao * 2 + avaliacao * 8 + vendas + desconto));
  }
  function comissaoTexto(p) {
    var m = A.marketplaceProduto(p);
    if (m === 'shopee') {
      if (p.commissionRate) return (Math.floor(Number(p.commissionRate) * 10000) / 100).toFixed(2).replace('.', ',').replace(/,?0+$/, '') + '%';
      if (p.commissionCentavos) return A.moedaCentavos(p.commissionCentavos);
      return 'sem dados';
    }
    if (m === 'mercadolivre') return 'ver no Hub';
    return 'sem dados';
  }
  // Elegibilidade unica do Garimpo: bloqueado (selecionavel=false,
  // titularidade nao comprovada ou motivo de bloqueio) nunca entra
  // na selecao, no contador, no botao coletivo nem na fila.
  function produtoElegivelGarimpo(p) {
    return Boolean(p && p.selecionavel !== false &&
      p.titularidadeComprovada !== false && !p.motivoBloqueio &&
      A.tituloProduto(p) && A.linkProduto(p) &&
      A.precoInfo(p).por);
  }
  // Elegibilidade unica tambem na fila/Lotes: item bloqueado (sem
  // titularidade, selecionavel=false ou motivo Nao selecionavel)
  // nao pode ser selecionado manual/automaticamente, contado,
  // aberto no Gerador nem processado. Legado que precisa nova
  // aprovacao continua selecionavel para reconfirmar/reaprovar.
  function itemBloqueadoFila(item) {
    if (!item) return true;
    var p = A.itemProduto(item) || {};
    if (ehFixtureSimulacao(item)) return false;
    return p.titularidadeComprovada === false ||
      item.titularidadeComprovada === false ||
      p.selecionavel === false || item.selecionavel === false ||
      /^Não selecionável/i.test(String(p.motivoBloqueio || item.motivoBloqueio || ''));
  }
  function motivoItemBloqueado(item) {
    var p = A.itemProduto(item) || {};
    return p.motivoBloqueio || item.motivoBloqueio || p.motivoTitularidade ||
      item.motivoTitularidade || item.motivo ||
      'Não selecionável: titularidade do link não comprovada nesta conta.';
  }
  function escolhidosElegiveis() {
    return Array.from(E.escolhidos).filter(function (i) {
      return produtoElegivelGarimpo(E.produtos[Number(i)]);
    });
  }
  function mensagemProposta(p, cupom) {
    // Mensagem comercial nasce no servidor (motor central). A
    // interface apenas exibe; cupom/modelo entram na previa do
    // servidor, nunca por reformatacao local.
    return p.mensagemAprovada || p.mensagemPronta || p.mensagemProposta ||
      p.mensagemPreview || (p.dadosComerciais && p.dadosComerciais.mensagem) || '';
  }
  function produtoParaFila(p, linkFinal, cupom, servidor) {
    var produto = Object.assign({}, p, {
      titulo: A.tituloProduto(p),
      productName: A.tituloProduto(p),
      marketplace: A.marketplaceProduto(p),
      plataforma: A.marketplaceProduto(p),
      linkAfiliado: linkFinal || A.linkProduto(p),
      link: linkFinal || A.linkProduto(p),
      imagem: A.imagemProduto(p), imageUrl: A.imagemProduto(p)
    });
    if (produto.marketplace === 'shopee' && linkFinal) {
      // offerLink antigo do garimpo nao pode sobreviver ao link curto
      // registrado: nenhum caminho pode exibir/usar o codigo anterior.
      produto.offerLink = linkFinal;
    }
    if (produto.precoSnapshot && linkFinal &&
        produto.precoSnapshot.linkAfiliado !== linkFinal) {
      produto.precoSnapshot = Object.assign({}, produto.precoSnapshot,
        { linkAfiliado: linkFinal });
      delete produto.mensagemPronta;
      delete produto.mensagemProposta;
      delete produto.mensagemPreview;
      if (produto.dadosComerciais) {
        produto.dadosComerciais = Object.assign({}, produto.dadosComerciais);
        delete produto.dadosComerciais.mensagem;
      }
    }
    // Mensagem completa composta pelo servidor ja com o link exato
    // (encurtar): e ela que a fila exibe. Sem ela, mensagem com link
    // anterior continua apagada (nunca previa com link errado) e a
    // mensagem final vem da previa registrada no servidor.
    var mensagemServidor = servidor &&
      (servidor.mensagemProposta || servidor.mensagemPronta);
    if (mensagemServidor && linkFinal &&
        mensagemServidor.indexOf(linkFinal) >= 0) {
      produto.mensagemPronta = mensagemServidor;
      produto.mensagemProposta = mensagemServidor;
      produto.mensagemPreview = mensagemServidor;
      if (servidor.precoSnapshot &&
          servidor.precoSnapshot.linkAfiliado === linkFinal) {
        produto.precoSnapshot = servidor.precoSnapshot;
      }
      if (servidor.dadosComerciais) {
        produto.dadosComerciais = servidor.dadosComerciais;
      } else if (produto.dadosComerciais) {
        produto.dadosComerciais = Object.assign({}, produto.dadosComerciais,
          { mensagem: mensagemServidor });
      }
      if (servidor.rotuloPreco) produto.rotuloPreco = servidor.rotuloPreco;
    }
    if (cupom) {
      produto.cupom = typeof cupom === 'object' ? cupom.codigo : cupom;
      if (typeof cupom === 'object' && cupom.info) produto.cupomInfo = cupom.info;
    }
    delete produto.aprovacaoId;
    delete produto.mensagemAprovada;
    delete produto.aprovadoEm;
    return {
      p: produto, oferta: produto, titulo: produto.titulo,
      msg: mensagemProposta(produto, cupom),
      mensagem: mensagemProposta(produto, cupom),
      estado: 'pendente', selecionada: true,
      selecionadaEm: new Date().toISOString(),
      criadaEm: new Date().toISOString()
    };
  }
  function jaNaFila(p) {
    var chave = String(p.itemId || p.id || A.linkProduto(p) || A.tituloProduto(p));
    return E.fila.some(function (item) {
      var q = A.itemProduto(item);
      return String(q.itemId || q.id || A.linkProduto(q) || A.tituloProduto(q)) === chave;
    });
  }
  async function adicionarProdutos(produtos) {
    // OS-003: encurtar Shopee em paralelo (4 trabalhadores), preservando
    // ordem, dedupe e falhas por item. Antes era sequencial: 30 ofertas
    // somavam 30 latencias antes da confirmacao.
    var resultados = new Array(produtos.length);
    var chavesPlanejadas = new Set();
    var filaTrabalho = [];
    produtos.forEach(function (p, indice) {
      var chave = String(p.itemId || p.id || A.linkProduto(p) || A.tituloProduto(p));
      if (jaNaFila(p) || chavesPlanejadas.has(chave)) {
        resultados[indice] = { tipo: 'pulada' }; return;
      }
      chavesPlanejadas.add(chave);
      filaTrabalho.push(indice);
    });
    var cursor = 0;
    async function trabalhador() {
      while (cursor < filaTrabalho.length) {
        var indice = filaTrabalho[cursor++];
        var p = produtos[indice];
        var linkFinal = A.linkProduto(p);
        var servidor = null;
        if (!produtoElegivelGarimpo(p) || !linkFinal) {
          resultados[indice] = { tipo: 'falha', texto: (A.tituloProduto(p) || 'Produto') + ': ' +
            (p.motivoBloqueio || 'título, preço, foto ou link não confirmado; não entrou na fila.') };
          continue;
        }
        if (A.marketplaceProduto(p) === 'shopee') {
          try {
            var origem = p.productLink || p.offerLink || linkFinal;
            var r = await A.api('/api/shopee/encurtar', 'POST', {
              originUrl: origem, itemId: p.itemId || null, shopId: p.shopId || null,
              linkExistente: p.offerLink || p.linkAfiliado || null,
              oferta: {
                titulo: A.tituloProduto(p), preco: p.preco != null ? p.preco : p.price,
                priceMin: p.priceMin, priceMax: p.priceMax,
                imagem: A.imagemProduto(p),
                variacaoId: p.variacaoId || p.modelId || null,
                offerLink: p.offerLink || null,
                linkAfiliado: p.linkAfiliado || null
              }
            });
            if (!r.shortLink) throw new Error('link curto não retornado');
            linkFinal = r.shortLink;
            servidor = r;
          } catch (e) {
            resultados[indice] = { tipo: 'falha', texto: A.tituloProduto(p) + ': ' + e.message };
            continue;
          }
        }
        var cupomProduto = cupomParaProduto(p);
        var avisos = [];
        if (E.cupomSelecionado && !cupomProduto) {
          avisos.push('Cupom selecionado não aplicado a ' +
            A.tituloProduto(p) + ' (marketplace ou validade divergente).');
        }
        resultados[indice] = { tipo: 'adicionada',
          item: produtoParaFila(p, linkFinal, cupomProduto, servidor), avisos: avisos };
      }
    }
    await Promise.all([trabalhador(), trabalhador(), trabalhador(), trabalhador()]);
    var adicionadas = 0, puladas = 0, falhas = [], avisos = [];
    resultados.forEach(function (r) {
      if (!r) return;
      if (r.tipo === 'pulada') puladas++;
      else if (r.tipo === 'falha') falhas.push(r.texto);
      else { E.fila.push(r.item); adicionadas++; avisos = avisos.concat(r.avisos || []); }
    });
    if (adicionadas) {
      A.invalidarRevisao();
      await A.salvarFilaAgora();
    }
    return { adicionadas: adicionadas, puladas: puladas, falhas: falhas, avisos: avisos };
  }
  function relatorioAdicao(r) {
    var partes = [];
    if (r.adicionadas) partes.push(r.adicionadas + ' oferta(s) adicionada(s) à fila. Seleção não aprova: revise em Lotes.');
    if (r.puladas) partes.push(r.puladas + ' já estava(m) na fila.');
    if (r.falhas.length) partes.push('Não entraram: ' + r.falhas.join(' '));
    if (r.avisos && r.avisos.length) partes.push(r.avisos.join(' '));
    return partes.join(' ') || 'Nenhuma oferta adicionada.';
  }

  /* ---------------- Dashboard ---------------- */
  function paginaDashboard() {
    var fila = E.fila;
    var aprovadas = fila.filter(function (i) { return A.aprovada(i) && !A.precisaNovaAprovacao(i); }).length;
    var revisar = fila.filter(function (i) {
      return !A.aprovada(i) || A.precisaNovaAprovacao(i);
    }).length;
    var lote = E.loteAtual || {};
    var enviadas = Number(lote.enviadosHoje != null ? lote.enviadosHoje :
      (E.waStatus && E.waStatus.enviadosHoje) || 0) || 0;
    var limite = Number(lote.limiteDiario || (E.waStatus && E.waStatus.limiteDiario) || 0);
    var contador = Number(lote.contadorDiario != null ? lote.contadorDiario : enviadas) || 0;
    var pct = limite ? Math.min(100, Math.round((contador / limite) * 100)) : 0;
    var data = new Date().toLocaleDateString('pt-BR', {
      weekday: 'long', day: 'numeric', month: 'long'
    });
    function integracao(nome, ok, detalhe, rotulo, tom) {
      return '<div class="line"><div><h3>' + esc(nome) + '</h3>' +
        '<p class="muted">' + esc(detalhe) + '</p></div>' +
        A.statusHtml(rotulo || (ok == null ? 'Indisponível'
            : ok ? 'Conectado' : 'Não conectado'),
          tom || (ok == null ? 'pending' : ok ? 'ok' : 'err')) + '</div>';
    }
    var mlInd = A.mlIndicadores();
    var cred = E.credenciais || {};
    var atividade = (E.log || []).slice(0, 5);
    return A.cabecalhoPagina('Olá, ' + A.nomeConta().split(' ')[0],
      data.charAt(0).toUpperCase() + data.slice(1) + ' · visão da operação',
      '<button type="button" class="btn primary" data-action="acesso-rapido" aria-haspopup="dialog">＋ Nova oferta</button>') +
      '<section class="card hero"><div><h2>Seu próximo lote começa aqui.</h2>' +
      '<p class="muted">Garimpe, revise e envie ofertas com controle de cada etapa.</p>' +
      '<div class="row"><button type="button" class="btn primary" data-go="garimpo">⌕ Garimpar ofertas</button>' +
      '<button type="button" class="btn secondary" data-go="lotes">Abrir Lotes</button></div></div>' +
      '<img src="/logo-affiliatesync.png" alt="Logo original AffiliateSync"></section>' +
      '<div class="grid metrics">' +
      A.metrica('Na fila', fila.length, 'Ofertas preparadas', 'lotes') +
      A.metrica('Aprovadas', aprovadas, 'Prontas para revisar destino', 'check') +
      A.metrica('Enviadas', enviadas, 'Confirmadas hoje pelo servidor', 'play') +
      A.metrica('A revisar', revisar, 'Aguardam aprovação explícita', 'clock') +
      '</div><div class="grid dashboard-grid">' +
      '<section class="card"><div class="card-head"><h2>Operação de hoje</h2>' +
      A.statusHtml(E.waStatus && E.waStatus.processando ? 'Lote em andamento' :
        E.bloqueioGlobal ? 'Disparos bloqueados' : 'Pronto para revisar',
        E.bloqueioGlobal ? 'err' : 'ok') + '</div>' +
      '<div class="progress-label"><span>Progresso diário</span><span>' +
      contador + (limite ? ' de ' + limite : '') + '</span></div>' +
      '<div class="bar" role="progressbar" aria-valuenow="' + pct +
      '" aria-valuemin="0" aria-valuemax="100"><span style="width:' + pct + '%"></span></div>' +
      '<div class="line"><div><h3>Destino configurado</h3><p class="muted">' +
      esc((E.waStatus && E.waStatus.grupoNome) || 'Nenhum grupo confirmado nesta sessão') +
      '</p></div><button type="button" class="btn secondary" data-go="lotes">Revisar</button></div>' +
      '<div class="line"><div><h3>Pendências</h3><p class="muted">' + revisar +
      ' oferta(s) aguardando aprovação; ' +
      fila.filter(function (i) { return i.selecionada; }).length +
      ' selecionada(s) na fila.</p></div></div></section>' +
      '<section class="card"><div class="card-head"><h2>Integrações</h2>' +
      '<button type="button" class="btn plain" data-go="config">Configurar</button></div>' +
      integracao('Shopee', E.shopeeStatus ? Boolean(E.shopeeStatus.conectado || E.shopeeStatus.configurada) : null,
        E.shopeeStatus && E.shopeeStatus.fallbackAdmin ? 'Conta principal configurada' : 'Conta da usuária') +
      integracao('Mercado Livre', mlInd.operacionalOk,
        (cred.mlEtiquetaMascarada ? 'Etiqueta ' + cred.mlEtiquetaMascarada + ' · ' : '') +
          mlInd.resumo,
        mlInd.operacionalOk ? 'Operacional'
          : (cred.mlEtiqueta || cred.mlCookie) ? 'Não comprovado' : 'Não conectado',
        mlInd.operacionalOk ? 'ok' : 'pending') +
      integracao('WhatsApp', E.homologacao ? false :
        Boolean((E.waStatus && E.waStatus.conectado) || (E.meuWa && E.meuWa.conectado)),
        E.homologacao ? 'Desconectado de propósito em homologação' : 'Sessão do lote') +
      '</section></div>' +
      '<section class="card"><div class="card-head"><h2>Atividade recente</h2>' +
      '<button type="button" class="btn plain" data-action="atualizar-operacao">Atualizar</button></div>' +
      (atividade.length ? atividade.map(function (l) {
        return '<div class="line"><div><h3>' + esc(l.titulo || l.status || 'Registro do lote') +
          '</h3><p class="muted">' + esc(A.dataHora(l.em || l.criadoEm)) +
          (l.grupoNome ? ' · ' + esc(l.grupoNome) : '') + '</p></div>' +
          A.statusHtml(l.status || 'registrado',
            ['enviada','aprovada','simulada'].includes(l.status) ? 'ok' : l.status === 'erro' || l.status === 'duvidosa' ? 'err' : 'pending') +
          '</div>';
      }).join('') : A.vazio('Nenhuma atividade registrada',
        'Envios e simulações confirmados pelo servidor aparecem aqui.')) +
      '</section>';
  }

  /* ---------------- Garimpo / Ofertas ---------------- */
  function produtosFiltrados() {
    var lista = E.produtos.slice();
    if (E.categoria !== 'todas') {
      lista = lista.filter(function (p) {
        return String(p.categoria || p.categoryName || p.category || '')
          .toLowerCase() === E.categoria;
      });
    }
    if (E.ordenacao === 'preco-menor') {
      lista.sort(function (a, b) { return (A.precoInfo(a).por || 0) - (A.precoInfo(b).por || 0); });
    } else if (E.ordenacao === 'preco-maior') {
      lista.sort(function (a, b) { return (A.precoInfo(b).por || 0) - (A.precoInfo(a).por || 0); });
    } else if (E.ordenacao === 'desconto') {
      lista.sort(function (a, b) { return (A.precoInfo(b).pct || 0) - (A.precoInfo(a).pct || 0); });
    } else if (E.ordenacao === 'comissao') {
      lista.sort(function (a, b) {
        return Number(b.commissionRate || b.comissao || 0) -
          Number(a.commissionRate || a.comissao || 0);
      });
    }
    return lista;
  }
  function cardProduto(p, indice) {
    var info = A.precoInfo(p);
    var mercado = A.marketplaceProduto(p);
    var score = mercado === 'shopee' ? scoreShopee(p) : null;
    var chave = String(indice);
    var elegivel = produtoElegivelGarimpo(p);
    var selecionado = elegivel && E.escolhidos.has(chave);
    var vendas = p.sales != null ? p.sales : p.vendas;
    var avaliacao = p.ratingStar != null ? p.ratingStar : p.rating;
    return '<article class="card product' + (selecionado ? ' selected' : '') + '">' +
      '<div class="product-head">' + A.statusHtml(A.nomeMarketplace(mercado),
        mercado === 'shopee' ? 'ok' : 'pending') +
      '<label class="checkline"><input type="checkbox" data-change="produto-escolhido" ' +
      'data-indice="' + indice + '"' + (selecionado ? ' checked' : '') +
      (!elegivel ? ' disabled' : '') +
      ' aria-label="Selecionar ' + esc(A.tituloProduto(p)) + '">Selecionar</label></div>' +
      (p.motivoBloqueio ? '<p class="alert" role="alert">' + esc(p.motivoBloqueio) + '</p>' : '') +
      A.thumb(p) + '<h3>' + esc(A.tituloProduto(p)) + '</h3>' +
      '<div class="price-row">' +
      (info.rotuloDe ? '<span class="strike">' + esc(info.rotuloDe) + '</span>' : '') +
      '<span class="price">' + esc(info.rotulo || 'Preço não confirmado') + '</span></div>' +
      '<div class="meta meta-grid">' +
      '<span>Loja: ' + esc(p.shopName || p.loja || 'sem dados') + '</span>' +
      '<span>Vendas: ' + esc(vendas != null ? vendas : 'sem dados') + '</span>' +
      '<span>Avaliação: ' + esc(avaliacao != null ? avaliacao : 'sem dados') + '</span>' +
      '<span>Comissão: ' + esc(comissaoTexto(p)) + '</span>' +
      '<span>Score: ' + esc(score != null ? score + '/100' : 'sem dados suficientes') + '</span>' +
      (info.alternativoCentavos ? '<span>Alternativo: ' +
        esc(A.moedaCentavos(info.alternativoCentavos)) +
        (info.parcelas && info.parcelas.quantidade
          ? ' em ' + info.parcelas.quantidade + 'x' +
            (info.parcelas.semJuros ? ' sem juros' : '') : '') +
        '</span>' : '') +
      '</div><div class="row product-actions">' +
      (A.linkProduto(p) ? '<a class="btn secondary" target="_blank" rel="noopener" href="' +
        esc(A.linkProduto(p)) + '">Ver oferta</a>' : '') +
      '<button type="button" class="btn secondary" data-action="produto-gerador" data-indice="' +
      indice + '"' + (!elegivel ? ' disabled' : '') + '>Abrir no Gerador</button>' +
      '<button type="button" class="btn primary" data-action="produto-adicionar" data-indice="' +
      indice + '"' + (!elegivel ? ' disabled' : '') +
      '>Adicionar à fila</button></div></article>';
  }
  function paginaGarimpo() {
    var cupons = cuponsLocais();
    var categorias = Array.from(new Set(E.produtos.map(function (p) {
      return String(p.categoria || p.categoryName || p.category || '').trim();
    }).filter(Boolean)));
    var lista = produtosFiltrados();
    var descobrir = '<section class="card">' +
      '<form data-form="garimpo-busca"><div class="searchline">' +
      '<div class="field"><label for="garimpo-termo">Palavra-chave</label>' +
      '<input id="garimpo-termo" name="termo" value="' + esc(E.termo) +
      '" placeholder="Ex.: organizador de cozinha" autocomplete="off"></div>' +
      '<button type="submit" class="btn primary" style="align-self:end">Garimpar</button></div></form>' +
      '<div class="chips" role="group" aria-label="Marketplace">' +
      [['todos', 'Todos'], ['shopee', 'Shopee'], ['mercadolivre', 'Mercado Livre'], ['amazon', 'Amazon']]
        .map(function (m) {
          return '<button type="button" class="chip' +
            (E.mercado === m[0] ? ' active' : '') +
            '" data-action="garimpo-mercado" data-valor="' + m[0] + '">' + m[1] + '</button>';
        }).join('') +
      '<button type="button" class="chip" data-action="garimpo-filtros">Filtros' +
      (E.categoria !== 'todas' || E.ordenacao !== 'relevancia' ? ' · ativos' : '') +
      '</button></div>' +
      (E.filtrosAbertos ? '<div class="filters">' +
        '<div class="field"><label for="garimpo-categoria">Categoria</label>' +
        '<select id="garimpo-categoria" data-change="garimpo-categoria">' +
        '<option value="todas">Todas</option>' + categorias.map(function (c) {
          return '<option value="' + esc(c.toLowerCase()) + '"' +
            (E.categoria === c.toLowerCase() ? ' selected' : '') + '>' + esc(c) + '</option>';
        }).join('') + '</select></div>' +
        '<div class="field"><label for="garimpo-ordenacao">Ordenar por</label>' +
        '<select id="garimpo-ordenacao" data-change="garimpo-ordenacao">' +
        [['relevancia', 'Relevância'], ['preco-menor', 'Menor preço'],
         ['preco-maior', 'Maior preço'], ['desconto', 'Maior desconto'],
         ['comissao', 'Maior comissão']].map(function (o) {
          return '<option value="' + o[0] + '"' +
            (E.ordenacao === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
        }).join('') + '</select></div>' +
        '<div class="field"><label for="garimpo-cupom">Cupom real (opcional)</label>' +
        '<select id="garimpo-cupom" data-change="garimpo-cupom">' +
        '<option value="">Sem cupom</option>' + cupons.map(function (c) {
          return '<option value="' + esc(c.id) + '"' +
            (String(E.cupomSelecionado) === String(c.id) ? ' selected' : '') + '>' +
            esc(c.codigo + ' · ' + c.marketplace +
              (c.validade ? ' · até ' + c.validade : ' · sem validade')) + '</option>';
        }).join('') + '</select></div></div>' : '') +
      '<form data-form="garimpo-link" style="margin-top:14px"><div class="searchline">' +
      '<div class="field"><label for="garimpo-link">Colar link ou compartilhamento</label>' +
      '<input id="garimpo-link" name="link" value="' + esc(E.linkBusca) +
      '" placeholder="Link da Shopee ou do Mercado Livre" autocomplete="off"></div>' +
      '<button type="submit" class="btn secondary" style="align-self:end">Buscar pelo link</button>' +
      '</div></form>' +
      '<form data-form="garimpo-loja" style="margin-top:10px"><div class="searchline">' +
      '<div class="field"><label for="garimpo-loja">Nome da loja na Shopee</label>' +
      '<input id="garimpo-loja" name="loja" value="' + esc(E.lojaBusca) +
      '" placeholder="Nome da loja" autocomplete="off"></div>' +
      '<button type="submit" class="btn secondary" style="align-self:end">Buscar pela loja</button>' +
      '</div></form>' +
      (E.lojas.length ? '<div class="row" style="margin-top:12px">' + E.lojas.map(function (l, i) {
        return '<button type="button" class="btn secondary" data-action="garimpo-loja-escolher" data-indice="' +
          i + '">' + esc(l.nome || ('Loja ' + l.shopId)) + '</button>';
      }).join('') + '</div>' : '') +
      (E.produtosStatus ? '<p class="muted" role="status" style="margin-top:14px">' +
        esc(E.produtosStatus) + '</p>' : '') +
      (E.produtosErro ? '<div class="alert" role="alert" style="margin-top:12px">' +
        esc(E.produtosErro) + '</div>' : '') +
      '</section>' +
      (lista.length ? '<div class="action-strip" style="margin-top:16px"><span><strong>' +
        escolhidosElegiveis().length + '</strong> selecionada(s)</span>' +
        '<button type="button" class="btn primary right" data-action="produtos-adicionar"' +
        (escolhidosElegiveis().length ? '' : ' disabled') + '>Adicionar selecionadas à fila</button></div>' +
        '<div class="grid products">' + lista.map(function (p) {
          return cardProduto(p, E.produtos.indexOf(p));
        }).join('') + '</div>'
        : '<div style="margin-top:16px">' + A.vazio('Nenhum produto nesta busca',
          'Garimpe por palavra-chave, link ou loja. Nada demonstrativo é usado.') + '</div>');
    var fila = E.fila.length ? '<div class="stack">' + E.fila.map(function (item, i) {
      var p = A.itemProduto(item);
      return '<article class="card queue-card">' +
        '<input type="checkbox" data-change="fila-selecionada" data-indice="' + i + '"' +
        (item.selecionada && !itemBloqueadoFila(item) ? ' checked' : '') +
        (itemBloqueadoFila(item) ? ' disabled' : '') +
        ' aria-label="Selecionar oferta salva">' +
        A.thumb(p, true) + '<div class="info"><span class="tiny">' +
        esc(A.nomeMarketplace(A.marketplaceProduto(p))) + '</span><h3>' +
        esc(A.tituloProduto(p)) + '</h3>' +
        (A.precoInfo(p).rotuloDe
          ? '<span class="strike">' + esc(A.precoInfo(p).rotuloDe) + '</span> ' : '') +
        '<span class="price">' +
        esc(A.precoInfo(p).rotulo || 'Preço não confirmado') + '</span>' +
        A.statusHtml(ehFixtureSimulacao(item) ? 'Simulação (homologação)' :
          A.precisaNovaAprovacao(item) ? 'Precisa de nova aprovação' :
          A.aprovada(item) ? 'Aprovada' : 'Aguardando aprovação',
          A.aprovada(item) && !A.precisaNovaAprovacao(item) ? 'ok' : 'pending') +
        '</div><button type="button" class="btn plain" data-action="fila-menu" data-indice="' +
        i + '" aria-label="Ações da oferta">⋯</button>' +
        '<div class="actions"><button type="button" class="btn secondary" data-action="fila-gerador" data-indice="' +
        i + '"' + (itemBloqueadoFila(item) ? ' disabled' : '') + '>Abrir no Gerador</button>' +
        '<button type="button" class="btn secondary" data-action="fila-mensagem" data-indice="' +
        i + '">Ver mensagem</button>' +
        '<button type="button" class="btn primary" data-go="lotes">Revisar em Lotes</button></div>' +
        (E.expandidos.has('fila-' + i) ? '<div class="detail preview">' +
          esc(item.mensagemAprovada || item.msg || mensagemProposta(p)) + '</div>' : '') +
        '</article>';
    }).join('') + '</div>'
      : A.vazio('Nenhuma oferta salva', 'Adicione produtos do Garimpo para montar a fila.');
    return A.cabecalhoPagina('Garimpo', 'Descoberta e ofertas salvas na mesma área',
      '<button type="button" class="btn primary" data-action="nova-oferta">＋ Colar link</button>') +
      A.abas([['descobrir', 'Descobrir'],
        ['fila', 'Na fila · Ofertas salvas (' + E.fila.length + ')']],
        E.garTab, 'garimpo-aba') +
      (E.garTab === 'fila' ? fila : descobrir);
  }
  async function buscarShopee(termo) {
    var ultimoErro = null;
    for (var tentativa = 0; tentativa < 2; tentativa++) {
      var r = await fetch('/api/shopee/buscar?q=' + encodeURIComponent(termo) +
        '&limit=20', { credentials: 'same-origin' });
      var dados = await r.json().catch(function () { return {}; });
      if (r.ok) {
        var nodes = dados.produtos || dados.nodes ||
          (dados.data && dados.data.productOfferV2 && dados.data.productOfferV2.nodes) || [];
        return nodes.map(function (p) {
          return Object.assign({}, p, { marketplace: 'shopee', plataforma: 'shopee' });
        });
      }
      ultimoErro = new Error(dados.erro || 'A Shopee não respondeu agora.');
      ultimoErro.codigo = dados.codigo;
      if (dados.codigo === 'sem_credenciais' ||
          dados.codigo === 'credenciais_invalidas' || dados.codigo !== 'marketplace_indisponivel' || tentativa === 1) break;
      E.produtosStatus = 'A Shopee está instável agora. Tentando de novo (' +
        (tentativa + 2) + ' de 2)…';
      A.render();
      await new Promise(function (resolve) {
        setTimeout(resolve, 1500);
      });
    }
    throw ultimoErro || new Error('A Shopee não respondeu agora.');
  }
  async function buscarPlataforma(mercado, termo) {
    if (mercado === 'shopee') return buscarShopee(termo);
    var r = await A.api('/api/garimpo-plataforma', 'POST', {
      plataforma: mercado, termo: termo
    });
    if (mercado === 'mercadolivre' && A.atualizarComprovacaoMl) {
      await A.atualizarComprovacaoMl();
    }
    return (r.produtos || []).map(function (p) {
      return Object.assign({}, p, { marketplace: mercado, plataforma: mercado });
    });
  }
  async function executarBusca(termo) {
    var seqBusca = ++E.buscaSeq;
    E.termo = termo;
    E.produtosErro = '';
    // Resultado antigo sai da tela na hora: trocar ML->Shopee (ou
    // nova busca) mostra carregando, nunca produto do mercado anterior.
    E.produtos = [];
    E.lojas = [];
    E.escolhidos.clear();
    var mercados = E.mercado === 'todos'
      ? ['shopee', 'mercadolivre', 'amazon'] : [E.mercado];
    E.produtosStatus = 'Buscando produtos reais…';
    A.render();
    var resultados = await Promise.allSettled(mercados.map(function (m) {
      return buscarPlataforma(m, termo);
    }));
    if (seqBusca !== E.buscaSeq) return;
    var produtos = [], erros = [];
    resultados.forEach(function (r, i) {
      if (r.status === 'fulfilled') produtos = produtos.concat(r.value);
      else erros.push(A.nomeMarketplace(mercados[i]) + ': ' + r.reason.message);
    });
    var filtro = window.GarimpoEnviados
      ? window.GarimpoEnviados.filtrarNovos(produtos, window.GarimpoEnviados.ler())
      : { novos: produtos, pulados: [] };
    E.produtos = filtro.novos;
    E.produtosStatus = E.produtos.length + ' produto(s) real(is) encontrado(s)' +
      (filtro.pulados.length ? '; ' + filtro.pulados.length +
        ' já enviado(s) foram pulados' : '') + '.';
    E.produtosErro = erros.join(' ');
    A.render();
  }
  function extrairLinkCompartilhado(entrada) {
    var texto = String(entrada || '');
    var m = texto.match(/https?:\/\/[^\s]+/);
    if (m) return m[0].replace(/[),.]+$/, '');
    // Link curto colado sem https (ex.: s.shopee.com.br/4LDXy5I5u5,
    // shp.ee/..., meli.la/...) tambem e o link exato da conta.
    var curto = texto.match(/(?:^|\s)((?:[a-z0-9-]+\.)?(?:shopee\.com\.br|shp\.ee|shope\.ee|meli\.la)\/[^\s]+)/i);
    return curto ? 'https://' + curto[1].replace(/[),.]+$/, '') : '';
  }
  async function produtoPorLink(entrada) {
    var url = extrairLinkCompartilhado(entrada);
    if (!url) throw new Error('Não encontrei link no texto colado. Cole o link completo da oferta.');
    var host = '';
    try { host = new URL(url).hostname; } catch (e) {
      throw new Error('Link inválido. Cole o link completo da oferta.');
    }
    if (['meli.la', 'mercadolivre.com.br', 'www.mercadolivre.com.br', 'produto.mercadolivre.com.br', 'lista.mercadolivre.com.br'].indexOf(host.toLowerCase()) >= 0) {
      var listaMl = await buscarPlataforma('mercadolivre', url);
      if (!listaMl.length) {
        throw new Error('Não consegui confirmar título, foto e preço deste anúncio exato. Nada foi preenchido com produto semelhante.');
      }
      return listaMl[0];
    }
    if (/(^|\.)shopee\.com(\.br)?$/.test(host.toLowerCase()) || /^([a-z]{2}\.)?(shp|shope)\.ee$/.test(host.toLowerCase()) || host.toLowerCase() === 'app.appsflyer.com' || /(^|\.)onelink\.me$/.test(host.toLowerCase())) {
      var resolvido = await A.api('/api/resolver-link', 'POST', { url: url });
      if (!resolvido.itemId) {
        throw new Error('Não consegui comprovar o anúncio exato deste link da Shopee. Nada foi preenchido manualmente ou com semelhante.');
      }
      var r = await A.api('/api/shopee/buscar?itemId=' +
        encodeURIComponent(resolvido.itemId) +
        (resolvido.termoBusca ? '&q=' + encodeURIComponent(resolvido.termoBusca) : '') +
        (resolvido.shopId ? '&shopId=' + encodeURIComponent(resolvido.shopId) : '') +
        '&limit=5');
      var nodes = r.produtos || r.nodes ||
        (r.data && r.data.productOfferV2 && r.data.productOfferV2.nodes) || [];
      var exato = nodes.find(function (p) {
        return String(p.itemId) === String(resolvido.itemId) &&
          (!resolvido.shopId || String(p.shopId) === String(resolvido.shopId));
      });
      if (!exato) {
        throw new Error('A Shopee não devolveu o anúncio exato deste link. Nada foi preenchido com semelhante.');
      }
      return Object.assign({}, exato, { marketplace: 'shopee', plataforma: 'shopee' });
    }
    throw new Error('Esse link não é da Shopee nem do Mercado Livre. Para Amazon, use a busca do Garimpo.');
  }
  /* Acesso rapido (+): apenas leva aos controles que ja existem
     no Garimpo (palavra-chave, link e loja). Nenhuma busca nova
     ou fluxo paralelo e criado aqui. */
  function abrirAcessoRapido() {
    var opcoes = [
      ['termo', '⌕', 'Garimpar por palavra-chave',
        'Digite o produto e busque nas plataformas.'],
      ['link', '↗', 'Garimpar pelo link',
        'Cole o link exato da Shopee ou do Mercado Livre.'],
      ['loja', '▱', 'Garimpar pela loja',
        'Busque produtos pelo nome da loja na Shopee.']
    ];
    A.abrirModal('Garimpo rápido',
      '<div class="sheet-list">' + opcoes.map(function (o) {
        return '<button type="button" data-action="garimpo-rapido" ' +
          'data-valor="' + o[0] + '"><span class="ico" ' +
          'aria-hidden="true">' + o[1] + '</span><span><strong>' +
          o[2] + '</strong><br><span class="muted">' + o[3] +
          '</span></span></button>';
      }).join('') + '</div>',
      { acoes: '<button type="button" class="btn secondary" ' +
        'data-action="fechar-modal">Cancelar</button>' });
  }
  function irParaControleGarimpo(modo) {
    var ids = { termo: 'garimpo-termo', link: 'garimpo-link',
      loja: 'garimpo-loja' };
    E.garTab = 'descobrir';
    A.fecharModal();
    A.ir('garimpo');
    var campo = document.getElementById(ids[modo] || ids.termo);
    if (campo) {
      if (campo.scrollIntoView) {
        campo.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
      campo.focus();
      if (campo.select) campo.select();
    }
  }
  function limparGerador() {
    E.geradorSeq++; E.geradorProduto = null; E.geradorLink = ''; E.geradorStatus = '';
  }
  function abrirGerador(produto, opcoes) {
    E.geradorProduto = produto || null;
    E.geradorLink = opcoes && opcoes.link != null ? opcoes.link
      : (produto ? (A.linkProduto(produto) || '') : '');
    if (opcoes && opcoes.status != null) E.geradorStatus = opcoes.status;
    var corpo = '<form data-form="gerador-link"><div class="field">' +
      '<label for="gerador-link">Link ou texto do compartilhamento</label>' +
      '<input id="gerador-link" name="link" placeholder="Cole o link da Shopee ou do Mercado Livre" autocomplete="off" value="' + esc(E.geradorLink || '') + '"></div>' +
      '<button type="submit" class="btn primary full" style="margin-top:12px">Buscar pelo link</button></form>' +
      '<p class="muted" style="margin-top:12px">Título, foto, preço e link vêm automaticamente do anúncio exato. Nada é preenchido manualmente.</p>' +
      (E.geradorStatus ? '<p role="status" style="margin-top:12px">' + esc(E.geradorStatus) + '</p>' : '') +
      (produto ? '<div style="margin-top:16px">' + cardProduto(produto, -1) +
        '<div class="preview">' + esc(A.precoInfo(produto).por ? mensagemProposta(produto, cupomParaProduto(produto)) : 'Mensagem indisponível: preço não confirmado nesta oferta.') + '</div></div>' : '');
    A.abrirModal('Nova oferta', corpo, {
      acoes: '<button type="button" class="btn secondary" data-action="fechar-modal">Cancelar</button>' +
        (produto ? '<button type="button" class="btn primary" data-action="gerador-adicionar"' + (produtoElegivelGarimpo(produto) ? '' : ' disabled') + '>Adicionar à fila</button>' : '')
    });
  }

  /* ---------------- Lotes ---------------- */
  function selecionadas() {
    return E.fila.map(function (item, indice) { return { item: item, indice: indice }; })
      .filter(function (x) {
        return x.item.selecionada && x.item.estado !== 'enviada' &&
          !itemBloqueadoFila(x.item);
      });
  }
  // RO-003: a chave da conferencia usa identidade e snapshot
  // estaveis (nunca titulo derivado, ordem de chaves JSON nem
  // indice na fila). Recarregar/salvar a fila ou reordenar itens
  // nao invalida uma previa ja conferida sem mudanca de conteudo;
  // o hash integral do servidor continua sendo a prova final.
  function canonicoRevisao(valor) {
    if (Array.isArray(valor)) return valor.map(canonicoRevisao);
    if (valor && typeof valor === 'object') {
      var saida = {};
      Object.keys(valor).sort().forEach(function (k) {
        if (valor[k] !== undefined) saida[k] = canonicoRevisao(valor[k]);
      });
      return saida;
    }
    return valor === undefined ? null : valor;
  }
  function chaveItemRevisao(item) {
    var p = A.itemProduto(item);
    var snap = p.precoSnapshot || {};
    var info = A.precoInfo(p);
    return JSON.stringify(canonicoRevisao({
      marketplace: A.marketplaceProduto(p),
      anuncioId: String(snap.anuncioId || p.anuncioId || p.itemId || p.id || ''),
      catalogoId: String(snap.catalogoId || p.catalogoId || ''),
      shopId: String(snap.shopId || p.shopId || ''),
      variacaoId: String(snap.variacaoId || p.variacaoId || p.modelId || ''),
      precoCentavos: info.porCentavos || null,
      precoOriginalCentavos: info.deCentavos || null,
      tipoPreco: info.tipoPreco || 'por',
      faixaCentavos: info.faixaCentavos || null,
      alternativoCentavos: info.alternativoCentavos || null,
      percentualOff: info.pct || null,
      condicaoPagamento: info.condicaoPagamento || null,
      linkAfiliado: String(snap.linkAfiliado || A.linkProduto(p) || ''),
      cupom: String(item.cupom || p.cupom || snap.cupom || '')
    }));
  }
  function chaveRevisaoDe(sel) {
    var escolha = E.escolhaModelo || {};
    return JSON.stringify({
      itens: (sel || []).map(function (x) { return chaveItemRevisao(x.item); }),
      escolhaModelo: {
        tipo: escolha.tipo || '',
        modeloId: escolha.modeloId || escolha.id || null
      }
    });
  }
  function chaveRevisaoAtual() { return chaveRevisaoDe(selecionadas()); }
  // Previa conferida sobrevive a refresh (mesma conta): previaId,
  // mensagem exibida e chave ficam no armazenamento local do
  // usuario; aprovar continua exigindo o hash integral no servidor.
  function persistirRevisao() {
    A.gravarJson('affiliatesyncRevisaoPreviaV1', {
      previas: E.previas, revisaoChave: E.revisaoChave,
      revisaoFalhas: E.revisaoFalhas || []
    });
  }
  function restaurarRevisaoPersistida() {
    if (E.previas.length || E.revisaoChave) return;
    var salva = A.lerJson('affiliatesyncRevisaoPreviaV1', null);
    if (!salva || !Array.isArray(salva.previas) || !salva.previas.length ||
        !salva.revisaoChave) return;
    E.previas = salva.previas;
    E.revisaoChave = salva.revisaoChave;
    E.revisaoFalhas = Array.isArray(salva.revisaoFalhas)
      ? salva.revisaoFalhas : [];
  }
  function previaDoItem(item) {
    var chave = chaveItemRevisao(item);
    return E.previas.find(function (p) { return p.chaveItem === chave; }) ||
      null;
  }
  function ofertaParaServidor(item) {
    var p = A.itemProduto(item);
    var oferta = Object.assign({}, p, {
      titulo: A.tituloProduto(p), marketplace: A.marketplaceProduto(p),
      linkAfiliado: A.linkProduto(p), link: A.linkProduto(p),
      imagem: A.imagemProduto(p)
    });
    if (oferta.marketplace === 'shopee' && oferta.linkAfiliado) {
      oferta.offerLink = oferta.linkAfiliado;
    }
    if (item.cupom && !oferta.cupom) oferta.cupom = item.cupom;
    delete oferta.aprovacaoId;
    delete oferta.mensagemAprovada;
    delete oferta.aprovadoEm;
    // exigeNovaAprovacao/motivoNovaAprovacao seguem para o servidor:
    // legado ML so aprova apos reconfirmar identidade/preco exatos.
    if (item.exigeNovaAprovacao) oferta.exigeNovaAprovacao = true;
    if (item.motivoNovaAprovacao) {
      oferta.motivoNovaAprovacao = item.motivoNovaAprovacao;
    }
    return oferta;
  }
  async function revisarSelecionadas() {
    if (E.modeloInvalido || !E.escolhaModelo) {
      throw new Error(E.modeloAviso || 'Escolha um modelo válido antes de revisar.');
    }
    var sel = selecionadas();
    if (!sel.length) throw new Error('Selecione pelo menos uma oferta para ver a mensagem final.');
    E.revisando = true;
    E.revisaoErro = '';
    A.render();
    try {
      var previas = [], falhas = [];
      for (var i = 0; i < sel.length; i++) {
        try {
          var r = await A.api('/api/modelos-mensagens/previsualizar-oferta', 'POST', {
            oferta: ofertaParaServidor(sel[i].item), escolhaModelo: E.escolhaModelo
          });
          previas.push({
            indice: sel[i].indice, chaveItem: chaveItemRevisao(sel[i].item),
            previaId: r.previaId,
            mensagemFinal: r.mensagemFinal, linkAfiliado: r.linkAfiliado || null,
            titulo: A.tituloProduto(A.itemProduto(sel[i].item))
          });
        } catch (e) {
          // Falha isolada: item bloqueado nao derruba as demais previas.
          falhas.push(A.tituloProduto(A.itemProduto(sel[i].item)) + ': ' + e.message);
        }
      }
      E.previas = previas;
      E.revisaoFalhas = falhas;
      E.revisaoChave = chaveRevisaoAtual();
      E.revisaoErro = falhas.length
        ? 'Não entraram na prévia: ' + falhas.join(' ') : '';
      persistirRevisao();
      if (!previas.length) throw new Error(E.revisaoErro || 'Nenhuma prévia válida.');
      return previas;
    } finally {
      E.revisando = false;
      A.render();
    }
  }
  async function aprovarSelecionadas() {
    restaurarRevisaoPersistida();
    // Aprovacao explicita da previa JA exibida. Sem previa atual,
    // monta e mostra a mensagem final e PARA: nunca aprova no
    // mesmo toque uma mensagem que o usuario ainda nao conferiu.
    if (E.revisaoChave !== chaveRevisaoAtual() || !E.previas.length) {
      await revisarSelecionadas();
      A.aviso('Confira a mensagem final',
        'A prévia foi atualizada e está exibida em Lotes. Confira ' +
        'preço, condição, link e mensagem de cada oferta e toque ' +
        'em “Aprovar selecionadas” novamente. Nada foi aprovado ' +
        'nesta etapa.');
      A.render();
      return;
    }
    // Fixture example.invalid nao e aprovavel (nem precisa): simula
    // direto no Laboratorio. Nao conta como falha de aprovacao.
    var selTodas = selecionadas();
    var fixtures = selTodas.filter(function (e) { return ehFixtureSimulacao(e.item); });
    if (fixtures.length && fixtures.length === selTodas.length) {
      var aprovadasSim = 0;
      fixtures.forEach(function (e) {
        var previa = previaDoItem(e.item); var prod = A.itemProduto(e.item);
        var mensagem = (previa && previa.mensagemFinal) || e.item.msg || prod.mensagemPronta;
        if (!mensagem || !(Number(prod.preco || prod.price) > 0)) return;
        e.item.mensagemAprovada = mensagem; e.item.msg = mensagem;
        e.item.aprovacaoId = 'simulacao-homologacao-' + prod.id;
        e.item.estado = 'aprovada'; aprovadasSim++;
      });
      if (!aprovadasSim) throw new Error('Oferta simulada sem preço confirmado não pode ser aprovada.');
      await A.salvarFilaAgora();
      A.toast(aprovadasSim + ' oferta(s) simulada(s) aprovada(s) para homologação.');
      A.render(); return;
    }
    var sel = selTodas.filter(function (entrada) {
      return !ehFixtureSimulacao(entrada.item) &&
        Boolean(previaDoItem(entrada.item));
    });
    var aprovadas = 0, falhas = (E.revisaoFalhas || []).slice();
    // Sequencial, nao paralelo, com falha isolada por item. Item
    // que falhar NAO ganha nova previa nem nova tentativa automatica:
    // qualquer alteracao de preco/condicao/link/mensagem exige nova
    // revisao humana e nova aprovacao explicita. As demais ofertas
    // validas da mesma previa exibida seguem normalmente.
    async function aprovarEntrada(entrada, previa) {
      var r = await A.api('/api/ofertas/aprovar', 'POST', {
        oferta: ofertaParaServidor(entrada.item),
        escolhaModelo: E.escolhaModelo,
        previaId: previa ? previa.previaId : null
      });
      var oferta = r.oferta;
      if (!previa || oferta.mensagemAprovada !== previa.mensagemFinal) {
        throw new Error('A mensagem aprovada divergiu da prévia ' +
          'exibida; nada foi aplicado. Confira a nova mensagem ' +
          'final e aprove explicitamente de novo.');
      }
      // A sincronizacao da fila (5s) pode substituir E.fila durante
      // a aprovacao coletiva longa: indice antigo pode apontar para
      // outro item ou undefined ("Cannot set properties of
      // undefined (setting 'p')", reteste 695e6b3 lote 60). Localiza
      // pela chave estavel da previa; se sumiu da fila atual,
      // reaplica no item conferido e o reinsere sem duplicar.
      var chaveEntrada = chaveItemRevisao(entrada.item);
      var item = E.fila.find(function (atual) {
        return atual && chaveItemRevisao(atual) === chaveEntrada;
      }) || entrada.item;
      if (E.fila.indexOf(item) < 0) {
        E.fila.splice(Math.min(entrada.indice, E.fila.length), 0, item);
      }
      item.p = Object.assign({}, A.itemProduto(item), oferta);
      delete item.p.exigeNovaAprovacao;
      delete item.p.motivoNovaAprovacao;
      if (/sem origem comprovada|proveniência legada|preço\/condição antigos|reconfirmação operacional não comprovou/i
        .test(String(item.p.motivo || ''))) delete item.p.motivo;
      if (/sem origem comprovada|proveniência legada|preço\/condição antigos/i
        .test(String(item.p.motivoBloqueio || ''))) {
        delete item.p.motivoBloqueio;
      }
      item.oferta = item.p;
      item.aprovacaoId = oferta.aprovacaoId;
      item.aprovacaoVersao = oferta.aprovacaoVersao;
      item.precoSnapshot = oferta.precoSnapshot;
      item.mensagemAprovada = oferta.mensagemAprovada;
      item.msg = oferta.mensagemAprovada;
      item.mensagem = oferta.mensagemAprovada;
      delete item.exigeNovaAprovacao;
      delete item.motivoNovaAprovacao;
      if (/sem origem comprovada|proveniência legada|preço\/condição antigos|reconfirmação operacional não comprovou/i
        .test(String(item.motivo || ''))) delete item.motivo;
      aprovadas++;
    }
    for (var k = 0; k < sel.length; k++) {
      var entrada = sel[k];
      var previa = previaDoItem(entrada.item);
      try {
        await aprovarEntrada(entrada, previa || null);
      } catch (e1) {
        falhas.push(A.tituloProduto(A.itemProduto(entrada.item)) +
          ': ' + e1.message +
          ' Confira a mensagem final atualizada e aprove ' +
          'explicitamente de novo.');
      }
    }
    var salvamento = null;
    try {
      salvamento = await A.salvarFilaAgora();
    } catch (e) {
      A.invalidarRevisao();
      A.render();
      A.aviso('Aprovação registrada, fila não salva',
        aprovadas + ' oferta(s) aprovada(s) no servidor, mas a fila ' +
        'ainda não foi salva. Nada foi duplicado. Toque em ' +
        '“Salvar fila novamente” em Lotes.' +
        (falhas.length ? ' Não aprovadas: ' + falhas.join(' ') : ''));
      return;
    }
    A.invalidarRevisao();
    await A.atualizarOperacao();
    A.render();
    // Toast honesto: aprovada so conta se persistiu na fila do
    // servidor (resumo retornado), nao apenas o registro da rota.
    var resumoServidor = salvamento && salvamento.dados && salvamento.dados.resumo;
    if (aprovadas > 0 && resumoServidor &&
        Number(resumoServidor.aprovadas || 0) < aprovadas) {
      A.aviso('Aprovação não persistiu na fila',
        'O servidor registrou a aprovação, mas a fila voltou com ' +
        Number(resumoServidor.aprovadas || 0) + ' aprovada(s) e ' +
        Number(resumoServidor.precisamNovaAprovacao || 0) +
        ' precisando de nova aprovação. Confira o motivo no item ' +
        'antes de simular.' +
        (falhas.length ? ' Não aprovadas: ' + falhas.join(' ') : ''));
      return;
    }
    if (falhas.length) {
      A.aviso('Aprovação parcial', aprovadas + ' aprovada(s). Não aprovadas: ' + falhas.join(' '));
    } else {
      A.toast(aprovadas + ' oferta(s) aprovada(s) explicitamente.');
      A.notificar(aprovadas + ' oferta(s) aprovada(s) em Lotes.');
    }
  }
  function seletorDestino() {
    var grupos = A.gruposReais();
    var configurado = E.waStatus && E.waStatus.grupoNome;
    return '<div class="field"><label>Grupo de destino</label>' +
      '<button type="button" class="selectgroup" data-action="destino-abrir" aria-expanded="' +
      E.destinoAberto + '"><span>' + esc(E.destino ? E.destino.nome :
        'Selecionar grupo de destino') + '</span><b aria-hidden="true">' +
      (E.destinoAberto ? '⌃' : '⌄') + '</b></button>' +
      (E.destinoAberto ? '<div class="group-list">' +
        (grupos.length ? grupos.map(function (g) {
          var marcado = E.destino && E.destino.jid === g.jid;
          return '<label class="checklabel"><input type="checkbox" data-change="destino" data-jid="' +
            esc(g.jid) + '" data-nome="' + esc(g.nome) + '"' +
            (marcado ? ' checked' : '') + '><span>' + esc(g.nome) +
            (g.participantes ? ' <span class="muted">(' + g.participantes + ' participantes)</span>' : '') +
            '</span></label>';
        }).join('') : '<p class="muted" style="padding:12px 0">' +
          esc(E.gruposErro || 'Nenhum grupo real disponível. Conecte o WhatsApp em Configurações.') +
          '</p>') + '</div>' : '') +
      '<p class="tiny">' + (configurado && !E.destino
        ? 'Configurado anteriormente: ' + esc(configurado) +
          '. Marque o grupo para confirmar o destino desta operação. '
        : '') +
      (E.homologacao && !E.destino
        ? 'Homologação: a simulação usa destino simulado, sem grupo real nem WhatsApp. '
        : '') +
      'Um único destino por lote. Multi-grupo continua indisponível até as proteções serem aprovadas.</p></div>';
  }
  function seletorModelo() {
    var valor = !E.escolhaModelo ? 'padrao' :
      E.escolhaModelo.tipo === 'especifico' ? E.escolhaModelo.modeloId :
      E.escolhaModelo.tipo;
    return '<div class="field"><label for="lote-modelo">Modelo da mensagem</label>' +
      '<select id="lote-modelo" data-change="lote-modelo">' +
      '<option value="padrao"' + (valor === 'padrao' ? ' selected' : '') +
      '>Padrão da conta</option>' +
      '<option value="sem"' + (valor === 'sem' ? ' selected' : '') +
      '>Sem modelo (formato padrão)</option>' +
      E.modelos.map(function (m) {
        return '<option value="' + esc(m.id) + '"' +
          (valor === m.id ? ' selected' : '') + '>' + esc(m.nome) +
          ' (v' + esc(m.versao) + ')' + (m.padrao ? ' — padrão' : '') + '</option>';
      }).join('') +
      (E.modeloInvalido && valor !== 'padrao' && valor !== 'sem'
        ? '<option value="' + esc(valor) + '" selected>Modelo escolhido não existe mais</option>' : '') +
      '</select>' +
      (E.modeloAviso ? '<p class="danger" role="alert">' + esc(E.modeloAviso) + '</p>' : '') +
      '</div>';
  }
  // Excecao controlada Mariana: servidor sinaliza transporte vigente
  // (E.excecaoTransportePermitida); so ela ve o envio real de teste.
  function excecaoMarianaAtiva() {
    return Boolean(E.homologacao && E.excecaoTransportePermitida);
  }
  function ehFixtureSimulacao(item) {
    var p = A.itemProduto(item);
    return Boolean(p.simuladaHomologacao ||
      /^https:\/\/example\.invalid\/afiliatesync-simulacao\//.test(
        String(p.linkAfiliado || p.link || '')));
  }
  function cardFila(item, indice) {
    var p = A.itemProduto(item);
    var estado = ehFixtureSimulacao(item) ? ['Simulação (homologação)', 'pending'] :
      A.precisaNovaAprovacao(item) ? ['Precisa de nova aprovação', 'pending'] :
      A.aprovada(item) ? ['Aprovada', 'ok'] :
      item.estado === 'duvidosa' ? ['Envio duvidoso', 'err'] :
      item.estado === 'erro' ? ['Erro', 'err'] : ['Aguardando aprovação', 'pending'];
    return '<article class="card queue-card">' +
      '<input type="checkbox" data-change="fila-selecionada" data-indice="' + indice + '"' +
      (item.selecionada && !itemBloqueadoFila(item) ? ' checked' : '') +
      (itemBloqueadoFila(item) ? ' disabled' : '') +
      ' aria-label="Selecionar oferta">' +
      A.thumb(p, true) + '<div class="info"><span class="tiny">' +
      esc(A.nomeMarketplace(A.marketplaceProduto(p))) + '</span><h3>' +
      esc(A.tituloProduto(p)) + '</h3>' +
      (A.precoInfo(p).rotuloDe
        ? '<span class="strike">' + esc(A.precoInfo(p).rotuloDe) + '</span> ' : '') +
      '<span class="price">' +
      esc(A.precoInfo(p).rotulo || 'Preço não confirmado') + '</span>' +
      (A.precoInfo(p).rotuloAlternativo
        ? '<span class="tiny">' + esc(A.precoInfo(p).rotuloAlternativo) + '</span>' : '') +
      A.statusHtml(estado[0], estado[1]) +
      ((item.divergenciaLeitura || p.divergenciaLeitura) ? '<span class="tiny">' + esc(item.divergenciaLeitura || p.divergenciaLeitura) + '</span>' : '') +
      ((item.motivo || p.motivoBloqueio)
        ? '<span class="tiny">' + esc(item.motivo || p.motivoBloqueio) + '</span>' : '') +
      '</div><button type="button" class="btn plain" data-action="fila-menu" data-indice="' +
      indice + '" aria-label="Ações da oferta">⋯</button>' +
      '<div class="actions">' +
      '<button type="button" class="btn secondary" data-action="fila-mover" data-indice="' +
      indice + '" data-delta="-1" aria-label="Mover para cima">↑</button>' +
      '<button type="button" class="btn secondary" data-action="fila-mover" data-indice="' +
      indice + '" data-delta="1" aria-label="Mover para baixo">↓</button>' +
      '<button type="button" class="btn secondary" data-action="fila-mensagem" data-indice="' +
      indice + '">Ver mensagem</button>' +
      '<button type="button" class="btn primary" data-action="fila-aprovar" data-indice="' +
      indice + '"' + (itemBloqueadoFila(item) ? ' disabled' : '') +
      '>Aprovar</button></div>' +
      (E.expandidos.has('fila-' + indice) ? '<div class="detail preview">' +
        esc(item.mensagemAprovada || item.msg || mensagemProposta(p)) + '</div>' : '') +
      '</article>';
  }
  function paginaLotes() {
    restaurarRevisaoPersistida();
    var sel = selecionadas();
    var aprovadasSel = sel.filter(function (x) {
      return (A.aprovada(x.item) && !A.precisaNovaAprovacao(x.item)) ||
        (E.homologacao && ehFixtureSimulacao(x.item) && x.item.mensagemAprovada);
    }).length;
    var agendamento = A.lerJson('affiliatesyncLoteAgendadoV1', {});
    var intervalo = E.waStatus ? E.waStatus.intervaloSegundos :
      Number(A.lerJson('affiliatesyncLoteIntervaloV1', 45) || 45);
    var limite = E.waStatus ? E.waStatus.limiteDiario : 30;
    var montar = '<div class="grid lotes-grid"><div>' +
      '<div class="action-strip"><label class="checkline">' +
      '<input type="checkbox" data-change="fila-todas"' +
      (E.fila.some(function (i) { return !itemBloqueadoFila(i); }) &&
        E.fila.every(function (i) {
          return itemBloqueadoFila(i) || i.selecionada;
        }) ? ' checked' : '') +
      '>Selecionar todas</label><span>' + sel.length + ' selecionada(s)</span>' +
      '<button type="button" class="btn secondary" data-action="fila-misturar">Misturar categorias</button>' +
      '<button type="button" class="btn secondary" data-action="fila-restaurar-ordem">Restaurar ordem</button>' +
      '<button type="button" class="btn danger-btn" data-action="fila-remover-selecionadas">Remover selecionadas</button></div>' +
      (E.fila.length ? '<div class="stack">' + E.fila.map(cardFila).join('') + '</div>'
        : A.vazio('Fila vazia', 'Garimpe ofertas e adicione à fila para montar o lote.',
          '<button type="button" class="btn primary" data-go="garimpo">Garimpar ofertas</button>')) +
      (E.previas.length ? '<section class="card" style="margin-top:16px">' +
        '<div class="card-head"><h2>Mensagem final completa</h2>' +
        A.statusHtml('Confira antes de aprovar', 'pending') + '</div>' +
        E.previas.map(function (p) {
          return '<h3>' + esc(p.titulo) + '</h3><div class="preview">' +
            esc(p.mensagemFinal) + '</div>';
        }).join('') + '</section>' : '') +
      (E.revisaoErro ? '<div class="alert" role="alert" style="margin-top:16px">' +
        esc(E.revisaoErro) + '</div>' : '') +
      '</div><aside class="sticky-panel">' +
      (excecaoMarianaAtiva()
        ? '<div class="notice">Homologação: autorização temporária de teste ativa para você. Envie uma oferta aprovada por vez, somente para o seu grupo de teste.</div>'
        : E.homologacao ? '<div class="notice">Homologação: envio real bloqueado. Use a simulação no Laboratório; nada é enviado ao WhatsApp.</div>' : '') +
      '<section class="card"><div class="card-head"><h2>Configurar envio</h2></div>' +
      '<div class="stack">' + seletorDestino() + seletorModelo() +
      '<div class="field"><label for="lote-quando">Quando enviar</label>' +
      '<select id="lote-quando" data-change="lote-quando">' +
      '<option value="agora">Agora, após revisão</option>' +
      '<option value="agendar"' + (agendamento.horario ? ' selected' : '') +
      '>Agendar no servidor</option></select></div>' +
      '<div class="field" id="lote-data-campo"' + (agendamento.horario ? '' : ' hidden') +
      '><label for="lote-data">Data e horário</label>' +
      '<input id="lote-data" type="datetime-local" data-change="lote-data" value="' +
      esc(agendamento.horario ? agendamento.horario.slice(0, 16) : '') + '">' +
      '<p class="tiny">Servidor executa no horário (America/Sao_Paulo), mesmo com painel fechado. Atraso máximo de 10 minutos.</p>' +
      '<button type="button" class="btn primary full" data-action="lote-criar-agendamento">Criar agendamento</button></div>' +
      '<details><summary>Intervalo e limite diário</summary>' +
      '<div class="form-grid" style="margin-top:12px">' +
      '<div class="field"><label for="lote-intervalo">Intervalo (segundos)</label>' +
      '<input id="lote-intervalo" type="number" min="5" max="600" value="' +
      esc(intervalo) + '" data-change="lote-intervalo"></div>' +
      '<div class="field"><label for="lote-limite">Limite diário</label>' +
      '<input id="lote-limite" type="number" min="1" max="400" value="' +
      esc(limite) + '" data-change="lote-limite"></div></div></details>' +
      '<div class="select-summary"><span>Resumo</span><strong>' + sel.length +
      ' selecionada(s) · ' + aprovadasSel + ' aprovada(s)</strong></div>' +
      '<p class="tiny">Limite diário: ' + esc(limite) + ' · Restantes hoje: ' +
      esc(E.waStatus ? E.waStatus.restantesHoje : 'indisponível') +
      (E.waStatus && E.waStatus.limiteAtingido
        ? ' · Nada foi enviado: limite diário atingido.' : '') + '</p>' +
      (E.ultimoResultadoLote && E.ultimoResultadoLote.resultados
        ? '<div class="result-list">' + E.ultimoResultadoLote.resultados.map(function (r) {
            return '<p class="tiny">' + esc(r.titulo || 'Oferta') + ': ' +
              esc(r.status) + (r.motivoDetalhe || r.motivo
                ? ' — ' + esc(r.motivoDetalhe || r.motivo) : '') + '</p>';
          }).join('') + '</div>' : '') +
      '<button type="button" class="btn secondary full" data-action="lote-revisar"' +
      (E.revisando || !sel.length ? ' disabled' : '') + '>' +
      (E.revisando ? 'Montando mensagem final…' : 'Ver mensagem final completa') + '</button>' +
      '<button type="button" class="btn primary full" data-action="lote-aprovar"' +
      (sel.length ? '' : ' disabled') + '>✓ Aprovar selecionadas</button>' +
      (excecaoMarianaAtiva()
        ? '<button type="button" class="btn primary full" data-action="lote-enviar"' +
          (sel.length ? '' : ' disabled') + '>Enviar oferta de teste</button>'
        : E.homologacao
        ? '<button type="button" class="btn primary full" data-action="lote-simular"' +
          (sel.length ? '' : ' disabled') + '>Revisar e simular</button>'
        : '<button type="button" class="btn primary full" data-action="lote-enviar"' +
          (sel.length ? '' : ' disabled') + '>Revisar e enviar lote</button>') +
      '<div class="row"><button type="button" class="btn secondary" data-action="lote-pausar">Pausar</button>' +
      '<button type="button" class="btn secondary" data-action="lote-retomar">Retomar</button>' +
      '<button type="button" class="btn danger-btn" data-action="lote-cancelar">Cancelar lote</button>' +
      '<button type="button" class="btn plain" data-action="atualizar-operacao">Atualizar estado</button></div>' +
      '</div></section></aside></div>';
    var andamento = E.loteAtual && E.loteAtual.itens && E.loteAtual.itens.length
      ? '<section class="card"><div class="card-head"><h2>Lote atual</h2>' +
        A.statusHtml(E.loteAtual.processando ? 'Em andamento' : 'Sem processamento',
          E.loteAtual.processando ? 'pending' : 'ok') + '</div>' +
        '<div class="progress-label"><span>Progresso</span><span>' +
        esc(E.loteAtual.progresso ? E.loteAtual.progresso.texto : '') + '</span></div>' +
        '<div class="bar"><span style="width:' +
        esc(E.loteAtual.progresso ? E.loteAtual.progresso.percentual : 0) + '%"></span></div>' +
        '<div class="row"><button type="button" class="btn secondary" data-action="lote-pausar">Pausar</button>' +
        '<button type="button" class="btn primary" data-action="lote-retomar">Retomar pendentes</button>' +
        '<button type="button" class="btn plain" data-action="atualizar-operacao">Atualizar estado</button></div>' +
        E.loteAtual.itens.map(function (i) {
          return '<div class="line"><div><h3>' + esc(i.posicao + '. ' + i.titulo) +
            '</h3><p class="muted">' + esc(A.dataHora(i.horario)) +
            (i.detalhe && i.status !== 'enviada'
              ? ' · ' + esc(i.detalhe) : '') + '</p></div>' +
            A.statusHtml(i.status, ['enviada','aprovada','simulada'].includes(i.status) ? 'ok' :
              i.status === 'erro' || i.status === 'duvidosa' ? 'err' : 'pending') + '</div>';
        }).join('') + '</section>'
      : A.vazio('Nenhum lote em andamento', 'O progresso real aparece aqui durante o envio.');
    var historico = E.log.length ? '<section class="card">' + E.log.map(function (l) {
      return '<div class="line"><div><h3>' + esc(l.titulo || 'Registro') +
        '</h3><p class="muted">' + esc(A.dataHora(l.em)) +
        (l.grupoNome ? ' · ' + esc(l.grupoNome) : '') + '</p></div>' +
        A.statusHtml(l.status || 'registrado', ['enviada','aprovada','simulada'].includes(l.status) ? 'ok' :
          l.status === 'erro' || l.status === 'duvidosa' ? 'err' : 'pending') + '</div>';
    }).join('') + '</section>'
      : A.vazio('Histórico vazio', 'Registros reais do servidor aparecem aqui.');
    var listaAg = Array.isArray(E.agendamentosServidor) ? E.agendamentosServidor : [];
    var agendados = listaAg.length
      ? '<section class="card">' + listaAg.map(function (ag) {
          var ofertasAg = Array.isArray(ag.ofertas) ? ag.ofertas : [];
          var botoes = '';
          if (ag.estado === 'agendado' || ag.estado === 'executando') {
            botoes += '<button type="button" class="btn secondary" data-action="agendamento-controlar" data-id="' + esc(ag.id) + '" data-acao="pausar">Pausar</button>';
          }
          if (ag.estado === 'pausado') {
            botoes += '<button type="button" class="btn secondary" data-action="agendamento-controlar" data-id="' + esc(ag.id) + '" data-acao="retomar">Retomar</button>';
          }
          if (['agendado', 'pausado', 'executando'].includes(ag.estado)) {
            botoes += '<button type="button" class="btn danger-btn" data-action="agendamento-controlar" data-id="' + esc(ag.id) + '" data-acao="cancelar">Cancelar</button>';
          }
          return '<div class="line"><div><h3>' + esc(ag.destino_nome || ag.destino_jid || 'Lote agendado') + '</h3>' +
            '<p class="muted">' + esc(A.dataHora(ag.executar_em)) + ' · ' + ofertasAg.length +
            ' oferta(s) · intervalo ' + esc(ag.intervalo_segundos || 120) + 's' +
            (ag.erro ? ' · ' + esc(ag.erro) : '') + '</p></div>' +
            A.statusHtml(ag.estado || 'agendado', ag.estado === 'concluido' ? 'ok' :
              ['cancelado', 'nao_executado', 'impedido_bloqueio', 'concluido_com_erros'].includes(ag.estado) ? 'err' : 'pending') +
            botoes + '</div>';
        }).join('') + '</section>'
      : A.vazio('Nenhum agendamento', E.agendamentosErro ||
          'Aprove as ofertas, escolha destino e “Agendar no servidor”.');
    return A.cabecalhoPagina('Lotes', 'Fila revisável, aprovação explícita e destino confirmado',
      '<button type="button" class="btn secondary" data-go="garimpo">Garimpar</button>') +
      A.abas([['montar', 'Montar lote'], ['agendados', 'Agendados'],
        ['andamento', 'Em andamento'], ['historico', 'Histórico']],
        E.lotTab, 'lotes-aba') +
      (E.filaPendentePersistencia
        ? '<div class="alert" role="alert" style="margin-bottom:16px">' +
          'A fila ainda não foi salva no servidor. As ofertas continuam ' +
          'neste aparelho, sem duplicar. ' +
          '<button type="button" class="btn primary" ' +
          'data-action="fila-salvar-novamente">Salvar fila novamente</button></div>'
        : '') +
      (E.lotTab === 'agendados' ? agendados :
       E.lotTab === 'andamento' ? andamento :
       E.lotTab === 'historico' ? historico : montar);
  }
  async function enviarLote() {
    var excecaoMariana = E.homologacao && E.excecaoTransportePermitida;
    if (!A.ehAdmin() && !excecaoMariana) {
      throw new Error('Somente Lucas e Bárbara podem enviar para o grupo oficial.');
    }
    if (!E.destino) throw new Error('Marque explicitamente o grupo de destino antes de enviar.');
    var sel = selecionadas();
    var aprovadas = sel.filter(function (x) {
      return A.aprovada(x.item) && !A.precisaNovaAprovacao(x.item);
    });
    if (excecaoMariana && !A.ehAdmin() && aprovadas.length !== 1) {
      throw new Error('Exceção de homologação: envie exatamente uma oferta aprovada por vez para o seu grupo de teste.');
    }
    if (!aprovadas.length) {
      throw new Error('Nenhuma oferta selecionada está aprovada. Revise a mensagem final e aprove explicitamente.');
    }
    if (aprovadas.some(function (x) { return ehFixtureSimulacao(x.item); })) {
      throw new Error('Oferta fictícia do Laboratório de Testes não pode ser enviada de verdade. Selecione uma oferta real aprovada.');
    }
    if (aprovadas.length !== sel.length) {
      throw new Error('Há oferta selecionada sem aprovação válida. Aprove ou desmarque antes de enviar.');
    }
    var ok = await A.confirmar(
      excecaoMariana ? 'Enviar oferta de teste?' : 'Enviar lote?',
      aprovadas.length + ' oferta(s) aprovada(s) para ' + E.destino.nome +
      '. Preço, link, titularidade e destino serão reconfirmados pelo servidor.',
      excecaoMariana ? 'Enviar oferta de teste' : 'Enviar lote');
    if (!ok) return;
    var ofertas = aprovadas.map(function (x) {
      var item = x.item;
      return Object.assign({}, A.itemProduto(item), {
        titulo: A.tituloProduto(A.itemProduto(item)),
        aprovacaoId: item.aprovacaoId || A.itemProduto(item).aprovacaoId,
        aprovacaoVersao: item.aprovacaoVersao,
        precoSnapshot: item.precoSnapshot || A.itemProduto(item).precoSnapshot,
        mensagemAprovada: item.mensagemAprovada || A.itemProduto(item).mensagemAprovada,
        estado: item.estado, selecionada: true
      });
    });
    var r = await A.api('/api/whatsapp-auto/enviar-lote', 'POST', {
      ofertas: ofertas, destinoJid: E.destino.jid, simulacao: false
    });
    E.ultimoResultadoLote = r;
    var resultados = r.resultados || [];
    var enviadas = resultados.filter(function (x) { return x.status === 'enviada'; });
    if (window.FilaUsuario && resultados.length) {
      var reconciliada = window.FilaUsuario.reconciliar(E.fila, resultados);
      E.fila = reconciliada.fila;
      if (window.GarimpoEnviados) {
        window.GarimpoEnviados.marcarEnviados(reconciliada.removidas
          .map(function (i) { return A.itemProduto(i); }));
      }
    }
    resultados.forEach(function (res) {
      var item = E.fila.find(function (i) {
        return A.tituloProduto(A.itemProduto(i)) === res.titulo;
      });
      if (item && res.status !== 'enviada') {
        item.estado = res.status;
        item.motivo = res.motivoDetalhe || res.motivo || '';
      }
    });
    var filaSalva = true;
    try { await A.salvarFilaAgora(); } catch (e) { filaSalva = false; }
    await A.atualizarOperacao();
    A.aviso(enviadas.length ? 'Lote processado' : 'Nada foi enviado',
      enviadas.length + ' enviada(s) confirmada(s) de ' + resultados.length +
      ' processada(s) para ' + E.destino.nome + '.' +
      (filaSalva ? '' : ' A fila ainda não foi salva no servidor; ' +
        'toque em “Salvar fila novamente” em Lotes.'));
    A.notificar(enviadas.length + ' oferta(s) enviada(s) para ' + E.destino.nome + '.');
  }

  /* ---------------- Laboratório ---------------- */
  function resultadoLabHtml() {
    var r = E.labResultado;
    if (!r) return A.vazio('Nenhuma simulação executada',
      'Os resultados aparecem aqui sem enviar nada ao WhatsApp.');
    var resultados = r.resultados || [];
    return '<div class="result-list"><div class="success-box">' +
      esc(r.mensagem || 'Simulação concluída. Nada foi enviado ao WhatsApp.') + '</div>' +
      resultados.map(function (x) {
        var texto = x.payload && (x.payload.text || x.payload.caption);
        return '<article class="result-item"><div class="row between"><h3>' +
          esc(x.titulo || 'Oferta') + '</h3>' +
          A.statusHtml(x.status || 'simulada',
            x.status === 'simulada' ? 'ok' : 'pending') + '</div>' +
          (x.motivoDetalhe || x.motivo ? '<p class="muted">' +
            esc(x.motivoDetalhe || x.motivo) + '</p>' : '') +
          (texto ? '<div class="preview">' + esc(texto) + '</div>' : '') +
          '</article>';
      }).join('') + '</div>';
  }
  function paginaLaboratorio() {
    return A.cabecalhoPagina('Laboratório de Testes',
      'Homologação · mesma validação do fluxo real, transporte desativado',
      A.statusHtml('Homologação', 'pending')) +
      '<div class="notice" style="margin-bottom:16px">WhatsApp oficial não conectado aqui. ' +
      'Nenhum comando desta tela envia mensagem real.</div>' +
      '<section class="card"><div class="card-head"><h2>Teste de fluxo</h2></div>' +
      '<div class="row">' +
      '<button type="button" class="btn secondary" data-action="lab-carregar">Carregar ofertas simuladas</button>' +
      '<button type="button" class="btn secondary" data-action="lab-gerador">Abrir simulada no Gerador</button>' +
      '<button type="button" class="btn primary" data-action="lab-simular-lote">Simular lote completo</button>' +
      '<button type="button" class="btn primary" data-action="lab-simular-fila">Simular fila selecionada</button>' +
      '</div>' +
      (E.labStatus ? '<p role="status" style="margin-top:14px">' + esc(E.labStatus) + '</p>' : '') +
      '<div style="margin-top:16px">' + resultadoLabHtml() + '</div></section>';
  }
  function destinoSimulacao() {
    if (E.destino) return E.destino.jid;
    // Homologacao: destino simulado explicito, sem grupo oficial.
    if (E.homologacao) return 'homologacao-simulacao';
    return null;
  }
  async function simularIndividual(indice) {
    if (itemBloqueadoFila(E.fila[indice])) {
      A.aviso('Oferta bloqueada', motivoItemBloqueado(E.fila[indice]));
      return;
    }
    if (!destinoSimulacao()) {
      throw new Error('Marque explicitamente o grupo de destino em Lotes antes de simular.');
    }
    var selecaoAnterior = E.fila.map(function (x) { return Boolean(x.selecionada); });
    // Resultado/payload da simulacao individual moram no Laboratorio:
    // navegar antes, com status visivel, nunca concluir em silencio
    // na tela de Lotes.
    A.ir('laboratorio');
    E.labStatus = 'Simulando a oferta individual com reconfirmação operacional…';
    E.labResultado = null;
    A.render();
    try {
      E.fila.forEach(function (x, i) { x.selecionada = i === indice; });
      await simularFila();
    } finally {
      E.fila.forEach(function (x, i) { x.selecionada = selecaoAnterior[i]; });
      try { await A.salvarFilaAgora(); } catch (e) { /* aviso ja exibido */ }
      A.render();
    }
  }
  async function simularFila() {
    if (E.simulando) return;
    E.simulando = true;
    try { return await simularFilaInterno(); } finally { E.simulando = false; }
  }
  async function simularFilaInterno() {
    var destino = destinoSimulacao();
    if (!destino) {
      throw new Error('Marque explicitamente o grupo de destino em Lotes antes de simular a fila.');
    }
    E.labStatus = 'Simulando a fila selecionada com reconfirmação operacional…';
    E.labResultado = null;
    A.render();
    try {
      await A.salvarFilaAgora();
      var r = await A.api('/api/homologacao/simular-fila', 'POST', {
        destinoJid: destino, grupoJid: destino,
        execucaoId: (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : String(Date.now())
      });
      E.labResultado = r;
      // Fila do servidor manda: item rebaixado para revisao apos
      // reconfirmacao falha nao continua aprovado na tela.
      if (Array.isArray(r.fila)) E.fila = r.fila;
      // Resumo unico: a caixa de resultado ja exibe r.mensagem; o
      // status nao repete o mesmo texto em linha simples acima dela.
      E.labStatus = '';
      await A.atualizarOperacao();
      A.render();
    } catch (e) {
      E.labStatus = 'A simulação não foi concluída.';
      A.render();
      throw e;
    }
  }

  A.registrarPagina('inicio', paginaDashboard);
  A.registrarPagina('garimpo', paginaGarimpo);
  A.registrarPagina('lotes', paginaLotes);
  A.registrarPagina('laboratorio', paginaLaboratorio);
  async function controlarLotePainel(acao) {
    if (A.ehAdmin()) {
      // Admin: painel principal (WhatsApp principal), como antes.
      E.waStatus = await A.api('/api/whatsapp-auto/' + acao, 'POST', {});
      // Retomada efetiva no servidor: so pendentes, sem selecao manual.
      var ret = (E.waStatus && E.waStatus.retomada) || {};
      A.toast(acao === 'pausar' ? 'Lote pausado pelo servidor.' :
        acao === 'cancelar' ? 'Lote cancelado pelo servidor. Itens restantes não serão enviados.' :
        (ret.mensagem || (ret.iniciada
          ? 'Retomando ' + ret.pendentes + ' oferta(s) pendente(s).'
          : 'Pausa removida pelo servidor.')));
      A.render();
      return;
    }
    // Operador: somente os proprios agendamentos; nunca o principal.
    await A.atualizarOperacao();
    var lista = Array.isArray(E.agendamentosServidor) ? E.agendamentosServidor : [];
    var alvo = acao === 'retomar'
      ? lista.find(function (ag) { return ag.estado === 'pausado'; })
      : lista.find(function (ag) { return ag.estado === 'executando'; }) ||
        lista.find(function (ag) { return ag.estado === 'agendado'; });
    if (!alvo) throw new Error('Nenhum agendamento seu para ' + acao + ' agora.');
    await A.api('/api/agendamentos/' + encodeURIComponent(alvo.id) + '/' + acao, 'POST', {});
    A.toast('Seu agendamento foi atualizado: ' + acao + '.');
    await A.atualizarOperacao();
  }

  async function criarAgendamentoServidor() {
    var campo = document.getElementById('lote-data');
    if (!campo || !campo.value) throw new Error('Escolha data e horário futuros antes de criar o agendamento.');
    var destinoJid = destinoSimulacao();
    if (!destinoJid) throw new Error('Marque o grupo de destino antes de agendar.');
    var destinoNome = E.destino ? E.destino.nome : 'Destino simulado (homologação)';
    var sel = selecionadas();
    var aprovadas = sel.filter(function (x) {
      return (A.aprovada(x.item) && !A.precisaNovaAprovacao(x.item)) ||
        (E.homologacao && ehFixtureSimulacao(x.item) && x.item.mensagemAprovada);
    });
    if (!aprovadas.length || aprovadas.length !== sel.length) throw new Error('Aprove coletivamente todas as selecionadas antes de agendar.');
    var ofertas = aprovadas.map(function (x) { var item=x.item; var prod=A.itemProduto(item); return Object.assign({}, prod, { titulo:A.tituloProduto(prod), aprovacaoId:item.aprovacaoId||prod.aprovacaoId, aprovacaoVersao:item.aprovacaoVersao, precoSnapshot:item.precoSnapshot||prod.precoSnapshot, mensagemAprovada:item.mensagemAprovada||prod.mensagemAprovada, estado:item.estado, selecionada:true }); });
    var intervaloCampo=document.getElementById('lote-intervalo');
    var r=await A.api('/api/agendamentos','POST',{destinoJid:destinoJid,destinoNome:destinoNome,executarEm:campo.value,intervaloSegundos:Number(intervaloCampo&&intervaloCampo.value)||120,ofertas:ofertas});
    A.gravarJson('affiliatesyncLoteAgendadoV1',{id:r.agendamento.id,horario:r.agendamento.executar_em});
    A.toast('Lote agendado no servidor para '+A.dataHora(r.agendamento.executar_em)+'.');
    E.lotTab='agendados';
    await A.atualizarOperacao();
  }
  A.registrarAcoes({
    'atualizar-operacao': function () { return A.atualizarOperacao(); },
    'nova-oferta': function () { limparGerador(); abrirGerador(null); },
    'acesso-rapido': function () { abrirAcessoRapido(); },
    'garimpo-rapido': function (btn) { irParaControleGarimpo(btn.dataset.valor); },
    'garimpo-aba': function (btn) { E.garTab = btn.dataset.valor; A.render(); },
    'lotes-aba': function (btn) { E.lotTab = btn.dataset.valor; A.render(); if (E.lotTab === 'agendados') return A.atualizarOperacao(); },
    'garimpo-mercado': function (btn) {
      var anterior = E.mercado;
      E.mercado = btn.dataset.valor;
      A.render();
      if (!E.termo) return;
      // Todos -> isolada com mesmo termo: reaproveita resultado ja
      // buscado (mesma rota servidor) sem nova chamada que dispara
      // rate-limit Shopee; so refaz se a plataforma nao veio/falhou.
      if (anterior === 'todos' && E.mercado !== 'todos' &&
          E.produtos.some(function (p) {
            return (p.marketplace || p.plataforma) === E.mercado;
          }) && E.produtosErro.indexOf(A.nomeMarketplace(E.mercado)) < 0) {
        E.produtos = E.produtos.filter(function (p) {
          return (p.marketplace || p.plataforma) === E.mercado;
        });
        E.escolhidos.clear();
        E.produtosStatus = E.produtos.length +
          ' produto(s) real(is) encontrado(s).';
        E.produtosErro = '';
        A.render();
        return;
      }
      return executarBusca(E.termo);
    },
    'garimpo-filtros': function () { E.filtrosAbertos = !E.filtrosAbertos; A.render(); },
    'form:garimpo-busca': function (form) {
      var termo = new FormData(form).get('termo').trim();
      if (!termo) throw new Error('Informe a palavra-chave.');
      return executarBusca(termo);
    },
    'form:garimpo-link': async function (form) {
      var link = new FormData(form).get('link').trim();
      E.linkBusca = link;
      E.produtos = []; E.escolhidos.clear();
      E.produtosStatus = 'Buscando o anúncio exato pelo link…';
      E.produtosErro = '';
      A.render();
      try {
        var p = await produtoPorLink(link);
        E.produtos = [p];
        // Bloqueado nunca nasce selecionado: contador e botao
        // coletivo consideram somente ofertas elegiveis.
        E.escolhidos = produtoElegivelGarimpo(p) ? new Set(['0']) : new Set();
        E.produtosStatus = produtoElegivelGarimpo(p)
          ? 'Anúncio exato encontrado e selecionado.'
          : 'Anúncio exato encontrado, mas não selecionável: ' +
            (p.motivoBloqueio || p.motivoTitularidade ||
             'titularidade não comprovada nesta conta.');
      } catch (e) {
        E.produtos = [];
        E.produtosErro = 'Não foi possível buscar agora. ' + e.message;
        E.produtosStatus = '';
      }
      A.render();
    },
    'form:garimpo-loja': async function (form) {
      var loja = new FormData(form).get('loja').trim();
      E.lojaBusca = loja;
      if (!loja) throw new Error('Informe o nome da loja.');
      E.produtos = []; E.lojas = []; E.escolhidos.clear();
      E.produtosStatus = 'Buscando lojas na Shopee…'; A.render();
      var r = await A.api('/api/shopee/lojas?q=' + encodeURIComponent(loja));
      E.lojas = r.lojas || [];
      E.produtosStatus = E.lojas.length
        ? 'Escolha a loja para ver os produtos.' : 'Nenhuma loja encontrada com esse nome.';
      A.render();
    },
    'garimpo-loja-escolher': async function (btn) {
      var loja = E.lojas[Number(btn.dataset.indice)];
      if (!loja) return;
      E.produtos = []; E.escolhidos.clear();
      E.produtosStatus = 'Buscando produtos da loja ' + (loja.nome || loja.shopId) + '…';
      A.render();
      var r = await A.api('/api/shopee/buscar?shopId=' +
        encodeURIComponent(loja.shopId) + '&limit=20&sortType=2');
      var nodes = r.produtos || r.nodes ||
        (r.data && r.data.productOfferV2 && r.data.productOfferV2.nodes) || [];
      E.produtos = nodes.filter(function (p) {
        return String(p.shopId) === String(loja.shopId);
      }).map(function (p) {
        return Object.assign({}, p, { marketplace: 'shopee', plataforma: 'shopee' });
      });
      E.escolhidos.clear();
      E.produtosStatus = E.produtos.length + ' produto(s) da loja ' +
        (loja.nome || loja.shopId) + '.';
      A.render();
    },
    'change:produto-escolhido': function (campo) {
      var produto = E.produtos[Number(campo.dataset.indice)];
      if (campo.checked && produtoElegivelGarimpo(produto)) {
        E.escolhidos.add(campo.dataset.indice);
      } else {
        E.escolhidos.delete(campo.dataset.indice);
      }
      A.render();
    },
    'change:garimpo-categoria': function (campo) { E.categoria = campo.value; A.render(); },
    'change:garimpo-ordenacao': function (campo) { E.ordenacao = campo.value; A.render(); },
    'change:garimpo-cupom': function (campo) { E.cupomSelecionado = campo.value; },
    'produto-gerador': function (btn) {
      var p = E.produtos[Number(btn.dataset.indice)] || E.geradorProduto;
      if (!p) return;
      if (!produtoElegivelGarimpo(p)) {
        A.aviso('Oferta bloqueada', p.motivoBloqueio || p.motivoTitularidade ||
          'Não selecionável: titularidade do link não comprovada nesta conta.');
        return;
      }
      abrirGerador(p, { status: 'Oferta real do Garimpo. Confira a mensagem antes de adicionar à fila.' });
    },
    'fila-gerador': function (btn) {
      var item = E.fila[Number(btn.dataset.indice)];
      if (!item) return;
      if (itemBloqueadoFila(item)) {
        A.aviso('Oferta bloqueada', motivoItemBloqueado(item));
        return;
      }
      var p = Object.assign({}, A.itemProduto(item), {
        precoSnapshot: item.precoSnapshot || (A.itemProduto(item) || {}).precoSnapshot,
        mensagemAprovada: item.mensagemAprovada || (A.itemProduto(item) || {}).mensagemAprovada
      });
      abrirGerador(p, { status: 'Oferta real da fila. Confira a mensagem antes de aprovar.' });
    },
    'produto-adicionar': async function (btn) {
      var p = E.produtos[Number(btn.dataset.indice)] || E.geradorProduto;
      if (!p) return;
      var r = await adicionarProdutos([p]);
      A.aviso('Fila de ofertas', relatorioAdicao(r));
      A.render();
    },
    'produtos-adicionar': async function () {
      var produtos = escolhidosElegiveis().map(function (i) {
        return E.produtos[Number(i)];
      }).filter(Boolean);
      var r = await adicionarProdutos(produtos);
      E.escolhidos.clear();
      A.aviso('Fila de ofertas', relatorioAdicao(r));
      A.render();
    },
    'form:gerador-link': async function (form) {
      var link = new FormData(form).get('link').trim();
      var seq = ++E.geradorSeq;
      E.geradorStatus = 'Buscando o anúncio exato…';
      abrirGerador(null, { link: link });
      try {
        var p = await produtoPorLink(link);
        if (seq !== E.geradorSeq) return;
        abrirGerador(p, { link: link, status: 'Produto encontrado automaticamente. Confira antes de adicionar à fila.' });
      } catch (e) {
        if (seq !== E.geradorSeq) return;
        abrirGerador(null, { link: link, status: e.message });
      }
    },
    'gerador-adicionar': async function () {
      if (!E.geradorProduto) return;
      var r = await adicionarProdutos([E.geradorProduto]);
      limparGerador();
      A.fecharModal();
      A.aviso('Fila de ofertas', relatorioAdicao(r));
      A.render();
    },
    'change:fila-selecionada': function (campo) {
      var item = E.fila[Number(campo.dataset.indice)];
      if (!item) return;
      if (campo.checked && itemBloqueadoFila(item)) {
        item.selecionada = false;
        campo.checked = false;
        A.aviso('Oferta bloqueada', motivoItemBloqueado(item));
        A.render();
        return;
      }
      item.selecionada = campo.checked;
      item.selecionadaEm = new Date().toISOString();
      A.invalidarRevisao();
      A.persistirFila();
      A.render();
    },
    'change:fila-todas': function (campo) {
      E.fila.forEach(function (item) {
        item.selecionada = campo.checked && !itemBloqueadoFila(item);
        item.selecionadaEm = new Date().toISOString();
      });
      A.invalidarRevisao();
      A.persistirFila();
      A.render();
    },
    'fila-mensagem': function (btn) {
      var chave = 'fila-' + btn.dataset.indice;
      if (E.expandidos.has(chave)) E.expandidos.delete(chave);
      else E.expandidos.add(chave);
      A.render();
    },
    'fila-mover': function (btn) {
      var i = Number(btn.dataset.indice);
      var j = i + Number(btn.dataset.delta);
      if (j < 0 || j >= E.fila.length) return;
      var tmp = E.fila[i];
      E.fila[i] = E.fila[j];
      E.fila[j] = tmp;
      A.invalidarRevisao();
      A.persistirFila();
      A.render();
    },
    'fila-menu': function (btn) {
      var i = Number(btn.dataset.indice);
      var item = E.fila[i];
      if (!item) return;
      A.abrirModal(A.tituloProduto(A.itemProduto(item)),
        '<div class="sheet-list">' +
        '<button type="button" data-menu="mensagem">Ver mensagem</button>' +
        '<button type="button" data-menu="copiar">Copiar mensagem</button>' +
        '<button type="button" data-menu="enviar">' +
        (excecaoMarianaAtiva() ? 'Enviar oferta de teste'
          : E.homologacao ? 'Simular individual aprovada' : 'Enviar individual aprovada') +
        '</button>' +
        '<button type="button" data-menu="remover" class="destructive">Remover da fila</button></div>');
      document.querySelectorAll('[data-menu]').forEach(function (b) {
        b.addEventListener('click', async function () {
          if (b.dataset.menu === 'mensagem') {
            E.expandidos.add('fila-' + i);
            A.fecharModal(); A.render();
          } else if (b.dataset.menu === 'copiar') {
            await A.copiar(item.mensagemAprovada || item.msg ||
              mensagemProposta(A.itemProduto(item)), 'Mensagem copiada.');
          } else if (b.dataset.menu === 'enviar') {
            A.fecharModal();
            A.ir('lotes');
            if (E.homologacao && !excecaoMarianaAtiva()) {
              await simularIndividual(i);
            } else if (itemBloqueadoFila(item)) {
              A.aviso('Oferta bloqueada', motivoItemBloqueado(item));
            } else {
              var selecaoAnterior = E.fila.map(function (x) { return Boolean(x.selecionada); });
              try {
                E.fila.forEach(function (x, indice) { x.selecionada = indice === i; });
                await enviarLote();
              } finally {
                E.fila.forEach(function (x, indice) {
                  if (E.fila[indice]) x.selecionada = selecaoAnterior[indice];
                });
              }
            }
          } else if (b.dataset.menu === 'remover') {
            var ok = await A.confirmar('Remover da fila?',
              'Esta oferta sairá da fila salva. Nenhuma aprovação registrada é apagada do servidor.',
              'Remover');
            if (ok) {
              E.fila.splice(i, 1);
              A.invalidarRevisao();
              await A.salvarFilaAgora();
              A.render();
            }
          }
        });
      });
    },
    'fila-aprovar': async function (btn) {
      var i = Number(btn.dataset.indice);
      if (itemBloqueadoFila(E.fila[i])) {
        A.aviso('Oferta bloqueada', motivoItemBloqueado(E.fila[i]));
        return;
      }
      var selecaoAnterior = E.fila.map(function (x) { return Boolean(x.selecionada); });
      try {
        E.fila.forEach(function (item, indice) {
          item.selecionada = indice === i;
          item.selecionadaEm = new Date().toISOString();
        });
        // RO-003: segundo toque no mesmo item, sem mudanca de
        // conteudo, conclui a aprovacao da previa ja conferida.
        // Invalidar aqui a cada toque criava o loop infinito de
        // conferencia. So invalida se nao houver previa vigente
        // exatamente para este item/modelo.
        restaurarRevisaoPersistida();
        var previaVigente = E.revisaoChave === chaveRevisaoAtual() &&
          Boolean(previaDoItem(E.fila[i]));
        if (!previaVigente) A.invalidarRevisao();
        await A.salvarFilaAgora();
        if (E.pagina !== 'lotes') A.ir('lotes');
        await aprovarSelecionadas();
      } finally {
        E.fila.forEach(function (item, indice) {
          item.selecionada = selecaoAnterior[indice];
        });
        try { await A.salvarFilaAgora(); } catch (e) { /* aviso ja exibido */ }
        A.render();
      }
    },
    'fila-misturar': async function () {
      if (!window.MisturarCategorias) return;
      E.fila = window.MisturarCategorias.misturarCategorias(E.fila).fila;
      A.invalidarRevisao();
      await A.salvarFilaAgora();
      A.toast('Categorias misturadas entre as selecionadas.');
      A.render();
    },
    'fila-restaurar-ordem': async function () {
      if (!window.MisturarCategorias) return;
      E.fila = window.MisturarCategorias.restaurarOrdemOriginal(E.fila);
      A.invalidarRevisao();
      await A.salvarFilaAgora();
      A.toast('Ordem restaurada e fila salva.');
      A.render();
    },
    'fila-salvar-novamente': async function () {
      await A.salvarFilaAgora();
      A.toast('Fila salva no servidor.');
      A.render();
    },
    'fila-remover-selecionadas': async function () {
      var total = selecionadas().length;
      if (!total) { A.toast('Nenhuma oferta selecionada.'); return; }
      var ok = await A.confirmar('Remover selecionadas?',
        total + ' oferta(s) sairão da fila salva.', 'Remover');
      if (!ok) return;
      E.fila = E.fila.filter(function (i) { return !i.selecionada; });
      A.invalidarRevisao();
      await A.salvarFilaAgora();
      A.render();
    },
    'destino-abrir': function () { E.destinoAberto = !E.destinoAberto; A.render(); },
    'change:destino': async function (campo) {
      if (!campo.checked) {
        E.destino = null;
        A.render();
        return;
      }
      var destino = { jid: campo.dataset.jid, nome: campo.dataset.nome };
      if (A.ehAdmin()) {
        var st = await A.api('/api/whatsapp-auto/config', 'POST', {
          grupoJid: destino.jid, grupoNome: destino.nome,
          gruposJids: [destino.jid], gruposNomes: [destino.nome]
        });
        E.waStatus = st;
      } else {
        await A.api('/api/meu-whatsapp/destinos', 'POST', { jids: [destino.jid] });
      }
      E.destino = destino;
      E.destinoAberto = false;
      A.toast('Destino confirmado: ' + destino.nome);
      A.render();
    },
    'change:lote-modelo': function (campo) {
      var escolha;
      if (campo.value === 'padrao' || campo.value === 'sem') {
        escolha = { tipo: campo.value };
      } else {
        escolha = { tipo: 'modelo', id: campo.value };
      }
      A.gravarPreferencia('affiliatesyncModeloLoteEscolha', JSON.stringify(escolha));
      A.aplicarEscolhaModelo(escolha);
      A.invalidarRevisao();
      A.render();
    },
    'change:lote-quando': function (campo) {
      var campoData = document.getElementById('lote-data-campo');
      if (campoData) campoData.hidden = campo.value !== 'agendar';
      if (campo.value === 'agora') {
        A.gravarJson('affiliatesyncLoteAgendadoV1', {});
      }
    },
    'change:lote-data': function (campo) {
      // Escolher a data nao cria sozinho: botao explicito abaixo.
      if (campo.value) A.toast('Confira e toque em “Criar agendamento”.');
    },
    'lote-criar-agendamento': function () { return criarAgendamentoServidor(); },
    'lote-cancelar-agendamento': async function () {
      var ag=A.lerJson('affiliatesyncLoteAgendadoV1',{});
      if(ag.id)await A.api('/api/agendamentos/'+encodeURIComponent(ag.id)+'/cancelar','POST',{});
      A.gravarJson('affiliatesyncLoteAgendadoV1', {});
      A.toast('Agendamento cancelado.');A.render();
    },
    'change:lote-intervalo': async function (campo) {
      var valor = Math.min(600, Math.max(5, Number(campo.value) || 45));
      A.gravarJson('affiliatesyncLoteIntervaloV1', valor);
      if (A.ehAdmin()) {
        E.waStatus = await A.api('/api/whatsapp-auto/config', 'POST', {
          intervaloSegundos: valor
        });
      }
      A.toast('Intervalo salvo: ' + valor + ' segundos.');
      A.render();
    },
    'change:lote-limite': async function (campo) {
      var valor = Math.min(400, Math.max(1, Number(campo.value) || 100));
      if (A.ehAdmin()) {
        E.waStatus = await A.api('/api/whatsapp-auto/config', 'POST', {
          limiteDiario: valor
        });
      }
      A.toast('Limite diário salvo: ' + valor + '. Vale a partir do próximo lote.');
      A.render();
    },
    'change:lote-limite-operador': async function (campo) {
      var valor = Math.min(400, Math.max(1, Number(campo.value) || 100));
      var conta = campo.getAttribute('data-conta');
      if (A.ehAdmin() && conta) {
        var limites = {}; limites[conta] = valor;
        E.waStatus = await A.api('/api/whatsapp-auto/config', 'POST', { limitesPorOperador: limites });
      }
      A.toast('Limite de ' + conta + ' salvo: ' + valor + '. Vale a partir do próximo lote.');
      A.render();
    },
    'lote-revisar': function () { return revisarSelecionadas(); },
    'lote-aprovar': function () { return aprovarSelecionadas(); },
    'lote-enviar': function () { return enviarLote(); },
    'lote-simular': async function () {
      A.ir('laboratorio');
      await simularFila();
    },
    'agendamento-controlar': async function (btn) {
      await A.api('/api/agendamentos/' + encodeURIComponent(btn.dataset.id) + '/' + btn.dataset.acao, 'POST', {});
      A.toast('Agendamento atualizado: ' + btn.dataset.acao + '.');
      await A.atualizarOperacao();
    },
    'lote-pausar': async function () { return controlarLotePainel('pausar'); },
    'lote-cancelar': async function () { return controlarLotePainel('cancelar'); },
    'lote-retomar': async function () { return controlarLotePainel('retomar'); },
    'lab-carregar': async function () {
      var r = await A.api('/api/homologacao/carregar-simuladas', 'POST', {});
      if (Array.isArray(r.fila)) A.salvarFilaLocal(r.fila);
      E.labStatus = r.adicionadas + ' oferta(s) simulada(s) carregada(s) na fila.';
      A.render();
    },
    'lab-gerador': async function () {
      var r = await A.api('/api/homologacao/ofertas-simuladas');
      var oferta = (r.ofertas || [])[0];
      if (!oferta) throw new Error('Nenhuma oferta simulada disponível.');
      abrirGerador(oferta, { link: '', status: 'Oferta simulada de homologação, sem link real.' });
    },
    'lab-simular-lote': async function () {
      if (E.simulando) return;
      E.simulando = true;
      try {
        E.labStatus = 'Simulando lote completo…';
        E.labResultado = null;
        A.render();
        E.labResultado = await A.api('/api/homologacao/simular-lote', 'POST', { execucaoId: (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : String(Date.now()) });
        // Resumo unico na caixa de resultado, sem repetir no status.
        E.labStatus = '';
        A.render();
      } catch (e) {
        E.labStatus = 'A simulação não foi concluída.';
        A.render();
        throw e;
      } finally { E.simulando = false; }
    },
    'lab-simular-fila': function () { return simularFila(); }
  });
  window.AffiliateSyncOperacao = {
    cuponsLocais: cuponsLocais, mensagemProposta: mensagemProposta,
    produtoParaFila: produtoParaFila, adicionarProdutos: adicionarProdutos,
    ofertaParaServidor: ofertaParaServidor,
    produtoPorLink: produtoPorLink, extrairLinkCompartilhado: extrairLinkCompartilhado, revisarSelecionadas: revisarSelecionadas,
    aprovarSelecionadas: aprovarSelecionadas, selecionadas: selecionadas,
    produtoElegivelGarimpo: produtoElegivelGarimpo,
    escolhidosElegiveis: escolhidosElegiveis,
    abrirGerador: abrirGerador, cardProduto: cardProduto, itemBloqueadoFila: itemBloqueadoFila, cardFila: cardFila
  };
})();
