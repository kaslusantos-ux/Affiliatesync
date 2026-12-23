/* Bloco C homologacao - uma pagina por vez. Lotes (#126). */
(function(){
function aplicar(){
try{
if(!document.getElementById('bloco-c-estilo')){var st=document.createElement('style');st.id='bloco-c-estilo';st.textContent=".fila-auto{display:none!important}label[for=waAutoEnabled]{display:flex!important;align-items:center!important;gap:8px!important;justify-content:flex-start!important}label[for=waAutoEnabled] input{margin:0!important;flex:0 0 auto!important}";document.head.appendChild(st);}
document.querySelectorAll('.fila-auto').forEach(function(e){e.style.display='none';});
var lab=document.querySelector('label[for="waAutoEnabled"]');
if(lab){lab.style.display='flex';lab.style.alignItems='center';lab.style.gap='8px';lab.style.justifyContent='flex-start';var inp=lab.querySelector('input');if(inp){inp.style.margin='0';inp.style.flex='0 0 auto';}}
}catch(e){}
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',aplicar);else aplicar();
new MutationObserver(aplicar).observe(document.documentElement,{childList:true,subtree:true});
setInterval(aplicar,2000);
window.__blocoCAplicar=aplicar;
})();
