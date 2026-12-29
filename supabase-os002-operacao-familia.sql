-- OS-002 Operação Família (homologação primeiro; produção só com CEO+CTO+Claude)
-- Idempotente, sem CASCADE. Não altera dados nem sessão principal.
begin;
set local lock_timeout='15s';
set local statement_timeout='60s';

-- Frente B: sessões individuais em lista fechada (+ variantes homologação)
alter table public.whatsapp_sessao drop constraint if exists whatsapp_sessao_id_check;
alter table public.whatsapp_sessao add constraint whatsapp_sessao_id_check check (id in (
  'principal','homologacao-principal',
  'usuario-lucas-barbara','usuario-patricia','usuario-mariana','usuario-rafael','usuario-lucas-teste',
  'homologacao-usuario-lucas-barbara','homologacao-usuario-patricia',
  'homologacao-usuario-mariana','homologacao-usuario-rafael','homologacao-usuario-lucas-teste'
));
alter table public.whatsapp_sessao enable row level security;
revoke all on public.whatsapp_sessao from anon, authenticated;
grant select,insert,update,delete on public.whatsapp_sessao to service_role;

-- Frente B: aceite/destinos/contador individuais em lote_estado
-- 'credenciais:%' preserva linhas legadas de credenciais ja existentes
-- (ex.: credenciais:lucas-barbara em homologacao) sem apagar dados.
alter table public.lote_estado drop constraint if exists lote_estado_id_check;
alter table public.lote_estado add constraint lote_estado_id_check check (
  id='principal'
  or id like 'credenciais:%'
  or id ~ '^credenciais:(lucas-barbara|patricia|mariana|rafael|lucas-teste)$'
  or id ~ '^whatsapp-usuario:(lucas-barbara|patricia|mariana|rafael|lucas-teste)$'
);
alter table public.lote_estado enable row level security;
revoke all on public.lote_estado from anon, authenticated;
grant select,insert,update,delete on public.lote_estado to service_role;

-- Frente C: agendamento persistente por usuário
create table if not exists public.agendamentos_lote (
  id uuid primary key,
  usuario text not null check (usuario in ('lucas-barbara','patricia','mariana','rafael','lucas-teste')),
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
-- Tabela pode ja existir de aplicacao anterior divergente: sem colunas do
-- contrato atual (ex.: sem "ofertas" -> erro "column ofertas does not exist"
-- ao recriar o check, revertendo a transacao inteira e mantendo o
-- estado_check antigo, sem 'agendado'/'pausado'), com tipos diferentes ou
-- checks diferentes do payload atual (23514/HTTP 400 com payload valido).
-- Reconciliar de forma idempotente: garantir TODAS as colunas e tipos,
-- defaults e valores legados equivalentes, remover TODOS os check
-- constraints da tabela (sem CASCADE, sem tocar PK/FK/unique) e recriar
-- os canonicos. Nenhuma linha e apagada.
alter table public.agendamentos_lote add column if not exists usuario text;
alter table public.agendamentos_lote add column if not exists destino_jid text;
alter table public.agendamentos_lote add column if not exists destino_nome text;
alter table public.agendamentos_lote add column if not exists executar_em timestamptz;
alter table public.agendamentos_lote add column if not exists intervalo_segundos integer not null default 120;
alter table public.agendamentos_lote add column if not exists estado text not null default 'agendado';
alter table public.agendamentos_lote add column if not exists ofertas jsonb not null default '[]'::jsonb;
alter table public.agendamentos_lote add column if not exists tentativas integer not null default 0;
alter table public.agendamentos_lote add column if not exists lease_ate timestamptz;
alter table public.agendamentos_lote add column if not exists executor_token uuid;
alter table public.agendamentos_lote add column if not exists iniciado_em timestamptz;
alter table public.agendamentos_lote add column if not exists erro text;
alter table public.agendamentos_lote add column if not exists criado_em timestamptz not null default now();
alter table public.agendamentos_lote add column if not exists atualizado_em timestamptz not null default now();
-- Remover os checks antigos ANTES de reconciliar tipos/valores: um
-- estado_check antigo sem 'agendado'/'pausado' recusaria o proprio
-- backfill, e check dependente bloquearia a troca de tipo da coluna.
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
-- Tipos divergentes pre-existentes -> tipos canonicos, preservando valores.
do $$
declare t text;
begin
  select format_type(a.atttypid,a.atttypmod) into t from pg_attribute a
    where a.attrelid='public.agendamentos_lote'::regclass and a.attname='ofertas' and not a.attisdropped;
  if t is distinct from 'jsonb' then
    if t='json' then
      execute 'alter table public.agendamentos_lote alter column ofertas type jsonb using ofertas::jsonb';
    else
      execute 'alter table public.agendamentos_lote alter column ofertas type jsonb using (case when ofertas is null then ''[]''::jsonb else to_jsonb(ofertas) end)';
    end if;
  end if;
  for t in select unnest(array['usuario','destino_jid','destino_nome','estado','erro']) loop
    if exists (select 1 from pg_attribute a where a.attrelid='public.agendamentos_lote'::regclass
               and a.attname=t and not a.attisdropped and format_type(a.atttypid,a.atttypmod)<>'text') then
      execute format('alter table public.agendamentos_lote alter column %I type text using %I::text',t,t);
    end if;
  end loop;
  if exists (select 1 from pg_attribute a where a.attrelid='public.agendamentos_lote'::regclass
             and a.attname='intervalo_segundos' and not a.attisdropped
             and format_type(a.atttypid,a.atttypmod)<>'integer') then
    execute 'alter table public.agendamentos_lote alter column intervalo_segundos type integer using intervalo_segundos::integer';
  end if;
  if exists (select 1 from pg_attribute a where a.attrelid='public.agendamentos_lote'::regclass
             and a.attname='executar_em' and not a.attisdropped
             and format_type(a.atttypid,a.atttypmod)<>'timestamp with time zone') then
    execute 'alter table public.agendamentos_lote alter column executar_em type timestamptz using executar_em::timestamptz';
  end if;
end $$;
alter table public.agendamentos_lote alter column intervalo_segundos set default 120;
alter table public.agendamentos_lote alter column estado set default 'agendado';
alter table public.agendamentos_lote alter column ofertas set default '[]'::jsonb;
alter table public.agendamentos_lote alter column tentativas set default 0;
alter table public.agendamentos_lote alter column criado_em set default now();
alter table public.agendamentos_lote alter column atualizado_em set default now();
-- Valores legados equivalentes/nulos -> contrato atual, sem apagar linhas.
-- Estado desconhecido nao e inventado: se restar algum, o check canonico
-- falha alto e a transacao reverte inteira (nada fica pela metade).
update public.agendamentos_lote set estado='agendado'
  where estado is null or estado in ('pendente','aguardando','programado');
update public.agendamentos_lote set estado='concluido'
  where estado in ('enviado','finalizado');
update public.agendamentos_lote set ofertas='[]'::jsonb where ofertas is null;
update public.agendamentos_lote set ofertas=jsonb_build_array(ofertas)
  where jsonb_typeof(ofertas)<>'array';
update public.agendamentos_lote set intervalo_segundos=least(600,greatest(5,coalesce(intervalo_segundos,120)))
  where intervalo_segundos is null or intervalo_segundos<5 or intervalo_segundos>600;
update public.agendamentos_lote set tentativas=0 where tentativas is null or tentativas<0;
-- Checks canonicos OS-002 (estado inclui 'agendado' e 'pausado').
-- usuario_check: SOMENTE logins reais das contas do painel
-- (contas.js): admin lucas-barbara + operadores patricia/mariana/
-- rafael. Apelidos de teste antigos (ex.: kaslu/fabi) NAO entram:
-- agendamento de qualquer outro usuario e recusado pelo banco.
alter table public.agendamentos_lote drop constraint if exists agendamentos_lote_usuario_check;
alter table public.agendamentos_lote add constraint agendamentos_lote_usuario_check check (usuario in ('lucas-barbara','patricia','mariana','rafael','lucas-teste'));
alter table public.agendamentos_lote add constraint agendamentos_lote_destino_jid_check check (destino_jid ~ '@g\.us$' or destino_jid='homologacao-simulacao');
alter table public.agendamentos_lote add constraint agendamentos_lote_intervalo_segundos_check check (intervalo_segundos between 5 and 600);
alter table public.agendamentos_lote add constraint agendamentos_lote_estado_check check (estado in ('agendado','pausado','executando','cancelado','concluido','concluido_com_erros','nao_executado','impedido_bloqueio'));
alter table public.agendamentos_lote add constraint agendamentos_lote_ofertas_check check (jsonb_typeof(ofertas)='array');
alter table public.agendamentos_lote add constraint agendamentos_lote_tentativas_check check (tentativas>=0);
create unique index if not exists agendamentos_lote_um_ativo_por_usuario_idx on public.agendamentos_lote(usuario) where estado='executando';
create index if not exists agendamentos_lote_usuario_executar_idx on public.agendamentos_lote(usuario,executar_em);
create index if not exists agendamentos_lote_estado_executar_idx on public.agendamentos_lote(estado,executar_em);
alter table public.agendamentos_lote enable row level security;
revoke all on public.agendamentos_lote from anon, authenticated;
grant select,insert,update,delete on public.agendamentos_lote to service_role;
commit;
notify pgrst,'reload schema';
