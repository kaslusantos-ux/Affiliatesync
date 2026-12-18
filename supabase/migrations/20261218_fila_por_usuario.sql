-- Etapa fila por usuario (2026-12-18)
-- Aditiva e idempotente: pode rodar mais de uma vez, nao apaga nem altera
-- dados existentes e nao depende de segredo novo. Rodar no SQL Editor do
-- Supabase ANTES do deploy do codigo; o codigo tambem funciona sem ela
-- (memoria do processo), mas so com ela a fila sobrevive a reinicio.

-- 1) Fila de ofertas aprovadas, separada por conta (usuario).
--    Mesma conta em qualquer aparelho le as mesmas linhas; outra conta
--    nao le porque toda consulta do servidor filtra usuario = conta logada
--    e a tabela fica com RLS ligado sem policy publica (so service_role).
create table if not exists public.fila_aprovadas (
  usuario text not null,
  id text not null,
  posicao integer not null default 0,
  item jsonb not null,
  atualizado_em timestamptz not null default now(),
  primary key (usuario, id)
);

create index if not exists fila_aprovadas_usuario_posicao_idx
  on public.fila_aprovadas (usuario, posicao);

alter table public.fila_aprovadas enable row level security;

grant select, insert, update, delete on public.fila_aprovadas to service_role;

-- 2) Dono do item do lote e do evento de historico (colunas novas, nulas
--    nos registros antigos; o codigo trata legado como conta principal).
alter table public.lote_itens add column if not exists usuario text;
create index if not exists lote_itens_usuario_idx
  on public.lote_itens (usuario);

alter table public.historico_eventos add column if not exists usuario text;
create index if not exists historico_eventos_usuario_idx
  on public.historico_eventos (usuario, criado_em desc);

-- Verificacao (somente leitura):
-- select usuario, count(*) from public.fila_aprovadas group by usuario;
-- select count(*) from public.lote_itens where usuario is null;

-- ROLLBACK (manual, somente se precisar desfazer; apaga a fila nova):
-- drop table if exists public.fila_aprovadas;
-- alter table public.lote_itens drop column if exists usuario;
-- alter table public.historico_eventos drop column if exists usuario;
