"use strict";
// Alertas de acesso: login de aparelho/lugar novo, sessao do
// WhatsApp caindo ou novo QR conectado e tentativas erradas
// seguidas. So dado observado (IP, navegador, horario, codigo da
// queda): sem geolocalizacao inventada. Cada alerta vai para o
// historico e aparece no status do painel, sem mudar o layout.
const crypto = require("node:crypto");

function resumoNavegador(userAgent) {
  const ua = String(userAgent || "");
  let navegador = "navegador nao identificado";
  if (/Edg\//.test(ua)) navegador = "Edge";
  else if (/Chrome\//.test(ua)) navegador = "Chrome";
  else if (/Firefox\//.test(ua)) navegador = "Firefox";
  else if (/Safari\//.test(ua)) navegador = "Safari";
  let aparelho = "aparelho nao identificado";
  if (/Android/.test(ua)) aparelho = "Android";
  else if (/iPhone|iPad/.test(ua)) aparelho = "iPhone/iPad";
  else if (/Windows/.test(ua)) aparelho = "Windows";
  else if (/Mac OS/.test(ua)) aparelho = "Mac";
  else if (/Linux/.test(ua)) aparelho = "Linux";
  return navegador + " em " + aparelho;
}

function impressaoDigital(ip, userAgent) {
  return crypto.createHash("sha256")
    .update(String(ip || "") + "|" + String(userAgent || ""))
    .digest("hex").slice(0, 16);
}


function criarCentralAlertas(opcoes) {
  const opts = opcoes || {};
  const registrar = opts.registrar || (async () => {});
  const agora = opts.agora || (() => new Date());
  const alertas = [];
  const conhecidos = new Set();
  const falhas = {};
  const alertadoFalhas = {};

  function quando() { return agora().toISOString(); }
  function gravarHistorico(status, detalhe) {
    try {
      const p = registrar({ tipo: "alerta_acesso", status, detalhe });
      if (p && p.catch) p.catch(() => {});
    } catch (e) { /* historico indisponivel nao derruba o painel */ }
  }
  function registrarAlerta(tipo, mensagem, detalhe) {
    const alerta = Object.assign({ tipo, mensagem, quando: quando() }, detalhe || {});
    alertas.unshift(alerta);
    if (alertas.length > 50) alertas.length = 50;
    gravarHistorico(tipo, Object.assign({ mensagem, quando: alerta.quando }, detalhe || {}));
    return alerta;
  }

  return {
    listar: () => alertas.slice(),
    ultimo: () => alertas[0] || null,
    restaurar(eventos) { alertas.length = 0;
      (eventos || []).slice().reverse().forEach((evento) => {
        const detalhe = evento.detalhe || {};
        if (detalhe.impressaoDigital) conhecidos.add(detalhe.impressaoDigital);
        if (evento.status && evento.status !== "login_registrado" && detalhe.mensagem) {
          alertas.unshift({ tipo: evento.status, mensagem: detalhe.mensagem, quando: detalhe.quando || evento.criado_em || null });
        }
      });
      if (alertas.length > 50) alertas.length = 50;
    },
    loginSucesso(dados) {
      const ip = dados && dados.ip ? String(dados.ip) : "IP nao identificado";
      const resumo = resumoNavegador(dados && dados.userAgent);
      const impressao = impressaoDigital(ip, dados && dados.userAgent);
      if (conhecidos.has(impressao)) return { novo: false };
      const primeiro = conhecidos.size === 0;
      conhecidos.add(impressao);
      if (primeiro) {
        gravarHistorico("login_registrado", { impressaoDigital: impressao, ip, resumo, quando: quando() });
        return { novo: false, primeiro: true };
      }
      const mensagem = "Login de aparelho ou lugar novo: " + resumo + ", IP " + ip + " (lugar nao identificado, sem geolocalizacao). Se nao foi voce, troque a senha do painel.";
      registrarAlerta("login_novo_aparelho", mensagem, { impressaoDigital: impressao, ip, resumo });
      return { novo: true };
    },

    loginFalha(dados) {
      const ip = dados && dados.ip ? String(dados.ip) : "IP nao identificado";
      const resumo = resumoNavegador(dados && dados.userAgent);
      const instante = agora().getTime();
      const janela = 15 * 60 * 1000;
      falhas[ip] = (falhas[ip] || []).filter((t) => instante - t < janela);
      falhas[ip].push(instante);
      const total = falhas[ip].length;
      if (total >= 3 && (!alertadoFalhas[ip] || instante - alertadoFalhas[ip] >= janela)) {
        alertadoFalhas[ip] = instante;
        const mensagem = "Tentativas erradas seguidas no painel: " + total + " falhas em 15 minutos, " + resumo + ", IP " + ip + ". Se nao foi voce, troque a senha do painel.";
        registrarAlerta("tentativas_erradas_seguidas", mensagem, { ip, resumo, total });
      }
      return { total };
    },
    sessaoWhatsAppCaiu(dados) {
      const codigo = dados && dados.codigo !== undefined && dados.codigo !== null ? String(dados.codigo) : "nao informado";
      const mensagem = dados && dados.loggedOut
        ? "Sessao do WhatsApp caiu (logout, codigo " + codigo + "). Escaneie um novo QR no painel; nao vou reconectar em loop."
        : "Conexao do WhatsApp caiu (codigo " + codigo + "). Nao vou reconectar em loop; verifique o painel.";
      return registrarAlerta("sessao_whatsapp_caiu", mensagem, { codigo, loggedOut: Boolean(dados && dados.loggedOut) });
    },
    novoQrConectado() {
      const mensagem = "Novo QR do WhatsApp conectado. Se nao foi voce, desconecte a sessao no painel e no aparelho.";
      return registrarAlerta("novo_qr_conectado", mensagem, {});
    }
  };
}

let centralPadrao = null;
function central() {
  if (!centralPadrao) {
    const historico = require("./supabaseHistorico");
    centralPadrao = criarCentralAlertas({ registrar: (evento) => historico.registrar(evento) });
    centralPadrao.carregarDoHistorico = async () => {
      try {
        const resultado = await historico.listar(100);
        const eventos = resultado && resultado.dados ? resultado.dados : [];
        centralPadrao.restaurar(eventos.filter((e) => e.tipo === "alerta_acesso"));
      } catch (e) { /* sem historico, comeca do zero */ }
    };
  }
  return centralPadrao;
}

module.exports = { resumoNavegador, impressaoDigital, criarCentralAlertas, central };
