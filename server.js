const { registrarErro } = require("./supabaseErro");
const { normalizarUrlSupabase } = require("./supabaseUrl");
/**
 * AffiliateSync v2.0 — Servidor Central Multi-Marketplace
 * Desenvolvido para o Descontinhos da Babi
*/
const express = require('express');
const whatsappUsuario = require('./whatsappUsuario'); const whatsappAuto = require('./whatsappAuto');const filaUsuario = require('./filaUsuario'); const loteAtual = require('./loteAtual'); const loteEstado = require('./loteEstado');const ofertaPreview = require('./ofertaPreview'); const linkCurto = require('./linkCurto');
const { criarVerificador } = require('./recheckPreco');
const alertasAcesso = require('./alertasAcesso');
const despertador = require('./despertador');
const monitorMemoria = require('./monitorMemoria');
// RAM 80% preventivo / 90% critico, sem custo: log + historico.
monitorMemoria.globalMonitor().iniciar(60000);
process.env.TZ = 'America/Sao_Paulo';
// Verificador operacional unico (verificarOperacional.js): simulacao e
// envio real reconfirmam igual; evidencia Shopee so com dados atuais
// da plataforma, nunca condicoes comerciais herdadas da aprovacao.
// Fixture de marketplace SOMENTE em homologacao (testes HTTP com
// marketplace ficticio); em producao a variavel e ignorada.
const fixtureMarketplaceHomologacao = String(process.env.HOMOLOGACAO || '') === '1' &&
  process.env.HOMOLOGACAO_MARKETPLACE_FIXTURE
  ? JSON.parse(require('fs').readFileSync(process.env.HOMOLOGACAO_MARKETPLACE_FIXTURE, 'utf8'))
  : null;
const verificarShopeeOs001a = criarVerificador({
  buscar: function (p) {
    if (fixtureMarketplaceHomologacao) {
      return Promise.resolve({ dados: { data: { productOfferV2: {
        nodes: fixtureMarketplaceHomologacao.shopeeNodes || [] } } } });
    }
    return shopeeApi.buscarOfertasShopee(p);
  },
  credenciais: async function (oferta) {
    const login = oferta && (oferta._usuario || oferta.usuario);
    if (!login) { const e = new Error('Usuário não identificado para verificar a Shopee; sem fallback de conta.'); e.codigo = 'SEM_USUARIO'; throw e; }
    if (fixtureMarketplaceHomologacao) return { appId: 'fixture-homologacao', secret: 'fixture-homologacao' };
    const ambiente = login === 'lucas-barbara' && process.env.SHOPEE_APP_ID && process.env.SHOPEE_APP_SECRET ? { appId: process.env.SHOPEE_APP_ID, secret: process.env.SHOPEE_APP_SECRET } : null;
    return (await shopeeConta.resolverCredenciais(login, ambiente)).credenciais;
  }
});
const verificarOfertaOperacional = require('./verificarOperacional').criarVerificadorOperacional({
  verificarShopee: verificarShopeeOs001a,
  reconfirmarMl: (oferta, usuario) => whatsappAuto.__reconfirmarMlParaTeste(oferta, null, usuario)
});
const destinoDoCorpo = (corpo) => {
  const pedido = corpo && (corpo.destinoJid || corpo.grupoJid);
  return pedido ? String(pedido) : null;
};
whatsappAuto.definirVerificador(verificarOfertaOperacional);
whatsappUsuario.definirVerificador(verificarOfertaOperacional);
const fs = require('fs');
const crypto = require('crypto');
const path = require('path');
const { formatarOfertaMercadoLivre } = require('./mercadolivreService');
const { statusMercadoLivre, buscarProdutosMercadoLivre } = require('./mercadolivreApi');
const mercadolivreOAuth = require('./mercadolivreOAuth');
const separacaoUsuario=require('./separacaoUsuario');const contasPainel = require('./contas');
const shopeeConta = require('./shopee-conta');
const { formatarOfertaShopee } = require('./shopeeService');
const shopeeApi = require('./shopeeApi');
const garimpoRelevancia = require('./garimpoRelevancia'); const garimpoPlataformas = require('./garimpoPlataformas'); const ambienteHomologacao = require('./ambienteHomologacao'); const { registrarColetorCookieMl } = require('./coletorCookieMl');

const ENV_FILE = path.resolve(__dirname, '.env');
if (typeof process.loadEnvFile === 'function' && fs.existsSync(ENV_FILE)) {
  process.loadEnvFile(ENV_FILE);
}

const app = express(); registrarColetorCookieMl(app, (req, res, next) => { if (sessaoValida(req)) return next(); return res.status(401).json({ erro: 'Sessao expirada. Faca login no painel e baixe de novo.' }); });
const PORT = process.env.PORT === undefined ? 3000 : Number(process.env.PORT);
const PUBLIC_DIR = path.resolve(__dirname, 'public');
const INDEX_FILE = path.join(PUBLIC_DIR, 'index.html');

if (!Number.isInteger(PORT) || PORT < 0 || PORT > 65535) {
  throw new RangeError('A variável PORT deve ser um inteiro entre 0 e 65535.');
}

app.use(express.json({ limit: '512kb' }));
app.use((erro, req, res, next) => {
  if (erro && (erro.type === 'entity.too.large' || erro.status === 413)) {
    console.log('[http] payload_muito_grande rota=' + req.method + ' ' +
      String(req.path || '').slice(0, 80) + ' bytes=' +
      String(req.headers['content-length'] || '-'));
    return res.status(413).json({ ok: false,
      codigo: 'payload_muito_grande',
      erro: 'Dados grandes demais para salvar de uma vez (HTTP 413).' });
  }
  return next(erro);
});
// --- Protecao por senha do painel (PANEL_PASSWORD) ---
app.set("trust proxy", 1);
app.use(express.urlencoded({ extended: false }));
const PANEL_PASSWORD = process.env.PANEL_PASSWORD || "";
const IS_PRODUCTION = process.env.NODE_ENV === "production";
const SESSION_COOKIE = "affiliatesync_session";
const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
if (!PANEL_PASSWORD && !IS_PRODUCTION) {
    console.warn("PANEL_PASSWORD nao definida: painel aberto apenas em desenvolvimento local.");
}
if (!PANEL_PASSWORD && IS_PRODUCTION) {
    console.warn("PANEL_PASSWORD nao definida em producao: painel bloqueado (503) ate configurar.");
}
function hashTexto(valor) {
    return crypto.createHash("sha256").update(String(valor)).digest();
}
function senhaCorreta(tentativa) {
    if (!PANEL_PASSWORD) return false;
    return crypto.timingSafeEqual(hashTexto(tentativa || ""), hashTexto(PANEL_PASSWORD));
}
function assinarSessao(expiraEm, conta) {
    const payload = Buffer.from(JSON.stringify({ exp: expiraEm, conta: conta || null })).toString("base64url");
    const assinatura = crypto.createHmac("sha256", PANEL_PASSWORD).update(payload).digest("base64url");
    return payload + "." + assinatura;
}
function sessaoValida(req) {
    if (!PANEL_PASSWORD) return false;
    const cookies = String(req.headers.cookie || "");
    const parte = cookies.split(";").map((p) => p.trim()).find((p) => p.startsWith(SESSION_COOKIE + "="));
    if (!parte) return false;
    let token = "";
    try { token = decodeURIComponent(parte.slice(SESSION_COOKIE.length + 1)); } catch { return false; }
    const [payload, assinatura] = token.split(".");
    if (!payload || !assinatura) return false;
    const esperada = crypto.createHmac("sha256", PANEL_PASSWORD).update(payload).digest("base64url");
    const a = Buffer.from(assinatura);
    const b = Buffer.from(esperada);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
    try {
        const dados = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
        if (typeof dados.exp !== 'number' || dados.exp <= Date.now()) return false;
    req.conta = dados.conta ? contasPainel.contaPorId(dados.conta.id) : null;
    req.sessaoLegada = !dados.conta;
    return Boolean(req.conta);
    } catch { return false; }
}
function ehAdmin(req) {
  return sessaoValida(req) && !!(req.conta && req.conta.admin);
}

function loginAtual(req) { sessaoValida(req); return req.conta ? req.conta.login : null; }
mercadolivreOAuth.registrarRotas(app,{sessaoValida,loginAtual,ehAdmin});
async function credenciaisShopee(req) {
  const login = loginAtual(req);
  const ambiente = process.env.SHOPEE_APP_ID && process.env.SHOPEE_APP_SECRET ? { appId: process.env.SHOPEE_APP_ID, secret: process.env.SHOPEE_APP_SECRET } : null;
  return shopeeConta.resolverCredenciais(login, ambiente);
}
function responderErroShopee(res, erro) {
  const c = ambienteHomologacao.classificarErroMarketplace('shopee', erro);
  return res.status(c.httpStatus).json({ ok: false, codigo: c.codigo, erro: c.mensagem });
}
function responderErroDadosShopee(res, resultado) {
  const erros = (resultado && resultado.dados && resultado.dados.errors) || [];
  const texto = erros.map((e) => (e && (e.message || e.extensions && e.extensions.code)) || '').join(' ');
  const c = ambienteHomologacao.classificarErroMarketplace('shopee', { message: texto, httpStatus: resultado && resultado.httpStatus });
  // Erro registrado sem resposta bruta/credencial: so classe, HTTP
  // e codigo tecnico sanitizado da API.
  const tecnico = String((erros[0] && erros[0].extensions &&
    erros[0].extensions.code) || '').replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 64);
  console.log('[shopee] erro_dados codigo=' + c.codigo +
    ' http=' + (Number(resultado && resultado.httpStatus) || 0) +
    ' tecnico=' + (tecnico || '-') +
    ' codigoExato=' + ((resultado && resultado.codigoExato) || '-'));
  return res.status(c.httpStatus).json({ ok: false, codigo: c.codigo,
    codigoExato: (resultado && resultado.codigoExato) || undefined,
    erro: c.mensagem });
}

const tentativasLogin = new Map();
function loginBloqueado(ip) {
    const agora = Date.now();
    const lista = (tentativasLogin.get(ip) || []).filter((t) => agora - t < 15 * 60 * 1000);
    tentativasLogin.set(ip, lista);
    return lista.length >= 10;
}
function registrarFalhaLogin(ip) {
    const agora = Date.now();
    const lista = (tentativasLogin.get(ip) || []).filter((t) => agora - t < 15 * 60 * 1000);
    lista.push(agora);
    tentativasLogin.set(ip, lista);
    if (tentativasLogin.size > 10000) {
        for (const [outroIp, tentativas] of tentativasLogin) {
            if (tentativasLogin.size <= 10000) break;
            if (!tentativas.length || agora - tentativas[tentativas.length - 1] >= 15 * 60 * 1000) {
                tentativasLogin.delete(outroIp);
            }
        }
        while (tentativasLogin.size > 10000) {
            tentativasLogin.delete(tentativasLogin.keys().next().value);
        }
    }
}
function escaparPagina(valor) {
    return String(valor == null ? "" : valor)
        .replace(/&/g, "&amp;").replace(/</g, "&lt;")
        .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function paginaAcesso(titulo, subtitulo, conteudo) {
    return `<!doctype html>
<html lang="pt-BR" data-theme="neon" data-font="original" data-font-size="normal">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="icon" type="image/png" sizes="192x192" href="/icons/icon-192.png">
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
<meta name="theme-color" content="#7C3AED">
<title>AffiliateSync — ${titulo}</title>
<link rel="stylesheet" href="/css/prototipo.css?v=os001d-integral-9">
</head>
<body>
<main class="login-wrap">
  <section class="card login-card">
    <div class="login-brand">
      <img src="/icons/logo-vemdescontinhoai.png" alt="Descontinhos da Babi">
      <div><strong>Descontinhos da Babi</strong><span>Tecnologia AffiliateSync</span></div>
    </div>
    <h1>${titulo}</h1>
    <p class="muted">${subtitulo}</p>
    ${conteudo}
    <div class="login-logo"><img src="/logo-affiliatesync.png" alt="AffiliateSync"></div>
  </section>
</main>
</body>
</html>`;
}
function paginaLogin(mensagem) {
    const erro = mensagem
        ? `<div class="alert" role="alert">${escaparPagina(mensagem)}</div>` : "";
    return paginaAcesso("Entrar", "Digite seu usuário e sua senha para continuar.", `
    ${erro}
    <form method="post" action="/login" class="stack">
      <div class="field">
        <label for="usuario">Usuário</label>
        <input id="usuario" name="usuario" autocomplete="username"
          placeholder="lucas-barbara, patricia, mariana ou rafael" autofocus>
      </div>
      <div class="field">
        <label for="senha">Senha</label>
        <input id="senha" name="senha" type="password"
          autocomplete="current-password" required>
      </div>
      <button class="btn primary full" type="submit">Entrar</button>
      <p style="text-align:center;margin:0">
        <a href="/primeiro-acesso">Primeiro acesso? Criar minha senha</a>
      </p>
    </form>`);
}
app.get("/oferta/:token", (req, res) => { const dados = ofertaPreview.decodificar(req.params.token); if (!dados) return res.status(404).send("Oferta nao encontrada"); const url = req.protocol + "://" + req.get("host") + req.originalUrl; res.set({ "Cache-Control": "public, max-age=86400", "Content-Type": "text/html; charset=utf-8" }); return res.send(ofertaPreview.htmlPreviewOferta(dados, url)); });app.get("/o/:id", async (req, res) => { const dados = await linkCurto.buscarLinkCurto(req.params.id); if (!dados) { console.log(`[link-curto] rota resultado=404`); return res.status(404).type("html").send("<!doctype html><html lang=\"pt-BR\"><head><meta charset=\"utf-8\"><title>Oferta não encontrada</title></head><body><h1>Oferta não encontrada</h1></body></html>"); } const decisao = linkCurto.decidirResposta({ userAgent: req.get("user-agent"), query: req.query }); const urlPropria = `${linkCurto.basePublica(process.env.PUBLIC_BASE_URL) || ""}/o/${req.params.id}`; console.log(`[link-curto] rota id=${req.params.id} decisao=${decisao} ua=${linkCurto.ehCrawler(req.get("user-agent")) ? "crawler" : "humano"}`); if (decisao === "redirect") { res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" }); return res.redirect(302, dados.link); } res.set({ "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=300", "X-Content-Type-Options": "nosniff" }); return res.status(200).send(ofertaPreview.htmlPreviewOferta(dados, urlPropria, { semRedirect: true })); }); app.get(["/health","/saude"], (req, res) => {
    res.json({status:"ok",commit:process.env.RENDER_GIT_COMMIT||process.env.COMMIT_SHA||null,formatoOfertaV2:!/^(0|off|false)$/i.test(String(process.env.OFERTA_FORMATO_V2||"")),memoria:monitorMemoria.globalMonitor().status()})
});
// Contas-1: primeiro acesso, minha conta e trava de admin.
function exigirAdmin(req, res, next) { if (ehAdmin(req)) return next(); return res.status(403).json({ erro: 'Somente Lucas + Barbara (admin) podem enviar para o grupo oficial.' }); }
function paginaPrimeiroAcesso(erro) {
    const aviso = erro
        ? `<div class="alert" role="alert">${escaparPagina(erro)}</div>` : "";
    return paginaAcesso("Primeiro acesso",
        "Use o código de convite que o Lucas te passou e crie sua senha.", `
    ${aviso}
    <form method="post" action="/primeiro-acesso" class="stack">
      <div class="field">
        <label for="usuario">Usuário</label>
        <input id="usuario" name="usuario" required autocomplete="username"
          placeholder="patricia, mariana ou rafael">
      </div>
      <div class="field">
        <label for="convite">Código de convite</label>
        <input id="convite" name="convite" required autocomplete="one-time-code">
      </div>
      <div class="field">
        <label for="senha">Nova senha</label>
        <input id="senha" name="senha" type="password" required minlength="8"
          autocomplete="new-password">
      </div>
      <button class="btn primary full" type="submit">Criar minha senha</button>
      <p style="text-align:center;margin:0">
        <a href="/login">Já tenho senha, entrar</a>
      </p>
    </form>`);
}
app.get('/primeiro-acesso', (req, res) => res.type('html').send(paginaPrimeiroAcesso()));
app.post('/primeiro-acesso', async (req, res) => { try { await contasPainel.cadastrarPrimeiroAcesso(req.body && req.body.usuario, req.body && req.body.convite, req.body && req.body.senha); return res.redirect('/login'); } catch (e) { return res.status(e.status || 400).type('html').send(paginaPrimeiroAcesso(e.message)); } });
app.get('/sair', (req, res) => { res.setHeader('Set-Cookie', SESSION_COOKIE + '=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax'); return res.redirect('/login'); });
app.get('/api/contas/eu', (req, res) => { if (!sessaoValida(req)) return res.status(401).json({ erro: 'Nao autenticado.' }); return res.json({ conta: req.conta }); });
app.get('/api/contas', async (req, res) => { if (!sessaoValida(req) || !ehAdmin(req)) return res.status(403).json({ erro: 'Somente admin.' }); return res.json({ contas: await contasPainel.listarContas() }); });
app.post('/api/contas/convite', async (req, res) => { if (!sessaoValida(req) || !ehAdmin(req)) return res.status(403).json({ erro: 'Somente admin.' }); try { return res.json(await contasPainel.gerarConvite(req.body && req.body.usuario)); } catch (e) { return res.status(e.status || 400).json({ erro: e.message }); } });
app.post('/api/contas/resetar', async (req, res) => { if (!sessaoValida(req) || !ehAdmin(req)) return res.status(403).json({ erro: 'Somente admin.' }); try { return res.json({ conta: await contasPainel.resetarConta(req.body && req.body.usuario) }); } catch (e) { return res.status(e.status || 400).json({ erro: e.message }); } });
app.get('/contas', (req, res) => { if (!sessaoValida(req)) return res.redirect('/login'); if (!ehAdmin(req)) return res.redirect('/'); return res.redirect('/#config/conta'); });
app.get('/api/contas/convite', async (req, res) => { if (!sessaoValida(req) || !ehAdmin(req)) return res.status(403).json({ erro: 'Somente admin.' }); try { return res.json(await contasPainel.gerarConvite(req.query.usuario)); } catch (e) { return res.status(e.status || 400).json({ erro: e.message }); } });
app.get("/login", (req, res) => {
    if (!PANEL_PASSWORD && IS_PRODUCTION) {
        return res.status(503).send(paginaLogin("Painel temporariamente indisponível: senha não configurada no servidor."));
    }
    if (!PANEL_PASSWORD || sessaoValida(req)) return res.redirect("/");
    return res.send(paginaLogin(""));
});
app.post("/login", async (req, res) => {
    if (!PANEL_PASSWORD && IS_PRODUCTION) {
        return res.status(503).send(paginaLogin("Painel temporariamente indisponível: senha não configurada no servidor."));
    }
    if (!PANEL_PASSWORD) return res.redirect("/");
    const ip = req.ip || (req.socket && req.socket.remoteAddress) || "desconhecido";
    if (loginBloqueado(ip)) {
        return res.status(429).send(paginaLogin("Muitas tentativas. Aguarde alguns minutos e tente novamente."));
    }
    const contaLogin = (await contasPainel.autenticar(req.body && req.body.usuario, req.body && req.body.senha)) || (((!(req.body && req.body.usuario)) || req.body.usuario === 'lucas-barbara') && senhaCorreta(req.body && req.body.senha) ? contasPainel.contaPorId('lucas-barbara') : null);
  if (!contaLogin) {
        registrarFalhaLogin(ip); alertasAcesso.central().loginFalha({ ip, userAgent: req.headers['user-agent'] });
        return res.status(401).send(paginaLogin("Senha incorreta. Confira e tente novamente."));
    }
    tentativasLogin.delete(ip);
    const expiraEm = Date.now() + SESSION_MAX_AGE_MS;
    const seguro = IS_PRODUCTION || req.secure || req.headers["x-forwarded-proto"] === "https";
    res.setHeader("Set-Cookie", SESSION_COOKIE + "=" + encodeURIComponent(assinarSessao(expiraEm, contaLogin)) + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" + Math.floor(SESSION_MAX_AGE_MS / 1000) + (seguro ? "; Secure" : ""));
alertasAcesso.central().loginSucesso({ ip, userAgent: req.headers['user-agent'] });
    return res.redirect("/");
});
app.get("/logout", (req, res) => {
    res.setHeader("Set-Cookie", SESSION_COOKIE + "=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0");
    return res.redirect("/login");
});
app.use((req, res, next) => {
    if (req.path.startsWith("/oferta/") || req.path.startsWith("/o/") || req.path === "/health" || req.path === "/manifest.webmanifest" || req.path === "/favicon.ico" || req.path.startsWith("/icons/") || req.path === "/login" || req.path === "/logout" || req.path === "/primeiro-acesso" || req.path === "/css/prototipo.css" || req.path === "/logo-affiliatesync.png" || req.path === "/icons/logo-vemdescontinhoai.png") return next();
    if (!PANEL_PASSWORD) {
        if (IS_PRODUCTION) {
            if (req.path.startsWith("/api/")) {
                return res.status(503).json({ erro: "Painel indisponível: senha não configurada no servidor." });
            }
            return res.status(503).send(paginaLogin("Painel temporariamente indisponível: senha não configurada no servidor."));
        }
        return next();
    }
    if (sessaoValida(req)) return next();
    if (req.path.startsWith("/api/")) {
        return res.status(401).json({ erro: "Não autenticado. Faça login para continuar." });
    }
    return res.redirect("/login");
});


// Identidade visual por ambiente: producao logo roxa/azul; homologacao
// logo laranja/amarela sem faixa, nome AffiliateSync TESTE (login,
// pagina inicial, cabecalho, favicon e atalhos via iconesAmbiente).
app.get('/manifest.webmanifest', (req, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  res.type('application/manifest+json').send(JSON.stringify(require('./iconesAmbiente').manifesto()));
});
app.use((req, res, next) => {
  // Ativos de identidade text-only (.b64 decodificado, byte-identico);
  // intercepta antes do estatico nos dois ambientes.
  let ativo = null;
  try { ativo = require('./iconesAmbiente').ativoIcone(req.path); } catch (e) { ativo = null; }
  if (!ativo) return next();
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.type(ativo.tipo);
  return res.send(ativo.buffer);
});

// OS-003: cache de estaticos versionados (?v=) e imagens; HTML/API sem cache.
app.use(express.static(PUBLIC_DIR, { index: false, etag: true, maxAge: '1h',
  setHeaders: (res, caminho) => {
    if (/\.(js|css)$/.test(caminho)) res.setHeader('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
    else if (/\.(png|jpg|jpeg|webp|svg|ico)$/.test(caminho)) res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
  } }));

// OS-003: versionamento automatico dos estaticos. O ?v= servido e o hash
// do conteudo dos JS/CSS (ou o commit do deploy); nenhum bump manual.
// HTML sem cache garante que o navegador veja a versao nova apos deploy.
let versaoEstaticosCache = null;
function versaoEstaticos() {
  if (versaoEstaticosCache) return versaoEstaticosCache;
  const commit = process.env.RENDER_GIT_COMMIT || process.env.COMMIT_SHA;
  if (commit) { versaoEstaticosCache = String(commit).slice(0, 12); return versaoEstaticosCache; }
  const h = crypto.createHash('sha256');
  for (const rel of ['css/prototipo.css', 'js/fila-usuario.js', 'js/garimpo-enviados.js',
    'js/misturar-categorias.js', 'js/app/core.js', 'js/app/operacao.js',
    'js/app/gestao.js', 'js/app/configuracoes.js']) {
    try { h.update(require('fs').readFileSync(path.join(PUBLIC_DIR, rel))); } catch (_) {}
  }
  versaoEstaticosCache = h.digest('hex').slice(0, 12);
  return versaoEstaticosCache;
}
app.get('/', (req, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  const html = require('fs').readFileSync(INDEX_FILE, 'utf8')
    .replace(/\?v=[^"']+/g, '?v=' + versaoEstaticos());
  res.type('html').send(html);
});

app.get("/api/imagem", async (req,res)=>{try{const u=new URL(String(req.query.url||""));const ok=u.protocol==="https:"&&/(^|\.)(susercontent\.com|shopee\.com\.br|shopeeusercontent\.com)$/.test(u.hostname);if(!ok)return res.status(400).json({erro:"Imagem nao permitida."});const r=await fetch(u,{headers:{"User-Agent":"Mozilla/5.0","Referer":"https://shopee.com.br/"}});if(!r.ok)return res.status(502).json({erro:"Falha ao buscar imagem."});const ct=r.headers.get("content-type")||"";if(!ct.startsWith("image/"))return res.status(502).json({erro:"Arquivo nao e imagem."});const {lerBufferCompletoLimitado,imagemIntegra,TETO_IMAGEM}=require("./respostaLimitada");const buf=await lerBufferCompletoLimitado(r,TETO_IMAGEM);if(!buf)return res.status(413).json({erro:"Imagem grande demais."});if(!imagemIntegra(buf))return res.status(502).json({erro:"Imagem invalida."});res.set("Content-Type",ct);res.set("Cache-Control","private, max-age=3600");res.send(buf)}catch(e){res.status(502).json({erro:"Falha ao buscar imagem."})}});
app.get('/api/status', (req, res) => {
  res.json({ 
    status: 'Online', 
    sistema: 'AffiliateSync v2.0', 
    dono: 'Lucas - Descontinhos da Babi',
    plataformas: ['Shopee', 'Mercado Livre']
  });
});

// Rota dinâmica para gerar ofertas a partir do painel
// Fase ML-1: leitura segura do Mercado Livre (sem envio para WhatsApp).
app.get('/api/mercadolivre/status', (req, res) => { res.json(statusMercadoLivre()); });
app.post('/api/mercadolivre/garimpo', async (req, res) => {
  if (!sessaoValida(req)) return res.status(401).json({ erro: 'Nao autenticado.' });
  try {
    const limite = Math.min(20, Math.max(1, parseInt(req.body && req.body.limite, 10) || 20));
    const credMl = await require('./credenciaisUsuario').obterAsync(loginAtual(req)).catch(() => ({}));
    const dados = await buscarProdutosMercadoLivre(req.body && req.body.termo, limite, {
      etiqueta: credMl.mlEtiqueta || credMl.mlLinkbuilderEtiqueta,
      cookie: credMl.mlCookie || credMl.mlLinkbuilderCookie,
      usuario: loginAtual(req), oauthUsuario: loginAtual(req)
    });
    return res.json(dados);
  } catch (e) { return res.status(e.status || 502).json({ erro: e.message, envioHabilitado: false }); }
});
// Rotas legadas desativadas (OS-001D): oferta manual/ficticia nunca
// entra como oferta real; garimpo + aprovacao registrada sao o caminho.
app.post('/api/gerar-oferta', (req, res) => res.status(403).json({ ok: false, codigo: 'rota_desativada', erro: 'Geracao manual desativada: use o garimpo, que busca titulo, foto, preco e link automaticamente.' }));
app.get('/api/teste-ml', (req, res) => res.status(403).json({ ok: false, codigo: 'rota_desativada', erro: 'Rota de teste desativada: nenhuma oferta ficticia e gerada.' }));
app.get('/api/teste-shopee', (req, res) => res.status(403).json({ ok: false, codigo: 'rota_desativada', erro: 'Rota de teste desativada: nenhuma oferta ficticia e gerada.' }));

// --- Homologacao (OS-001A): simulacao, envio real bloqueado ---
app.get('/api/homologacao/status', (req, res) => { if (!sessaoValida(req)) return res.status(401).json({ ok: false, erro: 'Faca login.' }); const h = ambienteHomologacao.ehHomologacao(); const loginStatus = loginAtual(req); res.json({ ok: true, homologacao: h, envioRealBloqueado: h, whatsapp: h ? 'desconectado-de-proposito' : 'normal', excecaoConexaoPermitida: ambienteHomologacao.avaliarExcecaoConexao({ usuario: loginStatus }).permitida, excecaoTransportePermitida: Boolean(ambienteHomologacao.configExcecaoTransporte()) && loginStatus === 'mariana' }); });
app.get('/api/homologacao/ofertas-simuladas', (req, res) => { if (!sessaoValida(req)) return res.status(401).json({ ok: false, erro: 'Faca login.' }); if (!ambienteHomologacao.ehHomologacao()) return res.status(404).json({ ok: false, codigo: 'nao_homologacao', erro: 'Ofertas simuladas existem somente em homologacao.' }); res.json({ ok: true, simulacao: true, ofertas: ambienteHomologacao.ofertasSimuladas() }); });
app.post('/api/homologacao/carregar-simuladas', async (req, res) => { if (!sessaoValida(req)) return res.status(401).json({ ok: false, erro: 'Faca login.' }); if (!ambienteHomologacao.ehHomologacao()) return res.status(404).json({ ok: false, codigo: 'nao_homologacao', erro: 'Ofertas simuladas existem somente em homologacao.' }); try { const usuario = loginAtual(req); const atual = await filaUsuario.carregarFila(usuario); const existentes = new Set((atual.fila || []).map((i) => String((i.p || i.oferta || i).id || ''))); const simuladasPorId = new Map(ambienteHomologacao.ofertasSimuladas().map((o) => [o.id, o])); const filaReparada = (atual.fila || []).map((i) => { const sim = simuladasPorId.get(String((i.p || i.oferta || i).id || '')); return sim ? Object.assign({}, i, { p: sim, oferta: sim, titulo: sim.titulo, msg: sim.mensagemPronta, mensagem: sim.mensagemPronta, estado: 'pendente', simuladaHomologacao: true, aprovacaoId: undefined, mensagemAprovada: undefined, exigeNovaAprovacao: undefined, motivoNovaAprovacao: undefined }) : i; }); const novas = ambienteHomologacao.ofertasSimuladas().filter((o) => !existentes.has(o.id)).map((o) => ({ p: o, oferta: o, titulo: o.titulo, msg: o.mensagemPronta, mensagem: o.mensagemPronta, estado: 'pendente', selecionada: true, simuladaHomologacao: true })); const salva = await filaUsuario.salvarFila(usuario, filaReparada.concat(novas), { baseAtualizadoEm: atual.atualizadoEm || null, internoSemBase: !atual.atualizadoEm }); console.log('[homologacao] ofertas_simuladas_carregadas=' + novas.length); res.json({ ok: salva.duravel, simulacao: true, adicionadas: novas.length, fila: salva.fila, resumo: salva.resumo, fonte: salva.fonte, duravel: salva.duravel, aviso: salva.aviso }); } catch (e) { res.status(e.status || 500).json({ ok: false, codigo: e.codigo || undefined, duravel: e.duravel, erro: e.codigo ? e.message : 'Nao foi possivel carregar as ofertas simuladas.' }); } });

app.post('/api/homologacao/simular-lote', async (req, res) => { if (!sessaoValida(req)) return res.status(401).json({ ok: false, erro: 'Faca login.' }); if (!ambienteHomologacao.ehHomologacao()) return res.status(404).json({ ok: false, codigo: 'nao_homologacao', erro: 'Simulacao de lote existe somente em homologacao.' }); try { const usuario = loginAtual(req); const r = await ambienteHomologacao.simularLote(usuario); (r.resultados || []).forEach((x) => { try { whatsappAuto.registrarAtividade({ tipo: 'simulacao', status: x.status || 'simulada', titulo: x.titulo || 'Simulação', usuario, aprovacaoId: x.aprovacaoId || null, motivo: x.motivoDetalhe || x.motivo || null, chaveEvento: (req.body && req.body.execucaoId) ? 'simulacao:' + usuario + ':' + req.body.execucaoId + ':' + (x.aprovacaoId || x.titulo || '') + ':' + (x.status || '') + ':' + (x.codigo || '') : undefined }); } catch (e) {} }); res.json(r); } catch (e) { res.status(500).json({ ok: false, erro: 'Nao foi possivel simular o lote.' }); } });
app.post('/api/homologacao/simular-fila', async (req, res) => { if (!sessaoValida(req)) return res.status(401).json({ ok: false, erro: 'Faca login.' }); if (!ambienteHomologacao.ehHomologacao()) return res.status(404).json({ ok: false, codigo: 'nao_homologacao', erro: 'Simulacao da fila existe somente em homologacao.' }); try { const usuario = loginAtual(req); const atual = await filaUsuario.carregarFila(usuario); const ofertas = (atual.fila || []).filter((i) => i.selecionada === true && i.estado !== 'enviada'); const verificarOperacional = async (oferta) => verificarOfertaOperacional(Object.assign({}, oferta, { _usuario: usuario }));
    // Homologacao sem grupo real: destino simulado explicito (sem
    // WhatsApp), mesmas validacoes do envio real. Grupo real pedido
    // continua exigindo estar nos destinos validados da conta.
    const destinoPedido = destinoDoCorpo(req.body || {}) ||
      ambienteHomologacao.DESTINO_SIMULACAO;
    const destinosValidos = ehAdmin(req)
      ? whatsappAuto.destinosAutorizados()
      : require('./whatsappUsuario').destinosAutorizadosUsuario(usuario);
    if (ambienteHomologacao.ehDestinoSimulacao(destinoPedido)) {
      if (!destinosValidos.includes(destinoPedido)) destinosValidos.push(destinoPedido);
    } else if (!destinosValidos.includes(destinoPedido)) {
      return res.status(403).json({ ok: false, codigo: 'destino_invalido', erro: 'Destino fora dos grupos desta conta; simulacao bloqueada.' });
    }
    const resultadoSimulacao = await ambienteHomologacao.simularFilaSelecionada(usuario, ofertas, verificarOperacional, {
      destinoJid: destinoPedido,
      destinosValidos,
      comprovarLink: (link, u, m) => require('./envioSeguro').titularidadeLinkComprovada(link, u, m)
    });
    (resultadoSimulacao.resultados || []).forEach((x) => { try { whatsappAuto.registrarAtividade({ tipo: 'simulacao', status: x.status || 'simulada', titulo: x.titulo || 'Simulação', usuario, aprovacaoId: x.aprovacaoId || null, motivo: x.motivoDetalhe || x.motivo || null, chaveEvento: (req.body && req.body.execucaoId) ? 'simulacao:' + usuario + ':' + req.body.execucaoId + ':' + (x.aprovacaoId || x.titulo || '') + ':' + (x.status || '') + ':' + (x.codigo || '') : undefined }); } catch (e) {} });
    // Estado unico: reconfirmacao que nao comprova identidade/preco
    // rebaixa o item aprovado para revisao NA FILA DO SERVIDOR; a
    // tela recebe a fila ja rebaixada e nao mostra aprovado fantasma.
    // CAS por item sobre a fila ATUAL (nao o snapshot do inicio da
    // simulacao): alteracao concorrente nao e sobrescrita.
    try {
      const rebaixa = await filaUsuario.rebaixarAprovacoes(
        usuario, resultadoSimulacao.resultados || []);
      if (rebaixa.rebaixadas.length) {
        resultadoSimulacao.fila = rebaixa.fila;
        resultadoSimulacao.resumo = rebaixa.resumo;
        resultadoSimulacao.rebaixadasParaRevisao = rebaixa.rebaixadas.length;
      }
    } catch (e) {
      if (e.codigo !== 'FILA_DESATUALIZADA') throw e;
      resultadoSimulacao.fila = e.atual ? e.atual.fila : atual.fila;
      resultadoSimulacao.resumo = e.atual ? e.atual.resumo : null;
      resultadoSimulacao.rebaixadasParaRevisao = 0;
      resultadoSimulacao.avisoFila =
        'A fila foi alterada em outro aparelho durante a simulação; ' +
        'nenhuma alteração concorrente foi sobrescrita. Atualize e ' +
        'simule novamente para rebaixar a aprovação não reconfirmada.';
    }
    res.json(resultadoSimulacao); } catch (e) { res.status(e.status || 500).json({ ok: false, codigo: e.codigo || undefined, duravel: e.duravel, erro: e.codigo ? e.message : 'Nao foi possivel simular a fila selecionada.' }); } });

// --- Envio automatico em lote no WhatsApp (nao oficial, desligado por padrao) ---
app.get('/api/whatsapp-auto/status', async (req, res) => {
  if (!sessaoValida(req)) return res.status(401).json({ erro: 'Nao autenticado.' });
  if (!ehAdmin(req)) {
    // Operador: visao minima propria, sem QR/log/alertas/grupos principais.
    const meu = require('./whatsappUsuario');
    const e = meu.estado(loginAtual(req));
    const reg = meu.registro(loginAtual(req));
    return res.json({ operador: true, conectado: Boolean(e.conectado), pausado: false,
      processando: false, grupoJid: '', gruposJids: [], gruposNomes: [], grupoNome: '',
      destinos: reg.destinos || [], limiteDiario: 0, enviadosHoje: 0, restantesHoje: 0 });
  }
  await alertasAcesso.central().carregarDoHistorico(); whatsappAuto.inicializarEstadoRemoto(); const st=whatsappAuto.status(); st.despertador=despertador.avaliar({agendamento:(st.config&&st.config.agendamento)||{},rodando:!!(st.processador&&st.processador.rodando)}); res.json(st);
});
app.get('/api/whatsapp-auto/log', async (req, res) => { if (!sessaoValida(req)) return res.status(401).json({ erro: 'Nao autenticado.' }); const usuario = loginAtual(req); const admin = ehAdmin(req); let log = whatsappAuto.log().filter((l) => admin || !l.usuario || l.usuario === usuario); const limiteLog = Math.max(1, Math.min(100, Number(req.query.limite) || 100)); try { const limiteHist = Math.max(1, Math.min(100, Number(req.query.limite) || 100)); const hist = await require('./supabaseHistorico').listar(limiteHist); const eventos = (hist && hist.dados) || []; eventos.forEach((e) => { const d = e.detalhe || {}; const dono = d.usuario || e.usuario; if (!admin && dono && dono !== usuario) return; log.push({ em: d.em || e.criado_em, tipo: d.tipo || e.tipo || null, status: e.status || d.status || 'registrado', titulo: d.titulo || d.tipo || e.tipo || 'Registro', usuario: dono || null, aprovacaoId: d.aprovacaoId || null, grupoNome: d.grupoNome || null, grupoJid: e.grupo_jid || null, motivo: d.motivo || null, eventoId: d.eventoId || e.id || null, chaveEvento: d.chaveEvento || e.chave_idempotencia || null, id: e.id || null, chave_idempotencia: e.chave_idempotencia || null }); }); } catch (e) {} log = require('./supabaseHistorico').deduplicarExibicao(log); log.sort((a,b)=>String(b.em||'').localeCompare(String(a.em||''))); res.json({ log: log.slice(0, limiteLog) }); });
app.post('/api/whatsapp-auto/config', exigirAdmin, async (req, res) => {
  try { res.json(await whatsappAuto.salvarConfig(Object.assign({}, req.body || {}, { _ator: loginAtual(req) }))); }
  catch (e) { registrarErro("rota whatsapp-auto/config", e); res.status(400).json({ erro: e.message }); }
});
app.post('/api/whatsapp-auto/conectar', exigirAdmin, async (req, res) => {
  try { res.json(await whatsappAuto.conectar()); }
  catch (e) { registrarErro("rota whatsapp-auto/conectar", e); res.status(400).json({ erro: e.message }); }
});
app.post('/api/whatsapp-auto/desconectar', exigirAdmin, async (req, res) => {
  try { res.json(await whatsappAuto.desconectar(!!(req.body && req.body.apagarSessao))); }
  catch (e) { res.status(400).json({ erro: e.message }); }
});
app.get('/api/whatsapp-auto/grupos', exigirAdmin, async (req, res) => {
  try { res.json({ grupos: await whatsappAuto.listarGrupos() }); }
  catch (e) { res.status(400).json({ erro: e.message }); }
});
app.get('/api/whatsapp-auto/lote-atual', async (req, res) => { if (!sessaoValida(req)) return res.status(401).json({ ok: false, erro: 'Sessao invalida.' }); try { const usuario = loginAtual(req); const st = whatsappAuto.status(); const filaDados = await filaUsuario.carregarFila(usuario); const itens = await loteEstado.listarItensUsuario(usuario); const adminLote = ehAdmin(req); const resumo = loteAtual.resumirLoteAtual({ usuario, destino: adminLote ? (st.grupoNome || null) : null, conectado: adminLote ? st.conectado : false, processando: adminLote ? st.processando : false, intervaloSegundos: adminLote ? st.intervaloSegundos : 0, limiteDiario: adminLote ? st.limiteDiario : 0, contadorDiario: adminLote ? st.contadorDiario : 0, enviadosHoje: adminLote ? st.enviadosHoje : 0, fila: filaDados.fila, itens }); return res.json(Object.assign({ ok: true }, resumo, { filaResumo: filaDados.resumo, filaFonte: filaDados.fonte, filaDuravel: filaDados.duravel, filaAviso: filaDados.aviso })); } catch (erro) { registrarErro('rota whatsapp-auto/lote-atual', erro); return res.status(erro.status || 500).json({ ok: false, codigo: erro.codigo || 'lote_atual_indisponivel', duravel: erro.duravel, erro: erro.codigo ? erro.message : 'Não foi possível ler o lote atual agora. Tente atualizar em instantes.' }); } }); app.get('/api/whatsapp-auto/fila', async (req, res) => { if (!sessaoValida(req)) return res.status(401).json({ ok: false, erro: 'Nao autenticado.' }); try { return res.json(await filaUsuario.carregarFila(loginAtual(req))); } catch (erro) { console.log('[fila] carregar_falhou codigo=' + (erro.codigo || 'erro') + ' status=' + (erro.status || 500) + ' supabaseHttp=' + (erro.httpStatus || '-') + ' supabaseCodigo=' + (erro.codigoSupabase || '-')); return res.status(erro.status || 500).json({ ok: false, codigo: erro.codigo || undefined, duravel: erro.duravel === undefined ? false : erro.duravel, fonte: erro.fonte || undefined, httpStatus: erro.httpStatus || undefined, codigoSupabase: erro.codigoSupabase || undefined, erro: String(erro.message || erro) }); } }); app.put('/api/whatsapp-auto/fila', async (req, res) => { if (!sessaoValida(req)) return res.status(401).json({ erro: 'Nao autenticado.' }); if (!req.body || !Array.isArray(req.body.fila)) return res.status(400).json({ erro: 'Envie { fila: [...] }.' }); /* Reidrata duplicacao omitida no transporte (413 lote 60) antes de enriquecimento/saneamento; forma persistida identica, limite 512kb inalterado. */ require('./filaTransporte').reidratarFilaTransporte(req.body.fila); try { const usuarioFila = loginAtual(req); try { const mlApi = require('./mercadolivreApi'); const credMl = await require('./credenciaisUsuario').obterAsync(usuarioFila).catch(() => ({})); const alvos = new Map(); req.body.fila.forEach((item) => { const p = (item && (item.p || item.oferta)) || item; if (!p || item.selecionada !== true || p.enriquecidoEm || require('./ambienteHomologacao').ehOfertaSimulada(p)) return; if ((p.precoSnapshot && p.mensagemAprovada) || p.etapaOferta === 'aprovada' || (item.precoSnapshot && item.mensagemAprovada)) { return; } /* Aprovada nao e enriquecida neste salvamento; marcar exigeNovaAprovacao aqui apagava a aprovacao registrada do resumo a cada PUT. */ const link = String(p.linkAfiliado || p.link || ''); if (!require('./envioSeguro').urlMlAutorizada(link)) return; const chave = String(p.itemId || p.id || link); if (!alvos.has(chave)) alvos.set(chave, []); alvos.get(chave).push({ item, p }); }); const chaves = Array.from(alvos.keys()); let indice = 0; const trabalhador = async () => { while (indice < chaves.length) { const chave = chaves[indice++]; const grupo = alvos.get(chave); try { const enriquecida = await mlApi.enriquecerOfertaMl(grupo[0].p, { cookie: credMl.mlCookie || credMl.mlLinkbuilderCookie, etiqueta: credMl.mlEtiqueta || credMl.mlLinkbuilderEtiqueta, usuario: usuarioFila }); grupo.forEach(({ item, p }) => { Object.assign(p, enriquecida); if (item && item !== p) { item.msg = enriquecida.mensagemProposta; item.mensagem = enriquecida.mensagemProposta; item.precoSnapshot = enriquecida.precoSnapshot; delete item.motivo; } }); } catch (e) { grupo.forEach(({ item, p }) => { const snapFila = p.precoSnapshot || {}; const incondicionalComprovado = Number(snapFila.precoCentavos) > 0 && !snapFila.condicaoPagamento && !snapFila.erroPreco && /^(hub-ml|pagina-ml|api-ml|oauth-ml)/.test(String(snapFila.fonte || p.fontePreco || p.fonte || '')) && Boolean(p.itemId || snapFila.itemId); if (incondicionalComprovado) { /* Preco incondicional comprovado no Garimpo (card estruturado sem Pix): falha de leitura da pagina nao inventa condicao nem bloqueia; snapshot e a fonte unica e a reconfirmacao operacional confere antes de simular/enviar. */ p.condicaoIndeterminada = false; p.enriquecimentoPendente = e.codigo || 'leitura_pagina_falhou'; p.selecionavel = true; p.motivoBloqueio = null; if (item && item !== p) delete item.motivo; return; } p.condicaoIndeterminada = true; p.enriquecimentoErro = e.codigo || 'preco_nao_encontrado'; const motivoEnriq = 'Não selecionável: ' + String(e.message || 'não foi possível confirmar preço/condição (Pix/parcelas) na página do anúncio; oferta bloqueada até nova leitura.') ; p.motivoBloqueio = motivoEnriq; p.selecionavel = false; if (p.dadosComerciais) p.dadosComerciais = Object.assign({}, p.dadosComerciais, { condicaoIndeterminada: true, enriquecimentoErro: p.enriquecimentoErro, erroPreco: 'condicao_pagamento_indeterminada' }); if (item && item !== p) item.motivo = motivoEnriq; }); console.log('[ml-enriquecer] codigo=' + (e.codigo || 'erro') + ' usuario=' + usuarioFila); } } }; await Promise.all([trabalhador(), trabalhador(), trabalhador()]); } catch (e) { console.log('[ml-enriquecer] falhou sem bloquear salvamento'); } // Saneamento: salvar/selecionar NAO aprova; aprovacao explicita via /api/ofertas/aprovar.
      return res.json(await filaUsuario.salvarFila(usuarioFila, req.body.fila, { baseAtualizadoEm: req.body.baseAtualizadoEm || null, exigirBase: true })); } catch (erro) { if (erro.codigo === 'FILA_DESATUALIZADA') return res.status(409).json({ ok: false, codigo: erro.codigo, erro: erro.message, atual: erro.atual }); console.log('[fila] salvar_falhou codigo=' + (erro.codigo || 'erro') + ' status=' + (erro.status || 500) + ' supabaseHttp=' + (erro.httpStatus || '-') + ' supabaseCodigo=' + (erro.codigoSupabase || '-')); return res.status(erro.status || 500).json({ ok: false, codigo: erro.codigo || undefined, duravel: erro.duravel === undefined ? false : erro.duravel, persistida: false, fonte: erro.fonte || undefined, httpStatus: erro.httpStatus || undefined, codigoSupabase: erro.codigoSupabase || undefined, erro: String(erro.message || erro) }); } }); // OS-001D fechamento: resolucao estrita do modelo pedido. Modelo
// selecionado indisponivel/inexistente ou falha ao carregar o padrao
// BLOQUEIA; nunca ha fallback silencioso para outro modelo/sem modelo.
async function ofertaComModeloResolvido(usuario, corpo) {
  const oferta = corpo && corpo.oferta;
  if (!oferta || typeof oferta !== 'object') {
    const e = new Error('Envie { oferta: {...} }.'); e.status = 400; throw e;
  }
  const modelosMensagens = require('./modelosMensagens');
  const ofertaComModelo = Object.assign({}, oferta, { _usuario: usuario });
  delete ofertaComModelo.modeloMensagem;
  delete ofertaComModelo.escolhaModelo;
  // Tres escolhas explicitas e distintas; formato ambiguo/legado
  // (modeloId solto, semModelo, ausencia) nao e interpretado.
  const escolhaBruta = corpo && corpo.escolhaModelo;
  const tipo = escolhaBruta && typeof escolhaBruta === 'object'
    ? String(escolhaBruta.tipo || '') : '';
  const invalida = () => {
    const e = new Error('Escolha de modelo invalida; selecione modelo padrao, ' +
      'modelo especifico ou sem modelo.');
    e.codigo = 'escolha_modelo_invalida'; e.status = 400; return e;
  };
  if (!['padrao', 'especifico', 'sem'].includes(tipo)) throw invalida();
  if (corpo.modeloId != null || corpo.semModelo != null ||
      corpo.modeloVersao != null) throw invalida();
  if (tipo !== 'especifico' && escolhaBruta.modeloId != null) throw invalida();
  let modelo = null;
  if (tipo === 'especifico') {
    const modeloId = escolhaBruta.modeloId ? String(escolhaBruta.modeloId) : '';
    if (!modeloId) throw invalida();
    modelo = await modelosMensagens.buscar(usuario, modeloId);
    if (!modelo) {
      const e = new Error('Modelo de mensagem nao encontrado nesta conta; operacao bloqueada, sem substituicao silenciosa.');
      e.codigo = 'modelo_nao_encontrado'; e.status = 400; throw e;
    }
  } else if (tipo === 'padrao') {
    // Padrao resolvido NO SERVIDOR, na previa e de novo na aprovacao.
    modelo = await modelosMensagens.padraoDoUsuario(usuario);
    if (!modelo) {
      const e = new Error('Nenhum modelo padrao definido nesta conta; ' +
        'defina um padrao ou escolha explicitamente sem modelo.');
      e.codigo = 'modelo_padrao_ausente'; e.status = 409; throw e;
    }
  }
  const escolhaModelo = { tipo, modeloId: modelo ? modelo.id : null };
  ofertaComModelo.escolhaModelo = escolhaModelo;
  if (modelo) ofertaComModelo.modeloMensagem = modelosMensagens.snapshotModelo(modelo);
  return { ofertaComModelo, modelo, escolhaModelo };
}

function ofertaSimuladaHomologacao(oferta) {
  const amb = require('./ambienteHomologacao');
  return amb.ehHomologacao() && amb.ehOfertaSimulada(oferta) ? amb : null;
}
function respostaOfertaSimulada(oferta, aprovar) {
  const preco = Number(oferta.preco || oferta.price || 0);
  if (!(preco > 0)) {
    const e = new Error('[SIMULAÇÃO] oferta sem preço confirmado; não aprovada.');
    e.codigo = 'sem_preco_confirmado'; e.status = 409; throw e;
  }
  const mensagem = oferta.mensagemPronta || oferta.msg || oferta.mensagem;
  if (aprovar) return Object.assign({}, oferta, {
    mensagemAprovada: mensagem, msg: mensagem, mensagemPronta: mensagem,
    aprovacaoId: 'simulacao-homologacao-' + oferta.id,
    aprovacaoVersao: 1, aprovadoEm: new Date().toISOString(),
    etapaOferta: 'aprovada', simuladaHomologacao: true, simulado: true,
    exigeNovaAprovacao: false
  });
  return { previaId: 'previa-simulacao-' + oferta.id,
    mensagemFinal: mensagem, escolhaModelo: { tipo: 'sem', modeloId: null },
    modeloId: null, modeloVersao: null,
    linkAfiliado: oferta.linkAfiliado || oferta.link, simulacao: true };
}
function statusErroModeloPrevia(e) {
  if (e && e.status) return e.status;
  if (e && e.codigo === 'modelos_indisponiveis') return 503;
  if (e && ['previa_ausente', 'previa_nao_encontrada', 'previa_divergente',
    'modelo_alterado', 'modelo_conflito_versao', 'modelo_padrao_ausente',
    'modelo_versao_esperada_ausente'].includes(e.codigo)) return 409;
  return 400;
}
// Legado ML sem proveniencia: aprovar nao pode ser mais fraco que
// simular. Antes de registrar previa/aprovacao, reconfirma identidade
// e preco exatos pela mesma fonte operacional da simulacao; sem prova,
// nao aprova e o item permanece em revisao com motivo acionavel.
async function reconfirmarLegadoMlAntesAprovar(usuario, oferta) {
  const snap = (oferta && oferta.precoSnapshot) || {};
  const marketplace = String((oferta && (oferta.marketplace || oferta.plataforma)) ||
    snap.marketplace || '').toLowerCase();
  const link = String(snap.linkAfiliado || (oferta && (oferta.linkAfiliado || oferta.link)) || '');
  const ehMl = marketplace === 'mercadolivre' || marketplace === 'ml' ||
    require('./envioSeguro').urlMlAutorizada(link);
  const ehShopee = marketplace === 'shopee' ||
    require('./envioSeguro').urlShopeeAutorizada(link);
  if (!ehMl && !ehShopee) return false;
  const legado = Boolean(oferta.exigeNovaAprovacao || oferta.motivoNovaAprovacao ||
    (ehMl && oferta.precoSnapshot && (!snap.fonte || !snap.consultadoEm)) ||
    // Shopee antiga com De sem fonte estruturada: API atual nao
    // prova esse De; reconfirmar antes da previa e exibir so o
    // comprovado (Por), em vez de travar o lote em preco_original.
    (ehShopee && snap.precoOriginalCentavos && !snap.fonteDe));
  if (!legado) return false;
  const candidata = require('./envioSeguro').aprovarOferta(oferta, usuario);
  const r = await verificarOfertaOperacional(
    Object.assign({}, candidata, { _usuario: usuario }));
  if (ehShopee && r && r.snapshotAtual &&
      (r.ok === true || (Array.isArray(r.divergencias) &&
        r.divergencias.every((d) => d === 'preco_original' ||
          d === 'percentual_off')))) {
    const atual = r.snapshotAtual;
    oferta.precoSnapshot = Object.assign({}, atual, {
      modeloMensagem: snap.modeloMensagem || atual.modeloMensagem || null,
      escolhaModelo: snap.escolhaModelo || atual.escolhaModelo || null,
      consultadoEm: snap.consultadoEm || atual.consultadoEm,
      linkAfiliado: snap.linkAfiliado || atual.linkAfiliado });
    oferta.titulo = atual.titulo || oferta.titulo;
    oferta.preco = atual.precoCentavos / 100;
    oferta.precoOriginal = atual.precoOriginalCentavos
      ? atual.precoOriginalCentavos / 100 : null;
    oferta.precoAntigo = oferta.precoOriginal;
    oferta.percentualOff = atual.percentualOff;
    oferta.fontePreco = 'reconfirmacao-operacional-shopee';
    oferta.fonte = oferta.fontePreco;
    oferta.consultadoEm = snap.consultadoEm || atual.consultadoEm;
    delete oferta.mensagemAprovada;
    return true;
  }
  if (!r || r.ok !== true) {
    const e = new Error('Identidade/preço do anúncio legado não reconfirmados; ' +
      'a oferta permanece em revisão e não foi aprovada. Reconecte o Mercado Livre ' +
      'se necessário e toque Aprovar de novo, ou gere a oferta novamente pelo ' +
      'Garimpo/Buscar pelo link. Nenhum semelhante foi usado.' +
      (r && r.motivo ? ' Motivo: ' + r.motivo : ''));
    e.codigo = (r && r.codigo) || 'identidade_nao_confirmada';
    e.status = 409;
    throw e;
  }
  return true;
}
app.post('/api/ofertas/aprovar', async (req, res) => {
  if (!sessaoValida(req)) return res.status(401).json({ ok: false, erro: 'Nao autenticado.' });
  try {
    const usuario = loginAtual(req);
    const ofertaBruta = req.body && req.body.oferta;
    if (ofertaSimuladaHomologacao(ofertaBruta)) return res.json({ ok: true, simulacao: true, oferta: respostaOfertaSimulada(ofertaBruta, true) });
    const { ofertaComModelo } = await ofertaComModeloResolvido(usuario, req.body || {});
    if (await reconfirmarLegadoMlAntesAprovar(usuario, ofertaComModelo)) {
      ofertaComModelo.fontePreco = 'reconfirmacao-operacional-ml';
      ofertaComModelo.fonte = 'reconfirmacao-operacional-ml';
    }
    const aprovada = await require('./envioSeguro').aprovarComPreviaServidor(
      ofertaComModelo, usuario, req.body && req.body.previaId);
    if (!aprovada.aprovacaoPreservada) { try { whatsappAuto.registrarAtividade({ tipo: 'aprovacao', status: 'aprovada',
      titulo: aprovada.titulo || ofertaComModelo.titulo || 'Oferta aprovada',
      usuario, aprovacaoId: aprovada.aprovacaoId || null,
      chaveEvento: 'aprovacao:' + usuario + ':' + (aprovada.aprovacaoId || '') }); } catch (e) {} }
    return res.json({ ok: true, oferta: aprovada });
  } catch (e) {
    return res.status(statusErroModeloPrevia(e)).json({
      ok: false, codigo: e.codigo || undefined,
      divergencias: e.divergencias || undefined, erro: e.message
    });
  }
});
// OS-001D Modelos de Mensagens: CRUD por usuario autenticado, isolamento
// por conta (usuario sempre da sessao, nunca do corpo da requisicao).
const rotaModelos = (fn) => async (req, res) => { if (!sessaoValida(req)) return res.status(401).json({ ok: false, erro: 'Nao autenticado.' }); try { return res.json(Object.assign({ ok: true }, await fn(loginAtual(req), req))); } catch (e) { const status = e.codigo === 'modelo_nao_encontrado' ? 404 : statusErroModeloPrevia(e); return res.status(status).json({ ok: false, codigo: e.codigo || undefined, erro: e.message }); } };
app.get('/api/modelos-mensagens', rotaModelos(async (usuario) => ({ modelos: await require('./modelosMensagens').listar(usuario) })));
app.post('/api/modelos-mensagens', rotaModelos(async (usuario, req) => ({ modelo: await require('./modelosMensagens').criar(usuario, req.body || {}) })));
app.put('/api/modelos-mensagens/:id', rotaModelos(async (usuario, req) => ({ modelo: await require('./modelosMensagens').atualizar(usuario, req.params.id, req.body || {}) })));
app.delete('/api/modelos-mensagens/:id', rotaModelos(async (usuario, req) => require('./modelosMensagens').excluir(usuario, req.params.id)));
app.post('/api/modelos-mensagens/:id/duplicar', rotaModelos(async (usuario, req) => ({ modelo: await require('./modelosMensagens').duplicar(usuario, req.params.id) })));
app.post('/api/modelos-mensagens/:id/padrao', rotaModelos(async (usuario, req) => ({ modelo: await require('./modelosMensagens').definirPadrao(usuario, req.params.id) })));
// Mensagem FINAL completa antes da aprovacao explicita, composta pelo
// motor central com o modelo da conta (id+versao vinculados). Nao
// aprova nada: so devolve o texto exato para conferencia.
app.post('/api/modelos-mensagens/previsualizar-oferta', async (req, res) => {
  if (!sessaoValida(req)) return res.status(401).json({ ok: false, erro: 'Nao autenticado.' });
  try {
    const usuario = loginAtual(req);
    const ofertaBruta = req.body && req.body.oferta;
    if (ofertaSimuladaHomologacao(ofertaBruta)) return res.json(Object.assign({ ok: true }, respostaOfertaSimulada(ofertaBruta, false)));
    const { ofertaComModelo } = await ofertaComModeloResolvido(usuario, req.body || {});
    if (await reconfirmarLegadoMlAntesAprovar(usuario, ofertaComModelo)) {
      ofertaComModelo.fontePreco = 'reconfirmacao-operacional-ml';
      ofertaComModelo.fonte = 'reconfirmacao-operacional-ml';
    }
    // Registra a previa INTEGRAL no servidor; aprovar exige este id e
    // o conteudo atual precisa ser identico ao registrado.
    const previa = await require('./envioSeguro')
      .registrarPreviaServidor(ofertaComModelo, usuario);
    return res.json(Object.assign({ ok: true }, previa));
  } catch (e) {
    return res.status(statusErroModeloPrevia(e)).json({
      ok: false, codigo: e.codigo || undefined, erro: e.message
    });
  }
});
app.post('/api/disparos/bloqueio-global', exigirAdmin, async (req, res) => { try { const reg = await require('./registroOperacional').definirBloqueioGlobal(Boolean(req.body && req.body.bloqueado)); console.log('[bloqueio-global] bloqueado=' + reg.bloqueado); return res.json({ ok: true, bloqueioGlobal: reg.bloqueado }); } catch (e) { return res.status(500).json({ ok: false, codigo: e.codigo || undefined, erro: e.message }); } });
app.get('/api/disparos/bloqueio-global', async (req, res) => { if (!sessaoValida(req)) return res.status(401).json({ ok: false, erro: 'Nao autenticado.' }); try { return res.json({ ok: true, bloqueioGlobal: await require('./registroOperacional').bloqueioGlobalAtivo() }); } catch (e) { return res.status(500).json({ ok: false, erro: e.message }); } });
app.post('/api/whatsapp-auto/enviar-lote', async (req, res) => {
  try {
    const corpo = req.body || {};
    const login = loginAtual(req);
    if (!ehAdmin(req)) {
      // Excecao controlada Mariana (homologacao): usuario da sessao
      // autenticada, origem fixada pelo servidor, exatamente 1 oferta,
      // socket individual dela (whatsappUsuario), nunca o principal.
      // Destino/aprovacao sao conferidos contra a configuracao do
      // servidor dentro de whatsappUsuario.enviar.
      const ofertasExcecao = Array.isArray(corpo.ofertas) ? corpo.ofertas : [];
      if (!ambienteHomologacao.ehHomologacao() || corpo.simulacao ||
          ofertasExcecao.length !== 1 ||
          !ambienteHomologacao.configExcecaoTransporte()) {
        return res.status(403).json({ erro: 'Somente Lucas + Barbara (admin) podem enviar para o grupo oficial.' });
      }
      const ofertaExcecao = ofertasExcecao[0];
      const destinoExcecao = destinoDoCorpo(corpo);
      const resultadoExcecao = await whatsappUsuario.enviar(login, 'operador',
        destinoExcecao, '', true,
        { oferta: ofertaExcecao, origemOperacao: 'individual-manual' });
      // Conciliacao duravel igual ao motor: Meus Links + sai da fila.
      let avisoExcecao = resultadoExcecao.aviso || null;
      try {
        const conciliacao = await whatsappAuto.conciliarEnviadasServidor(login, null,
          [{ status: 'enviada', usuario: login, enviado_em: new Date().toISOString(),
            oferta: Object.assign({}, ofertaExcecao, { _destinoJid: destinoExcecao }) }],
          { somenteExtras: true });
        if (!conciliacao.completa) avisoExcecao = avisoExcecao || 'auditoria_pendente';
      } catch (eConciliacao) { avisoExcecao = avisoExcecao || 'auditoria_pendente'; }
      let filaAposExcecao = null;
      try {
        const fila = await require('./filaUsuario').removerEnviadas(login,
          [{ titulo: ofertaExcecao.titulo, aprovacaoId: ofertaExcecao.aprovacaoId, estado: 'enviada' }]);
        filaAposExcecao = fila.fila;
      } catch (eFila) { /* fila do navegador reconcilia pelo resultado */ }
      return res.json({ ok: true, usuario: login, destinoJid: destinoExcecao,
        grupoJid: destinoExcecao, grupoNome: resultadoExcecao.grupoNome || null,
        filaRestante: filaAposExcecao, excecaoHomologacao: true,
        resultados: [{ titulo: ofertaExcecao.titulo || null,
          aprovacaoId: ofertaExcecao.aprovacaoId || null,
          destinoJid: destinoExcecao, status: 'enviada',
          mensagemId: resultadoExcecao.mensagemId, aviso: avisoExcecao || undefined }] });
    }
    res.json(await whatsappAuto.enviarLote(corpo.ofertas || [], { usuario: login, simulacao: !!corpo.simulacao, destinoJid: destinoDoCorpo(corpo), rota: (corpo.ofertas || []).length === 1 ? 'individual' : 'lote-automatico' }));
  } catch (e) { res.status(['HOMOLOGACAO_ENVIO_REAL_BLOQUEADO','HOMOLOGACAO_EXCECAO_NEGADA','OFERTA_FICTICIA_LABORATORIO'].includes(e.codigo) ? 403 : 400).json({ ok: false, codigo: e.codigo || undefined, erro: e.message }); }
});

app.post('/api/whatsapp-auto/preview-compartilhado', exigirAdmin, async (req, res) => { try { const corpo = req.body || {}; const oferta = corpo.oferta && typeof corpo.oferta === 'object' ? corpo.oferta : corpo; oferta._usuario = loginAtual(req); oferta.usuario = loginAtual(req); const rota = String(corpo.rota || 'gerador-rapido').replace(/[^a-z0-9_-]/gi, '').slice(0, 40) || 'gerador-rapido'; const resultado = whatsappAuto.aplicarPreviewCompartilhado(oferta, { rota, textoPuro: true }); if (oferta.mensagemAprovada && oferta.precoSnapshot) resultado.payload = require('./ofertaFormato').aplicarFormatoPayload(resultado.payload, oferta); if (!resultado.preview) return res.json({ ok: true, preview: false, motivo: resultado.motivo, texto: resultado.payload.text || '' }); console.log('[preview-compartilhado] rota=' + rota + ' aplicado=sim link_visivel=shopee'); return res.json({ ok: true, preview: true, motivo: 'ok', texto: resultado.payload.text, url: resultado.link, titulo: resultado.titulo, descricao: resultado.descricao }); } catch (erro) { console.log('[preview-compartilhado] erro=' + String(erro && erro.message || erro).slice(0, 120)); return res.status(400).json({ ok: false, preview: false, motivo: 'erro', erro: 'Nao foi possivel montar o preview.' }); } }); app.post('/api/whatsapp-auto/enviar-manual-preview', exigirAdmin, async (req, res) => { try { const corpo = req.body || {}; const oferta = corpo.oferta; if (!oferta || typeof oferta !== 'object' || Array.isArray(oferta)) return res.status(400).json({ ok: false, erro: 'Envie exatamente uma oferta.' }); oferta._usuario = loginAtual(req); const rota = String(corpo.rota || 'manual-preview').replace(/[^a-z0-9_-]/gi, '').slice(0, 40) || 'manual-preview'; const resultado = await whatsappAuto.enviarOfertaPreview(oferta, { usuario: loginAtual(req), simulacao: !!corpo.simulacao, destinoJid: destinoDoCorpo(corpo) }); return res.json(resultado); } catch (erro) { const msg = String(erro && erro.message || erro); return res.status(erro.codigo === 'HOMOLOGACAO_ENVIO_REAL_BLOQUEADO' ? 403 : /desconectado/i.test(msg) ? 409 : 400).json({ ok: false, codigo: erro.codigo || undefined, erro: msg }); } }); app.post('/api/whatsapp-auto/teste-preview', exigirAdmin, async (req, res) => {
  try {
    const corpo = req.body || {};
    const oferta = corpo.oferta;
    if (!oferta || typeof oferta !== 'object' || Array.isArray(oferta)) return res.status(400).json({ erro: 'Envie exatamente uma oferta.' });
    if (![oferta.loja, oferta.mercado, oferta.marketplace, oferta.link].some(function (campo) { return /shopee/i.test(String(campo || '')); })) return res.status(400).json({ erro: 'O teste de preview aceita somente oferta Shopee.' });
    const st = whatsappAuto.status();
    if (String(process.env.HOMOLOGACAO || '') === '1' && !corpo.simulacao) return res.status(403).json({ ok: false, codigo: 'HOMOLOGACAO_ENVIO_REAL_BLOQUEADO', erro: 'Homologação: envio real bloqueado. Use a simulação; nada foi enviado ao WhatsApp.' });
    if (!corpo.simulacao && !st.conectado) return res.status(409).json({ erro: 'WhatsApp nao conectado. Nada foi enviado.' });
    if (!whatsappAuto.destinoTesteValido(st, await whatsappAuto.listarGrupos().catch(function () { return []; }))) return res.status(409).json({ erro: 'Destino nao e AffiliateSync_TESTE. Nada foi enviado.', grupoNome: st.grupoNome || '' });
    const destinoTeste = destinoDoCorpo(corpo);
    if (destinoTeste && destinoTeste !== st.grupoJid) return res.status(409).json({ ok: false, codigo: 'destino_invalido', erro: 'Destino selecionado nao e o grupo de teste configurado. Nada foi enviado.', grupoNome: st.grupoNome || '' });
    const resultado = await whatsappAuto.enviarLote([oferta], { simulacao: !!corpo.simulacao, rota: 'teste-preview', textoPuro: true, ignorarPausa: true, usuario: loginAtual(req), destinoJid: destinoTeste });
    return res.json(Object.assign({}, resultado, { textoPuro: true })); } catch (e) { registrarErro('rota whatsapp-auto/teste-preview', e); if (res.headersSent) return; return res.status(400).json({ erro: e.message }); }
});
app.post('/api/whatsapp-auto/pausar', exigirAdmin, async (req, res) => { try { res.json(await whatsappAuto.pausar()); } catch (e) { res.status(400).json({ erro: e.message }); } });
app.post('/api/whatsapp-auto/retomar', async (req, res) => { if (!sessaoValida(req)) return res.status(401).json({ ok: false, erro: 'Nao autenticado.' }); try { res.json(await whatsappAuto.retomarLote(loginAtual(req))); } catch (e) { res.status(e.codigo === 'whatsapp_desconectado' ? 409 : 400).json({ ok: false, codigo: e.codigo || undefined, pendentes: e.pendentes, erro: e.message }); } });
app.post('/api/whatsapp-auto/cancelar', exigirAdmin, async (req, res) => { try { res.json(await whatsappAuto.cancelar()); } catch (e) { res.status(400).json({ erro: e.message }); } });
app.post('/api/whatsapp-auto/rodar-manual', exigirAdmin, async (req, res) => { try { res.json(await whatsappAuto.enviarLote(req.body.ofertas || [], { usuario: loginAtual(req), simulacao: req.body.simulacao !== false, manual: true, destinoJid: destinoDoCorpo(req.body) })); } catch (e) { res.status(e.codigo === 'HOMOLOGACAO_ENVIO_REAL_BLOQUEADO' ? 403 : 400).json({ ok: false, codigo: e.codigo || undefined, erro: e.message }); } });
app.get('/api/backup/semanal', exigirAdmin, async (req, res) => { try { const u=normalizarUrlSupabase(process.env.SUPABASE_URL); const k=process.env.SUPABASE_SERVICE_ROLE_KEY; const nomes=['historico_eventos','lote_estado','lote_itens','lote_contador_diario','whatsapp_sessao','modelos_mensagens','previas_aprovacao_ofertas','aprovacoes_ofertas','links_afiliado_registro','envios_auditoria','controle_disparo','agendamentos_lote']; const b=await despertador.exportarBackup({ lerTabelas: async () => { const t={}; for (const n of nomes) { const r=await fetch(u+'/rest/v1/'+n+'?select=*',{headers:{apikey:k,Authorization:'Bearer '+k}}); t[n]=await r.json(); } return t; }, escreverArquivo: async (nome,conteudo) => { const fs=require('fs'); fs.mkdirSync('backups',{recursive:true}); fs.writeFileSync('backups/'+nome,conteudo); } }); res.setHeader('Content-Disposition','attachment; filename="'+b.nome+'"'); res.type('application/json').send(b.conteudo); } catch (e) { res.status(500).json({ erro: e.message }); } });
const despertadorLote=despertador.criarDespertador({ obterAgendamento: async () => { const st=whatsappAuto.status(); return (st.config&&st.config.agendamento)||{}; }, ping: async () => { const base=process.env.RENDER_EXTERNAL_URL; if (base) await fetch(base.replace(/\/$/,'')+'/health').catch(()=>{}); }, registrar: async (e) => { try { await require('./supabaseHistorico').registrar(e); } catch (err) {} }, rodarLote: async () => { const st=whatsappAuto.status(); const pendentes=((st.estadoLote&&st.estadoLote.itens)||[]).filter(i=>i.status==='pendente').map(i=>i.oferta||i); await whatsappAuto.enviarLote(pendentes,{simulacao:true,agendado:true}); } });
setInterval(() => { despertadorLote.tick().catch(()=>{}); }, 60000);
app.post('/api/resolver-link', async (req, res) => {
  if (!sessaoValida(req)) return res.status(401).json({ erro: 'Nao autenticado.' });
  try {
    // Allowlist hop a hop + identidade exata + titularidade da conta
    // no modulo central; dominio arbitrario bloqueado sem requisicao,
    // sem identidade comprovada bloqueia sem produto semelhante.
    const resolvido = await require('./envioSeguro').resolverLinkMarketplace(
      String((req.body && req.body.url) || ''), { usuario: loginAtual(req) });
    console.log('[resolver-link] ok fonte=' + (resolvido.fonteIdentidade || '-') +
      ' shopId=' + (resolvido.shopId || '-') + ' itemId=' + (resolvido.itemId || '-'));
    return res.json(Object.assign({}, resolvido, { titulo: '', imagem: '', preco: '' }));
  } catch (e) {
    // So host colado (sem codigo do link) + codigo do erro.
    let hostColado = '-';
    try { hostColado = new URL(String((req.body && req.body.url) || '')).hostname; } catch (_) {}
    console.log('[resolver-link] falhou codigo=' + (e.codigo || 'resolucao_falhou') +
      ' host=' + hostColado + ' status=' + (e.status || 400));
    return res.status(e.status || 400).json({
      ok: false, codigo: e.codigo || 'resolucao_falhou', erro: e.message });
  }
});
app.get("/minha-shopee", (req, res) => { if (!sessaoValida(req)) return res.redirect("/login"); return res.redirect("/#config/integracoes"); });
app.get("/api/minha-shopee/status", async (req, res) => { if (!sessaoValida(req)) return res.status(401).json({ erro: "Faca login." }); try { const login = loginAtual(req); const status = await shopeeConta.statusDaConta(login); res.json({ conectado: status.conectado, fallbackAdmin: login === "lucas-barbara" && !status.conectado }); } catch (erro) { return responderErroShopee(res, erro); } });
app.post("/api/minha-shopee/conectar", async (req, res) => { if (!sessaoValida(req)) return res.status(401).json({ erro: "Faca login." }); const appId = String((req.body || {}).appId || "").trim(); const secret = String((req.body || {}).secret || "").trim(); if (!appId || !secret) return res.status(400).json({ erro: "Cole o App ID e o Secret completos." }); try { await shopeeApi.testarCredenciaisShopee({ appId, secret }); await shopeeConta.salvarCredenciais(loginAtual(req), appId, secret); res.json({ conectado: true }); } catch (erro) { return responderErroShopee(res, erro); } });
app.post("/api/minha-shopee/remover", async (req, res) => { if (!sessaoValida(req)) return res.status(401).json({ erro: "Faca login." }); try { await shopeeConta.removerCredenciais(loginAtual(req)); res.json({ conectado: false }); } catch (erro) { return responderErroShopee(res, erro); } });

app.get('/api/shopee/status', async (req, res) => { if (!sessaoValida(req)) return res.status(401).json({ erro: 'Faca login.' }); try { const login=loginAtual(req); const status=await shopeeConta.statusDaConta(login); const fallback=login==='lucas-barbara' && Boolean(process.env.SHOPEE_APP_ID && process.env.SHOPEE_APP_SECRET); const configurada = status.conectado || fallback; res.json({ configurada, conectado: configurada, conectada: configurada, propria: status.conectado, fallbackAdmin: fallback && !status.conectado }); } catch (erro) { return responderErroShopee(res, erro); } });

app.get('/api/shopee/buscar', async (req, res) => {
  const lerInteiro = (nome, padrao) => {
    const valor = req.query[nome];
    if (valor === undefined || valor === '') {
      return padrao;
    }
    if (typeof valor !== 'string' || !/^-?\d+$/.test(valor)) {
      return null;
    }
    const inteiro = Number(valor);
    return Number.isSafeInteger(inteiro) ? inteiro : null;
  };

  const page = lerInteiro('page', 1);
  const limit = lerInteiro('limit', 20);
  const sortType = lerInteiro('sortType', 2);
  const listType = lerInteiro('listType', 0);
    const itemIdBruto = lerInteiro('itemId', null);
    const shopIdBruto = lerInteiro('shopId', null);
    const itemId = itemIdBruto;
    const shopId = shopIdBruto;
  if ([page, limit, sortType, listType].some(valor => valor === null) ||
      page < 1 || page > 100 || limit < 1 || limit > 50 ||
      sortType < 1 || sortType > 5 || listType < 0 || listType > 5 ||
      (req.query.itemId !== undefined && req.query.itemId !== '' && !(itemId > 0)) ||
      (req.query.shopId !== undefined && req.query.shopId !== '' && !(shopId > 0))) {
    return res.status(400).json({ erro: 'Parâmetros de busca Shopee fora da faixa válida (page, limit, sortType, listType, itemId, shopId).' });
  }

  try {
    const qOriginal = typeof req.query.q === 'string' ? req.query.q : '';
    const tentativasShopee = qOriginal.trim() && !shopId && !itemId
      ? garimpoRelevancia.keywordsProgressivas(qOriginal) : [qOriginal];
    let resultado = null;
    for (let tentativaShopee = 0; tentativaShopee < tentativasShopee.length; tentativaShopee++) {
    resultado = await shopeeApi.buscarOfertasShopee({ credenciais: (await credenciaisShopee(req)).credenciais,
      keyword: tentativasShopee[tentativaShopee],
      page,
      limit: qOriginal.trim() ? Math.min(40, Math.max(limit, limit * 2)) : limit,
      sortType,
      listType,
      itemId,
      shopId
    });
    if (resultado.httpStatus < 200 || resultado.httpStatus >= 300 || resultado.dados?.errors) {
      // Nome completo pode voltar indisponivel na API enquanto o
      // termo progressivo funciona (Bolsa Luxor). Erro transitorio
      // tenta a proxima keyword; autenticacao/configuracao param ja.
      const errosShopee = (resultado.dados && resultado.dados.errors) || [];
      const textoErroShopee = errosShopee.map((e) =>
        (e && (e.message || e.extensions && e.extensions.code)) || '').join(' ');
      const classeShopee = ambienteHomologacao.classificarErroMarketplace(
        'shopee', { message: textoErroShopee, httpStatus: resultado.httpStatus });
      if (classeShopee.codigo === 'marketplace_indisponivel' &&
          tentativaShopee < tentativasShopee.length - 1) {
        console.log('[shopee-buscar] tentativa=' + (tentativaShopee + 1) +
          '/' + tentativasShopee.length + ' indisponivel; proxima keyword progressiva');
        continue;
      }
      return responderErroDadosShopee(res, resultado);
    }
    let nodesFinaisShopee = 0;
    try {
      const q = qOriginal;
      let nodes = resultado.dados && resultado.dados.data && resultado.dados.data.productOfferV2 && resultado.dados.data.productOfferV2.nodes;
      const nodesApiShopee = Array.isArray(nodes) ? nodes.length : 0;
      if (Array.isArray(nodes)) {
        if (shopId) nodes = nodes.filter((n) => String(n.shopId) === String(shopId));
        if (itemId) nodes = nodes.filter((n) => String(n.itemId) === String(itemId));
        // Servidor normaliza Shopee na entrada (centavos, faixa,
        // snapshot/rotulos/mensagem); interface apenas exibe.
        // Campos crus da API sao preservados para identidade/loja.
        nodes = await Promise.all(nodes.map(async (n) => {
          const normalizado = garimpoPlataformas.norm(n, 'shopee');
          // offerLink nasce da API com as credenciais da conta:
          // registra titularidade ja no Garimpo para o MESMO link
          // seguir imutavel Gerador -> fila -> aprovacao -> payload
          // (encurtar reutiliza, nunca regenera outro codigo).
          if (n.offerLink && n.itemId && n.shopId) {
            try {
              await Promise.race([require('./envioSeguro').registrarLinkGeradoServidor({
                link: n.offerLink, usuario: loginAtual(req),
                marketplace: 'shopee', itemId: String(n.itemId),
                shopId: String(n.shopId),
                fonte: 'shopee-api-offerLink-conta'
              }), new Promise((_, rej) => setTimeout(() => rej(new Error('registro_timeout')), 2500))]);
            } catch (e) { /* encurtar gera/registra depois */ }
          }
          const motivos = [];
          if (!String(n.productName || '').trim()) motivos.push('sem título');
          if (!(normalizado.preco > 0) || normalizado.selecionavel === false && /preço|preco/i.test(normalizado.motivoBloqueio || '')) motivos.push('sem preço comprovado');
          if (!n.imageUrl) motivos.push('sem foto');
          if (!n.itemId || !n.shopId) motivos.push('sem identidade da loja/produto');
          if (!(n.offerLink || n.productLink)) motivos.push('sem link');
          return Object.assign({}, n, normalizado, {
            selecionavel: motivos.length === 0,
            motivoBloqueio: motivos.length ? ('Não selecionável: ' + motivos.join(', ') + '.') : null
          });
        }));
        if (q.trim() && !shopId && !itemId) nodes = garimpoRelevancia.filtrarERanquear(nodes, q, limit);
        else nodes = nodes.slice(0, limit);
        nodesFinaisShopee = nodes.length;
        resultado.dados.data.productOfferV2.nodes = nodes;
        console.log('[shopee-buscar] tentativa=' + (tentativaShopee + 1) + '/' + tentativasShopee.length + ' tokens=' + tentativasShopee[tentativaShopee].split(/\s+/).filter(Boolean).length + ' nodesApi=' + nodesApiShopee + ' nodesRelevancia=' + nodesFinaisShopee);
      }
    } catch (e) { console.log('[shopee-buscar] normalizacao falhou codigo=' + (e.codigo || 'erro')); }
    if (nodesFinaisShopee > 0 || tentativaShopee === tentativasShopee.length - 1) break;
    }
    if (itemId) {
      // Codigo exato nao se perde entre shopeeApi e a resposta.
      if (resultado.codigoExato && resultado.dados &&
          typeof resultado.dados === 'object') {
        resultado.dados.codigoExato = resultado.codigoExato;
      }
      const nodesResp = resultado.dados && resultado.dados.data &&
        resultado.dados.data.productOfferV2 &&
        resultado.dados.data.productOfferV2.nodes;
      console.log('[shopee-buscar] exato itemId=' + itemId +
        ' shopId=' + (shopId || '-') +
        ' nodes=' + (Array.isArray(nodesResp) ? nodesResp.length : 0) +
        ' codigoExato=' + (resultado.codigoExato || '-'));
    }
    return res.status(resultado.httpStatus).json(resultado.dados);
  } catch (erro) {
    return responderErroShopee(res, erro);
  }
});

app.get('/api/shopee/lojas', async (req, res) => {
  if (!sessaoValida(req)) return res.status(401).json({ ok: false, erro: 'nao_autenticado' });
  const keyword = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (!keyword) return res.status(400).json({ ok: false, erro: 'Informe o nome da loja.' });
  try { const lojas = await shopeeApi.buscarLojasShopee({ credenciais: (await credenciaisShopee(req)).credenciais, keyword, limit: 10 }); return res.json({ ok: true, lojas }); }
    catch (erro) { return responderErroShopee(res, erro); }
});

app.post('/api/shopee/encurtar', async (req, res) => {
  if (!sessaoValida(req)) return res.status(401).json({ erro: 'nao_autenticado' });
  const { originUrl, subIds } = req.body || {};
  const origemNormalizada = originUrl
    ? require('./envioSeguro').urlResolucaoAutorizada(originUrl) : null;
  if (originUrl && (!origemNormalizada ||
      !(/(^|\.)shopee\.com(\.br)?$/.test(origemNormalizada.hostname) ||
        require('./envioSeguro').hostShopeeCurto(origemNormalizada.hostname)))) {
    return res.status(400).json({ erro: 'originUrl fora do dominio autorizado da Shopee.' });
  }
  if (!originUrl) {
    return res.status(400).json({ erro: 'originUrl é obrigatório.' });
  }

  try {
    // Identidade comprovada pelo servidor a partir da URL de origem;
    // itemId/shopId do cliente sao apenas conferencia, nunca a prova.
    // Origem curta (s.shopee/shp.ee) sem identidade na URL resolve
    // pelo registro da conta/redirects allowlist, nunca por semelhante.
    let originUrl = origemNormalizada.href;
    let identidade = require('./envioSeguro').identidadeShopeeDaUrl(originUrl);
    let linkRegistradoConta = '';
    if (!identidade) {
      try {
        const resolvido = await require('./envioSeguro')
          .resolverLinkMarketplace(originUrl, { usuario: loginAtual(req) });
        identidade = { shopId: resolvido.shopId, itemId: resolvido.itemId };
        if (resolvido.titularidadeComprovada && resolvido.linkAfiliado) {
          linkRegistradoConta = resolvido.linkAfiliado;
        }
        if (require('./envioSeguro').identidadeShopeeDaUrl(resolvido.finalUrl)) {
          originUrl = resolvido.finalUrl;
        }
      } catch (e) { identidade = null; }
    }
    if (!identidade) return res.status(400).json({ erro: 'identidade_nao_comprovada', mensagem: 'Nao foi possivel comprovar o anuncio Shopee pela URL de origem; link nao gerado sem registro de titularidade.' });
    const itemCliente = req.body && (req.body.itemId || req.body.item_id);
    const shopCliente = req.body && (req.body.shopId || req.body.shop_id);
    if ((itemCliente && String(itemCliente) !== identidade.itemId) || (shopCliente && String(shopCliente) !== identidade.shopId)) {
      return res.status(400).json({ erro: 'identidade_divergente', mensagem: 'Identidade informada diverge do anuncio da URL de origem; link nao gerado.' });
    }
    // Origem de geracao: longo slug exato preservado (descartar o
    // slug pela canonica product/shop/item gerou curto error_page
    // 5q5Wc9gL8r); curto/wrapper/rastreado e canonizado na geracao
    // (origemGeracaoShopee), com canonica como alternativa e destino
    // real do curto conferido antes de devolver/registrar.
    // Link ja registrado para esta conta/anuncio e imutavel:
    // reutiliza o mesmo codigo (Gerador = fila = aprovacao = payload).
    const linkExistente = linkRegistradoConta || String((req.body && (req.body.linkExistente ||
      (req.body.oferta && (req.body.oferta.offerLink || req.body.oferta.linkAfiliado)))) || '').trim();
    // Reuso nunca pela tupla do registro sozinha: offerLink do
    // Garimpo era registrado sem conferir destino e pousava em
    // error_page (5/5 no reteste 5016a6e), contornando a geracao
    // validada. So reutiliza se o destino, resolvido SEM registro,
    // pousar no anuncio exato; senao gera novo canonico validado.
    // Simplificacao CTO: link gerado e registrado pela conta
    // (geracao validada na origem) reutiliza sem resolver o destino
    // de novo a cada encurtar — o resolvedor sem registro caia em
    // error_page de forma intermitente e gerava codigo novo.
    // Resolver destino so quando nao ha registro duravel comprovado
    // (ex.: offerLink do Garimpo, que nascia invalido).
    const registroExistente = linkExistente
      ? await require('./envioSeguro').registroLinkShopeeConta(
          linkExistente, loginAtual(req), identidade)
      : null;
    const duravelExistente = Boolean(registroExistente &&
      registroExistente.estado === 'geracao_servidor');
    let destinoExistenteExato = duravelExistente;
    if (linkExistente && !duravelExistente) {
      try {
        const destino = await require('./envioSeguro')
          .resolverLinkMarketplace(linkExistente, {
            usuario: loginAtual(req), buscarRegistro: async () => null });
        destinoExistenteExato =
          String(destino.shopId) === identidade.shopId &&
          String(destino.itemId) === identidade.itemId;
      } catch (e) { destinoExistenteExato = false; }
      console.log('[shopee-link] reuso destinoExato=' +
        (destinoExistenteExato ? 'sim' : 'nao'));
    }
    const ofertaLinkExistente = Boolean(req.body && req.body.oferta &&
      linkExistente === String(req.body.oferta.offerLink ||
        req.body.oferta.linkAfiliado || '').trim());
    const podeReutilizarExistente = Boolean(linkExistente &&
      destinoExistenteExato && (duravelExistente || registroExistente ||
        ofertaLinkExistente));
    if (podeReutilizarExistente && !duravelExistente) {
      // Destino exato comprovado sem registro: registrar e reutilizar
      // o mesmo codigo, em vez de gerar outro a cada intermitencia
      // do resolvedor (codigo mudando quebra fila/aprovacao).
      await require('./envioSeguro').registrarLinkGeradoServidor({
        link: linkExistente, usuario: loginAtual(req),
        marketplace: 'shopee', itemId: identidade.itemId,
        shopId: identidade.shopId,
        fonte: 'generateShortLink-conta-autenticada' }).catch(() => null);
    }
    if (podeReutilizarExistente) {
      const propostaReuso = garimpoPlataformas.propostaComLinkShopee(
        req.body && req.body.oferta, linkExistente, originUrl, identidade);
      return res.status(200).json(Object.assign(
        { shortLink: linkExistente, reutilizado: true }, propostaReuso,
        { linkAfiliado: linkExistente, itemId: identidade.itemId,
          shopId: identidade.shopId, titularidadeRegistrada: true }));
    }
    const credShopee = await credenciaisShopee(req);
    console.log('[shopee-link] credencialOrigem=' +
      String(credShopee.origem || '-').replace(/[^A-Za-z0-9_.-]/g, ''));
    const resultado = await shopeeApi.gerarLinkCurtoShopee(originUrl, ["affiliatesync", "whatsapp"], credShopee.credenciais, { identidade, validarDestino: true });
    if (resultado.httpStatus < 200 || resultado.httpStatus >= 300) {
      return responderErroDadosShopee(res, resultado);
    }
    const registroLink = await require('./envioSeguro').registrarLinkGeradoServidor({ link: resultado.dados.shortLink, usuario: loginAtual(req), marketplace: 'shopee', itemId: identidade.itemId, shopId: identidade.shopId, variacao: (req.body && (req.body.variacaoId || req.body.modelId)) || null, fonte: 'generateShortLink-conta-autenticada' });
    if (!registroLink) return res.status(500).json({ erro: 'registro_titularidade_falhou', mensagem: 'Link gerado mas titularidade nao registrada; nao use este link, tente novamente.' });
    // Mensagem proposta completa composta NO SERVIDOR (motor central)
    // ja com o link curto exato recem-gerado/registrado: a fila nunca
    // fica com previa vazia nem com o link anterior do garimpo, e o
    // frontend nao reconstroi a mensagem paralelamente. Titulo/preco/
    // faixa sao os do garimpo da conta (conferidos pela identidade);
    // previa final/aprovacao recompoem e conferem no servidor.
    const proposta = garimpoPlataformas.propostaComLinkShopee(
      req.body && req.body.oferta, resultado.dados.shortLink,
      originUrl, identidade);
    return res.status(resultado.httpStatus).json(Object.assign({}, resultado.dados, proposta, { linkAfiliado: resultado.dados.shortLink, itemId: identidade.itemId, shopId: identidade.shopId, titularidadeRegistrada: true }));
  } catch (erro) {
    return responderErroShopee(res, erro); //, detalhes: erro.message });
  }
});

alertasAcesso.central().carregarDoHistorico(); whatsappAuto.inicializarEstadoRemoto().then((e) => console.log("Estado do lote:", e.fonte, e.carregado ? "carregado" : "indisponivel"));
const agendamentosServico=require('./agendamentosLote').registrarRotas(app,{sessaoValida,usuarioDaSessao:(req)=>({usuario:loginAtual(req)}),validarAprovacao:async(usuario,oferta)=>require('./registroOperacional').buscarAprovacao(oferta.aprovacaoId),conectadoUsuario:async(usuario)=>usuario==='lucas-barbara'?true:whatsappUsuario.conectado(usuario),tentarReconectar:async(usuario)=>whatsappUsuario.reconectarControlado(usuario),avisarOperador:async(usuario,msg)=>console.warn('[agendamento-aviso]',usuario,msg),destinoAutorizado:async(usuario,jid)=>{if(jid==='homologacao-simulacao')return ambienteHomologacao.ehHomologacao();await whatsappUsuario.carregarRegistro(usuario).catch(()=>{});return whatsappUsuario.destinosAutorizadosUsuario(usuario).includes(jid);}});agendamentosServico.iniciar(30000);whatsappUsuario.registrarRotas(app,{sessaoValida,verificarOferta:verificarOfertaOperacional,usuarioDaSessao:(req)=>({usuario:loginAtual(req),papel:req.conta&&req.conta.admin?'admin':'operador'})});require('./credenciaisUsuario').registrarRotas(app,{sessaoValida:typeof sessaoValida==='function'?sessaoValida:null,usuarioDaSessao:(req)=>({id:loginAtual(req),papel:req.conta&&req.conta.admin?'admin':'operador'})});require('./linksUsuario').registrarRotas(app,{sessaoValida:typeof sessaoValida==='function'?sessaoValida:null,usuarioDaSessao:(req)=>({id:loginAtual(req),papel:req.conta&&req.conta.admin?'admin':'operador'})});separacaoUsuario.registrarRotas(app,{sessaoValida:typeof sessaoValida==='function'?sessaoValida:null,usuarioDaSessao:(req)=>(contasPainel.usuarioDaSessao?contasPainel.usuarioDaSessao(req):{id:loginAtual(req),papel:req.conta&&req.conta.admin?'admin':'operador'})});try{require("./garimpoPlataformas").registrarRotas(app,{sessaoValida,usuarioDaSessao:(req)=>({id:loginAtual(req),usuario:loginAtual(req),papel:req.conta&&req.conta.admin?'admin':'operador'})});}catch(e){console.error("garimpo-plataformas",e.message);}app.listen(PORT, () => {
  console.log(`🚀 AffiliateSync v2.0 rodando com sucesso na porta ${PORT}`);
});


// URGENTE_PREVIEW_IMAGEM_QUADRADA_20261221
;(function(){
  try{
    if(typeof app==='undefined'||!app||typeof app.get!=='function')return;
    app.get('/oferta/:token/imagem.jpg',async(req,res)=>{
      try{
        const preview=require('./ofertaPreview');
        const dados=preview.decodificar?preview.decodificar(req.params.token):null;
        const imagem=dados&&dados.imagem;
        if(!imagem)return res.status(404).send('Imagem não encontrada');
        const url=new URL(imagem);
        const hosts=['mlstatic.com','susercontent.com','shopee.com.br','shopee.com'];
        if(url.protocol!=='https:'||!hosts.some(h=>url.hostname===h||url.hostname.endsWith('.'+h)))return res.status(400).send('Imagem não permitida');
        const resposta=await fetch(imagem);
        if(!resposta.ok)return res.status(502).send('Imagem indisponível');
        const {lerBufferCompletoLimitado,imagemIntegra,TETO_IMAGEM}=require('./respostaLimitada');
        const entrada=await lerBufferCompletoLimitado(resposta,TETO_IMAGEM);
        if(!entrada||!imagemIntegra(entrada))return res.status(502).send('Imagem indisponível');
        const sharp=require('sharp');
        const saida=await sharp(entrada,{limitInputPixels:25000000}).resize(1200,1200,{fit:'contain',background:{r:255,g:255,b:255,alpha:1}}).jpeg({quality:90}).toBuffer();
        res.set('Content-Type','image/jpeg');res.set('Cache-Control','public, max-age=86400');return res.send(saida);
      }catch(e){return res.status(502).send('Imagem indisponível');}
    });
  }catch(e){}
})();

