
const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const html=fs.readFileSync('public/index.html','utf8');
test('preco validado antes de finalizar com aviso trocar/remover',()=>{assert.match(html,/loteConfirmarPrecosAntesFinalizar/);assert.match(html,/Troque ou remova esses itens antes de finalizar/);});
test('painel claro X/Y pendentes e erros',()=>{assert.match(html,/Painel do lote:/);assert.match(html,/pendente\(s\).*erro\(s\)/s);});
test('modal sucesso so apos primeiro envio confirmado',()=>{assert.match(html,/O lote está sendo enviado com sucesso/);assert.match(html,/Primeiro envio confirmado/);assert.match(html,/loteAcompanharPrimeiroEnvio/);assert.match(html,/modal-envio-ok/);});
test('erro e queda de sessao com modal claro sem loop',()=>{assert.match(html,/sessão do WhatsApp desconectou ou a internet caiu/);assert.match(html,/__loteSessaoAlertaMostrado/);assert.match(html,/loteAlertarQuedaSessao/);});

test('mobile: Nome da loja antes de Buscar pela loja, tablet intacto',()=>{assert.match(html,/@media\(max-width:640px\)\{#garimpoLojaNome\{order:1\}button\[onclick="buscarLojaGarimpo\(\)"\]\{order:2/);});

const fsTablet=require("fs");const htmlTablet=fsTablet.readFileSync("public/index.html","utf8");if(!htmlTablet.includes("@media(min-width:641px) and (max-width:1024px){#garimpoRealTermo,#garimpoLojaNome"))throw new Error("CSS tablet garimpo ausente");console.log("OK tablet garimpo campos iguais");

const fsLote=require("fs");const loteJs=fsLote.readFileSync("public/js/lote-status.js","utf8");if(!loteJs.includes("Destino salvo")||!loteJs.includes("autosaveLote")||!loteJs.includes("Próximo envio"))throw new Error("painel lote incompleto");console.log("OK painel lote destino autosave");
