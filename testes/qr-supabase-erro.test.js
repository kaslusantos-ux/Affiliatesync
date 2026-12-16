"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const SEGREDO = "segredo-teste-123456789";
process.env.SUPABASE_URL = "https://exemplo.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = SEGREDO;
process.env.WHATSAPP_SESSION_KEY = Buffer.alloc(32, 1).toString("base64");
delete process.env.WHATSAPP_AUTO_REAL_LIBERADO;
const fs=require("node:fs"); const path=require("node:path"); const whatsappAuto = require("../whatsappAuto");
const { ESPERADO } = require("../supabaseErro");
test("tabelas e colunas esperadas conferem com o schema", () => {
  assert.equal(ESPERADO.whatsapp_sessao, "whatsapp_sessao(id, pacote, atualizado_em)");
  assert.equal(ESPERADO.lote_estado, "lote_estado(id, config, atualizado_em)");
  assert.match(ESPERADO.historico_eventos, /oferta_id, grupo_jid, detalhe/);
});
test("falha no Supabase antes do QR registra e mostra mensagem clara sem segredo", async () => {
  const logs = [];
  const erroOriginal = console.error;
  console.error = (...args) => logs.push(args.join(" "));
  const fetchOriginal = global.fetch; const arqConfig=path.join(__dirname,"..",".whatsapp-auto","config.json"); const configAntes=fs.existsSync(arqConfig)?fs.readFileSync(arqConfig,"utf8"):null; fs.mkdirSync(path.dirname(arqConfig),{recursive:true}); fs.writeFileSync(arqConfig, JSON.stringify({enabled:true}));
  global.fetch = async (url) => {
    assert.match(String(url), /whatsapp_sessao/);
    return { ok: false, status: 404, text: async () => JSON.stringify({ code: "PGRST205", message: "Could not find the table public.whatsapp_sessao", hint: "Bearer " + SEGREDO }) };
  };
  try {
    await assert.rejects(whatsappAuto.conectar(), /QR não gerado.*PGRST205.*whatsapp_sessao\(id, pacote, atualizado_em\)/s);
    const st = whatsappAuto.status();
    assert.match(st.ultimoErro, /QR não gerado/);
    assert.equal(st.estado, "desconectado");
    assert.equal(st.qr, null);
    assert.notEqual(process.env.WHATSAPP_AUTO_REAL_LIBERADO, "1");
    assert.match(logs.join("\n"), /\[erro\] whatsapp-auto\/conectar antes do QR/);
    assert.doesNotMatch(logs.join("\n") + st.ultimoErro, new RegExp(SEGREDO));
  } finally {
    console.error = erroOriginal;
    global.fetch = fetchOriginal; if(configAntes===null) fs.rmSync(arqConfig,{force:true}); else fs.writeFileSync(arqConfig,configAntes);
  }
});
