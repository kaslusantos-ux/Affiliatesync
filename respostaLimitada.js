'use strict';
/* Leitura de respostas externas com teto de bytes em fluxo: nunca
   materializa o corpo inteiro para depois cortar com slice (o pico
   de RAM ja aconteceu). Acima do teto, cancela o fluxo e devolve o
   prefixo — suficiente para canonical/meta/preco, que vivem no
   inicio da pagina. Imagem de oferta nunca e baixada por nos: o
   payload usa {url} e o preview HQ e do Baileys, transitorio por
   envio, sem cache nosso de buffer. */
const TETO_HTML = 512 * 1024;
const TETO_IMAGEM = 2 * 1024 * 1024;

async function lerBufferLimitado(resp, maxBytes) {
  const teto = Math.max(1024, Number(maxBytes) || TETO_HTML);
  if (!resp) return Buffer.alloc(0);
  const declarado = Number(resp.headers && resp.headers.get && resp.headers.get('content-length'));
  if (resp.body && typeof resp.body.getReader === 'function') {
    const reader = resp.body.getReader();
    const partes = [];
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const buf = Buffer.from(value);
        if (total + buf.length > teto) {
          partes.push(buf.subarray(0, teto - total));
          total = teto;
          try { await reader.cancel(); } catch (e) {}
          break;
        }
        partes.push(buf);
        total += buf.length;
      }
    } finally {
      try { reader.releaseLock(); } catch (e) {}
    }
    return Buffer.concat(partes, total);
  }
  if (typeof resp.arrayBuffer === 'function') {
    if (Number.isFinite(declarado) && declarado > teto && typeof resp.text !== 'function') return Buffer.alloc(0);
    const buf = Buffer.from(await resp.arrayBuffer());
    return buf.length > teto ? buf.subarray(0, teto) : buf;
  }
  if (typeof resp.text === 'function') {
    const texto = String(await resp.text() || '');
    return Buffer.from(texto.slice(0, teto), 'utf8');
  }
  return Buffer.alloc(0);
}

async function lerTextoLimitado(resp, maxBytes) {
  return (await lerBufferLimitado(resp, maxBytes)).toString('utf8');
}

/* Imagem nunca pode ser truncada: prefixo de JPEG/PNG/WebP e arquivo
   corrompido e preview quebrado. Acima do teto devolve null
   (descartar inteiro) cancelando o fluxo assim que o teto estoura,
   sem materializar o corpo todo. */
async function lerBufferCompletoLimitado(resp, maxBytes) {
  const teto = Math.max(1024, Number(maxBytes) || TETO_IMAGEM);
  if (!resp) return null;
  const declarado = Number(resp.headers && resp.headers.get && resp.headers.get('content-length'));
  if (Number.isFinite(declarado) && declarado > teto) {
    try { if (resp.body && resp.body.cancel) await resp.body.cancel(); } catch (e) {}
    return null;
  }
  if (resp.body && typeof resp.body.getReader === 'function') {
    const reader = resp.body.getReader();
    const partes = [];
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const buf = Buffer.from(value);
        if (total + buf.length > teto) {
          try { await reader.cancel(); } catch (e) {}
          return null;
        }
        partes.push(buf);
        total += buf.length;
      }
    } finally {
      try { reader.releaseLock(); } catch (e) {}
    }
    return Buffer.concat(partes, total);
  }
  if (typeof resp.arrayBuffer === 'function') {
    const buf = Buffer.from(await resp.arrayBuffer());
    return buf.length > teto ? null : buf;
  }
  return null;
}

/* Assinatura + terminador: rejeita HTML de erro, truncado e lixo. */
function imagemIntegra(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return false;
  if (buf[0] === 0xff && buf[1] === 0xd8) // JPEG SOI ... EOI
    return buf[buf.length - 2] === 0xff && buf[buf.length - 1] === 0xd9;
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) // PNG
    return buf.subarray(buf.length - 8, buf.length - 4).toString('latin1') === 'IEND';
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP')
    return buf.readUInt32LE(4) + 8 === buf.length;
  if (buf.subarray(0, 6).toString('latin1').startsWith('GIF8'))
    return buf[buf.length - 1] === 0x3b;
  return false;
}

module.exports = { lerBufferLimitado, lerTextoLimitado, lerBufferCompletoLimitado, imagemIntegra, TETO_HTML, TETO_IMAGEM };
