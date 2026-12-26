'use strict';
// OS-001C saneamento: comportamento no motor central, sem travas legadas.

const test=require('node:test');const assert=require('node:assert/strict');const fs=require('fs');const path=require('path');
const src=fs.readFileSync(path.join(__dirname,'..','whatsappAuto.js'),'utf8');
test('nenhuma trava reembrulha sendMessage',()=>{
 assert.doesNotMatch(src,/sock\.sendMessage\s*=|__dePr29Instalado|__semDePr31Instalado|__semDePr35Instalado|setInterval\([^)]*sendMessage/);
 assert.match(src,/await sock\.sendMessage\(destinos\[iDestino\], payload\)/);});
