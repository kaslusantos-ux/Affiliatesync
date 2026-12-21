(function(){function interceptarLinkMl(){document.querySelectorAll('button').forEach(function(b){if(b.dataset.mlLink)return;if(!/Buscar pelo link/i.test(b.textContent||''))return;b.dataset.mlLink='1';b.addEventListener('click',function(ev){var campo=document.querySelector('input[placeholder*="Colar link"]');var valor=campo?campo.value.trim():'';if(!/mercadolivre\.com\.br|meli\.la/i.test(valor))return;ev.preventDefault();ev.stopImmediatePropagation();document.querySelectorAll('input[placeholder*="Palavra-chave"]').forEach(function(c){c.value=valor;});window.garimpoBuscarPlataforma('mercadolivre',valor);},true);});}setInterval(interceptarLinkMl,1000);function esc(s){return String(s||"").replace(/[&<>\"]/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;"}[c];});}window.garimpoBuscarPlataforma=async function(p,termoInformado){if(p==="shopee"){if(window.garimpoRealBuscar)return window.garimpoRealBuscar();return;}var termo=(document.getElementById("garimpoRealTermo")||{}).value||"";var st=document.getElementById("garimpoRealStatus");var box=document.getElementById("garimpoRealResultados");if(!termo.trim()){if(st)st.textContent="Informe a palavra-chave.";return;}if(st)st.textContent="Buscando...";try{var r=await fetch("/api/garimpo-plataforma",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({plataforma:p,termo:termo})});var textoResposta=await r.text();var d;try{d=JSON.parse(textoResposta);}catch(eJson){throw new Error("Nao foi possivel buscar agora. Tente novamente em instantes.");}if(!r.ok)throw new Error(d.erro||"Falha na busca");window.garimpoRealProdutos=d.produtos||[];if(st)st.textContent=window.garimpoRealProdutos.length+" produtos encontrados.";if(box)box.innerHTML=window.garimpoRealProdutos.map(function(x,i){return "<label class=\"garimpoRealCard\" style=\"display:flex;gap:12px;align-items:center;padding:16px;border:1px solid #a855f7;border-radius:12px;background:#171321;margin-bottom:12px;cursor:pointer;box-sizing:border-box\"><input type=\"checkbox\" class=\"garimpoRealSelecionado\" data-idx=\""+i+"\" style=\"width:28px;height:28px;flex:0 0 auto\">"+(x.imageUrl?"<img src=\""+esc(x.imageUrl)+"\" alt=\"\" style=\"width:72px;height:72px;object-fit:cover;border-radius:8px;flex:0 0 auto\">":"")+"<span style=\"flex:1;min-width:0;overflow-wrap:anywhere\"><span>"+esc(x.productName)+"</span><br><strong>R$ "+Number(x.price||0).toFixed(2).replace(".",",")+"</strong><br><a href=\""+esc(x.productLink)+"\" target=\"_blank\" rel=\"noopener\">Ver produto</a></span></label>";}).join("");}catch(e){if(st)st.textContent=e.message;}};function uniforme(el){if(!el)return;el.style.height="56px";el.style.minHeight="56px";el.style.boxSizing="border-box";}function montar(){var termo=document.getElementById("garimpoRealTermo");if(termo&&!document.getElementById("garimpoBtnShopee")){var pai=document.createElement("div");pai.style.display="flex";pai.style.flexWrap="wrap";pai.style.gap="10px";pai.style.alignItems="stretch";termo.parentElement.insertBefore(pai,termo);pai.appendChild(termo);termo.style.flex=window.innerWidth<641?"1 1 100%":"1 1 100%";termo.style.minWidth="0";termo.style.width="auto";uniforme(termo);[["garimpoBtnShopee","Shopee","shopee"],["garimpoBtnML","Mercado Livre","mercadolivre"],["garimpoBtnAmazon","Amazon","amazon"]].forEach(function(b){var btn=document.createElement("button");btn.id=b[0];btn.type="button";btn.className="btn btn-primary";btn.textContent=b[1];btn.style.flex=window.innerWidth<641?"1 1 0":"0 0 160px";btn.style.width="160px";btn.style.maxWidth="160px";btn.style.borderRadius="999px";btn.style.fontSize="16px";btn.style.background="linear-gradient(90deg,#7c3aed,#06b6d4)";btn.style.color="#fff";btn.style.fontWeight="700";uniforme(btn);btn.style.height="44px";btn.style.minHeight="44px";btn.style.fontSize="14px";btn.onclick=function(){window.garimpoBuscarPlataforma(b[2]);};pai.appendChild(btn);});}document.querySelectorAll("input,select").forEach(function(el){var ph=(el.placeholder||"")+" "+(el.id||"");if(/loja|cupom|garimpo/i.test(ph)||/Sem cupom/.test(el.textContent||""))uniforme(el);});document.querySelectorAll("button").forEach(function(btn){var t=btn.textContent.trim();if(t.indexOf("Garimpar na Shopee")>=0&&true)btn.style.display="none";if(t.indexOf("Criar fila")===0){uniforme(btn);btn.style.marginTop="8px";btn.style.borderRadius="999px";btn.style.background="linear-gradient(135deg,#6d28d9,#a855f7)";btn.style.boxShadow="0 0 14px rgba(168,85,247,.85)";btn.style.color="#fff";}});}if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",montar);else montar();function acoesCards(){var btnPlat=[].slice.call(document.querySelectorAll("button")).find(function(x){return x.textContent.trim()==="Shopee";});if(btnPlat&&btnPlat.parentNode){var paiPlat=btnPlat.parentNode;var linkCampo=paiPlat.querySelector('input[placeholder*="Colar link"]');if(linkCampo&&linkCampo.parentNode){linkCampo.parentNode.style.setProperty("display","flex","important");linkCampo.parentNode.style.setProperty("flex-wrap","wrap","important");linkCampo.parentNode.style.setProperty("gap","10px","important");linkCampo.parentNode.style.setProperty("flex-direction","row","important");linkCampo.style.flex="1 1 100%";["Shopee","Mercado Livre","Amazon"].forEach(function(nome){var b=[].slice.call(paiPlat.querySelectorAll("button")).find(function(x){return x.textContent.trim()===nome;});if(b){b.style.setProperty("flex","1 1 0","important");b.style.setProperty("width","auto","important");b.style.setProperty("max-width","160px","important");b.style.setProperty("height","44px","important");b.style.setProperty("min-height","44px","important");b.style.setProperty("padding","0 6px","important");b.style.setProperty("white-space","nowrap","important");b.style.setProperty("font-size","13px","important");linkCampo.parentNode.insertBefore(b,linkCampo);}});var fluxoEl=document.getElementById("garimpo-fluxo");if(fluxoEl){fluxoEl.style.flex="1 1 100%";linkCampo.parentNode.insertBefore(fluxoEl,linkCampo);}}}if(!document.getElementById("garimpo-fluxo")){var termo=document.getElementById("garimpoRealTermo");if(termo&&termo.parentNode&&termo.parentNode.parentNode){var fluxo=document.createElement("div");fluxo.id="garimpo-fluxo";fluxo.textContent="Fluxo: Garimpo pesquisar, selecionar ou enviar individual daqui - Aprovar encaminha para Ofertas revisar - Depois Lotes montar e enviar";fluxo.style.cssText="margin:10px 0;padding:10px 14px;border-radius:999px;background:rgba(124,58,237,.18);font-size:13px;line-height:1.4";termo.parentNode.parentNode.insertBefore(fluxo,termo.parentNode.nextSibling);}}document.querySelectorAll(".garimpoRealSelecionado").forEach(function(c){if(c.dataset.acoes)return;c.dataset.acoes="1";["Aprovar para Ofertas","Enviar individual"].forEach(function(rotulo){var b=document.createElement("button");b.type="button";b.textContent=rotulo;b.className=rotulo.indexOf("Aprovar")>=0?"garimpoAprovarOfertas":"garimpoEnviarIndividual";b.style.cssText="margin:6px 6px 0 0;padding:8px 14px;border-radius:999px";b.onclick=function(){document.querySelectorAll(".garimpoRealSelecionado").forEach(function(x){x.checked=x===c;x.dispatchEvent(new Event("change",{bubbles:true}));});var criar=[].slice.call(document.querySelectorAll("button")).find(function(x){return x.textContent.indexOf("Criar fila")>=0;});if(criar)criar.click();if(rotulo.indexOf("Aprovar")>=0)setTimeout(function(){var nav=[].slice.call(document.querySelectorAll("button,a,.nav-item")).find(function(x){return x.textContent.indexOf("Ofertas")>=0&&x!==b;});if(nav)nav.click();},900);};(c.parentNode.querySelector('span')||c.parentNode).appendChild(b);});});}setInterval(function(){montar();acoesCards();},1000);})();

/* Lucas 21/12/2026: Garimpo sem botao laranja "Garimpar na Shopee" - os tres botoes superiores Shopee/ML/Amazon disparam a busca. Em Lotes o botao fica, renomeado apenas "Garimpar". Criar fila mantem respiro visivel. */
(function(){
function ajustarBotoesGarimpar(){
document.querySelectorAll('#garimpoRealTopo button').forEach(function(b){
var t=(b.textContent||'').replace(/\s+/g,' ').trim();
if(/garimpar na shopee/i.test(t)){b.remove();return;}
if(/criar fila/i.test(t)){b.style.marginTop='14px';}
});
document.querySelectorAll('h1,h2').forEach(function(h){
if(!/^Lotes/.test((h.textContent||'').trim()))return;
var raiz=h.closest('section,.screen')||h.parentElement;
if(!raiz)return;
raiz.querySelectorAll('button').forEach(function(b){
if(/garimpar na shopee/i.test(b.textContent||''))b.textContent='\uD83D\uDD0E Garimpar';
});
});
}
ajustarBotoesGarimpar();
setInterval(ajustarBotoesGarimpar,500);
})();

/* Lucas 21/12/2026: Gerador rapido respeita o marketplace selecionado.
   Mercado Livre/Amazon nao podem trazer Shopee: busca e link vao para
   /api/garimpo-plataforma com a plataforma escolhida e card igual ao da Shopee
   (foto, titulo, preco, comissao e link meli.la quando ML). */
(function(){
function marketplaceGerador(){var s=document.getElementById('marketplace');return s?s.value:'';}
function ajustarMarketplaceGerador(){var s=document.getElementById('marketplace');if(!s||s.dataset.plataformasSeparadas)return;var atual=s.value;s.innerHTML='<option value="shopee">Shopee</option><option value="mercadolivre">Mercado Livre</option><option value="amazon">Amazon</option><option value="outros">Outros</option>';s.value=atual==='shopee'?'shopee':'mercadolivre';s.dataset.plataformasSeparadas='1';var titulo=document.getElementById('shopeeSearchHeading');if(titulo&&!titulo.dataset.textoOriginal)titulo.dataset.textoOriginal=titulo.textContent;}
function moedaGerador(v){return Number(v||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});}
function escGerador(v){return String(v||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}
function preencherProdutoGerador(p,plataforma){
var link=p.linkAfiliado||p.link||p.url||p.productLink||'';
if(typeof window.preencherGerador==='function'){try{window.preencherGerador(p,link);return;}catch(e){}}
var titulo=document.getElementById('titulo');if(titulo)titulo.value=p.nome||p.titulo||p.productName||'';
var s=document.getElementById('marketplace');if(s)s.value=plataforma;
var img=document.getElementById('previewImagemProduto');if(img&&p.imagem)img.src=p.imagem;
}
function renderizarProdutosGerador(produtos,plataforma){
var box=document.getElementById('resultadosBuscaShopee');if(!box)return;
var nomePlataforma=plataforma==='mercadolivre'?'Mercado Livre':(plataforma==='amazon'?'Amazon':'Shopee');
if(!produtos.length){box.innerHTML='<div class="resultado-busca-shopee">Nenhum produto encontrado no '+nomePlataforma+'.</div>';return;}
box.innerHTML='';
produtos.forEach(function(p){
var card=document.createElement('div');card.className='resultado-busca-shopee';card.style.cssText='display:flex;gap:12px;align-items:center;padding:10px;border:1px solid rgba(168,85,247,.35);border-radius:14px;margin:8px 0;background:rgba(255,255,255,.03)';
var comissao=Number(p.comissao)||0;var comissaoTxt=comissao?'Comiss\u00e3o '+(comissao<=1?Math.round(comissao*100):Math.round(comissao))+'% \u00b7 '+moedaGerador((Number(p.preco)||0)*(comissao<=1?comissao:comissao/100)):'Comiss\u00e3o a confirmar';
card.innerHTML=(p.imagem?'<img src="'+escGerador(p.imagem)+'" alt="" style="width:64px;height:64px;object-fit:cover;border-radius:10px;flex:0 0 auto">':'<div style="width:64px;height:64px;border-radius:10px;background:rgba(255,255,255,.06);flex:0 0 auto"></div>')+'<div style="min-width:0;flex:1"><div style="font-weight:700;line-height:1.25">'+escGerador(p.nome||p.titulo||p.productName||'Produto')+'</div><div>'+moedaGerador(p.preco!=null?p.preco:p.price)+' \u00b7 '+escGerador(comissaoTxt)+'</div><div style="font-size:12px;opacity:.75;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">'+escGerador(p.linkAfiliado||p.link||p.url||p.productLink||'')+'</div></div>';
var btn=document.createElement('button');btn.type='button';btn.className='btn-oficial-sec';btn.textContent='Usar';btn.style.cssText='flex:0 0 auto;margin-top:0';
btn.addEventListener('click',function(){preencherProdutoGerador(p,plataforma);});
card.appendChild(btn);box.appendChild(card);});
}
async function buscarPlataformaGerador(plataforma,termo){
var status=document.getElementById('statusBuscaShopee');
var nomePlataforma=plataforma==='mercadolivre'?'Mercado Livre':'Amazon';
if(status)status.textContent='Buscando no '+nomePlataforma+'...';
try{
var resp=await fetch('/api/garimpo-plataforma',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({plataforma:plataforma,termo:termo})});
var dados=await resp.json().catch(function(){return {};});
if(!resp.ok)throw new Error(dados.erro||dados.mensagem||('HTTP '+resp.status));
var produtos=dados.produtos||dados.resultados||[];
produtos=produtos.filter(function(p){return p&&(p.plataforma===plataforma||p.marketplace===plataforma||plataforma==='amazon'||String(p.linkAfiliado||p.link||p.url||p.productLink||'').indexOf('shopee')<0);});
renderizarProdutosGerador(produtos,plataforma);
if(status)status.textContent=produtos.length?produtos.length+' produto(s) do '+nomePlataforma+'.':'Nenhum produto encontrado no '+nomePlataforma+'.';
if(produtos.length===1)preencherProdutoGerador(produtos[0],plataforma);
}catch(erro){if(status)status.textContent='Nao foi possivel buscar no '+nomePlataforma+' agora. Tente novamente.';renderizarProdutosGerador([],plataforma);}
}
document.addEventListener('click',function(ev){
ajustarMarketplaceGerador();
var btn=ev.target&&ev.target.closest?ev.target.closest('button'):null;if(!btn)return;
var plataforma=marketplaceGerador();
var texto=(btn.textContent||'').replace(/\s+/g,' ').trim();
var linkInput=document.getElementById('linkOfertaGerador');
var link=linkInput?linkInput.value.trim():'';
var ehLinkMl=/meli\.la|mercadolivre|mercadolibre/i.test(link);
if(/buscar pelo link/i.test(texto)&&(plataforma==='mercadolivre'||ehLinkMl)&&link){ev.preventDefault();ev.stopPropagation();ev.stopImmediatePropagation();buscarPlataformaGerador('mercadolivre',link);return;}
if(btn.id==='btnBuscarShopee'&&plataforma&&plataforma!=='shopee'&&plataforma!=='outros'){
ev.preventDefault();ev.stopPropagation();ev.stopImmediatePropagation();
var termoInput=document.getElementById('buscaShopee');var termo=termoInput?termoInput.value.trim():'';
if(termo)buscarPlataformaGerador(plataforma,termo);}
},true);
ajustarMarketplaceGerador();
setInterval(ajustarMarketplaceGerador,900);
})();
