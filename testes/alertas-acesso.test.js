"use strict";
// Alertas de acesso: prova simulada, sem numero conectado e
// sem inventar dado (nada de cidade/pais: so IP e navegador).
const assert = require("node:assert");
const { criarCentralAlertas } = require("../alertasAcesso");

(async () => {
  const historico = [];
  const central = criarCentralAlertas({
    registrar: async (evento) => { historico.push(evento); },
    agora: () => new Date("2026-12-15T15:30:00-03:00")
  });
  const casa = { ip: "203.0.113.10", userAgent: "Mozilla/5.0 (Windows NT 10.0) Chrome/120.0 Safari/537.36" };
  const rua = { ip: "198.51.100.20", userAgent: "Mozilla/5.0 (Android 14) Chrome/120.0 Mobile Safari/537.36" };

  assert.deepStrictEqual(central.loginSucesso(casa), { novo: false, primeiro: true });
  assert.strictEqual(central.listar().length, 0);
  assert.deepStrictEqual(central.loginSucesso(casa), { novo: false });
  assert.strictEqual(central.listar().length, 0);
  assert.deepStrictEqual(central.loginSucesso(rua), { novo: true });
  assert.strictEqual(central.ultimo().tipo, "login_novo_aparelho");
  assert.ok(central.ultimo().mensagem.includes("198.51.100.20"));
  assert.ok(central.ultimo().mensagem.includes("Chrome em Android"));
  assert.ok(central.ultimo().mensagem.includes("sem geolocalizacao"));
  console.log("alerta:", central.ultimo().mensagem);

  central.loginFalha(rua);
  central.loginFalha(rua);
  assert.strictEqual(central.listar().filter((a) => a.tipo === "tentativas_erradas_seguidas").length, 0);
  central.loginFalha(rua);
  central.loginFalha(rua);
  assert.strictEqual(central.listar().filter((a) => a.tipo === "tentativas_erradas_seguidas").length, 1);
  console.log("alerta:", central.ultimo().mensagem);

  central.sessaoWhatsAppCaiu({ codigo: 401, loggedOut: true });
  assert.strictEqual(central.ultimo().tipo, "sessao_whatsapp_caiu");
  console.log("alerta:", central.ultimo().mensagem);
  central.novoQrConectado();
  assert.strictEqual(central.ultimo().tipo, "novo_qr_conectado");
  console.log("alerta:", central.ultimo().mensagem);

  const tiposHistorico = historico.map((e) => e.status);
  assert.deepStrictEqual(tiposHistorico, ["login_registrado", "login_novo_aparelho", "tentativas_erradas_seguidas", "sessao_whatsapp_caiu", "novo_qr_conectado"]);
  console.log("historico:", tiposHistorico.join(", "));
  console.log("OK alertas-acesso: novo aparelho, tentativas seguidas, sessao caiu e novo QR");
})().catch((erro) => { console.error(erro); process.exit(1); });
