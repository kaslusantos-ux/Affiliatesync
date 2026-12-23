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
      ":is(#meu-whatsapp,#meu-whatsapp-lotes) .mw-aceite{display:flex;flex-direction:row;gap:10px;align-items:flex-start;margin:12px 0;cursor:pointer;color:#e2e8f0}",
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
  function transformarDestino(){const select=document.getElementById("whatsappAutoDestino")||Array.from(document.querySelectorAll("select")).find(s=>Array.from(s.options||[]).some(o=>String(o.value||"").endsWith("@g.us")))||Array.from(document.querySelectorAll("select")).find(s=>/grupo de destino/i.test(((s.closest&&s.closest("label"))||s.parentElement||{}).textContent||""));if(!select||document.getElementById("whatsappAutoDestinoGrupos"))return;const box=document.createElement("div");box.id="whatsappAutoDestinoGrupos";box.style.cssText="display:flex;flex-direction:column;gap:6px;max-height:150px;overflow:auto;padding:8px;border:1px solid #d8dee4;border-radius:10px;background:#fff";box.innerHTML='<span style="font-size:13px;color:#555">Carregando grupos do WhatsApp conectado...</span>';select.style.display="none";select.insertAdjacentElement("afterend",box);let grupos=[];let selecionados=new Set(select.value?[select.value]:[]);function desenhar(){box.innerHTML="";if(!grupos.length){box.innerHTML='<span style="font-size:13px;color:#555">Nenhum grupo encontrado. Conecte o WhatsApp em Configuracoes.</span>';return;}grupos.forEach(function(g){const label=document.createElement("label");label.style.cssText="display:flex;align-items:center;gap:8px;font-size:14px;line-height:1.25;cursor:pointer";const cb=document.createElement("input");cb.type="checkbox";cb.value=g.id;cb.checked=selecionados.has(g.id);cb.addEventListener("change",function(){if(cb.checked)selecionados.add(g.id);else selecionados.delete(g.id);salvarDestino();});const span=document.createElement("span");span.textContent=g.nome+(g.participantes?" ("+g.participantes+")":"");label.appendChild(cb);label.appendChild(span);box.appendChild(label);});}async function salvarDestino(){const escolhidos=grupos.filter(function(g){return selecionados.has(g.id);});window.__gruposDestinoSelecionados=escolhidos;if(escolhidos.length)select.value=escolhidos[0].id;try{await api("/api/whatsapp-auto/config","POST",{grupoJid:escolhidos.length?escolhidos[0].id:"",grupoNome:escolhidos.length?escolhidos[0].nome:"",gruposJids:escolhidos.map(function(g){return g.id;}),gruposNomes:escolhidos.map(function(g){return g.nome;})});}catch(e){}try{await api("/api/meu-whatsapp/destinos","POST",{jids:escolhidos.map(function(g){return g.id;})});}catch(e){}}Promise.allSettled([api("/api/whatsapp-auto/grupos"),api("/api/whatsapp-auto/status"),api("/api/meu-whatsapp"),api("/api/meu-whatsapp/destinos")]).then(function(r){const autoGrupos=r[0].status==="fulfilled"?(Array.isArray(r[0].value)?r[0].value:(r[0].value.grupos||[])):[];const status=r[1].status==="fulfilled"?r[1].value:{};const meu=r[2].status==="fulfilled"?r[2].value:{};const destinos=r[3].status==="fulfilled"?r[3].value:{};const meuGrupos=Array.isArray(meu.grupos)?meu.grupos:[];grupos=(meu.conectado&&meuGrupos.length?meuGrupos:autoGrupos).map(function(g){return{id:g.id||g.jid,nome:g.nome||g.name||g.subject||g.id||g.jid,participantes:g.participantes||g.size||0};}).filter(function(g){return g.id;});const salvos=(destinos.jids&&destinos.jids.length?destinos.jids:(status.gruposJids&&status.gruposJids.length?status.gruposJids:(status.grupoJid?[status.grupoJid]:[])));selecionados=new Set(salvos);window.__gruposDestinoSelecionados=grupos.filter(function(g){return selecionados.has(g.id);});desenhar();}).catch(function(){desenhar();});} function montar() { const emLotes=window.__paginaAtual==="lotes"||!!document.getElementById("whatsappAutoBox"); const secId=emLotes?"meu-whatsapp-lotes":"meu-whatsapp";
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
    function carregar() { api("/api/meu-whatsapp").then(mostrar).catch(() => { const s = document.getElementById('wa-status'); if (s) s.textContent = 'Nao foi possivel carregar o status do WhatsApp. Use Conectar meu WhatsApp (QR) ou Atualizar meus grupos.'; }); }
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

var waDesde=0,waEl=null;setInterval(function(){var s=document.getElementById('wa-status');if(!s||!/Carregando/i.test(s.textContent||'')){waDesde=0;waEl=null;return;}if(waEl!==s){waEl=s;waDesde=Date.now();return;}if(Date.now()-waDesde>=8000)s.textContent='Nao foi possivel carregar o status do WhatsApp. Use Conectar meu WhatsApp (QR) ou Atualizar meus grupos.';},1000);

(function(){function recolher(){document.querySelectorAll('.mw-lista').forEach(function(lista){lista.style.setProperty('max-height','240px','important');lista.style.setProperty('overflow-y','auto','important');lista.style.setProperty('overflow-x','hidden','important');lista.style.setProperty('-webkit-overflow-scrolling','touch','important');lista.style.setProperty('background','#0b0b12','important');lista.querySelectorAll('.mw-grupo').forEach(function(g){g.style.setProperty('display','flex','important');g.style.setProperty('flex-direction','row','important');g.style.setProperty('align-items','center','important');g.style.setProperty('justify-content','space-between','important');var chk=g.querySelector('.mw-check,input[type="checkbox"]');if(chk){chk.style.setProperty('order','2','important');chk.style.setProperty('margin-left','auto','important');}});if(lista.dataset.gruposRecolhivel==='1'){if(lista._atualizarBarra)lista._atualizarBarra();return;}if(!lista.parentElement)return;lista.dataset.gruposRecolhivel='1';lista.dataset.aberto='0';var btn=document.createElement('button');btn.type='button';btn.className='grupos-multipla-escolha-toggle';btn.style.cssText='display:flex!important;flex-direction:row!important;align-items:center!important;justify-content:space-between!important;gap:10px!important;width:100%!important;max-width:100%!important;box-sizing:border-box!important;background:#0b0b12!important;color:#fff!important;border:1px solid rgba(255,255,255,.18)!important;border-radius:14px!important;padding:14px!important;font-size:16px!important;text-align:left!important;cursor:pointer!important;margin:8px 0!important';function atualizar(){var sel=lista.querySelectorAll('input[type="checkbox"]:checked,.mw-grupo.selecionado,.mw-grupo.ativo').length;btn.textContent='Selecionar grupos ('+sel+' selecionado'+(sel===1?'':'s')+') '+(lista.dataset.aberto==='1'?'▴':'▾');btn.setAttribute('aria-expanded',lista.dataset.aberto==='1'?'true':'false');}lista._atualizarBarra=atualizar;btn.addEventListener('click',function(){lista.dataset.aberto=lista.dataset.aberto==='1'?'0':'1';lista.style.setProperty('display',lista.dataset.aberto==='1'?'block':'none','important');atualizar();});lista.addEventListener('change',atualizar);lista.addEventListener('click',function(){setTimeout(atualizar,50);});lista.parentElement.insertBefore(btn,lista);lista.style.setProperty('display','none','important');atualizar();});}setInterval(recolher,700);recolher();})();

(function(){function ajustar(){document.querySelectorAll('button').forEach(function(b){if(/Conectar meu WhatsApp/.test(b.textContent||''))b.textContent='Reconectar meu WhatsApp';});document.querySelectorAll('#whatsappAutoDestinoGrupos').forEach(function(lista){lista.style.setProperty('max-height','240px','important');lista.style.setProperty('overflow-y','auto','important');lista.style.setProperty('overflow-x','hidden','important');lista.style.setProperty('background','#0b0b12','important');lista.style.setProperty('color','#fff','important');lista.querySelectorAll('label').forEach(function(l){l.style.setProperty('display','flex','important');l.style.setProperty('flex-direction','row','important');l.style.setProperty('align-items','center','important');l.style.setProperty('justify-content','space-between','important');l.style.setProperty('gap','10px','important');l.style.setProperty('width','100%','important');l.style.setProperty('box-sizing','border-box','important');l.style.setProperty('color','#fff','important');var c=l.querySelector('input[type="checkbox"]');if(c){c.style.setProperty('order','2','important');c.style.setProperty('margin-left','auto','important');c.style.setProperty('width','20px','important');c.style.setProperty('height','20px','important');c.style.setProperty('flex','0 0 20px','important');}});if(lista.dataset.gruposRecolhivel==='1'){if(lista._atualizarBarra)lista._atualizarBarra();return;}if(!lista.parentElement)return;lista.dataset.gruposRecolhivel='1';lista.dataset.aberto='0';var btn=document.createElement('button');btn.type='button';btn.style.cssText='display:flex!important;align-items:center!important;justify-content:space-between!important;width:100%!important;max-width:100%!important;box-sizing:border-box!important;background:#0b0b12!important;color:#fff!important;border:1px solid rgba(255,255,255,.18)!important;border-radius:14px!important;padding:14px!important;font-size:16px!important;text-align:left!important;cursor:pointer!important;margin:8px 0!important';function atualizar(){var sel=lista.querySelectorAll('input[type="checkbox"]:checked').length;btn.textContent='Selecionar grupos ('+sel+' selecionado'+(sel===1?'':'s')+') '+(lista.dataset.aberto==='1'?'▴':'▾');btn.setAttribute('aria-expanded',lista.dataset.aberto==='1'?'true':'false');}lista._atualizarBarra=atualizar;btn.addEventListener('click',function(){lista.dataset.aberto=lista.dataset.aberto==='1'?'0':'1';lista.style.setProperty('display',lista.dataset.aberto==='1'?'block':'none','important');atualizar();});lista.addEventListener('change',atualizar);lista.parentElement.insertBefore(btn,lista);lista.style.setProperty('display','none','important');atualizar();});}setInterval(ajustar,700);ajustar();})();

(function(){function largura(){var tablet=window.innerWidth>=641&&window.innerWidth<=1366;document.querySelectorAll('.grupos-multipla-escolha-toggle,.mw-lista,#whatsappAutoDestinoGrupos,.grupos-caixa-preta').forEach(function(el){el.style.setProperty('max-width',tablet?'420px':'100%','important');if(el.classList.contains('grupos-multipla-escolha-toggle'))el.style.setProperty('width',tablet?'min(100%,420px)':'100%','important');});}window.addEventListener('resize',largura);setInterval(largura,700);largura();})();

(function(){var tentativas=0;function resgatar(){document.querySelectorAll('#meu-whatsapp,#meu-whatsapp-lotes').forEach(function(sec){if(!sec||sec.querySelector('#wa-reconectar-resgate'))return;var t=sec.textContent||'';if(!/erro|carregando|desconectado/i.test(t))return;var b=document.createElement('button');b.id='wa-reconectar-resgate';b.type='button';b.textContent='Reconectar meu WhatsApp (QR)';b.style.cssText='display:block;margin:12px 0;padding:12px 18px;border-radius:12px;background:#111;color:#fff;border:1px solid #333;font-weight:700;cursor:pointer';b.onclick=function(){b.disabled=false;b.textContent='Conectando... aguarde o QR';fetch('/api/meu-whatsapp/aceite',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({aceita:true})}).catch(function(){}).then(function(){return fetch('/api/meu-whatsapp/conectar',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});}).then(function(){setTimeout(function(){void(0);},2500);}).catch(function(){b.disabled=false;b.textContent='Reconectar meu WhatsApp (QR)';});};sec.appendChild(b);});var erro=document.body&&/erro ao carregar|carregando status/i.test(document.body.textContent||'');if(erro&&tentativas<24){tentativas++;fetch('/api/meu-whatsapp',{headers:{Accept:'application/json'}}).then(function(r){if(r.ok)void(0);}).catch(function(){});}}setInterval(resgatar,3000);resgatar();})();

(function(){function pintar(d){document.querySelectorAll('#meu-whatsapp,#meu-whatsapp-lotes').forEach(function(sec){var box=sec.querySelector('#wa-qr-direto');if(!box){box=document.createElement('div');box.id='wa-qr-direto';box.style.cssText='margin:12px 0;color:#fff';sec.appendChild(box);}var txt=d.conectado?'Conectado'+(d.numero?' ('+d.numero+')':'')+' - '+(d.grupos?d.grupos.length:0)+' grupos':(d.qr?'Aguardando leitura do QR - escaneie agora':'Desconectado - toque em Reconectar meu WhatsApp (QR)');box.innerHTML='<p style="font-weight:700">Status: '+txt+'</p>'+(d.qr&&!d.conectado?'<img alt="QR code WhatsApp" src="'+d.qr+'" style="width:min(280px,100%);height:auto;background:#fff;padding:8px;border-radius:12px">':'');var st=sec.querySelector('#wa-status');if(st&&/carregando|erro/i.test(st.textContent||''))st.textContent=txt;});}function buscar(){fetch('/api/meu-whatsapp',{headers:{Accept:'application/json'},cache:'no-store'}).then(function(r){return r.json();}).then(pintar).catch(function(){});}setInterval(buscar,3000);buscar();})();

(function(){function pintar(d){var sec=document.getElementById('whatsappAutoBox');if(!sec)return;sec.style.setProperty('display','block','important');sec.style.setProperty('visibility','visible','important');sec.style.setProperty('opacity','1','important');var box=sec.querySelector('#wa-auto-qr-direto');if(!box){box=document.createElement('div');box.id='wa-auto-qr-direto';box.style.cssText='margin:12px 0;color:#fff;display:block;visibility:visible;opacity:1';sec.appendChild(box);}var qr=d.qr||d.qrCode||d.qrDataUrl||d.qrcode||'';var estado=d.estado||d.status||'';var conectado=d.conectado||estado==='conectado';var txt=conectado?'Conectado':(qr||/aguardando_qr/i.test(estado)?'Aguardando leitura do QR - escaneie agora':'Desconectado - toque em Conectar pelo QR');box.innerHTML='<p style="font-weight:700">Status Lotes: '+txt+'</p>'+(qr&&!conectado?'<img alt="QR code WhatsApp Lotes" src="'+qr+'" style="width:min(280px,100%);height:auto;background:#fff;padding:8px;border-radius:12px;display:block">':'');}function buscar(){fetch('/api/whatsapp-auto/status',{headers:{Accept:'application/json'},cache:'no-store'}).then(function(r){return r.json();}).then(pintar).catch(function(){});}setInterval(buscar,3000);buscar();})();

(function(){setInterval(function(){document.querySelectorAll('#wa-reconectar-resgate').forEach(function(b){if(/conectando/i.test(b.textContent||'')){b.disabled=false;b.textContent='Reconectar meu WhatsApp (QR)';}});},4000);})();
