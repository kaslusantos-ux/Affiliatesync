const test=require('node:test');const assert=require('node:assert/strict');const ml=require('../mercadolivreApi');
test('preco pagina exata meta',()=>{assert.equal(ml.__precoHtmlMlParaTeste('<meta property="product:price:amount" content="475.90">'),475.9)});
test('preco pagina exata ui-pdp sem original',()=>{const h='<div class="ui-pdp-price"><s><span class="andes-money-amount__fraction">599</span></s><span class="andes-money-amount__fraction">439</span><span class="andes-money-amount__cents">90</span></div>';assert.equal(ml.__precoHtmlMlParaTeste(h),439.9)});
test('sem preco retorna zero',()=>{assert.equal(ml.__precoHtmlMlParaTeste('<html>sem preco</html>'),0)});
