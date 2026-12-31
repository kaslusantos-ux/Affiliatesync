'use strict';
/* OS-001D integral — Gestão: Cupons, Meus Links e Estatísticas.
   Cupons/links importados locais são separados por conta; legado
   sem dono comprovável fica preservado e inacessível;
   links do servidor continuam por conta. Sem métrica inventada. */
(function () {
  var A = window.AffiliateSyncApp;
  var E = A.estado;
  var esc = A.esc;
  var buscaCupom = '';
  var buscaLink = '';
  var linksEscolhidos = new Set();

  function normalizarCupom(c, i) {
    return {
      id: c.id || ('c' + (c.codigo || c.code || i)),
      codigo: String(c.codigo || c.code || '').toUpperCase(),
      descricao: c.descricao || c.description || c.desc || '',
      marketplace: c.marketplace || c.loja || c.market || 'Shopee',
      categoria: c.categoria || c.category || '',
      economia: c.economia || '',
      validade: c.validade || c.validUntil || c.valid || '',
      favorito: Boolean(c.favorito || c.fav),
      pausado: Boolean(c.pausado || c.status === 'paused')
    };
  }
  function lerCupons() {
    var reais = A.lerJson('affiliatesyncCuponsReaisV1', []);
    var lista = [];
    var vistos = {};
    (Array.isArray(reais) ? reais : [])
      .forEach(function (c, i) {
        var n = normalizarCupom(c, i);
        var chave = n.marketplace + '|' + n.codigo;
        if (!n.codigo || vistos[chave]) return;
        if (/JBL20|TECH20/.test(JSON.stringify(c))) return;
        vistos[chave] = true;
        lista.push(n);
      });
    return lista;
  }
  function salvarCupons(lista) {
    A.gravarJson('affiliatesyncCuponsReaisV1', lista);
  }
  function paginaCupons() {
    var lista = lerCupons();
    var hoje = new Date().toISOString().slice(0, 10);
    var filtrada = lista.filter(function (c) {
      return !buscaCupom || (c.codigo + ' ' + c.descricao + ' ' + c.marketplace)
        .toLowerCase().includes(buscaCupom.toLowerCase());
    });
    return A.cabecalhoPagina('Cupons', 'Somente cupons reais cadastrados ou importados',
      '<button type="button" class="btn secondary" data-action="cupons-exportar">Exportar CSV</button>' +
      '<label class="btn secondary">Importar CSV<input type="file" accept=".csv,text/csv" ' +
      'data-change="cupons-importar" hidden></label>' +
      '<button type="button" class="btn primary" data-action="cupom-novo">＋ Novo cupom</button>') +
      '<div class="grid metrics">' +
      A.metrica('Cadastrados', lista.length, 'Cupons reais salvos', 'cupons') +
      A.metrica('Favoritos', lista.filter(function (c) { return c.favorito; }).length,
        'Marcados por você', 'check') +
      A.metrica('Válidos', lista.filter(function (c) {
        return !c.pausado && !(c.validade && c.validade < hoje);
      }).length, 'Sem expiração conhecida', 'calendar') +
      A.metrica('Expirados', lista.filter(function (c) {
        return c.validade && c.validade < hoje;
      }).length, 'Fora das listas de uso', 'clock') + '</div>' +
      '<section class="card"><form data-form="cupom-busca"><div class="searchline">' +
      '<div class="field"><label for="cupom-busca">Buscar cupom</label>' +
      '<input id="cupom-busca" name="busca" value="' + esc(buscaCupom) +
      '" placeholder="Código, descrição ou marketplace"></div>' +
      '<button type="submit" class="btn secondary" style="align-self:end">Buscar</button>' +
      '</div></form>' +
      (filtrada.length ? filtrada.map(function (c) {
        var expirado = c.validade && c.validade < hoje;
        return '<div class="list-row"><div class="list-main"><h3>' + esc(c.codigo) +
          (c.favorito ? ' ★' : '') + '</h3><p class="muted">' + esc(c.descricao) +
          '</p><p class="tiny">' + esc(c.marketplace) +
          (c.categoria ? ' · ' + esc(c.categoria) : '') +
          (c.validade ? ' · válido até ' + A.dataCurta(c.validade + 'T12:00:00') : '') +
          (c.economia ? ' · ' + esc(c.economia) : '') + '</p></div>' +
          '<div class="list-actions">' +
          A.statusHtml(expirado ? 'Expirado' : c.pausado ? 'Pausado' : 'Válido',
            expirado || c.pausado ? 'err' : 'ok') +
          '<button type="button" class="btn secondary" data-action="cupom-favorito" data-id="' +
          esc(c.id) + '">' + (c.favorito ? 'Desfavoritar' : 'Favoritar') + '</button>' +
          '<button type="button" class="btn secondary" data-action="cupom-copiar" data-id="' +
          esc(c.id) + '">Copiar</button>' +
          '<button type="button" class="btn secondary" data-action="cupom-usar" data-id="' +
          esc(c.id) + '"' + (expirado || c.pausado ? ' disabled' : '') + '>Usar</button>' +
          '<button type="button" class="btn secondary" data-action="cupom-editar" data-id="' +
          esc(c.id) + '">Editar</button>' +
          '<button type="button" class="btn danger-btn" data-action="cupom-remover" data-id="' +
          esc(c.id) + '">Remover</button></div></div>';
      }).join('') : A.vazio('Nenhum cupom encontrado',
        'Cadastre um cupom real da Shopee ou do Mercado Livre. Nenhum cupom é gerado automaticamente.')) +
      '</section>';
  }
  function abrirCupom(cupom) {
    var c = cupom || { marketplace: 'Shopee' };
    A.abrirModal(cupom ? 'Editar cupom' : 'Novo cupom',
      '<form data-form="cupom-salvar" class="form-grid">' +
      '<input type="hidden" name="id" value="' + esc(c.id || '') + '">' +
      '<div class="field"><label for="cupom-codigo">Código</label>' +
      '<input id="cupom-codigo" name="codigo" required value="' + esc(c.codigo || '') + '"></div>' +
      '<div class="field"><label for="cupom-marketplace">Marketplace</label>' +
      '<select id="cupom-marketplace" name="marketplace">' +
      ['Shopee', 'Mercado Livre', 'Amazon'].map(function (m) {
        return '<option' + (c.marketplace === m ? ' selected' : '') + '>' + m + '</option>';
      }).join('') + '</select></div>' +
      '<div class="field wide"><label for="cupom-descricao">Descrição real</label>' +
      '<input id="cupom-descricao" name="descricao" required value="' +
      esc(c.descricao || '') + '" placeholder="Ex.: 10% OFF acima de R$ 50"></div>' +
      '<div class="field"><label for="cupom-validade">Validade</label>' +
      '<input id="cupom-validade" name="validade" type="date" value="' +
      esc(c.validade || '') + '"></div>' +
      '<div class="field"><label for="cupom-categoria">Categoria</label>' +
      '<input id="cupom-categoria" name="categoria" value="' + esc(c.categoria || '') + '"></div>' +
      '<div class="field wide"><label for="cupom-economia">Economia</label>' +
      '<input id="cupom-economia" name="economia" value="' + esc(c.economia || '') + '"></div>' +
      '<label class="checkline"><input type="checkbox" name="favorito"' +
      (c.favorito ? ' checked' : '') + '>Favorito</label>' +
      '<label class="checkline"><input type="checkbox" name="pausado"' +
      (c.pausado ? ' checked' : '') + '>Pausado</label>' +
      '<div class="modal-actions wide"><button type="button" class="btn secondary" ' +
      'data-action="fechar-modal">Cancelar</button>' +
      '<button type="submit" class="btn primary">Salvar cupom</button></div></form>');
  }

  function linksCombinados() {
    var servidor = (E.linksServidor || []).map(function (l) {
      return Object.assign({}, l, {
        titulo: l.titulo || l.title || l.nome || 'Link',
        url: l.url || l.link || '', marketplace: l.marketplace || 'Shopee',
        origem: 'servidor'
      });
    });
    var importados = A.lerJson('affiliatesyncLinksImportadosV1', []);
    var locais = (Array.isArray(importados) ? importados : [])
      .map(function (l, i) {
      return {
        id: l.id || ('local-' + i), titulo: l.titulo || l.title || l.nome || 'Link',
        url: l.url || l.link || '', marketplace: l.marketplace || 'Shopee',
        foto: l.foto || l.imageUrl || '', criadaEm: l.criadaEm || l.createdAt || '',
        origem: 'local'
      };
    });
    var daFila = E.fila.map(function (item) {
      var p = A.itemProduto(item);
      return {
        id: 'fila-' + A.chaveItem(item), titulo: A.tituloProduto(p),
        url: A.linkProduto(p), marketplace: A.nomeMarketplace(A.marketplaceProduto(p)),
        foto: A.imagemProduto(p), criadaEm: item.criadaEm || '', origem: 'fila'
      };
    });
    var enviados = window.GarimpoEnviados ? window.GarimpoEnviados.ler().map(function (l) {
      return Object.assign({}, l, { origem: 'enviado' });
    }) : [];
    var vistos = {};
    return servidor.concat(locais, daFila, enviados).filter(function (l) {
      var chave = String(l.url || '').split('?')[0].toLowerCase();
      if (!chave || vistos[chave] || chave.includes('s.affiliatesync.app')) return false;
      vistos[chave] = true;
      return true;
    });
  }
  function aplicarPaginaLinks(r) {
    E.linksServidor = r.links || [];
    E.linksPagina = {
      pagina: r.pagina || 1,
      total: r.total != null ? r.total : E.linksServidor.length,
      totalPaginas: r.totalPaginas || 1,
      temProxima: !!r.temProxima,
      temAnterior: !!r.temAnterior
    };
  }
  async function irPaginaLinks(pagina) {
    var r = await A.api('/api/meus-links?pagina=' + pagina);
    aplicarPaginaLinks(r);
    A.render();
  }
  function paginaLinks() {
    var lista = linksCombinados();
    var pag = E.linksPagina || { pagina: 1, total: (E.linksServidor || []).length, totalPaginas: 1 };
    var filtrada = lista.filter(function (l) {
      return !buscaLink || (l.titulo + ' ' + l.marketplace + ' ' + l.url)
        .toLowerCase().includes(buscaLink.toLowerCase());
    });
    return A.cabecalhoPagina('Meus links', 'Links reais da sua conta e deste aparelho',
      '<button type="button" class="btn secondary" data-action="links-exportar">Exportar CSV</button>' +
      '<label class="btn secondary">Importar CSV<input type="file" accept=".csv,text/csv" ' +
      'data-change="links-importar" hidden></label>' +
      '<button type="button" class="btn primary" data-action="link-novo">＋ Novo link</button>') +
      '<div class="grid metrics">' +
      A.metrica('Links', pag.total, 'Registros reais no servidor (página ' + pag.pagina + ' de ' + pag.totalPaginas + ')', 'links') +
      A.metrica('Cliques', '—', 'Sem fonte real ainda', 'garimpo') +
      A.metrica('Vendas', '—', 'Sem fonte real ainda', 'check') +
      A.metrica('Comissão', '—', 'Sem fonte real ainda', 'estatisticas') + '</div>' +
      '<section class="card"><form data-form="link-busca"><div class="searchline">' +
      '<div class="field"><label for="link-busca">Buscar link</label>' +
      '<input id="link-busca" name="busca" value="' + esc(buscaLink) +
      '" placeholder="Título, marketplace ou URL"></div>' +
      '<button type="submit" class="btn secondary" style="align-self:end">Buscar</button>' +
      '</div></form>' +
      '<div class="action-strip" style="margin-top:14px"><span>' +
      linksEscolhidos.size + ' selecionado(s) do servidor</span>' +
      '<button type="button" class="btn secondary" data-action="links-revalidar">Ver preço salvo (não conferido)</button>' +
      '<button type="button" class="btn danger-btn" data-action="links-excluir">Excluir selecionados</button></div>' +
      (filtrada.length ? filtrada.map(function (l, i) {
        var servidor = l.origem === 'servidor';
        return '<div class="list-row"><div class="list-main">' +
          (servidor ? '<label class="checkline"><input type="checkbox" data-change="link-escolhido" data-id="' +
            esc(l.id) + '"' + (linksEscolhidos.has(String(l.id)) ? ' checked' : '') +
            '>Selecionar</label>' : '') +
          '<h3>' + esc(l.titulo) + '</h3><p class="tiny">' + esc(l.marketplace) +
          ' · ' + esc(l.origem) +
          (l.criadaEm ? ' · ' + A.dataCurta(l.criadaEm) : '') + '</p>' +
          '<a class="pill-link" target="_blank" rel="noopener" href="' + esc(l.url) + '">' +
          esc(l.url) + '</a></div><div class="list-actions">' +
          '<button type="button" class="btn secondary" data-action="link-copiar" data-url="' +
          esc(l.url) + '">Copiar</button>' +
          (servidor ? '<button type="button" class="btn secondary" data-action="link-mover" data-id="' +
            esc(l.id) + '" data-delta="-1">↑</button>' +
            '<button type="button" class="btn secondary" data-action="link-mover" data-id="' +
            esc(l.id) + '" data-delta="1">↓</button>' +
            '<button type="button" class="btn danger-btn" data-action="link-remover" data-id="' +
            esc(l.id) + '">Remover</button>' : '') +
          '</div></div>';
      }).join('') : A.vazio('Nenhum link encontrado',
        'Gere uma oferta no Garimpo ou cadastre um link real.')) +
      '<div class="row" style="margin-top:14px">' +
      '<button type="button" class="btn secondary" data-action="links-pagina-anterior"' +
      (pag.temAnterior ? '' : ' disabled') + '>Anterior</button>' +
      '<span class="tiny">Página ' + pag.pagina + ' de ' + pag.totalPaginas +
      ' · ' + pag.total + ' link(s) no servidor, sem descarte</span>' +
      '<button type="button" class="btn secondary" data-action="links-pagina-proxima"' +
      (pag.temProxima ? '' : ' disabled') + '>Próxima</button></div>' +
      '</section>';
  }
  function abrirLink() {
    A.abrirModal('Novo link',
      '<form data-form="link-salvar" class="form-grid">' +
      '<div class="field wide"><label for="link-titulo">Título</label>' +
      '<input id="link-titulo" name="titulo" required></div>' +
      '<div class="field"><label for="link-marketplace">Marketplace</label>' +
      '<select id="link-marketplace" name="marketplace">' +
      '<option>Shopee</option><option>Mercado Livre</option><option>Amazon</option></select></div>' +
      '<div class="field"><label for="link-preco">Preço conhecido (opcional)</label>' +
      '<input id="link-preco" name="preco" inputmode="decimal" placeholder="Ex.: 49,90"></div>' +
      '<div class="field wide"><label for="link-url">URL real</label>' +
      '<input id="link-url" name="url" type="url" required placeholder="https://…"></div>' +
      '<div class="modal-actions wide"><button type="button" class="btn secondary" ' +
      'data-action="fechar-modal">Cancelar</button>' +
      '<button type="submit" class="btn primary">Salvar no servidor</button></div></form>');
  }

  function paginaEstatisticas() {
    var fila = E.fila;
    var aprovadas = fila.filter(function (i) { return A.aprovada(i); }).length;
    var selecionadas = fila.filter(function (i) { return i.selecionada; }).length;
    var enviadas = Number((E.loteAtual && E.loteAtual.enviadas) ||
      (E.waStatus && E.waStatus.enviadosHoje) || 0);
    var porMercado = { shopee: 0, mercadolivre: 0, amazon: 0 };
    fila.forEach(function (item) {
      var m = A.marketplaceProduto(A.itemProduto(item));
      if (porMercado[m] != null) porMercado[m]++;
    });
    var maximo = Math.max(1, porMercado.shopee, porMercado.mercadolivre, porMercado.amazon);
    var estados = {};
    (E.log || []).forEach(function (l) {
      estados[l.status || 'registrado'] = (estados[l.status || 'registrado'] || 0) + 1;
    });
    return A.cabecalhoPagina('Estatísticas', 'Somente dados com fonte real nesta conta',
      '<button type="button" class="btn secondary" data-action="estatisticas-exportar">Exportar CSV</button>') +
      '<div class="grid metrics">' +
      A.metrica('Na fila', fila.length, selecionadas + ' selecionada(s)', 'lotes') +
      A.metrica('Aprovadas', aprovadas, 'Aprovação registrada', 'check') +
      A.metrica('Enviadas hoje', enviadas, 'Confirmadas pelo servidor', 'play') +
      A.metrica('Comissão', '—', 'Sem fonte real ainda', 'estatisticas') + '</div>' +
      '<div class="grid dashboard-grid">' +
      '<section class="card"><div class="card-head"><h2>Atividade do lote</h2></div>' +
      (Object.keys(estados).length ? Object.keys(estados).map(function (status) {
        return '<div class="line"><h3>' + esc(status) + '</h3>' +
          A.statusHtml(String(estados[status]),
            ['enviada','aprovada','simulada'].includes(status) ? 'ok' : status === 'erro' || status === 'duvidosa' ? 'err' : 'pending') +
          '</div>';
      }).join('') : '<div class="chart-empty">Sem registros reais de atividade ainda.<br>' +
        'Cliques, vendas e comissão ficam indisponíveis até existir fonte real.</div>') +
      '</section><section class="card"><div class="card-head"><h2>Marketplaces na fila</h2></div>' +
      [['Shopee', porMercado.shopee], ['Mercado Livre', porMercado.mercadolivre],
       ['Amazon', porMercado.amazon]].map(function (m) {
        return '<div style="margin-bottom:14px"><div class="progress-label"><span>' +
          m[0] + '</span><span>' + m[1] + '</span></div><div class="bar"><span style="width:' +
          Math.round((m[1] / maximo) * 100) + '%"></span></div></div>';
      }).join('') +
      '<p class="muted">Contagem real da fila salva desta conta.</p></section></div>';
  }

  A.registrarPagina('cupons', paginaCupons);
  A.registrarPagina('links', paginaLinks);
  A.registrarPagina('estatisticas', paginaEstatisticas);
  A.registrarAcoes({
    'limpar-estado-local': function () {
      buscaCupom = '';
      buscaLink = '';
      linksEscolhidos = new Set();
    },
    'form:cupom-busca': function (form) {
      buscaCupom = new FormData(form).get('busca').trim();
      A.render();
    },
    'cupom-novo': function () { abrirCupom(null); },
    'cupom-editar': function (btn) {
      abrirCupom(lerCupons().find(function (c) { return c.id === btn.dataset.id; }));
    },
    'form:cupom-salvar': function (form) {
      var d = Object.fromEntries(new FormData(form));
      var lista = lerCupons();
      var dados = normalizarCupom({
        id: d.id || ('c' + Date.now()),
        codigo: String(d.codigo).replace(/\s+/g, '').toUpperCase(),
        descricao: d.descricao.trim(), marketplace: d.marketplace,
        validade: d.validade, categoria: d.categoria.trim(),
        economia: d.economia.trim(), favorito: d.favorito === 'on',
        pausado: d.pausado === 'on'
      });
      if (!dados.codigo || !dados.descricao) {
        throw new Error('Preencha o código e a descrição real do cupom.');
      }
      if (d.id) lista = lista.map(function (c) { return c.id === d.id ? dados : c; });
      else lista.push(dados);
      salvarCupons(lista);
      A.fecharModal();
      A.toast('Cupom real salvo.');
      A.render();
    },
    'cupom-favorito': function (btn) {
      var lista = lerCupons().map(function (c) {
        if (c.id === btn.dataset.id) c.favorito = !c.favorito;
        return c;
      });
      salvarCupons(lista);
      A.render();
    },
    'cupom-copiar': function (btn) {
      var c = lerCupons().find(function (x) { return x.id === btn.dataset.id; });
      if (c) return A.copiar(c.codigo, 'Cupom copiado.');
    },
    'cupom-usar': function (btn) {
      var c = lerCupons().find(function (x) { return x.id === btn.dataset.id; });
      if (!c) return;
      E.cupomSelecionado = c.id;
      E.filtrosAbertos = true;
      A.ir('garimpo');
      A.toast('Cupom ' + c.codigo + ' selecionado para a próxima fila.');
    },
    'cupom-remover': async function (btn) {
      var ok = await A.confirmar('Remover cupom?',
        'O cupom sairá deste aparelho.', 'Remover');
      if (!ok) return;
      salvarCupons(lerCupons().filter(function (c) { return c.id !== btn.dataset.id; }));
      A.render();
    },
    'cupons-exportar': function () {
      var linhas = [['codigo', 'marketplace', 'categoria', 'descricao', 'validade', 'economia']]
        .concat(lerCupons().map(function (c) {
          return [c.codigo, c.marketplace, c.categoria, c.descricao, c.validade, c.economia];
        }));
      A.baixar('cupons-affiliatesync.csv',
        linhas.map(function (l) { return l.map(A.escaparCsv).join(';'); }).join('\n'),
        'text/csv;charset=utf-8');
    },
    'change:cupons-importar': async function (campo) {
      var arquivo = campo.files && campo.files[0];
      if (!arquivo) return;
      var texto = await arquivo.text();
      var lista = lerCupons();
      var novos = 0;
      texto.split(/\r?\n/).slice(1).forEach(function (linha) {
        var col = linha.split(';').map(function (v) {
          return v.replace(/^"|"$/g, '').trim();
        });
        if (!col[0] || !col[3]) return;
        lista.push(normalizarCupom({
          id: 'c' + Date.now() + novos, codigo: col[0],
          marketplace: col[1] || 'Shopee', categoria: col[2],
          descricao: col[3], validade: col[4], economia: col[5]
        }));
        novos++;
      });
      salvarCupons(lista);
      A.toast(novos + ' cupom(ns) importado(s).');
      A.render();
    },
    'form:link-busca': function (form) {
      buscaLink = new FormData(form).get('busca').trim();
      A.render();
    },
    'link-novo': function () { abrirLink(); },
    'links-pagina-anterior': function () {
      var pag = E.linksPagina || { pagina: 1 };
      return irPaginaLinks(Math.max(1, pag.pagina - 1));
    },
    'links-pagina-proxima': function () {
      var pag = E.linksPagina || { pagina: 1 };
      return irPaginaLinks(pag.pagina + 1);
    },
    'form:link-salvar': async function (form) {
      var d = Object.fromEntries(new FormData(form));
      var url = String(d.url || '').trim();
      if (!/^https:\/\//i.test(url)) throw new Error('Informe uma URL https real.');
      var r = await A.api('/api/meus-links', 'POST', {
        titulo: d.titulo.trim(), marketplace: d.marketplace, url: url,
        preco: d.preco ? Number(String(d.preco).replace(',', '.')) : null,
        criadaEm: new Date().toISOString()
      });
      aplicarPaginaLinks(r);
      A.fecharModal();
      A.toast('Link salvo no servidor.');
      A.render();
    },
    'change:link-escolhido': function (campo) {
      if (campo.checked) linksEscolhidos.add(campo.dataset.id);
      else linksEscolhidos.delete(campo.dataset.id);
      A.render();
    },
    'link-copiar': function (btn) { return A.copiar(btn.dataset.url, 'Link copiado.'); },
    'link-remover': async function (btn) {
      var ok = await A.confirmar('Remover link?',
        'O link sairá da sua conta no servidor.', 'Remover');
      if (!ok) return;
      var r = await A.api('/api/meus-links/excluir', 'POST', { ids: [btn.dataset.id] });
      aplicarPaginaLinks(r);
      linksEscolhidos.delete(btn.dataset.id);
      A.render();
    },
    'links-excluir': async function () {
      if (!linksEscolhidos.size) { A.toast('Selecione links do servidor.'); return; }
      var ok = await A.confirmar('Excluir selecionados?',
        linksEscolhidos.size + ' link(s) sairão da sua conta.', 'Excluir');
      if (!ok) return;
      var r = await A.api('/api/meus-links/excluir', 'POST', {
        ids: Array.from(linksEscolhidos)
      });
      aplicarPaginaLinks(r);
      linksEscolhidos.clear();
      A.render();
    },
    'link-mover': async function (btn) {
      var lista = E.linksServidor.slice();
      var i = lista.findIndex(function (l) { return String(l.id) === btn.dataset.id; });
      var j = i + Number(btn.dataset.delta);
      if (i < 0 || j < 0 || j >= lista.length) return;
      var tmp = lista[i]; lista[i] = lista[j]; lista[j] = tmp;
      var r = await A.api('/api/meus-links/ordem', 'POST', {
        ids: lista.map(function (l) { return l.id; })
      });
      if (r.links) aplicarPaginaLinks(r); else E.linksServidor = lista;
      A.render();
    },
    'links-revalidar': async function () {
      if (!linksEscolhidos.size) { A.toast('Selecione links do servidor.'); return; }
      var r = await A.api('/api/meus-links/revalidar', 'POST', {
        ids: Array.from(linksEscolhidos)
      });
      A.aviso('Preço salvo (não conferido)', (r.revalidados || []).length +
        ' link(s) com preço salvo exibido sem conferência agora. A reconfirmação de verdade acontece na aprovação/envio.');
    },
    'links-exportar': function () {
      var linhas = [['titulo', 'marketplace', 'url', 'origem', 'criadaEm']]
        .concat(linksCombinados().map(function (l) {
          return [l.titulo, l.marketplace, l.url, l.origem, l.criadaEm || ''];
        }));
      A.baixar('links-affiliatesync.csv',
        linhas.map(function (l) { return l.map(A.escaparCsv).join(';'); }).join('\n'),
        'text/csv;charset=utf-8');
    },
    'change:links-importar': async function (campo) {
      var arquivo = campo.files && campo.files[0];
      if (!arquivo) return;
      var texto = await arquivo.text();
      var imp = A.lerJson('affiliatesyncLinksImportadosV1', []);
      if (!Array.isArray(imp)) imp = [];
      var novos = 0;
      texto.split(/\r?\n/).forEach(function (linha) {
        var m = linha.match(/https:\/\/[^\s";]+/);
        if (!m || m[0].includes('s.affiliatesync.app')) return;
        if (imp.some(function (l) { return l.url === m[0]; })) return;
        imp.push({
          titulo: linha.split(';')[0].replace(/"/g, '').trim() || m[0],
          url: m[0], marketplace: /meli/i.test(m[0]) ? 'Mercado Livre' : 'Shopee',
          criadaEm: new Date().toISOString()
        });
        novos++;
      });
      A.gravarJson('affiliatesyncLinksImportadosV1', imp);
      A.toast(novos + ' link(s) real(is) importado(s).');
      A.render();
    },
    'estatisticas-exportar': function () {
      var linhas = [['metrica', 'valor', 'fonte'],
        ['na_fila', E.fila.length, 'fila da conta'],
        ['selecionadas', E.fila.filter(function (i) { return i.selecionada; }).length, 'fila da conta'],
        ['aprovadas', E.fila.filter(function (i) { return A.aprovada(i); }).length, 'fila da conta'],
        ['enviadas_hoje', Number((E.loteAtual && E.loteAtual.enviadas) || 0), 'servidor'],
        ['comissao', '', 'sem fonte real']];
      A.baixar('estatisticas-affiliatesync.csv',
        linhas.map(function (l) { return l.map(A.escaparCsv).join(';'); }).join('\n'),
        'text/csv;charset=utf-8');
    }
  });
  window.AffiliateSyncGestao = { lerCupons: lerCupons, linksCombinados: linksCombinados };
})();
