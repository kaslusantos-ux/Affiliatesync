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

-- OS-001D complementacao: UM modelo padrao por usuario, atomicamente.
-- 1) Saneia duplicados existentes (mantem o padrao mais antigo).
update public.modelos_mensagens m
   set padrao = false
 where m.padrao
   and exists (
     select 1 from public.modelos_mensagens outro
      where outro.usuario = m.usuario and outro.padrao
        and (outro.criado_em, outro.id) < (m.criado_em, m.id)
   );
-- 2) Indice unico parcial: o banco recusa segundo padrao da mesma conta.
create unique index if not exists modelos_mensagens_um_padrao_por_usuario
  on public.modelos_mensagens (usuario) where padrao;
-- 3) Troca de padrao em uma unica transacao (chamada via RPC pelo servidor).
-- A troca faz parte do estado versionado: quem perde/ganha o padrao tem
-- a versao incrementada, para edicao aberta antes conflitar (409) em
-- vez de reverter silenciosamente a escolha.
drop function if exists public.definir_modelo_padrao(text, text);
create function public.definir_modelo_padrao(p_usuario text, p_id text)
returns setof public.modelos_mensagens
language plpgsql
security definer
set search_path = public
as $$
declare
  alvo public.modelos_mensagens%rowtype;
begin
  perform 1 from public.modelos_mensagens
   where usuario = p_usuario
   order by id
   for update;
  select * into alvo from public.modelos_mensagens
   where usuario = p_usuario and id = p_id;
  if not found then
    raise exception 'modelo_nao_encontrado';
  end if;
  if not alvo.padrao then
    -- Ordem obrigatoria sob a trava acima: primeiro quem perde deixa
    -- de ser padrao, depois o alvo e marcado. Um unico UPDATE
    -- alternando todas as linhas pode criar dois padrao=true durante
    -- o processamento e violar o indice unico parcial (23505),
    -- conforme a ordem fisica das linhas (ex.: troca B -> A).
    update public.modelos_mensagens
       set padrao = false, versao = versao + 1, atualizado_em = now()
     where usuario = p_usuario and padrao and id <> p_id;
    update public.modelos_mensagens
       set padrao = true, versao = versao + 1, atualizado_em = now()
     where usuario = p_usuario and id = p_id and not padrao;
  end if;
  return query
  select * from public.modelos_mensagens
   where usuario = p_usuario and id = p_id;
end;
$$;
revoke all on function public.definir_modelo_padrao(text, text) from public;
revoke all on function public.definir_modelo_padrao(text, text) from anon;
revoke all on function public.definir_modelo_padrao(text, text) from authenticated;
grant execute on function public.definir_modelo_padrao(text, text) to service_role;

-- OS-001D fechamento pontual: edicao com CAS de versao E de padrao.
-- p_padrao nulo = preservar o padrao atual sob trava (edicao de
-- conteudo nunca desfaz troca concorrente); p_padrao presente exige
-- p_padrao_esperado igual ao estado travado, senao conflito. Quem
-- perde o padrao nesta transacao tambem tem a versao incrementada.
drop function if exists public.atualizar_modelo_mensagem(
  text, text, integer, text, text, text, text, boolean, text, jsonb, boolean);
create or replace function public.atualizar_modelo_mensagem(
  p_usuario text, p_id text, p_versao_esperada integer,
  p_nome text, p_cabecalho text, p_rodape text, p_urgencia text,
  p_convite_ativo boolean, p_convite_texto text, p_convite_links jsonb,
  p_padrao boolean, p_padrao_esperado boolean
)
returns setof public.modelos_mensagens
language plpgsql
security definer
set search_path = public
as $$
declare
  atual public.modelos_mensagens%rowtype;
  padrao_final boolean;
begin
  perform 1 from public.modelos_mensagens
   where usuario = p_usuario
   order by id
   for update;
  select * into atual from public.modelos_mensagens
   where usuario = p_usuario and id = p_id;
  if not found then
    raise exception 'modelo_nao_encontrado';
  end if;
  if atual.versao <> p_versao_esperada then
    raise exception 'modelo_conflito_versao';
  end if;
  if p_padrao is not null and
     (p_padrao_esperado is null or atual.padrao <> p_padrao_esperado) then
    raise exception 'modelo_conflito_versao';
  end if;
  padrao_final := coalesce(p_padrao, atual.padrao);
  if padrao_final then
    update public.modelos_mensagens
       set padrao = false, versao = versao + 1, atualizado_em = now()
     where usuario = p_usuario and padrao and id <> p_id;
  end if;
  return query
  update public.modelos_mensagens
     set nome = p_nome, cabecalho = p_cabecalho, rodape = p_rodape,
         urgencia = p_urgencia, convite_ativo = p_convite_ativo,
         convite_texto = p_convite_texto, convite_links = p_convite_links,
         padrao = padrao_final, versao = p_versao_esperada + 1,
         atualizado_em = now()
   where usuario = p_usuario and id = p_id
     and versao = p_versao_esperada
  returning *;
end;
$$;
revoke all on function public.atualizar_modelo_mensagem(text, text, integer, text, text, text, text, boolean, text, jsonb, boolean, boolean) from public;
revoke all on function public.atualizar_modelo_mensagem(text, text, integer, text, text, text, text, boolean, text, jsonb, boolean, boolean) from anon;
revoke all on function public.atualizar_modelo_mensagem(text, text, integer, text, text, text, text, boolean, text, jsonb, boolean, boolean) from authenticated;
grant execute on function public.atualizar_modelo_mensagem(text, text, integer, text, text, text, text, boolean, text, jsonb, boolean, boolean) to service_role;

-- OS-001D fechamento: previa integral registrada pelo servidor.
-- Aprovar exige esta previa; qualquer divergencia de usuario, anuncio,
-- snapshot, modelo/versao, mensagem ou link impede a aprovacao.
create table if not exists public.previas_aprovacao_ofertas (
  id text primary key,
  usuario text not null,
  marketplace text,
  item_id text,
  hash_integral text not null,
  snapshot jsonb not null,
  mensagem text not null,
  modelo_id text,
  modelo_versao integer,
  escolha_modelo jsonb,
  link_afiliado text,
  criado_em timestamptz not null default now(),
  aprovacao_id text
);
alter table public.previas_aprovacao_ofertas
  add column if not exists escolha_modelo jsonb;
create index if not exists previas_aprovacao_usuario_idx
  on public.previas_aprovacao_ofertas (usuario);
alter table public.previas_aprovacao_ofertas enable row level security;
revoke all on public.previas_aprovacao_ofertas from anon;
revoke all on public.previas_aprovacao_ofertas from authenticated;
grant select, insert, update, delete on public.previas_aprovacao_ofertas to service_role;
