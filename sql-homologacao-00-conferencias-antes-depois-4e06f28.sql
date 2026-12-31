-- Conferências SOMENTE LEITURA — Supabase HOMOLOGAÇÃO
-- Projeto: yrfezvycwvpejsglwufo (Affiliatesync-homologacao)
-- Candidato: 4e06f28323bee728c760169ad9b2a6bee29499b2
-- Executar a PARTE A antes de qualquer migração e a PARTE B depois.
-- Nenhuma consulta abaixo altera dados.

-- ============ PARTE A — ANTES (registrar todos os resultados) ============

-- A1. Duplicidades que impediriam o índice único total 42P10.
-- Esperado: 0 linhas. Se houver linhas, PARAR e reportar ao CTO
-- (não apagar nada, não aplicar o SQL 02).
select chave_idempotencia, count(*) as qtd
from public.historico_eventos
where chave_idempotencia is not null
group by 1
having count(*) > 1
limit 20;

-- A2. Coluna e índices atuais de historico_eventos.
select column_name, data_type
from information_schema.columns
where table_schema = 'public' and table_name = 'historico_eventos'
order by ordinal_position;

select indexname, indexdef
from pg_indexes
where schemaname = 'public' and tablename = 'historico_eventos'
order by indexname;

-- A3. Tabelas OS-004 já existem? Esperado antes: 0 linhas
-- (se já existirem, registrar e conferir antes de reaplicar o SQL 01).
select table_name
from information_schema.tables
where table_schema = 'public'
  and table_name in ('contadores_diarios_envio', 'reservas_envio_diario');

-- A4. Funções/RPCs OS-004 já existem? Esperado antes: 0 linhas.
select routine_name
from information_schema.routines
where routine_schema = 'public'
  and routine_name in (
    'validar_contador_diario', 'reservar_envio_diario',
    'liberar_envio_diario', 'consultar_contadores_diarios',
    'semear_contador_diario'
  )
order by routine_name;

-- A5. Contagens pré-migração (backup de referência, registrar).
select 'historico_eventos' as tabela, count(*) as registros from public.historico_eventos
union all
select 'whatsapp_sessao', count(*) from public.whatsapp_sessao
union all
select 'lote_estado', count(*) from public.lote_estado
union all
select 'agendamentos_lote', count(*) from public.agendamentos_lote;

-- A6. Sessão piloto preservada (só id e data, nunca o conteúdo).
select id, atualizado_em
from public.whatsapp_sessao
order by id;

-- A7. Backups da Missão 4 e contagens.
select 'agendamentos_lote_bak_os002_m4' as tabela, count(*) as registros
from public.agendamentos_lote_bak_os002_m4
union all
select 'lote_estado_bak_os002_m4', count(*) from public.lote_estado_bak_os002_m4
union all
select 'whatsapp_sessao_bak_os002_m4', count(*) from public.whatsapp_sessao_bak_os002_m4;

-- ============ PARTE B — DEPOIS dos SQLs 01 e 02 ============

-- B1. Tabelas OS-004 criadas (esperado: 2 linhas).
select table_name
from information_schema.tables
where table_schema = 'public'
  and table_name in ('contadores_diarios_envio', 'reservas_envio_diario')
order by table_name;

-- B2. RPCs OS-004 criadas (esperado: 5 funções).
select routine_name
from information_schema.routines
where routine_schema = 'public'
  and routine_name in (
    'validar_contador_diario', 'reservar_envio_diario',
    'liberar_envio_diario', 'consultar_contadores_diarios',
    'semear_contador_diario'
  )
order by routine_name;

-- B3. Índice único total 42P10 criado (esperado: 1 linha, sem WHERE).
select indexname, indexdef
from pg_indexes
where schemaname = 'public'
  and indexname = 'historico_eventos_chave_uidx_total';

-- B4. Grants: anon/authenticated sem acesso às tabelas novas
-- (esperado: 0 linhas para anon/authenticated/public).
select table_name, grantee, privilege_type
from information_schema.role_table_grants
where table_schema = 'public'
  and table_name in ('contadores_diarios_envio', 'reservas_envio_diario')
  and grantee in ('anon', 'authenticated', 'PUBLIC')
order by table_name, grantee, privilege_type;

-- B5. Contagens pós-migração: comparar com A5 (sem perda).
select 'historico_eventos' as tabela, count(*) as registros from public.historico_eventos
union all
select 'whatsapp_sessao', count(*) from public.whatsapp_sessao
union all
select 'lote_estado', count(*) from public.lote_estado
union all
select 'agendamentos_lote', count(*) from public.agendamentos_lote
union all
select 'contadores_diarios_envio', count(*) from public.contadores_diarios_envio
union all
select 'reservas_envio_diario', count(*) from public.reservas_envio_diario;
