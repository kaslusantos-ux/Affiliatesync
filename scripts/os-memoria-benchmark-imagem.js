'use strict';
/* Benchmark imagem em processo independente: modo antes|depois.
   4 downloads simultaneos x 5 ciclos de imagem 3MB (simulado). */
const { lerBufferCompletoLimitado, TETO_IMAGEM } = require('../respostaLimitada');
const MB = 1048576, modo = process.argv[2];
function resp(bytes){ let e=0; return { headers:{get:(h)=>h==='content-length'?String(bytes):null}, body:{ getReader:()=>({
  read: async()=>{ if(e>=bytes) return {done:true}; const n=Math.min(65536,bytes-e); e+=n;
    return {done:false,value:new Uint8Array(n).fill(0x11)}; },
  cancel:async()=>{}, releaseLock:()=>{} }) },
  arrayBuffer: async()=> new ArrayBuffer(bytes) }; }
(async()=>{ const base=process.memoryUsage(); let pico=base;
  for(let c=0;c<5;c++){ if(global.gc)global.gc(); await Promise.all([0,1,2,3].map(async()=>{
    if(modo==='antes'){ const b=Buffer.from(await resp(3*MB).arrayBuffer()); if(b.length>8e6) throw 0; }
    else { const b=await lerBufferCompletoLimitado(resp(3*MB), TETO_IMAGEM); if(b!==null) throw new Error('deveria descartar'); }
  })); const m=process.memoryUsage();
    pico={rss:Math.max(pico.rss,m.rss),heapUsed:Math.max(pico.heapUsed,m.heapUsed),external:Math.max(pico.external,m.external)}; }
  console.log(modo, JSON.stringify({rssPicoMB:+(pico.rss/MB).toFixed(1),heapPicoMB:+(pico.heapUsed/MB).toFixed(1),externaPicoMB:+(pico.external/MB).toFixed(1)}));
})();
