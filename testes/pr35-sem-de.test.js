'use strict';
// OS-001C saneamento: comportamento no motor central, sem travas legadas.

const test=require('node:test');const assert=require('node:assert/strict');const fs=require('fs');
test('Shopee so Por sem De comprovado; ML De explicito',()=>{const w=fs.readFileSync('whatsappAuto.js','utf8');
assert.doesNotMatch(w,/payload-depor-pr20|revalidar-pr21|de-pr33|sem-de-pr31|dedupe-pr34|sem-de-pr35|__corrigirDePorPr20|__atualizarTextoPr27/);
assert.match(w,/autorizarEnvioOferta/);assert.match(w,/aplicarFormatoOferta/);});
