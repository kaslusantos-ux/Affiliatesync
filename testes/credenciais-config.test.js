const test=require("node:test");const assert=require("node:assert");const fs=require("fs");
test("credenciais dentro Configuracoes status amigavel",()=>{const js=fs.readFileSync("public/js/app/configuracoes.js","utf8");assert.match(js,/Integrações/);assert.match(js,/não cadastrada/);assert.doesNotMatch(js,/mlCookieMascarado.*value/);assert.match(js,/Credenciais salvas com segurança/);});
test("garimpo marketplaces do prototipo",()=>{const js=fs.readFileSync("public/js/app/operacao.js","utf8");assert.match(js,/Mercado Livre/);assert.match(js,/Amazon/);assert.match(js,/Buscar pela loja/);});
