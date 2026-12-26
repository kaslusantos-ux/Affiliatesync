-- OS-001C: registro operacional duravel (aprovacoes, titularidade de
-- links, auditoria de envio, bloqueio global). Aplicar SOMENTE no
-- Supabase do ambiente alvo (homologacao primeiro). Nao apaga dados.
create table if not exists public.aprovacoes_ofertas (
  id text primary key,
  usuario text not null,
  marketplace text,
  item_id text,
  snapshot jsonb not null,
  mensagem text not null,
  versao integer not null default 1,
  aprovado_em timestamptz not null default now()
);
create table if not exists public.links_afiliado_registro (
  hash text primary key,
  usuario text not null,
  marketplace text,
  item_id text,
  shop_id text,
  vendedor text,
  variacao text,
  link text not null,
  fonte text,
  gerado_em timestamptz not null default now()
);
create table if not exists public.envios_auditoria (
  id text primary key,
  usuario text,
  aprovacao_id text,
  destino text,
  estado text not null,
  chave_idempotencia text,
  detalhe jsonb not null default '{}'::jsonb,
  criado_em timestamptz not null default now()
);
create index if not exists envios_auditoria_chave_idx
  on public.envios_auditoria (chave_idempotencia);
create table if not exists public.controle_disparo (
  id text primary key,
  bloqueado boolean not null default false,
  atualizado_em timestamptz not null default now()
);
alter table public.aprovacoes_ofertas enable row level security;
alter table public.links_afiliado_registro enable row level security;
alter table public.envios_auditoria enable row level security;
alter table public.controle_disparo enable row level security;
revoke all on public.aprovacoes_ofertas from anon, authenticated;
revoke all on public.links_afiliado_registro from anon, authenticated;
revoke all on public.envios_auditoria from anon, authenticated;
revoke all on public.controle_disparo from anon, authenticated;
grant select, insert, update, delete on public.aprovacoes_ofertas to service_role;
grant select, insert, update, delete on public.links_afiliado_registro to service_role;
grant select, insert, update, delete on public.envios_auditoria to service_role;
grant select, insert, update, delete on public.controle_disparo to service_role;
