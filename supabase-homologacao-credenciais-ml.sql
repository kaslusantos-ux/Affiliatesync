-- OS-001A: credenciais ML/Amazon por usuario em homologacao.
-- Rodar SOMENTE no Supabase de homologacao (Affiliatesync-homologacao).
-- Idempotente, sem segredo, nao apaga dados.
-- Causa do erro 400 ao salvar: bancos criados com a trava antiga
-- lote_estado_id_check (so id='principal') rejeitam o registro
-- 'credenciais:<login>' com violacao de check (codigo 23514).
create table if not exists public.lote_estado (
  id text primary key,
  config jsonb not null default '{}'::jsonb,
  atualizado_em timestamptz not null default now()
);
alter table public.lote_estado add column if not exists config jsonb not null default '{}'::jsonb;
alter table public.lote_estado add column if not exists atualizado_em timestamptz not null default now();
alter table public.lote_estado drop constraint if exists lote_estado_id_check;
alter table public.lote_estado add constraint lote_estado_id_check
  check (id = 'principal' or id ~ '^credenciais:[a-z0-9_-]+$');
alter table public.lote_estado enable row level security;
revoke all on public.lote_estado from anon, authenticated;
grant select, insert, update, delete on public.lote_estado to service_role;
