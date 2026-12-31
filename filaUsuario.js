'use strict';

// Fila de ofertas aprovadas no servidor, separada por usuario (conta).
// Mesma conta em celular/tablet/computador le a mesma fila; outra conta
// nunca le nem apaga a fila alheia. Item com envio confirmado (estado
// "enviada") sai da fila; pendente/erro/duvidosa/nao selecionada fica.
// Persistencia: tabela fila_aprovadas no Supabase (migracao aditiva em
// supabase/migrations/20261227_fila_aprovadas_homologacao.sql, somente
// essa tabela). Supabase configurado mas tabela ausente/indisponivel
// FALHA EXPLICITO (sem sucesso falso nem fallback silencioso para
// memoria): a fila local/aprovacao registrada ficam preservadas e o
// retry do mesmo PUT e idempotente (upsert usuario,id), sem duplicar.
// Memoria so quando nao ha Supabase configurado (dev/teste), sempre
// sinalizada duravel:false.

const crypto = require('crypto');

const LIMITE_ITENS = 100;
const USUARIO_LEGADO = 'lucas-barbara';

function normalizarUsuario(valor) {
  const usuario = String(valor || '').trim().toLowerCase();
  return /^[a-z0-9][a-z0-9._-]{0,63}$/.test(usuario) ? usuario : '';
}

function produtoDoItem(item) {
  if (!item || typeof item !== 'object') return {};
  return item.p || item.oferta || item;
}

function tituloDoItem(item) {
  const p = produtoDoItem(item);
  return String(p.productName || p.titulo || p.nome || item.titulo || '').trim();
}

function estadoDoItem(item) {
  return String((item && (item.estado || item.status)) || 'pendente').trim().toLowerCase();
}

function chaveDoItem(item) {
  const p = produtoDoItem(item);
  const snap = (item && item.precoSnapshot) || p.precoSnapshot || {};
  const base = String(p.id || snap.anuncioId || p.itemId || p.productLink || p.offerLink ||
    snap.linkAfiliado || p.link || p.url || p.linkOriginal || tituloDoItem(item) || '').trim();
  // Aprovacao e variacao distintas do mesmo produto sao itens distintos.
  const aprovacaoId = aprovacaoDoItem(item);
  const variacao = snap.variacaoId || p.variacaoId || p.modelId || p.variationId || '';
  const shop = snap.shopId || p.shopId || '';
  return [base, shop ? 'loja:' + shop : '', variacao ? 'variacao:' + variacao : '',
    aprovacaoId ? 'aprovacao:' + aprovacaoId : ''].filter(Boolean).join('|');
}

function idDoItem(item) {
  return crypto.createHash('sha256').update(chaveDoItem(item)).digest('hex').slice(0, 32);
}

function limparFilaComRelatorio(itens) {
  const saida = [];
  let descartados = 0;
  if (!Array.isArray(itens)) return { fila: saida, descartados, limiteAtingido: false };
  const vistos = new Set();
  for (const bruto of itens) {
    if (!bruto || typeof bruto !== 'object') { descartados++; continue; }
    if (estadoDoItem(bruto) === 'enviada') { descartados++; continue; }
    if (!chaveDoItem(bruto)) { descartados++; continue; }
    const id = idDoItem(bruto);
    if (vistos.has(id)) { descartados++; continue; }
    if (saida.length >= LIMITE_ITENS) { descartados++; continue; }
    vistos.add(id);
    let item;
    try { item = JSON.parse(JSON.stringify(bruto)); } catch (e) { descartados++; continue; }
    item.estado = estadoDoItem(bruto);
    item.selecionada = !!bruto.selecionada;
    item.idFila = id;
    saida.push(item);
  }
  return { fila: saida, descartados, limiteAtingido: saida.length >= LIMITE_ITENS && descartados > 0 };
}
function limparFila(itens) { return limparFilaComRelatorio(itens).fila; }

function aprovacaoDoItem(item) {
  if (!item || typeof item !== 'object') return null;
  const p = item.p || item.oferta || {};
  return item.aprovacaoId || p.aprovacaoId || null;
}

function reconciliarResultados(fila, resultados) {
  let restante = Array.isArray(fila) ? fila.slice() : [];
  const removidas = [];
  const mantidas = [];
  for (const resultado of Array.isArray(resultados) ? resultados : []) {
    if (!resultado || estadoDoItem(resultado) !== 'enviada') {
      if (resultado) mantidas.push(resultado);
      continue;
    }
    // Remove exclusivamente por identificador inequivoco; sem
    // aprovacaoId, nunca remover por titulo.
    const aprovacaoId = resultado.aprovacaoId || null;
    if (!aprovacaoId) continue;
    const indice = restante.findIndex((item) => aprovacaoDoItem(item) === aprovacaoId);
    if (indice >= 0) removidas.push(restante.splice(indice, 1)[0]);
  }
  return { fila: limparFila(restante), removidas, mantidas };
}

function pertenceAoUsuario(item, usuario) {
  const dono = normalizarUsuario(item && item.oferta && item.oferta._usuario);
  const quem = normalizarUsuario(usuario);
  if (!quem) return false;
  return dono ? dono === quem : quem === USUARIO_LEGADO;
}


// Resumo que reflete exatamente a fila do servidor (mesma regra da UI:
// aprovada = aprovacaoId + snapshot + mensagem, sem exigencia pendente
// em item nem no produto aninhado).
function resumoFila(itens, opcoes) {
  const fila = Array.isArray(itens) ? itens : [];
  let selecionadas = 0, aprovadas = 0, precisamNovaAprovacao = 0;
  for (const item of fila) {
    if (!item || typeof item !== 'object') continue;
    const p = produtoDoItem(item);
    const bloqueadoResumo = p.titularidadeComprovada === false ||
      item.titularidadeComprovada === false ||
      p.selecionavel === false || item.selecionavel === false ||
      /^Não selecionável/i.test(String(p.motivoBloqueio || item.motivoBloqueio || ''));
    if (!bloqueadoResumo && item.selecionada === true &&
        estadoDoItem(item) !== 'enviada') selecionadas++;
    // Fixture so conta aprovada em homologacao, com aprovacao exata
    // da fixture canonica do servidor (id + mensagem + preco). Fora
    // disso nao e aprovavel nem pendente.
    const ambienteResumo = require('./ambienteHomologacao');
    if (ambienteResumo.ehOfertaSimulada(p) ||
        ambienteResumo.ehOfertaSimulada(item)) {
      const canon = ambienteResumo.ofertasSimuladas().find((o) =>
        o.id === String(p.id || item.id || ''));
      if (canon && ambienteResumo.ehHomologacao(opcoes && opcoes.env) &&
          Number(canon.preco || canon.price) > 0 &&
          aprovacaoDoItem(item) === 'simulacao-homologacao-' + canon.id &&
          (item.mensagemAprovada === canon.mensagemPronta ||
           p.mensagemAprovada === canon.mensagemPronta)) aprovadas++;
      continue;
    }
    const exige = Boolean(item.exigeNovaAprovacao || item.motivoNovaAprovacao ||
      p.exigeNovaAprovacao || p.motivoNovaAprovacao);
    if (exige) precisamNovaAprovacao++;
    else if (aprovacaoDoItem(item) &&
        (item.precoSnapshot || p.precoSnapshot) &&
        (item.mensagemAprovada || p.mensagemAprovada)) aprovadas++;
  }
  return { total: fila.length, selecionadas, aprovadas, precisamNovaAprovacao };
}

function snapshotsIguaisFila(a, b) {
  try { return require('./envioSeguro').snapshotsIguais(a, b); }
  catch (e) { return JSON.stringify(a) === JSON.stringify(b); }
}

// Exibicao nasce do snapshot (fonte unica): campos legados de preco/
// Pix/link/mensagem divergentes nunca vencem o snapshot registrado.
function limparTituloProduto(titulo) {
  return String(titulo || '')
    .replace(/\s*[-–—|]\s*R\$\s*[\d.]+(?:,\d{2})?\s*$/i, '')
    .replace(/\s+R\$\s*[\d.]+(?:,\d{2})?\s*$/i, '').trim();
}
function tituloMaisCompleto(candidatos) {
  const lista = (candidatos || []).map(limparTituloProduto).filter(Boolean);
  if (!lista.length) return '';
  return lista.sort((a, b) => b.length - a.length)[0];
}
function aplicarSnapshotNaExibicao(alvo, snap, mensagem) {
  if (!alvo || !snap) return;
  const titulo = tituloMaisCompleto([
    alvo.productName, alvo.titulo, alvo.nome, snap.titulo,
    mensagem && String(mensagem).split('\n')[0].replace(/\*/g, '')
  ]);
  if (titulo) {
    alvo.titulo = titulo; alvo.nome = titulo; alvo.productName = titulo;
  }
  const motor = require('./precoMotor');
  const rotulos = motor.rotulosSnapshot(snap);
  alvo.precoSnapshot = JSON.parse(JSON.stringify(snap));
  alvo.precoCentavos = snap.precoCentavos;
  alvo.precoOriginalCentavos = snap.precoOriginalCentavos;
  alvo.preco = snap.precoCentavos != null ? snap.precoCentavos / 100 : alvo.preco;
  alvo.price = alvo.preco;
  alvo.precoOriginal = snap.precoOriginalCentavos != null
    ? snap.precoOriginalCentavos / 100 : null;
  alvo.precoAntigo = alvo.precoOriginal;
  alvo.condicaoPagamento = snap.condicaoPagamento || null;
  alvo.precoAlternativo = snap.precoAlternativoCentavos != null
    ? snap.precoAlternativoCentavos / 100 : null;
  alvo.parcelas = snap.condicaoPagamento && snap.condicaoPagamento.parcelas
    ? { quantidade: snap.condicaoPagamento.parcelas.quantidade,
        valor: snap.condicaoPagamento.parcelas.valorCentavos / 100,
        valorCentavos: snap.condicaoPagamento.parcelas.valorCentavos,
        semJuros: snap.condicaoPagamento.parcelas.semJuros === true }
    : null;
  alvo.percentualOff = snap.percentualOff || null;
  alvo.erroPreco = snap.erroPreco || null;
  alvo.rotuloPreco = rotulos.rotuloPreco;
  alvo.rotuloDe = rotulos.rotuloDe;
  alvo.rotuloAlternativo = rotulos.rotuloAlternativo;
  if (snap.linkAfiliado) {
    alvo.linkAfiliado = snap.linkAfiliado;
    alvo.link = snap.linkAfiliado;
    if (snap.marketplace === 'shopee') alvo.offerLink = snap.linkAfiliado;
  }
  alvo.dadosComerciais = {
    precoCentavos: snap.precoCentavos,
    precoOriginalCentavos: snap.precoOriginalCentavos,
    percentualOff: snap.percentualOff || null,
    tipoPreco: snap.tipoPreco || 'por',
    faixaCentavos: snap.faixaCentavos || null,
    precoAlternativoCentavos: snap.precoAlternativoCentavos || null,
    condicaoPagamento: snap.condicaoPagamento || null,
    erroPreco: snap.erroPreco || null,
    rotuloPreco: rotulos.rotuloPreco, rotuloDe: rotulos.rotuloDe,
    rotuloAlternativo: rotulos.rotuloAlternativo,
    mensagem: mensagem || null
  };
  if (mensagem) {
    alvo.mensagemProposta = mensagem;
    alvo.mensagemPronta = mensagem;
    alvo.mensagemPreview = mensagem;
  }
}
function snapshotLegadoCorrigido(p, snap) {
  if (!p || !snap) return snap;
  const dados = p.dadosComerciais || {};
  const corrigido = JSON.parse(JSON.stringify(snap));
  const dadosCentavos = Number.isInteger(dados.precoCentavos)
    ? dados.precoCentavos
    : (Number.isInteger(p.precoCentavos) ? p.precoCentavos : null);
  const condDados = Object.prototype.hasOwnProperty.call(dados, 'condicaoPagamento')
    ? dados.condicaoPagamento : (p.condicaoPagamento || null);
  // Legado truncado: snapshot em reais inteiros + Pix, enquanto
  // dados/p preservam centavos e ausencia de Pix (Edge 1799,10).
  if (dadosCentavos != null && snap.precoCentavos != null &&
      dadosCentavos !== snap.precoCentavos &&
      Math.floor(dadosCentavos / 100) * 100 === snap.precoCentavos) {
    corrigido.precoCentavos = dadosCentavos;
  }
  if (snap.condicaoPagamento && !condDados &&
      (dados.precoCentavos != null || p.precoCentavos != null ||
       dados.rotuloPreco || p.rotuloPreco)) {
    corrigido.condicaoPagamento = null;
    corrigido.precoAlternativoCentavos = null;
  }
  const titulo = tituloMaisCompleto([
    p.productName, p.titulo, p.nome, snap.titulo]);
  if (titulo) corrigido.titulo = titulo;
  return corrigido;
}
const FONTES_SNAPSHOT_PROVADAS = ['pagina-ml-bloco','pagina-ml','json-ml-bloco','api-ml-item','hub-ml-card','hub-ml-item-exato','hub-ml-cookie-item-exato','hub-ml-titulo-exato','oauth-ml-item-exato','oauth-ml-multiget-exato','oauth-ml-busca-item-exato','oauth-ml-catalogo-exato','oauth-ml-catalogo-oferta-exata','reconfirmacao-operacional-ml','shopee-api','shopee-api-reconfirmacao','amazon-api','simulacao-homologacao'];
function fonteSnapshot(snap) {
  return String(snap && (snap.fonte || snap.fontePreco ||
    (snap.condicaoPagamento && snap.condicaoPagamento.fonte)) || '').toLowerCase();
}
function snapshotMlSemFonte(snap) {
  return Boolean(snap && snap.marketplace === 'mercadolivre' &&
    !fonteSnapshot(snap));
}
function snapshotSemProveniencia(snap) {
  if (!snap) return false;
  // De e condicao tem provas distintas: De estruturado do mesmo
  // anuncio (fonteDe) prova o De; Pix/parcelas exigem fonte + horario.
  // Item novo do garimpo (hub-ml-card + consultadoEm) nao e legado.
  const deSemProva = snap.precoOriginalCentavos != null &&
    !FONTES_SNAPSHOT_PROVADAS.includes(
      String(snap.fonteDe || fonteSnapshot(snap) || '').toLowerCase());
  const condSemProva = Boolean(snap.condicaoPagamento) &&
    !(FONTES_SNAPSHOT_PROVADAS.includes(fonteSnapshot(snap)) && snap.consultadoEm);
  return deSemProva || condSemProva;
}
function snapshotLegadoSemProvenienciaCorrigido(p, snap) {
  let corrigido = snapshotLegadoCorrigido(p, snap);
  corrigido = JSON.parse(JSON.stringify(corrigido));
  corrigido.condicaoPagamento = null;
  corrigido.precoAlternativoCentavos = null;
  if (!FONTES_SNAPSHOT_PROVADAS.includes(
      String(snap.fonteDe || fonteSnapshot(snap) || '').toLowerCase())) {
    corrigido.precoOriginalCentavos = null;
    corrigido.percentualOff = null;
  }
  return corrigido;
}
function divergenciaLegadoSnapshot(p, snap) {
  if (!p || !snap || snap.precoCentavos == null) return false;
  const dados = p.dadosComerciais || {};
  const condSnap = snap.condicaoPagamento || null;
  const condDados = Object.prototype.hasOwnProperty.call(dados, 'condicaoPagamento')
    ? dados.condicaoPagamento : (p.condicaoPagamento || null);
  if (Boolean(condSnap) !== Boolean(condDados)) return true;
  if (dados.precoCentavos != null &&
      Number(dados.precoCentavos) !== Number(snap.precoCentavos)) return true;
  if (p.precoCentavos != null &&
      Number(p.precoCentavos) !== Number(snap.precoCentavos)) return true;
  const tituloP = tituloMaisCompleto([p.productName, p.titulo, p.nome]);
  if (tituloP && snap.titulo && tituloP.length > String(snap.titulo).length + 8 &&
      tituloP.toLowerCase().startsWith(String(snap.titulo).toLowerCase().slice(0, 24))) return true;
  return false;
}

async function sanearAprovacoes(itens, usuario, opcoes) {
  const registro = require('./registroOperacional');
  const ambiente = require('./ambienteHomologacao');
  const saida = [];
  for (const bruto of Array.isArray(itens) ? itens : []) {
    if (!bruto || typeof bruto !== 'object') { saida.push(bruto); continue; }
    const item = JSON.parse(JSON.stringify(bruto));
    // Fixture do servidor e canonica: versao antiga na fila (sem
    // snapshot/rotulos) e substituida pela atual, para card, resumo
    // e payload dizerem o mesmo preco/status. Sem aprovacao real.
    const simCanon = ambiente.ofertasSimuladas().find((o) =>
      o.id === String((produtoDoItem(item) || {}).id || item.id || ''));
    if (simCanon && (ambiente.ehOfertaSimulada(produtoDoItem(item)) ||
        ambiente.ehOfertaSimulada(item) ||
        /^\[SIMULAÇÃO\]/.test(String(produtoDoItem(item).titulo || '')))) {
      const canon = JSON.parse(JSON.stringify(simCanon));
      // OS-002: aprovacao explicita da fixture em homologacao precisa
      // sobreviver ao salvamento/rerender para agendar a simulacao.
      // So preserva a aprovacao exata canonica (id + mensagem + preco);
      // mensagem/id fabricados, sem preco ou fora de homologacao
      // continuam resetados, sem aprovacao real.
      const produtoAntes = produtoDoItem(item);
      const aprovacaoSimulada = ambiente.ehHomologacao(opcoes && opcoes.env) &&
        Number(canon.preco || canon.price) > 0 &&
        aprovacaoDoItem(item) === 'simulacao-homologacao-' + canon.id &&
        (item.mensagemAprovada === canon.mensagemPronta ||
         produtoAntes.mensagemAprovada === canon.mensagemPronta);
      const aprovadoEmAntes = item.aprovadoEm || produtoAntes.aprovadoEm || null;
      item.p = canon; item.oferta = canon; item.titulo = canon.titulo;
      item.msg = canon.mensagemPronta; item.mensagem = canon.mensagemPronta;
      item.simuladaHomologacao = true;
      item.simulado = true;
      delete item.exigeNovaAprovacao; delete item.motivoNovaAprovacao;
      delete item.motivo;
      if (aprovacaoSimulada) {
        item.estado = 'aprovada'; item.etapaOferta = 'aprovada';
        item.aprovacaoId = 'simulacao-homologacao-' + canon.id;
        item.mensagemAprovada = canon.mensagemPronta;
        canon.aprovacaoId = item.aprovacaoId;
        canon.mensagemAprovada = canon.mensagemPronta;
        canon.etapaOferta = 'aprovada';
        if (aprovadoEmAntes) {
          item.aprovadoEm = aprovadoEmAntes;
          canon.aprovadoEm = aprovadoEmAntes;
        } else {
          delete item.aprovadoEm;
        }
      } else {
        item.estado = 'pendente';
        delete item.aprovacaoId; delete item.mensagemAprovada;
        delete item.aprovadoEm;
        if (item.etapaOferta === 'aprovada') item.etapaOferta = 'coletada';
      }
      saida.push(item); continue;
    }
    const p = produtoDoItem(item);
    const alvos = [item, p, item.oferta].filter((x, i, arr) => x && typeof x === 'object' && arr.indexOf(x) === i);
    // Servidor impede processamento sem titularidade comprovada:
    // mesmo se o cliente contornar a selecao do Garimpo e salvar o
    // item, ele entra desmarcado, em revisao e sem aprovacao valida.
    if (p.titularidadeComprovada === false ||
        item.titularidadeComprovada === false ||
        p.selecionavel === false || item.selecionavel === false ||
        /^Não selecionável/i.test(String(p.motivoBloqueio || item.motivoBloqueio || ''))) {
      item.selecionada = false;
      for (const alvo of alvos) {
        alvo.titularidadeComprovada = false;
        alvo.selecionavel = false;
        alvo.motivoBloqueio = alvo.motivoBloqueio ||
          ('Não selecionável: ' + (alvo.motivoTitularidade ||
            'titularidade do link não comprovada nesta conta.'));
        alvo.exigeNovaAprovacao = true;
        alvo.motivoNovaAprovacao = 'titularidade_nao_comprovada';
        delete alvo.aprovacaoId;
        delete alvo.mensagemAprovada;
        if (alvo.etapaOferta === 'aprovada') alvo.etapaOferta = 'coletada';
      }
      item.motivo = p.motivoTitularidade ||
        'Titularidade do link não comprovada nesta conta; oferta bloqueada.';
      saida.push(item); continue;
    }
    // Flag de simulacao fabricada nao sobrevive ao salvamento.
    if (!ambiente.ehOfertaSimulada(p) && !ambiente.ehOfertaSimulada(item)) {
      for (const alvo of alvos) {
        if (alvo.simuladaHomologacao === true) delete alvo.simuladaHomologacao;
        if (alvo.simulado === true) delete alvo.simulado;
        if (alvo.origem === 'simulacao-homologacao') delete alvo.origem;
      }
    }
    const aprovacaoId = aprovacaoDoItem(item);
    let aprovacaoComprovada = false;
    const produtoOriginal = JSON.parse(JSON.stringify(p || {}));
    const snapshot = item.precoSnapshot || p.precoSnapshot || null;
    const mensagem = item.mensagemAprovada || p.mensagemAprovada || null;
    if (aprovacaoId || mensagem || (snapshot && item.etapaOferta === 'aprovada')) {
      let comprovada = false;
      let registroAprovacao = null;
      if (aprovacaoId) {
        try {
          const reg = await registro.buscarAprovacao(aprovacaoId, opcoes);
          // Item e produto aninhado podem divergir entre si (ex.: item
          // com snapshot antigo, p com o aprovado). So comprova se
          // ALGUM par apresentado conferir EXATAMENTE com o registro
          // do servidor (usuario+mensagem+snapshot); fabricado sem
          // registro identico continua apagado abaixo.
          const snapshots = [item.precoSnapshot, p.precoSnapshot].filter(Boolean);
          const mensagens = [item.mensagemAprovada, p.mensagemAprovada].filter(Boolean);
          comprovada = Boolean(reg && reg.usuario === usuario &&
            mensagens.some((m) => m === reg.mensagem) &&
            snapshots.some((snap) => snapshotsIguaisFila(reg.snapshot, snap)));
          if (comprovada) { registroAprovacao = reg; aprovacaoComprovada = true; }
        } catch (e) { comprovada = false; }
      }
      if (comprovada) {
        // Registro do servidor e a fonte: normaliza item e produto
        // para o snapshot/mensagem aprovados e limpa exigencia
        // obsoleta (ex.: enriquecimento_apos_aprovacao marcado num
        // salvamento anterior sem enriquecer). Sem isso a aprovacao
        // registrada sumia do resumo (0 aprovadas).
        for (const alvo of alvos) {
          alvo.aprovacaoId = aprovacaoId;
          alvo.precoSnapshot = JSON.parse(JSON.stringify(registroAprovacao.snapshot));
          alvo.mensagemAprovada = registroAprovacao.mensagem;
          if (registroAprovacao.aprovadoEm) alvo.aprovadoEm = registroAprovacao.aprovadoEm;
          alvo.aprovadoPor = usuario;
          alvo.etapaOferta = 'aprovada';
          delete alvo.exigeNovaAprovacao;
          delete alvo.motivoNovaAprovacao;
          aplicarSnapshotNaExibicao(alvo, registroAprovacao.snapshot,
            registroAprovacao.mensagem);
        }
        item.msg = registroAprovacao.mensagem;
        item.mensagem = registroAprovacao.mensagem;
        if (snapshotSemProveniencia(registroAprovacao.snapshot) ||
            snapshotMlSemFonte(registroAprovacao.snapshot)) {
          // Aprovacao antiga registrada sem fonte/horario comprovados:
          // Pix/De nao sao prova. Volta para revisao com proposta sem
          // Pix (e sem De se a fonte nao for provada), restaurando
          // centavos/titulo mais completos quando existirem no item.
          const corrigido = snapshotLegadoSemProvenienciaCorrigido(
            produtoOriginal, registroAprovacao.snapshot);
          const proposta = require('./precoMotor').montarMensagem(corrigido);
          for (const alvo of alvos) {
            aplicarSnapshotNaExibicao(alvo, corrigido, proposta);
            alvo.msg = proposta; alvo.mensagem = proposta;
            alvo.exigeNovaAprovacao = true;
            alvo.motivoNovaAprovacao = 'snapshot_legado_sem_proveniencia';
            if (alvo.etapaOferta === 'aprovada') alvo.etapaOferta = 'coletada';
            delete alvo.mensagemAprovada;
          }
          item.msg = proposta; item.mensagem = proposta;
          item.motivo = 'Aprovação antiga sem origem comprovada do preço/condição; ' +
            'confira a mensagem corrigida e aprove novamente após nova leitura.';
        } else if (divergenciaLegadoSnapshot(produtoOriginal, registroAprovacao.snapshot)) {
          const corrigido = snapshotLegadoCorrigido(produtoOriginal, registroAprovacao.snapshot);
          const proposta = require('./precoMotor').montarMensagem(corrigido);
          for (const alvo of alvos) {
            aplicarSnapshotNaExibicao(alvo, corrigido, proposta);
            alvo.msg = proposta; alvo.mensagem = proposta;
            alvo.exigeNovaAprovacao = true;
            alvo.motivoNovaAprovacao = 'snapshot_legado_divergente';
            delete alvo.mensagemAprovada;
          }
          item.msg = proposta; item.mensagem = proposta;
          item.motivo = 'Preço/condição/título antigos divergiam do snapshot; ' +
            'confira a mensagem corrigida e aprove novamente.';
        } else {
          // Aprovacao comprovada e limpa: aviso legado obsoleto some;
          // motivo de erro de envio (outro texto) permanece.
          const avisoLegado = /sem origem comprovada|proveniência legada|preço\/condição antigos/i;
          for (const alvo of alvos) {
            if (avisoLegado.test(String(alvo.motivo || ''))) delete alvo.motivo;
            if (avisoLegado.test(String(alvo.motivoBloqueio || ''))) {
              delete alvo.motivoBloqueio;
            }
          }
          if (avisoLegado.test(String(item.motivo || ''))) delete item.motivo;
        }
      } else {
        if (snapshot && divergenciaLegadoSnapshot(produtoOriginal, snapshot)) {
          const corrigido = snapshotLegadoCorrigido(produtoOriginal, snapshot);
          const proposta = require('./precoMotor').montarMensagem(corrigido);
          for (const alvo of alvos) {
            aplicarSnapshotNaExibicao(alvo, corrigido, proposta);
            alvo.msg = proposta; alvo.mensagem = proposta;
          }
          item.msg = proposta; item.mensagem = proposta;
          item.motivo = 'Preço/condição/título antigos divergiam do snapshot; confira a mensagem corrigida e aprove novamente.';
        }
        for (const alvo of alvos) {
          delete alvo.aprovacaoId;
          delete alvo.mensagemAprovada;
          delete alvo.aprovadoEm;
          delete alvo.aprovadoPor;
          if (alvo.etapaOferta === 'aprovada') alvo.etapaOferta = 'coletada';
          if (alvo.estado === 'aprovada') alvo.estado = 'pendente';
          alvo.exigeNovaAprovacao = true;
          alvo.motivoNovaAprovacao = 'aprovacao_nao_comprovada';
        }
      }
    }
    const legadoSemProveniencia = Boolean(!aprovacaoComprovada && snapshot &&
      item.motivoNovaAprovacao !== 'snapshot_legado_sem_proveniencia' &&
      (snapshotSemProveniencia(snapshot) || snapshotMlSemFonte(snapshot)));
    if (legadoSemProveniencia) {
      const corrigido = snapshotLegadoSemProvenienciaCorrigido(produtoOriginal, snapshot);
      const proposta = require('./precoMotor').montarMensagem(corrigido);
      for (const alvo of alvos) {
        aplicarSnapshotNaExibicao(alvo, corrigido, proposta);
        alvo.msg = proposta; alvo.mensagem = proposta;
        alvo.exigeNovaAprovacao = true;
        alvo.motivoNovaAprovacao = 'snapshot_legado_sem_proveniencia';
        if (alvo.etapaOferta === 'aprovada') alvo.etapaOferta = 'coletada';
        delete alvo.mensagemAprovada;
      }
      item.motivo = 'Preço/condição sem origem comprovada; confira a mensagem corrigida e aprove novamente após nova leitura.';
    }
    if (!aprovacaoId && snapshot && !legadoSemProveniencia && !divergenciaLegadoSnapshot(produtoOriginal, snapshot) &&
        item.motivoNovaAprovacao === 'snapshot_legado_divergente') {
      for (const alvo of alvos) { delete alvo.exigeNovaAprovacao; delete alvo.motivoNovaAprovacao; }
    }
    if (!aprovacaoId && snapshot && divergenciaLegadoSnapshot(produtoOriginal, snapshot)) {
      // Legado divergente: snapshot manda na exibicao e a oferta
      // volta para revisao explicita, sem inventar Pix nem truncar
      // centavos a partir de campos velhos.
      const corrigido = snapshotLegadoCorrigido(produtoOriginal, snapshot);
      const proposta = require('./precoMotor').montarMensagem(corrigido);
      for (const alvo of alvos) {
        aplicarSnapshotNaExibicao(alvo, corrigido, proposta);
        alvo.msg = proposta; alvo.mensagem = proposta;
        alvo.exigeNovaAprovacao = true;
        alvo.motivoNovaAprovacao = 'snapshot_legado_divergente';
      }
      item.motivo = 'Preço/condição antigos divergiam do snapshot; ' +
        'confira a mensagem e aprove novamente.';
    }
    saida.push(item);
  }
  return saida;
}

// Estado unico aprovacao x simulacao: se a reconfirmacao operacional
// nao comprova identidade/preco/condicao do item aprovado, a aprovacao
// NAO continua valendo na fila. O item volta para revisao (sem
// aprovacaoId/mensagemAprovada), com motivo acionavel; reaprovando, o
// servidor reconfirma de novo ou mantem em revisao. Auditoria original
// da aprovacao permanece no registro; nada e apagado de la.
// Ausencia de evidencia na reconfirmacao (identidade/preco nao
// lidos agora, timeout, rede) e TRANSITORIO: bloqueia esta
// simulacao/envio, mas nao apaga aprovacao ja comprovada no
// servidor. So divergencia comprovada rebaixa para revisao.
const CODIGOS_TRANSITORIOS_RECONFIRMACAO = new Set([
  'identidade_nao_confirmada', 'reconfirmacao_sem_evidencia',
  'preco_nao_encontrado', 'produto_exato_nao_recuperado_hub',
  'reconfirmacao_timeout_simulacao', 'reconfirmacao_timeout',
  'timeout', 'rede', 'indisponivel', 'marketplace_indisponivel'
]);
const CODIGOS_REBAIXA_REVISAO = new Set([
  'identidade_divergente',
  'exige_nova_aprovacao',
  'condicao_nao_reconfirmada', 'link_nao_reconfirmado',
  'preco_mudou', 'aprovacao_divergente'
]);
function rebaixarAprovacoesReconfirmacao(itens, resultados) {
  const fila = (Array.isArray(itens) ? itens : []).map((i) =>
    JSON.parse(JSON.stringify(i)));
  const rebaixadas = [];
  for (const r of Array.isArray(resultados) ? resultados : []) {
    if (!r || !r.aprovacaoId) continue;
    const codigo = String(r.codigo || r.status || '');
    if (CODIGOS_TRANSITORIOS_RECONFIRMACAO.has(codigo) ||
        r.transitorio === true) continue;
    if (!CODIGOS_REBAIXA_REVISAO.has(codigo) &&
        r.exigeNovaAprovacao !== true) continue;
    const item = fila.find((i) => aprovacaoDoItem(i) === r.aprovacaoId);
    if (!item) continue;
    const p = produtoDoItem(item);
    const alvos = [item, p, item.oferta].filter((x, i, arr) =>
      x && typeof x === 'object' && arr.indexOf(x) === i);
    const snap = item.precoSnapshot || p.precoSnapshot || null;
    const proposta = snap
      ? require('./precoMotor').montarMensagem(snap) : null;
    for (const alvo of alvos) {
      delete alvo.aprovacaoId;
      delete alvo.aprovacaoVersao;
      delete alvo.mensagemAprovada;
      delete alvo.aprovadoEm;
      delete alvo.aprovadoPor;
      alvo.etapaOferta = 'coletada';
      alvo.exigeNovaAprovacao = true;
      alvo.motivoNovaAprovacao = 'reconfirmacao_falhou:' +
        (codigo || 'exige_nova_aprovacao');
      if (proposta) { alvo.msg = proposta; alvo.mensagem = proposta; }
    }
    if (item.estado === 'aprovada') item.estado = 'pendente';
    item.motivo = 'A reconfirmação operacional não comprovou a ' +
      'identidade/preço deste anúncio, então a aprovação anterior ' +
      'não vale mais e a oferta voltou para revisão. Toque Aprovar ' +
      'para reconfirmar o anúncio exato; se não comprovar, ela ' +
      'permanece em revisão. Nenhum semelhante foi usado.' +
      (r.motivoDetalhe || r.motivo ? ' Motivo: ' +
        String(r.motivoDetalhe || r.motivo) : '');
    rebaixadas.push(r.aprovacaoId);
  }
  return { fila, rebaixadas };
}

function criarRepositorioMemoria() {
  const porUsuario = new Map();
  return {
    fonte: 'memoria',
    async carregar(usuario) {
      const registro = porUsuario.get(usuario);
      const fila = limparFila(registro ? registro.fila : []);
      const versoesPorPosicao = {};
      fila.forEach((item, posicao) => {
        versoesPorPosicao[posicao] = registro ? registro.atualizadoEm : null;
      });
      return {
        fila,
        atualizadoEm: registro ? registro.atualizadoEm : null,
        versoesPorPosicao
      };
    },
    async atualizarItemCAS(usuario, posicao, item, baseAtualizadoEm) {
      const registro = porUsuario.get(usuario);
      if (!registro || registro.atualizadoEm !== baseAtualizadoEm ||
          !registro.fila[posicao]) return { ok: false, conflito: true };
      const fila = limparFila(registro.fila);
      fila[posicao] = JSON.parse(JSON.stringify(item));
      const atualizadoEm = new Date().toISOString();
      porUsuario.set(usuario, { fila: limparFila(fila), atualizadoEm });
      return { ok: true, atualizadoEm };
    },
    async salvar(usuario, itens, atualizadoEmForcado) {
      const fila = limparFila(itens);
      const atualizadoEm = atualizadoEmForcado || new Date().toISOString();
      porUsuario.set(usuario, { fila, atualizadoEm });
      return { fila, atualizadoEm };
    }
  };
}

function configuracaoSupabase(opcoes) {
  const env = (opcoes && opcoes.env) || process.env;
  // Normaliza sufixo /rest/v1 (senao /rest/v1/rest/v1/... = 404) e usa
  // somente service_role: a tabela tem RLS sem policy publica.
  const url = require('./supabaseUrl').normalizarUrlSupabase(env.SUPABASE_URL);
  const chave = String(env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  return url && chave ? { url, chave } : null;
}

function erroPersistenciaFila(erro) {
  const httpStatus = Number(erro && erro.httpStatus) || 0;
  const codigoSupabase = String((erro && erro.codigoSupabase) || '');
  const tabelaAusente = httpStatus === 404 ||
    /^(PGRST205|42P01)$/i.test(codigoSupabase) ||
    /fila_aprovadas.*(does not exist|not found|schema cache)/i.test(String(erro && erro.message || ''));
  const semPermissao = httpStatus === 401 || httpStatus === 403 ||
    /^42501$/i.test(codigoSupabase);
  const e = new Error(tabelaAusente
    ? 'A fila não foi salva: a tabela fila_aprovadas não existe neste ambiente. ' +
      'Aplique supabase/migrations/20261227_fila_aprovadas_homologacao.sql somente ' +
      'no Supabase de homologação e toque em “Salvar fila novamente”. ' +
      'As ofertas e a aprovação registrada continuam preservadas, sem duplicar.'
    : semPermissao
      ? 'A fila não foi salva: o servidor não tem permissão para acessar fila_aprovadas neste ambiente. ' +
        'Confira no Render de homologação se SUPABASE_URL aponta para o projeto de homologação e se ' +
        'SUPABASE_SERVICE_ROLE_KEY é a chave service_role desse mesmo projeto (valores não exibidos). ' +
        'As ofertas e a aprovação registrada continuam preservadas, sem duplicar.'
      : 'A fila não foi salva no servidor agora' +
      (httpStatus ? ' (HTTP ' + httpStatus + ')' : '') +
      '. As ofertas e a aprovação registrada continuam preservadas neste ' +
      'aparelho, sem duplicar; toque em “Salvar fila novamente”.');
  e.codigo = tabelaAusente ? 'fila_tabela_ausente'
    : semPermissao ? 'fila_supabase_sem_permissao' : 'fila_persistencia_indisponivel';
  e.status = 503;
  e.httpStatus = httpStatus || null;
  e.codigoSupabase = codigoSupabase || null;
  e.duravel = false;
  e.fonte = 'supabase';
  return e;
}

// Marcador de versao (tombstone): fila esvaziada continua tendo
// atualizadoEm duravel. Sem ele, carregar devolvia atualizadoEm=null
// e o cliente mesclava o localStorage inteiro de volta (ressurreicao
// de ofertas excluidas em outro aparelho, ocorrencia 31/12). Linha na
// mesma tabela, sem migration: posicao -1, item sinalizado, nunca
// entra na fila exibida nem conta como oferta.
const ID_MARCADOR_VERSAO = '__versao_fila__';
function ehMarcadorVersao(linha) {
  return linha && (linha.id === ID_MARCADOR_VERSAO ||
    (linha.item && linha.item.__versaoFila === true));
}
function criarRepositorioSupabase(opcoes) {
  const config = configuracaoSupabase(opcoes);
  if (!config) return null;
  const buscar = (opcoes && opcoes.fetch) || global.fetch;
  if (typeof buscar !== 'function') return null;
  const base = config.url + '/rest/v1/fila_aprovadas';
  const cabecalhos = {
    apikey: config.chave,
    Authorization: 'Bearer ' + config.chave,
    'Content-Type': 'application/json'
  };
  async function chamar(url, init) {
    const resposta = await buscar(url, Object.assign({}, init, {
      headers: Object.assign({}, cabecalhos, (init && init.headers) || {})
    }));
    if (!resposta.ok) {
      let detalhe = {};
      try { detalhe = await resposta.json(); } catch (e) {}
      const erro = new Error('fila_aprovadas HTTP ' + resposta.status +
        (detalhe && detalhe.message ? ': ' + String(detalhe.message).slice(0, 180) : ''));
      erro.httpStatus = resposta.status;
      erro.codigoSupabase = String((detalhe && detalhe.code) || '').slice(0, 32) || null;
      throw erro;
    }
    return resposta;
  }
  return {
    fonte: 'supabase',
    async carregar(usuario) {
      const url = base + '?usuario=eq.' + encodeURIComponent(usuario) +
        '&select=id,posicao,item,atualizado_em&order=posicao.asc';
      const resposta = await chamar(url, { method: 'GET' });
      const linhas = await resposta.json();
      const lista = Array.isArray(linhas) ? linhas : [];
      const atualizadoEm = lista.reduce(
        (maior, linha) => (!maior || linha.atualizado_em > maior ? linha.atualizado_em : maior),
        null
      );
      const versoesPorPosicao = {};
      // Marcador carrega os ids vigentes gravados no mesmo POST dos
      // itens: reinicio entre upsert e DELETE nao ressuscita obsoleto
      // (linha fora da lista do marcador e ignorada na leitura).
      const marcador = lista.find((linha) => ehMarcadorVersao(linha));
      const idsVigentes = marcador && marcador.item &&
        Array.isArray(marcador.item.ids) ? new Set(marcador.item.ids) : null;
      const itens = lista.filter((linha) => !ehMarcadorVersao(linha) &&
        (!idsVigentes || idsVigentes.has(linha.id)));
      itens.forEach((linha) => {
        versoesPorPosicao[linha.posicao] = linha.atualizado_em;
      });
      return { fila: limparFila(itens.map((linha) => linha.item)),
        atualizadoEm, versoesPorPosicao };
    },
    async atualizarItemCAS(usuario, posicao, item, baseAtualizadoEm) {
      const atualizadoEm = new Date().toISOString();
      const url = base + '?usuario=eq.' + encodeURIComponent(usuario) +
        '&posicao=eq.' + encodeURIComponent(posicao) +
        '&atualizado_em=eq.' + encodeURIComponent(baseAtualizadoEm || '');
      const resposta = await chamar(url, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({ item, posicao, atualizado_em: atualizadoEm })
      });
      const linhas = await resposta.json().catch(() => []);
      if (!Array.isArray(linhas) || !linhas.length) {
        return { ok: false, conflito: true };
      }
      return { ok: true, atualizadoEm };
    },
    async salvar(usuario, itens, atualizadoEmForcado) {
      const fila = limparFila(itens);
      const atualizadoEm = atualizadoEmForcado || new Date().toISOString();
      const linhas = fila.map((item, posicao) => ({
        usuario, id: idDoItem(item), posicao, item, atualizado_em: atualizadoEm
      }));
      linhas.push({ usuario, id: ID_MARCADOR_VERSAO, posicao: -1,
        item: { __versaoFila: true, ids: linhas.map((l) => l.id) },
        atualizado_em: atualizadoEm });
      if (linhas.length) {
        await chamar(base + '?on_conflict=usuario,id', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: JSON.stringify(linhas)
        });
      }
      const ids = linhas.map((linha) => '"' + linha.id + '"').join(',');
      const filtro = linhas.length
        ? '?usuario=eq.' + encodeURIComponent(usuario) + '&id=not.in.(' + ids + ')'
        : '?usuario=eq.' + encodeURIComponent(usuario);
      await chamar(base + filtro, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
      return { fila, atualizadoEm };
    }
  };
}

function erroConfiguracaoFilaHomologacao(opcoes) {
  const env = (opcoes && opcoes.env) || process.env;
  if (String(env.HOMOLOGACAO || '') !== '1') return null;
  // Ambiente publicado (Render) ou URL ja informada: config ausente/
  // invalida e erro explicito. Teste local sem Supabase continua
  // memoria sinalizada duravel:false, nunca sucesso duravel.
  if (String(env.RENDER || '') !== 'true' && !String(env.SUPABASE_URL || '').trim()) return null;
  const config = configuracaoSupabase(opcoes);
  if (!config) {
    const e = new Error('A fila não foi salva: Supabase de homologação não configurado no servidor. ' +
      'Confira SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY no Render de homologação (valores não exibidos). ' +
      'As ofertas continuam preservadas neste aparelho, sem duplicar.');
    e.codigo = 'fila_supabase_nao_configurado'; e.status = 503; e.duravel = false; e.fonte = 'supabase';
    return e;
  }
  const chave = config.chave;
  let papel = '';
  if (/^sb_secret_/.test(chave)) papel = 'service_role';
  else if (/^sb_publishable_/.test(chave)) papel = 'anon';
  else {
    try {
      const payload = JSON.parse(Buffer.from(chave.split('.')[1] || '', 'base64url').toString('utf8'));
      papel = String(payload.role || '');
    } catch (e) {}
  }
  if (papel && papel !== 'service_role') {
    const e = new Error('A fila não foi salva: a chave configurada no servidor não é service_role do Supabase de homologação. ' +
      'Corrija SUPABASE_SERVICE_ROLE_KEY no Render de homologação (valor não exibido). ' +
      'As ofertas continuam preservadas neste aparelho, sem duplicar.');
    e.codigo = 'fila_supabase_chave_invalida'; e.status = 503; e.duravel = false; e.fonte = 'supabase';
    return e;
  }
  return null;
}

function criarServicoFila(opcoes) {
  const memoria = criarRepositorioMemoria();
  const supabase = criarRepositorioSupabase(opcoes);
  const erroConfiguracao = erroConfiguracaoFilaHomologacao(opcoes);
  async function comFallback(operacao) {
    if (erroConfiguracao) throw erroConfiguracao;
    if (!supabase) return { valor: await operacao(memoria), fonte: 'memoria' };
    try {
      return { valor: await operacao(supabase), fonte: 'supabase' };
    } catch (erro) {
      // Sem sucesso falso: nao grava em memoria fingindo persistencia
      // nem devolve fila velha/vazia como se fosse a do servidor.
      throw erroPersistenciaFila(erro);
    }
  }
  // Trava por operador (processo unico): salvar/remover/rebaixar da
  // mesma fila nunca intercalam; a conciliação automatica nao
  // sobrescreve alteracao simultanea do operador.
  const travas = new Map();
  function comTrava(usuario, fn) {
    const anterior = travas.get(usuario) || Promise.resolve();
    const atual = anterior.then(fn, fn);
    travas.set(usuario, atual.catch(() => {}));
    return atual;
  }
  const servico = {
    async carregarFila(usuarioBruto) {
      const usuario = normalizarUsuario(usuarioBruto);
      if (!usuario) throw new Error('usuario invalido');
      const r = await comFallback((repo) => repo.carregar(usuario));
      if ((opcoes && opcoes.registroOpcoes) || process.env.SUPABASE_URL ||
          process.env.REGISTRO_OPERACIONAL_ARQUIVO) {
        r.valor.fila = await sanearAprovacoes(
          r.valor.fila, usuario, Object.assign({}, opcoes,
            opcoes && opcoes.registroOpcoes,
            { env: (opcoes && opcoes.env) ||
              (opcoes && opcoes.registroOpcoes && opcoes.registroOpcoes.env) }));
      }
      const duravel = r.fonte !== 'memoria';
      return {
        ok: duravel,
        usuario,
        fila: r.valor.fila,
        resumo: resumoFila(r.valor.fila, opcoes),
        atualizadoEm: r.valor.atualizadoEm || null,
        servidorAgora: new Date().toISOString(),
        // Vazia e sem versao: nunca sincronizada OU esvaziada antes
        // do tombstone. Cliente decide pela origem do local (legado
        // sem aprovacao migra; aprovado sincronizado nao ressuscita).
        semMarcador: r.fonte === 'supabase' && !r.valor.atualizadoEm &&
          !(r.valor.fila || []).length,
        versoesPorPosicao: r.valor.versoesPorPosicao || {},
        fonte: r.fonte,
        duravel,
        persistida: duravel,
        aviso: r.aviso || (duravel ? null : 'memoria_nao_duravel')
      };
    },
    async salvarFila(usuarioBruto, itens, opcoesSalvar) {
      return comTrava(normalizarUsuario(usuarioBruto) || '?',
        () => servico.__salvarFilaInterno(usuarioBruto, itens, opcoesSalvar));
    },
    async __salvarFilaInterno(usuarioBruto, itens, opcoesSalvar) {
      const usuario = normalizarUsuario(usuarioBruto);
      if (!usuario) throw new Error('usuario invalido');
      const base = opcoesSalvar && opcoesSalvar.baseAtualizadoEm;
      // Servidor e fonte oficial: existindo versao no servidor,
      // salvar sem base (aparelho que nunca sincronizou / desatualizado)
      // ou com base antiga e conflito, nunca sobrescrita silenciosa.
      // Chamadas internas do servidor passam a base lida (CAS).
      if (base || (opcoesSalvar && opcoesSalvar.exigirBase)) {
        const atual = await servico.carregarFila(usuario);
        const idsAtuais = (atual.fila || []).map((i) => idDoItem(i)).sort().join('|');
        const idsEnviados = limparFila(itens).map((i) => idDoItem(i)).sort().join('|');
        const retryIdempotente = !base && idsAtuais === idsEnviados;
        if (atual.atualizadoEm && !retryIdempotente &&
            (!base || atual.atualizadoEm > base)) {
          const erro = new Error('fila atualizada em outro aparelho');
          erro.codigo = 'FILA_DESATUALIZADA';
          erro.atual = atual;
          throw erro;
        }
      }
      // OS-001A ajuste CTO: _usuario vem da sessao (parametro do servidor), nunca do navegador.
      const itensCarimbados = (Array.isArray(itens) ? itens : []).map((item) => {
        if (!item || typeof item !== 'object') return item;
        const copia = Object.assign({}, item, { _usuario: usuario, usuario });
        if (copia.oferta && typeof copia.oferta === 'object') copia.oferta = Object.assign({}, copia.oferta, { _usuario: usuario, usuario });
        if (copia.p && typeof copia.p === 'object') copia.p = Object.assign({}, copia.p, { _usuario: usuario, usuario });
        return copia;
      });
      const saneados = await sanearAprovacoes(itensCarimbados, usuario, Object.assign({}, opcoes, opcoes && opcoes.registroOpcoes, opcoesSalvar, { env: (opcoesSalvar && opcoesSalvar.env) || (opcoes && opcoes.env) }));
      const relatorio = limparFilaComRelatorio(saneados);
      // Versao estritamente crescente: dois salvamentos no mesmo
      // milissegundo nao podem gerar a mesma base (CAS cego).
      let versao = new Date().toISOString();
      const baseVersao = base || (opcoesSalvar && opcoesSalvar.versaoAnterior);
      if (baseVersao && versao <= baseVersao) {
        versao = new Date(Date.parse(baseVersao) + 1).toISOString();
      }
      const r = await comFallback((repo) => repo.salvar(usuario, relatorio.fila, versao));
      await memoria.salvar(usuario, r.valor.fila, r.valor.atualizadoEm);
      const duravel = r.fonte !== 'memoria';
      return {
        ok: duravel,
        usuario,
        fila: r.valor.fila,
        resumo: resumoFila(r.valor.fila, opcoes),
        idsConfirmados: r.valor.fila.map((i) => i.idFila || idDoItem(i)),
        descartados: relatorio.descartados,
        limiteAtingido: relatorio.limiteAtingido,
        limiteItens: LIMITE_ITENS,
        duravel,
        persistida: duravel,
        atualizadoEm: r.valor.atualizadoEm || null,
        fonte: r.fonte,
        aviso: r.aviso || (duravel ? null : 'memoria_nao_duravel')
      };
    },
    // Rebaixamento pos-simulacao com CAS por item: relê a fila atual,
    // reaplica somente sobre a mesma aprovacao e atualiza apenas a
    // linha rebaixada se a versao lida ainda for a atual. Alteracao
    // concorrente em outro item (ou nova aprovacao do mesmo item)
    // nunca e sobrescrita; conflito relê e reaplica ate 4 vezes.
    async rebaixarAprovacoes(usuarioBruto, resultados) {
      return comTrava(normalizarUsuario(usuarioBruto) || '?',
        () => servico.__rebaixarInterno(usuarioBruto, resultados));
    },
    async __rebaixarInterno(usuarioBruto, resultados) {
      const usuario = normalizarUsuario(usuarioBruto);
      if (!usuario) throw new Error('usuario invalido');
      if (erroConfiguracao) throw erroConfiguracao;
      const repo = supabase || memoria;
      let atual = null;
      for (let tentativa = 0; tentativa < 4; tentativa++) {
        atual = await servico.carregarFila(usuario);
        const rebaixa = rebaixarAprovacoesReconfirmacao(
          atual.fila || [], resultados || []);
        if (!rebaixa.rebaixadas.length) {
          return Object.assign({}, atual, { rebaixadas: [] });
        }
        let conflito = false;
        for (const aprovacaoId of rebaixa.rebaixadas) {
          const posicao = (atual.fila || []).findIndex(
            (item) => aprovacaoDoItem(item) === aprovacaoId);
          if (posicao < 0) { conflito = true; break; }
          const novo = rebaixa.fila[posicao];
          const base = (atual.versoesPorPosicao &&
            atual.versoesPorPosicao[posicao]) || atual.atualizadoEm;
          let r;
          try {
            r = await repo.atualizarItemCAS(usuario, posicao, novo, base);
          } catch (erro) {
            if (supabase) throw erroPersistenciaFila(erro);
            throw erro;
          }
          if (!r || !r.ok) { conflito = true; break; }
        }
        if (!conflito) {
          const final = await servico.carregarFila(usuario);
          if (supabase) await memoria.salvar(usuario, final.fila);
          return Object.assign({}, final, {
            rebaixadas: rebaixa.rebaixadas
          });
        }
      }
      const erro = new Error('fila atualizada em outro aparelho');
      erro.codigo = 'FILA_DESATUALIZADA';
      erro.atual = atual;
      throw erro;
    },
    async removerEnviadas(usuarioBruto, resultados) {
      return comTrava(normalizarUsuario(usuarioBruto) || '?',
        () => servico.__removerEnviadasInterno(usuarioBruto, resultados));
    },
    // Conciliacao com CAS + releitura: se o operador alterou a fila
    // entre a leitura e a gravacao (outro aparelho/processo), relê a
    // fila nova e reaplica SO a remocao das enviadas confirmadas;
    // adicao/edicao simultanea nunca e sobrescrita nem perdida.
    async __removerEnviadasInterno(usuarioBruto, resultados) {
      let atual = null; let reconciliada = null; let salva = null;
      for (let tentativa = 0; tentativa < 4; tentativa++) {
        atual = await servico.carregarFila(usuarioBruto);
        reconciliada = reconciliarResultados(atual.fila, resultados);
        if (!reconciliada.removidas.length) {
          salva = atual; break;
        }
        try {
          salva = await servico.__salvarFilaInterno(atual.usuario,
            reconciliada.fila,
            atual.atualizadoEm ? { baseAtualizadoEm: atual.atualizadoEm } : null);
          break;
        } catch (e) {
          if (e.codigo !== 'FILA_DESATUALIZADA' || tentativa === 3) throw e;
        }
      }
      return {
        ok: salva.duravel,
        usuario: atual.usuario,
        fila: salva.fila,
        resumo: resumoFila(salva.fila),
        atualizadoEm: salva.atualizadoEm,
        removidas: reconciliada.removidas.map(tituloDoItem),
        fonte: salva.fonte,
        duravel: salva.duravel,
        persistida: salva.duravel,
        aviso: salva.aviso || null
      };
    }
  };
  return servico;
}

const servico = criarServicoFila();

module.exports = {
  LIMITE_ITENS,
  USUARIO_LEGADO,
  normalizarUsuario,
  tituloDoItem,
  estadoDoItem,
  idDoItem,
  limparFila,
  limparFilaComRelatorio,
  resumoFila,
  erroPersistenciaFila,
  sanearAprovacoes,
  rebaixarAprovacoesReconfirmacao,
  reconciliarResultados,
  pertenceAoUsuario,
  carregarFila: (usuario) => servico.carregarFila(usuario),
  salvarFila: (usuario, itens, opcoes) => servico.salvarFila(usuario, itens, opcoes),
  rebaixarAprovacoes: (usuario, resultados) => servico.rebaixarAprovacoes(usuario, resultados),
  removerEnviadas: (usuario, resultados) => servico.removerEnviadas(usuario, resultados),
  __test: { criarRepositorioMemoria, criarRepositorioSupabase, criarServicoFila }
};
