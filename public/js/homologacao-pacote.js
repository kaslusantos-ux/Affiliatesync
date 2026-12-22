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
