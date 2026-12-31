'use strict';
// Garimpo Mercado Livre / Amazon (Shopee tem rota propria).
// Regras OS-001D: host ML validado por allowlist exata ANTES de ler
// etiqueta/cookie; link colado nao e titularidade propria (quem
// regenera/registra e o caminho do item exato); De/Pix/percentual
// somente com fonte estruturada do mesmo anuncio (motor central).
const garimpoRelevancia = require('./garimpoRelevancia');
const ambienteHomologacao = require('./ambienteHomologacao');
const cred = require('./credenciaisUsuario');
const ml = require('./mercadolivreApi');
const envioSeguro = require('./envioSeguro');
const formato = require('./ofertaFormato');
const motor = require('./precoMotor');

function usuarioId(usuario) {
  if (usuario && typeof usuario === 'object') {
    return usuario.id || usuario.usuario || usuario.email || null;
  }
  return usuario || null;
}

function pareceUrl(termo) {
  return /^https?:\/\//i.test(String(termo || '').trim()) ||
    /meli\.la|mercadolivre\.com/i.test(String(termo || ''));
}

// URL de link ML valida somente com host exato da allowlist.
// Retorna a URL normalizada, '' (URL invalida) ou null (palavra-chave).
function urlLinkMlValida(termo) {
  const bruto = String(termo || '').trim();
  if (!pareceUrl(bruto)) return null;
  let url;
  try { url = new URL(/^https?:\/\//i.test(bruto) ? bruto : 'https://' + bruto); }
  catch (e) { return ''; }
  if (url.protocol !== 'https:') return '';
  return envioSeguro.urlMlAutorizada(url.toString()) ? url.toString() : '';
}

function aplicarFaixa(p) {
  if (!p || typeof p !== 'object') return p;
  const cent = (v) => { const c = motor.parseCentavos(v); return c == null ? 0 : c / 100; };
  const mn = cent(p.priceMin ?? p.precoMin ?? p.price_min ?? p.preco_minimo);
  const mx = cent(p.priceMax ?? p.precoMax ?? p.price_max ?? p.preco_maximo);
  if (mn > 0 && mx > mn && !(p.variacaoId || p.modelId) &&
      !(p.fonteDe && Number(p.precoOriginal) > mn)) {
    // [faixa-pr30] sem De: faixa sem variacao comprovada = A partir de.
    // Com De estruturado comprovado (Shopee Luxor), preco unico manda.
    p.faixaPreco = true;
    p.tipoPreco = 'a_partir_de';
    p.preco = mn;
    p.price = mn;
    p.precoOriginal = null;
    p.precoAntigo = null;
    p.originalPrice = null;
  }
  return p;
}

function limparTituloProduto(titulo) {
  return String(titulo || '')
    .replace(/\s*[-–—|]\s*R\$\s*[\d.]+(?:,\d{2})?\s*$/i, '')
    .replace(/\s+R\$\s*[\d.]+(?:,\d{2})?\s*$/i, '').trim();
}
function norm(p, plat) {
  p = p || {};
  const nome = limparTituloProduto(p.nome || p.titulo || p.productName || p.title || '');
  // Contrato monetario unico: campos do marketplace sao reais
  // (numero, texto pt-BR ou objeto {fraction,cents}/{amount}/{value});
  // converter uma vez pelo motor e expor reais derivados dos centavos.
  const precoCentavosNorm = motor.parseCentavos(
    p.preco != null ? p.preco : (p.price != null ? p.price : p.priceMin));
  const preco = precoCentavosNorm != null ? precoCentavosNorm / 100 : 0;
  // Campo *Centavos e sempre centavos (329900 = R$ 3.299,00);
  // campo sem sufixo e reais/texto pt-BR/objeto do marketplace.
  const originalCentavosExplicito =
    Number.isInteger(p.precoOriginalCentavos) && p.precoOriginalCentavos > 0
      ? p.precoOriginalCentavos
      : (Number.isInteger(p.precoAntigoCentavos) && p.precoAntigoCentavos > 0
        ? p.precoAntigoCentavos : null);
  const originalCentavosNorm = originalCentavosExplicito != null
    ? originalCentavosExplicito
    : motor.parseCentavos(
      p.precoOriginal != null ? p.precoOriginal
        : p.precoAntigo != null ? p.precoAntigo
        : p.original_price != null ? p.original_price : p.precoDe);
  let original = originalCentavosNorm != null ? originalCentavosNorm / 100 : 0;
  // Shopee (RO-001): priceDiscountRate e o desconto oficial do mesmo
  // anuncio; campos originais estruturados (priceBeforeDiscount e
  // variantes) sao o De. priceMax>priceMin com desconto conferindo
  // e sem faixa original separada e De da variacao mais barata, nao
  // faixa (Bolsa Luxor 22,99/75,00/69%). Sem prova, nada e deduzido:
  // preco unico sem De ganha Por+% oficial; faixa real mantem
  // "A partir de"; sem desconto, sem De e sem %.
  let shopeeDe = null, shopeePct = null, shopeeFaixaReal = null;
  if (plat === 'shopee') {
    const centShopee = (v) => motor.parseCentavos(v);
    const minC = centShopee(p.priceMin ?? p.precoMin);
    const maxC = centShopee(p.priceMax ?? p.precoMax);
    const precoC = precoCentavosNorm;
    const taxaBruta = Number(p.priceDiscountRate != null ? p.priceDiscountRate
      : (p.percentualOff != null ? p.percentualOff : 0));
    const taxa = taxaBruta > 0 && taxaBruta <= 1 ? taxaBruta * 100 : taxaBruta;
    if (taxa > 0 && taxa < 100) shopeePct = Math.floor(taxa);
    const origCampos = [p.priceBeforeDiscount, p.originalPrice,
      p.priceOriginal, p.precoOriginal, p.precoAntigo]
      .map(centShopee).find((v) => v != null && precoC != null && v > precoC);
    const minAntes = centShopee(p.priceMinBeforeDiscount);
    const maxAntes = centShopee(p.priceMaxBeforeDiscount);
    const temFaixaOriginal = minAntes != null || maxAntes != null;
    if (origCampos != null) shopeeDe = origCampos / 100;
    else if (minAntes != null && maxAntes != null && minAntes === maxAntes &&
        precoC != null && minAntes > precoC) shopeeDe = minAntes / 100;
    else if (minC != null && maxC != null && maxC > minC && !temFaixaOriginal &&
        shopeePct != null &&
        Math.floor(((maxC - minC) * 100) / maxC) === shopeePct &&
        (precoC == null || precoC === minC) && p.itemId && p.shopId) {
      shopeeDe = maxC / 100;
    }
    if (shopeeDe != null) {
      original = shopeeDe;
      shopeeFaixaReal = false;
    } else if (minC != null && maxC != null && maxC > minC) {
      shopeeFaixaReal = true;
    } else {
      shopeeFaixaReal = false;
    }
    if (shopeeDe != null && shopeePct == null && precoC != null) {
      shopeePct = Math.floor(((shopeeDe * 100 - precoC) * 100) / (shopeeDe * 100));
    }
  }
  // Link de afiliado comprovado manda; na Shopee offerLink e o
  // link da conta e productLink e apenas a pagina do anuncio.
  let link = plat === 'shopee'
    ? (p.offerLink || p.linkAfiliado || p.link || p.productLink || p.url || '')
    : (p.linkAfiliado || p.link || p.productLink || p.offerLink ||
       p.url || p.permalink || p.urlOriginal || '');
  if (plat === 'mercadolivre' && link) {
    // Hub pode devolver caminho relativo ou http em host ML exato:
    // normalizar sem aceitar dominio arbitrario.
    try {
      const u = new URL(link, 'https://www.mercadolivre.com.br');
      if ((u.protocol === 'http:' || u.protocol === 'https:') &&
          !u.username && !u.password) {
        u.protocol = 'https:';
        if (envioSeguro.urlMlAutorizada(u.toString())) link = u.toString();
      }
    } catch (e) { /* mantem original para bloqueio verdadeiro */ }
  }
  const imagem = p.imagem || p.imageUrl || p.foto || p.thumbnail || '';
  const r = {
    id: p.id || p.itemId || link || nome,
    productName: nome,
    nome,
    titulo: nome,
    price: preco,
    preco,
    // De afirmado com fonte, mesmo menor que o Por, chega ao motor
    // para bloquear visivel (unidade inconsistente); sem fonte ou
    // igual ao Por, nao e desconto e nao e exibido.
    precoOriginal: original > 0 && original !== preco &&
      (original > preco || p.fonteDe || p.precoOriginalFonte)
      ? original : null,
    precoAntigo: original > 0 && original !== preco &&
      (original > preco || p.fonteDe || p.precoOriginalFonte)
      ? original : null,
    fonteDe: p.fonteDe || p.precoOriginalFonte ||
      (plat === 'shopee' && shopeeDe != null && p.itemId && p.shopId
        ? 'shopee-api-item-exato' : null) ||
      (plat === 'mercadolivre' && /^MLB\d{6,}$/i.test(String(p.itemId || '')) &&
        original > preco ? 'hub-ml-item-exato' : null),
    deVariacaoId: p.deVariacaoId || null,
    // Percentual so com fonte/semantica comprovada; nunca da taxa crua.
    priceDiscountRate: plat === 'shopee' && shopeePct != null ? shopeePct
      : ((p.percentualOff && p.fontePercentual) ? Number(p.percentualOff) : 0),
    percentualOff: plat === 'shopee' && shopeePct != null ? shopeePct
      : (p.percentualOff != null ? Number(p.percentualOff) : null),
    percentualComprovado: (plat === 'shopee' && shopeePct != null) ||
      (p.percentualComprovado === true && Boolean(p.fontePercentual)),
    fontePercentual: p.fontePercentual ||
      (plat === 'shopee' && shopeePct != null ? 'shopee-api' : null),
    percentualOficial: plat === 'shopee' ? shopeePct : null,
    diagnosticoPrecoShopee: plat === 'shopee' ? {
      priceCentavos: motor.parseCentavos(p.price),
      priceMinCentavos: motor.parseCentavos(p.priceMin ?? p.precoMin),
      priceMaxCentavos: motor.parseCentavos(p.priceMax ?? p.precoMax),
      priceDiscountRate: p.priceDiscountRate != null ? Number(p.priceDiscountRate) : null,
      temCampoOriginal: Boolean(p.priceBeforeDiscount || p.originalPrice || p.priceMinBeforeDiscount || p.priceMaxBeforeDiscount),
      classificacao: shopeeDe != null ? 'de_comprovado_ou_desconto_confere'
        : (shopeeFaixaReal ? 'faixa_sem_de' : (shopeePct != null ? 'por_com_percentual_oficial' : 'por_sem_desconto')),
      percentualOficial: shopeePct,
      percentualExibido: shopeeFaixaReal ? null : shopeePct
    } : null,
    productLink: p.productLink || p.permalink || p.urlOriginal || link,
    offerLink: p.offerLink || null,
    urlOriginal: p.urlOriginal || p.permalink || p.productLink || null,
    catalogoId: p.catalogoId || null,
    titularidadeComprovada: p.titularidadeComprovada === true ? true
      : (p.titularidadeComprovada === false ? false : null),
    motivoTitularidade: p.motivoTitularidade || null,
    diagnosticoTitularidade: Array.isArray(p.diagnosticoTitularidade) ? p.diagnosticoTitularidade.slice(0, 12) : null,
    diagnosticoTitularidadeDetalhe: p.diagnosticoTitularidadeDetalhe || null,
    condicaoIndeterminada: p.condicaoIndeterminada === true,
    enriquecimentoErro: p.enriquecimentoErro || null,
    enriquecidoEm: p.enriquecidoEm || null,
    fontePreco: p.fontePreco || p.fonte || null,
    // Proveniencia nasce na leitura estruturada do garimpo (servidor),
    // nunca carimbada depois no saneamento (fabricaria prova p/ legado).
    consultadoEm: p.consultadoEm || p.precoConsultadoEm || p.capturadoEm ||
      ((p.fontePreco || p.fonte) ? new Date().toISOString() : null),
    erroLink: p.erroLink || null,
    link,
    linkAfiliado: link,
    imageUrl: imagem,
    imagem,
    foto: imagem,
    comissao: Number(p.comissao || p.comissaoPercentual || 0),
    comissaoPercentual: Number(p.comissaoPercentual || p.comissao || 0),
    commissionRate: p.commissionRate != null ? Number(p.commissionRate) : null,
    itemId: p.itemId || (/^MLB\d{6,}$/i.test(String(p.id || '')) ? String(p.id).toUpperCase() : null),
    shopId: p.shopId != null ? p.shopId : null,
    shopName: p.shopName || p.loja || null,
    vendedor: p.vendedor || p.seller || null,
    variacaoId: p.variacaoId || null,
    modelId: p.modelId || null,
    priceMin: plat === 'shopee' && shopeeFaixaReal === false && preco > 0 ? preco
      : (motor.parseCentavos(p.priceMin ?? p.precoMin) != null ? motor.parseCentavos(p.priceMin ?? p.precoMin) / 100 : null),
    priceMax: plat === 'shopee' && shopeeFaixaReal === false && preco > 0 ? preco
      : (motor.parseCentavos(p.priceMax ?? p.precoMax) != null ? motor.parseCentavos(p.priceMax ?? p.precoMax) / 100 : null),
    priceBeforeDiscount: p.priceBeforeDiscount != null ? p.priceBeforeDiscount : null,
    priceMinBeforeDiscount: p.priceMinBeforeDiscount != null ? p.priceMinBeforeDiscount : null,
    priceMaxBeforeDiscount: p.priceMaxBeforeDiscount != null ? p.priceMaxBeforeDiscount : null,
    condicaoPagamento: p.condicaoPagamento || null,
    precoAlternativo: p.precoAlternativo != null && motor.parseCentavos(p.precoAlternativo) != null ? motor.parseCentavos(p.precoAlternativo) / 100 : null,
    parcelas: p.parcelas || null,
    cupom: p.cupom || null,
    cupomInfo: p.cupomInfo || null,
    vendas: Number(p.vendas || p.sales || 0),
    avaliacao: p.avaliacao != null ? Number(p.avaliacao) : (p.ratingStar != null ? Number(p.ratingStar) : null),
    marketplace: plat,
    plataforma: plat,
    mensagemPreview: '',
    mensagemPronta: ''
  };
  if (plat === 'mercadolivre' && r.catalogoId &&
      String(r.itemId || '').toUpperCase() === String(r.catalogoId).toUpperCase()) {
    const fonteIds = [p.urlOriginal, p.permalink, p.url, p.link, link]
      .filter(Boolean).join(' ');
    let decodificado = fonteIds;
    try { decodificado = decodeURIComponent(fonteIds); } catch (e) {}
    const mItem = decodificado.match(/pdp_filters=[^&#\s]*item_id[:=](MLB\d{6,})/i) ||
      decodificado.match(/[?&#]wid=(MLB\d{6,})/i) ||
      decodificado.match(/[?&#]item_id=(MLB\d{6,})/i);
    if (mItem && mItem[1].toUpperCase() !== String(r.catalogoId).toUpperCase()) {
      r.itemId = mItem[1].toUpperCase();
      if (String(r.id || '').toUpperCase() === String(r.catalogoId).toUpperCase()) r.id = r.itemId;
    }
  }
  aplicarFaixa(r);
  if (r.priceMin != null && r.priceMax != null && r.priceMin > r.priceMax) {
    r.preco = 0; r.price = 0; r.faixaPreco = false; r.tipoPreco = 'por';
  }
  // CTO simplificacao: titulo/preco/link sao obrigatorios; foto e
  // metricas comerciais (score/avaliacao/vendas/comissao/desconto/
  // frete/popularidade) sao informativas e nao bloqueiam.
  const motivos = [];
  if (!r.titulo) motivos.push('sem título');
  if (!(r.preco > 0)) motivos.push('sem preço comprovado');
  if (!r.linkAfiliado) motivos.push('sem link');
  if (plat === 'mercadolivre' && r.linkAfiliado &&
      !envioSeguro.urlMlAutorizada(r.linkAfiliado)) {
    motivos.push('link fora do Mercado Livre');
  } else if (plat === 'mercadolivre' && r.linkAfiliado &&
      !/^https:\/\/meli\.la\//i.test(r.linkAfiliado) &&
      r.titularidadeComprovada !== true) {
    // Pagina longa do anuncio nao prova comissao da conta. O
    // createLink precisa regenerar; sem isso, bloqueio verdadeiro
    // (nao e dominio fora do ML).
    motivos.push('link de afiliado da conta não gerado');
  }
  if (plat === 'mercadolivre' && p.titularidadeComprovada === false) {
    motivos.push(p.motivoTitularidade ||
      'titularidade do link não comprovada nesta conta; gere o link pelo garimpo da sua conta');
  }
  r.selecionavel = motivos.length === 0;
  r.motivoBloqueio = motivos.length ? ('Não selecionável: ' + motivos.join(', ') + '.') : null;
  if (r.preco > 0 && r.titulo) {
    try {
      const oferta = Object.assign({}, r, { marketplace: plat });
      formato.aplicarFormatoOferta(oferta);
      if (oferta.precoSnapshot) {
        // Sem link ainda nao ha mensagem aprovavel, mas preco/De do
        // card ja nascem do snapshot (bloqueio de link visivel).
        if (r.linkAfiliado && oferta.mensagemProposta) {
          r.mensagemPronta = oferta.mensagemProposta;
          r.mensagemPreview = oferta.mensagemProposta;
          r.msg = oferta.mensagemProposta;
          r.mensagemProposta = oferta.mensagemProposta;
        }
        r.precoSnapshot = oferta.precoSnapshot;
        const snap = oferta.precoSnapshot || {};
        // Contrato HTTP explicito: *Centavos = centavos do snapshot;
        // reais derivados do snapshot, nunca do campo cru divergente.
        r.precoCentavos = snap.precoCentavos;
        r.precoOriginalCentavos = snap.precoOriginalCentavos;
        if (snap.precoCentavos != null) {
          r.preco = snap.precoCentavos / 100;
          r.price = r.preco;
        }
        r.precoOriginal = snap.precoOriginalCentavos != null
          ? snap.precoOriginalCentavos / 100 : null;
        r.precoAntigo = r.precoOriginal;
        const rotulos = motor.rotulosSnapshot(snap);
        r.rotuloPreco = rotulos.rotuloPreco;
        r.rotuloDe = rotulos.rotuloDe;
        r.rotuloAlternativo = rotulos.rotuloAlternativo;
        // Condicao exibida = condicao do snapshot aprovado (fonte
        // estruturada preservada), nunca campo cru divergente.
        r.condicaoPagamento = snap.condicaoPagamento || null;
        r.precoAlternativo = snap.precoAlternativoCentavos != null
          ? snap.precoAlternativoCentavos / 100 : null;
        r.parcelas = snap.condicaoPagamento && snap.condicaoPagamento.parcelas
          ? { quantidade: snap.condicaoPagamento.parcelas.quantidade,
              valor: snap.condicaoPagamento.parcelas.valorCentavos / 100,
              valorCentavos: snap.condicaoPagamento.parcelas.valorCentavos,
              semJuros: snap.condicaoPagamento.parcelas.semJuros === true }
          : null;
        r.percentualOff = snap.percentualOff;
        r.priceDiscountRate = snap.percentualOff || 0;
        r.erroPreco = snap.erroPreco || null;
        r.dadosComerciais = {
          precoCentavos: snap.precoCentavos,
          precoOriginalCentavos: snap.precoOriginalCentavos,
          percentualOff: snap.percentualOff,
          tipoPreco: snap.tipoPreco,
          faixaCentavos: snap.faixaCentavos || null,
          precoAlternativoCentavos: snap.precoAlternativoCentavos || null,
          condicaoPagamento: snap.condicaoPagamento || null,
          erroPreco: snap.erroPreco || null,
          condicaoIndeterminada: r.condicaoIndeterminada === true,
          enriquecimentoErro: r.enriquecimentoErro || null,
          titularidadeComprovada: r.titularidadeComprovada,
          motivoTitularidade: r.motivoTitularidade || null,
          rotuloPreco: r.rotuloPreco, rotuloDe: r.rotuloDe,
          rotuloAlternativo: r.rotuloAlternativo,
          mensagem: r.mensagemPronta
        };
        if (snap.erroPreco) {
          // Bloqueio NUNCA oculto: card/fila mostram o mesmo motivo
          // que a aprovacao vai recusar, sem previa aprovavel falsa.
          const motivoErro = snap.erroPreco === 'de_menor_que_por'
            ? 'De menor que o Por (unidade/fonte inconsistente); faça nova leitura do anúncio'
            : 'preço condicionado sem condição comprovada na página do anúncio; ' +
              'confirme Pix/parcelas na leitura do anúncio antes de aprovar';
          if (!r.motivoBloqueio || !r.motivoBloqueio.includes(motivoErro)) {
            r.motivoBloqueio = 'Não selecionável: ' + motivoErro + '.' +
              (r.motivoBloqueio ? ' ' + r.motivoBloqueio : '');
          }
          r.selecionavel = false;
        }
        r.tipoPreco = snap.tipoPreco || r.tipoPreco;
        r.percentualOrigem = snap.percentualOrigem || null;
      }
    } catch (e) { /* sem mensagem fabricada */ }
  }
  return r;
}

async function buscarAmazon(termo, tag, fetchFn) {
  if (!tag) throw new Error('Cole a tag da Amazon em Minhas credenciais para garimpar na Amazon.');
  const f = fetchFn || fetch;
  const r = await f('https://www.amazon.com.br/s?k=' + encodeURIComponent(termo),
    { headers: { 'User-Agent': 'Mozilla/5.0', 'Accept-Language': 'pt-BR' } });
  const html = await require('./respostaLimitada').lerTextoLimitado(r, 1024 * 1024);
  const blocos = html.split('data-asin=').slice(1);
  const out = [];
  for (const b of blocos) {
    const asin = (b.match(/^"([A-Z0-9]{10})"/) || [])[1];
    if (!asin) continue;
    const nome = ((b.match(/<span class="a-size-base-plus[^>]*>([^<]+)<\//) ||
      b.match(/<span class="a-size-medium[^>]*>([^<]+)<\//) || [])[1] || '').trim();
    if (!nome) continue;
    const precoTxt = (b.match(/a-price-whole[^>]*>([0-9.]+)</) || [])[1];
    const cent = (b.match(/a-price-fraction[^>]*>([0-9]{2})</) || [])[1] || '00';
    const preco = precoTxt ? Number(precoTxt.replace(/\./g, '') + '.' + cent) : 0;
    const img = (b.match(/<img[^>]+src="([^"]+)"/) || [])[1] || '';
    out.push(norm({
      nome, preco, imagem: img, itemId: asin,
      link: 'https://www.amazon.com.br/dp/' + asin + '?tag=' + encodeURIComponent(tag)
    }, 'amazon'));
    if (out.length >= 20) break;
  }
  return out;
}

async function buscar(plataforma, termo, usuario, deps) {
  deps = deps || {};
  const uid = usuarioId(usuario);
  const credenciais = deps.credenciais || deps.cred || cred;
  const obter = async (campo) => {
    if (credenciais.obterAsync) return credenciais.obterAsync(uid, campo);
    return credenciais.obter(uid, campo);
  };
  termo = String(termo || '').trim();
  if (plataforma === 'mercadolivre') {
    const urlLink = urlLinkMlValida(termo);
    if (urlLink === '') {
      // Host falso/fora da allowlist: nao le etiqueta nem cookie.
      const erro = new Error('Link fora do Mercado Livre: confira o endereço colado.');
      erro.codigo = 'link_ml_host_nao_autorizado';
      throw erro;
    }
    const etiqueta = await obter('mlEtiqueta');
    const cookie = await obter('mlCookie');
    if (!etiqueta || !cookie) {
      throw new Error('Cole etiqueta e cookie do Mercado Livre em Minhas credenciais para garimpar no Mercado Livre.');
    }
    if (urlLink) {
      const fn = deps.produtoPorLinkMl || ml.produtoPorLinkMl;
      const r = await fn(urlLink, { etiqueta, cookie, usuario: uid, oauthUsuario: uid });
      return ((r && r.produtos) || []).map((p) => norm(p, 'mercadolivre'));
    }
    const fn = deps.buscarMl || ml.buscarProdutosMercadoLivre;
    const lista = await fn(termo, 20, { etiqueta, cookie, usuario: uid, oauthUsuario: uid });
    const normalizados = (lista || []).map((p) => norm(p, 'mercadolivre'));
    return garimpoRelevancia.filtrarERanquear(normalizados, termo, 20);
  }
  if (plataforma === 'amazon') {
    const tag = await obter('amazonTag');
    return garimpoRelevancia.filtrarERanquear(
      await buscarAmazon(termo, tag, deps.fetchFn), termo, 20);
  }
  throw new Error('Plataforma invalida.');
}

function registrarRotas(app, opcoes) {
  opcoes = opcoes || {};
  app.post('/api/garimpo-plataforma', async (req, res) => {
    if (opcoes.sessaoValida && !opcoes.sessaoValida(req)) {
      return res.status(401).json({ erro: 'Nao autenticado' });
    }
    const u = opcoes.usuarioDaSessao ? opcoes.usuarioDaSessao(req) : null;
    const uid = u && (u.id || u.usuario || u.email);
    if (!uid) return res.status(401).json({ erro: 'Nao autenticado' });
    const b = req.body || {};
    const termo = String(b.termo || '').trim();
    if (!termo) return res.status(400).json({ erro: 'Informe a palavra-chave.' });
    try {
      const produtos = await buscar(String(b.plataforma || ''), termo, uid);
      res.json({ produtos });
    } catch (e) {
      const c = ambienteHomologacao.classificarErroMarketplace(String(b.plataforma || ''), e);
      res.status(c.httpStatus).json({ ok: false, codigo: c.codigo, erro: c.mensagem + ((c.codigoOriginal||e.fontesMl) ? ' Código: '+String(c.codigoOriginal||c.codigo||'').replace(/[^A-Za-z0-9_.-]/g,'').slice(0,64)+'. Fontes: '+String(Array.isArray(e.fontesMl)?e.fontesMl.join(','):e.fontesMl||'').replace(/[^A-Za-z0-9_,:.-]/g,'').slice(0,200)+'.' : ''),
        codigoOriginal: c.codigoOriginal || null, etapa: c.etapa || null,
        fontesMl: (e && e.fontesMl) || null,
        itemId: (e && e.itemId) || null, catalogoId: (e && e.catalogoId) || null });
    }
  });
}

// Mensagem proposta Shopee composta no servidor ja com o link curto
// exato gerado/registrado para a conta (encurtar). Sem titulo/preco
// comprovado ou sem o link exato na mensagem, devolve {} — nunca
// mensagem incompleta nem com link anterior do garimpo.
function propostaComLinkShopee(ofertaCliente, shortLink, origem, identidade) {
  const o = ofertaCliente && typeof ofertaCliente === 'object'
    ? ofertaCliente : {};
  if (!shortLink || !identidade) return {};
  try {
    const normalizado = norm({
      productName: o.titulo || o.productName || '',
      price: o.preco != null ? o.preco : o.price,
      priceMin: o.priceMin, priceMax: o.priceMax,
      imageUrl: o.imagem || o.imageUrl || '',
      itemId: identidade.itemId, shopId: identidade.shopId,
      variacaoId: o.variacaoId || o.modelId || null,
      priceDiscountRate: o.priceDiscountRate,
      percentualOff: o.percentualOff, fontePercentual: o.fontePercentual,
      precoOriginal: o.precoOriginal, precoAntigo: o.precoAntigo,
      fonteDe: o.fonteDe,
      priceBeforeDiscount: o.priceBeforeDiscount,
      priceMinBeforeDiscount: o.priceMinBeforeDiscount,
      priceMaxBeforeDiscount: o.priceMaxBeforeDiscount,
      shopName: o.shopName || o.loja || null,
      offerLink: shortLink,
      productLink: origem || null
    }, 'shopee');
    if (!normalizado.mensagemPronta ||
        !normalizado.mensagemPronta.includes(shortLink) ||
        !normalizado.precoSnapshot ||
        normalizado.precoSnapshot.linkAfiliado !== shortLink) return {};
    return {
      mensagemProposta: normalizado.mensagemPronta,
      mensagemPronta: normalizado.mensagemPronta,
      precoSnapshot: normalizado.precoSnapshot,
      rotuloPreco: normalizado.rotuloPreco,
      dadosComerciais: normalizado.dadosComerciais
    };
  } catch (e) { return {}; }
}

module.exports = { buscar, buscarAmazon, norm, registrarRotas, urlLinkMlValida, propostaComLinkShopee, limparTituloProduto, __aplicarFaixaPr30: aplicarFaixa };
