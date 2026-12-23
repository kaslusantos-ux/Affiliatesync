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

-- Etapa 2 item 1: estado do lote, agendamento, itens e contador diario.
-- Fonte da verdade no Supabase: o disco do Render gratuito e efemero.
create table if not exists public.lote_estado (
  id text primary key check (id = 'principal' or id ~ '^credenciais:[a-z0-9_-]+$'),
  config jsonb not null default '{}'::jsonb,
  atualizado_em timestamptz not null default now()
);
/* Credenciais por usuario: id 'credenciais:<login>' na mesma tabela. Bancos criados com o check antigo (so 'principal') rejeitavam o salvamento com erro 400; esta migracao idempotente corrige. */ alter table public.lote_estado drop constraint if exists lote_estado_id_check; alter table public.lote_estado add constraint lote_estado_id_check check (id = 'principal' or id ~ '^credenciais:[a-z0-9_-]+$'); create table if not exists public.lote_itens (
  id text primary key,
  posicao integer not null default 0,
  oferta jsonb not null default '{}'::jsonb,
  status text not null default 'pendente' check (status in ('pendente','enviando','enviada','duvidosa','erro','simulada')),
  tentativas integer not null default 0,
  detalhe text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  enviado_em timestamptz
);
create index if not exists lote_itens_status_idx on public.lote_itens (status, posicao);
create table if not exists public.lote_contador_diario (
  dia date primary key,
  enviados integer not null default 0 check (enviados >= 0),
  atualizado_em timestamptz not null default now()
);
-- Incremento atomico: reinicio nao zera nem duplica a contagem.
create or replace function public.incrementar_contador_diario(p_dia date)
returns integer language sql as $$
  insert into public.lote_contador_diario (dia, enviados) values (p_dia, 1)
  on conflict (dia) do update set enviados = public.lote_contador_diario.enviados + 1, atualizado_em = now()
  returning enviados;
$$;
alter table public.lote_estado enable row level security;
alter table public.lote_itens enable row level security;
alter table public.lote_contador_diario enable row level security;
-- Sem policies para anon/authenticated: so o servidor, com service_role.
-- Grant explicito (recomendacao da Etapa 2): RLS nao concede privilegio.
grant select, insert, update, delete on public.historico_eventos to service_role;
grant select, insert, update, delete on public.lote_estado to service_role;
grant select, insert, update, delete on public.lote_itens to service_role;
grant select, insert, update, delete on public.lote_contador_diario to service_role;
grant execute on function public.incrementar_contador_diario(date) to service_role;

-- Item 2: sessao do WhatsApp criptografada (AES-256-GCM).
-- No banco vai so o pacote cifrado; a chave fica apenas nas
-- variaveis do Render (WHATSAPP_SESSION_KEY), nunca aqui.
create table if not exists public.whatsapp_sessao (
  id text primary key check (id in ('principal', 'homologacao-principal')),
  pacote jsonb not null,
  atualizado_em timestamptz not null default now()
);
alter table public.whatsapp_sessao enable row level security;
grant select, insert, update, delete on public.whatsapp_sessao to service_role; alter table public.whatsapp_sessao drop constraint if exists whatsapp_sessao_id_check; alter table public.whatsapp_sessao add constraint whatsapp_sessao_id_check check (id in ('principal', 'homologacao-principal'));
-- Contas-1: contas individuais do painel (senha so como hash).
create table if not exists public.contas_painel (id text primary key, login text unique not null, nome text not null, papel text not null check (papel in ('admin','operador')), senha_hash text, convite_hash text, convite_expira_em timestamptz, criado_em timestamptz default now());
alter table public.contas_painel enable row level security;
grant select, insert, update, delete on public.contas_painel to service_role;

-- Migracao para bancos criados por versao antiga deste schema: o
-- "create table if not exists" acima nao adiciona coluna em tabela que ja
-- existe, e lote_itens ficou sem detalhe/enviado_em, o que bloqueava o QR.
alter table public.lote_itens add column if not exists detalhe text;
alter table public.lote_itens add column if not exists enviado_em timestamptz;
alter table public.lote_contador_diario add column if not exists enviados integer not null default 0;

-- Link curto /o/:id do preview: dados da oferta no servidor, sem token na URL.
create table if not exists public.links_curtos (
  id text primary key,
  dados jsonb not null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
alter table public.links_curtos enable row level security;
create index if not exists links_curtos_criado_em_idx on public.links_curtos (criado_em desc);
grant select, insert, update, delete on public.links_curtos to service_role;
