'use strict';
// Icones/manifesto por ambiente (atalho Android/iOS):
// - Producao: logo oficial roxa/azul AffiliateSync.
// - Homologacao (HOMOLOGACAO=1): logo propria laranja/amarela aprovada
//   pelo CEO/CTO, sem faixa TESTE; nome "AffiliateSync TESTE" no atalho.
//   O caminho padrao da logo (/logo-affiliatesync.png, usado no login,
//   pagina inicial e cabecalho) serve a logo laranja so em homologacao,
//   sem alterar layout/dimensoes.
// Sem alteracao de layout/funcionalidade: apenas manifesto e arquivos de icone.
const fs = require('fs');
const path = require('path');
const { ehHomologacao } = require('./ambienteHomologacao');

function manifesto(env) {
  const teste = ehHomologacao(env);
  const sufixo = teste ? '-homologacao' : '';
  return {
    name: teste ? 'AffiliateSync TESTE' : 'AffiliateSync',
    short_name: teste ? 'AffiliateSync TESTE' : 'AffiliateSync',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    theme_color: '#7C3AED',
    background_color: teste ? '#1b2a61' : '#0f172a',
    icons: [
      { src: `/icons/icon${sufixo}-192.png`, sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: `/icons/icon${sufixo}-512.png`, sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: `/icons/icon${sufixo}-maskable-512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}

// Em homologacao, os caminhos padrao de icone/favicon/logo servem a
// identidade laranja de homologacao (producao permanece roxa/azul).
const MAPA_HOMOLOGACAO = {
  '/icons/icon-192.png': 'icons/icon-homologacao-192.png',
  '/icons/icon-512.png': 'icons/icon-homologacao-512.png',
  '/icons/icon-maskable-512.png': 'icons/icon-homologacao-maskable-512.png',
  '/icons/apple-touch-icon.png': 'icons/apple-touch-icon-homologacao.png',
  '/icons/favicon-32.png': 'icons/favicon-homologacao-32.png',
  '/favicon.ico': 'icons/favicon-homologacao-32.png',
  '/logo-affiliatesync.png': 'logo-affiliatesync-homologacao.png',
};

function arquivoIcone(caminho, env) {
  if (!ehHomologacao(env)) return null;
  return MAPA_HOMOLOGACAO[caminho] || null;
}

function logoAmbiente(env) {
  return ehHomologacao(env)
    ? '/logo-affiliatesync-homologacao.png' : '/logo-affiliatesync.png';
}


// Variante text-only (publicacao via conector sem binarios): logo/icones
// viajam como .b64 UTF-8 em public/ativos e sao servidos decodificados,
// byte a byte identicos ao candidato aprovado (SHA-256 nos testes).
const ATIVOS_B64 = {
  'favicon.ico': 'image/x-icon',
  'apple-touch-icon.png': 'image/png',
  'apple-touch-icon-homologacao.png': 'image/png',
  'favicon-16.png': 'image/png',
  'favicon-32.png': 'image/png',
  'favicon-homologacao-32.png': 'image/png',
  'icon-192.png': 'image/png',
  'icon-512.png': 'image/png',
  'icon-maskable-512.png': 'image/png',
  'icon-homologacao-192.png': 'image/png',
  'icon-homologacao-512.png': 'image/png',
  'icon-homologacao-maskable-512.png': 'image/png',
  'logo-affiliatesync-homologacao.png': 'image/png',
};
const cacheAtivos = new Map();
function lerAtivoB64(nome) {
  if (!ATIVOS_B64[nome]) return null;
  if (!cacheAtivos.has(nome)) {
    const texto = fs.readFileSync(path.join(__dirname, 'public', 'ativos', nome + '.b64'), 'utf8');
    cacheAtivos.set(nome, Buffer.from(texto.replace(/\s+/g, ''), 'base64'));
  }
  return { buffer: cacheAtivos.get(nome), tipo: ATIVOS_B64[nome] };
}
// Resolve qualquer caminho de icone/logo para o ativo decodificado,
// respeitando o ambiente (padrao laranja so em homologacao).
function ativoIcone(caminho, env) {
  const mapeado = arquivoIcone(caminho, env);
  const efetivo = mapeado ? '/' + mapeado : caminho;
  const nome = path.posix.basename(String(efetivo || ''));
  const prefixoOk = /^\/(icons\/[^/]+|favicon\.ico|logo-affiliatesync-homologacao\.png)$/.test(String(efetivo || ''));
  if (!prefixoOk) return null;
  return lerAtivoB64(nome);
}

module.exports = { manifesto, arquivoIcone, logoAmbiente, MAPA_HOMOLOGACAO, ativoIcone, lerAtivoB64, ATIVOS_B64 };
