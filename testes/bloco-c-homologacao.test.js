const test=require('node:test');const assert=require('node:assert');const fs=require('fs');const js=fs.readFileSync('public/js/bloco-c.js','utf8');const html=fs.readFileSync('public/index.html','utf8');
test('Bloco C Lotes toggle alinhado e painel removido',()=>{assert.ok(html.includes('bloco-c.js'));assert.ok(js.includes('waAutoEnabled')&&js.includes('align-items:center')&&js.includes('gap:8px'));assert.ok(js.includes('.fila-auto{display:none!important}'));});
test('Bloco C Configuracoes botoes uniformes',()=>{assert.ok(js.includes('bloco-c-acao')&&js.includes('min-height:40px')&&js.includes('bloco-c-acoes')&&js.includes('Salvar credenciais'));});
test('Bloco C Garimpo tablet topo',()=>{assert.ok(js.includes('max-width:1024px')&&js.includes('busca-topo-btn')&&js.includes('btnNotificacoes')&&js.includes('white-space:nowrap'));});
test('Bloco C Dashboard sem espaco vazio',()=>{assert.ok(js.includes('blocoCDashboard')&&js.includes("p==='dashboard'")&&js.includes("sb.style.display='none'"));});
test('Bloco C Garimpo celular sem Buscar topo',()=>{assert.ok(js.includes('blocoCGarimpoCelular')&&js.includes('innerWidth<=640')&&js.includes('Criar fila')&&js.includes("style.gap='8px'"));});
test('Bloco C Ofertas sem Buscar topo',()=>{assert.ok(js.includes('blocoCOfertas')&&js.includes("p==='ofertas'"));});
test('Bloco C Gerador conferido sem espaco',()=>{assert.ok(js.includes('blocoCGerador')&&js.includes('Gerador de Links'));});
