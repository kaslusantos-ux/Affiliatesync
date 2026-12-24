'use strict';
/* Trava: preview aprovado homologacao 23/12/2026. Ver PREVIEW_APROVADO_HOMOLOGACAO.md */
const fs=require('fs');
const path=require('path');
const assert=require('assert');
const raiz=path.join(__dirname,'..');
const whatsapp=fs.readFileSync(path.join(raiz,'whatsappAuto.js'),'utf8');
const ml=fs.readFileSync(path.join(raiz,'mercadolivreApi.js'),'utf8');
const doc=fs.readFileSync(path.join(raiz,'PREVIEW_APROVADO_HOMOLOGACAO.md'),'utf8');
for(const marcador of ['getUrlInfo','uploadImage:s.waUploadToServer','facebookexternalhit','Toque para abrir','previewType:0','matched-text','canonical-url','montarUrlPreview','[de-por-v18]','precoAntigo']){
assert(whatsapp.includes(marcador),'whatsappAuto.js sem marcador aprovado: '+marcador);
}
for(const marcador of ['precoAntigo','~De ']){
assert(ml.includes(marcador),'mercadolivreApi.js sem marcador De/Por: '+marcador);
}
assert(!ml.includes('Por apenas'),'mercadolivreApi.js voltou a usar Por apenas');
assert(doc.includes('AffiliateSync_TESTE'),'doc da trava sem grupo de teste');
console.log('preview aprovado homologacao: trava ok');
