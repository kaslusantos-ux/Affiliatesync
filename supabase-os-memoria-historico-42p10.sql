-- OS-memória / 42P10 (30/12/2026): NÃO EXECUTAR sem autorização
-- CTO/CEO. Proposta para o Supabase de PRODUÇÃO, após conferência
-- do catálogo real (coluna/índices existentes em historico_eventos).
--
-- Diagnóstico: o código grava com on_conflict=chave_idempotencia.
-- O SQL versionado supabase-os001d-historico-idempotencia.sql cria
-- índice único PARCIAL (where chave_idempotencia is not null) e foi
-- marcado "somente homologação". Índice parcial não é alvo válido
-- de inferência do ON CONFLICT sem o predicado -> Postgres 42P10
-- ("no unique or exclusion constraint matching the ON CONFLICT
-- specification"), repetido a cada envio em produção.
--
-- Correção durável: índice único NÃO parcial. NULLs continuam
-- permitidos e distintos no Postgres, então eventos legados sem
-- chave não colidem. Antes de criar, conferir duplicidades de
-- chave não nula (consulta de leitura abaixo); havendo duplicatas,
-- decidir saneamento com o CTO — este arquivo não apaga nada.

-- Leitura prévia (executar e registrar resultado antes do DDL):
-- select chave_idempotencia, count(*) from public.historico_eventos
--  where chave_idempotencia is not null
--  group by 1 having count(*) > 1 limit 20;

alter table public.historico_eventos
  add column if not exists chave_idempotencia text;

create unique index if not exists historico_eventos_chave_uidx_total
  on public.historico_eventos (chave_idempotencia);

-- Rollback: drop index if exists public.historico_eventos_chave_uidx_total;
-- (a coluna permanece; o código tem fallback sem on_conflict de chave)
