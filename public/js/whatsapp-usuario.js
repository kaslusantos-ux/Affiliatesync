// Meu WhatsApp por usuario: aceite de risco, QR proprio, grupos proprios
// em caixinha de selecao multipla (dark roxo/azul neon), destinos salvos
// no servidor, prova em teste por grupo e lote replica para varios grupos
// com confirmacao em modal padrao e log X/Y por grupo.
(function () {
  function api(url, metodo, corpo) { return fetch(url, { method: metodo || "GET", headers: { "Content-Type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined }).then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.erro || "Erro " + r.status); return j; }); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
  function estilo() {
    if (document.getElementById("meu-whatsapp-estilo")) return;
    const css = [
      ":is(#meu-whatsapp,#meu-whatsapp-lotes) .mw-risco{color:#cbd5e1;line-height:1.5}",
      ":is(#meu-whatsapp,#meu-whatsapp-lotes) .mw-aceite{display:flex;gap:10px;align-items:flex-start;margin:12px 0;cursor:pointer;color:#e2e8f0}",
      ":is(#meu-whatsapp,#meu-whatsapp-lotes) .mw-acoes{display:flex;flex-wrap:wrap;gap:10px;margin:12px 0}",
      ":is(#meu-whatsapp,#meu-whatsapp-lotes) .mw-status{color:#a5b4fc;font-weight:600;margin:10px 0}",
      ":is(#meu-whatsapp,#meu-whatsapp-lotes) .mw-qr{max-width:240px;width:100%;border-radius:14px;border:1px solid rgba(167,139,250,.55);box-shadow:0 0 24px rgba(124,58,237,.35)}",
      ":is(#meu-whatsapp,#meu-whatsapp-lotes) .mw-caixa{margin-top:16px;padding:16px;border:1px solid rgba(167,139,250,.5);border-radius:18px;background:radial-gradient(circle at 88% 0%,rgba(56,189,248,.2),transparent 42%),radial-gradient(circle at 6% 0%,rgba(139,92,246,.28),transparent 46%),linear-gradient(135deg,#141e3d,#0b1226 62%);box-shadow:0 18px 44px rgba(2,6,23,.45),0 0 26px rgba(124,58,237,.2);color:#f8fafc}",
      ":is(#meu-whatsapp,#meu-whatsapp-lotes) .mw-caixa *{box-sizing:border-box}",
      ":is(#meu-whatsapp,#meu-whatsapp-lotes) .mw-caixa-head{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:12px}",
      ":is(#meu-whatsapp,#meu-whatsapp-lotes) .mw-caixa-head h3{margin:0;font-size:17px}",
      ":is(#meu-whatsapp,#meu-whatsapp-lotes) .mw-caixa-head small{display:block;margin-top:2px;color:#94a3b8;font-size:12px}",
      ":is(#meu-whatsapp,#meu-whatsapp-lotes) .mw-contador{display:inline-flex;align-items:center;gap:8px;padding:7px 12px;border-radius:999px;border:1px solid rgba(56,189,248,.55);background:rgba(14,165,233,.13);color:#7dd3fc;font-size:12px;font-weight:800;letter-spacing:.04em;text-transform:uppercase}",
      ":is(#meu-whatsapp,#meu-whatsapp-lotes) .mw-busca{width:100%;margin-bottom:12px;padding:11px 13px;border-radius:12px;border:1px solid rgba(148,163,184,.3);background:rgba(9,12,24,.85);color:#f8fafc;font:inherit}",
      ":is(#meu-whatsapp,#meu-whatsapp-lotes) .mw-lista{display:grid;grid-template-columns:1fr;gap:9px;max-height:360px;overflow:auto;padding-right:2px}",
      ":is(#meu-whatsapp,#meu-whatsapp-lotes) .mw-grupo{display:flex;align-items:center;gap:12px;padding:12px 13px;border:1px solid rgba(148,163,184,.22);border-radius:14px;background:linear-gradient(160deg,rgba(30,41,59,.94),rgba(13,21,38,.96));cursor:pointer;transition:border-color .15s,box-shadow .15s,transform .15s}",
      ":is(#meu-whatsapp,#meu-whatsapp-lotes) .mw-grupo:hover{border-color:rgba(167,139,250,.65);transform:translateY(-1px)}",
      ":is(#meu-whatsapp,#meu-whatsapp-lotes) .mw-grupo.selecionado{border-color:rgba(56,189,248,.8);box-shadow:0 0 0 1px rgba(56,189,248,.35),0 0 18px rgba(124,58,237,.35)}",
      ":is(#meu-whatsapp,#meu-whatsapp-lotes) .mw-grupo input{position:absolute;opacity:0;pointer-events:none}",
      ":is(#meu-whatsapp,#meu-whatsapp-lotes) .mw-check{flex:0 0 auto;width:24px;height:24px;border-radius:8px;border:2px solid rgba(167,139,250,.7);background:rgba(9,12,24,.9);display:flex;align-items:center;justify-content:center;color:#fff;font-size:15px;font-weight:900;line-height:1}",
      ":is(#meu-whatsapp,#meu-whatsapp-lotes) .mw-grupo.selecionado .mw-check,:is(#meu-whatsapp,#meu-whatsapp-lotes) .mw-aceite input:checked + .mw-check{background:linear-gradient(135deg,#7c3aed,#0ea5e9);border-color:transparent;box-shadow:0 0 14px rgba(124,58,237,.6)}",
      ":is(#meu-whatsapp,#meu-whatsapp-lotes) .mw-aceite input:checked + .mw-check::after{content:'✓'}", ":is(#meu-whatsapp,#meu-whatsapp-lotes) .mw-aceite input{position:absolute;opacity:0;pointer-events:none}",
      ":is(#meu-whatsapp,#meu-whatsapp-lotes) .mw-grupo-nome{flex:1;min-width:0;font-weight:700;line-height:1.3;overflow-wrap:anywhere}",
      ":is(#meu-whatsapp,#meu-whatsapp-lotes) .mw-grupo-meta{display:block;margin-top:2px;font-size:12px;font-weight:500;color:#94a3b8}",
      ":is(#meu-whatsapp,#meu-whatsapp-lotes) .mw-badge{flex:0 0 auto;padding:4px 8px;border-radius:999px;font-size:11px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;border:1px solid rgba(234,179,8,.55);background:rgba(234,179,8,.12);color:#fde68a}",
      ":is(#meu-whatsapp,#meu-whatsapp-lotes) .mw-badge.ok{border-color:rgba(16,185,129,.55);background:rgba(16,185,129,.12);color:#6ee7b7}",
      ":is(#meu-whatsapp,#meu-whatsapp-lotes) .mw-vazio{padding:16px;border:1px dashed rgba(148,163,184,.35);border-radius:14px;color:#94a3b8;text-align:center}",
      ":is(#meu-whatsapp,#meu-whatsapp-lotes) .mw-campos{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:14px}",
      ":is(#meu-whatsapp,#meu-whatsapp-lotes) .mw-campos label{font-size:12px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:#a5b4fc}",
      ":is(#meu-whatsapp,#meu-whatsapp-lotes) .mw-campos input{width:100%;margin-top:6px;padding:11px 12px;border-radius:12px;border:1px solid rgba(148,163,184,.3);background:rgba(9,12,24,.85);color:#f8fafc;font:inherit}",
      ":is(#meu-whatsapp,#meu-whatsapp-lotes) .mw-textos{width:100%;min-height:110px;margin-top:12px;padding:12px;border-radius:14px;border:1px solid rgba(148,163,184,.3);background:rgba(9,12,24,.85);color:#f8fafc;font:inherit;line-height:1.45}",
      ":is(#meu-whatsapp,#meu-whatsapp-lotes) .mw-log{margin-top:14px;display:grid;gap:9px}",
      ":is(#meu-whatsapp,#meu-whatsapp-lotes) .mw-log-grupo{padding:12px 13px;border:1px solid rgba(148,163,184,.22);border-radius:14px;background:rgba(13,21,38,.92)}",
      ":is(#meu-whatsapp,#meu-whatsapp-lotes) .mw-log-topo{display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;font-weight:800}",
      ":is(#meu-whatsapp,#meu-whatsapp-lotes) .mw-log-meta{margin-top:4px;font-size:12px;color:#94a3b8;line-height:1.45;overflow-wrap:anywhere}",
      ":is(#meu-whatsapp,#meu-whatsapp-lotes) .mw-bar{height:6px;margin-top:9px;border-radius:999px;background:rgba(148,163,184,.22);overflow:hidden}",
      ":is(#meu-whatsapp,#meu-whatsapp-lotes) .mw-bar i{display:block;height:100%;border-radius:inherit;background:linear-gradient(90deg,#7c3aed,#38bdf8);box-shadow:0 0 12px rgba(56,189,248,.65)}",
      "@media (min-width:641px) and (max-width:1100px){:is(#meu-whatsapp,#meu-whatsapp-lotes) .mw-lista{grid-template-columns:repeat(2,minmax(0,1fr))}}",
      "@media (min-width:1101px){:is(#meu-whatsapp,#meu-whatsapp-lotes) .mw-lista{grid-template-columns:repeat(3,minmax(0,1fr))}}",
      "@media (max-width:640px){:is(#meu-whatsapp,#meu-whatsapp-lotes) .mw-caixa{padding:12px;border-radius:16px}:is(#meu-whatsapp,#meu-whatsapp-lotes) .mw-lista{max-height:420px}:is(#meu-whatsapp,#meu-whatsapp-lotes) .mw-campos{grid-template-columns:1fr 1fr}:is(#meu-whatsapp,#meu-whatsapp-lotes) .mw-grupo{padding:11px}}"
    ].join("\n");
    const el = document.createElement("style");
    el.id = "meu-whatsapp-estilo";
    el.textContent = css;
    document.head.appendChild(el);
  }
  function modalPadrao(titulo, corpoHtml, botoes) {
    const o = document.createElement("div");
    o.className = "modal-overlay active";
    o.style.zIndex = "9999";
    o.style.paddingBottom = "96px";
    o.innerHTML = '<div class="modal-card"><h3></h3><div class="modal-envio-destino"></div><div style="display:flex;justify-content:flex-end;gap:10px;margin-top:14px;flex-wrap:wrap"></div></div>';
    o.querySelector("h3").textContent = titulo;
    o.querySelector(".modal-envio-destino").innerHTML = corpoHtml;
    const rodape = o.querySelector("div[style]");
    (botoes || [{ rotulo: "OK" }]).forEach((b) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = b.principal ? "btn-oficial-grande modal-envio-ok" : "btn";
      btn.textContent = b.rotulo;
      btn.onclick = () => { o.remove(); if (b.aoClicar) b.aoClicar(); };
      rodape.appendChild(btn);
    });
    document.body.appendChild(o);
  }
  function transformarDestino(){const select=document.getElementById("whatsappAutoDestino")||Array.from(document.querySelectorAll("select")).find(s=>Array.from(s.options||[]).some(o=>String(o.value||"").endsWith("@g.us")))||Array.from(document.querySelectorAll("select")).find(s=>/grupo de destino/i.test(((s.closest&&s.closest("label"))||s.parentElement||{}).textContent||""));if(!select||document.getElementById("whatsappAutoDestinoGrupos"))return;const box=document.createElement("div");box.id="whatsappAutoDestinoGrupos";box.style.cssText="display:none;flex-direction:column;gap:8px;max-height:180px;overflow:auto;padding:12px;border:1px solid #a855f7;border-radius:12px;background:#0b0714;color:#fff;margin-top:8px";box.innerHTML='<span style="font-size:13px;color:#cbd5e1">Carregando grupos do WhatsApp conectado...</span>';const wrap=document.createElement("div");wrap.style.cssText="display:flex;gap:8px;align-items:center;flex-wrap:wrap";select.parentNode.insertBefore(wrap,select);wrap.appendChild(select);select.style.cssText="flex:1;min-width:180px;background:#05030a;color:#fff;border:1px solid #a855f7;border-radius:999px;padding:10px 14px;font:inherit;box-sizing:border-box";const btnMulti=document.createElement("button");btnMulti.type="button";btnMulti.textContent="Múltipla escolha";btnMulti.style.cssText="width:auto!important;flex:0 0 auto;background:#171321;color:#fff;border:1px solid #a855f7;border-radius:999px;padding:8px 14px;font:inherit;cursor:pointer;white-space:nowrap";btnMulti.onclick=function(){box.style.display=box.style.display==="none"?"flex":"none";};wrap.appendChild(btnMulti);wrap.insertAdjacentElement("afterend",box);select.addEventListener("change",function(){selecionados=new Set(select.value?[select.value]:[]);desenhar();salvarDestino();});let grupos=[];let selecionados=new Set(select.value?[select.value]:[]);function desenhar(){box.innerHTML="";if(grupos.length&&select.options.length<grupos.length){select.innerHTML=grupos.map(function(g){return '<option value="'+g.id+'">'+g.nome+'</option>';}).join("");}if(selecionados.size)select.value=Array.from(selecionados)[0];if(!grupos.length){box.innerHTML='<span style="font-size:13px;color:#cbd5e1">Nenhum grupo encontrado. Conecte o WhatsApp em Configuracoes.</span>';return;}grupos.forEach(function(g){const label=document.createElement("label");label.style.cssText="display:flex;align-items:center;gap:8px;font-size:14px;line-height:1.25;cursor:pointer";const cb=document.createElement("input");cb.type="checkbox";cb.value=g.id;cb.checked=selecionados.has(g.id);cb.addEventListener("change",function(){if(cb.checked)selecionados.add(g.id);else selecionados.delete(g.id);salvarDestino();});const span=document.createElement("span");span.textContent=g.nome+(g.participantes?" ("+g.participantes+")":"");label.appendChild(cb);label.appendChild(span);box.appendChild(label);});}async function salvarDestino(){const escolhidos=grupos.filter(function(g){return selecionados.has(g.id);});window.__gruposDestinoSelecionados=escolhidos;if(escolhidos.length)select.value=escolhidos[0].id;try{await api("/api/whatsapp-auto/config","POST",{grupoJid:escolhidos.length?escolhidos[0].id:"",grupoNome:escolhidos.length?escolhidos[0].nome:"",gruposJids:escolhidos.map(function(g){return g.id;}),gruposNomes:escolhidos.map(function(g){return g.nome;})});}catch(e){}try{await api("/api/meu-whatsapp/destinos","POST",{jids:escolhidos.map(function(g){return g.id;})});}catch(e){}}Promise.allSettled([api("/api/whatsapp-auto/grupos"),api("/api/whatsapp-auto/status"),api("/api/meu-whatsapp"),api("/api/meu-whatsapp/destinos")]).then(function(r){const autoGrupos=r[0].status==="fulfilled"?(Array.isArray(r[0].value)?r[0].value:(r[0].value.grupos||[])):[];const status=r[1].status==="fulfilled"?r[1].value:{};const meu=r[2].status==="fulfilled"?r[2].value:{};const destinos=r[3].status==="fulfilled"?r[3].value:{};const meuGrupos=Array.isArray(meu.grupos)?meu.grupos:[];grupos=(meu.conectado&&meuGrupos.length?meuGrupos:autoGrupos).map(function(g){return{id:g.id||g.jid,nome:g.nome||g.name||g.subject||g.id||g.jid,participantes:g.participantes||g.size||0};}).filter(function(g){return g.id;});const salvos=(destinos.jids&&destinos.jids.length?destinos.jids:(status.gruposJids&&status.gruposJids.length?status.gruposJids:(status.grupoJid?[status.grupoJid]:[])));selecionados=new Set(salvos);window.__gruposDestinoSelecionados=grupos.filter(function(g){return selecionados.has(g.id);});desenhar();}).catch(function(){desenhar();});} function montar() { const emLotes=window.__paginaAtual==="lotes"||!!document.getElementById("whatsappAutoBox"); const secId=emLotes?"meu-whatsapp-lotes":"meu-whatsapp";
    document.querySelectorAll("#credenciais-links button").forEach((b) => { b.style.setProperty("width", "auto", "important"); });
    if (emLotes) { transformarDestino(); const antigo = document.getElementById("meu-whatsapp-lotes"); if (antigo) antigo.remove(); return; } const titulo = emLotes ? document.getElementById("whatsappAutoBox") : Array.from(document.querySelectorAll("h1,h2")).find((e) => e.getClientRects().length && e.textContent.includes("Configura"));
    const existente = document.getElementById(secId);
    if (!titulo) { if (existente) existente.remove(); return; }
    if (existente && existente.getClientRects().length) return;
    if (existente) existente.remove();
    estilo();
    const sec = document.createElement("section"); sec.id = secId; sec.className = "card";
    sec.innerHTML =
      "<h2>Meu WhatsApp</h2>" +
      "" +
      '<label class="mw-aceite"><input type="checkbox" id="wa-aceite"><span class="mw-check" aria-hidden="true"></span><span>Entendo e aceito o risco de bloqueio do meu numero.</span></label>' +
      '<div class="mw-acoes"><button type="button" class="btn-oficial-grande" id="wa-conectar">Conectar meu WhatsApp (QR)</button><button type="button" class="btn-oficial-grande" id="wa-grupos">Atualizar meus grupos</button></div>' +
      '<p class="mw-status" id="wa-status">Carregando...</p><div id="wa-qr"></div>' +
      '<div class="mw-caixa"><div class="mw-caixa-head"><div><h3>Grupos de destino</h3><small>Marque um ou varios grupos seus para receber o mesmo lote.</small></div><span class="mw-contador" id="wa-contador">0 selecionados</span></div>' +
      '<input class="mw-busca" id="wa-busca" type="search" placeholder="Buscar grupo..." aria-label="Buscar grupo">' +
      '<div class="mw-lista" id="wa-lista"><div class="mw-vazio">Conecte seu WhatsApp para listar seus grupos.</div></div>' +
      '<div class="mw-acoes"><button type="button" class="btn-oficial-grande" id="wa-salvar">Salvar destinos no servidor</button><button type="button" class="btn" id="wa-teste">Enviar prova em teste nos selecionados</button></div>' +
      '<label style="font-size:12px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:#a5b4fc">Ofertas do lote (separe cada oferta por uma linha em branco)</label>' +
      '<textarea class="mw-textos" id="wa-textos" placeholder="Cole aqui as ofertas do lote, uma por bloco..."></textarea>' +
      '<div class="mw-campos"><label>Intervalo entre envios (s)<input id="wa-intervalo" type="number" min="5" max="600" value="120"></label><label>Limite diario<input id="wa-limite" type="number" min="1" max="1000" value="100"></label></div>' +
      '<div class="mw-acoes"><button type="button" class="btn-oficial-grande" id="wa-lote">Enviar lote para os grupos selecionados</button><button type="button" class="btn" id="wa-cancelar">Cancelar lote</button></div>' +
      '<div class="mw-log" id="wa-log"></div></div>';
    if(!emLotes){const cx=sec.querySelector(".mw-caixa"); if(cx)cx.remove();}else{const c1=sec.querySelector("#wa-conecta"); if(c1)c1.remove(); const c2=sec.querySelector("#wa-grupos"); if(c2)c2.remove(); const sel=document.getElementById("whatsappAutoDestino"); if(sel){sel.style.display="none"; let rot=sel.previousElementSibling; while(rot){if((rot.textContent||"").includes("Grupo de destino")){rot.style.display="none";break;} rot=rot.previousElementSibling;} if(sel.parentElement)sel.parentElement.style.display="none";}}titulo.parentNode.insertBefore(sec, titulo.nextSibling);
    sec.querySelectorAll("button").forEach((b) => { b.style.setProperty("width", "auto", "important"); });
    const status = sec.querySelector("#wa-status"), qr = sec.querySelector("#wa-qr"), aceite = sec.querySelector("#wa-aceite");
    const lista = sec.querySelector("#wa-lista"), contador = sec.querySelector("#wa-contador"), busca = sec.querySelector("#wa-busca"), log = sec.querySelector("#wa-log");
    let grupos = [], testeGrupos = [], loteAtual = null;
    const selecionados = new Set();
    function selecionadosLista() { return grupos.filter((g) => selecionados.has(g.id)); }
    function atualizarContador() { if(!contador) return;
      const sel = selecionadosLista();
      const pessoas = sel.reduce((soma, g) => soma + (Number(g.participantes) || 0), 0);
      contador.textContent = sel.length + (sel.length === 1 ? " selecionado" : " selecionados") + (pessoas ? " • ~" + pessoas.toLocaleString("pt-BR") + " pessoas" : "");
    }
    function renderLista() { if(!lista||!busca) return;
      const filtro = (busca.value || "").trim().toLowerCase();
      const visiveis = grupos.filter((g) => !filtro || String(g.nome || "").toLowerCase().includes(filtro));
      if (!grupos.length) { lista.innerHTML = '<div class="mw-vazio">Conecte seu WhatsApp para listar seus grupos.</div>'; atualizarContador(); return; }
      if (!visiveis.length) { lista.innerHTML = '<div class="mw-vazio">Nenhum grupo encontrado para essa busca.</div>'; atualizarContador(); return; }
      lista.innerHTML = visiveis.map((g) => {
        const sel = selecionados.has(g.id);
        const testado = testeGrupos.includes(g.id);
        const meta = g.participantes ? Number(g.participantes).toLocaleString("pt-BR") + " participantes" : "grupo seu";
        return '<label class="mw-grupo' + (sel ? " selecionado" : "") + '"><input type="checkbox" data-jid="' + esc(g.id) + '"' + (sel ? " checked" : "") + '><span class="mw-check" aria-hidden="true">' + (sel ? "✓" : "") + '</span><span class="mw-grupo-nome">' + esc(g.nome || g.id) + '<span class="mw-grupo-meta">' + esc(meta) + '</span></span><span class="mw-badge' + (testado ? " ok" : "") + '">' + (testado ? "teste ok" : "sem teste") + "</span></label>";
      }).join("");
      lista.querySelectorAll("input[data-jid]").forEach((input) => {
        input.addEventListener("change", () => {
          if (input.checked) selecionados.add(input.getAttribute("data-jid")); else selecionados.delete(input.getAttribute("data-jid"));
          renderLista();
        });
      });
      atualizarContador();
    }
    function renderLog(lote) { if(!log) return;
      loteAtual = lote || null;
      if (!lote) { log.innerHTML = ""; return; }
      const cab = '<div class="mw-log-grupo"><div class="mw-log-topo"><span>Lote replica: ' + esc(lote.estado) + '</span><span>' + esc(lote.totalOfertas) + ' oferta(s) • intervalo ' + esc(lote.intervaloSegundos) + 's • limite ' + esc(lote.limiteDiario) + '/dia</span></div></div>';
      log.innerHTML = cab + (lote.grupos || []).map((g) => {
        const pct = g.total ? Math.round((g.enviadas / g.total) * 100) : 0;
        const acao = g.estado === "pausado" ? '<button type="button" class="btn" data-controle="retomar" data-jid="' + esc(g.jid) + '">Retomar</button>' : (g.estado === "enviando" || g.estado === "aguardando" ? '<button type="button" class="btn" data-controle="pausar" data-jid="' + esc(g.jid) + '">Pausar</button>' : "");
        return '<div class="mw-log-grupo"><div class="mw-log-topo"><span>' + esc(g.nome) + '</span><span>' + esc(g.enviadas) + '/' + esc(g.total) + ' enviadas • ' + esc(g.estado) + '</span></div><div class="mw-bar"><i style="width:' + pct + '%"></i></div><div class="mw-log-meta">Erros: ' + esc(g.erros) + ' • Duplicadas evitadas: ' + esc(g.duplicados) + (g.ultimoErro ? " • Ultimo erro: " + esc(g.ultimoErro) : "") + '</div>' + (acao ? '<div class="mw-acoes">' + acao + "</div>" : "") + "</div>";
      }).join("");
      log.querySelectorAll("button[data-controle]").forEach((btn) => {
        btn.onclick = async () => {
          try { const r = await api("/api/meu-whatsapp/lote-multi/controle", "POST", { jid: btn.getAttribute("data-jid"), acao: btn.getAttribute("data-controle") }); renderLog(r.loteMulti); }
          catch (e) { status.textContent = e.message; }
        };
      });
    }
    function mostrar(r) {
      status.textContent = (r.conectado ? "Conectado. " : "Nao conectado. ") + (r.aceiteRisco ? "Aceite de risco registrado. " : "Sem aceite de risco. ") + (r.podeOficial ? "Envio oficial liberado apos teste em cada grupo." : "Envio oficial ainda nao liberado para este usuario.");
      if (r.aceiteRisco) aceite.checked = true;
      qr.innerHTML = r.qr ? '<img class="mw-qr" alt="QR code do seu WhatsApp" src="' + esc(r.qr) + '">' : "";
      grupos = r.grupos || [];
      testeGrupos = r.testeGrupos || [];
      if (!selecionados.size && r.destinos && r.destinos.length) r.destinos.forEach((d) => selecionados.add(d.jid));
      renderLista();
      renderLog(r.loteMulti);
    }
    function carregar() { api("/api/meu-whatsapp").then(mostrar).catch(() => {}); }
    busca.addEventListener("input", renderLista);
    (sec.querySelector("#wa-conecta")||{}).onclick = async () => {
      if (!aceite.checked) { status.textContent = "Marque o aceite de risco para conectar."; return; }
      try { await api("/api/meu-whatsapp/aceite", "POST", { aceita: true }); await api("/api/meu-whatsapp/conectar", "POST", {}); status.textContent = "Gerando QR do seu numero..."; setTimeout(carregar, 1500); setTimeout(carregar, 4000); }
      catch (e) { status.textContent = e.message; }
    };
    (sec.querySelector("#wa-grupos")||{}).onclick = () => api("/api/meu-whatsapp/grupos").then(() => carregar()).catch((e) => { status.textContent = e.message; });
    (sec.querySelector("#wa-salvar")||{}).onclick = async () => {
      const sel = selecionadosLista();
      if (!sel.length) { modalPadrao("Nenhum grupo selecionado", "<p>Marque ao menos um grupo seu na caixinha para salvar os destinos.</p>"); return; }
      try {
        const r = await api("/api/meu-whatsapp/destinos", "POST", { jids: sel.map((g) => g.id) });
        const selDestino=document.getElementById("whatsappAutoDestino"); if(selDestino&&sel[0]){selDestino.value=sel[0].jid; selDestino.dispatchEvent(new Event("change",{bubbles:true}));}
        modalPadrao("Destinos salvos no servidor", "<p>Estes grupos receberao o mesmo lote:</p><ul>" + r.destinos.map((d) => "<li>" + esc(d.nome) + "</li>").join("") + "</ul>");
        carregar();
      } catch (e) { modalPadrao("Erro ao salvar destinos", "<p>" + esc(e.message) + "</p>"); }
    };
    (sec.querySelector("#wa-teste")||{}).onclick = async () => {
      const sel = selecionadosLista();
      if (!sel.length) { modalPadrao("Nenhum grupo selecionado", "<p>Marque ao menos um grupo seu para a prova em teste.</p>"); return; }
      for (const g of sel) {
        status.textContent = "Enviando prova em teste para " + (g.nome || g.id) + "...";
        try { await api("/api/meu-whatsapp/teste", "POST", { jid: g.id }); }
        catch (e) { modalPadrao("Erro na prova em teste", "<p>" + esc(g.nome || g.id) + ": " + esc(e.message) + "</p>"); carregar(); return; }
      }
      modalPadrao("Prova em teste enviada", "<p>Teste registrado nestes grupos:</p><ul>" + sel.map((g) => "<li>" + esc(g.nome || g.id) + "</li>").join("") + "</ul>");
      carregar();
    };
    (sec.querySelector("#wa-lote")||{}).onclick = () => {
      const sel = selecionadosLista();
      let textos = (sec.querySelector("#wa-textos")?.value||"").split(/\n\s*\n/).map((t)=>t.trim()).filter(Boolean); if(!textos.length && typeof window.filaAprovadasLer==="function"){const fila=window.filaAprovadasLer()||[]; const marcados=fila.filter((it)=>it && it.selecionada!==false && it.estado!=="enviada" && it.msg); textos=marcados.map((it)=>String(it.msg).trim()).filter(Boolean);} 
      const intervalo = Number(sec.querySelector("#wa-intervalo")?.value) || 120;
      const limite = Number(sec.querySelector("#wa-limite")?.value) || 100;
      if (!sel.length) { modalPadrao("Nenhum grupo selecionado", "<p>Marque ao menos um grupo seu para receber o lote.</p>"); return; }
      if (!textos.length) { modalPadrao("Nenhuma oferta no lote", "<p>Cole as ofertas do lote, uma por bloco separado por linha em branco.</p>"); return; }
      const pessoas = sel.reduce((soma, g) => soma + (Number(g.participantes) || 0), 0);
      modalPadrao("Confirmar envio do lote",
        "<p>As mesmas <strong>" + textos.length + " oferta(s)</strong> serao enviadas sequencialmente para <strong>" + sel.length + " grupo(s)</strong>" + (pessoas ? " (~" + pessoas.toLocaleString("pt-BR") + " pessoas)" : "") + ", com intervalo de " + intervalo + "s e limite de " + limite + "/dia. Sem duplicar no mesmo grupo.</p><ul>" + sel.map((g) => "<li>" + esc(g.nome || g.id) + (testeGrupos.includes(g.id) ? " — teste ok" : " — <strong>sem teste</strong>") + "</li>").join("") + "</ul>",
        [{ rotulo: "Voltar" }, { rotulo: "Confirmar e enviar", principal: true, aoClicar: async () => {
          try {
            const r = await api("/api/meu-whatsapp/lote-multi", "POST", { jids: sel.map((g) => g.id), textos, intervaloSegundos: intervalo, limiteDiario: limite });
            renderLog(r.loteMulti);
            status.textContent = "Lote replica iniciado. Acompanhe o log X/Y por grupo abaixo.";
          } catch (e) { modalPadrao("Erro ao iniciar o lote", "<p>" + esc(e.message) + "</p>"); }
        } }]);
    };
    (sec.querySelector("#wa-cancelar")||{}).onclick = async () => {
      try { const r = await api("/api/meu-whatsapp/lote-multi/controle", "POST", { acao: "cancelar" }); renderLog(r.loteMulti); }
      catch (e) { status.textContent = e.message; }
    };
    carregar();
    const timer = setInterval(() => { if (!sec.isConnected) { clearInterval(timer); return; } if (loteAtual && loteAtual.estado === "enviando") carregar(); }, 5000);
  }
  setInterval(montar, 1000); montar();
})();

/* Lucas 21/12/2026: grupo destino na propria barrinha preta, compacto dark neon.
   Sem botao "Multipla escolha" e sem caixa separada abaixo: ao abrir a barrinha,
   os grupos aparecem dentro dela com caixinha quadrada para ticar varios. */
(function(){
function estiloGrupoDestino(){
if(document.getElementById('grupo-destino-estilo'))return;
var st=document.createElement('style');st.id='grupo-destino-estilo';
st.textContent=[
'.gd-barrinha{position:relative;background:#050508;border:1px solid rgba(168,85,247,.65);border-radius:16px;color:#f8fafc;box-shadow:0 0 0 1px rgba(56,189,248,.12),0 8px 24px rgba(0,0,0,.35);overflow:hidden}',
'.gd-barrinha button.gd-topo{width:100%;display:flex;align-items:center;gap:8px;background:transparent;border:0;color:#f8fafc;padding:10px 12px;font:inherit;font-weight:700;font-size:14px;text-align:left;cursor:pointer}',
'.gd-barrinha .gd-resumo{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
'.gd-barrinha .gd-seta{color:#c084fc;font-size:12px}',
'.gd-barrinha .gd-menu{display:none;border-top:1px solid rgba(168,85,247,.35);padding:6px;max-height:196px;overflow:auto;background:#07070d}',
'.gd-barrinha.aberta .gd-menu{display:block}',
'.gd-barrinha label.gd-item{display:flex;align-items:center;gap:9px;padding:8px 9px;border-radius:10px;cursor:pointer;font-size:13px;line-height:1.25}',
'.gd-barrinha label.gd-item:hover{background:rgba(168,85,247,.14)}',
'.gd-barrinha input.gd-check{appearance:none;-webkit-appearance:none;flex:0 0 auto;width:17px;height:17px;margin:0;border:1.5px solid rgba(192,132,252,.9);border-radius:5px;background:#0b0b14;display:grid;place-content:center;cursor:pointer}',
'.gd-barrinha input.gd-check:checked{background:#111111;border-color:#22d3ee;box-shadow:0 0 10px rgba(34,211,238,.55)}',
'.gd-barrinha input.gd-check:checked::after{content:"\2713";color:#fff;font-size:12px;font-weight:900;line-height:1}',
'.gd-barrinha .gd-vazio{padding:8px 9px;color:#94a3b8;font-size:13px}'
].join('');
document.head.appendChild(st);
}
function selecionadosAtuais(select){
var salvos=Array.isArray(window.__gruposDestinoSelecionados)?window.__gruposDestinoSelecionados.filter(Boolean):[];
if(salvos.length)return salvos.slice();
return select.value?[select.value]:[];
}
function salvar(select,valores){
window.__gruposDestinoSelecionados=valores.slice();
try{localStorage.setItem('whatsappAutoDestinoGrupos',JSON.stringify(valores));}catch(e){}
if(valores[0])select.value=valores[0];else select.selectedIndex=-1;
}
function montarGrupoDestino(){
var select=document.getElementById('whatsappAutoDestino')||document.getElementById('loteGrupoDestino')||Array.from(document.querySelectorAll('select')).find(function(s){return /grupo/i.test(s.id||'');});
if(!select)return;
estiloGrupoDestino();
var wrap=select.parentElement;
if(!wrap)return;
wrap.querySelectorAll('button').forEach(function(b){if(/m\u00faltipla escolha|multipla escolha/i.test(b.textContent||''))b.remove();});
var caixaAntiga=wrap.querySelector('#whatsappAutoDestinoGrupos');if(caixaAntiga)caixaAntiga.remove();
var barrinha=wrap.querySelector('.gd-barrinha');
if(!barrinha){
barrinha=document.createElement('div');
barrinha.className='gd-barrinha';
barrinha.setAttribute('data-destino-multipla','barrinha');
barrinha.innerHTML='<button type="button" class="gd-topo" aria-haspopup="true" aria-expanded="false"><span aria-hidden="true">\uD83D\uDC65</span><span class="gd-resumo">Grupo destino</span><span class="gd-seta" aria-hidden="true">\u25BE</span></button><div class="gd-menu" role="group" aria-label="Grupos de destino"></div>';
wrap.insertBefore(barrinha,select);
barrinha.querySelector('.gd-topo').addEventListener('click',function(ev){ev.stopPropagation();var aberta=barrinha.classList.toggle('aberta');this.setAttribute('aria-expanded',aberta?'true':'false');});
barrinha.addEventListener('click',function(ev){ev.stopPropagation();});
document.addEventListener('click',function(){barrinha.classList.remove('aberta');var topo=barrinha.querySelector('.gd-topo');if(topo)topo.setAttribute('aria-expanded','false');});
}
select.style.display='none';
select.setAttribute('aria-hidden','true');
select.tabIndex=-1;
var opcoes=Array.prototype.slice.call(select.options).filter(function(o){return o.value;});
var assinatura=opcoes.map(function(o){return o.value+'|'+o.textContent;}).join(';;');
var menu=barrinha.querySelector('.gd-menu');
var resumo=barrinha.querySelector('.gd-resumo');
var marcados=selecionadosAtuais(select);
function atualizarResumo(){
var nomes=opcoes.filter(function(o){return marcados.indexOf(o.value)>=0;}).map(function(o){return o.textContent.trim();});
resumo.textContent=!nomes.length?'Grupo destino':(nomes.length===1?nomes[0]:nomes.length+' grupos selecionados');
resumo.title=nomes.join(', ');
}
if(menu.getAttribute('data-assinatura')!==assinatura){
menu.setAttribute('data-assinatura',assinatura);
menu.innerHTML='';
if(!opcoes.length){var vazio=document.createElement('div');vazio.className='gd-vazio';vazio.textContent='Nenhum grupo dispon\u00edvel';menu.appendChild(vazio);}
opcoes.forEach(function(opcao){
var item=document.createElement('label');item.className='gd-item';
var check=document.createElement('input');check.type='checkbox';check.className='gd-check';check.value=opcao.value;check.checked=marcados.indexOf(opcao.value)>=0;
var nome=document.createElement('span');nome.textContent=opcao.textContent.trim();
check.addEventListener('change',function(){var atuais=selecionadosAtuais(select).filter(function(v){return v!==opcao.value;});if(check.checked)atuais.push(opcao.value);marcados=atuais;salvar(select,marcados);atualizarResumo();});
item.appendChild(check);item.appendChild(nome);menu.appendChild(item);
});
}else{
menu.querySelectorAll('input.gd-check').forEach(function(check){check.checked=marcados.indexOf(check.value)>=0;});
}
atualizarResumo();
}
montarGrupoDestino();
setInterval(montarGrupoDestino,900);
})();

/* Lucas 20261221: um unico seletor discreto em Lotes. Barrinha preta simples, sem gradiente chamativo; remove o duplicado. */
(function(){function unico(){var st=document.getElementById('gd-unico-discreto');if(!st){st=document.createElement('style');st.id='gd-unico-discreto';st.textContent='.gd-barrinha{background:#111!important;border:1px solid #262626!important;border-radius:10px!important;box-shadow:none!important}.gd-topo{background:#111!important;background-image:none!important;color:#f5f5f5!important;border:0!important;border-radius:10px!important;box-shadow:none!important;font-weight:700!important;padding:11px 14px!important}.gd-menu,.gd-caixas{background:#111!important;border:1px solid #262626!important;box-shadow:none!important}.gd-check{accent-color:#111!important}.gd-item{color:#f5f5f5!important}';document.head.appendChild(st);}document.querySelectorAll('.gd-barrinha').forEach(function(b,i){if(i>0){b.remove();return;}var topo=b.querySelector('.gd-topo');if(topo)topo.setAttribute('data-gd-toggle','1');var menu=b.querySelector('.gd-menu');if(menu)menu.classList.add('gd-caixas');});document.querySelectorAll('button').forEach(function(btn){if(/multipla escolha/i.test((btn.textContent||'').normalize('NFD').replace(/[\u0300-\u036f]/g,''))&&!btn.classList.contains('gd-topo'))btn.remove();});document.querySelectorAll('div,section,aside').forEach(function(el){var t=(el.textContent||'').trim();if(/^DESTINO SALVO\b/.test(t)&&t.length<180&&el.querySelectorAll('button,input,select').length===0)el.style.display='none';});}unico();setInterval(unico,900);})();

/* Lucas 20261221b: barrinha preta simples mesmo com estilo inline; remove painel duplicado. */
(function(){function aplicar(){document.querySelectorAll('article,div,section,aside').forEach(function(el){var t=(el.textContent||'').trim();if(/^DESTINO SALVO\b/.test(t)&&t.length<220&&el.querySelectorAll('button,input,select').length===0)el.style.setProperty('display','none','important');});document.querySelectorAll('.gd-topo').forEach(function(b){b.style.setProperty('background','#111','important');b.style.setProperty('background-image','none','important');b.style.setProperty('color','#f5f5f5','important');b.style.setProperty('border','1px solid #262626','important');b.style.setProperty('box-shadow','none','important');var r=b.querySelector('.gd-resumo');if(r&&r.textContent&&r.textContent.indexOf('Grupo destino')!==0)r.textContent='Grupo destino: '+r.textContent;});document.querySelectorAll('.gd-barrinha').forEach(function(b){b.style.setProperty('background','#111','important');b.style.setProperty('border','1px solid #262626','important');b.style.setProperty('box-shadow','none','important');});}aplicar();setInterval(aplicar,700);})();
