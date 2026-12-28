
// Relevancia do Garimpo: produto principal primeiro, marca respeitada e

// acessorios fora quando a busca e pelo aparelho (ex.: microondas, TV).

function normalizar(v){return String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/micro-ondas/g,'microondas').replace(/[^a-z0-9]+/g,' ').trim();}
function tokens(v){var n=normalizar(v);return n?n.split(' '):[];}

function contemFrase(textoNorm,frase){return (' '+textoNorm+' ').indexOf(' '+frase+' ')>=0;}

function indiceFrase(tokensTexto,frase){var f=frase.split(' ');for(var i=0;i+f.length<=tokensTexto.length;i++){var ok=true;for(var j=0;j<f.length;j++){if(tokensTexto[i+j]!==f[j]){ok=false;break;}}if(ok)return i;}return -1;}
var PRODUTOS={microondas:['microondas','micro ondas'],tv:['smart tv','televisao','televisor','tv'],geladeira:['geladeira','refrigerador'],fogao:['fogao'],lavadora:['maquina de lavar','lavadora','lava e seca'],secadora:['secadora'],freezer:['freezer'],forno:['forno eletrico','forno'],cooktop:['cooktop'],aspirador:['aspirador de po','aspirador robo','aspirador'],liquidificador:['liquidificador'],batedeira:['batedeira'],cafeteira:['cafeteira'],celular:['celular','smartphone','iphone'],notebook:['notebook','laptop'],tablet:['tablet'],monitor:['monitor'],impressora:['impressora'],console:['console','videogame','playstation','xbox'],ventilador:['ventilador'],climatizador:['climatizador'],aquecedor:['aquecedor'],umidificador:['umidificador'],bicicleta:['bicicleta','bike'],esteira:['esteira'],smartwatch:['smartwatch','relogio inteligente'],'ar condicionado':['ar condicionado'],'air fryer':['air fryer','fritadeira sem oleo','fritadeira'],'caixa de som':['caixa de som','soundbar'],fone:['fone de ouvido','fone','earbud','headphone','headset'],'panela eletrica':['panela eletrica','panela de pressao eletrica']};
var MARCAS=['lg','samsung','philco','electrolux','brastemp','consul','panasonic','mondial','britania','cadence','midea','tcl','aoc','philips','sony','xiaomi','apple','motorola','positivo','lenovo','dell','hp','asus','acer','walita','oster','arno','black decker','multilaser','positivo','semp','toshiba','hisense','jbl','logitech','aiwa','amazon','echo','nintendo','microsoft'];
var ACESSORIOS=['controle remoto','controle','cabo','suporte','capa','case','pelicula','carregador','fonte','adaptador','tampa','prato','bandeja','filtro','peca','pecas','placa','botao','antena','conversor','protetor','adesivo','organizador','limpador','desengordurante','bolsa','mochila','pote','marmita','recipiente','kit','conjunto','cera','saco','forma','assadeira','pururuca','alimento','utensilio','utensilios','rack','painel','box','tv box','movel','estante','membrana','magnetron','teclado','display','mica','motor','resistencia','fusivel','sensor','dobradica','fechadura'];
var ATRIBUTOS=['inox','preto','preta','branco','branca','cinza','prata','smart','led','oled','qled','uhd','4k','8k','full','hd','litros','litro','polegadas','polegada','volts','volt','bivolt','digital','automatico','automatica','portatil','grande','pequeno','novo','nova','original','promocao','oferta','barato','com','sem','para','de','da','do','e','em','polegadas'];
function analisarBusca(termo){var norm=normalizar(termo);var toks=tokens(termo);var produto=null;var sinonimos=[];Object.keys(PRODUTOS).forEach(function(chave){PRODUTOS[chave].forEach(function(sin){if(contemFrase(norm,sin)&&(!produto||sin.length>sinonimos[0].length)){produto=chave;sinonimos=PRODUTOS[chave].slice().sort(function(a,b){return b.length-a.length;});}});});var marcas=MARCAS.filter(function(m){return contemFrase(norm,m);});var produtoTokens=produto?tokens(sinonimos[0]):[];var marcaTokens=[];marcas.forEach(function(m){tokens(m).forEach(function(t){marcaTokens.push(t);});});var obrigatorios=[];if(produto){toks.forEach(function(t){if(produtoTokens.indexOf(t)>=0)return;if(sinonimos.some(function(s){return tokens(s).indexOf(t)>=0;}))return;if(marcaTokens.indexOf(t)>=0)return;if(ATRIBUTOS.indexOf(t)>=0)return;if(/^[0-9]+$/.test(t))return;if(t.length<2)return;if(obrigatorios.indexOf(t)<0)obrigatorios.push(t);});}
var idxProduto=produto?Math.min.apply(null,sinonimos.map(function(s){var i=indiceFrase(toks,s);return i<0?999:i;})):999;var idxAcessorio=999;ACESSORIOS.forEach(function(a){var i=indiceFrase(toks,a);if(i>=0&&i<idxAcessorio)idxAcessorio=i;});var acessorioPedido=idxAcessorio<999&&(!produto||idxAcessorio<idxProduto);var bruto=String(termo||'').toLowerCase();var codigos=[];var reCodigo=/[a-z]{1,}[0-9]+[a-z0-9]*|[0-9]+[a-z]+/g;var mc;while((mc=reCodigo.exec(bruto))){codigos.push(mc[0].replace(/[^a-z0-9]/g,''));}var cadeia=bruto.match(/[a-z]{2,}(?:-[a-z0-9]{1,}){2,}/);if(cadeia&&/[0-9]/.test(cadeia[0]))codigos.push(cadeia[0].replace(/[^a-z0-9]/g,''));return{termo:String(termo||''),norm:norm,tokens:toks,produto:produto,sinonimos:sinonimos,marcas:marcas,obrigatorios:obrigatorios,acessorioPedido:acessorioPedido,codigosModelo:codigos};}
function tituloProduto(p){return String((p&&(p.productName||p.titulo||p.title||p.nome||p.name))||'');}
function pontuarProduto(p,busca){var titulo=tituloProduto(p);var tNorm=normalizar(titulo);var tToks=tokens(titulo);var categoria=normalizar(p&&(p.categoria||p.category||p.categoryName));var loja=normalizar(p&&(p.shopName||p.loja||p.seller));var tudo=tNorm+' '+categoria+' '+loja;var score=0;
if(busca.codigosModelo&&busca.codigosModelo.length){var compacto=tNorm.replace(/[^a-z0-9]/g,'');if(!busca.codigosModelo.some(function(c){return c&&compacto.indexOf(c)>=0;}))return -Infinity;score+=90;}
if(busca.marcas.length){if(!busca.marcas.some(function(m){return contemFrase(tudo,m);}))return -Infinity;score+=45;}
if(busca.produto){var idxProduto=999;busca.sinonimos.forEach(function(s){var i=indiceFrase(tToks,s);if(i>=0&&i<idxProduto)idxProduto=i;});var naCategoria=busca.sinonimos.some(function(s){return contemFrase(categoria,s);});if(idxProduto===999&&!naCategoria)return -Infinity;if(idxProduto>2&&!naCategoria)return -Infinity;if(idxProduto===0)score+=70;else if(idxProduto<=2)score+=55;else if(idxProduto<=5)score+=40;else if(idxProduto<999)score+=25;if(naCategoria)score+=20;
for(var oi=0;oi<busca.obrigatorios.length;oi++){if(!contemFrase(tudo,busca.obrigatorios[oi]))return -Infinity;score+=12;}
if(!busca.acessorioPedido){var idxAcessorio=999;ACESSORIOS.forEach(function(a){var i=indiceFrase(tToks,a);if(i>=0&&i<idxAcessorio)idxAcessorio=i;});if(idxAcessorio<999&&(idxAcessorio<idxProduto||idxAcessorio<=2))return -Infinity;if(idxAcessorio<999)score-=25;}}
if(!busca.produto&&!(busca.codigosModelo&&busca.codigosModelo.length)){
var significativos=busca.tokens.filter(function(t){return t.length>2&&ATRIBUTOS.indexOf(t)<0;});
if(significativos.length){var presentes=significativos.filter(function(t){return contemFrase(tudo,t);}).length;
var minimo=significativos.length>=3?Math.max(2,Math.ceil(significativos.length/2)):Math.ceil(significativos.length/2);if(!presentes||presentes<minimo)return -Infinity;score+=presentes*15;}}
if(busca.norm&&contemFrase(tNorm,busca.norm))score+=80;busca.tokens.forEach(function(t){if(t.length>2&&contemFrase(tNorm,t))score+=6;});var vendas=Number(p&&(p.sales||p.vendas||p.sold))||0;score+=Math.min(20,Math.log10(vendas+1)*5);var nota=Number(p&&(p.ratingStar||p.nota||p.rating))||0;score+=nota*2;var comissao=Number(p&&(p.commissionRate||p.comissao))||0;score+=Math.min(10,comissao*20);return score;}
function filtrarERanquear(produtos,termo,limite){var busca=analisarBusca(termo);var max=Number(limite)>0?Number(limite):20;var itens=(produtos||[]).map(function(p,i){return{p:p,score:pontuarProduto(p,busca),ordem:i};}).filter(function(x){return isFinite(x.score);});if(!itens.length)return busca.tokens.length?[]:(produtos||[]).slice(0,max);itens.sort(function(a,b){return b.score-a.score||a.ordem-b.ordem;});
var vistos={};var porLoja={};var resultado=[];var resto=[];itens.forEach(function(x){var chave=normalizar(tituloProduto(x.p)).slice(0,70);if(vistos[chave])return;vistos[chave]=true;var loja=normalizar(x.p&&(x.p.shopName||x.p.loja||x.p.seller))||'sem-loja';porLoja[loja]=(porLoja[loja]||0)+1;if(porLoja[loja]<=3)resultado.push(x.p);else resto.push(x.p);});return resultado.concat(resto).slice(0,max);}
function keywordsProgressivas(termo){
  // Progressiva preservando o fim distintivo (marca/loja, ex.: Luxor
  // Comercial): cortar so a cabeca descartava a marca e a busca
  // generica trazia outro produto/faixa. Encurta pelo meio.
  var toks=tokens(termo).filter(function(t){return t.length>1&&['de','da','do','das','dos','e','em','para','com','sem'].indexOf(t)<0;});
  var sig=toks.filter(function(t){return ATRIBUTOS.indexOf(t)<0;});
  var base=sig.length>=2?sig:toks;var out=[];
  function add(arr){var k=arr.join(' ').trim();if(k&&out.indexOf(k)<0)out.push(k);}
  add(toks);add(base);
  if(base.length>=5)add(base.slice(0,2).concat(base.slice(-2)));
  if(base.length>=4){
    var sufixoGenerico=['comercial','loja','oficial','store','shop','brasil','importados','distribuidora'];
    var distintivo=sufixoGenerico.indexOf(base[base.length-1])>=0
      ? base[base.length-2] : base[base.length-1];
    add(base.slice(0,2).concat([distintivo]));
  }
  if(base.length===3)add([base[0],base[2]]);
  return out.slice(0,4);
}
module.exports={normalizar:normalizar,analisarBusca:analisarBusca,pontuarProduto:pontuarProduto,filtrarERanquear:filtrarERanquear,keywordsProgressivas:keywordsProgressivas};
