(function () {
  function api(url, metodo, corpo) { return fetch(url, { method: metodo || "GET", headers: { "Content-Type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined }).then((r) => r.json()); }
  function montar() {
    document.querySelectorAll("#credenciais-links button").forEach((b) => { b.style.setProperty("width", "auto", "important"); b.style.borderRadius = "999px"; b.style.padding = "12px 20px"; b.style.margin = "6px 8px 6px 0"; });
    const titulo = Array.from(document.querySelectorAll("h1,h2")).find((e) => e.getClientRects().length && e.textContent.indexOf("Configura") >= 0);
    const existente = document.getElementById("meu-whatsapp");
    if (!titulo) { if (existente) existente.remove(); return; }
    if (existente && existente.getClientRects().length) return;
    if (existente) existente.remove();
    const sec = document.createElement("section"); sec.id = "meu-whatsapp"; sec.className = "card";
    sec.innerHTML = "<h2>Meu WhatsApp</h2><p>WhatsApp automatico nao oficial: risco de bloqueio do numero. Conecte somente o seu numero, com seu aceite explicito. Sessao cifrada e isolada por usuario; destino somente seus grupos; comissao das suas credenciais. Prova em teste antes de qualquer envio oficial.</p><label><input type=checkbox id=wa-aceite> Eu aceito o risco e autorizo conectar meu WhatsApp neste ambiente</label><div><button id=wa-conectar>Conectar meu WhatsApp</button><button id=wa-grupos>Atualizar meus grupos</button></div><div id=wa-status></div><div id=wa-qr></div><label>Grupo destino<select id=wa-grupo></select></label><div><button id=wa-teste>Enviar prova em teste</button></div>";
    titulo.parentNode.insertBefore(sec, titulo.nextSibling);
    sec.querySelectorAll("button").forEach((b) => { b.style.setProperty("width", "auto", "important"); b.style.borderRadius = "999px"; b.style.padding = "12px 20px"; b.style.margin = "6px 8px 6px 0"; });
    const status = sec.querySelector("#wa-status"), qr = sec.querySelector("#wa-qr"), grupo = sec.querySelector("#wa-grupo"), aceite = sec.querySelector("#wa-aceite");
    function mostrar(r) { status.textContent = (r.conectado ? "Conectado. " : "Nao conectado. ") + (r.aceiteRisco ? "Aceite registrado. " : "Sem aceite. ") + (r.testeOk ? "Prova em teste ok." : "Prova em teste pendente."); aceite.checked = !!r.aceiteRisco; qr.innerHTML = r.qr ? "<img alt=QR WhatsApp style=max-width:260px src=" + r.qr + ">" : ""; grupo.innerHTML = (r.grupos || []).map((g) => "<option value=" + g.id + ">" + g.nome + "</option>").join(""); }
    function carregar() { api("/api/meu-whatsapp").then(mostrar).catch(() => {}); }
    sec.querySelector("#wa-conectar").onclick = async () => { if (!aceite.checked) { status.textContent = "Marque o aceite explicito antes de conectar."; return; } await api("/api/meu-whatsapp/aceite", "POST", { aceite: true }); const r = await api("/api/meu-whatsapp/conectar", "POST", {}); status.textContent = r.erro || "Gerando QR... escaneie com seu WhatsApp."; setTimeout(carregar, 3000); };
    sec.querySelector("#wa-grupos").onclick = () => api("/api/meu-whatsapp/grupos").then(() => carregar());
    sec.querySelector("#wa-teste").onclick = async () => { const r = await api("/api/meu-whatsapp/teste", "POST", { jid: grupo.value }); status.textContent = r.erro || "Prova em teste enviada ao seu grupo."; carregar(); };
    carregar();
  }
  setInterval(montar, 1000); montar();
})();
