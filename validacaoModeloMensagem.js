'use strict';
// OS-001D fechamento: fonte UNICA de validacao/normalizacao dos textos
// e links personalizados de Modelos de Mensagens. Cadastro
// (modelosMensagens.js) e motor de precos/mensagem (precoMotor.js)
// usam exatamente estas regras; nenhuma regra paralela/divergente.
// Informacao comercial (preco, desconto, cupom, Pix, parcelas, frete)
// e link de afiliado nunca entram no texto do modelo. Links so no
// convite e somente para destinos autorizados de divulgacao.

const URGENCIA_PADRAO = 'Esta oferta pode acabar a qualquer momento!';
const LIMITES = { nome: 60, cabecalho: 280, rodape: 280, urgencia: 140, conviteTexto: 280 };
const HOSTS_CONVITE_AUTORIZADOS = [
  'chat.whatsapp.com', 'whatsapp.com', 'instagram.com', 'facebook.com',
  'youtube.com', 'youtu.be', 'tiktok.com', 'threads.net', 'x.com',
  'twitter.com', 'kwai.com'
];

function erroModelo(mensagem, codigo) {
  const e = new Error(mensagem);
  e.codigo = codigo || 'modelo_invalido';
  return e;
}
function textoLimpo(valor, limite) {
  return String(valor == null ? '' : valor).replace(/\r\n/g, '\n').trim().slice(0, limite);
}
function hostConviteAutorizado(hostname) {
  const host = String(hostname || '').toLowerCase();
  return HOSTS_CONVITE_AUTORIZADOS.some((h) => host === h || host.endsWith('.' + h));
}

const PADROES_COMERCIAIS = [
  /R\$\s*[\d.,]+/i,
  /\b\d+(?:[.,]\d+)?\s*(?:reais|conto)s?\b/i,
  /\b\d{1,3}\s*%/i,
  /\b(?:desconto|off|promocao|promoção|metade do preco|metade do preço)\b/i,
  /\bde\s+\d+(?:[.,]\d+)?\s+por\s+\d/i,
  /\bcupom\b/i,
  /\b(?:no\s+)?pix\b/i,
  /\b\d{1,2}\s*x\b[^\n]{0,20}\b(?:sem juros|parcel)/i,
  /\b(?:sem juros|parcelado|parcelas|boleto|frete\s+gratis|frete\s+grátis)\b/i
];
const PADRAO_LINK_TEXTO =
  /(?:https?:\/\/|www\.|\b[a-z0-9-]+\.(?:com|com\.br|net|org|io|me|la|ee|app|link|site|online|store|shop)\b)/i;

function validarTextoComercial(campo, texto) {
  if (!texto) return;
  if (PADROES_COMERCIAIS.some((re) => re.test(texto))) {
    throw erroModelo('O campo ' + campo + ' nao pode conter preco, desconto, cupom ' +
      'ou condicao de pagamento: a informacao comercial vem somente do motor de precos.');
  }
  if (PADRAO_LINK_TEXTO.test(texto)) {
    throw erroModelo('O campo ' + campo + ' nao pode conter link. ' +
      'Links de divulgacao ficam no convite, separados do link de afiliado.');
  }
}
function normalizarLinksConvite(links) {
  const lista = Array.isArray(links) ? links : String(links || '').split(/[\n,]+/);
  const limpos = [];
  for (const bruto of lista) {
    const link = String(bruto || '').trim();
    if (!link) continue;
    let url;
    try { url = new URL(link); } catch (e) {
      throw erroModelo('Link de convite invalido: ' + link);
    }
    if (url.protocol !== 'https:') throw erroModelo('Link de convite precisa ser https: ' + link);
    if (url.username || url.password || !hostConviteAutorizado(url.hostname)) {
      throw erroModelo('Link de convite fora dos destinos autorizados ' +
        '(grupos e redes sociais): ' + link + '. Marketplace, encurtador e ' +
        'link de afiliado nao entram no convite.');
    }
    if (!limpos.includes(link)) limpos.push(link);
  }
  if (limpos.length > 3) throw erroModelo('No maximo 3 links de convite por modelo.');
  return limpos;
}

// Normaliza e valida um modelo (cadastro ou snapshot congelado).
// exigirNome=true no cadastro; snapshot pode ter nome nulo, mas todo
// texto/link presente passa pelas mesmas regras, sem descarte silencioso.
function validarModeloMensagem(entrada, opcoes) {
  const e = entrada || {};
  const exigirNome = !opcoes || opcoes.exigirNome !== false;
  const modelo = {
    nome: textoLimpo(e.nome, LIMITES.nome),
    cabecalho: textoLimpo(e.cabecalho, LIMITES.cabecalho),
    rodape: textoLimpo(e.rodape, LIMITES.rodape),
    urgencia: e.urgencia == null ? URGENCIA_PADRAO : textoLimpo(e.urgencia, LIMITES.urgencia),
    conviteAtivo: e.conviteAtivo === true,
    conviteTexto: textoLimpo(e.conviteTexto, LIMITES.conviteTexto),
    conviteLinks: normalizarLinksConvite(e.conviteLinks),
    padrao: e.padrao === true
  };
  if (exigirNome && !modelo.nome) throw erroModelo('Informe o nome do modelo.');
  validarTextoComercial('cabecalho', modelo.cabecalho);
  validarTextoComercial('rodape', modelo.rodape);
  validarTextoComercial('urgencia', modelo.urgencia);
  validarTextoComercial('convite', modelo.conviteTexto);
  return modelo;
}

// Snapshot congelado que entra na previa/aprovacao. Invalido bloqueia
// (nunca e apagado/reescrito em silencio pelo motor).
function normalizarSnapshotModelo(bruto) {
  if (!bruto || typeof bruto !== 'object') return null;
  const validado = validarModeloMensagem(bruto, { exigirNome: false });
  const modelo = {
    id: bruto.id ? String(bruto.id) : null,
    nome: validado.nome || null,
    versao: Number(bruto.versao || 1),
    cabecalho: validado.cabecalho,
    rodape: validado.rodape,
    urgencia: validado.urgencia,
    conviteAtivo: validado.conviteAtivo,
    conviteTexto: validado.conviteTexto,
    conviteLinks: validado.conviteLinks
  };
  const vazio = !modelo.cabecalho && !modelo.rodape && !modelo.conviteAtivo &&
    modelo.urgencia === URGENCIA_PADRAO;
  return vazio && !modelo.id ? null : modelo;
}

module.exports = {
  URGENCIA_PADRAO, LIMITES, HOSTS_CONVITE_AUTORIZADOS, hostConviteAutorizado,
  erroModelo, textoLimpo, validarTextoComercial, normalizarLinksConvite,
  validarModeloMensagem, normalizarSnapshotModelo
};
