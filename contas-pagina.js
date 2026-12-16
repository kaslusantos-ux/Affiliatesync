"use strict";

function escaparHtml(valor) {
  return String(valor == null ? "" : valor)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function cartaoConta(conta) {
  const nome = escaparHtml(conta.nome);
  const login = escaparHtml(conta.login);
  const papel = conta.admin ? "Admin" : "Operador";
  const acesso = conta.primeiroAcessoPendente
    ? "Primeiro acesso pendente"
    : "Senha definida";
  return `<article class="cartao" data-login="${login}" data-nome="${nome}">` +
    `<div class="info"><h2>${nome}</h2>` +
    `<p class="login">@${login}</p>` +
    `<p class="meta"><span class="selo">${papel}</span> ${acesso}</p></div>` +
    `<div class="acoes">` +
    `<button type="button" class="gerar">Gerar convite</button>` +
    `<button type="button" class="copiar" disabled>Copiar código</button></div>` +
    `<div class="codigo" hidden><span>Código de convite</span><code></code></div>` +
    `<p class="status" role="status" aria-live="polite"></p></article>`;
}

function paginaContas(lista) {
  const cartoes = (lista || []).map(cartaoConta).join("");
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Contas do painel — AffiliateSync</title><style>
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;background:#0b1026;color:#e2e8f0}
main{max-width:880px;margin:0 auto;padding:28px 18px 48px}
header{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-start;justify-content:space-between;margin-bottom:8px}
h1{font-size:28px;margin:0}.sub{color:#94a3b8;line-height:1.5;margin:8px 0 22px;max-width:640px}
.voltar{color:#38bdf8;text-decoration:none;font-weight:600;padding-top:8px}
.grade{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:14px}
.cartao{background:#1e293b;border:1px solid #334155;border-radius:16px;padding:18px}
.cartao h2{font-size:18px;margin:0 0 4px}.login{color:#38bdf8;margin:0 0 10px;font-weight:600}
.meta{color:#94a3b8;margin:0 0 16px;font-size:14px}
.selo{display:inline-block;background:#0f172a;border:1px solid #475569;color:#e2e8f0;border-radius:999px;padding:2px 10px;margin-right:6px;font-size:12px;font-weight:700}
.acoes{display:flex;gap:10px;flex-wrap:wrap}
button{border:0;border-radius:10px;padding:11px 16px;font:inherit;font-weight:700;cursor:pointer}
.gerar{background:#38bdf8;color:#082f49}.gerar:hover{background:#7dd3fc}
.copiar{background:transparent;color:#38bdf8;border:1px solid #38bdf8}
.copiar:disabled{color:#64748b;border-color:#475569;cursor:not-allowed}
button:disabled{opacity:.65;cursor:wait}
.codigo{margin-top:16px;background:#0f172a;border:1px dashed #475569;border-radius:12px;padding:12px 14px}
.codigo span{display:block;color:#94a3b8;font-size:12px;text-transform:uppercase;letter-spacing:.08em;margin-bottom:4px}
.codigo code{font-size:24px;font-weight:800;letter-spacing:.14em;color:#f8fafc}
.status{min-height:20px;color:#94a3b8;font-size:14px;margin:12px 0 0}
.status.erro{color:#fca5a5}.status.ok{color:#86efac}
@media(max-width:560px){main{padding:20px 14px 40px}.acoes button{flex:1}}
</style></head><body><main>
<header><h1>Contas do painel</h1><a class="voltar" href="/">← Voltar ao painel</a></header>
<p class="sub">Gere o convite de cada pessoa e copie o código para enviar a ela. O código vale por 7 dias, aparece só nesta tela e gerar um novo invalida o anterior.</p>
<section class="grade">${cartoes}</section>
<script>
document.querySelectorAll(".cartao").forEach(function (cartao) {
  var login = cartao.dataset.login;
  var nome = cartao.dataset.nome;
  var botaoGerar = cartao.querySelector(".gerar");
  var botaoCopiar = cartao.querySelector(".copiar");
  var caixa = cartao.querySelector(".codigo");
  var codigoEl = caixa.querySelector("code");
  var status = cartao.querySelector(".status");
  function mostrar(texto, tipo) {
    status.textContent = texto;
    status.className = "status" + (tipo ? " " + tipo : "");
  }
  botaoGerar.addEventListener("click", async function () {
    var jaTem = !caixa.hidden;
    var pergunta = jaTem
      ? "Gerar um novo convite para " + nome + "? O código anterior deixa de valer."
      : "Gerar convite para " + nome + "?";
    if (!window.confirm(pergunta)) return;
    botaoGerar.disabled = true;
    mostrar("Gerando convite…");
    try {
      var resposta = await fetch("/api/contas/convite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ usuario: login })
      });
      var dados = await resposta.json().catch(function () { return {}; });
      if (!resposta.ok || !dados.codigoConvite) {
        throw new Error(dados.erro || "Não foi possível gerar o convite.");
      }
      codigoEl.textContent = dados.codigoConvite;
      caixa.hidden = false;
      botaoCopiar.disabled = false;
      botaoGerar.textContent = "Gerar novo convite";
      mostrar("Convite gerado. Vale por " + (dados.validadeDias || 7) + " dias.", "ok");
    } catch (erro) {
      mostrar(erro.message || "Não foi possível gerar o convite.", "erro");
    } finally {
      botaoGerar.disabled = false;
    }
  });
  botaoCopiar.addEventListener("click", async function () {
    var codigo = codigoEl.textContent.trim();
    if (!codigo) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(codigo);
      } else {
        var area = document.createElement("textarea");
        area.value = codigo;
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        document.execCommand("copy");
        area.remove();
      }
      botaoCopiar.textContent = "Copiado!";
      mostrar("Código copiado.", "ok");
      setTimeout(function () { botaoCopiar.textContent = "Copiar código"; }, 2000);
    } catch (erro) {
      mostrar("Não foi possível copiar. Selecione o código e copie manualmente.", "erro");
    }
  });
});
</script></main></body></html>`;
}

module.exports = { paginaContas };
