-- OS-001D: Modelos de Mensagens por usuario (homologacao primeiro).
-- Idempotente, sem apagar dados. Acesso somente service_role (servidor);
-- isolamento por conta e feito no servidor com o usuario da sessao.
create table if not exists public.modelos_mensagens (
  id text primary key,
  usuario text not null,
  nome text not null,
  cabecalho text not null default '',
  rodape text not null default '',
  urgencia text not null default 'Esta oferta pode acabar a qualquer momento!',
  convite_ativo boolean not null default false,
  convite_texto text not null default '',
  convite_links jsonb not null default '[]'::jsonb,
  padrao boolean not null default false,
  versao integer not null default 1,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists modelos_mensagens_usuario_idx
  on public.modelos_mensagens (usuario);
alter table public.modelos_mensagens enable row level security;
revoke all on public.modelos_mensagens from anon;
revoke all on public.modelos_mensagens from authenticated;
grant select, insert, update, delete on public.modelos_mensagens to service_role;
