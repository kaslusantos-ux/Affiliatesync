"use strict";

// A SUPABASE_URL pode ser copiada da tela da API ja com o sufixo
// "/rest/v1" (com ou sem barra final) ou sem sufixo nenhum.
// O codigo sempre acrescenta "/rest/v1/<tabela>", entao a base
// precisa ficar sem esse sufixo; com ele duplicado o PostgREST
// responde HTTP 404 PGRST125 (Invalid path).
function normalizarUrlSupabase(valor) {
    let url = String(valor || "").trim();
    for (;;) {
        const limpa = url.replace(/\/+$/, "").replace(/\/rest\/v1$/i, "");
        if (limpa === url) return url;
        url = limpa;
    }
}

module.exports = { normalizarUrlSupabase };
