'use strict';
// Reconsulta de preço na Shopee antes do envio (ver precoReconfirmacao.js).
// Ordem robusta e econômica:
//  1) itemId+shopId reais da API (1 consulta, sem depender de ranking);
//  2) reserva por keyword do título SEM sortType (sortType=1 com keyword
//     retorna erro GraphQL 10000 "System Error" na maioria das vezes —
//     foi o que derrubou 4 de 5 ofertas no teste de 18/12 14:11);
//  3) retry seguro só em erro repetível (leitura), com espera crescente;
//     produto ausente ou preço mudado não repete a mesma consulta.
// Nunca confirma sem dado real atual: fora da faixa de variantes, pula
// com motivo claro em português e log estruturado [recheck-preco].
const { analisarConfirmacao, erroRepetivel, idsDaOferta, nodesDaResposta, precoDaOferta, tituloDaOferta } = require('./precoReconfirmacao');

function consultasDaOferta(oferta) {
  const ids = idsDaOferta(oferta);
  const consultas = [];
  if (ids.itemId) {
    consultas.push({ via: 'itemId', itemId: ids.itemId, shopId: ids.shopId || undefined, limit: 5, page: 1 });
  }
  // Identidade exata: itemId + no maximo 1 keyword de reserva.
  // Eram 3 keywords (cada uma com retry) estourando o teto da
  // simulacao sem prova nova; semelhante nunca confirma.
  const titulo = tituloDaOferta(oferta);
  const palavras = titulo.split(/\s+/).filter(Boolean);
  const keywords = ids.itemId && ids.shopId ? [palavras.slice(0, 6).join(' ')] : [titulo.slice(0, 80), palavras.slice(0, 6).join(' '), palavras.slice(0, 4).join(' ')];
  for (const keyword of keywords) {
    if (keyword && !consultas.some((c) => c.keyword === keyword)) {
      consultas.push({ via: 'keyword', keyword, limit: 20, page: 1 });
    }
  }
  return consultas;
}

function criarVerificador(opcoes) {
  const buscar = opcoes.buscar;
  const obterCredenciais = opcoes.credenciais;
  const registrar = opcoes.registrar || ((linha) => console.log('[recheck-preco] ' + JSON.stringify(linha)));
  const esperar = opcoes.esperar || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const maxTentativas = opcoes.maxTentativas || 3;

  return async function verificarOferta(oferta) {
    const titulo = tituloDaOferta(oferta);
    const precoSalvo = precoDaOferta(oferta);
    const ids = idsDaOferta(oferta);
    const inicio = Date.now();
    if (precoSalvo === null || (!titulo && !ids.itemId)) {
      const resultado = analisarConfirmacao(oferta, []);
      registrar({ titulo, ok: false, codigo: resultado.codigo, precoSalvo, itemId: ids.itemId, shopId: ids.shopId, motivo: resultado.motivo });
      return resultado;
    }
    let credenciais;
    try {
      credenciais = await obterCredenciais(oferta);
    } catch (erro) {
      const resultado = { ok: false, codigo: 'sem_credenciais', precoSalvo, itemId: ids.itemId, shopId: ids.shopId, motivo: 'Não foi possível obter as credenciais da Shopee para reconfirmar o preço; oferta não enviada.' };
      registrar(Object.assign({ titulo, erro: String(erro && erro.message || erro) }, resultado));
      return resultado;
    }
    let ultimo = null;
    let ultimoErro = null;
    for (const consulta of consultasDaOferta(oferta)) {
      for (let tentativa = 1; tentativa <= maxTentativas; tentativa++) {
        let resposta;
        try {
          resposta = await buscar(Object.assign({ credenciais }, consulta));
        } catch (erro) {
          ultimoErro = 'falha de rede/timeout: ' + String(erro && erro.message || erro);
          registrar({ titulo, via: consulta.via, tentativa, erro: ultimoErro });
          if (tentativa < maxTentativas) await esperar(800 * tentativa);
          continue;
        }
        const erro = erroRepetivel(resposta);
        if (erro) {
          ultimoErro = erro;
          registrar({ titulo, via: consulta.via, tentativa, erro });
          if (tentativa < maxTentativas) await esperar(800 * tentativa);
          continue;
        }
        ultimoErro = null;
        const nodes = nodesDaResposta(resposta);
        const analise = analisarConfirmacao(oferta, nodes);
        ultimo = Object.assign({}, analise, { via: consulta.via });
        registrar({
          titulo, via: consulta.via, tentativa, resultados: nodes.length,
          ok: analise.ok, codigo: analise.codigo, precoSalvo: analise.precoSalvo,
          precoAtualMin: analise.precoAtualMin, precoAtualMax: analise.precoAtualMax,
          itemId: analise.itemId, shopId: analise.shopId, tolerancia: analise.tolerancia,
          duracaoMs: Date.now() - inicio,
        });
        if (analise.ok || analise.codigo === 'preco_mudou') return ultimo;
        break; // produto não veio nesta consulta: tenta a próxima, sem repetir igual
      }
    }
    if (ultimo && !ultimoErro) return ultimo;
    const resultado = {
      ok: false, codigo: 'api_indisponivel', precoSalvo, itemId: ids.itemId, shopId: ids.shopId,
      motivo: 'A Shopee não respondeu à reconsulta de preço (' + (ultimoErro || 'sem resposta') + ') após as tentativas seguras; oferta não enviada para não anunciar preço sem confirmação atual.',
    };
    registrar(Object.assign({ titulo, duracaoMs: Date.now() - inicio }, resultado));
    return resultado;
  };
}

module.exports = { criarVerificador, consultasDaOferta };
