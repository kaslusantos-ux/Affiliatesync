'use strict';
// OS-001D fechamento pontual: fonte UNICA de validacao/normalizacao
// dos textos e links personalizados de Modelos de Mensagens. Cadastro
// (modelosMensagens.js) e motor de precos/mensagem (precoMotor.js)
// usam exatamente estas regras; nenhuma regra paralela/divergente.
// Informacao comercial (preco, desconto, cupom, Pix, parcelas, frete)
// e link de afiliado nunca entram no texto do modelo. Links so no
// convite e somente para destinos autorizados de divulgacao; um link
// autorizado pode estar no texto do convite ou no campo de links.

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
  const host = String(hostname || '').toLowerCase().replace(/\.$/, '');
  return HOSTS_CONVITE_AUTORIZADOS.some((h) => host === h || host.endsWith('.' + h));
}
function semAcentos(texto) {
  return String(texto || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

// Candidatos a link, inclusive dominios nus de qualquer TLD e formas
// disfarcadas comuns ("bit . ly/abc", "meli[.]la/abc", "hxxps://").
// Numeros/versoes ("2.0") nao sao dominio: o TLD precisa de letras.
const PADRAO_CANDIDATO_LINK = new RegExp(
  '(?:hxxps?|https?)\\s*:\\s*\\/\\s*\\/[^\\s<>"\']+' +
  '|www\\s*(?:\\.|\\[\\.\\]|\\(\\.\\))\\s*[^\\s<>"\']+' +
  '|[a-z0-9-]+(?:\\.[a-z0-9-]+)*\\.[a-z]{2,24}(?:\\/[^\\s<>"\']*)?' +
  '|[a-z0-9-]+(?:\\s*(?:\\.|\\[\\.\\]|\\(\\.\\))\\s*[a-z0-9-]+)+\\/[^\\s<>"\']*',
  'gi');

function candidatosLink(texto) {
  return String(texto || '').match(PADRAO_CANDIDATO_LINK) || [];
}
function urlDoCandidato(candidato) {
  const limpo = String(candidato || '')
    .replace(/\[\.\]|\(\.\)/g, '.')
    .replace(/\s*\.\s*/g, '.')
    .replace(/\s*:\s*\/\s*\//g, '://')
    .replace(/^hxxp/i, 'http')
    .replace(/[),.;!?]+$/, '');
  try { return new URL(/^https?:\/\//i.test(limpo) ? limpo : 'https://' + limpo); }
  catch (e) { return null; }
}
function linkConviteAutorizado(candidato) {
  const url = urlDoCandidato(candidato);
  return Boolean(url && url.protocol === 'https:' && !url.username &&
    !url.password && (!url.port || url.port === '443') &&
    hostConviteAutorizado(url.hostname));
}

const PADROES_COMERCIAIS = [
  /\br\s*\$\s*[\d.,]+/,
  // Valor monetario com codigo BRL, antes ou depois do numero
  // ("49,90 BRL", "BRL 49.90", "1.299,90 BRL").
  /\b(?:brl\s*\d+(?:[.,]\d{3})*(?:[.,]\d{1,2})?|\d+(?:[.,]\d{3})*(?:[.,]\d{1,2})?\s*brl)\b/,
  // "Por 49,90" / "por: 50": valor monetario apos "por". Exige
  // centavos ou dois-pontos para nao bloquear textos legitimos como
  // "obrigada por 2 anos" ou "Versao 2.0".
  /\bpor\s*(?::\s*\d+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{3})*[.,]\d{1,2})\b/,
  /\b\d+(?:[.,]\d+)?\s*(?:reais|conto)s?\b/,
  /\b(?:um|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|vinte|trinta|quarenta|cinquenta|sessenta|setenta|oitenta|noventa|cem|cento|duzentos|trezentos|quinhentos|mil)\s+reais\b/,
  /\b\d{1,3}\s*(?:%|por\s+cento\b|percent\b)/,
  /\b(?:desconto|off|promocao|liquidacao|queima de estoque|metade do preco|menor preco|preco imperdivel|preco baixo)\b/,
  /\bde\s+\d+(?:[.,]\d+)?\s+por\s+\d/,
  /\b(?:por apenas|a partir de|somente|so)\s+(?:r\s*\$\s*)?\d+(?:[.,]\d+)?\b/,
  /\b(?:leve|compre)\s+\d+\s+(?:pague|leve)\s+\d+\b/,
  /\b(?:cupom|voucher|vale[-\s]?desconto|codigo promocional|cashback)\b/,
  /\b(?:no\s+)?pix\b/,
  /\b\d{1,2}\s*x\b/,
  /\b(?:sem juros|parcelado|parcelas|boleto|a vista|financiamento|crediario)\b/,
  /\b(?:no|em ate \d{1,2}x no)\s+cartao\b/,
  /\b(?:frete|entrega)\s+(?:gratis|gratuita|gratuito|incluso|inclusa|calculado|calculada|rapida|rapido)\b/,
  /\bsem custo de (?:frete|entrega)\b/
];

function contemComercial(texto) {
  const normalizado = semAcentos(texto).replace(/[-_]+/g, ' ');
  return PADROES_COMERCIAIS.some((re) => re.test(normalizado));
}
function validarTextoComercial(campo, texto) {
  if (!texto) return;
  // No convite, link legitimo de grupo/rede social e preservado; os
  // demais campos nao aceitam link algum. Link nao autorizado ou
  // comercial dentro do proprio link continua bloqueado.
  let restante = String(texto);
  for (const candidato of candidatosLink(texto)) {
    if (campo !== 'convite' || !linkConviteAutorizado(candidato)) {
      throw erroModelo('O campo ' + campo + ' nao pode conter link' +
        (campo === 'convite'
          ? ' fora dos destinos autorizados (grupos e redes sociais). ' +
            'Marketplace, encurtador e link de afiliado nao entram no convite.'
          : '. Links de divulgacao ficam no convite, separados do link de afiliado.'));
    }
    if (contemComercial(candidato)) {
      throw erroModelo('O campo ' + campo + ' nao pode conter preco, desconto, cupom ' +
        'ou condicao de pagamento: a informacao comercial vem somente do motor de precos.');
    }
    restante = restante.replace(candidato, ' ');
  }
  if (contemComercial(restante)) {
    throw erroModelo('O campo ' + campo + ' nao pode conter preco, desconto, cupom ' +
      'ou condicao de pagamento: a informacao comercial vem somente do motor de precos.');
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
    if (url.username || url.password || (url.port && url.port !== '443') ||
        !hostConviteAutorizado(url.hostname)) {
      throw erroModelo('Link de convite fora dos destinos autorizados ' +
        '(grupos e redes sociais): ' + link + '. Marketplace, encurtador e ' +
        'link de afiliado nao entram no convite.');
    }
    if (contemComercial(link)) {
      throw erroModelo('Link de convite nao pode conter preco, desconto, cupom ' +
        'ou condicao de pagamento: ' + link);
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
  validarTextoComercial('nome', modelo.nome);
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
  const versao = Number(bruto.versao == null ? 1 : bruto.versao);
  if (!Number.isInteger(versao) || versao < 1) {
    throw erroModelo('Versao do modelo invalida; operacao bloqueada.');
  }
  const modelo = {
    id: bruto.id ? String(bruto.id) : null,
    nome: validado.nome || null,
    versao,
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
