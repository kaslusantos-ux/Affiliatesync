"use strict";
// Prova da etapa 2, sem mostrar segredo:
// 1) node scripts/provar-supabase-historico.js
// 2) reiniciar o servidor/processo
// 3) node scripts/provar-supabase-historico.js conferir <marcador>
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

// Lê só SUPABASE_* do .env local, se existir, sem imprimir valores.
try {
  const texto = fs.readFileSync(path.join(__dirname, "..", ".env"), "utf8");
  for (const linha of texto.split(/\r?\n/)) {
    const m = linha.match(/^\s*(SUPABASE_[A-Z_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
} catch {}

const historico = require("../supabaseHistorico");

async function main() {
  if (!historico.status().configurado) {
    console.error("Supabase ainda não configurado no servidor: faltam SUPABASE_URL e/ou SUPABASE_SERVICE_ROLE_KEY.");
    process.exitCode = 2;
    return;
  }
  const [comando, marcadorArg] = process.argv.slice(2);
  if (comando === "conferir") {
    if (!marcadorArg) { console.error("Informe o marcador: conferir <marcador>"); process.exitCode = 2; return; }
    const r = await historico.buscarPorMarcador(marcadorArg);
    const achados = Array.isArray(r.dados) ? r.dados : [];
    console.log("marcador:", marcadorArg);
    console.log("encontrados no Supabase:", achados.length);
    if (achados[0]) console.log("criado_em:", achados[0].criado_em);
    process.exitCode = achados.length ? 0 : 1;
    return;
  }
  const marcador = "etapa2-" + Date.now() + "-" + crypto.randomBytes(3).toString("hex");
  const r = await historico.registrar({ tipo: "prova_reinicio", status: "gravado", detalhe: { marcador, origem: "etapa2" } });
  console.log("gravado no Supabase:", Boolean(r.ok));
  console.log("marcador:", marcador);
  console.log("Agora reinicie o servidor e rode: node scripts/provar-supabase-historico.js conferir " + marcador);
}

main().catch((e) => { console.error("Falhou:", e.message); process.exitCode = 1; });
