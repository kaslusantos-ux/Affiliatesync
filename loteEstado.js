const { erroSupabase } = require("./supabaseErro");
const { normalizarUrlSupabase } = require("./supabaseUrl");
"use strict";
// Etapa 2 item 1: estado do lote no Supabase.
// Config/agendamento, itens (pendente/enviando/enviada/duvidosa/erro/simulada)
// e contador diario vivem no Supabase, nao no disco efemero do Render.
// Regra anti-duplicado: item sai de pendente para enviando ANTES do envio,
// com PATCH condicional. Se o processo cair no meio, na volta o item vira
// duvidosa e nunca e reenviado automaticamente.

function configuracao(env) {
  const fonte = env || process.env;
  const url = normalizarUrlSupabase(fonte.SUPABASE_URL);
  const chave = String(fonte.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  return { url, chave, configurado: Boolean(url && chave) };
}

function diaSaoPaulo(agora) {
  const data = agora ? new Date(agora) : new Date();
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit"
  }).format(data);
}

// Bancos criados por uma versao antiga do schema podem nao ter as colunas
// opcionais detalhe/enviado_em em lote_itens (create table if not exists nao
// adiciona coluna em tabela que ja existe). Isso nao pode travar o QR:
// grava o essencial (status) e descarta so o campo opcional ausente.
// A migracao em supabase/schema.sql adiciona as colunas quando aplicada.
function colunaAusente(erro, coluna) {
  const msg = String((erro && erro.message) || erro || "");
  return (
    msg.includes("Could not find the '" + coluna + "' column") ||
    msg.includes("." + coluna + " does not exist") ||
    msg.includes('column "' + coluna + '"') ||
    (msg.includes("'" + coluna + "'") && msg.includes("schema cache"))
  );
}

function criarRepositorioSupabase(opcoes) {
  const opts = opcoes || {};
  const cfg = configuracao(opts.env);
  const fetchImpl = opts.fetch || globalThis.fetch;
  async function chamar(caminho, metodo, corpo, prefer) {
    if (!cfg.configurado) throw new Error("Supabase nao configurado");
    const resposta = await fetchImpl(cfg.url + "/rest/v1/" + caminho, {
      method: metodo || "GET",
      headers: {
        apikey: cfg.chave,
        Authorization: "Bearer " + cfg.chave,
        "Content-Type": "application/json",
        Prefer: prefer || "return=representation"
      },
      body: corpo === undefined ? undefined : JSON.stringify(corpo)
    });
    const texto = await resposta.text();
    let dados = null;
    try { dados = texto ? JSON.parse(texto) : null; } catch (e) { dados = texto; }
    if (!resposta.ok) {
      const detalhe = dados && dados.message ? dados.message : texto;
      throw erroSupabase({ contexto: "estado do lote", tabela: String(caminho).split(/[?/]/)[0], status: resposta.status, dados });
    }
    return dados;
  }
  // Repete a chamada removendo apenas colunas opcionais que o banco ainda
  // nao tem. Qualquer outro erro (chave, tabela, rede) continua aparecendo.
  async function chamarTolerante(rota, metodo, corpo, preferencia, opcionais) {
    let corpoAtual = corpo;
    for (;;) {
      try {
        return await chamar(rota, metodo, corpoAtual, preferencia);
      } catch (erro) {
        const ausentes = (opcionais || []).filter(
          (coluna) => corpoAtual && (Array.isArray(corpoAtual) ? corpoAtual.some((obj) => obj && coluna in obj) : coluna in corpoAtual) && colunaAusente(erro, coluna)
        );
        if (!ausentes.length) throw erro;
        corpoAtual = { ...corpoAtual };
        for (const coluna of ausentes) if (Array.isArray(corpoAtual)) corpoAtual.forEach((obj) => { if (obj) delete obj[coluna]; }); else delete corpoAtual[coluna];
      }
    }
  }

  return {
    fonte: "supabase",
    configurado: cfg.configurado,
    async carregarConfig() {
      const linhas = await chamar("lote_estado?id=eq.principal&select=config", "GET");
      return linhas && linhas[0] ? linhas[0].config : null;
    },
    async salvarConfig(config) {
      await chamar("lote_estado", "POST",
        { id: "principal", config, atualizado_em: new Date().toISOString() },
        "resolution=merge-duplicates,return=minimal");
    },
    async garantirItens(itens) {
      if (itens.length) {
        await chamarTolerante("lote_itens", "POST", itens.map((item, i) => ({
          id: item.id, posicao: i, oferta: item.oferta || {}, usuario: (item.oferta && item.oferta._usuario) || null, status: "pendente"
        })), "resolution=ignore-duplicates,return=minimal", ["usuario"]);
      }
      const ids = itens.map((item) => encodeURIComponent(item.id)).join(",");
      if (!ids) return [];
      return chamar("lote_itens?id=in.(" + ids + ")&select=id,status,posicao,oferta&order=posicao", "GET");
    },
    async reivindicar(id) {
      const linhas = await chamar(
        "lote_itens?id=eq." + encodeURIComponent(id) + "&status=in.(pendente,erro,simulada)",
        "PATCH", { status: "enviando", atualizado_em: new Date().toISOString() });
      return Boolean(linhas && linhas.length);
    },
    async atualizarItem(id, status, detalhe) {
      const campos = { status, detalhe: detalhe || null, atualizado_em: new Date().toISOString() };
      if (status === "enviada") campos.enviado_em = campos.atualizado_em;
      await chamarTolerante("lote_itens?id=eq." + encodeURIComponent(id), "PATCH", campos, "return=minimal", ["detalhe", "enviado_em"]);
    },
    async marcarDuvidosas() {
      const linhas = await chamarTolerante("lote_itens?status=eq.enviando", "PATCH",
        { status: "duvidosa", detalhe: "processo interrompido durante o envio", atualizado_em: new Date().toISOString() }, undefined, ["detalhe"]);
      return linhas ? linhas.length : 0;
    },
    async listarItensUsuario(usuario){if(!cfg.configurado)return[];const dono=String(usuario||'').trim();const campos='id,posicao,status,oferta,detalhe,criado_em,atualizado_em,enviado_em';try{const linhas=await chamar('lote_itens?select='+campos+',usuario&usuario=eq.'+encodeURIComponent(dono)+'&order=criado_em.desc&limit=200','GET');return Array.isArray(linhas)?linhas:[];}catch(erro){if(!/usuario/i.test(String((erro&&erro.message)||erro)))throw erro;const linhas=await chamar('lote_itens?select='+campos+'&order=criado_em.desc&limit=200','GET');return(Array.isArray(linhas)?linhas:[]).filter((item)=>{const donoItem=item&&item.oferta&&item.oferta._usuario;return donoItem?donoItem===dono:dono==='lucas-barbara';});}},async contador(dia) {
      // Banco antigo guarda o total na coluna "total"; o schema atual usa
      // "enviados". select=* le a que existir, sem travar a inicializacao.
      const linhas = await chamar("lote_contador_diario?dia=eq." + dia + "&select=*", "GET");
      if (!linhas || !linhas[0]) return 0;
      return Math.max(Number(linhas[0].enviados) || 0, Number(linhas[0].total) || 0);
    },
    async incrementarContador(dia) {
      const total = await chamar("rpc/incrementar_contador_diario", "POST", { p_dia: dia });
      return Number(total) || 0;
    }
  };
}

// Processa o lote contra um repositorio (Supabase ou fake de teste).
// enviar(item) e o unico ponto que fala com o WhatsApp; nos testes e falso.
//
// Ciclo unico de reserva/processamento (OS-001C fechamento): cada item
// tem exatamente um desfecho terminal e o item do lote e a reserva de
// idempotencia terminam no mesmo estado:
//   reivindicado (pendente -> enviando) ANTES de autorizar, para nenhuma
//   reserva nascer orfa se a reivindicacao falhar;
//   bloqueado na autorizacao  -> item pendente, reserva cancelada;
//   falha antes do transporte -> item pendente, reserva cancelada;
//   falha no transporte       -> item duvidosa, reserva duvidosa;
//   sucesso                   -> item enviada, reserva enviada.
// O contador diario so incrementa quando o transporte foi acionado
// (sucesso ou duvidosa); bloqueado/falha previa nao consome limite.
// opcoes.aoTerminarItem(item, desfecho) finaliza a reserva e devolve
// { estadoReserva } ou { aviso } sem mascarar o desfecho do item.
async function processarLote(opcoes) {
  const repo = opcoes.repositorio;
  let dia = opcoes.dia || diaSaoPaulo(opcoes.agora && opcoes.agora());
  const limite = Number(opcoes.limiteDiario) || 0;
  const simulacao = Boolean(opcoes.simulacao);
  const aguardar = opcoes.aguardar || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const existentes = await repo.garantirItens(opcoes.itens);
  const statusPorId = {};
  const donoPorId = {};
  existentes.forEach((linha) => {
    statusPorId[linha.id] = linha.status;
    donoPorId[linha.id] = linha.usuario || (linha.oferta && linha.oferta._usuario) || null;
  });
  let contador = simulacao ? 0 : await repo.contador(dia);
  const resultados = [];
  let parado = null; // 'pausado' | 'cancelado' apos pausa/cancelamento
  async function estadoParada() {
    if (parado) return parado;
    if (!opcoes.deveParar) return null;
    const v = await opcoes.deveParar();
    if (v === 'cancelado' || v === 'cancelar') return 'cancelado';
    if (v) return 'pausado';
    return null;
  }
  function idMensagemDe(payload) {
    if (!payload || typeof payload !== 'object') return null;
    const bruto = payload.mensagemId || payload.messageId ||
      (payload.key && payload.key.id) || payload.id || null;
    return bruto ? String(bruto) : null;
  }

  async function terminar(item, resultado) {
    if (opcoes.aoTerminarItem) {
      try {
        const fim = await opcoes.aoTerminarItem(item, resultado);
        if (fim && fim.estadoReserva) resultado.estadoReserva = fim.estadoReserva;
        if (fim && fim.aviso) resultado.aviso = fim.aviso;
      } catch (e) {
        resultado.aviso = 'auditoria_pendente';
      }
    }
    resultados.push(resultado);
    if (opcoes.registrar) {
      try { await opcoes.registrar(item, resultado.status); } catch (e) {}
    }
    return resultado;
  }

  for (let i = 0; i < opcoes.itens.length; i++) {
    const item = opcoes.itens[i];
    // Lote cruzando a meia-noite de Brasilia: o novo dia renova o limite e
    // os envios seguintes contam na linha do novo dia (preservando os que
    // ja existirem nela). Dia forcado por opcoes.dia (teste) nao muda.
    if (!opcoes.dia && !simulacao) {
      const diaAtual = diaSaoPaulo(opcoes.agora && opcoes.agora());
      if (diaAtual !== dia) {
        dia = diaAtual;
        contador = await repo.contador(dia);
      }
    }
    // Dia de atribuicao deste item = dia de Brasilia no INICIO EFETIVO
    // do transporte, confirmado imediatamente antes dele (ver
    // confirmarDiaECotaAntesTransporte). Se a meia-noite cair entre
    // inicio e confirmacao, o incremento vai uma unica vez para
    // diaEnvio (sem dupla contagem e sem vazar para o novo dia); o item
    // seguinte reavalia e ja usa o novo dia.
    let diaEnvio = dia;
    const anterior = statusPorId[item.id];
    const donoAnterior = donoPorId[item.id];
    const donoAtual = item.oferta && item.oferta._usuario;
    if (donoAnterior && donoAtual && donoAnterior !== donoAtual && anterior !== "enviada") {
      await terminar(item, { id: item.id, status: "duvidosa", pulada: true,
        codigo: "isolamento_usuario", motivo: "item de outro usuario" });
      continue;
    }
    if (anterior === "enviada" || anterior === "enviando" || anterior === "duvidosa") {
      await terminar(item, { id: item.id, status: anterior, pulada: true,
        codigo: anterior === "duvidosa" ? "envio_duvidoso" : "duplicado",
        motivo: "ja consta como " + anterior + " para esta aprovacao/destino" });
      continue;
    }
    if (!simulacao && limite > 0 && contador >= limite) {
      // Politica comercial preservada: atingida a cota, o item fica
      // pendente e o lote encerra sem aguardar a virada do dia. A
      // renovacao vale para lote ativo que cruza a meia-noite entre
      // envios e para retomada autorizada apos a renovacao.
      await terminar(item, { id: item.id, status: "pendente", pulada: true,
        codigo: "limite_diario", motivo: "limite diario atingido" });
      continue;
    }
    const paradaAntes = await estadoParada();
    if (paradaAntes) {
      parado = paradaAntes;
      await terminar(item, { id: item.id,
        status: paradaAntes === 'cancelado' ? 'cancelado' : 'pendente',
        pulada: true, codigo: paradaAntes, motivo: paradaAntes });
      continue;
    }
    // Reivindica antes de autorizar: a reserva de idempotencia (criada
    // na autorizacao) nunca fica orfa por falha de reivindicacao.
    const reivindicado = await repo.reivindicar(item.id);
    if (!reivindicado) {
      await terminar(item, { id: item.id, status: "duvidosa", pulada: true,
        codigo: "nao_reivindicado",
        motivo: "outro processamento reivindicou este item; nao repetir sem reconciliar" });
      continue;
    }
    let verificacao = null;
    if (opcoes.antesDeEnviar) {
      try {
        verificacao = await opcoes.antesDeEnviar(item);
      } catch (erro) {
        await repo.atualizarItem(item.id, "pendente", "falha na autorizacao: " + String((erro && erro.message) || erro));
        await terminar(item, { id: item.id, status: "erro", pulada: true,
          codigo: (erro && erro.codigo) || "autorizacao_falhou",
          motivo: String((erro && erro.message) || erro) });
        continue;
      }
      const pode = verificacao === true || Boolean(verificacao && verificacao.ok === true);
      if (!pode) {
        await repo.atualizarItem(item.id, "pendente",
          (verificacao && (verificacao.motivoDetalhe || verificacao.motivo)) || "bloqueado na autorizacao");
        await terminar(item, { id: item.id, status: "pendente", pulada: true,
          codigo: (verificacao && verificacao.codigo) || "preco_nao_confirmado",
          motivo: (verificacao && verificacao.motivo) || "preco_nao_confirmado",
          motivoDetalhe: (verificacao && (verificacao.motivoDetalhe || verificacao.motivo)) ||
            "Preço não confirmado agora; oferta não enviada para não anunciar preço desatualizado.",
          divergencias: (verificacao && verificacao.divergencias) || null,
          novaVersaoSomentePor: (verificacao && verificacao.novaVersaoSomentePor) || null,
          precoSalvo: verificacao && verificacao.precoSalvo,
          precoAtualMin: verificacao && verificacao.precoAtualMin,
          precoAtualMax: verificacao && verificacao.precoAtualMax,
          itemId: verificacao && verificacao.itemId,
          shopId: verificacao && verificacao.shopId });
        continue;
      }
    }
    // Reverifica pausa/cancelamento imediatamente antes do transporte.
    const paradaAntesTransporte = simulacao ? null : await estadoParada();
    if (paradaAntesTransporte) {
      parado = paradaAntesTransporte;
      try { await repo.atualizarItem(item.id, "pendente", paradaAntesTransporte + " antes do envio"); } catch (e) {}
      await terminar(item, { id: item.id,
        status: paradaAntesTransporte === 'cancelado' ? 'cancelado' : 'pendente',
        pulada: true, codigo: paradaAntesTransporte, motivo: paradaAntesTransporte });
      continue;
    }
    // Confirmacao final de dia/cota IMEDIATAMENTE antes do transporte,
    // apos todas as operacoes preparatorias (reivindicacao, revalidacao
    // em antesDeEnviar e reverificacao de parada). Se a revalidacao
    // comecou antes da meia-noite e o transporte so comecaria depois, o
    // dia e reavaliado aqui: consulta o contador do novo dia e so
    // autoriza com cota disponivel nele. Cota cheia ou consulta falha
    // = fail-closed: sem transporte, item pendente e reserva de
    // idempotencia finalizada (cancelada) pelo ciclo unico.
    // O callback tambem e passado a enviar(item, confirmar) para o
    // transporte real (whatsappAuto) reconfirmar apos as preparacoes
    // internas dele (thumbnail/preview/bloqueio), colado no sendMessage.
    // Fluxo unico de autorizacao final do transporte. Todas as
    // consultas assincronas (contador do novo dia, parada e protecao
    // final assincrona, ex. bloqueio global) acontecem aqui; depois
    // delas, ainda sem nenhum await, confirma-se SINCRONAMENTE que o
    // dia autorizado continua sendo o dia atual de Brasilia e que a
    // protecao sincrona (pausa/cancelamento) continua livre. Se a
    // meia-noite caiu durante a ultima consulta assincrona, repete a
    // validacao completa (contador + protecoes) UMA unica vez; se o
    // dia mudar de novo, fail-closed: sem transporte, item pendente e
    // reserva finalizada (cancelada) pelo ciclo unico.
    async function confirmarDiaECotaAntesTransporte(protecoesFinais) {
      const protecaoAssincrona = protecoesFinais &&
        (typeof protecoesFinais === 'function' ? protecoesFinais : protecoesFinais.assincrona);
      const protecaoSincrona = protecoesFinais && protecoesFinais.sincrona;
      for (let tentativa = 0; tentativa <= 1; tentativa++) {
        if (!simulacao && !opcoes.dia) {
          const diaAtual = diaSaoPaulo(opcoes.agora && opcoes.agora());
          if (diaAtual !== diaEnvio) {
            let contadorNovoDia;
            try {
              contadorNovoDia = await repo.contador(diaAtual);
            } catch (erroConsulta) {
              const erro = new Error("contador diario do novo dia indisponivel; envio nao realizado");
              erro.codigo = "contador_diario_indisponivel";
              erro.transporteIniciado = false;
              erro.bloqueioCotaAntesTransporte = true;
              throw erro;
            }
            dia = diaAtual;
            diaEnvio = diaAtual;
            contador = contadorNovoDia;
          }
        }
        // Parada reconfirmada apos a consulta do contador: pausa ou
        // cancelamento durante a consulta impede o transporte.
        const paradaFinal = simulacao ? null : await estadoParada();
        if (paradaFinal) {
          const erro = new Error(paradaFinal + " antes do envio");
          erro.codigo = paradaFinal === 'cancelado'
            ? "CANCELADO_ANTES_DO_ENVIO" : "PAUSADO_ANTES_DO_ENVIO";
          erro.transporteIniciado = false;
          throw erro;
        }
        if (!simulacao && limite > 0 && contador >= limite) {
          const erro = new Error("limite diario atingido");
          erro.codigo = "limite_diario";
          erro.transporteIniciado = false;
          erro.bloqueioCotaAntesTransporte = true;
          throw erro;
        }
        if (!simulacao && protecaoAssincrona) {
          try {
            await protecaoAssincrona();
          } catch (erroProtecao) {
            if (erroProtecao && typeof erroProtecao === 'object') {
              erroProtecao.transporteIniciado = false;
            }
            throw erroProtecao;
          }
        }
        // Daqui ate o retorno nao ha await: protecao sincrona e dia
        // autorizado conferidos no mesmo instante do transporte.
        if (!simulacao && protecaoSincrona) protecaoSincrona();
        if (!simulacao && !opcoes.dia) {
          const diaFinal = diaSaoPaulo(opcoes.agora && opcoes.agora());
          if (diaFinal !== diaEnvio) {
            if (tentativa === 0) continue;
            const erro = new Error("virada do dia durante a autorizacao final; envio nao realizado");
            erro.codigo = "contador_diario_indisponivel";
            erro.transporteIniciado = false;
            erro.bloqueioCotaAntesTransporte = true;
            throw erro;
          }
        }
        return diaEnvio;
      }
    }
    let payloadEnvio = null;
    let transporteConcluido = false;
    try {
      await confirmarDiaECotaAntesTransporte();
      payloadEnvio = await opcoes.enviar(item, confirmarDiaECotaAntesTransporte);
      transporteConcluido = true;
    } catch (erro) {
      // Queda simulada: o processo real nao conseguiria gravar nada aqui.
      // O item fica enviando e vira duvidosa na recuperacao, sem reenvio.
      if (erro && erro.simularQueda) throw erro;
      const transporteIniciado = Boolean(erro && erro.transporteIniciado);
      if (erro && erro.bloqueioCotaAntesTransporte && !transporteIniciado) {
        // Nada saiu: item preservado pendente, sem consumir cota de
        // nenhum dia; terminar() finaliza a reserva (cancelada).
        try { await repo.atualizarItem(item.id, "pendente", String(erro.message || erro)); } catch (e) {}
        await terminar(item, { id: item.id, status: "pendente", pulada: true,
          codigo: erro.codigo || "limite_diario",
          motivo: String(erro.message || erro) });
        continue;
      }
      if (erro && (erro.codigo === "PAUSADO_ANTES_DO_ENVIO" || erro.codigo === "CANCELADO_ANTES_DO_ENVIO")) {
        const cancelado = erro.codigo === "CANCELADO_ANTES_DO_ENVIO";
        parado = cancelado ? 'cancelado' : 'pausado';
        try { await repo.atualizarItem(item.id, "pendente", parado + " antes do envio"); } catch (e) {}
        await terminar(item, { id: item.id, status: cancelado ? "cancelado" : "pendente", pulada: true,
          codigo: parado, motivo: String(erro.message || erro) });
        continue;
      }
      if (transporteIniciado && !simulacao) {
        // Transporte acionado e falhou: pode ter entregue. Duvidosa nos
        // dois registros, consome limite, nunca repete automaticamente.
        let aviso = null;
        try { contador = await repo.incrementarContador(diaEnvio); } catch (e) { aviso = 'auditoria_pendente'; }
        try { await repo.atualizarItem(item.id, "duvidosa", String((erro && erro.message) || erro)); }
        catch (e) { aviso = 'auditoria_pendente'; }
        await terminar(item, { id: item.id, status: "duvidosa",
          aviso: aviso || undefined,
          codigo: (erro && erro.codigo) || "envio_duvidoso",
          motivo: String((erro && erro.message) || erro) });
      } else {
        // Nada saiu: item volta a pendente e a reserva e cancelada,
        // permitindo nova tentativa explicita.
        await repo.atualizarItem(item.id, "pendente", String((erro && erro.message) || erro));
        await terminar(item, { id: item.id, status: "erro",
          codigo: (erro && erro.codigo) || "falha_antes_transporte",
          motivo: String((erro && erro.message) || erro) });
      }
    }
    if (transporteConcluido) {
      // Transporte e persistencia separados: se sendMessage resolveu,
      // falha de contador/atualizacao nunca volta para pendente nem
      // cancela reserva; fica enviada + auditoria_pendente (ou
      // duvidosa se nem isso gravar), com id da mensagem se houver.
      const statusFinal = simulacao ? "simulada" : "enviada";
      const mensagemId = idMensagemDe(payloadEnvio);
      let avisoPersistencia = null;
      try {
        if (!simulacao) contador = await repo.incrementarContador(diaEnvio);
      } catch (e) { avisoPersistencia = 'auditoria_pendente'; }
      try {
        await repo.atualizarItem(item.id, statusFinal,
          simulacao ? "simulacao" : (mensagemId ? 'mensagem:' + mensagemId : null));
      } catch (e) {
        avisoPersistencia = 'auditoria_pendente';
        try { await repo.atualizarItem(item.id, "duvidosa", "enviada sem persistencia confirmada"); } catch (e2) {}
      }
      await terminar(item, { id: item.id, status: statusFinal,
        mensagemId: mensagemId || undefined,
        aviso: avisoPersistencia || undefined,
        persistenciaPendente: Boolean(avisoPersistencia),
        payload: payloadEnvio && typeof payloadEnvio === 'object'
          ? { text: payloadEnvio.text || payloadEnvio.caption || '' } : null,
        codigo: verificacao && verificacao.codigo,
        precoSalvo: verificacao && verificacao.precoSalvo,
        precoAtualMin: verificacao && verificacao.precoAtualMin,
        precoAtualMax: verificacao && verificacao.precoAtualMax,
        itemId: verificacao && verificacao.itemId,
        shopId: verificacao && verificacao.shopId });
    }
    if (opcoes.intervaloMs && i < opcoes.itens.length - 1 && !parado) await aguardar(opcoes.intervaloMs);
  }
  return { resultados, contadorDiario: contador, dia };
}

module.exports = { configuracao, diaSaoPaulo, criarRepositorioSupabase, processarLote, listarItensUsuario: (usuario, deps) => criarRepositorioSupabase(deps).listarItensUsuario(usuario) };
