'use strict';
const test=require('node:test'); const assert=require('node:assert/strict');
const fs=require('node:fs'); const path=require('node:path');
const motor=require('../precoMotor'); const ml=require('../mercadolivreApi');
const fila=require('../filaUsuario'); const envio=require('../envioSeguro');
const raiz=path.join(__dirname,'..'); const ler=f=>fs.readFileSync(path.join(raiz,f),'utf8');

test('snapshot preserva item+catalogo e comparacao aceita par equivalente',()=>{
 const snap=motor.normalizarOferta({titulo:'Produto Exato',marketplace:'mercadolivre',itemId:'MLB3855497273',catalogoId:'MLB15458887',preco:100,linkAfiliado:'https://meli.la/x'});
 assert.equal(snap.anuncioId,'MLB3855497273'); assert.equal(snap.catalogoId,'MLB15458887');
 const atual=motor.normalizarOferta({titulo:'Produto Exato',marketplace:'mercadolivre',itemId:'MLB15458887',catalogoId:'MLB15458887',preco:100,linkAfiliado:'https://meli.la/x'});
 assert.equal(motor.compararAprovado(snap,atual).ok,true);
 const semelhante=motor.normalizarOferta({titulo:'Outro',marketplace:'mercadolivre',itemId:'MLB9999999999',preco:100,linkAfiliado:'https://meli.la/x'});
 assert.equal(motor.compararAprovado(snap,semelhante).ok,false);
});

test('Hub catalogo+titulo equivalente ignora MLB aninhado divergente',()=>{
 const c=ml.__candidatoHubTituloMlParaTeste([{id:'MLB15458887',titulo:'Fone Bluetooth Modelo X Pro',preco:100,urlOriginal:'https://www.mercadolivre.com.br/p/MLB15458887',recomendados:[{id:'MLB9999999999'}]}],{itemId:'MLB3855497273',catalogoId:'MLB15458887'},'Fone Bluetooth Modelo X');
 assert.equal(c.itemId,'MLB3855497273'); assert.equal(c.catalogoId,'MLB15458887');
 const div=ml.__candidatoHubTituloMlParaTeste([{id:'MLB9999999999',titulo:'Fone Bluetooth Modelo X Pro',preco:100,urlOriginal:'https://produto.mercadolivre.com.br/MLB-9999999999'}],{itemId:'MLB3855497273',catalogoId:'MLB15458887'},'Fone Bluetooth Modelo X');
 assert.equal(div,null);
});

test('legado aprovado divergente marca revisao sem Pix/truncar/titulo curto',async()=>{
 const snap=motor.normalizarOferta({titulo:'Motorola Edge 60 Fusion',marketplace:'mercadolivre',itemId:'MLB1234567890',preco:1799,condicaoPagamento:{tipo:'pix',fonte:'pagina-ml'},linkAfiliado:'https://meli.la/edge'});
 const item={selecionada:true,precoSnapshot:snap,p:{titulo:'Motorola Edge 60 Fusion 5G 256GB 8GB Ram Camera Sony',marketplace:'mercadolivre',itemId:'MLB1234567890',precoCentavos:179910,condicaoPagamento:null,precoSnapshot:snap,dadosComerciais:{precoCentavos:179910,condicaoPagamento:null,rotuloPreco:'Por R$ 1.799,10'}}};
 const [s]=await fila.sanearAprovacoes([item],'lucas-barbara');
 assert.equal(s.exigeNovaAprovacao,true);
 assert.equal(s.p.precoCentavos,179910); assert.equal(s.p.condicaoPagamento,null);
 assert.ok(s.p.titulo.includes('256GB')); assert.ok(!/Pix/.test(s.p.rotuloPreco));
});

test('Shopee universal-link, deep scheme e estruturado resolvem identidade',async()=>{
 const resp=(status,loc,html='')=>({status,ok:status<300,headers:{get:n=>n.toLowerCase()==='location'?loc:null},text:async()=>html});
 let r=await envio.resolverLinkMarketplace('https://s.shopee.com.br/4LDXy5I5u5',{fetchFn:async url=>url.includes('s.shopee')?resp(302,'https://shopee.com.br/universal-link/product/123/456'):resp(200,null)});
 assert.deepEqual([r.shopId,r.itemId],['123','456']);
 r=await envio.resolverLinkMarketplace('https://s.shopee.com.br/4LDXy5I5u5',{fetchFn:async url=>url.includes('s.shopee')?resp(302,'https://shopee.com.br/verify?next='+encodeURIComponent('shopee://product?shopid=789&itemid=1011')):resp(200,null)});
 assert.deepEqual([r.shopId,r.itemId],['789','1011']);
 r=await envio.resolverLinkMarketplace('https://s.shopee.com.br/4LDXy5I5u5',{fetchFn:async()=>resp(200,null,'{"shopid":111,"itemid":222}')});
 assert.deepEqual([r.shopId,r.itemId],['111','222']);
});

test('reconfirmacao Hub exato e UI contratos',()=>{
 const wa=ler('whatsappAuto.js');
 assert.ok(wa.includes('reconfirmarHubExato'));
 assert.ok(wa.includes('hub-ml-reconfirmacao'));
 const css=ler('public/css/prototipo.css');
 assert.ok(css.includes('.price,.queue-card .price{white-space:nowrap}'));
 assert.ok(css.includes('.tabs{overflow-x:visible}'));
 assert.ok(ler('public/index.html').includes('os001d-integral-29'));
});

test('links exatos: verificacao go, registro par, Shopee deep/next', async () => {
  const ml = require('../mercadolivreApi');
  const destino = 'https://www.mercadolivre.com.br/gz/account-verification?go=' +
    encodeURIComponent('/p/MLB15458887?pdp_filters=item_id:MLB3855497273');
  const info = await ml.__redirectSeguroMlParaTeste('https://meli.la/23SSafv', {},
    async () => ({ status: 302, headers: { get: () => destino } }));
  assert.equal(info.catalogoId, 'MLB15458887');
  assert.equal(info.itemId, 'MLB3855497273');

  const registro = require('../registroOperacional');
  const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ro-links-'));
  const op = { arquivo: path.join(tmp, 'r.json'), env: {} };
  await registro.salvarLink({ link: 'https://meli.la/2KyBSeH', usuario: 'lucas-barbara',
    marketplace: 'mercadolivre', itemId: 'MLB29736240' }, op);
  const mesclado = await registro.salvarLink({ link: 'https://meli.la/2KyBSeH',
    usuario: 'lucas-barbara', marketplace: 'mercadolivre',
    itemId: 'MLB5523722395', catalogoId: 'MLB29736240' }, op);
  assert.ok(mesclado);
  await assert.rejects(registro.salvarLink({ link: 'https://meli.la/2KyBSeH',
    usuario: 'lucas-barbara', marketplace: 'mercadolivre',
    itemId: 'MLB9999999999', catalogoId: 'MLB88888888' }, op));

  const envio = require('../envioSeguro');
  const deep = await envio.resolverLinkMarketplace('https://s.shopee.com.br/4LDXy5I5u5', {
    fetchFn: async () => ({ status: 302, headers: {
      get: () => 'shopee://product?shopid=111&itemid=222' } }) });
  assert.deepEqual([deep.shopId, deep.itemId], ['111', '222']);
  const next = await envio.resolverLinkMarketplace('https://s.shopee.com.br/4LDXy5I5u5', {
    fetchFn: async () => ({ status: 200, headers: { get: () => null },
      text: async () => '<form><input name="next" value="' +
        encodeURIComponent('https://shopee.com.br/product/333/444') + '"></form>' }) });
  assert.deepEqual([next.shopId, next.itemId], ['333', '444']);
});

// RO 18bd8d6: CI revalidacao.
