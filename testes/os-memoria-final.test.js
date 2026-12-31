'use strict';
const test = require('node:test'); const assert = require('node:assert');
const fs = require('fs'); const path = require('path');
const { lerBufferLimitado, lerTextoLimitado } = require('../respostaLimitada');
const historico = require('../supabaseHistorico');

test('whatsappAuto nao retem thumbnail na oferta e limita download', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'whatsappAuto.js'), 'utf8');
  assert.ok(!/item\.oferta\.thumbnailBuffer\s*=/.test(src), 'sem atribuicao retida');
  assert.ok(!/resposta\.arrayBuffer\(\)/.test(src), 'sem arrayBuffer inteiro');
  assert.match(src, /lerBufferCompletoLimitado\(resposta, TETO_THUMBNAIL\)/);
  assert.match(src, /delete item\.oferta\.thumbnailBuffer/);
});

test('thumbnail acima do teto e cortado em fluxo', async () => {
  const corpo = new ReadableStream({ start(c){ for(let i=0;i<20;i++) c.enqueue(new Uint8Array(64*1024).fill(1)); c.close(); } });
  const buf = await lerBufferLimitado({ body: corpo, headers: { get: () => null } }, 256*1024);
  assert.strictEqual(buf.length, 256*1024);
});

test('resposta limitada preserva preco, identidade e link no prefixo', async () => {
  const html = '<title>Produto X</title><meta property="product:price:amount" content="49.90">'
    + '<a href="https://s.shopee.com.br/abc">comprar</a>' + 'x'.repeat(2*1024*1024);
  const resp = { body: new ReadableStream({ start(c){ c.enqueue(new TextEncoder().encode(html)); c.close(); } }),
    headers: { get: () => null } };
  const texto = await lerTextoLimitado(resp, 512*1024);
  assert.ok(texto.includes('Produto X') && texto.includes('49.90') && texto.includes('s.shopee.com.br/abc'));
  assert.ok(texto.length <= 512*1024);
});

test('idempotencia simultanea mesma chave grava uma vez (fallback 42P10)', async () => {
  const gravados = []; let posts = 0;
  const fetchFake = async (url, op) => {
    const u = String(url);
    if (u.includes('on_conflict=chave_idempotencia'))
      return { ok:false, status:400, text: async () => JSON.stringify({ code:'42P10', message:'no unique or exclusion constraint matching the ON CONFLICT specification' }) };
    if ((op && op.method) === 'GET') {
      const chave = decodeURIComponent(u.split('chave_idempotencia=eq.')[1].split('&')[0]);
      const achou = gravados.filter(g => g.chave_idempotencia === chave);
      return { ok:true, status:200, text: async () => JSON.stringify(achou) };
    }
    posts++;
    const corpo = JSON.parse(op.body);
    await new Promise(r => setTimeout(r, 20));
    gravados.push(corpo);
    return { ok:true, status:201, text: async () => JSON.stringify([corpo]) };
  };
  const env = { SUPABASE_URL:'https://exemplo.supabase.co', SUPABASE_SERVICE_ROLE_KEY:'x' };
  const evt = () => ({ chaveIdempotencia:'aprovacao:u:simultanea', tipo:'whatsapp_auto_log', status:'enviada', detalhe:{} });
  const rs = await Promise.all([0,1,2,3].map(() => historico.registrar(evt(), { env, fetch: fetchFake })));
  assert.strictEqual(gravados.length, 1, 'uma unica gravacao');
  assert.ok(rs.every(r => r.ok));
});
