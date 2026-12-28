-- RO fila (2026-12-27): persistencia da fila aprovada por usuario.
-- APLICAR SOMENTE no Supabase de HOMOLOGACAO (nunca em producao sem
-- autorizacao separada do Lucas). Idempotente: pode rodar mais de uma
-- vez, nao apaga nem altera dados existentes e nao toca em nenhuma
-- outra tabela (lote_itens/historico_eventos ficam fora, ao contrario
-- da migracao antiga 20261218_fila_por_usuario.sql).
-- Sem esta tabela o PostgREST responde 404 e o servidor falha explicito
-- (fila_tabela_ausente), sem fingir que salvou em memoria.

create table if not exists public.fila_aprovadas (
  usuario text not null,
  id text not null,
  posicao integer not null default 0,
  item jsonb not null,
  atualizado_em timestamptz not null default now(),
  primary key (usuario, id)
);

-- Se a tabela ja existir de uma aplicacao parcial, completa as colunas
-- sem apagar linhas.
alter table public.fila_aprovadas add column if not exists usuario text;
alter table public.fila_aprovadas add column if not exists id text;
alter table public.fila_aprovadas add column if not exists posicao integer not null default 0;
alter table public.fila_aprovadas add column if not exists item jsonb;
alter table public.fila_aprovadas add column if not exists atualizado_em timestamptz not null default now();

create index if not exists fila_aprovadas_usuario_posicao_idx
  on public.fila_aprovadas (usuario, posicao);

-- RLS ligado sem policy publica: somente o servidor (service_role)
-- le/grava, sempre filtrando usuario = conta logada.
alter table public.fila_aprovadas enable row level security;
revoke all on public.fila_aprovadas from anon, authenticated;
grant select, insert, update, delete on public.fila_aprovadas to service_role;

-- Verificacao (somente leitura):
-- select usuario, count(*) from public.fila_aprovadas group by usuario;

-- ROLLBACK (manual, somente homologacao, se precisar desfazer; apaga a fila):
-- drop table if exists public.fila_aprovadas;
