/**
 * AffiliateSync v2.0 — Servidor Central Multi-Marketplace
 * Desenvolvido para o VemDescontinhoAí
*/
const express = require('express');
const fs = require('fs');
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