'use strict';

// Resumo claro do lote atual de um usuario para o painel.
// Fonte: itens de lote_itens do dono (ultimo _loteId; legado = hoje) +
// fila aprovada do servidor. Enviada confirmada nao fica na fila: ela
// aparece aqui como enviada/historico, pendente/erro/duvidosa permanece.

function tituloDoItem(item) {
  const oferta = (item && item.oferta) || {};
  const p = oferta.p || oferta;
  return String(p.productName || p.titulo || p.nome || oferta.titulo || '').trim();
}

function categoriaDoItem(item) {
  const oferta = (item && item.oferta) || {};
  const p = oferta.p || oferta;
  return String(p.categoria || p.category || oferta.categoria || 'outros').trim().toLowerCase();
}

function selecionarLoteAtual(itens, agora) {
  const lista = Array.isArray(itens) ? itens : [];
  const comLote = lista.filter((item) => item && item.oferta && item.oferta._loteId);
  if (comLote.length) {
    const ultimo = comLote.reduce((maior, item) => (
      String(item.oferta._loteId) > maior ? String(item.oferta._loteId) : maior
    ), '');
    return lista.filter((item) => item && item.oferta && String(item.oferta._loteId) === ultimo);
  }
  const dia = new Date(agora || Date.now()).toISOString().slice(0, 10);
  return lista.filter((item) => {
    const quando = item && (item.criado_em || item.atualizado_em || item.enviado_em);
    return quando && String(quando).slice(0, 10) === dia;
  });
}

function resumirLoteAtual(entrada) {
  const dados = entrada || {};
  const agora = dados.agora ? new Date(dados.agora) : new Date();
  const itens = selecionarLoteAtual(dados.itens, agora)
    .slice()
    .sort((a, b) => (Number(a.posicao || 0) - Number(b.posicao || 0)));
  const fila = Array.isArray(dados.fila) ? dados.fila : [];
  const selecionadasNaFila = fila.filter((item) => item && item.selecionada).length;
  const contagem = { enviada: 0, pendente: 0, enviando: 0, erro: 0, duvidosa: 0, simulada: 0, cancelado: 0, pausado: 0 };
  let ultimoEnvio = null;
  const lista = itens.map((item, indice) => {
    const status = String(item.status || 'pendente').toLowerCase();
    if (Object.prototype.hasOwnProperty.call(contagem, status)) contagem[status] += 1;
    const horario = item.enviado_em || item.atualizado_em || item.criado_em || null;
    if (status === 'enviada' && horario && (!ultimoEnvio || horario > ultimoEnvio)) ultimoEnvio = horario;
    return {
      posicao: Number(item.posicao != null ? item.posicao : indice) + 1,
      titulo: tituloDoItem(item),
      categoria: categoriaDoItem(item),
      status,
      horario,
      detalhe: item.detalhe || null
    };
  });
  // Denominador do lote atual = itens do lote. A fila selecionada
  // (ex.: ofertas preparadas para amanha) NAO entra: em 01/01/2027
  // isso exibiu 1/61 (1 enviada + 60 selecionadas de amanha) para um
  // lote de 40. Sem itens de lote, mantem a estimativa antiga.
  const totalSelecionado = itens.length
    ? itens.length
    : contagem.enviada + selecionadasNaFila;
  const concluidas = contagem.enviada;
  const intervaloSegundos = Number(dados.intervaloSegundos || 0) || null;
  const pendentes = contagem.pendente + contagem.enviando + contagem.pausado;
  let proximoEnvioEstimado = null;
  if (dados.processando && pendentes > 0 && intervaloSegundos) {
    const base = ultimoEnvio ? new Date(ultimoEnvio).getTime() : agora.getTime();
    proximoEnvioEstimado = new Date(Math.max(base + intervaloSegundos * 1000, agora.getTime())).toISOString();
  }
  return {
    usuario: dados.usuario || null,
    destino: dados.destino || null,
    conectado: !!dados.conectado,
    processando: !!dados.processando,
    pausado: !!dados.pausado,
    cancelado: !!dados.cancelado,
    totalSelecionado,
    total: totalSelecionado,
    quantidade: totalSelecionado,
    enviadas: contagem.enviada,
    pendentes,
    enviando: contagem.enviando,
    erros: contagem.erro,
    duvidosas: contagem.duvidosa,
    simuladas: contagem.simulada,
    progresso: {
      atual: concluidas,
      total: totalSelecionado,
      percentual: totalSelecionado ? Math.round((concluidas / totalSelecionado) * 100) : 0,
      texto: concluidas + '/' + totalSelecionado
    },
    ultimoEnvio,
    selecionadasNaFila,
    // Aviso de lote interrompido (01/01/2027: lote parou apos 1 envio
    // e so o CEO percebeu, 7 minutos depois, pela tela). Pendente sem
    // processamento apos ja ter enviado = interrompido, com motivo e
    // acao em portugues; nunca falha silenciosa.
    // V2 (CTO): tambem com ZERO envios. Pausa/cancelamento
    // voluntarios (dados.pausado/cancelado do status) nao sao
    // interrupcao; lote so com itens cancelados nao alerta.
    avisoInterrompido: (!dados.processando && pendentes > 0 &&
        itens.length > 0 && !dados.pausado && !dados.cancelado)
      ? {
          codigo: 'lote_interrompido',
          motivo: 'O lote parou de enviar: ' + contagem.enviada +
            ' enviada(s) e ' + pendentes + ' pendente(s), sem processamento.',
          acao: 'Confira o motivo de cada oferta pendente abaixo. ' +
            'Nao reenvie o lote inteiro para nao duplicar; retome ' +
            'somente as pendentes apos a correcao.'
        }
      : null,
    proximoEnvioEstimado,
    intervaloSegundos,
    limiteDiario: dados.limiteDiario != null ? Number(dados.limiteDiario) : null,
    contadorDiario: dados.contadorDiario != null ? Number(dados.contadorDiario) : null,
    enviadosHoje: dados.enviadosHoje != null ? Number(dados.enviadosHoje) : null,
    itens: lista
  };
}

module.exports = { selecionarLoteAtual, resumirLoteAtual, tituloDoItem };
