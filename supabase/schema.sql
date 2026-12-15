-- Etapa 2: histórico no Supabase gratuito.
-- Rodar uma vez no SQL Editor do projeto Supabase. Não contém segredo.
create extension if not exists pgcrypto;

create table if not exists public.historico_eventos (
  id uuid primary key default gen_random_uuid(),
  tipo text not null,
  status text,
  oferta_id text,
  grupo_jid text,
  detalhe jsonb not null default {}::jsonb,
  criado_em timestamptz not null default now()
);

create index if not exists historico_eventos_criado_em_idx
  on public.historico_eventos (criado_em desc);
create index if not exists historico_eventos_tipo_criado_em_idx
  on public.historico_eventos (tipo, criado_em desc);

-- Sem policy pública: só o servidor, com a chave de serviço, acessa.
alter table public.historico_eventos enable row level security;
