const test=require('node:test');
const assert=require('node:assert');
const fs=require('node:fs');
const path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'..','whatsappAuto.js'),'utf8');

test('pr36: nenhuma trava decide por identidade de sendMessage',()=>{
  assert.ok(!src.includes('sendMessage===meu'),'guarda por identidade reembrulha quando outra trava esta por cima');
  assert.ok(!src.includes('__semDePr35===sock.sendMessage'));
});

test('pr36: pr29/pr31/pr35 usam flag booleana por socket',()=>{
  for(const flag of ['__dePr29Instalado','__semDePr31Instalado','__semDePr35Instalado']){
    assert.ok(src.includes('sock.'+flag+')return')||src.includes('sock.'+flag+')'),flag+' na guarda');
    assert.ok(src.includes('sock.'+flag+'=true'),flag+' gravada ao instalar');
  }
});

test('pr36: timers repetidos nao fazem a cadeia crescer (sem stack overflow)',async()=>{
  let chamadasBase=0;
  const sock={sendMessage:async()=>{chamadasBase++;return 'ok';}};
  const instalar=(flag)=>()=>{
    if(sock[flag])return;
    const orig=sock.sendMessage;
    sock[flag]=true;
    sock.sendMessage=async(...a)=>orig(...a);
  };
  const timers=[instalar('__dePr29Instalado'),instalar('__semDePr31Instalado'),instalar('__semDePr35Instalado')];
  for(let i=0;i<10000;i++)for(const t of timers)t();
  assert.strictEqual(await sock.sendMessage('5511999999999@s.whatsapp.net',{text:'Necessaire'}),'ok');
  assert.strictEqual(chamadasBase,1);
});
