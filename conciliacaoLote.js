'use strict';
// OS-003 ajustes: retomada efetiva + conciliacao duravel no servidor.
// Logica pura/orquestracao com dependencias injetadas: o motor
// (whatsappAuto) liga as fontes reais (lote_itens, fila_aprovadas,
// Meus Links); os testes ligam fakes persistidos. Nenhuma regra
// comercial nova: pendente retoma, enviada/duvidosa nunca reenviam.
const { selecionarLoteAtual } = require('./loteAtual');

function donoDoItem(item) {
  return (item && (item.usuario ||
    (item.oferta && item.oferta._usuario))) || null;
}

// Seleciona, do lote atual do operador, exclusivamente os pendentes.
// Enviada/enviando/duvidosa/erro ficam preservados e contados, nunca
// entram na retomada. Item de outro operador nunca entra (isolamento).
// Separacao rigorosa real x simulado (OS-003 liberacao): modo vem do
// item gravado (_modo), do destino de simulacao, do status simulada ou
// da oferta simulada do servidor; destino @g.us e real. Sem prova =
// 'desconhecido' e NUNCA entra em nenhuma retomada (legado so entra
// apos prova por chave no motor, que carimba _modo antes de selecionar).
function modoDoItem(item) {
  const oferta = (item && item.oferta) || {};
  if (oferta._modo === 'real' || oferta._modo === 'simulacao') return oferta._modo;
  if (oferta._simulacao === true) return 'simulacao';
  const destino = String(oferta._destinoJid || '');
  if (destino === 'homologacao-simulacao') return 'simulacao';
  if (String((item && item.status) || '').toLowerCase() === 'simulada') return 'simulacao';
  try { if (require('./ambienteHomologacao').ehOfertaSimulada(oferta)) return 'simulacao'; } catch (e) {}
  if (/@g\.us$/.test(destino)) return 'real';
  return 'desconhecido';
}
function selecionarPendentesRetomada(itens, usuario, modoPedido) {
  const modo = modoPedido === 'simulacao' ? 'simulacao' : 'real';
  const dono = String(usuario || '').trim();
  const doUsuario = (Array.isArray(itens) ? itens : [])
    .filter((item) => {
      const d = donoDoItem(item);
      return (!d || d === dono) && modoDoItem(item) === modo;
    });
  const lote = selecionarLoteAtual(doUsuario)
    .slice()
    .sort((a, b) => (Number(a.posicao || 0) - Number(b.posicao || 0)));
  const contagem = { pendente: 0, enviada: 0, enviando: 0, duvidosa: 0, erro: 0, simulada: 0 };
  const pendentes = [];
  for (const item of lote) {
    const status = String(item.status || 'pendente').toLowerCase();
    if (Object.prototype.hasOwnProperty.call(contagem, status)) contagem[status] += 1;
    if (status === 'pendente' && donoDoItem(item) === dono) pendentes.push(item);
  }
  return {
    loteId: lote.length && lote[0].oferta ? (lote[0].oferta._loteId || null) : null,
    totalLote: lote.length,
    pendentes,
    contagem,
    duvidosasPreservadas: contagem.duvidosa,
    enviadasPreservadas: contagem.enviada,
    modo,
    // Pendentes de outro modo/desconhecidos: contados, nunca misturados.
    pendentesForaDoModo: (Array.isArray(itens) ? itens : []).filter((item) =>
      donoDoItem(item) === dono &&
      String(item.status || '').toLowerCase() === 'pendente' &&
      modoDoItem(item) !== modo).length
  };
}

// Distincao pre-transporte x pos-transporte (fechamento 656fc66):
// so falha comprovadamente anterior ao transporte pode voltar a
// pendente. Transporte iniciado, persistencia apos envio confirmado
// ou erro desconhecido (pode ter entregue) = duvidosa, nunca
// pendente automatico (reenvio duplicado).
const CODIGOS_PRE_TRANSPORTE = new Set([
  'limite_diario', 'reserva_contador_falhou', 'oferta_nao_aprovada',
  'aprovacao_divergente', 'aprovacao_nao_registrada', 'destino_invalido',
  'destino_retomada_nao_comprovado', 'whatsapp_desconectado',
  'aceite_risco_ausente', 'operador_nao_oficial', 'bloqueio_global_disparos',
  'cupom_nao_comprovado', 'exige_nova_aprovacao', 'identidade_nao_confirmada',
  'isolamento_usuario', 'link_afiliado_nao_comprovado',
  'link_nao_reconfirmado', 'payload_divergente',
  'reconfirmacao_sem_evidencia', 'sem_usuario', 'sem_verificador',
  'PAUSADO_ANTES_DO_ENVIO', 'CANCELADO_ANTES_DO_ENVIO', 'pausado', 'cancelado'
]);
function classificarFalhaEnvio(erro) {
  if (!erro) return 'duvidosa';
  if (erro.transporteIniciado === true || erro.persistenciaAposEnvio === true ||
      erro.status === 'duvidosa' || erro.codigo === 'envio_duvidoso') {
    return 'duvidosa';
  }
  if (erro.transporteIniciado === false) return 'pre_transporte';
  return CODIGOS_PRE_TRANSPORTE.has(String(erro.codigo || ''))
    ? 'pre_transporte' : 'duvidosa';
}

// Registro duravel correto do agendamento: os itens confirmados vivem
// em agendamentos_lote.ofertas (status enviada), nao em lote_itens.
// Mapeia somente enviadas reais do dono para a conciliacao; simulada
// fica fora (modo simulacao e filtrado em conciliarEnviadas).
function itensEnviadosDoAgendamento(agendamento) {
  const ag = agendamento || {};
  const simulado = ag.destino_jid === 'homologacao-simulacao';
  return (Array.isArray(ag.ofertas) ? ag.ofertas : [])
    .filter((item) => String(item && item.status || '').toLowerCase() === 'enviada')
    .map((item) => ({
      status: 'enviada',
      usuario: ag.usuario || null,
      enviado_em: item.enviadoEm || item.enviado_em || null,
      oferta: Object.assign({}, item.oferta || {}, {
        _usuario: ag.usuario || (item.oferta && item.oferta._usuario) || null,
        _modo: simulado ? 'simulacao' : 'real',
        _destinoJid: ag.destino_jid || null,
        _agendamentoId: ag.id || null
      })
    }));
}

// Conciliacao duravel das enviadas confirmadas, no servidor e sem
// depender do navegador: sai da fila de aprovadas (so por
// aprovacaoId) e entra em Meus Links (idempotente). Roda por item
// confirmado, no inicio/fim do lote, na retomada e na recuperacao
// apos reinicio; repetir nao duplica nem apaga pendente/duvidosa.
async function conciliarEnviadas(usuario, deps) {
  const d = deps || {};
  // Falha de uma etapa nunca bloqueia a outra nem some em silencio:
  // fila, Meus Links (item a item) e fonte sao isolados e o retorno
  // diz completa/falhas para a recuperacao automatica repetir depois
  // (idempotente) ate fechar, inclusive agendamento ja concluido.
  const falhas = [];
  let itens = d.itens || null;
  if (!itens) {
    try {
      itens = d.listarItens ? await d.listarItens(usuario) : [];
    } catch (e) {
      falhas.push({ etapa: 'fonte_itens',
        erro: String((e && e.message) || e).slice(0, 200) });
      itens = [];
    }
  }
  // Mesma aprovacao pode constar em lote_itens e no agendamento:
  // concilia uma vez so (fila/Meus Links idempotentes de qualquer forma).
  const vistas = new Set();
  const enviadas = (Array.isArray(itens) ? itens : []).filter((item) => {
    if (String(item.status || '').toLowerCase() !== 'enviada' ||
        modoDoItem(item) === 'simulacao' ||
        (donoDoItem(item) && donoDoItem(item) !== usuario)) return false;
    const aprovacaoId = item.oferta && item.oferta.aprovacaoId;
    if (!aprovacaoId) return true;
    if (vistas.has(aprovacaoId)) return false;
    vistas.add(aprovacaoId);
    return true;
  });
  const resultados = enviadas.map((item) => ({
    status: 'enviada',
    aprovacaoId: (item.oferta && item.oferta.aprovacaoId) || null,
    titulo: (item.oferta && item.oferta.titulo) || null
  })).filter((r) => r.aprovacaoId);
  let removidas = [];
  if (resultados.length && d.removerEnviadas) {
    try {
      const r = await d.removerEnviadas(usuario, resultados);
      removidas = (r && r.removidas) || [];
    } catch (e) {
      falhas.push({ etapa: 'fila',
        erro: String((e && e.message) || e).slice(0, 200) });
    }
  }
  let linksRegistrados = 0;
  let linksSemIdentificacao = 0;
  if (d.registrarLink) {
    for (const item of enviadas) {
      const oferta = item.oferta || {};
      const link = oferta.linkAfiliado || oferta.offerLink ||
        oferta.link || oferta.url || null;
      // Sem aprovacao nem link nao ha chave idempotente: registrar
      // duplicaria a cada repeticao. Nada recuperavel aqui.
      if (!oferta.aprovacaoId && !link) {
        linksSemIdentificacao += 1;
        continue;
      }
      try {
        const r = await d.registrarLink({ id: usuario }, {
          titulo: oferta.titulo || null,
          link,
          url: link,
          aprovacaoId: oferta.aprovacaoId || null,
          preco: oferta.preco != null ? oferta.preco : null,
          destinoJid: oferta._destinoJid || null,
          enviadoEm: item.enviado_em || oferta.enviadoEm || null
        });
        if (r && r.registrado) linksRegistrados += 1;
      } catch (e) {
        falhas.push({ etapa: 'meus_links',
          aprovacaoId: oferta.aprovacaoId || null,
          erro: String((e && e.message) || e).slice(0, 200) });
      }
    }
  }
  return {
    usuario,
    enviadas: enviadas.length,
    removidasDaFila: removidas.length,
    linksRegistrados,
    linksSemIdentificacao,
    falhas,
    completa: falhas.length === 0
  };
}

module.exports = { selecionarPendentesRetomada, conciliarEnviadas, donoDoItem, modoDoItem,
  classificarFalhaEnvio, itensEnviadosDoAgendamento };
