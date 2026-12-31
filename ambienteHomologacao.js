'use strict';
const crypto = require('crypto');
// OS-001A (decisao CTO 2026-12-26): homologacao e simulacao.
// - Envio real bloqueado em todos os caminhos quando HOMOLOGACAO=1.
// - Ofertas simuladas claramente identificadas, sem API externa e sem
//   link de afiliado real; nunca podem ser enviadas de verdade, nem
//   fora da homologacao.
// - Erros de marketplace diferenciados: sem credenciais, credenciais
//   invalidas e marketplace indisponivel (logs e interface).

function ehHomologacao(env) {
  return String((env || process.env).HOMOLOGACAO || '') === '1';
}

// Destino explicito da simulacao em homologacao: nao e grupo real, nao
// usa WhatsApp e so e aceito com HOMOLOGACAO=1 + simulacao (ver
// envioSeguro.autorizarEnvio). Producao exige destino real @g.us.
const DESTINO_SIMULACAO = 'homologacao-simulacao';
function ehDestinoSimulacao(destino) {
  return String(destino || '') === DESTINO_SIMULACAO;
}

function erroEnvioRealBloqueado(rota) {
  const erro = new Error('Homologação: envio real bloqueado. Use a simulação; nada foi enviado ao WhatsApp.');
  erro.codigo = 'HOMOLOGACAO_ENVIO_REAL_BLOQUEADO';
  erro.rota = rota || '';
  console.log('[homologacao] envio_real_bloqueado rota=' + (rota || 'desconhecida'));
  return erro;
}

function bloquearEnvioRealSeHomologacao(rota, env) {
  if (ehHomologacao(env)) throw erroEnvioRealBloqueado(rota);
}

// Somente oferta gerada pelo servidor em homologacao: id conhecido,
// link example.invalid e titulo identificado. Flag/origem vindos da
// fila numa oferta real nao contornam aprovacao/titularidade/
// reconfirmacao.
const IDS_SIMULADOS_SERVIDOR = new Set([
  'simulacao-homologacao-shopee-1',
  'simulacao-homologacao-ml-1',
  'simulacao-homologacao-sem-preco-1'
]);
function ehOfertaSimulada(oferta) {
  if (!oferta || typeof oferta !== 'object') return false;
  const link = String(oferta.linkAfiliado || oferta.link || oferta.productLink || '');
  return IDS_SIMULADOS_SERVIDOR.has(String(oferta.id || '')) &&
    /^https:\/\/example\.invalid\/afiliatesync-simulacao\//.test(link) &&
    /^\[SIMULAÇÃO\]/.test(String(oferta.titulo || oferta.nome || ''));
}

// Oferta ficticia do Laboratorio de Testes: qualquer marcador de
// simulacao barra o TRANSPORTE REAL explicitamente (mesmo se a
// aprovacao estiver na allowlist da excecao ou fora de homologacao).
// Diferente de ehOfertaSimulada (identidade estrita do servidor, que
// libera a simulacao), aqui basta um marcador: flag, origem, id,
// aprovacao de simulacao, link example.invalid ou titulo [SIMULACAO].
function ehOfertaFicticiaLaboratorio(oferta) {
  if (!oferta || typeof oferta !== 'object') return false;
  if (ehOfertaSimulada(oferta)) return true;
  const candidatos = [oferta, oferta.p, oferta.oferta].filter(
    (o) => o && typeof o === 'object');
  return candidatos.some((o) => {
    if (o.simuladaHomologacao === true || o.simulado === true ||
        o.__simulacaoHomologacao === true) return true;
    if (String(o.origem || '') === 'simulacao-homologacao') return true;
    if (IDS_SIMULADOS_SERVIDOR.has(String(o.id || ''))) return true;
    if (/^simulacao-homologacao-/.test(String(o.id || ''))) return true;
    if (/^simulacao-homologacao-/.test(String(o.aprovacaoId || ''))) return true;
    const links = [o.linkAfiliado, o.link, o.productLink, o.offerLink];
    if (links.some((l) => /example\.invalid/.test(String(l || '')))) return true;
    if (/^\[SIMULA[CÇ][AÃ]O\]/.test(String(o.titulo || o.nome || ''))) return true;
    const snap = o.precoSnapshot || {};
    if (String(snap.fonte || '') === 'simulacao-homologacao') return true;
    return false;
  });
}
function erroOfertaFicticiaLaboratorio() {
  const erro = new Error('Oferta fictícia do Laboratório de Testes não pode ser enviada de verdade. Nada foi enviado.');
  erro.codigo = 'OFERTA_FICTICIA_LABORATORIO';
  erro.transporteIniciado = false;
  console.log('[homologacao] oferta_ficticia_bloqueada_transporte_real');
  return erro;
}
function ofertasSimuladas() {
  const base = [
    {
      id: 'simulacao-homologacao-shopee-1',
      marketplace: 'shopee', plataforma: 'shopee', loja: '[SIMULAÇÃO] Shopee',
      titulo: '[SIMULAÇÃO] Organizador de cozinha (homologação)',
      preco: 39.9, precoPor: 39.9, price: 39.9,
      // Shopee: somente Por, nunca De.
      precoAntigo: null, precoOriginal: null,
      link: 'https://example.invalid/afiliatesync-simulacao/sim-1',
      mensagemPronta: '*[SIMULAÇÃO] Organizador de cozinha (homologação)*\n\nPor *R$ 39,90*\n\nhttps://example.invalid/afiliatesync-simulacao/sim-1\n\n_Esta oferta pode acabar a qualquer momento!_'
    },
    {
      id: 'simulacao-homologacao-ml-1',
      marketplace: 'mercadolivre', plataforma: 'mercadolivre', loja: '[SIMULAÇÃO] Mercado Livre',
      titulo: '[SIMULAÇÃO] Fone de ouvido (homologação)',
      preco: 67.6, precoPor: 67.6, price: 67.6,
      precoAntigo: 145, precoOriginal: 145,
      link: 'https://example.invalid/afiliatesync-simulacao/sim-2',
      mensagemPronta: '*[SIMULAÇÃO] Fone de ouvido (homologação)*\n\n~De R$ 145,00~\n\nPor *R$ 67,60* (53% OFF)\n\nhttps://example.invalid/afiliatesync-simulacao/sim-2\n\n_Esta oferta pode acabar a qualquer momento!_'
    },
    {
      id: 'simulacao-homologacao-sem-preco-1',
      marketplace: 'shopee', plataforma: 'shopee', loja: '[SIMULAÇÃO] Shopee',
      titulo: '[SIMULAÇÃO] Produto sem preço confirmado (deve ser pulado)',
      preco: 0, precoPor: 0, price: 0,
      precoAntigo: null, precoOriginal: null,
      link: 'https://example.invalid/afiliatesync-simulacao/sim-3',
      mensagemPronta: '*[SIMULAÇÃO] Produto sem preço confirmado (deve ser pulado)*\n\nhttps://example.invalid/afiliatesync-simulacao/sim-3'
    }
  ];
  const snapshots = {
    'simulacao-homologacao-shopee-1': { precoCentavos: 3990, precoOriginalCentavos: null, percentualOff: null, tipoPreco: 'por', fonte: 'simulacao-homologacao' },
    'simulacao-homologacao-ml-1': { precoCentavos: 6760, precoOriginalCentavos: 14500, percentualOff: 53, tipoPreco: 'por', fonte: 'simulacao-homologacao' },
    'simulacao-homologacao-sem-preco-1': { precoCentavos: null, precoOriginalCentavos: null, percentualOff: null, tipoPreco: 'por', fonte: 'simulacao-homologacao', erroPreco: 'preco_nao_confirmado' }
  };
  return base.map((o) => Object.assign({}, o, {
    precoSnapshot: Object.assign({ titulo: o.titulo, marketplace: o.marketplace, linkAfiliado: o.link }, snapshots[o.id]),
    dadosComerciais: Object.assign({}, snapshots[o.id], { mensagem: o.mensagemPronta }),
    // Mensagem unica aprovada: Gerador, Lotes (Ver mensagem) e disparo
    // simulado leem exatamente este texto, sem divergencia.
    msg: o.mensagemPronta,
    mensagem: o.mensagemPronta,
    productName: o.titulo,
    productLink: o.link, offerLink: o.link, linkAfiliado: o.link,
    imagem: '', imageUrl: '',
    simuladaHomologacao: true,
    // Flag explicita consumida por UI/agendamento: fixture de
    // homologacao nunca e oferta real (sem disparo, sem titularidade).
    simulado: true,
    origem: 'simulacao-homologacao'
  }));
}

// Comando explicito de simulacao do lote completo: usa o motor real do
// lote (loteEstado.processarLote) com repositorio em memoria, sem WhatsApp
// e sem APIs externas. A mensagem disparada e exatamente a aprovada
// (mensagemPronta), igual ao Gerador e ao Ver mensagem de Lotes; camadas
// antigas de reescrita nao tocam ofertas simuladas.
async function simularLote(usuario) {
  const loteEstado = require('./loteEstado');
  const ofertas = ofertasSimuladas();
  const itens = ofertas.map((o) => ({ id: 'simulacao:' + o.id, oferta: Object.assign({}, o, { _usuario: usuario || 'homologacao' }) }));
  const repo = {
    fonte: 'simulacao-memoria',
    async garantirItens(lista) { return lista.map((i) => ({ id: i.id, status: 'pendente', usuario: i.oferta._usuario })); },
    async reivindicar() { return true; },
    async atualizarItem() {},
    async contador() { return 0; },
    async incrementarContador() { return 0; }
  };
  const saida = await loteEstado.processarLote({
    itens, repositorio: repo, simulacao: true, limiteDiario: 0, intervaloMs: 0,
    aguardar: async () => {},
    antesDeEnviar: async (item) => Number(item.oferta.preco) > 0
      ? { ok: true }
      : { ok: false, codigo: 'simulacao_sem_preco', motivo: '[SIMULAÇÃO] oferta sem preço confirmado; pulada sem interromper o lote.' },
    enviar: async (item) => ({ text: item.oferta.mensagemPronta })
  });
  const porId = new Map(itens.map((i) => [i.id, i.oferta]));
  const resultados = saida.resultados.map((r) => ({
    titulo: porId.get(r.id).titulo,
    status: r.pulada ? 'preco_nao_confirmado' : r.status,
    pulada: Boolean(r.pulada),
    motivo: r.motivo,
    motivoDetalhe: r.motivoDetalhe,
    payload: r.payload || null
  }));
  const simuladas = resultados.filter((r) => r.status === 'simulada').length;
  const puladas = resultados.filter((r) => r.pulada).length;
  return { ok: puladas === 0 && simuladas > 0, parcial: simuladas > 0 && puladas > 0,
    simulacao: true, simuladas, puladas, resultados,
    mensagem: 'Simulação concluída: ' + simuladas + ' oferta(s) simulada(s) e ' + puladas + ' pulada(s)/bloqueada(s). Nada foi enviado ao WhatsApp.' };
}

// OS-001B: simula a fila realmente selecionada pelo usuario, pelo fluxo
// operacional (reconfirmacao estruturada + formatador central/motor de
// precos), sem transporte real. Nao confirmada pula sem parar o lote.
async function simularFilaSelecionada(usuario, ofertas, verificar, opcoesSimulacao) {
  opcoesSimulacao = Object.assign({}, opcoesSimulacao || {});
  // Sem destino real escolhido, a simulacao usa o destino simulado
  // explicito (nunca inventa grupo); fora de homologacao ele e
  // recusado em autorizarEnvio, igual a qualquer destino invalido.
  if (!opcoesSimulacao.destinoJid && ehHomologacao(opcoesSimulacao.env)) {
    opcoesSimulacao.destinoJid = DESTINO_SIMULACAO;
  }
  if (ehDestinoSimulacao(opcoesSimulacao.destinoJid)) {
    const validos = (opcoesSimulacao.destinosValidos || []).map(String);
    if (!validos.includes(DESTINO_SIMULACAO)) {
      opcoesSimulacao.destinosValidos = validos.concat(DESTINO_SIMULACAO);
    }
  }
  const loteEstado = require('./loteEstado');
  const ofertaFormato = require('./ofertaFormato');
  // Exatamente as selecionadas pelo usuario autenticado: sem campo
  // selecionada=true nao entra; selecao vazia nunca vira oferta ficticia.
  const selecionadasEntrada = (Array.isArray(ofertas) ? ofertas : [])
    .filter((o) => o && o.selecionada === true && o.estado !== 'enviada');
  if (!selecionadasEntrada.length) {
    return { ok: true, simulacao: true, filaSelecionada: true,
      destinoJid: opcoesSimulacao.destinoJid, selecionadas: 0, produtos: [],
      simuladas: 0, puladas: 0, resultados: [],
      mensagem: 'Nenhuma oferta selecionada para simular. Marque pelo menos uma oferta em Lotes; nenhuma oferta fictícia foi usada e nada foi enviado ao WhatsApp.' };
  }
  const lista = selecionadasEntrada.map((o) => {
    const base = (o && (o.p || o.oferta)) || {};
    // Fila antiga {p,msg}: campos do produto (faixa, Pix, identidade)
    // sobrevivem; msg persistida entra como mensagem anterior, sem
    // reescrita silenciosa fora da simulacao.
    const mesclada = Object.assign({}, base, o || {}, { _usuario: usuario || base._usuario || 'homologacao' });
    delete mesclada.p; delete mesclada.oferta;
    if (!mesclada.titulo && base.productName) mesclada.titulo = base.productName;
    mesclada.__mensagemAnterior = (o && o.msg) || base.msg || null;
    mesclada.__simulacaoHomologacao = true;
    return mesclada;
  });
  const itens = lista.map((o, i) => ({ id: 'simulacao-fila:' + i + ':' + String(o.id || o.itemId || o.link || o.titulo || i), oferta: o }));
  const repo = {
    fonte: 'simulacao-memoria',
    async garantirItens(l) { return l.map((i) => ({ id: i.id, status: 'pendente', usuario: i.oferta._usuario })); },
    async reivindicar() { return true; },
    async atualizarItem() {},
    async contador() { return 0; },
    async incrementarContador() { return 0; }
  };
  const prepararAutorizacao = async (item) => {
      if (ehOfertaSimulada(item.oferta)) {
        return Number(item.oferta.preco || item.oferta.price) > 0
          ? { ok: true }
          : { ok: false, codigo: 'simulacao_sem_preco', motivo: '[SIMULAÇÃO] oferta sem preço confirmado; pulada sem interromper o lote.' };
      }
      const snapPre = require('./precoMotor').normalizarOferta(item.oferta);
      // Texto antigo nao comprova condicao: Pix so no texto persistido,
      // sem reconfirmacao operacional da condicao, bloqueia.
      const anterior = String(item.oferta.__mensagemAnterior || '');
      const fonteCond = snapPre.condicaoPagamento && snapPre.condicaoPagamento.fonte;
      if (/\bpix\b/i.test(anterior) && (!snapPre.condicaoPagamento || fonteCond === 'texto-nao-comprovado')) {
        return { ok: false, codigo: 'condicao_nao_reconfirmada', motivo: 'A condição Pix constava só no texto antigo e não foi reconfirmada na plataforma; oferta pulada e exige nova aprovação.' };
      }
      if (snapPre.erroPreco) return { ok: false, codigo: snapPre.erroPreco, motivo: 'Preço condicionado sem condição comprovada; oferta bloqueada sem interromper o lote.' };
      // Shopee: IDs confirmam o produto, nao a origem do link. Sem
      // link curto de afiliado da conta (ou origem registrada), bloqueia.
      // Hostname real + titularidade registrada pelo servidor.
      // Indicador enviado pelo cliente nunca comprova titularidade.
      const envioSeguro = require('./envioSeguro');
      if (snapPre.marketplace && !envioSeguro.urlMarketplaceAutorizada(snapPre.linkAfiliado, snapPre.marketplace)) {
        return { ok: false, codigo: 'link_afiliado_nao_comprovado', motivo: 'Link fora do dominio autorizado do marketplace; oferta bloqueada e exige nova aprovacao.' };
      }
      if (snapPre.marketplace === 'shopee' && !envioSeguro.linkCurtoShopeeValido(snapPre.linkAfiliado)) {
        return { ok: false, codigo: 'link_afiliado_nao_comprovado', motivo: 'Vinculo do link de afiliado Shopee com a conta nao comprovado (sem link curto aprovado); oferta bloqueada e exige nova aprovacao.' };
      }
      // Link apresentado divergente do link do snapshot aprovado
      // bloqueia localmente (sem rede): a pre-checagem antiga pegava
      // isso via titularidade do link apresentado; sem ela, item
      // adulterado passaria com o payload aprovado sem ninguem notar
      // a divergencia de identidade na fila.
      const linkAprovado = item.oferta.precoSnapshot &&
        item.oferta.precoSnapshot.linkAfiliado;
      if (linkAprovado && snapPre.linkAfiliado &&
          String(snapPre.linkAfiliado) !== String(linkAprovado)) {
        return { ok: false, codigo: 'link_afiliado_nao_comprovado', motivo: 'Link apresentado diverge do link aprovado registrado; oferta bloqueada e exige nova aprovacao.' };
      }
      // Titularidade NAO e pre-checada aqui: autorizarEnvio ja exige a
      // titularidade duravel (mesma identidade) antes da reconfirmacao,
      // e pre-checar repetia a consulta ao registro por item (latencia
      // sem prova nova). O portao continua unico e identico ao envio
      // real; comprovarLink/registro seguem repassados a ele.
      // Mesmas regras do envio real, so muda o transporte: aprovacao
      // explicita registrada, titularidade e reconfirmacao comparavel.
      const aut = await envioSeguro.autorizarEnvio({
        usuario, oferta: item.oferta, simulacao: true,
        destinoJid: opcoesSimulacao.destinoJid,
        destinosValidos: opcoesSimulacao.destinosValidos,
        env: opcoesSimulacao.env,
        verificar: typeof verificar === 'function' ? verificar : null,
        comprovarLink: opcoesSimulacao && opcoesSimulacao.comprovarLink,
        registro: opcoesSimulacao && opcoesSimulacao.registroLink,
        arquivo: opcoesSimulacao && opcoesSimulacao.arquivo
      });
      if (!aut.ok) {
        // Transitorio = ausencia de evidencia agora (timeout,
        // identidade/preco nao lidos): pula sem rebaixar aprovacao
        // comprovada; divergencia comprovada exige nova aprovacao.
        const transitorio = ['reconfirmacao_timeout_simulacao','reconfirmacao_timeout','timeout','rede','indisponivel','marketplace_indisponivel','identidade_nao_confirmada','reconfirmacao_sem_evidencia','preco_nao_encontrado','produto_exato_nao_recuperado_hub'].includes(String(aut.codigo||''));
        return { ok: false, codigo: aut.codigo, motivo: aut.motivo, divergencias: aut.divergencias || null, exigeNovaAprovacao: !transitorio && String(aut.codigo||'') !== 'link_afiliado_nao_comprovado', transitorio, repetivel: transitorio };
      }
      item.oferta.__mensagemAutorizada = aut.mensagem;
      return { ok: true, mensagemAutorizada: aut.mensagem };
    };
  // Reconfirmacao em paralelo (concorrencia 3) SOMENTE na simulacao:
  // autorizarEnvio simulado nao reserva nem transporta; identidade,
  // titularidade e comparacao sao as mesmas, item a item. Transporte
  // simulado continua sequencial e na ordem aprovada. Duplicata da
  // mesma aprovacao/link/mensagem na mesma execucao reaproveita a
  // reconfirmacao ja feita (cache da execucao, nao prova antiga).
  const cachePreparacao = new Map();
  const prepararComCache = (item) => {
    const o = item.oferta || {};
    if (!o.aprovacaoId) {
      return { promessa: prepararAutorizacao(item), cache: 'sem-cache' };
    }
    // Chave integral (hash): conta+destino+aprovacao+snapshot+mensagem.
    // Comprimento da mensagem nao basta: texto diferente do mesmo
    // tamanho nunca reaproveita autorizacao de outra oferta.
    const chave = crypto.createHash('sha256').update(
      require('./envioSeguro').canonicalizarJson([
        usuario, opcoesSimulacao.destinoJid || '', o.aprovacaoId,
        o.precoSnapshot || null, o.mensagemAprovada || ''
      ])).digest('hex');
    const cache = cachePreparacao.has(chave) ? 'hit' : 'miss';
    if (cache === 'miss') {
      cachePreparacao.set(chave, prepararAutorizacao(item));
    }
    const promessa = cachePreparacao.get(chave).then((r) => {
      if (r && r.ok && r.mensagemAutorizada) {
        item.oferta.__mensagemAutorizada = r.mensagemAutorizada;
      }
      return r;
    });
    return { promessa, cache };
  };
  // Concorrencia da preparacao (reconfirmacao) so na simulacao:
  // padrao 3, teto 5 para nao disparar erro/429 do marketplace, que
  // voltaria como retry e deixaria o lote mais lento, nao mais rapido.
  const concorrenciaPedida = Number(opcoesSimulacao.concorrencia);
  const concorrencia = Number.isFinite(concorrenciaPedida)
    ? Math.min(5, Math.max(1, Math.round(concorrenciaPedida))) : 3;
  const inicioSimulacao = Date.now();
  const preparadas = new Map();
  {
    let proximo = 0;
    const trabalhadores = Array.from(
      { length: Math.min(concorrencia, itens.length) }, async () => {
        while (proximo < itens.length) {
          const indice = proximo++;
          const item = itens[indice];
          const inicioItem = Date.now();
          const { promessa, cache } = prepararComCache(item);
          let resultadoItem;
          try { resultadoItem = await promessa; }
          catch (e) {
            resultadoItem = { ok: false,
              codigo: (e && e.codigo) || 'autorizacao_falhou',
              motivo: String((e && e.message) || e) };
          }
          preparadas.set(item.id, resultadoItem);
          // Log de duracao sanitizado: sem conta, titulo, link ou preco.
          const marketplaceItem = String(
            (item.oferta.precoSnapshot || {}).marketplace ||
            item.oferta.marketplace || item.oferta.plataforma || '');
          console.log('[simulacao-item] indice=' + indice +
            ' marketplace=' + (marketplaceItem === 'shopee' ||
              marketplaceItem === 'mercadolivre'
              ? marketplaceItem : 'outro') +
            ' cachePreparacao=' + cache +
            ' ok=' + (resultadoItem && resultadoItem.ok ? 'sim' : 'nao') +
            ' codigo=' + sanitizarCodigoTecnico(
              resultadoItem && resultadoItem.codigo) +
            ' duracaoMs=' + (Date.now() - inicioItem));
        }
      });
    await Promise.all(trabalhadores);
  }
  const saida = await loteEstado.processarLote({
    itens, repositorio: repo, simulacao: true, limiteDiario: 0, intervaloMs: 0,
    aguardar: async () => {},
    antesDeEnviar: async (item) => preparadas.get(item.id) ||
      prepararComCache(item).promessa,
    enviar: async (item) => {
      const copia = Object.assign({}, item.oferta);
      if (!ehOfertaSimulada(copia)) {
        // Mensagem final da simulacao nasce dos campos reconfirmados;
        // texto antigo persistido nao comprova preco nem condicao.
        copia.msg = null; copia.mensagemPronta = null; copia.mensagemPreview = null;
        copia.mensagem = null; copia.texto = null; copia.caption = null;
      }
      ofertaFormato.aplicarFormatoOferta(copia);
      // Payload simulado identico byte a byte a mensagem autorizada.
      return { text: item.oferta.__mensagemAutorizada || copia.mensagemAprovada || copia.msg || copia.mensagemPronta || '' };
    }
  });
  const porId = new Map(itens.map((i) => [i.id, i.oferta]));
  const resultados = saida.resultados.map((r) => {
    const oferta = porId.get(r.id) || {};
    const mensagemFinal = (r.payload && (r.payload.text || r.payload.caption)) || null;
    return {
      titulo: oferta.titulo || oferta.nome || oferta.productName || '',
      aprovacaoId: oferta.aprovacaoId || null,
      destinoJid: (opcoesSimulacao && opcoesSimulacao.destinoJid) || null,
      // Codigo especifico por item (identidade, preco alterado,
      // condicao) nao vira generico: CTO/Lucas veem a divergencia
      // verdadeira de cada oferta, sem bloquear as demais.
      status: r.pulada ? (r.codigo || 'bloqueada') : r.status,
      pulada: Boolean(r.pulada),
      motivo: r.motivo,
      codigo: r.codigo || null,
      divergencias: r.divergencias || null,
      motivoDetalhe: r.motivoDetalhe,
      payload: r.payload || null,
      // Mensagem final completa para comparar com a previa; oferta
      // antiga alterada pelo novo padrao exige nova aprovacao.
      mensagemFinal,
      mensagemAnterior: oferta.__mensagemAnterior || null,
      formatoAlterado: Boolean(mensagemFinal && oferta.__mensagemAnterior && mensagemFinal !== oferta.__mensagemAnterior),
      linkAprovado: ((String(oferta.__mensagemAnterior || '').match(/https?:\/\/[^\s)]+/) || [])[0]) || null,
      linkFinal: ((String(mensagemFinal || '').match(/https?:\/\/[^\s)]+/) || [])[0]) || null,
      transitorio: Boolean(preparadas.get(r.id) && preparadas.get(r.id).transitorio),
      repetivel: Boolean(preparadas.get(r.id) && preparadas.get(r.id).repetivel),
      exigeNovaAprovacao: Boolean((preparadas.get(r.id) && preparadas.get(r.id).exigeNovaAprovacao) || (mensagemFinal && oferta.__mensagemAnterior && mensagemFinal !== oferta.__mensagemAnterior))
    };
  });
  const simuladas = resultados.filter((r) => r.status === 'simulada').length;
  const puladas = resultados.filter((r) => r.pulada).length;
  console.log('[simulacao-fila] itens=' + lista.length +
    ' simuladas=' + simuladas + ' puladas=' + puladas +
    ' concorrencia=' + concorrencia +
    ' duracaoMs=' + (Date.now() - inicioSimulacao));
  return { ok: puladas === 0 && simuladas === lista.length,
    parcial: simuladas > 0 && puladas > 0,
    simulacao: true, filaSelecionada: true,
    destinoJid: (opcoesSimulacao && opcoesSimulacao.destinoJid) || null,
    selecionadas: lista.length,
    produtos: lista.map((o) => o.titulo || o.nome || o.productName || ''),
    simuladas, puladas, resultados,
    mensagem: 'Simulação da fila selecionada concluída: ' + lista.length + ' selecionada(s), ' + simuladas + ' simulada(s) e ' + puladas + ' pulada(s)/bloqueada(s). Nada foi enviado ao WhatsApp.' };
}

function sanitizarCodigoTecnico(valor) {
  const limpo = String(valor || '').replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 64);
  return limpo || '';
}

function classificarErroMarketplace(plataforma, erro) {
  const nome = plataforma === 'mercadolivre' ? 'Mercado Livre' : plataforma === 'amazon' ? 'Amazon' : 'Shopee';
  const codigoBruto = String((erro && (erro.codigo || erro.code)) || '');
  const msg = String((erro && erro.message) || erro || '');
  const httpOriginal = Number(erro && (erro.httpStatus || erro.status)) || 0;
  const codigoTecnico = sanitizarCodigoTecnico(erro && (erro.codigoTecnico || erro.codigoOriginal));
  let codigo, mensagem, httpStatus, etapa = sanitizarCodigoTecnico(erro && erro.etapa) || 'marketplace';
  if (/SEM_CHAVE|SEM_SUPABASE|CONFIGURACAO_AMBIENTE|CONFIGURACAO_INCOMPLETA/i.test(codigoBruto)) {
    codigo = 'configuracao_ambiente'; httpStatus = 500; etapa = 'configuracao';
    mensagem = 'Configuração deste ambiente incompleta para guardar as credenciais da ' + nome + '. Não é falha da ' + nome + '; avise o Lucas para completar a configuração do ambiente. Nada foi inventado.';
  } else if (/ARMAZENAMENTO|FALHA_ARMAZENAMENTO/i.test(codigoBruto)) {
    codigo = 'falha_armazenamento'; httpStatus = 500; etapa = 'armazenamento';
    mensagem = 'As credenciais foram conferidas, mas não foi possível guardá-las com segurança neste ambiente agora. Não é falha da ' + nome + '; avise o Lucas. Nada foi inventado.';
  } else if (/LINK_INVALIDO|FALHA_LINK_CURTO/i.test(codigoBruto)) {
    codigo = 'falha_link_curto'; httpStatus = 502; etapa = 'link_curto';
    mensagem = 'A ' + nome + ' respondeu, mas não gerou o link curto de afiliado agora. Tente de novo em alguns minutos. Nada foi inventado.';
  } else if (/ML_VERIFICACAO_PAGINA/i.test(codigoBruto)) {
    codigo = 'produto_nao_confirmado'; httpStatus = 422; etapa = 'identificacao_produto';
    mensagem = msg;
  } else if (/url_nao_autorizada|dominio_nao_autorizado/i.test(codigoBruto)) {
    codigo = 'url_nao_autorizada'; httpStatus = 400; etapa = 'identificacao_produto';
    mensagem = msg || 'Link fora dos domínios autorizados; nenhuma credencial foi enviada ao destino.';
  } else if (/produto_exato_nao_recuperado_hub|ML_NAO_LIDO|PRODUTO_NAO_CONFIRMADO|ITEM_NAO_CONFIRMADO|identidade_(nao_confirmada|divergente)|preco_nao_encontrado/i.test(codigoBruto)) {
    codigo = 'produto_nao_confirmado'; httpStatus = 422; etapa = 'identificacao_produto';
    mensagem = msg && /produto|item|catálogo|anúncio|semelhante/i.test(msg)
      ? msg
      : 'O link foi resolvido, mas não foi possível confirmar o produto exato e a titularidade na conta do Mercado Livre. Nenhum semelhante foi substituído. Confira se o anúncio continua ativo e tente novamente. Nada foi inventado.';
  } else if (/SEM_CREDENCIAIS|NAO_CONECTADA|sem-cookie/i.test(codigoBruto) ||
      /cole (etiqueta|a tag)|credenciais .*incompletas|ainda nao salvo|ainda não salvo|nao conectada|não conectada|defina shopee_app/i.test(msg)) {
    codigo = 'sem_credenciais'; httpStatus = 403; etapa = 'credenciais';
    mensagem = nome + ' sem credenciais neste ambiente. Cadastre as credenciais em Configurações > Minhas credenciais (neste ambiente) e tente de novo. Nada foi inventado.';
  } else if (/CREDENCIAIS_INVALIDAS|expirado/i.test(codigoBruto) || httpOriginal === 401 || httpOriginal === 403 ||
      /expirad|recusad|assinatura|unauthorized|forbidden|invalid.*(credential|signature|token)|credenciais invalidas|credenciais inválidas/i.test(msg)) {
    codigo = 'credenciais_invalidas'; httpStatus = 401; etapa = etapa === 'marketplace' ? 'autenticacao' : etapa;
    mensagem = 'Credenciais da ' + nome + ' inválidas ou expiradas neste ambiente. Confira e cadastre novamente em Configurações > Minhas credenciais. Nada foi inventado.';
    if (nome === 'Mercado Livre') mensagem = 'Credenciais do Mercado Livre inválidas ou expiradas neste ambiente. Atualize etiqueta e cookie em Configurações > Minhas credenciais. Nada foi inventado.';
  } else {
    codigo = 'marketplace_indisponivel'; httpStatus = 502;
    mensagem = nome + ' indisponível agora. Tente de novo em alguns minutos. Nada foi inventado.';
    if (nome === 'Mercado Livre') mensagem = 'Mercado Livre indisponível agora. Tente de novo em alguns minutos. Nada foi inventado.';
  }
  // Log sanitizado: etapa, codigos e HTTP originais; nunca segredo,
  // cookie, token, assinatura ou resposta bruta.
  console.log('[marketplace] plataforma=' + plataforma + ' codigo=' + codigo +
    ' etapa=' + etapa + ' origem=' + (sanitizarCodigoTecnico(codigoBruto) || 'sem-codigo') +
    ' http=' + (httpOriginal || 0) + ' tecnico=' + (codigoTecnico || 'sem-codigo'));
  return { codigo, mensagem, httpStatus, etapa, codigoOriginal: sanitizarCodigoTecnico(codigoBruto), codigoTecnico, httpOriginal };
}


// --- Excecao controlada Mariana (homologacao, missao 2026-12-31) ---
// Conexao e transporte sao autorizacoes SEPARADAS: primeiro so a
// conexao individual (identificar grupos), depois o transporte de ate
// 3 ofertas aprovadas para o grupo de teste exato. Fail-closed: sem
// variaveis validas e vigentes, nada muda. Em producao (sem
// HOMOLOGACAO=1) o portao e inerte mesmo com variaveis presentes; o
// codigo da excecao nao vai para a versao de producao (decisao CTO).
const EXCECAO_USUARIO = 'mariana';
const EXCECAO_LIMITE_TETO = 3;
const EXCECAO_JANELA_MAX_MS = 24 * 60 * 60 * 1000;
function janelaValida(expiraEm, agora) {
  const fim = Date.parse(String(expiraEm || ''));
  if (!Number.isFinite(fim)) return false;
  const t = agora instanceof Date ? agora.getTime() : Number(agora) || Date.now();
  return fim > t && fim - t <= EXCECAO_JANELA_MAX_MS;
}
function avaliarExcecaoConexao(opcoes) {
  const o = opcoes || {}; const env = o.env || process.env;
  if (!ehHomologacao(env)) return { permitida: false, motivo: 'nao_homologacao' };
  if (String(o.usuario || '') !== EXCECAO_USUARIO) return { permitida: false, motivo: 'usuario_fora_da_excecao' };
  if (String(env.HOMOLOGACAO_EXCECAO_CONEXAO_USUARIO || '') !== EXCECAO_USUARIO) {
    return { permitida: false, motivo: 'conexao_nao_autorizada' };
  }
  if (!janelaValida(env.HOMOLOGACAO_EXCECAO_CONEXAO_EXPIRA_EM, o.agora)) {
    return { permitida: false, motivo: 'conexao_expirada_ou_invalida' };
  }
  return { permitida: true, motivo: 'conexao_excecao_vigente' };
}
function configExcecaoTransporte(env, agora) {
  env = env || process.env;
  if (!ehHomologacao(env)) return null;
  if (String(env.HOMOLOGACAO_EXCECAO_USUARIO || '') !== EXCECAO_USUARIO) return null;
  const id = String(env.HOMOLOGACAO_EXCECAO_ID || '').trim();
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(id)) return null;
  const grupoJid = String(env.HOMOLOGACAO_EXCECAO_GRUPO_JID || '').trim();
  if (!/^\d+@g\.us$/.test(grupoJid)) return null;
  const limite = Number(env.HOMOLOGACAO_EXCECAO_LIMITE);
  if (!Number.isInteger(limite) || limite < 1 || limite > EXCECAO_LIMITE_TETO) return null;
  const aprovacoes = String(env.HOMOLOGACAO_EXCECAO_APROVACOES || '')
    .split(',').map((x) => x.trim()).filter(Boolean);
  if (!aprovacoes.length || aprovacoes.length > limite) return null;
  if (new Set(aprovacoes).size !== aprovacoes.length) return null;
  if (!janelaValida(env.HOMOLOGACAO_EXCECAO_EXPIRA_EM, agora)) return null;
  return { id, usuario: EXCECAO_USUARIO, grupoJid, limite, aprovacoes,
    expiraEm: String(env.HOMOLOGACAO_EXCECAO_EXPIRA_EM) };
}
function avaliarExcecaoTransporte(opcoes) {
  const o = opcoes || {}; const env = o.env || process.env;
  const cfg = configExcecaoTransporte(env, o.agora);
  if (!cfg) return { permitida: false, motivo: 'excecao_inexistente_ou_expirada' };
  if (String(o.usuario || '') !== cfg.usuario) return { permitida: false, motivo: 'usuario_fora_da_excecao' };
  if (String(o.destinoJid || '') !== cfg.grupoJid) return { permitida: false, motivo: 'destino_fora_da_excecao' };
  if (!cfg.aprovacoes.includes(String(o.aprovacaoId || ''))) {
    return { permitida: false, motivo: 'aprovacao_fora_da_excecao' };
  }
  // Origem identificada pelo servidor: somente envio individual
  // manual. Lote, agendamento, retomada, multi-grupo e principal
  // nunca transpõem o bloqueio.
  if (String(o.rota || '') !== 'individual-manual') {
    return { permitida: false, motivo: 'rota_fora_da_excecao' };
  }
  return { permitida: true, motivo: 'excecao_vigente', config: cfg };
}
function erroExcecaoNegada(motivo) {
  const erro = new Error('Homologação: exceção de envio não autorizada para esta operação. Nada foi enviado.');
  erro.codigo = 'HOMOLOGACAO_EXCECAO_NEGADA';
  erro.motivo = motivo || '';
  erro.transporteIniciado = false;
  console.log('[homologacao] excecao_negada motivo=' + sanitizarCodigoTecnico(motivo));
  return erro;
}

module.exports = {
  DESTINO_SIMULACAO,
  ehDestinoSimulacao,
  ehHomologacao,
  erroEnvioRealBloqueado,
  bloquearEnvioRealSeHomologacao,
  ehOfertaSimulada,
  ehOfertaFicticiaLaboratorio,
  erroOfertaFicticiaLaboratorio,
  ofertasSimuladas,
  simularLote,
  simularFilaSelecionada,
  classificarErroMarketplace,
  sanitizarCodigoTecnico,
  avaliarExcecaoConexao,
  avaliarExcecaoTransporte,
  configExcecaoTransporte,
  erroExcecaoNegada
};
