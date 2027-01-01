'use strict';
// OS-001C: registro operacional duravel (aprovacoes, titularidade de
// links, auditoria de envio e bloqueio global). Em producao/homologacao
// vive no Supabase (tabelas da migracao supabase-os001c-registro-
// operacional.sql) e sobrevive a reinicio/redeploy. Sem Supabase
// configurado, usa arquivo local (testes/dev). Se o Supabase esta
// configurado mas a tabela nao existe, FALHA FECHADO: nunca volta em
// silencio para arquivo efemero.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { normalizarUrlSupabase } = require('./supabaseUrl');

function configSupabase(env) {
  const fonte = env || process.env;
  const url = normalizarUrlSupabase(fonte.SUPABASE_URL);
  const chave = String(fonte.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  return url && chave ? { url, chave } : null;
}
function arquivoLocal(opcoes) {
  const op = opcoes || {};
  return op.arquivo || process.env.REGISTRO_OPERACIONAL_ARQUIVO ||
    path.join(__dirname, '.registro-operacional.json');
}
// Reserva de envio real da excecao: armazenamento duravel obrigatorio.
// Sem Supabase configurado, FALHA FECHADO (sem fallback local/efemero).
function exigirSupabase(opcoes) {
  if ((opcoes || {}).exigirSupabase && !configSupabase((opcoes || {}).env)) {
    throw erroRegistro('Reserva durável indisponível: Supabase não configurado; envio real bloqueado sem fallback local.', 'reserva_duravel_indisponivel');
  }
}
function erroRegistro(mensagem, codigo) {
  const e = new Error(mensagem); e.codigo = codigo || 'registro_indisponivel'; return e;
}
async function chamarSupabase(opcoes, caminho, metodo, corpo, prefer) {
  const op = opcoes || {};
  const cfg = configSupabase(op.env);
  if (!cfg) return null;
  const buscar = op.fetch || (typeof fetch !== 'undefined' ? fetch : null);
  if (!buscar) throw erroRegistro('Registro operacional indisponivel (sem rede).');
  let r;
  try {
    r = await buscar(cfg.url + '/rest/v1/' + caminho, {
      method: metodo || 'GET',
      headers: {
        apikey: cfg.chave, Authorization: 'Bearer ' + cfg.chave,
        'Content-Type': 'application/json',
        Prefer: prefer || 'return=representation,resolution=merge-duplicates'
      },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined
    });
  } catch (e) { throw erroRegistro('Registro operacional inacessivel; operacao bloqueada por seguranca.'); }
  const texto = r && r.text ? await r.text() : '';
  let dados = null;
  try { dados = texto ? JSON.parse(texto) : null; } catch (e) {}
  if (!r || !r.ok) {
    throw erroRegistro('Registro operacional recusou a operacao (HTTP ' + (r && r.status) +
      '); verifique a migracao supabase-os001c-registro-operacional.sql neste ambiente.');
  }
  return dados;
}
function lerLocal(opcoes) {
  try {
    const d = JSON.parse(fs.readFileSync(arquivoLocal(opcoes), 'utf8'));
    return { aprovacoes: d.aprovacoes || {}, previas: d.previas || {}, links: d.links || {}, auditoria: d.auditoria || [], controle: d.controle || {} };
  } catch (e) { return { aprovacoes: {}, previas: {}, links: {}, auditoria: [], controle: {} }; }
}
function gravarLocal(opcoes, dados) {
  fs.writeFileSync(arquivoLocal(opcoes), JSON.stringify(dados), { mode: 0o600 });
}
function hash(valor) { return crypto.createHash('sha256').update(String(valor || '')).digest('hex'); }

// --- Aprovacoes (servidor) ---
async function salvarAprovacao(registro, opcoes) {
  if (configSupabase((opcoes || {}).env)) {
    await chamarSupabase(opcoes, 'aprovacoes_ofertas?on_conflict=id', 'POST', {
      id: registro.id, usuario: registro.usuario, marketplace: registro.marketplace,
      item_id: registro.itemId, snapshot: registro.snapshot, mensagem: registro.mensagem,
      versao: registro.versao, aprovado_em: registro.aprovadoEm
    });
  } else {
    const d = lerLocal(opcoes); d.aprovacoes[registro.id] = registro; gravarLocal(opcoes, d);
  }
  return registro;
}
async function buscarAprovacao(id, opcoes) {
  if (!id) return null;
  if (configSupabase((opcoes || {}).env)) {
    const linhas = await chamarSupabase(opcoes,
      'aprovacoes_ofertas?id=eq.' + encodeURIComponent(id) + '&select=*&limit=1');
    const l = Array.isArray(linhas) && linhas[0];
    return l ? { id: l.id, usuario: l.usuario, marketplace: l.marketplace, itemId: l.item_id,
      snapshot: l.snapshot, mensagem: l.mensagem, versao: l.versao, aprovadoEm: l.aprovado_em } : null;
  }
  return lerLocal(opcoes).aprovacoes[id] || null;
}
// --- Previas integrais de aprovacao (OS-001D fechamento) ---
// A previa final exibida fica registrada no servidor com usuario,
// anuncio, snapshot, modelo/versao, mensagem e link. Aprovar exige
// esta previa e qualquer divergencia do conteudo atual bloqueia.
async function salvarPrevia(registro, opcoes) {
  if (configSupabase((opcoes || {}).env)) {
    await chamarSupabase(opcoes, 'previas_aprovacao_ofertas?on_conflict=id', 'POST', {
      id: registro.id, usuario: registro.usuario, marketplace: registro.marketplace,
      item_id: registro.itemId, hash_integral: registro.hashIntegral,
      snapshot: registro.snapshot, mensagem: registro.mensagem,
      modelo_id: registro.modeloId, modelo_versao: registro.modeloVersao,
      escolha_modelo: registro.escolhaModelo || null,
      link_afiliado: registro.linkAfiliado, criado_em: registro.criadoEm,
      aprovacao_id: registro.aprovacaoId || null
    });
  } else {
    const d = lerLocal(opcoes); d.previas[registro.id] = registro; gravarLocal(opcoes, d);
  }
  return registro;
}
async function buscarPrevia(id, opcoes) {
  if (!id) return null;
  if (configSupabase((opcoes || {}).env)) {
    const linhas = await chamarSupabase(opcoes,
      'previas_aprovacao_ofertas?id=eq.' + encodeURIComponent(id) + '&select=*&limit=1');
    const l = Array.isArray(linhas) && linhas[0];
    return l ? { id: l.id, usuario: l.usuario, marketplace: l.marketplace, itemId: l.item_id,
      hashIntegral: l.hash_integral, snapshot: l.snapshot, mensagem: l.mensagem,
      modeloId: l.modelo_id, modeloVersao: l.modelo_versao,
      escolhaModelo: l.escolha_modelo || null,
      linkAfiliado: l.link_afiliado, criadoEm: l.criado_em,
      aprovacaoId: l.aprovacao_id } : null;
  }
  return lerLocal(opcoes).previas[id] || null;
}
async function marcarPreviaAprovada(id, aprovacaoId, opcoes) {
  if (!id) return null;
  if (configSupabase((opcoes || {}).env)) {
    await chamarSupabase(opcoes,
      'previas_aprovacao_ofertas?id=eq.' + encodeURIComponent(id),
      'PATCH', { aprovacao_id: aprovacaoId || null });
  } else {
    const d = lerLocal(opcoes);
    if (d.previas[id]) { d.previas[id].aprovacaoId = aprovacaoId || null; gravarLocal(opcoes, d); return d.previas[id]; }
  }
  return null;
}
// --- Titularidade de links ---
function logSchemaFallback(operacao, erro) {
  // Sanitizado: so operacao/status; nunca etiqueta, link ou segredo.
  // Sem as colunas CTO-02 a evidencia nao persiste e a releitura
  // bloqueia (fail-closed); o log distingue migracao ausente de
  // outra falha de registro.
  const http = /HTTP (\d{3})/.exec(String((erro && erro.message) || ''));
  console.log('[link-registro] schema_fallback=' + operacao +
    ' http=' + (http ? http[1] : '-') + ' evidenciaPersistida=nao');
}
function conflitoLink(existente, novo) {
  if (!existente) return null;
  // Evidencia duravel nunca troca de anuncio/conta: divergencia
  // explicita entre a tupla registrada e a nova (ou o topo novo)
  // e conflito, mesmo compartilhando o catalogo. So-catalogo ->
  // item exato do mesmo catalogo nao e divergencia (fortalece).
  const evExistente = existente.evidencia || null;
  const evNovo = novo.evidencia || null;
  const mesmo = (a, b) => a != null && a !== '' && b != null && b !== '' &&
    String(a).toUpperCase() === String(b).toUpperCase();
  const catalogos = [existente.catalogoId, novo.catalogoId,
    evExistente && evExistente.catalogoId, evNovo && evNovo.catalogoId]
    .filter((v) => v != null && v !== '');
  const ehCatalogo = (v) => catalogos.some((c) => mesmo(v, c));
  if (evExistente && evNovo) {
    if (evExistente.itemId && evNovo.itemId &&
        !mesmo(evExistente.itemId, evNovo.itemId)) return 'evidenciaItemId';
    if (evExistente.catalogoId && evNovo.catalogoId &&
        !mesmo(evExistente.catalogoId, evNovo.catalogoId)) {
      return 'evidenciaCatalogoId';
    }
    if (evExistente.usuario && evNovo.usuario &&
        String(evExistente.usuario).toLowerCase() !==
          String(evNovo.usuario).toLowerCase()) return 'evidenciaUsuario';
    if (evExistente.etiqueta && evNovo.etiqueta &&
        String(evExistente.etiqueta) !== String(evNovo.etiqueta)) {
      return 'evidenciaEtiqueta';
    }
    if (evExistente.linkGerado && evNovo.linkGerado &&
        String(evExistente.linkGerado) !== String(evNovo.linkGerado)) {
      return 'evidenciaLink';
    }
  }
  if (evExistente && evExistente.itemId && novo.itemId &&
      !mesmo(evExistente.itemId, novo.itemId) && !ehCatalogo(novo.itemId)) {
    return 'evidenciaItemId';
  }
  if (evNovo && evNovo.itemId && existente.itemId &&
      !mesmo(evNovo.itemId, existente.itemId) &&
      !ehCatalogo(existente.itemId)) return 'evidenciaItemId';
  const idsExistente = [existente.itemId, existente.catalogoId]
    .filter((v) => v != null && v !== '').map((v) => String(v).toUpperCase());
  const idsNovo = [novo.itemId, novo.catalogoId]
    .filter((v) => v != null && v !== '').map((v) => String(v).toUpperCase());
  if (idsExistente.length && idsNovo.length &&
      !idsExistente.some((id) => idsNovo.includes(id))) return 'itemId';
  const campos = [
    ['usuario', existente.usuario, novo.usuario],
    ['marketplace', existente.marketplace, novo.marketplace],
    ['shopId', existente.shopId, novo.shopId],
    ['variacao', existente.variacao, novo.variacao],
    // CTO-02: mesmo link com etiqueta de outra conta e conflito;
    // prova de uma etiqueta nunca serve para outra.
    ['etiqueta', existente.etiqueta, novo.etiqueta]
  ];
  for (const [campo, a, b] of campos) {
    if (a != null && a !== '' && b != null && b !== '' &&
        String(a).toLowerCase() !== String(b).toLowerCase()) return campo;
  }
  return null;
}
async function salvarLink(registro, opcoes) {
  const chave = hash(String(registro.link || '').trim());
  const reg = Object.assign({ hash: chave }, registro);
  // Nunca sobrescrever dono/item/variacao de link ja registrado:
  // conflito bloqueia e audita (sem expor o link bruto na auditoria).
  const existente = await buscarLink(reg.link, opcoes);
  const campoConflito = conflitoLink(existente, reg);
  if (campoConflito) {
    try {
      await registrarAuditoria({
        usuario: reg.usuario || null, estado: 'conflito_link',
        detalhe: { hash: chave, campo: campoConflito }
      }, opcoes);
    } catch (e) { /* auditoria nao mascara o bloqueio */ }
    throw erroRegistro(
      'Link ja registrado para outra conta/anuncio/variacao; registro bloqueado sem sobrescrever o dono.',
      'conflito_titularidade_link');
  }
  if (existente) {
    // Mesmo dono/anuncio: preserva campos ja registrados, completa vazios.
    const mesclado = Object.assign({}, reg, existente);
    // Par provado item+catalogo promove registro antigo so-catalogo
    // (itemId gravado como catalogo) sem trocar de anuncio.
    if (reg.itemId && reg.catalogoId &&
        String(mesclado.itemId || '').toUpperCase() === String(reg.catalogoId).toUpperCase() &&
        String(reg.itemId).toUpperCase() !== String(reg.catalogoId).toUpperCase()) {
      mesclado.itemId = reg.itemId; mesclado.catalogoId = reg.catalogoId;
    }
    for (const k of Object.keys(reg)) {
      if ((mesclado[k] == null || mesclado[k] === '') && reg[k] != null && reg[k] !== '') mesclado[k] = reg[k];
    }
    // CTO-02: legado sem_comprovacao (sem evidencia) e completado por
    // reconfirmacao com evidencia valida, preservando a auditoria
    // original (geradoEm/fonte). Evidencia ja registrada e imutavel:
    // registro novo sem evidencia nunca apaga nem rebaixa a prova.
    // Fortalecer so-catalogo -> item exato: mesma conta, etiqueta,
    // link e catalogo, com item observado em origem verificada e
    // topo coerente. Qualquer divergencia ja virou conflito acima;
    // evidencia com item nunca rebaixa para so-catalogo.
    const evAntiga = existente.evidencia || null;
    const evNova = reg.evidencia || null;
    const mesmoId = (a, b) => a != null && a !== '' && b != null && b !== '' &&
      String(a).toUpperCase() === String(b).toUpperCase();
    const fortalece = Boolean(evAntiga && evNova && !evAntiga.itemId &&
      evNova.itemId &&
      // Catalogo compativel: o observado novo, quando presente, e
      // o mesmo da evidencia antiga; o topo registra o par do card.
      (!evNova.catalogoId ||
        mesmoId(evAntiga.catalogoId, evNova.catalogoId)) &&
      mesmoId(evAntiga.catalogoId, reg.catalogoId) &&
      evAntiga.usuario && evNova.usuario &&
      String(evAntiga.usuario).toLowerCase() ===
        String(evNova.usuario).toLowerCase() &&
      evAntiga.etiqueta && evNova.etiqueta &&
      String(evAntiga.etiqueta) === String(evNova.etiqueta) &&
      evAntiga.linkGerado && evNova.linkGerado &&
      String(evAntiga.linkGerado) === String(evNova.linkGerado) &&
      (evNova.origemVerificada === 'createLink_origem_declarada' ||
        evNova.origemVerificada === 'redirect_regenerado_confere') &&
      mesmoId(reg.itemId, evNova.itemId));
    // OS-006 V2 (CTO 4): renovacao segura da MESMA conta/etiqueta/
    // anuncio/link com nova evidencia valida vinculada as
    // credenciais vigentes (cookie novo, legado sem hash ou prova
    // expirada): substitui a evidencia anterior sem sobrescrever
    // titularidade de terceiros (usuario/etiqueta divergentes ja
    // viraram conflito acima). Sem hash novo, nunca renova.
    const renova = Boolean(evAntiga && evNova && evNova.credencialHash &&
      evAntiga.usuario && evNova.usuario &&
      String(evAntiga.usuario).toLowerCase() ===
        String(evNova.usuario).toLowerCase() &&
      evAntiga.etiqueta && evNova.etiqueta &&
      String(evAntiga.etiqueta) === String(evNova.etiqueta) &&
      evAntiga.linkGerado && evNova.linkGerado &&
      String(evAntiga.linkGerado) === String(evNova.linkGerado) &&
      (evNova.origemVerificada === 'createLink_origem_declarada' ||
        evNova.origemVerificada === 'redirect_regenerado_confere') &&
      (!evAntiga.itemId || !evNova.itemId ||
        mesmoId(evAntiga.itemId, evNova.itemId)) &&
      (!evAntiga.catalogoId || !evNova.catalogoId ||
        mesmoId(evAntiga.catalogoId, evNova.catalogoId)) &&
      (String(evAntiga.credencialHash || '') !==
        String(evNova.credencialHash) ||
        Date.parse(evNova.verificadoEm || '') >=
          Date.parse(evAntiga.verificadoEm || '')));
    if (renova && !fortalece) {
      mesclado.evidencia = Object.assign({}, evNova, {
        itemId: evNova.itemId || evAntiga.itemId || null,
        catalogoId: evNova.catalogoId || evAntiga.catalogoId || null });
      mesclado.comprovacao = 'comprovada';
      if (reg.geradoEm) mesclado.geradoEm = reg.geradoEm;
    } else if (fortalece) {
      // Tupla fortalecida: item recem-observado + catalogo ja
      // provado na evidencia antiga (mesmo link/conta/etiqueta);
      // nada e inventado nem completado com esperado nao provado.
      mesclado.evidencia = Object.assign({}, evNova,
        { catalogoId: evNova.catalogoId || evAntiga.catalogoId });
      mesclado.comprovacao = 'comprovada';
      mesclado.itemId = reg.itemId;
      mesclado.catalogoId = reg.catalogoId;
    } else if (!existente.evidencia && reg.evidencia) {
      mesclado.evidencia = reg.evidencia;
      mesclado.comprovacao = reg.comprovacao || 'comprovada';
      if (!mesclado.etiqueta && reg.etiqueta) mesclado.etiqueta = reg.etiqueta;
    } else if (existente.evidencia) {
      mesclado.evidencia = existente.evidencia;
      mesclado.comprovacao = existente.comprovacao || 'comprovada';
    } else if (!mesclado.comprovacao) {
      mesclado.comprovacao = reg.comprovacao || null;
    }
    // Shopee: offerLink pendente promovido apos destino exato
    // conferido (mesma conta/anuncio, conflito ja bloqueado acima).
    if (existente.comprovacao === 'pendente_conferencia_destino' &&
        reg.comprovacao === 'geracao_servidor') {
      mesclado.comprovacao = 'geracao_servidor';
      mesclado.fonte = reg.fonte || mesclado.fonte;
    }
    if (configSupabase((opcoes || {}).env)) {
      try {
        await chamarSupabase(opcoes, 'links_afiliado_registro?hash=eq.' + chave, 'PATCH', {
          shop_id: mesclado.shopId, vendedor: mesclado.vendedor, variacao: mesclado.variacao,
          item_id: mesclado.itemId, catalogo_id: mesclado.catalogoId || null,
          etiqueta: mesclado.etiqueta || null,
          evidencia_titularidade: mesclado.evidencia || null,
          comprovacao: mesclado.comprovacao || null,
          fonte: mesclado.fonte || null,
          gerado_em: mesclado.geradoEm || null
        });
      } catch (e) {
        // Schema sem as colunas CTO-02 (migracao nao aplicada):
        // grava o restante; sem evidencia persistida o registro
        // relido fica sem_comprovacao e bloqueia (fail-closed).
        mesclado.schemaFallback = true;
        logSchemaFallback('patch', e);
        await chamarSupabase(opcoes, 'links_afiliado_registro?hash=eq.' + chave, 'PATCH', {
          shop_id: mesclado.shopId, vendedor: mesclado.vendedor, variacao: mesclado.variacao,
          item_id: mesclado.itemId
        });
      }
    } else {
      const d = lerLocal(opcoes); d.links[chave] = mesclado; gravarLocal(opcoes, d);
    }
    return mesclado;
  }
  if (configSupabase((opcoes || {}).env)) {
    let linhas;
    try {
      linhas = await chamarSupabase(opcoes, 'links_afiliado_registro?on_conflict=hash', 'POST', {
        hash: chave, usuario: reg.usuario, marketplace: reg.marketplace, item_id: reg.itemId,
        catalogo_id: reg.catalogoId || null,
        shop_id: reg.shopId, vendedor: reg.vendedor, variacao: reg.variacao,
        etiqueta: reg.etiqueta || null,
        evidencia_titularidade: reg.evidencia || null,
        comprovacao: reg.comprovacao || null,
        link: reg.link, fonte: reg.fonte, gerado_em: reg.geradoEm
      }, 'return=representation,resolution=ignore-duplicates');
    } catch (e) {
      reg.schemaFallback = true;
      logSchemaFallback('post', e);
      linhas = await chamarSupabase(opcoes, 'links_afiliado_registro?on_conflict=hash', 'POST', {
        hash: chave, usuario: reg.usuario, marketplace: reg.marketplace, item_id: reg.itemId,
        shop_id: reg.shopId, vendedor: reg.vendedor, variacao: reg.variacao,
        link: reg.link, fonte: reg.fonte, gerado_em: reg.geradoEm
      }, 'return=representation,resolution=ignore-duplicates');
    }
    if (!Array.isArray(linhas) || !linhas.length) {
      // Corrida: outro registro venceu; conferir se conflita.
      const vencedor = await buscarLink(reg.link, opcoes);
      if (conflitoLink(vencedor, reg)) {
        throw erroRegistro(
          'Link ja registrado para outra conta/anuncio/variacao; registro bloqueado sem sobrescrever o dono.',
          'conflito_titularidade_link');
      }
      return vencedor || reg;
    }
  } else {
    const d = lerLocal(opcoes); d.links[chave] = reg; gravarLocal(opcoes, d);
  }
  return reg;
}
async function buscarLink(link, opcoes) {
  const chave = hash(String(link || '').trim());
  if (configSupabase((opcoes || {}).env)) {
    const linhas = await chamarSupabase(opcoes,
      'links_afiliado_registro?hash=eq.' + chave + '&select=*&limit=1');
    const l = Array.isArray(linhas) && linhas[0];
    return l ? { hash: l.hash, usuario: l.usuario, marketplace: l.marketplace, itemId: l.item_id,
      shopId: l.shop_id, catalogoId: l.catalogo_id || null, vendedor: l.vendedor, variacao: l.variacao, link: l.link,
      etiqueta: l.etiqueta || null,
      evidencia: l.evidencia_titularidade || null,
      // Legado (sem coluna/evidencia): sem_comprovacao em ML.
      comprovacao: l.comprovacao ||
        (l.marketplace === 'mercadolivre' && !l.evidencia_titularidade
          ? 'sem_comprovacao' : null),
      fonte: l.fonte, geradoEm: l.gerado_em } : null;
  }
  return lerLocal(opcoes).links[chave] || null;
}
async function listarLinksUsuario(usuario, marketplace, opcoes, limite) {
  const u = String(usuario || '').trim().toLowerCase();
  if (!u) return [];
  const lim = Math.min(Math.max(Number(limite) || 50, 1), 200);
  if (configSupabase((opcoes || {}).env)) {
    let caminho = 'links_afiliado_registro?usuario=eq.' + encodeURIComponent(u);
    if (marketplace) caminho += '&marketplace=eq.' + encodeURIComponent(marketplace);
    caminho += '&select=*&order=gerado_em.desc&limit=' + lim;
    const linhas = await chamarSupabase(opcoes, caminho);
    return (Array.isArray(linhas) ? linhas : []).map((l) => ({
      hash: l.hash, usuario: l.usuario, marketplace: l.marketplace, itemId: l.item_id,
      shopId: l.shop_id, catalogoId: l.catalogo_id || null, vendedor: l.vendedor,
      variacao: l.variacao, link: l.link, etiqueta: l.etiqueta || null,
      evidencia: l.evidencia_titularidade || null,
      comprovacao: l.comprovacao || (l.marketplace === 'mercadolivre' &&
        !l.evidencia_titularidade ? 'sem_comprovacao' : null),
      fonte: l.fonte, geradoEm: l.gerado_em }));
  }
  return Object.values(lerLocal(opcoes).links || {})
    .filter((r) => r && String(r.usuario || '').toLowerCase() === u &&
      (!marketplace || r.marketplace === marketplace))
    .sort((a, b) => String(b.geradoEm || '').localeCompare(String(a.geradoEm || '')))
    .slice(0, lim);
}
// --- Auditoria de envio (idempotencia/duplicidade/envio incerto) ---
async function registrarAuditoria(evento, opcoes) {
  const reg = Object.assign({ id: crypto.randomUUID(), criadoEm: new Date().toISOString() }, evento);
  if (configSupabase((opcoes || {}).env)) {
    await chamarSupabase(opcoes, 'envios_auditoria?on_conflict=id', 'POST', {
      id: reg.id, usuario: reg.usuario, aprovacao_id: reg.aprovacaoId || null,
      destino: reg.destino || null, estado: reg.estado, chave_idempotencia: reg.chaveIdempotencia || null,
      detalhe: reg.detalhe || {}, criado_em: reg.criadoEm
    });
  } else {
    const d = lerLocal(opcoes); d.auditoria.push(reg); d.auditoria = d.auditoria.slice(-5000); gravarLocal(opcoes, d);
  }
  return reg;
}
async function buscarAuditoriaPorChave(chaveIdempotencia, opcoes) {
  if (!chaveIdempotencia) return [];
  if (configSupabase((opcoes || {}).env)) {
    const linhas = await chamarSupabase(opcoes,
      'envios_auditoria?chave_idempotencia=eq.' + encodeURIComponent(chaveIdempotencia) + '&select=*');
    return (linhas || []).map((l) => ({ id: l.id, usuario: l.usuario, aprovacaoId: l.aprovacao_id,
      destino: l.destino, estado: l.estado, chaveIdempotencia: l.chave_idempotencia,
      detalhe: l.detalhe, criadoEm: l.criado_em }));
  }
  return lerLocal(opcoes).auditoria.filter((e) => e.chaveIdempotencia === chaveIdempotencia);
}
// --- Reserva atomica de envio (anti-duplicidade concorrente) ---
// id deterministico da chave de idempotencia: o INSERT com
// ignore-duplicates so cria a reserva para UM concorrente; os demais
// recebem representacao vazia e sao bloqueados. Local: check+insert
// sincrono no mesmo processo.
function idReserva(chave) { return 'res_' + hash(chave); }
async function reservarEnvio(evento, opcoes) {
  exigirSupabase(opcoes);
  const chave = evento && evento.chaveIdempotencia;
  if (!chave) return { reservado: false, estado: null };
  const reg = { id: idReserva(chave), usuario: evento.usuario || null,
    aprovacaoId: evento.aprovacaoId || null, destino: evento.destino || null,
    estado: 'enviando', chaveIdempotencia: chave, detalhe: evento.detalhe || {},
    criadoEm: new Date().toISOString() };
  if (configSupabase((opcoes || {}).env)) {
    // Auditoria previa da mesma chave canonica (mesmo com id aleatorio)
    // tambem bloqueia: enviada/enviando/duvidosa nunca repetem.
    const previas = await buscarAuditoriaPorChave(chave, opcoes);
    const previaBloqueante = previas.find((e) => e.estado !== 'cancelada');
    if (previaBloqueante) {
      return { reservado: false, estado: previaBloqueante.estado, registro: previaBloqueante };
    }
    const linhas = await chamarSupabase(opcoes, 'envios_auditoria?on_conflict=id', 'POST', {
      id: reg.id, usuario: reg.usuario, aprovacao_id: reg.aprovacaoId,
      destino: reg.destino, estado: reg.estado, chave_idempotencia: chave,
      detalhe: reg.detalhe, criado_em: reg.criadoEm
    }, 'return=representation,resolution=ignore-duplicates');
    if (!Array.isArray(linhas) || !linhas.length) {
      const anteriores = await buscarAuditoriaPorChave(chave, opcoes);
      const atual = anteriores.find((e) => e.id === reg.id) || anteriores[0];
      // Reserva cancelada (falha antes do transporte) pode ser reativada
      // atomicamente; enviada/enviando/duvidosa nunca repetem.
      if (atual && atual.estado === 'cancelada') {
        const reativadas = await chamarSupabase(opcoes,
          'envios_auditoria?id=eq.' + encodeURIComponent(reg.id) + '&estado=eq.cancelada',
          'PATCH', { estado: 'enviando', detalhe: reg.detalhe });
        if (Array.isArray(reativadas) && reativadas.length) {
          return { reservado: true, estado: 'enviando', registro: reg };
        }
      }
      return { reservado: false, estado: atual ? atual.estado : 'enviando', registro: atual || null };
    }
    return { reservado: true, estado: 'enviando', registro: reg };
  }
  const d = lerLocal(opcoes);
  const existentes = d.auditoria.filter((e) => e.id === reg.id || e.chaveIdempotencia === chave);
  const existente = existentes.find((e) => e.estado !== 'cancelada') || existentes[0];
  if (existente && existente.estado === 'cancelada') {
    existente.estado = 'enviando';
    existente.detalhe = reg.detalhe;
    gravarLocal(opcoes, d);
    return { reservado: true, estado: 'enviando', registro: existente };
  }
  if (existente) return { reservado: false, estado: existente.estado, registro: existente };
  d.auditoria.push(reg); d.auditoria = d.auditoria.slice(-5000); gravarLocal(opcoes, d);
  return { reservado: true, estado: 'enviando', registro: reg };
}
async function atualizarReserva(chave, estado, detalhe, opcoes) {
  exigirSupabase(opcoes);
  if (!chave) return null;
  const id = idReserva(chave);
  if (configSupabase((opcoes || {}).env)) {
    await chamarSupabase(opcoes, 'envios_auditoria?id=eq.' + encodeURIComponent(id), 'PATCH',
      { estado, detalhe: detalhe || {} });
  } else {
    const d = lerLocal(opcoes);
    const reg = d.auditoria.find((e) => e.id === id);
    if (reg) { reg.estado = estado; reg.detalhe = detalhe || {}; gravarLocal(opcoes, d); return reg; }
  }
  return null;
}
// --- Bloqueio global de disparos ---
async function definirBloqueioGlobal(bloqueado, opcoes) {
  const reg = { bloqueado: bloqueado === true, atualizadoEm: new Date().toISOString() };
  if (configSupabase((opcoes || {}).env)) {
    await chamarSupabase(opcoes, 'controle_disparo?on_conflict=id', 'POST',
      { id: 'global', bloqueado: reg.bloqueado, atualizado_em: reg.atualizadoEm });
  } else {
    const d = lerLocal(opcoes); d.controle.global = reg; gravarLocal(opcoes, d);
  }
  return reg;
}
async function bloqueioGlobalAtivo(opcoes) {
  const env = (opcoes || {}).env || process.env;
  if (String(env.BLOQUEIO_GLOBAL_DISPAROS || '') === '1') return true;
  if ((opcoes || {}).bloqueioGlobal === true) return true;
  if (configSupabase(env)) {
    const linhas = await chamarSupabase(opcoes, 'controle_disparo?id=eq.global&select=*&limit=1');
    return Boolean(Array.isArray(linhas) && linhas[0] && linhas[0].bloqueado === true);
  }
  const c = lerLocal(opcoes).controle.global;
  return Boolean(c && c.bloqueado === true);
}

module.exports = {
  configSupabase, exigirSupabase, hash, salvarAprovacao, buscarAprovacao, salvarPrevia, buscarPrevia, marcarPreviaAprovada, salvarLink, buscarLink, listarLinksUsuario,
  registrarAuditoria, buscarAuditoriaPorChave, reservarEnvio, atualizarReserva, definirBloqueioGlobal, bloqueioGlobalAtivo
};
