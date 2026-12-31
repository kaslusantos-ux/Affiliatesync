'use strict';
// Cache comercial em processo com teto (LRU) e expiração.
// Incidente 30/12/2026: produção a ~490 MB/512 MB até OOM; caches
// Map/objeto sem teto cresciam o dia todo. Esta classe é um Map
// (get/set/delete/clear/size idênticos) que:
//  - renova a posição no acesso (LRU de verdade);
//  - ao inserir, descarta entradas expiradas (expiraEm) e, se ainda
//    acima do teto, remove as menos recentes;
//  - nunca guarda além de `limite` entradas.
// Não usar para autenticação/segurança (tentativas de login têm
// regra própria) nem para prova de titularidade: cache só transporta
// evidência já verificada; descartar entrada = miss + reverificação.
class CacheLimitado extends Map {
  constructor(limite, opcoes) {
    super();
    this.limite = Math.max(1, Number(limite) || 100);
    this.ttlMs = opcoes && Number(opcoes.ttlMs) > 0 ? Number(opcoes.ttlMs) : 0;
  }
  get(chave) {
    if (!super.has(chave)) return undefined;
    const valor = super.get(chave);
    if (this._expirado(valor)) { super.delete(chave); return undefined; }
    super.delete(chave); super.set(chave, valor); // LRU: mais recente
    return valor;
  }
  set(chave, valor) {
    if (super.has(chave)) super.delete(chave);
    super.set(chave, valor);
    this._podar();
    return this;
  }
  _expirado(valor) {
    if (!valor || typeof valor !== 'object') return false;
    const agora = Date.now();
    if (Number(valor.expiraEm) > 0) return valor.expiraEm <= agora;
    if (this.ttlMs && Number(valor.t) > 0) return agora - valor.t >= this.ttlMs;
    return false;
  }
  _podar() {
    if (this.size <= this.limite) return;
    for (const [chave, valor] of this) {
      if (this.size <= this.limite) break;
      if (this._expirado(valor)) super.delete(chave);
    }
    while (this.size > this.limite) {
      super.delete(this.keys().next().value);
    }
  }
}

// Para caches-objeto legados ({chave: {expiraEm,...}}): poda expirados
// e, acima do teto, remove os de expiração mais antiga (menos úteis).
function limitarCacheObjeto(cache, limite) {
  const chaves = Object.keys(cache || {});
  const agora = Date.now();
  for (const k of chaves) {
    const v = cache[k];
    if (v && Number(v.expiraEm) > 0 && v.expiraEm <= agora) delete cache[k];
  }
  let restantes = Object.keys(cache);
  if (restantes.length <= limite) return cache;
  restantes.sort((a, b) =>
    (Number(cache[a] && cache[a].expiraEm) || 0) -
    (Number(cache[b] && cache[b].expiraEm) || 0));
  while (restantes.length > limite) delete cache[restantes.shift()];
  return cache;
}

module.exports = { CacheLimitado, limitarCacheObjeto };
