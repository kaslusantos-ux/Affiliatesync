const fs=require('fs'),assert=require('assert');
const js=fs.readFileSync('public/js/app/operacao.js','utf8');
const inicio=js.indexOf('function extrairLinkCompartilhado');
const fim=js.indexOf('async function produtoPorLink',inicio);
assert(inicio>=0 && fim>inicio,'funcao extrairLinkCompartilhado nao encontrada');
eval(js.slice(inicio,fim));
assert(extrairLinkCompartilhado('Confira Kit por R$29,90. https://br.shp.ee/KhEKRCTt').includes('br.shp.ee/KhEKRCTt'));
assert(extrairLinkCompartilhado('https://br.shp.ee/x1N2Hkam').includes('br.shp.ee/x1N2Hkam'));
console.log('testes compartilhamento OK');
