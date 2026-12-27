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
  const mn = Number(p.priceMin || p.precoMin || p.price_min || p.preco_minimo || 0);
  const mx = Number(p.priceMax || p.precoMax || p.price_max || p.preco_maximo || 0);
  if (mn > 0 && mx > mn && !(p.variacaoId || p.modelId)) {
    // [faixa-pr30] sem De: faixa sem variacao comprovada = A partir de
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

function norm(p, plat) {
  p = p || {};
  const nome = p.nome || p.titulo || p.productName || p.title || '';
  // Contrato monetario unico: campos do marketplace sao reais
  // (numero, texto pt-BR ou objeto {fraction,cents}/{amount}/{value});
  // converter uma vez pelo motor e expor reais derivados dos centavos.
  const precoCentavosNorm = motor.parseCentavos(
    p.preco != null ? p.preco : p.price);
  const preco = precoCentavosNorm != null ? precoCentavosNorm / 100 : 0;
  const originalCentavosNorm = motor.parseCentavos(
    p.precoOriginal != null ? p.precoOriginal
      : p.precoAntigo != null ? p.precoAntigo
      : p.original_price != null ? p.original_price : p.precoDe);
  const original = originalCentavosNorm != null ? originalCentavosNorm / 100 : 0;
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
    precoOriginal: original > preco ? original : null,
    precoAntigo: original > preco ? original : null,
    fonteDe: p.fonteDe || p.precoOriginalFonte || null,
    deVariacaoId: p.deVariacaoId || null,
    // Percentual so com fonte/semantica comprovada; nunca da taxa crua.
    priceDiscountRate: (p.percentualOff && p.fontePercentual) ? Number(p.percentualOff) : 0,
    percentualOff: p.percentualOff != null ? Number(p.percentualOff) : null,
    percentualComprovado: p.percentualComprovado === true && Boolean(p.fontePercentual),
    fontePercentual: p.fontePercentual || null,
    productLink: p.productLink || p.permalink || p.urlOriginal || link,
    offerLink: p.offerLink || null,
    urlOriginal: p.urlOriginal || p.permalink || p.productLink || null,
    catalogoId: p.catalogoId || null,
    titularidadeComprovada: p.titularidadeComprovada === true,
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
    priceMin: p.priceMin != null ? Number(p.priceMin) : (p.precoMin != null ? Number(p.precoMin) : null),
    priceMax: p.priceMax != null ? Number(p.priceMax) : (p.precoMax != null ? Number(p.precoMax) : null),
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
  aplicarFaixa(r);
  if (r.priceMin != null && r.priceMax != null && r.priceMin > r.priceMax) {
    r.preco = 0; r.price = 0; r.faixaPreco = false; r.tipoPreco = 'por';
  }
  // Qualidade: sem titulo/preco/link/foto nao e selecionavel, com motivo.
  const motivos = [];
  if (!r.titulo) motivos.push('sem título');
  if (!(r.preco > 0)) motivos.push('sem preço comprovado');
  if (!r.linkAfiliado) motivos.push('sem link');
  if (!r.imagem) motivos.push('sem foto');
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
  r.selecionavel = motivos.length === 0;
  r.motivoBloqueio = motivos.length ? ('Não selecionável: ' + motivos.join(', ') + '.') : null;
  if (r.preco > 0 && r.linkAfiliado && r.titulo) {
    try {
      const oferta = Object.assign({}, r, { marketplace: plat });
      formato.aplicarFormatoOferta(oferta);
      if (oferta.mensagemProposta) {
        r.mensagemPronta = oferta.mensagemProposta;
        r.mensagemPreview = oferta.mensagemProposta;
        r.msg = oferta.mensagemProposta;
        r.mensagemProposta = oferta.mensagemProposta;
        r.precoSnapshot = oferta.precoSnapshot;
        const snap = oferta.precoSnapshot || {};
        r.rotuloPreco = snap.precoCentavos != null
          ? ((snap.tipoPreco === 'a_partir_de' ? 'A partir de ' : 'Por ') +
            motor.formatarCentavos(snap.precoCentavos) +
            (snap.percentualOff ? ' (' + snap.percentualOff + '% OFF)' : '') +
            (snap.condicaoPagamento ? ' no ' + snap.condicaoPagamento.rotulo : ''))
          : null;
        r.rotuloDe = snap.precoOriginalCentavos != null
          ? 'De ' + motor.formatarCentavos(snap.precoOriginalCentavos) : null;
        r.dadosComerciais = {
          precoCentavos: snap.precoCentavos,
          precoOriginalCentavos: snap.precoOriginalCentavos,
          percentualOff: snap.percentualOff,
          tipoPreco: snap.tipoPreco,
          faixaCentavos: snap.faixaCentavos || null,
          precoAlternativoCentavos: snap.precoAlternativoCentavos || null,
          condicaoPagamento: snap.condicaoPagamento || null,
          rotuloPreco: r.rotuloPreco, rotuloDe: r.rotuloDe,
          mensagem: r.mensagemPronta
        };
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
  const html = await r.text();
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
      const r = await fn(urlLink, { etiqueta, cookie, oauthUsuario: uid });
      return ((r && r.produtos) || []).map((p) => norm(p, 'mercadolivre'));
    }
    const fn = deps.buscarMl || ml.buscarProdutosMercadoLivre;
    const lista = await fn(termo, 20, { etiqueta, cookie, oauthUsuario: uid });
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
      res.status(c.httpStatus).json({ ok: false, codigo: c.codigo, erro: c.mensagem });
    }
  });
}

module.exports = { buscar, buscarAmazon, norm, registrarRotas, urlLinkMlValida, __aplicarFaixaPr30: aplicarFaixa };
