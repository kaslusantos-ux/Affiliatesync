// Fase 2 escopo minimo: 1 ou 2 horarios/dia, 50s entre ofertas.
const INTERVALO_PADRAO_SEGUNDOS=50;
function validarHorarios(horarios){if(Array.isArray(horarios)===false||horarios.length<1||horarios.length>2)throw new Error('Agendamento aceita 1 ou 2 horarios por dia.');const limpos=horarios.map(h=>String(h).trim());for(const h of limpos){if(/^([01]\d|2[0-3]):[0-5]\d$/.test(h)===false)throw new Error('Horario invalido: '+h+'. Use HH:MM.');}if(new Set(limpos).size!==limpos.length)throw new Error('Horarios repetidos nao valem.');return limpos.slice().sort();}
function validarAgendamento(ag){ag=ag||{};return{ativo:ag.ativo===true,horarios:validarHorarios(ag.horarios&&ag.horarios.length?ag.horarios:['09:00']),fuso:'America/Sao_Paulo'};}
module.exports={INTERVALO_PADRAO_SEGUNDOS:INTERVALO_PADRAO_SEGUNDOS,validarHorarios:validarHorarios,validarAgendamento:validarAgendamento};
