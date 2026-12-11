/**
 * AffiliateSync v2.0 — Servidor Central Multi-Marketplace
 * Desenvolvido para o VemDescontinhoAí
*/
const express = require('express');
const fs = require('fs');
const crypto = require('crypto');
const path = require('path');
const { formatarOfertaMercadoLivre } = require('./mercadolivreService');
const { formatarOfertaShopee } = require('./shopeeService');
const shopeeApi = require('./shopeeApi');

const ENV_FILE = path.resolve(__dirname, '.env');
if (typeof process.loadEnvFile === 'function' && fs.existsSync(ENV_FILE)) {
  process.loadEnvFile(ENV_FILE);
}

const app = express();
const PORT = process.env.PORT === undefined ? 3000 : Number(process.env.PORT);
const PUBLIC_DIR = path.resolve(__dirname, 'public');
const INDEX_FILE = path.join(PUBLIC_DIR, 'index.html');

if (!Number.isInteger(PORT) || PORT < 0 || PORT > 65535) {
  throw new RangeError('A variável PORT deve ser um inteiro entre 0 e 65535.');
}

app.use(express.json());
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
function assinarSessao(expiraEm) {
    const payload = Buffer.from(JSON.stringify({ exp: expiraEm })).toString("base64url");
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
        return typeof dados.exp === "number" && dados.exp > Date.now();
    } catch { return false; }
}
const tentativasLogin = new Map();
function loginBloqueado(ip) {
    const agora = Date.now();
    const lista = (tentativasLogin.get(ip) || []).filter((t) => agora - t < 15 * 60 * 1000);
    tentativasLogin.set(ip, lista);
    return lista.length >= 10;
}
function registrarFalhaLogin(ip) {
    const lista = tentativasLogin.get(ip) || [];
    lista.push(Date.now());
    tentativasLogin.set(ip, lista);
}
function paginaLogin(mensagem) {
    const erro = mensagem ? `<div class="erro" role="alert">${mensagem}</div>` : "";
    return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>AffiliateSync — Entrar</title>
<style>
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:20px;background:radial-gradient(circle at top left,rgba(124,58,237,.45),transparent 55%),radial-gradient(circle at bottom right,rgba(56,189,248,.35),transparent 55%),#070b1a;color:#f5f3ff;font-family:Arial,Helvetica,sans-serif}
.card{width:min(92vw,380px);padding:32px;border:1px solid rgba(56,189,248,.35);border-radius:20px;background:rgba(124,58,237,.14);box-shadow:0 20px 60px rgba(0,0,0,.45)}
h1{margin:0 0 8px;font-size:28px}
h1 span{color:#38bdf8}
p{margin:0 0 22px;color:#d8d2ff;line-height:1.5}
label{display:block;margin-bottom:8px;font-weight:bold}
input{width:100%;padding:13px 14px;border:1px solid rgba(56,189,248,.45);border-radius:12px;background:#0b1026;color:#fff;font-size:16px;outline:none}
input:focus{border-color:#38bdf8;box-shadow:0 0 0 3px rgba(56,189,248,.25)}
button{width:100%;margin-top:18px;padding:13px;border:0;border-radius:12px;background:linear-gradient(90deg,#7C3AED,#38bdf8);color:#fff;font-size:16px;font-weight:bold;cursor:pointer}
.erro{margin-bottom:16px;padding:12px 14px;border:1px solid rgba(248,113,113,.55);border-radius:12px;background:rgba(220,38,38,.16);color:#fecaca}
</style>
</head>
<body>
<main class="card">
<h1>Affiliate<span>Sync</span></h1>
<p>Digite a senha do painel para continuar.</p>
${erro}
<form method="post" action="/login">
<label for="senha">Senha</label>
<input id="senha" name="senha" type="password" autocomplete="current-password" required autofocus>
<button type="submit">Entrar</button>
</form>
</main>
</body>
</html>`;
}
app.get("/health", (req, res) => {
    res.json({ status: "ok" });
});
app.get("/login", (req, res) => {
    if (!PANEL_PASSWORD && IS_PRODUCTION) {
        return res.status(503).send(paginaLogin("Painel temporariamente indisponível: senha não configurada no servidor."));
    }
    if (!PANEL_PASSWORD || sessaoValida(req)) return res.redirect("/");
    return res.send(paginaLogin(""));
});
app.post("/login", (req, res) => {
    if (!PANEL_PASSWORD && IS_PRODUCTION) {
        return res.status(503).send(paginaLogin("Painel temporariamente indisponível: senha não configurada no servidor."));
    }
    if (!PANEL_PASSWORD) return res.redirect("/");
    const ip = req.ip || (req.socket && req.socket.remoteAddress) || "desconhecido";
    if (loginBloqueado(ip)) {
        return res.status(429).send(paginaLogin("Muitas tentativas. Aguarde alguns minutos e tente novamente."));
    }
    if (!senhaCorreta(req.body && req.body.senha)) {
        registrarFalhaLogin(ip);
        return res.status(401).send(paginaLogin("Senha incorreta. Confira e tente novamente."));
    }
    tentativasLogin.delete(ip);
    const expiraEm = Date.now() + SESSION_MAX_AGE_MS;
    const seguro = IS_PRODUCTION || req.secure || req.headers["x-forwarded-proto"] === "https";
    res.setHeader("Set-Cookie", SESSION_COOKIE + "=" + encodeURIComponent(assinarSessao(expiraEm)) + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" + Math.floor(SESSION_MAX_AGE_MS / 1000) + (seguro ? "; Secure" : ""));
    return res.redirect("/");
});
app.get("/logout", (req, res) => {
    res.setHeader("Set-Cookie", SESSION_COOKIE + "=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0");
    return res.redirect("/login");
});
app.use((req, res, next) => {
    if (req.path === "/health" || req.path === "/login" || req.path === "/logout") return next();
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


app.use(express.static(PUBLIC_DIR, { index: false }));

app.get('/', (req, res) => {
  res.sendFile(INDEX_FILE);
});

app.get('/api/status', (req, res) => {
  res.json({ 
    status: 'Online', 
    sistema: 'AffiliateSync v2.0', 
    dono: 'Lucas - VemDescontinhoAí',
    plataformas: ['Shopee', 'Mercado Livre']
  });
});

// Rota dinâmica para gerar ofertas a partir do painel
app.post('/api/gerar-oferta', (req, res) => {
  const { marketplace, titulo, precoOriginal, precoPor, linkAfiliado, cupom, freteGratis, loja } = req.body;

  if (!titulo || !precoOriginal || !precoPor || !linkAfiliado) {
    return res.status(400).json({ erro: 'Preencha todos os campos obrigatórios (Título, Preços e Link).' });
  }

  const orig = parseFloat(precoOriginal);
  const atual = parseFloat(precoPor);
  const desconto = orig > 0 ? Math.round(((orig - atual) / orig) * 100) : 0;

  const produto = {
    titulo: titulo.trim(),
    precoOriginal: orig.toFixed(2).replace('.', ','),
    precoPor: atual.toFixed(2).replace('.', ','),
    desconto,
    freteGratis: Boolean(freteGratis),
    score: desconto >= 40 ? 95 : 85,
    loja: typeof loja === 'string' ? loja.trim() : ''
  };

  if (marketplace === 'shopee') {
    return res.json(formatarOfertaShopee(produto, linkAfiliado.trim(), cupom));
  } else {
    return res.json(formatarOfertaMercadoLivre(produto, linkAfiliado.trim(), cupom));
  }
});

// Rotas de Teste Rápido
app.get('/api/teste-ml', (req, res) => {
  const oferta = formatarOfertaMercadoLivre(
    { titulo: 'Fone de Ouvido Bluetooth Sem Fio Gamer TWS', precoOriginal: '199,90', precoPor: '79,90', desconto: 60, score: 95 },
    'https://mercadolivre.com/sec/exemplo123',
    'PROMOCHOCK'
  );
  res.json(oferta);
});

app.get('/api/teste-shopee', (req, res) => {
  const oferta = formatarOfertaShopee(
    { titulo: 'Kit Organizador de Cozinha Multiuso 10 Peças', precoOriginal: '89,90', precoPor: '39,90', desconto: 55, freteGratis: true },
    'https://s.shopee.com.br/exemploShopee123',
    'SHOPEECHEFE'
  );
  res.json(oferta);
});

app.get('/api/shopee/status', (req, res) => {
  const configurada = Boolean(
    process.env.SHOPEE_APP_ID?.trim() &&
    process.env.SHOPEE_APP_SECRET?.trim()
  );
  res.json({ configurada });
});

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
  const limit = lerInteiro('limit', 10);
  const sortType = lerInteiro('sortType', 2);
  const listType = lerInteiro('listType', 0);
  if ([page, limit, sortType, listType].some(valor => valor === null)) {
    return res.status(400).json({ erro: 'Os parâmetros page, limit, sortType e listType devem ser inteiros.' });
  }

  try {
    const resultado = await shopeeApi.buscarOfertasShopee({
      keyword: typeof req.query.q === 'string' ? req.query.q : '',
      page,
      limit,
      sortType,
      listType
    });
    if (resultado.httpStatus < 200 || resultado.httpStatus >= 300 || resultado.dados?.errors) {
      return res.status(502).json({ erro: 'Erro retornado pela Shopee.', dados: resultado.dados });
    }
    return res.status(resultado.httpStatus).json(resultado.dados);
  } catch (erro) {
    return res.status(502).json({ erro: 'Falha ao consultar a Shopee.', detalhes: erro.message });
  }
});

app.post('/api/shopee/encurtar', async (req, res) => {
  const { originUrl, subIds } = req.body || {};
  if (!originUrl) {
    return res.status(400).json({ erro: 'originUrl é obrigatório.' });
  }

  try {
    const resultado = await shopeeApi.gerarLinkCurtoShopee(originUrl, subIds);
    if (resultado.httpStatus < 200 || resultado.httpStatus >= 300) {
      return res.status(502).json({ erro: 'Erro retornado pela Shopee.', dados: resultado.dados });
    }
    return res.status(resultado.httpStatus).json(resultado.dados);
  } catch (erro) {
    return res.status(502).json({ erro: 'Falha ao gerar link na Shopee.', detalhes: erro.message });
  }
});

app.listen(PORT, () => {
  console.log(`🚀 AffiliateSync v2.0 rodando com sucesso na porta ${PORT}`);
});