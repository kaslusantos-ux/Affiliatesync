"use strict";
const crypto = require("node:crypto");

const API = "https://api.mercadolibre.com";
const AUTH = "https://auth.mercadolivre.com.br/authorization";
const COOKIE_STATE = "affiliatesync_ml_oauth_state";

function configuracao(env) {
  env = env || process.env;
  return {
    clientId: String(env.MERCADOLIVRE_CLIENT_ID || env.MERCADOLIVRE_CLIENTE_ID || "").trim(),
    clientSecret: String(env.MERCADOLIVRE_CLIENT_SECRET || env.MERCADOLIVRE_CLIENTE_SECRET || "").trim(),
    redirectUri: String(env.MERCADOLIVRE_REDIRECT_URI || "").trim(),
    accessTokenEnv: String(env.MERCADOLIVRE_ACCESS_TOKEN || "").trim(),
    refreshTokenEnv: String(env.MERCADOLIVRE_REFRESH_TOKEN || "").trim(),
  };
}

function chaveForte(env) {
  env = env || process.env;
  const segredo = String(env.WHATSAPP_SESSION_KEY || env.CREDENCIAIS_CHAVE || env.PANEL_PASSWORD || "").trim();
  if (segredo.length < 16) return null;
  return Buffer.from(crypto.hkdfSync("sha256", segredo, "affiliatesync-ml-oauth", "tokens-mercado-livre-v1", 32));
}

function cifrarBundle(bundle, env) {
  const chave = chaveForte(env);
  if (!chave) throw new Error("Falta uma chave segura no servidor para guardar a autorização do Mercado Livre.");
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", chave, iv);
  const dados = Buffer.concat([cipher.update(JSON.stringify(bundle), "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), dados.toString("base64url")].join(".");
}

function decifrarBundle(texto, env) {
  if (!texto) return null;
  const chave = chaveForte(env);
  if (!chave) return null;
  try {
    const p = String(texto).split(".");
    if (p[0] !== "v1" || p.length !== 4) return null;
    const decipher = crypto.createDecipheriv("aes-256-gcm", chave, Buffer.from(p[1], "base64url"));
    decipher.setAuthTag(Buffer.from(p[2], "base64url"));
    return JSON.parse(Buffer.concat([decipher.update(Buffer.from(p[3], "base64url")), decipher.final()]).toString("utf8"));
  } catch (e) { return null; }
}

function origemReq(req) {
  const proto = String((req.headers && (req.headers["x-forwarded-proto"] || "")) || req.protocol || "https").split(",")[0].trim();
  const host = String((req.headers && (req.headers["x-forwarded-host"] || req.headers.host)) || "").split(",")[0].trim();
  return host ? proto + "://" + host : "";
}

function redirectUri(req, env) {
  const cfg = configuracao(env);
  if (cfg.redirectUri) return cfg.redirectUri;
  const origem = origemReq(req || {});
  return origem ? origem.replace(/\/+$/, "") + "/" : "";
}

function assinarState(payload, env) {
  const cfg = configuracao(env);
  const segredo = cfg.clientSecret || String((env || process.env).PANEL_PASSWORD || "");
  if (!segredo) throw new Error("Falta configurar o segredo do aplicativo Mercado Livre no servidor.");
  const corpo = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const assinatura = crypto.createHmac("sha256", segredo).update(corpo).digest("base64url");
  return corpo + "." + assinatura;
}

function validarState(state, env, agora) {
  try {
    const cfg = configuracao(env);
    const segredo = cfg.clientSecret || String((env || process.env).PANEL_PASSWORD || "");
    const partes = String(state || "").split(".");
    if (!segredo || partes.length !== 2) return null;
    const esperada = crypto.createHmac("sha256", segredo).update(partes[0]).digest("base64url");
    const a = Buffer.from(partes[1]); const b = Buffer.from(esperada);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const payload = JSON.parse(Buffer.from(partes[0], "base64url").toString("utf8"));
    if (!payload.usuario || !payload.nonce || Number(payload.exp) <= (agora || Date.now())) return null;
    return payload;
  } catch (e) { return null; }
}

function cookie(req, nome) {
  const parte = String((req.headers && req.headers.cookie) || "").split(";").map((p) => p.trim()).find((p) => p.startsWith(nome + "="));
  if (!parte) return "";
  try { return decodeURIComponent(parte.slice(nome.length + 1)); } catch (e) { return ""; }
}

function criarServico(opcoes) {
  opcoes = opcoes || {};
  const env = opcoes.env || process.env;
  const fetchFn = opcoes.fetch || fetch;
  const credenciais = opcoes.credenciais || require("./credenciaisUsuario");
  const agora = opcoes.agora || (() => Date.now());

  async function bundleSalvo(usuario) {
    const cifrado = credenciais.obterOAuthAsync ? await credenciais.obterOAuthAsync(usuario) : "";
    return decifrarBundle(cifrado, env);
  }

  async function salvarBundle(usuario, bundle) {
    if (!credenciais.salvarOAuthAsync) throw new Error("Armazenamento seguro da autorização indisponível.");
    await credenciais.salvarOAuthAsync(usuario, bundle ? cifrarBundle(bundle, env) : "");
  }

  function bundleDeResposta(dados, anterior) {
    anterior = anterior || {};
    return {
      accessToken: dados.access_token || "",
      refreshToken: dados.refresh_token || anterior.refreshToken || "",
      expiraEm: agora() + Math.max(60, Number(dados.expires_in || 21600) - 120) * 1000,
      userId: dados.user_id || anterior.userId || null,
      scope: dados.scope || anterior.scope || "",
      atualizadoEm: new Date(agora()).toISOString(),
    };
  }

  async function pedirToken(corpo) {
    const cfg = configuracao(env);
    if (!cfg.clientId || !cfg.clientSecret) {
      const e = new Error("Falta configurar MERCADOLIVRE_CLIENT_ID e MERCADOLIVRE_CLIENT_SECRET no Render de produção.");
      e.codigo = "ML_OAUTH_SEM_SECRET"; e.status = 503; throw e;
    }
    const r = await fetchFn(API + "/oauth/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: new URLSearchParams(Object.assign({ client_id: cfg.clientId, client_secret: cfg.clientSecret }, corpo)).toString(),
    });
    const dados = await r.json().catch(() => ({}));
    if (!r.ok || !dados.access_token) {
      const e = new Error("O Mercado Livre não confirmou a autorização. Confira o aplicativo e tente novamente.");
      e.codigo = "ML_OAUTH_RECUSADO"; e.status = 502; throw e;
    }
    return dados;
  }

  async function trocarCodigo(usuario, code, uri) {
    const dados = await pedirToken({ grant_type: "authorization_code", code: String(code || ""), redirect_uri: uri });
    const bundle = bundleDeResposta(dados, await bundleSalvo(usuario));
    await salvarBundle(usuario, bundle);
    return bundle;
  }

  async function accessToken(usuario, forcarRefresh) {
    // Token de ambiente e da conta principal (Lucas/Barbara): nunca
    // emprestar para operador sem bundle proprio.
    const contaPrincipal = String(usuario || '').trim().toLowerCase() === 'lucas-barbara';
    let bundle = await bundleSalvo(usuario);
    if (!bundle && contaPrincipal && configuracao(env).refreshTokenEnv) {
      bundle = { accessToken: configuracao(env).accessTokenEnv, refreshToken: configuracao(env).refreshTokenEnv, expiraEm: 0 };
    }
    if (bundle && bundle.accessToken && !forcarRefresh && Number(bundle.expiraEm || 0) > agora()) return bundle.accessToken;
    if (bundle && bundle.refreshToken) {
      const dados = await pedirToken({ grant_type: "refresh_token", refresh_token: bundle.refreshToken });
      const novo = bundleDeResposta(dados, bundle);
      await salvarBundle(usuario, novo);
      return novo.accessToken;
    }
    if (contaPrincipal && configuracao(env).accessTokenEnv && !forcarRefresh) return configuracao(env).accessTokenEnv;
    const e = new Error("Falta autorizar a conta da Bárbara no Mercado Livre em Configurações.");
    e.codigo = "ML_OAUTH_NAO_AUTORIZADO"; e.status = 401; throw e;
  }

  async function status(usuario) {
    const cfg = configuracao(env);
    const bundle = await bundleSalvo(usuario);
    // Indicador 2 de 3 (OAuth): autorizado = refresh token salvo ou
    // access token ainda vigente. Access token expirado sem refresh
    // NAO e autorizacao vigente. OAuth prova leitura oficial; nao
    // prova sessao/cookie nem integracao operacional
    // (createLink/titularidade), por isso integracaoOperacional e
    // null aqui (nao comprovada por este indicador).
    const autorizado = Boolean(bundle && (bundle.refreshToken ||
      (bundle.accessToken && Number(bundle.expiraEm || 0) > agora())));
    return {
      ok: true,
      configurado: Boolean(cfg.clientId && cfg.clientSecret),
      faltaSecretProducao: !cfg.clientSecret,
      autorizado,
      oauthAutorizado: autorizado,
      conectado: autorizado,
      integracaoOperacional: null,
      escopos: bundle && bundle.scope ? String(bundle.scope) : "",
      expiraEm: bundle && bundle.expiraEm ? new Date(bundle.expiraEm).toISOString() : null,
      atualizadoEm: bundle && bundle.atualizadoEm ? bundle.atualizadoEm : null,
      mensagem: !cfg.clientSecret
        ? "Falta configurar MERCADOLIVRE_CLIENT_SECRET no Render de produção."
        : (autorizado
          ? "OAuth do Mercado Livre autorizado para leitura de produtos. Isso não comprova a sessão/cookie nem a geração do link da conta (createLink/titularidade)."
          : "Mercado Livre ainda não autorizado (OAuth). Toque em Autorizar Mercado Livre (Bárbara)."),
    };
  }

  function urlAutorizacao(req, usuario) {
    const cfg = configuracao(env);
    if (!cfg.clientId || !cfg.clientSecret) {
      const e = new Error("Falta configurar MERCADOLIVRE_CLIENT_ID e MERCADOLIVRE_CLIENT_SECRET no Render de produção.");
      e.codigo = "ML_OAUTH_SEM_SECRET"; e.status = 503; throw e;
    }
    const uri = redirectUri(req, env);
    const state = assinarState({ usuario, nonce: crypto.randomBytes(18).toString("base64url"), exp: agora() + 10 * 60 * 1000 }, env);
    const url = AUTH + "?" + new URLSearchParams({ response_type: "code", client_id: cfg.clientId, redirect_uri: uri, state }).toString();
    return { url, state, redirectUri: uri };
  }

  let tokenAppCache = { token: "", expiraEm: 0 };
  async function tokenAplicativo() {
    if (tokenAppCache.token && tokenAppCache.expiraEm > agora()) return tokenAppCache.token;
    const dados = await pedirToken({ grant_type: "client_credentials" });
    tokenAppCache = { token: dados.access_token, expiraEm: agora() + Math.max(60, Number(dados.expires_in || 21600) - 120) * 1000 };
    return tokenAppCache.token;
  }

  async function buscarItemExato(usuario, itemId, opcoes) {
    opcoes = opcoes || {};
    const id = String(itemId || "").trim().toUpperCase();
    const catalogoId = String(opcoes.catalogoId || "").trim().toUpperCase();
    if (!/^MLB\d{6,}$/.test(id)) throw new Error("Código do anúncio Mercado Livre inválido.");
    const bundle = await bundleSalvo(usuario);
    const escopos = bundle && bundle.scope ? String(bundle.scope).replace(/[^a-z_ ]/gi, "").slice(0, 80) : "-";
    let tokenUsuario = await accessToken(usuario, false);
    const tentativas = [];
    const ler = async (caminho, token, rotulo) => {
      const r = await fetchFn(API + caminho, { headers: { Authorization: "Bearer " + token, accept: "application/json" } });
      const dados = await r.json().catch(() => ({}));
      const codigo = String((dados && (dados.error || dados.code || dados.blocked_by)) || "").replace(/[^a-z0-9_.-]/gi, "").slice(0, 60) || "-";
      tentativas.push(rotulo + ":" + r.status + ":" + codigo);
      console.log("[ml-oauth-item] id=" + id + " catalogo=" + (catalogoId || "-") + " escopos=" + escopos + " rota=" + rotulo + " http=" + r.status + " apiCodigo=" + codigo);
      return { r, dados };
    };
    const produtoDeItem = (item, fonte) => {
      if (!item || String(item.id || item.item_id || "").toUpperCase() !== id) return null;
      const preco = Number(item.price != null ? item.price : (item.sale_price && item.sale_price.amount != null ? item.sale_price.amount : item.amount)) || 0;
      const titulo = String(item.title || item.name || "").trim();
      if (!titulo || !(preco > 0)) return null;
      const antigo = Number(item.original_price || item.regular_amount || (item.sale_price && item.sale_price.regular_amount)) || 0;
      const foto = (Array.isArray(item.pictures) && item.pictures[0] && (item.pictures[0].secure_url || item.pictures[0].url)) || item.thumbnail || item.image || "";
      return { id, itemId: id, catalogoId: catalogoId || item.catalog_product_id || undefined, titulo, nome: titulo, preco, precoAtual: preco,
        precoAntigo: antigo > preco ? antigo : undefined, precoOriginal: antigo > preco ? antigo : undefined,
        imagem: String(foto || "").replace(/^http:/, "https:"), linkProduto: item.permalink || "", plataforma: "mercadolivre", fonte, fonteDe: antigo > preco ? fonte : null };
    };

    let individual = await ler("/items/" + encodeURIComponent(id), tokenUsuario, "item-usuario");
    if (individual.r.status === 401) {
      tokenUsuario = await accessToken(usuario, true);
      individual = await ler("/items/" + encodeURIComponent(id), tokenUsuario, "item-usuario-refresh");
    }
    let produto = individual.r.ok ? produtoDeItem(individual.dados, "oauth-ml-item-exato") : null;
    if (produto) return produto;

    const lote = await ler("/items?ids=" + encodeURIComponent(id), tokenUsuario, "multiget-usuario");
    const entrada = Array.isArray(lote.dados) ? lote.dados.find((x) => x && x.body && String(x.body.id || "").toUpperCase() === id) : null;
    produto = lote.r.ok && entrada && Number(entrada.code || 200) < 300 ? produtoDeItem(entrada.body, "oauth-ml-multiget-exato") : null;
    if (produto) return produto;

    // Busca oficial: só aceita resultado cujo id seja exatamente o MLB do link.
    const busca = await ler("/sites/MLB/search?q=" + encodeURIComponent(id) + "&limit=5", tokenUsuario, "busca-usuario");
    const resultados = busca.dados && Array.isArray(busca.dados.results) ? busca.dados.results : [];
    produto = produtoDeItem(resultados.find((x) => String((x && x.id) || "").toUpperCase() === id), "oauth-ml-busca-item-exato");
    if (produto) return produto;

    // Catálogo oficial (MLB curto de /p/ ou MLBU de /up/): título/foto e preço
    // somente da oferta com o mesmo MLB. Buy box de outro vendedor é rejeitado.
    if (/^MLBU?\d{6,}$/.test(catalogoId) && catalogoId !== id) {
      for (const tipo of ["usuario", "app"]) {
        let token = tokenUsuario;
        if (tipo === "app") { try { token = await tokenAplicativo(); } catch (e) { tentativas.push("token-app:erro"); continue; } }
        const catalogo = await ler("/products/" + encodeURIComponent(catalogoId), token, "catalogo-" + tipo);
        const dadosCatalogo = catalogo.r.ok ? catalogo.dados : null;
        const vencedor = dadosCatalogo && dadosCatalogo.buy_box_winner;
        if (vencedor && String(vencedor.item_id || vencedor.id || "").toUpperCase() === id) {
          produto = produtoDeItem(Object.assign({}, vencedor, { id, title: vencedor.title || dadosCatalogo.name, pictures: vencedor.pictures || dadosCatalogo.pictures }), "oauth-ml-catalogo-exato");
          if (produto) return produto;
        }
        const ofertas = await ler("/products/" + encodeURIComponent(catalogoId) + "/items?limit=50", token, "catalogo-ofertas-" + tipo);
        const lista = ofertas.dados && Array.isArray(ofertas.dados.results) ? ofertas.dados.results : (Array.isArray(ofertas.dados) ? ofertas.dados : []);
        const oferta = lista.find((x) => String((x && (x.item_id || x.id)) || "").toUpperCase() === id);
        if (oferta) {
          produto = produtoDeItem(Object.assign({}, oferta, { id, title: oferta.title || (dadosCatalogo && dadosCatalogo.name), pictures: oferta.pictures || (dadosCatalogo && dadosCatalogo.pictures) }), "oauth-ml-catalogo-oferta-exata");
          if (produto) return produto;
        }
      }
    }

    console.log("[ml-oauth-item] id=" + id + " catalogo=" + (catalogoId || "-") + " escopos=" + escopos + " resultado=recusado tentativas=" + tentativas.join(","));
    const e = new Error("Não consegui ler este anúncio exato pela API oficial do Mercado Livre agora.");
    e.codigo = "ML_OAUTH_ITEM_RECUSADO"; e.status = 502; e.httpStatus = individual.r.status; e.tentativas = tentativas; throw e;
  }

  return { configuracao: () => configuracao(env), status, urlAutorizacao, trocarCodigo, accessToken, buscarItemExato, salvarBundle, bundleSalvo };
}

function registrarRotas(app, opcoes) {
  opcoes = opcoes || {};
  const servico = opcoes.servico || criarServico(opcoes);
  const sessaoValida = opcoes.sessaoValida || (() => false);
  const loginAtual = opcoes.loginAtual || (() => "lucas-barbara");
  const ehAdmin = opcoes.ehAdmin || (() => true);
  function autorizado(req, res) {
    if (!sessaoValida(req)) { res.status(401).json({ ok: false, erro: "Faça login no painel." }); return false; }
    if (!ehAdmin(req)) { res.status(403).json({ ok: false, erro: "Somente Lucas e Bárbara podem autorizar o Mercado Livre." }); return false; }
    return true;
  }

  app.get("/api/mercadolivre/oauth/status", async (req, res) => {
    if (!autorizado(req, res)) return;
    try { res.json(await servico.status(loginAtual(req))); }
    catch (e) { res.status(e.status || 500).json({ ok: false, erro: "Não foi possível conferir a autorização do Mercado Livre." }); }
  });

  app.get("/api/mercadolivre/oauth/autorizar", (req, res) => {
    if (!autorizado(req, res)) return;
    try {
      const dados = servico.urlAutorizacao(req, loginAtual(req));
      const seguro = String(req.headers["x-forwarded-proto"] || "").includes("https") || req.secure;
      res.setHeader("Set-Cookie", COOKIE_STATE + "=" + encodeURIComponent(dados.state) + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=600" + (seguro ? "; Secure" : ""));
      res.redirect(dados.url);
    } catch (e) { res.status(e.status || 500).send(e.message); }
  });

  app.get("/api/mercadolivre/oauth/item/:id", async (req, res) => {
    if (!autorizado(req, res)) return;
    try { res.json({ ok: true, produto: await servico.buscarItemExato(loginAtual(req), req.params.id) }); }
    catch (e) { res.status(e.status || 422).json({ ok: false, codigo: e.codigo || null, erro: e.message }); }
  });

  app.post("/api/mercadolivre/oauth/desconectar", async (req, res) => {
    if (!autorizado(req, res)) return;
    try { await servico.salvarBundle(loginAtual(req), null); res.json({ ok: true, conectado: false }); }
    catch (e) { res.status(500).json({ ok: false, erro: "Não foi possível desconectar agora." }); }
  });

  // Redirect cadastrado no DevCenter e a raiz. Sem code, segue para o painel.
  app.get("/", async (req, res, next) => {
    const code = req.query && req.query.code;
    const state = req.query && req.query.state;
    if (!code && !(req.query && req.query.error)) return next();
    const limpar = COOKIE_STATE + "=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0";
    try {
      if (!sessaoValida(req) || !ehAdmin(req)) throw new Error("sessao");
      const payload = validarState(state, opcoes.env || process.env);
      if (!payload || payload.usuario !== loginAtual(req) || cookie(req, COOKIE_STATE) !== state) throw new Error("state");
      await servico.trocarCodigo(payload.usuario, code, redirectUri(req, opcoes.env || process.env));
      res.setHeader("Set-Cookie", limpar);
      return res.redirect("/?ml_oauth=ok#credenciais-links");
    } catch (e) {
      res.setHeader("Set-Cookie", limpar);
      return res.redirect("/?ml_oauth=erro#credenciais-links");
    }
  });
  return servico;
}

module.exports = { API, AUTH, COOKIE_STATE, configuracao, redirectUri, assinarState, validarState, cifrarBundle, decifrarBundle, criarServico, registrarRotas };
