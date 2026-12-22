/* Pacote homologacao 21/12 - ajustes isolados, um PR por item. Producao intacta ate Lucas aprovar no aparelho. */
(function(){
  var agendado=false;
  function paginaAtual(){
    var ativo=document.querySelector('.bottom-nav .active,.bottom-nav [aria-current="page"]');
    var t=ativo?ativo.textContent.trim().toLowerCase():'';
    if(t.indexOf('garimpo')>=0)return'garimpo';
    if(t.indexOf('ofertas')>=0)return'ofertas';
    if(t.indexOf('dashboard')>=0)return'dashboard';
    var h=[].slice.call(document.querySelectorAll('h1,h2')).filter(function(e){return e.offsetParent!==null;}).map(function(e){return e.textContent.trim().toLowerCase();}).join(' ');
    if(h.indexOf('lotes')>=0)return'lotes';
    if(h.indexOf('garimpo')>=0)return'garimpo';
    if(h.indexOf('ofertas')>=0)return'ofertas';
    return'dashboard';
  }
  /* Item: contadores Lotes undefined */
  function contadores(){
    document.querySelectorAll('*').forEach(function(el){
      if(el.children.length===0&&el.textContent&&el.textContent.indexOf('undefined')>=0&&/Enviadas|Pendentes|Erros/.test(el.textContent)){
        el.textContent=el.textContent.replace(/undefined/g,'0');
      }
    });
  }
  function aplicar(){
    agendado=false;
    document.body.dataset.pagina=paginaAtual();
    contadores();
    if(window.__homologacaoPacoteAplicar)window.__homologacaoPacoteAplicar();
  }
  function agendar(){if(!agendado){agendado=true;requestAnimationFrame(aplicar);}}
  document.addEventListener('click',function(){setTimeout(agendar,50);},true);
  new MutationObserver(agendar).observe(document.documentElement,{childList:true,subtree:true,characterData:true});
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',agendar);else agendar();
})();
/* Item: grupos barra preta discreta, checkbox quadrado direita, multipla escolha, sem caixa branca/radio/botao extra */
(function(){var anterior=window.__homologacaoPacoteAplicar;window.__homologacaoPacoteAplicar=function(){if(anterior)anterior();
  document.querySelectorAll('label').forEach(function(l){var c=l.querySelector('input[type="checkbox"],input[type="radio"]');if(!c)return;var caixa=l.closest('div,section,fieldset')||l.parentElement;if(!caixa||!/grupo|destino/i.test(caixa.textContent||''))return;
    c.type='checkbox';c.style.cssText='order:2;margin-left:auto;width:20px;height:20px;border-radius:4px;accent-color:#22c55e;flex:0 0 auto';
    l.style.cssText='display:flex;align-items:center;gap:10px;justify-content:space-between;background:transparent;color:#fff;padding:8px 4px;border-bottom:1px solid rgba(255,255,255,.12)';
    caixa.style.cssText='background:#0b0b12!important;color:#fff!important;border:1px solid rgba(255,255,255,.14);border-radius:14px;padding:8px 12px;box-shadow:none';
    caixa.querySelectorAll('button').forEach(function(b){if(!/enviar|iniciar|pausar|retomar|cancelar/i.test(b.textContent))b.style.display='none';});
  });
};})();
/* Item: card ML igual Shopee, mesma funcao visual */
(function(){var anterior=window.__homologacaoPacoteAplicar;window.__homologacaoPacoteAplicar=function(){if(anterior)anterior();
  document.querySelectorAll('a[href*="meli.la"],a[href*="mercadolivre"]').forEach(function(a){var card=a.closest('article,li,div');while(card&&!card.querySelector('img'))card=card.parentElement;if(!card||card.dataset.cardPadrao)return;card.dataset.cardPadrao='ml';card.classList.add('card-padrao','card-ml');
    card.style.cssText+=';display:flex;flex-direction:column;gap:8px;border-radius:16px;overflow:hidden';
    var img=card.querySelector('img');if(img)img.style.cssText+=';width:100%;aspect-ratio:1/1;object-fit:cover;border-radius:12px';
    card.querySelectorAll('button,a').forEach(function(b){b.style.borderRadius='12px';});
  });
};})();
/* Item: Ofertas so aprovadas + Enviar Lotes */
(function(){var anterior=window.__homologacaoPacoteAplicar;window.__homologacaoPacoteAplicar=function(){if(anterior)anterior();if(document.body.dataset.pagina!=='ofertas')return;
  document.querySelectorAll('button,a').forEach(function(b){if(/Garimpar na Shopee/i.test(b.textContent)){b.textContent='Enviar Lotes';b.onclick=function(ev){ev.preventDefault();var mais=[].slice.call(document.querySelectorAll('button')).filter(function(x){return/Mais/.test(x.textContent);})[0];if(mais)mais.click();setTimeout(function(){var l=[].slice.call(document.querySelectorAll('button,a')).filter(function(x){return/^[^a-z]*Lotes$/i.test(x.textContent.trim());})[0];if(l)l.click();},80);};}});
};})();
/* Item: Garimpo sem Garimpar Shopee/Lotes, so Garimpar */
(function(){var anterior=window.__homologacaoPacoteAplicar;window.__homologacaoPacoteAplicar=function(){if(anterior)anterior();if(document.body.dataset.pagina!=='garimpo')return;
  document.querySelectorAll('button,a').forEach(function(b){var t=b.textContent.trim();if(/Garimpar na Shopee/i.test(t))b.textContent='Garimpar';if(/^(Abrir )?Lotes$/i.test(t)&&b.offsetParent!==null&&!b.closest('.bottom-nav'))b.style.display='none';});
};})();
/* Item: Gerador ML sem Shopee */
(function(){var anterior=window.__homologacaoPacoteAplicar;window.__homologacaoPacoteAplicar=function(){if(anterior)anterior();
  document.querySelectorAll('select').forEach(function(s){var op=[].slice.call(s.options).map(function(o){return o.textContent;}).join(' ');if(!/Shopee/.test(op)||!/Mercado Livre/.test(op))return;var ml=/mercado|ml|amazon|outros/i.test(s.value+' '+s.options[s.selectedIndex].textContent)&&!/^[^a-z]*shopee$/i.test(s.options[s.selectedIndex].textContent.trim());
    document.querySelectorAll('[aria-label*="Shopee"],section,div').forEach(function(el){if(el.children.length&&/Buscar oferta na Shopee/.test(el.textContent||'')&&el.textContent.length<800)el.style.display=ml?'none':'';});
  });
};})();


// URGENTE_ML_LINK_FRONT_20261221
;(function(){
  let agendado=false;
  function limpar(){
    agendado=false;
    const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
    const nos=[];let no;
    while(no=walker.nextNode()){if(/mercadolivre[^\s]*matt_|mercadolivre[^\s]*\/social\//i.test(no.nodeValue))nos.push(no);}
    nos.forEach(n=>{n.nodeValue=n.nodeValue.replace(/https?:\/\/[^\s"'<>]+/gi,'Link meli.la não gerado — envio bloqueado');});
  }
  function agendar(){if(agendado)return;agendado=true;requestAnimationFrame(limpar);}
  new MutationObserver(agendar).observe(document.documentElement,{childList:true,subtree:true,characterData:true});
  agendar();
})();


/* Item: Ofertas sem barra Buscar produtos no final */
(function(){var anterior=window.__homologacaoPacoteAplicar;window.__homologacaoPacoteAplicar=function(){if(anterior)anterior();if(document.body.dataset.pagina!=='ofertas')return;document.querySelectorAll('input[placeholder*="Buscar produtos"],input[placeholder*="Buscar produto"]').forEach(function(inp){var caixa=inp.closest('form,section,div');if(caixa&&caixa.querySelector('button')){caixa.style.display='none';caixa.style.margin='0';caixa.style.padding='0';}});};})();

/* Item: fila uma vez em cada pagina, sem duplicacao */
(function(){var anterior=window.__homologacaoPacoteAplicar;window.__homologacaoPacoteAplicar=function(){if(anterior)anterior();var vistos={};document.querySelectorAll('[id]').forEach(function(el){if(!/fila|queue/i.test(el.id))return;if(vistos[el.id]){el.style.display='none';}else{vistos[el.id]=1;}});var barras=[];document.querySelectorAll('div,section,aside').forEach(function(el){var t=(el.textContent||'').trim();if(el.children.length&&el.children.length<8&&/ofertas? na fila|fila de envio/i.test(t)&&t.length<220)barras.push(el);});barras.slice(1).forEach(function(el){el.style.display='none';});};})();

/* Item: sem jitter de setInterval no DOM - sem pulse/transicao nas barras, escrita so quando muda */
(function(){if(!document.getElementById('homologacao-sem-jitter')){var s=document.createElement('style');s.id='homologacao-sem-jitter';s.textContent='#filaUsuarioBarra,#loteProgressoBox,.lote-status,.fila-usuario{animation:none!important;transition:none!important}';document.head.appendChild(s);}})();

/* Item: card Garimpo ML/Amazon igual Shopee, informacoes reais, comissao confirmar honesto */
(function(){var produtos=[];function coletar(o){if(!o||typeof o!=='object')return;if(Array.isArray(o)){o.forEach(coletar);return;}var nome=o.nome||o.titulo||o.title;if(nome&&(o.marketplace||o.loja||o.vendedor||o.linkAfiliado||o.link))produtos.push(o);Object.keys(o).forEach(function(k){if(o[k]&&typeof o[k]==='object')coletar(o[k]);});}if(window.fetch&&!window.__homologacaoFetchCard){window.__homologacaoFetchCard=1;var orig=window.fetch;window.fetch=function(){return orig.apply(this,arguments).then(function(r){try{r.clone().json().then(coletar).catch(function(){});}catch(e){}return r;});};}function norm(s){return String(s||'').toLowerCase().replace(/\s+/g,' ').trim();}function info(p){var linhas=[];linhas.push('Loja: '+(p.loja||p.vendedor||p.seller||'não informado pelo marketplace'));linhas.push('Vendas: '+(p.vendas!=null?p.vendas:(p.sold_quantity!=null?p.sold_quantity:'não informado')));linhas.push('Avaliação: '+(p.avaliacao!=null?p.avaliacao:(p.rating!=null?p.rating:'não informado'))+(p.avaliacoes!=null?' ('+p.avaliacoes+' avaliações)':''));linhas.push('Comissão: '+(p.comissaoTexto||(p.comissao!=null?p.comissao:'Confirmar no painel do marketplace')));linhas.push('Score: '+(p.score!=null?p.score:(p.scoreTexto||'Sem dados suficientes')));if(p.cupom&&p.cupom.codigo)linhas.push('Cupom: '+p.cupom.codigo);return linhas.join(' · ');}var anterior=window.__homologacaoPacoteAplicar;window.__homologacaoPacoteAplicar=function(){if(anterior)anterior();document.querySelectorAll('a[href*="meli.la"],a[href*="amazon"],a[href*="amzn"]').forEach(function(a){var card=a.closest('article,li,div');if(!card||card.querySelector('.homologacao-card-info'))return;var texto=norm(card.textContent);var p=produtos.find(function(x){var n=norm(x.nome||x.titulo||x.title);return n&&texto.indexOf(n.slice(0,40))>=0;});if(!p)return;var d=document.createElement('div');d.className='homologacao-card-info';d.style.cssText='font-size:12px;line-height:1.5;opacity:.85;margin-top:6px';d.textContent=info(p);card.appendChild(d);});};})();

/* Correcao prova: Ofertas sem Buscar produtos, deteccao por titulo visivel */
(function(){var anterior=window.__homologacaoPacoteAplicar;window.__homologacaoPacoteAplicar=function(){if(anterior)anterior();var titulos=[].slice.call(document.querySelectorAll('h1,h2,h3')).filter(function(e){return e.offsetParent!==null;}).map(function(e){return e.textContent;}).join(' ');if(!/Ofertas aprovadas/i.test(titulos)&&document.body.dataset.pagina!=='ofertas')return;document.querySelectorAll('input[placeholder*="Buscar produtos"]').forEach(function(inp){var el=inp;for(var i=0;i<5&&el.parentElement;i++){el=el.parentElement;var botoes=el.querySelectorAll('button');if(botoes.length===1&&/Buscar/.test(botoes[0].textContent)){el.style.display='none';el.style.margin='0';el.style.padding='0';break;}}inp.style.display='none';});document.querySelectorAll('button').forEach(function(b){if(b.textContent.trim()==='Buscar'&&b.offsetParent!==null){var pai=b.parentElement;if(pai&&pai.querySelector('input[placeholder*="Buscar produtos"]'))pai.style.display='none';}});};})();

/* Item: link app Mercado Livre meli.la card completo ou erro claro, sem inventar */
(function(){document.addEventListener('click',function(ev){var b=ev.target.closest&&ev.target.closest('button');if(!b||!/Buscar pelo link/i.test(b.textContent))return;var inp=document.querySelector('input[placeholder*="Cole o link"]');var valor=inp?inp.value.trim():'';if(!/meli\.la|mercadolivre|mercadolibre/i.test(valor))return;var antes=document.body.innerText.length;setTimeout(function(){var texto=document.body.innerText;if(/não foi possível|nao foi possivel|erro|não elegível|nao elegivel|sem resultados/i.test(texto.slice(antes)))return;var cards=document.querySelectorAll('a[href*="meli.la"]');if(cards.length)return;var antigo=document.getElementById('homologacao-link-ml-erro');if(antigo)antigo.remove();var d=document.createElement('div');d.id='homologacao-link-ml-erro';d.setAttribute('role','alert');d.style.cssText='margin:10px 0;padding:12px;border:1px solid #f59e0b;border-radius:10px;color:#92400e;background:#fffbeb;font-size:14px';d.textContent='Não foi possível expandir este link do app Mercado Livre para um card completo. Ele pode não ser elegível ou a conta não está conectada na homologação. Nenhum dado foi inventado.';if(inp&&inp.parentElement)inp.parentElement.appendChild(d);},6000);},true);})();

/* Correcao prova: botao Buscar orfao fora de Ofertas */
(function(){var anterior=window.__homologacaoPacoteAplicar;window.__homologacaoPacoteAplicar=function(){if(anterior)anterior();if(document.body.dataset.pagina!=='ofertas')return;document.querySelectorAll('button').forEach(function(b){if(b.textContent.trim()==='Buscar'){b.style.display='none';if(b.parentElement)b.parentElement.style.margin='0';}});};})();

/* Correcao prova 2: Buscar fora quando titulo Ofertas visivel */
(function(){var anterior=window.__homologacaoPacoteAplicar;window.__homologacaoPacoteAplicar=function(){if(anterior)anterior();var hs=[].slice.call(document.querySelectorAll('h1,h2,h3')).filter(function(e){return e.offsetParent!==null;});var ehOfertas=hs.some(function(e){return e.textContent.trim()==='Ofertas';});if(!ehOfertas)return;document.querySelectorAll('button').forEach(function(b){if(b.textContent.trim()==='Buscar')b.style.display='none';});document.querySelectorAll('input[placeholder*="Buscar produtos"]').forEach(function(i){i.style.display='none';});};})();

/* Correcao prova 3: Buscar fora Ofertas independente */
(function(){function limpar(){try{var hs=[].slice.call(document.querySelectorAll('h1,h2,h3')).filter(function(e){return e.offsetParent!==null;});if(!hs.some(function(e){return e.textContent.trim()==='Ofertas';}))return;document.querySelectorAll('button').forEach(function(b){if(b.textContent.trim()==='Buscar'&&b.style.display!=='none')b.style.display='none';});}catch(e){}}document.addEventListener('click',function(){setTimeout(limpar,80);setTimeout(limpar,400);},true);new MutationObserver(function(){requestAnimationFrame(limpar);}).observe(document.documentElement,{childList:true,subtree:true});limpar();})();

/* Correcao prova 4: Buscar fora Ofertas por retangulo visivel */
(function(){function limpar(){try{var hs=[].slice.call(document.querySelectorAll('h1,h2,h3'));var eh=hs.some(function(e){var r=e.getBoundingClientRect();return e.textContent.trim()==='Ofertas'&&r.width>0&&r.height>0;});if(!eh)return;document.querySelectorAll('button').forEach(function(b){if(b.textContent.trim()==='Buscar')b.style.setProperty('display','none','important');});document.querySelectorAll('input[placeholder*="Buscar produtos"]').forEach(function(i){i.style.setProperty('display','none','important');});}catch(e){}}document.addEventListener('click',function(){setTimeout(limpar,60);setTimeout(limpar,350);},true);new MutationObserver(function(){requestAnimationFrame(limpar);}).observe(document.documentElement,{childList:true,subtree:true,attributes:true});limpar();})();
