-- OS-002 Operação Família (homologação primeiro; produção só com CEO+CTO+Claude)
-- Idempotente, sem CASCADE. Não altera dados nem sessão principal.
begin;
set local lock_timeout='15s';
set local statement_timeout='60s';

-- Frente B: sessões individuais em lista fechada (+ variantes homologação)
alter table public.whatsapp_sessao drop constraint if exists whatsapp_sessao_id_check;
alter table public.whatsapp_sessao add constraint whatsapp_sessao_id_check check (id in (
  'principal','homologacao-principal',
  'usuario-lucas-barbara','usuario-patricia','usuario-mariana','usuario-rafael',
  'homologacao-usuario-lucas-barbara','homologacao-usuario-patricia',
  'homologacao-usuario-mariana','homologacao-usuario-rafael'
));
alter table public.whatsapp_sessao enable row level security;
revoke all on public.whatsapp_sessao from anon, authenticated;
grant select,insert,update,delete on public.whatsapp_sessao to service_role;

-- Frente B: aceite/destinos/contador individuais em lote_estado
alter table public.lote_estado drop constraint if exists lote_estado_id_check;
alter table public.lote_estado add constraint lote_estado_id_check check (
  id='principal'
  or id ~ '^credenciais:(lucas-barbara|patricia|mariana|rafael)$'
  or id ~ '^whatsapp-usuario:(lucas-barbara|patricia|mariana|rafael)$'
);
alter table public.lote_estado enable row level security;
revoke all on public.lote_estado from anon, authenticated;
grant select,insert,update,delete on public.lote_estado to service_role;

-- Frente C: agendamento persistente por usuário
create table if not exists public.agendamentos_lote (
  id uuid primary key,
  usuario text not null check (usuario in ('lucas-barbara','patricia','mariana','rafael')),
  destino_jid text not null check (destino_jid ~ '@g\.us$' or destino_jid='homologacao-simulacao'),
  destino_nome text,
  executar_em timestamptz not null,
  intervalo_segundos integer not null default 120 check (intervalo_segundos between 5 and 600),
  estado text not null default 'agendado' check (estado in ('agendado','pausado','executando','cancelado','concluido','concluido_com_erros','nao_executado','impedido_bloqueio')),
  ofertas jsonb not null default '[]'::jsonb check (jsonb_typeof(ofertas)='array'),
  tentativas integer not null default 0 check (tentativas>=0),
  lease_ate timestamptz,
  iniciado_em timestamptz,
  erro text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
-- Tabela pode ja existir com checks divergentes de aplicacao anterior
-- (ex.: usuario/destino/intervalo diferentes do payload atual), recusando
-- o insert com 23514/HTTP 400 mesmo com payload valido no contrato OS-002.
-- Reconciliar: garantir colunas, remover TODOS os check constraints da
-- tabela (sem CASCADE, sem tocar PK/FK/unique/dados) e recriar os canonicos.
alter table public.agendamentos_lote add column if not exists destino_nome text;
alter table public.agendamentos_lote add column if not exists tentativas integer not null default 0;
alter table public.agendamentos_lote add column if not exists lease_ate timestamptz;
alter table public.agendamentos_lote add column if not exists iniciado_em timestamptz;
alter table public.agendamentos_lote add column if not exists erro text;
alter table public.agendamentos_lote add column if not exists criado_em timestamptz not null default now();
alter table public.agendamentos_lote add column if not exists atualizado_em timestamptz not null default now();
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid='public.agendamentos_lote'::regclass and contype='c'
  loop
    execute format('alter table public.agendamentos_lote drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.agendamentos_lote add constraint agendamentos_lote_usuario_check check (usuario in ('lucas-barbara','patricia','mariana','rafael'));
alter table public.agendamentos_lote add constraint agendamentos_lote_destino_jid_check check (destino_jid ~ '@g\.us$' or destino_jid='homologacao-simulacao');
alter table public.agendamentos_lote add constraint agendamentos_lote_intervalo_segundos_check check (intervalo_segundos between 5 and 600);
alter table public.agendamentos_lote add constraint agendamentos_lote_estado_check check (estado in ('agendado','pausado','executando','cancelado','concluido','concluido_com_erros','nao_executado','impedido_bloqueio'));
alter table public.agendamentos_lote add constraint agendamentos_lote_ofertas_check check (jsonb_typeof(ofertas)='array');
alter table public.agendamentos_lote add constraint agendamentos_lote_tentativas_check check (tentativas>=0);
create index if not exists agendamentos_lote_usuario_executar_idx on public.agendamentos_lote(usuario,executar_em);
create index if not exists agendamentos_lote_estado_executar_idx on public.agendamentos_lote(estado,executar_em);
alter table public.agendamentos_lote enable row level security;
revoke all on public.agendamentos_lote from anon, authenticated;
grant select,insert,update,delete on public.agendamentos_lote to service_role;
commit;
notify pgrst,'reload schema';
