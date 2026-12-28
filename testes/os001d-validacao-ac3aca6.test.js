'use strict';
const test=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');const vm=require('node:vm');
const ml=require('../mercadolivreApi');const envio=require('../envioSeguro');
test('413 round-trip: oferta divergente so por carimbo/chaves ainda compacta 62',()=>{
 const codigo=fs.readFileSync(path.join(__dirname,'..','public/js/fila-usuario.js'),'utf8');
 const sb={console,setTimeout,clearTimeout,setInterval:()=>0,document:{hidden:false},fetch:async()=>({ok:true,status:200,json:async()=>({usuario:'u',fila:[],atualizadoEm:'x'})})};sb.window=sb;vm.createContext(sb);vm.runInContext(codigo,sb);
 const fila=Array.from({length:62},(_,i)=>{const p={id:i,titulo:'Produto '+i+' '.repeat(20),mensagemAprovada:'msg '+i,precoSnapshot:{precoCentavos:100+i},dados:'x'.repeat(3000),_usuario:'lucas-barbara',usuario:'lucas-barbara'};
  const oferta=JSON.parse(JSON.stringify(p));delete oferta._usuario;oferta.usuario='lucas-barbara';
  return {p,oferta,titulo:p.titulo,msg:p.mensagemAprovada,mensagem:p.mensagemAprovada,precoSnapshot:p.precoSnapshot,mensagemAprovada:p.mensagemAprovada};});
 const corpo=JSON.stringify({fila:sb.FilaUsuario.compactarFilaTransporte(fila)});
 assert.ok(Buffer.byteLength(corpo)<512*1024,Buffer.byteLength(corpo));
 assert.ok(JSON.parse(corpo).fila.every(i=>!('oferta' in i)));
 const html=fs.readFileSync(path.join(__dirname,'..','public/index.html'),'utf8');
 assert.match(html,/fila-usuario\.js\?v=os001d-integral-30/);
});
test('Shopee resolver canonical vence estruturado recomendado',async()=>{
 const html='<link rel="canonical" href="https://shopee.com.br/produto-i.111.222">'+
  '<script>{"shopid":999,"itemid":888}</script>';
 const r=await envio.resolverLinkMarketplace('https://s.shopee.com.br/abc',{
  fetchFn:async()=>({status:200,headers:{get:()=>null},text:async()=>html})});
 assert.equal(r.shopId,'111');assert.equal(r.itemId,'222');
});
test('ML keyword short-only prova por redirect item exato',async()=>{
 ml.__limparCacheMlParaTeste();
 const registro={arquivo:'/tmp/os001d-kw-'+Date.now()+'.json'};
 const fetchFn=async(url,init)=>{
  url=String(url);
  if(url.includes('/hub/search'))return{ok:true,status:200,headers:{get:()=>null},json:async()=>({polycard_client_model:{polycards:[{title:{text:'Garrafa Termica Exemplo'},current_price:{value:50},permalink:'https://www.mercadolivre.com.br/p/MLB11111111?pdp_filters=item_id:MLB22222222',pictures:[{url:'https://http2.mlstatic.com/x.jpg'}]}]}})};
  if(url.includes('createLink'))return{ok:true,status:200,headers:{get:()=>null},json:async()=>({urls:[{short_url:'https://meli.la/abc123'}]})};
  if(url.includes('meli.la'))return{status:302,headers:{get:(h)=>h==='location'?'https://www.mercadolivre.com.br/p/MLB11111111?pdp_filters=item_id:MLB22222222':null},text:async()=>'',url};
  return{ok:true,status:200,headers:{get:()=>null},json:async()=>({}),text:async()=>'',url};
 };
 const r=await ml.buscarHubAfiliadosMl('garrafa',5,{etiqueta:'tag-babi',cookie:'ssid=x; _csrf=y',usuario:'lucas-barbara',registroOpcoes:registro},fetchFn);
 const p=(r.produtos||r)[0];
 assert.equal(p.titularidadeComprovada,true,JSON.stringify(p));
});
