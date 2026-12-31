'use strict';
// Monitoramento automatico de RAM sem custo adicional: amostra RSS do
// proprio processo (process.memoryUsage), compara com a capacidade
// contratada (MEMORIA_LIMITE_MB, padrao 512 = Render Starter atual) e
// alerta na transicao de faixa: preventivo >=80%, critico >=90%.
// Nao reinicia, nao pausa lote e nao contrata nada: apenas registra
// log estruturado sanitizado + callback opcional (historico/alerta).
// Repeticao na mesma faixa respeita cooldown para nao inundar logs.

const LIMITE_PADRAO_MB = 512;
const PREVENTIVO = 80;
const CRITICO = 90;

function limiteMb(env) {
  const n = Number((env || process.env).MEMORIA_LIMITE_MB);
  return Number.isFinite(n) && n >= 64 ? Math.floor(n) : LIMITE_PADRAO_MB;
}
function faixaDe(percentual) {
  if (percentual >= CRITICO) return 'critico';
  if (percentual >= PREVENTIVO) return 'preventivo';
  return 'normal';
}
function medir(opcoes) {
  const o = opcoes || {};
  const uso = (o.memoryUsage || process.memoryUsage)();
  const limite = o.limiteMb || limiteMb(o.env);
  const rssMb = uso.rss / (1024 * 1024);
  const percentual = limite > 0 ? (rssMb / limite) * 100 : 0;
  return {
    rssMb: Math.round(rssMb * 10) / 10,
    heapUsedMb: Math.round((uso.heapUsed / (1024 * 1024)) * 10) / 10,
    heapTotalMb: Math.round((uso.heapTotal / (1024 * 1024)) * 10) / 10,
    externalMb: Math.round(((uso.external || 0) / (1024 * 1024)) * 10) / 10,
    limiteMb: limite,
    percentual: Math.round(percentual * 10) / 10,
    faixa: faixaDe(percentual),
    em: new Date((o.agora || Date.now)()).toISOString()
  };
}

function criarMonitor(opcoes) {
  const o = opcoes || {};
  const cooldownMs = o.cooldownMs == null ? 15 * 60 * 1000 : o.cooldownMs;
  const registrar = o.registrar || ((alerta) => {
    console.warn('[monitor-memoria]', JSON.stringify(alerta));
  });
  let faixaAtual = 'normal';
  let ultimoAlertaEm = 0;
  let ultimaMedicao = null;
  let timer = null;

  async function amostrar() {
    const m = medir(o);
    ultimaMedicao = m;
    const agora = Date.parse(m.em);
    const escalou = (faixaAtual === 'normal' && m.faixa !== 'normal') ||
      (faixaAtual === 'preventivo' && m.faixa === 'critico');
    const repeticaoDevida = m.faixa !== 'normal' && m.faixa === faixaAtual &&
      agora - ultimoAlertaEm >= cooldownMs;
    if (escalou || repeticaoDevida) {
      ultimoAlertaEm = agora;
      const alerta = {
        tipo: 'memoria_' + m.faixa,
        nivel: m.faixa === 'critico' ? 'critico' : 'preventivo',
        rssMb: m.rssMb, limiteMb: m.limiteMb, percentual: m.percentual,
        heapUsedMb: m.heapUsedMb, externalMb: m.externalMb, em: m.em,
        mensagem: m.faixa === 'critico'
          ? 'RAM critica: ' + m.percentual + '% de ' + m.limiteMb + ' MB. Risco de reinicio por falta de memoria.'
          : 'RAM preventiva: ' + m.percentual + '% de ' + m.limiteMb + ' MB. Acompanhar crescimento.'
      };
      try { await registrar(alerta); } catch (e) { /* alerta nunca derruba o processo */ }
      faixaAtual = m.faixa;
      return { medicao: m, alerta };
    }
    faixaAtual = m.faixa;
    return { medicao: m, alerta: null };
  }

  function iniciar(intervaloMs) {
    if (timer) return timer;
    amostrar().catch(() => {});
    timer = setInterval(() => { amostrar().catch(() => {}); },
      intervaloMs || 60000);
    if (timer.unref) timer.unref();
    return timer;
  }
  function parar() { if (timer) clearInterval(timer); timer = null; }
  function status() {
    return ultimaMedicao || medir(o);
  }
  return { amostrar, iniciar, parar, status };
}

let monitorGlobal = null;
function globalMonitor() {
  if (!monitorGlobal) {
    monitorGlobal = criarMonitor({
      registrar: async (alerta) => {
        console.warn('[monitor-memoria]', JSON.stringify(alerta));
        try {
          await require('./supabaseHistorico').registrar({
            tipo: 'monitor_memoria', status: alerta.nivel,
            detalhe: alerta
          });
        } catch (e) { /* historico indisponivel nao mascara o log */ }
      }
    });
  }
  return monitorGlobal;
}

module.exports = {
  LIMITE_PADRAO_MB, PREVENTIVO, CRITICO,
  limiteMb, faixaDe, medir, criarMonitor, globalMonitor
};
