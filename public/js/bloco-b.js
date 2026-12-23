/* Bloco B — homologacao (22/12/2026). Base: tag bloco-a-aprovado-20261222. Somente os 5 itens aprovados; sem Bloco C; sem envio WhatsApp; aguardando aprovacao do Lucas. */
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
  function aplicar(){
    agendado=false;
    document.body.dataset.pagina=paginaAtual();
    if(window.__blocoBAplicar)window.__blocoBAplicar();
  }
  function agendar(){if(!agendado){agendado=true;requestAnimationFrame(aplicar);}}
  document.addEventListener('click',function(){setTimeout(agendar,50);},true);
  new MutationObserver(agendar).observe(document.documentElement,{childList:true,subtree:true,characterData:true});
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',agendar);else agendar();
})();
/* Item: grupos barra preta discreta, checkbox quadrado direita, multipla escolha, sem caixa branca/radio/botao extra */
(function(){var anterior=window.__blocoBAplicar;window.__blocoBAplicar=function(){if(anterior)anterior();
  document.querySelectorAll('label').forEach(function(l){var c=l.querySelector('input[type="checkbox"],input[type="radio"]');if(!c)return;var escopo=null,caixa=null,pai=l.parentElement,nivel=0;while(pai&&nivel<8){if(!caixa&&(pai.dataset.gruposCaixaPreta==='1'||(function(){var cor=getComputedStyle(pai).backgroundColor||'';var p=cor.slice(cor.indexOf('(')+1).split(',');return p.length>=3&&+p[0]>200&&+p[1]>200&&+p[2]>200;})()))caixa=pai;if(/grupo|destino/i.test(pai.textContent||'')){escopo=pai;break;}pai=pai.parentElement;nivel++;}if(!escopo)return;caixa=caixa||escopo;caixa.dataset.gruposCaixaPreta='1';
    c.type='checkbox';c.style.cssText='order:2;margin-left:auto;width:20px;height:20px;border-radius:4px;accent-color:#22c55e;flex:0 0 auto';
    l.style.cssText='display:flex;align-items:center;gap:10px;justify-content:space-between;width:100%;max-width:100%;box-sizing:border-box;min-width:0;overflow-wrap:anywhere;text-align:left;background:transparent;color:#fff;padding:8px 4px;border-bottom:1px solid rgba(255,255,255,.12)';
    caixa.style.cssText='background:#0b0b12!important;color:#fff!important;border:1px solid rgba(255,255,255,.14);border-radius:14px;padding:8px 12px;box-shadow:none;max-width:100%;box-sizing:border-box;overflow-x:hidden';
    /* botoes funcionais preservados */
  });
};})();
/* Item: card ML igual Shopee, mesma funcao visual */
(function(){var anterior=window.__blocoBAplicar;window.__blocoBAplicar=function(){if(anterior)anterior();
  document.querySelectorAll('a[href*="meli.la"],a[href*="mercadolivre"]').forEach(function(a){var card=a.closest('article,li,div');while(card&&!card.querySelector('img'))card=card.parentElement;if(!card||card.dataset.cardPadrao)return;card.dataset.cardPadrao='ml';card.classList.add('card-padrao','card-ml');
    card.style.cssText+=';display:flex;flex-direction:column;gap:8px;border-radius:16px;overflow:hidden';
    var img=card.querySelector('img');if(img)img.style.cssText+=';width:100%;aspect-ratio:1/1;object-fit:cover;border-radius:12px';
    card.querySelectorAll('button,a').forEach(function(b){b.style.borderRadius='12px';});
  });
};})();
/* Item: Ofertas so aprovadas + Enviar Lotes */
(function(){var anterior=window.__blocoBAplicar;window.__blocoBAplicar=function(){if(anterior)anterior();if(document.body.dataset.pagina!=='ofertas')return;
  document.querySelectorAll('button,a').forEach(function(b){if(/Garimpar na Shopee/i.test(b.textContent)){b.textContent='Enviar Lotes';b.onclick=function(ev){ev.preventDefault();var mais=[].slice.call(document.querySelectorAll('button')).filter(function(x){return/Mais/.test(x.textContent);})[0];if(mais)mais.click();setTimeout(function(){var l=[].slice.call(document.querySelectorAll('button,a')).filter(function(x){return/^[^a-z]*Lotes$/i.test(x.textContent.trim());})[0];if(l)l.click();},80);};}});
};})();
/* Item: Gerador ML sem Shopee */
(function(){var anterior=window.__blocoBAplicar;window.__blocoBAplicar=function(){if(anterior)anterior();
  document.querySelectorAll('select').forEach(function(s){var op=[].slice.call(s.options).map(function(o){return o.textContent;}).join(' ');if(!/Shopee/.test(op)||!/Mercado Livre/.test(op))return;var ml=/mercado|ml|amazon|outros/i.test(s.value+' '+s.options[s.selectedIndex].textContent)&&!/^[^a-z]*shopee$/i.test(s.options[s.selectedIndex].textContent.trim());
    document.querySelectorAll('[aria-label*="Shopee"],section,div').forEach(function(el){if(el.children.length&&/Buscar oferta na Shopee/.test(el.textContent||'')&&el.textContent.length<800)el.style.display=ml?'none':'';});
  });
};})();


/* Item: fila uma vez em cada pagina, sem duplicacao */
(function(){var anterior=window.__blocoBAplicar;window.__blocoBAplicar=function(){if(anterior)anterior();var vistos={};document.querySelectorAll('[id]').forEach(function(el){if(!/fila|queue/i.test(el.id))return;if(vistos[el.id]){el.style.display='none';}else{vistos[el.id]=1;}});var barras=[];document.querySelectorAll('div,section,aside').forEach(function(el){var t=(el.textContent||'').trim();if(el.children.length&&el.children.length<8&&/ofertas? na fila|fila de envio/i.test(t)&&t.length<220)barras.push(el);});barras.slice(1).forEach(function(el){el.style.display='none';});};})();


/* Correcao Lucas tablet WhatsApp: restaurar conectar QR status, risco junto texto, erro claro sem envio. */
(function(){var anterior=window.__blocoBAplicar;var desde=0;window.__blocoBAplicar=function(){if(anterior)anterior();document.querySelectorAll('button,a').forEach(function(b){var t=(b.textContent||'').trim();if(/conectar pelo qr|conectar whatsapp|atualizar status|listar grupos|desconectar/i.test(t)){b.style.display='inline-flex';b.style.visibility='visible';b.style.opacity='1';var p=b.parentElement;for(var i=0;p&&i<4;i++,p=p.parentElement){if(p.style.display==='none')p.style.display='';p.style.overflow='visible';p.style.maxWidth='100%';}}});document.querySelectorAll('label').forEach(function(l){if(/risco de bloqueio/i.test(l.textContent||'')){var c=l.querySelector('input[type=checkbox]');l.style.cssText='display:flex;flex-direction:row;align-items:flex-start;gap:10px;justify-content:flex-start;text-align:left';if(c)c.style.cssText='order:0;margin:2px 0 0;flex:0 0 auto;width:20px;height:20px';}});document.querySelectorAll('div,p,span').forEach(function(el){if((el.textContent||'').trim()==='Carregando...'&&el.children.length===0){var caixa=el.closest('section,div');if(caixa&&/WhatsApp/i.test(caixa.textContent||'')){if(!desde)desde=Date.now();if(Date.now()-desde>8000){el.textContent='Nao foi possivel carregar o status do WhatsApp. Use Atualizar status ou Conectar pelo QR em Lotes.';el.setAttribute('role','alert');}}}}});};})();


/* Final: qualquer Carregando curto vira erro claro; risco checkbox primeiro ao lado. */
(function(){var desde=0;setInterval(function(){var achou=false;document.querySelectorAll('div,p,span,li,td').forEach(function(el){var t=(el.textContent||'').trim();if(/^Carregando\.*$/i.test(t)&&t.length<30){achou=true;if(!desde)desde=Date.now();if(Date.now()-desde>6000)el.textContent='Nao foi possivel carregar o status do WhatsApp. Use Conectar meu WhatsApp (QR) ou Atualizar meus grupos.';}});if(!achou)desde=0;document.querySelectorAll('label,div').forEach(function(p){var t=(p.textContent||'').trim();if(/risco de bloqueio/i.test(t)&&t.length<320){var c=p.querySelector('input[type=checkbox]');if(c){p.style.setProperty('display','flex','important');p.style.setProperty('flex-direction','row','important');p.style.setProperty('align-items','flex-start','important');p.style.setProperty('gap','10px','important');p.style.setProperty('justify-content','flex-start','important');c.style.setProperty('order','0','important');c.style.setProperty('margin','2px 0 0','important');if(p.firstChild!==c)p.insertBefore(c,p.firstChild);}}}});},1000);})();
/* Complemento: checkbox risco e status Meu WhatsApp. */
(function(){var anterior=window.__blocoBAplicar;var desde=0;window.__blocoBAplicar=function(){if(anterior)anterior();document.querySelectorAll('button,a').forEach(function(b){if(/conectar.*whatsapp|atualizar.*grupos|atualizar status|conectar pelo qr/i.test(b.textContent||'')){b.style.display='inline-flex';b.style.visibility='visible';b.style.opacity='1';}});document.querySelectorAll('input[type=checkbox]').forEach(function(c){var p=c.parentElement;for(var i=0;p&&i<4;i++,p=p.parentElement){if(/risco de bloqueio/i.test(p.textContent||'')&&(p.textContent||'').length<260){p.style.cssText='display:flex;flex-direction:row;align-items:flex-start;gap:10px;justify-content:flex-start;text-align:left';c.style.cssText='order:0;margin:2px 0 0;flex:0 0 auto;width:20px;height:20px';break;}}});document.querySelectorAll('div,p,span').forEach(function(el){if((el.textContent||'').trim()==='Carregando...'){var p=el.parentElement,ok=false;for(var i=0;p&&i<6;i++,p=p.parentElement){if(/Meu WhatsApp/i.test(p.textContent||'')){ok=true;break;}}if(ok){if(!desde)desde=Date.now();if(Date.now()-desde>8000&&el.children.length===0){el.textContent='Nao foi possivel carregar o status do WhatsApp. Use Conectar meu WhatsApp (QR) ou Atualizar meus grupos.';el.setAttribute('role','alert');}}}}});};})();

/* Reforco prioridade: risco junto texto e status sem travar. */
(function(){var anterior=window.__blocoBAplicar;var desde=0;function imp(el,prop,val){el.style.setProperty(prop,val,'important');}window.__blocoBAplicar=function(){if(anterior)anterior();document.querySelectorAll('input[type=checkbox]').forEach(function(c){var p=c.parentElement;for(var i=0;p&&i<4;i++,p=p.parentElement){if(/risco de bloqueio/i.test(p.textContent||'')&&(p.textContent||'').length<300){imp(p,'display','flex');imp(p,'flex-direction','row');imp(p,'align-items','flex-start');imp(p,'gap','10px');imp(p,'justify-content','flex-start');imp(c,'order','0');imp(c,'margin','2px 0 0');imp(c,'flex','0 0 auto');break;}}});document.querySelectorAll('div,p,span').forEach(function(el){if((el.textContent||'').trim()==='Carregando...'){var p=el.parentElement,ok=false;for(var i=0;p&&i<7;i++,p=p.parentElement){if(/Meu WhatsApp/i.test(p.textContent||'')){ok=true;break;}}if(ok){if(!desde)desde=Date.now();if(Date.now()-desde>6000){el.textContent='Nao foi possivel carregar o status do WhatsApp. Use Conectar meu WhatsApp (QR) ou Atualizar meus grupos.';}}}}});};})();
setInterval(function(){if(window.__blocoBAplicar)window.__blocoBAplicar();},1000);

(function(){var anterior=window.__blocoBAplicar;window.__blocoBAplicar=function(){if(anterior)anterior();document.querySelectorAll('div,p').forEach(function(d){if(/Nenhum grupo encontrado|Carregando grupos/.test(d.textContent||'')&&d.children.length===0){d.style.cssText='background:#0b0b12!important;color:#fff!important;border:1px solid rgba(255,255,255,.14);border-radius:14px;padding:12px;max-width:100%;box-sizing:border-box;overflow-wrap:anywhere';if(d.parentElement)d.parentElement.style.background='transparent';}});};})();

(function(){var anterior=window.__blocoBAplicar;window.__blocoBAplicar=function(){if(anterior)anterior();document.querySelectorAll('div,p,span,li,td,label').forEach(function(d){var t=(d.textContent||'').trim();if(t.length<160&&/Nenhum grupo encontrado|Carregando grupos/.test(t)){var el=d,n=0;while(el&&n<4){var cor=getComputedStyle(el).backgroundColor||'';var p=cor.slice(cor.indexOf('(')+1).split(',');if(p.length>=3&&+p[0]>200&&+p[1]>200&&+p[2]>200){el.style.setProperty('background','#0b0b12','important');el.style.setProperty('color','#fff','important');el.style.borderRadius='14px';el.style.maxWidth='100%';el.style.boxSizing='border-box';}el=el.parentElement;n++;}}});};})();

(function(){var anterior=window.__blocoBAplicar;window.__blocoBAplicar=function(){try{if(anterior)anterior();}catch(e){}document.querySelectorAll('select').forEach(function(s){var t=(s.id+' '+s.name+' '+s.textContent).toLowerCase();if(/grupo|destino|nenhum grupo|carregando grupos/.test(t)){s.style.setProperty('background','#0b0b12','important');s.style.setProperty('color','#fff','important');s.style.border='1px solid rgba(255,255,255,.14)';s.style.borderRadius='14px';s.style.padding='12px';s.style.width='100%';s.style.maxWidth='100%';s.style.boxSizing='border-box';}});};})();
