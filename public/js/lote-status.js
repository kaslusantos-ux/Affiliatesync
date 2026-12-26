// Painel do lote — cards no padrão AffiliateSync (dark, roxo/azul neon).
// Visual isolado neste arquivo: CSS com escopo em #painel-lote-topo e
// breakpoints próprios de notebook, tablet e mobile, sem mexer no
// layout global. Dados, autosave do destino e atualização a cada 5s
// são os mesmos de antes; só a apresentação mudou (sem texto bege).
(function(){
let ultimoStatus=null,ultimoLote=null,ultimosGrupos=[];
let lotePainelRefs=null,lotePainelAlvo=null,lotePainelObservador=null,lotePainelUltimaAtualizacao=null;
async function api(url,metodo,corpo){const r=await fetch(url,{method:metodo||"GET",headers:{"Content-Type":"application/json"},body:corpo?JSON.stringify(corpo):undefined});let d=null;try{d=await r.json();}catch(e){}if(!r.ok||!d||d.ok===false)throw new Error((d&&(d.erro||d.mensagem))||("Erro "+r.status));return d;}
function modal(titulo,msg){let a=document.getElementById("modal-lote-status");if(a)a.remove();const o=document.createElement("div");o.id="modal-lote-status";o.className="modal-overlay active";o.style.zIndex="9999";o.style.paddingBottom="96px";o.innerHTML='<div class="modal-card"><h3></h3><p class="modal-envio-destino"></p><button class="btn-oficial-grande modal-envio-ok">OK</button></div>';o.querySelector("h3").textContent=titulo;o.querySelector("p").textContent=msg;o.querySelector("button").onclick=function(){o.remove();};document.body.appendChild(o);}
function nomeDestino(){const st=ultimoStatus||{};const sel=window.__gruposDestinoSelecionados||[];if(sel.length)return sel.map(function(g){return g.nome;}).join(", ");if(st.gruposNomes&&st.gruposNomes.length)return st.gruposNomes.join(", ");if(!st.grupoJid)return"NAO SALVO no servidor";const g=ultimosGrupos.find(function(x){return x.id===st.grupoJid;});return g?g.nome:"salvo no servidor";}
function numSeguro(v){const n=Number(v);return Number.isFinite(n)&&n>0?n:0;}function resumoLote(){const l=ultimoLote||{};const r=l.resumo||l;const total=numSeguro(r.total!=null?r.total:(r.totalSelecionado!=null?r.totalSelecionado:r.quantidade));const enviadas=numSeguro(r.enviadas);const pendentes=(r.pendentes!=null?numSeguro(r.pendentes):Math.max(0,total-enviadas));const erros=numSeguro(r.erros);return {total:total,enviadas:enviadas,pendentes:pendentes,erros:erros};}
function lotePainelEstilo(){
  if(document.getElementById("lote-painel-estilo"))return;
  const css=[
  "#painel-lote-topo{position:static;top:auto;z-index:auto;box-sizing:border-box;margin:58px 0 16px;padding:16px;border:1px solid rgba(167,139,250,.5);border-radius:18px;background:radial-gradient(circle at 88% 0%,rgba(56,189,248,.22),transparent 42%),radial-gradient(circle at 6% 0%,rgba(139,92,246,.3),transparent 46%),linear-gradient(135deg,#141e3d,#0b1226 62%);box-shadow:0 18px 44px rgba(2,6,23,.5),0 0 28px rgba(124,58,237,.22);color:#f8fafc;font-family:inherit}",
  "#painel-lote-topo *{box-sizing:border-box}",
  "#painel-lote-topo .lote-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px}",
  "#painel-lote-topo .lote-titulo{display:flex;align-items:center;gap:11px;min-width:0}",
  "#painel-lote-topo .lote-titulo-icone{display:flex;align-items:center;justify-content:center;width:38px;height:38px;flex:0 0 auto;border-radius:12px;font-size:19px;background:linear-gradient(135deg,#7c3aed,#0ea5e9);box-shadow:0 0 18px rgba(124,58,237,.55),0 0 14px rgba(14,165,233,.4)}",
  "#painel-lote-topo .lote-titulo strong{display:block;font-size:17px;line-height:1.15;letter-spacing:.01em}",
  "#painel-lote-topo .lote-titulo small{display:block;margin-top:2px;font-size:12px;color:#94a3b8}",
  "#painel-lote-topo .lote-pill{display:inline-flex;align-items:center;gap:8px;flex:0 0 auto;padding:7px 12px;border-radius:999px;border:1px solid rgba(16,185,129,.55);background:rgba(16,185,129,.12);color:#6ee7b7;font-size:12px;font-weight:800;letter-spacing:.06em;text-transform:uppercase}",
  "#painel-lote-topo .lote-pill-dot{width:8px;height:8px;border-radius:50%;background:currentColor;animation:lotePainelPulso 1.8s ease-out infinite}",
  "#painel-lote-topo .lote-pill.is-warn{border-color:rgba(234,179,8,.55);background:rgba(234,179,8,.12);color:#fde68a}",
  "#painel-lote-topo .lote-pill.is-off{border-color:rgba(248,113,113,.6);background:rgba(248,113,113,.12);color:#fca5a5}",
  "@keyframes lotePainelPulso{0%{box-shadow:0 0 0 0 rgba(16,185,129,.5)}70%{box-shadow:0 0 0 7px rgba(16,185,129,0)}100%{box-shadow:0 0 0 0 rgba(16,185,129,0)}}",
  "#painel-lote-topo .lote-grid{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:10px}",
  "#painel-lote-topo .lote-card{position:relative;min-width:0;overflow:hidden;padding:12px 13px;border:1px solid rgba(148,163,184,.2);border-radius:14px;background:linear-gradient(160deg,rgba(30,41,59,.94),rgba(13,21,38,.96));box-shadow:inset 0 1px 0 rgba(248,250,252,.05)}",
  "#painel-lote-topo .lote-card::before{content:'';position:absolute;top:0;left:0;width:100%;height:3px;background:linear-gradient(90deg,var(--acento,#38bdf8),transparent 85%)}",
  "#painel-lote-topo .lote-card-destino,#painel-lote-topo .lote-card-proximo,#painel-lote-topo .lote-card-atualizado{grid-column:span 2}",
  "#painel-lote-topo .lote-card-estado{--acento:#10b981}#painel-lote-topo .lote-card-estado.is-warn{--acento:#eab308}#painel-lote-topo .lote-card-estado.is-off{--acento:#f87171}",
  "#painel-lote-topo .lote-card-destino{--acento:#a78bfa}#painel-lote-topo .lote-card-lote{--acento:#38bdf8}#painel-lote-topo .lote-card-pendentes{--acento:#eab308}#painel-lote-topo .lote-card-erros{--acento:#f87171}#painel-lote-topo .lote-card-intervalo{--acento:#22d3ee}#painel-lote-topo .lote-card-proximo{--acento:#c084fc}#painel-lote-topo .lote-card-hoje{--acento:#ec4899}#painel-lote-topo .lote-card-atualizado{--acento:#94a3b8}",
  "#painel-lote-topo .lote-card-erros.is-alert{border-color:rgba(248,113,113,.65);background:linear-gradient(160deg,rgba(69,26,35,.94),rgba(28,13,24,.96))}",
  "#painel-lote-topo .lote-label{display:flex;align-items:center;gap:6px;font-size:11px;font-weight:800;letter-spacing:.09em;text-transform:uppercase;color:#a5b4fc}",
  "#painel-lote-topo .lote-label .lote-icone{font-size:13px;letter-spacing:0}",
  "#painel-lote-topo .lote-dot{width:8px;height:8px;flex:0 0 auto;border-radius:50%;background:var(--acento,#10b981);box-shadow:0 0 10px var(--acento,#10b981)}",
  "#painel-lote-topo .lote-valor{display:block;margin-top:6px;font-size:19px;font-weight:800;line-height:1.15;color:#f8fafc;overflow-wrap:break-word}",
  "#painel-lote-topo .lote-card-destino .lote-valor,#painel-lote-topo .lote-card-proximo .lote-valor{font-size:16px}",
  "#painel-lote-topo .lote-card-erros.is-alert .lote-valor{color:#fca5a5}",
  "#painel-lote-topo .lote-sub{display:block;margin-top:4px;font-size:12px;line-height:1.35;color:#94a3b8;overflow-wrap:break-word}",
  "#painel-lote-topo .lote-bar{height:6px;margin-top:9px;border-radius:999px;background:rgba(148,163,184,.22);overflow:hidden}",
  "#painel-lote-topo .lote-bar i{display:block;height:100%;width:0;border-radius:inherit;background:linear-gradient(90deg,#7c3aed,#38bdf8);box-shadow:0 0 12px rgba(56,189,248,.65);transition:width .5s ease}",
  "#painel-lote-topo .lote-card-hoje .lote-bar i{background:linear-gradient(90deg,#a855f7,#ec4899);box-shadow:0 0 12px rgba(236,72,153,.55)}",
  "/* Tablet isolado: 641px a 1100px, grade de 3 colunas. */",
  "@media (min-width:641px) and (max-width:1100px){#painel-lote-topo{margin-top:70px;padding:14px}#painel-lote-topo .lote-grid{grid-template-columns:repeat(3,minmax(0,1fr))}#painel-lote-topo .lote-valor{font-size:18px}}",
  "/* Sem barra lateral (<=768px) o conteudo ja tem respiro no topo. */",
  "@media (max-width:768px){#painel-lote-topo{margin-top:0}}",
  "/* Mobile isolado: ate 640px, grade compacta de 2 colunas. */",
  "@media (max-width:640px){#painel-lote-topo .lote-card-estado .lote-valor{font-size:14px;white-space:nowrap}#painel-lote-topo{top:8px;margin:0 0 14px;padding:12px;border-radius:16px}#painel-lote-topo .lote-head{margin-bottom:11px}#painel-lote-topo .lote-titulo-icone{width:34px;height:34px;font-size:17px;border-radius:10px}#painel-lote-topo .lote-titulo strong{font-size:15px}#painel-lote-topo .lote-titulo small{font-size:11px}#painel-lote-topo .lote-pill{padding:6px 9px;font-size:11px}#painel-lote-topo .lote-grid{grid-template-columns:repeat(2,minmax(0,1fr));grid-auto-flow:dense;gap:8px}#painel-lote-topo .lote-card{padding:10px;border-radius:12px}#painel-lote-topo .lote-label{font-size:10px}#painel-lote-topo .lote-valor{font-size:16px}#painel-lote-topo .lote-card-destino .lote-valor,#painel-lote-topo .lote-card-proximo .lote-valor{font-size:15px}#painel-lote-topo .lote-sub{font-size:11px}}",
  "@media (prefers-reduced-motion:reduce){#painel-lote-topo .lote-pill-dot{animation:none}#painel-lote-topo .lote-bar i{transition:none}}"
  ].join("\n");
  const estilo=document.createElement("style");
  estilo.id="lote-painel-estilo";
  estilo.textContent=css;
  document.head.appendChild(estilo);
}
function loteCard(classe,icone,rotulo,campo,sub,comBarra){
  const iconeHtml=icone?`<span class="lote-icone" aria-hidden="true">${icone}</span>`:`<span class="lote-dot" aria-hidden="true"></span>`;
  const barra=comBarra?`<span class="lote-bar" aria-hidden="true"><i data-campo="${campo}Barra"></i></span>`:"";
  return `<article class="lote-card lote-card-${classe}" data-card="${classe}"><span class="lote-label">${iconeHtml}${rotulo}</span><strong class="lote-valor" data-campo="${campo}">—</strong><span class="lote-sub" data-campo="${campo}Sub">${sub}</span>${barra}</article>`;
}
function lotePainelMontar(p){
  p.innerHTML=
    `<div class="lote-head"><div class="lote-titulo"><span class="lote-titulo-icone" aria-hidden="true">📦</span><span><strong>Painel do lote</strong><small>AffiliateSync • status em tempo real</small></span></div>`+
    `<span class="lote-pill is-warn" data-campo="pill"><span class="lote-pill-dot" aria-hidden="true"></span><span data-campo="pillTexto">carregando</span></span></div>`+
    `<div class="lote-grid">`+
    loteCard("estado","","Estado","estado","consultando o servidor")+
    loteCard("destino","🎯","Destino salvo","destino","grupo/canal salvo para envio")+
    loteCard("lote","📦","Lote","lote","nenhum lote ativo",true)+
    loteCard("pendentes","⏳","Pendentes","pendentes","aguardando na fila")+
    loteCard("erros","⚠️","Erros","erros","falhas registradas")+
    loteCard("intervalo","⏱️","Intervalo","intervalo","entre um envio e outro")+
    loteCard("proximo","🕒","Próximo envio","proximo","agendamento do lote")+
    loteCard("hoje","📅","Hoje","hoje","enviadas hoje",true)+
    loteCard("atualizado","🔄","Atualizado","atualizado","atualiza a cada 5s")+
    `</div>`;
  lotePainelRefs={};
  p.querySelectorAll("[data-campo]").forEach(function(el){lotePainelRefs[el.getAttribute("data-campo")]=el;});
  p.querySelectorAll("[data-card]").forEach(function(el){lotePainelRefs[el.getAttribute("data-card")+"Card"]=el;});
}
function lotePainelAtualizarCards(erro){
  const refs=lotePainelRefs;
  if(!refs)return;
  const st=ultimoStatus||{};
  const r=resumoLote();
  const estado=String(st.estado||"carregando").trim();
  const estadoNorm=estado.toLowerCase();
  const classeEstado=estadoNorm==="conectado"?"":(estadoNorm==="desconectado"?"is-off":"is-warn");
  if(erro){
    refs.pill.className="lote-pill is-off";
    refs.pillTexto.textContent="erro ao atualizar";
    refs.estadoCard.className="lote-card lote-card-estado is-off";
    refs.estado.textContent="indisponível";
    refs.estadoSub.textContent=erro.message||"falha ao consultar o servidor";
    refs.atualizadoSub.textContent="tentando de novo em 5s";
    return;
  }
  if(!ultimoStatus&&!ultimoLote)return;
  refs.pill.className="lote-pill"+(classeEstado?" "+classeEstado:"");
  refs.pillTexto.textContent=estado;
  refs.estadoCard.className="lote-card lote-card-estado"+(classeEstado?" "+classeEstado:"");
  refs.estado.textContent=estado;
  refs.estadoSub.textContent=estadoNorm==="conectado"?"sessão do WhatsApp ativa":(estadoNorm==="enviando"?"envio em andamento":(estadoNorm==="desconectado"?"verifique a conexão":"status do servidor"));
  refs.destino.textContent=nomeDestino();
  const pctLote=r.total>0?Math.min(100,Math.round(r.enviadas/r.total*100)):0;
  refs.lote.textContent=r.enviadas+"/"+r.total;
  refs.loteSub.textContent=r.total>0?("enviadas • "+pctLote+"% concluído"):"nenhum lote ativo";
  refs.loteBarra.style.width=pctLote+"%";
  refs.pendentes.textContent=String(r.pendentes);
  refs.pendentesSub.textContent=r.pendentes>0?"aguardando na fila":"fila vazia";
  refs.erros.textContent=String(r.erros);
  refs.errosSub.textContent=r.erros>0?"falhas registradas":"nenhuma falha";
  refs.errosCard.classList.toggle("is-alert",r.erros>0);
  refs.intervalo.textContent=(st.intervaloSegundos||120)+"s";
  const prox=st.proximoEnvioEm||st.proximoEnvio||(ultimoLote&&ultimoLote.proximoEnvioEm);
  refs.proximo.textContent=prox?new Date(prox).toLocaleString("pt-BR"):"aguardando clique/sem agendamento";
  const hoje=numSeguro(st.contadorHoje!=null?st.contadorHoje:(st.contadorDiario!=null?st.contadorDiario:st.enviadosHoje));
  const limite=numSeguro(st.limiteDiario)||100;
  const pctHoje=limite>0?Math.min(100,Math.round(hoje/limite*100)):0;
  refs.hoje.textContent=hoje+"/"+limite;
  refs.hojeSub.textContent="enviadas hoje • "+pctHoje+"% do limite";
  refs.hojeBarra.style.width=pctHoje+"%";
  refs.atualizado.textContent=lotePainelUltimaAtualizacao?lotePainelUltimaAtualizacao.toLocaleTimeString("pt-BR"):"—";
  refs.atualizadoSub.textContent="atualiza a cada 5s";
}
function garantirPainel(erro){if(window.__paginaAtual!=="lotes"&&!document.getElementById("whatsappAutoBox")){var _p=document.getElementById("painel-lote-topo");if(_p)_p.remove();return null;}
  lotePainelEstilo();
  let p=document.getElementById("painel-lote-topo");
  if(!p){
    p=document.createElement("section");
    p.id="painel-lote-topo";
    p.setAttribute("role","status");
    p.setAttribute("aria-label","Painel do lote");
    lotePainelMontar(p);
  }
  const alvo=document.querySelector(".main-content")||document.querySelector("main")||document.body;
  if(alvo&&p.parentNode!==alvo)alvo.prepend(p);
  if(alvo&&alvo!==document.body&&alvo!==lotePainelAlvo&&window.MutationObserver){
    if(lotePainelObservador)lotePainelObservador.disconnect();
    lotePainelAlvo=alvo;
    lotePainelObservador=new MutationObserver(function(){if(!document.getElementById("painel-lote-topo"))garantirPainel();});
    lotePainelObservador.observe(alvo,{childList:true});
  }
  lotePainelAtualizarCards(erro);
}
async function atualizar(){try{ultimoStatus=await api("/api/whatsapp-auto/status");}catch(e){}try{const g=await api("/api/whatsapp-auto/grupos");ultimosGrupos=g.grupos||g.itens||[];}catch(e){}try{ultimoLote=await api("/api/whatsapp-auto/lote-atual");}catch(e){ultimoLote={resumo:{total:0,enviadas:0,pendentes:0,erros:0},erro:e.message};}lotePainelUltimaAtualizacao=new Date();garantirPainel();ligarAutosave();}
function ligarAutosave(){const selects=document.querySelectorAll("select");selects.forEach(function(sel){const txt=sel.textContent||"";if(txt.indexOf("DESCONTINHOS")===-1&&txt.indexOf("AffiliateSync_TESTE")===-1)return;if(sel.dataset.autosaveLote)return;sel.dataset.autosaveLote="1";sel.addEventListener("change",async function(){try{const st=ultimoStatus||{};await api("/api/whatsapp-auto/config","POST",{enabled:true,grupoJid:sel.value,intervaloSegundos:st.intervaloSegundos||120,limiteDiario:st.limiteDiario||100,agendamentos:st.agendamentos||[]});await atualizar();modal("Destino salvo","Grupo de destino salvo no servidor: "+nomeDestino());}catch(e){modal("Erro ao salvar destino",e.message);}});});}
garantirPainel();
setInterval(atualizar,5000);atualizar();})();

// URGENTE_ML_LINK_FRONT_20261221
;(function(){let a=false;function limpar(){a=false;const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);const n=[];let x;while(x=w.nextNode()){if(/mercadolivre[^\s]*matt_|mercadolivre[^\s]*\/social\//i.test(x.nodeValue))n.push(x);}n.forEach(t=>{t.nodeValue=t.nodeValue.replace(/https?:\/\/[^\s"'<>]+/gi,'Link meli.la não gerado — envio bloqueado');});}function agendar(){if(a)return;a=true;requestAnimationFrame(limpar);}new MutationObserver(agendar).observe(document.documentElement,{childList:true,subtree:true,characterData:true});agendar();})();
