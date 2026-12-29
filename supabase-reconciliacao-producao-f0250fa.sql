-- AffiliateSync — reconciliação corretiva do banco de produção
-- Referência: contrato efetivamente executado pelo aplicativo f0250fa
-- (árvore 9db7c8b): modelosMensagens.js + registroOperacional.js e os
-- arquivos aprovados supabase-os001c-registro-operacional.sql,
-- supabase-os001d-modelos-mensagens.sql, supabase-os001d-catalogo-id.sql
-- e supabase-os001d-evidencia-titularidade.sql.
--
-- Propriedades:
--   * transacional: qualquer erro desfaz tudo (rollback automático);
--   * idempotente: pode ser reexecutado sem duplicar nem apagar dados;
--   * não destrutivo: nenhuma tabela/coluna/dado é removido. Colunas
--     legadas divergentes são preservadas; apenas ganham as colunas do
--     contrato, backfill a partir das legadas equivalentes e relaxamento
--     de NOT NULL fora do contrato (para o app conseguir inserir);
--   * uuid/bigint: ids legados são convertidos para text preservando o
--     valor (ex.: 1 -> '1'), que é o tipo usado pelo app ('mod_<uuid>'
--     em modelos, id textual em prévias). previas.modelo_id é text SEM
--     foreign key, exatamente como no arquivo aprovado — é isso que
--     elimina a incompatibilidade uuid x bigint (42804);
--   * isolamento: RLS ligado, anon/authenticated/public sem acesso,
--     somente service_role (o servidor filtra por usuario da sessão);
--   * FK: remove SOMENTE a FK comprovadamente incompatível
--     previas.modelo_id -> modelos_mensagens.id quando os tipos das
--     duas colunas diferem (42804). Qualquer outra FK é preservada;
--   * também reconcilia aprovacoes_ofertas, envios_auditoria e
--     controle_disparo ao contrato executado em f0250fa, para não
--     descobrir divergência no primeiro envio. O bloqueio global
--     existente é preservado; se não houver linha global, cria
--     bloqueado=true (fail-closed), nunca desbloqueia;
--   * rollback pós-commit NÃO é automático nem destrutivo: ver o
--     arquivo de rollback guardado (forward-fix/restauração isolada).
--
-- NÃO aplicar em produção sem autorização específica do Lucas.
-- Antes de aplicar: backup lógico novo + conferência das contagens.

begin;
set local lock_timeout = '15s';
set local statement_timeout = '120s';

-- ---------------------------------------------------------------------
-- 0. Trava as tabelas existentes (se houver) para a reconciliação ser
--    atômica em relação a escritas concorrentes do app.
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['modelos_mensagens','links_afiliado_registro',
                           'previas_aprovacao_ofertas','aprovacoes_ofertas',
                           'envios_auditoria','controle_disparo'] loop
    if to_regclass('public.' || t) is not null then
      execute format('lock table public.%I in access exclusive mode', t);
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 1. Cria as tabelas no contrato do app quando ausentes (homologação /
--    banco limpo). Em produção elas já existem divergentes e o
--    "if not exists" não toca nelas; a reconciliação vem abaixo.
-- ---------------------------------------------------------------------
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

create table if not exists public.links_afiliado_registro (
  hash text primary key,
  usuario text not null,
  marketplace text,
  item_id text,
  catalogo_id text,
  shop_id text,
  vendedor text,
  variacao text,
  etiqueta text,
  evidencia_titularidade jsonb,
  comprovacao text,
  link text not null,
  fonte text,
  gerado_em timestamptz not null default now()
);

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

create table if not exists public.aprovacoes_ofertas (
  id text primary key, usuario text not null, marketplace text,
  item_id text, snapshot jsonb not null, mensagem text not null,
  versao integer not null default 1,
  aprovado_em timestamptz not null default now()
);
create table if not exists public.envios_auditoria (
  id text primary key, usuario text, aprovacao_id text, destino text,
  estado text not null, chave_idempotencia text,
  detalhe jsonb not null default '{}'::jsonb,
  criado_em timestamptz not null default now()
);
create table if not exists public.controle_disparo (
  id text primary key, bloqueado boolean not null default true,
  atualizado_em timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 2. Adiciona todas as colunas do contrato que faltarem nas tabelas
--    pré-existentes divergentes (produção). Colunas legadas ficam.
-- ---------------------------------------------------------------------
alter table public.modelos_mensagens
  add column if not exists usuario text,
  add column if not exists nome text,
  add column if not exists cabecalho text,
  add column if not exists rodape text,
  add column if not exists urgencia text,
  add column if not exists convite_ativo boolean,
  add column if not exists convite_texto text,
  add column if not exists convite_links jsonb,
  add column if not exists padrao boolean,
  add column if not exists versao integer,
  add column if not exists criado_em timestamptz,
  add column if not exists atualizado_em timestamptz;

alter table public.links_afiliado_registro
  add column if not exists hash text,
  add column if not exists usuario text,
  add column if not exists marketplace text,
  add column if not exists item_id text,
  add column if not exists catalogo_id text,
  add column if not exists shop_id text,
  add column if not exists vendedor text,
  add column if not exists variacao text,
  add column if not exists etiqueta text,
  add column if not exists evidencia_titularidade jsonb,
  add column if not exists comprovacao text,
  add column if not exists link text,
  add column if not exists fonte text,
  add column if not exists gerado_em timestamptz;

alter table public.previas_aprovacao_ofertas
  add column if not exists usuario text,
  add column if not exists marketplace text,
  add column if not exists item_id text,
  add column if not exists hash_integral text,
  add column if not exists snapshot jsonb,
  add column if not exists mensagem text,
  add column if not exists modelo_id text,
  add column if not exists modelo_versao integer,
  add column if not exists escolha_modelo jsonb,
  add column if not exists link_afiliado text,
  add column if not exists criado_em timestamptz,
  add column if not exists aprovacao_id text;

alter table public.aprovacoes_ofertas
  add column if not exists id text, add column if not exists usuario text,
  add column if not exists marketplace text,
  add column if not exists item_id text,
  add column if not exists snapshot jsonb,
  add column if not exists mensagem text,
  add column if not exists versao integer,
  add column if not exists aprovado_em timestamptz;
alter table public.envios_auditoria
  add column if not exists id text, add column if not exists usuario text,
  add column if not exists aprovacao_id text,
  add column if not exists destino text,
  add column if not exists estado text,
  add column if not exists chave_idempotencia text,
  add column if not exists detalhe jsonb,
  add column if not exists criado_em timestamptz;
alter table public.controle_disparo
  add column if not exists id text,
  add column if not exists bloqueado boolean,
  add column if not exists atualizado_em timestamptz;

-- ---------------------------------------------------------------------
-- 3. Remove FKs incompatíveis envolvendo previas.modelo_id /
--    modelos_mensagens.id, se alguma tentativa anterior as tiver
--    criado. O contrato aprovado NÃO tem essa FK (modelo_id text
--    livre, conferido pelo servidor na aprovação). Nenhum dado sai.
-- ---------------------------------------------------------------------
do $$
declare r record;
begin
  -- Restrito à incompatibilidade comprovada (42804): FK de coluna
  -- única previas.modelo_id -> modelos_mensagens.id cujos tipos
  -- diferem. FK compatível e qualquer outra FK ficam intactas.
  for r in
    select con.conname, rel.relname as tabela
      from pg_constraint con
      join pg_class rel on rel.oid = con.conrelid
      join pg_namespace nsp on nsp.oid = rel.relnamespace
      join pg_class ref on ref.oid = con.confrelid
      join pg_attribute att
        on att.attrelid = rel.oid and att.attnum = con.conkey[1]
      join pg_attribute ratt
        on ratt.attrelid = ref.oid and ratt.attnum = con.confkey[1]
     where con.contype = 'f' and nsp.nspname = 'public'
       and rel.relname = 'previas_aprovacao_ofertas'
       and att.attname = 'modelo_id'
       and ref.relname = 'modelos_mensagens' and ratt.attname = 'id'
       and cardinality(con.conkey) = 1
       and cardinality(con.confkey) = 1
       and att.atttypid <> ratt.atttypid
  loop
    execute format('alter table public.%I drop constraint %I',
                   r.tabela, r.conname);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 4. Converte ids legados (bigint/uuid) para text preservando o valor.
--    É o passo que resolve uuid x bigint: depois dele, modelos.id,
--    previas.id e previas.modelo_id são todos text, como o app grava.
--    FKs que envolvem coluna a converter são capturadas, retiradas
--    só durante a conversão e RECRIADAS idênticas logo depois —
--    nenhuma FK compatível é removida em definitivo. A única FK
--    removida sem recriar é a da seção 3 (incompatibilidade
--    comprovada previas.modelo_id x modelos.id).
-- ---------------------------------------------------------------------
create temp table recon_fk_preservar (
  conname text, tabela text, definicao text
) on commit drop;
insert into recon_fk_preservar
select con.conname, rel.relname, pg_get_constraintdef(con.oid)
  from pg_constraint con
  join pg_class rel on rel.oid = con.conrelid
  join pg_namespace nsp on nsp.oid = rel.relnamespace
  join pg_class ref on ref.oid = con.confrelid
 where con.contype = 'f' and nsp.nspname = 'public'
   and (
     exists (select 1
               from unnest(con.conkey) as k(attnum)
               join pg_attribute att
                 on att.attrelid = rel.oid and att.attnum = k.attnum
              where (rel.relname, att.attname) in (
                ('modelos_mensagens','id'),
                ('previas_aprovacao_ofertas','id'),
                ('previas_aprovacao_ofertas','modelo_id'),
                ('previas_aprovacao_ofertas','aprovacao_id'),
                ('links_afiliado_registro','hash'),
                ('aprovacoes_ofertas','id'), ('envios_auditoria','id'),
                ('envios_auditoria','aprovacao_id'),
                ('controle_disparo','id'))
                and att.atttypid <> 'text'::regtype)
     or exists (select 1
               from unnest(con.confkey) as k(attnum)
               join pg_attribute att
                 on att.attrelid = ref.oid and att.attnum = k.attnum
              where (ref.relname, att.attname) in (
                ('modelos_mensagens','id'),
                ('previas_aprovacao_ofertas','id'),
                ('previas_aprovacao_ofertas','modelo_id'),
                ('previas_aprovacao_ofertas','aprovacao_id'),
                ('links_afiliado_registro','hash'),
                ('aprovacoes_ofertas','id'), ('envios_auditoria','id'),
                ('envios_auditoria','aprovacao_id'),
                ('controle_disparo','id'))
                and att.atttypid <> 'text'::regtype)
   );
do $$
declare r record;
begin
  for r in select * from recon_fk_preservar loop
    execute format('alter table public.%I drop constraint %I',
                   r.tabela, r.conname);
  end loop;
end $$;

do $$
declare
  alvo record;
  tipo text;
begin
  for alvo in
    select * from (values
      ('modelos_mensagens', 'id'),
      ('previas_aprovacao_ofertas', 'id'),
      ('previas_aprovacao_ofertas', 'modelo_id'),
      ('links_afiliado_registro', 'hash'),
      ('previas_aprovacao_ofertas', 'aprovacao_id'),
      ('aprovacoes_ofertas', 'id'), ('envios_auditoria', 'id'),
      ('envios_auditoria', 'aprovacao_id'),
      ('controle_disparo', 'id')
    ) as v(tabela, coluna)
  loop
    select data_type into tipo
      from information_schema.columns
     where table_schema = 'public'
       and table_name = alvo.tabela
       and column_name = alvo.coluna;
    if tipo is not null and tipo <> 'text' then
      -- Identity/default numérico não faz sentido em id textual do app.
      begin
        execute format(
          'alter table public.%I alter column %I drop identity if exists',
          alvo.tabela, alvo.coluna);
      exception when others then null;
      end;
      execute format(
        'alter table public.%I alter column %I drop default',
        alvo.tabela, alvo.coluna);
      execute format(
        'alter table public.%I alter column %I type text using %I::text',
        alvo.tabela, alvo.coluna, alvo.coluna);
    end if;
  end loop;
end $$;

-- Recria idênticas as FKs capturadas (agora com os dois lados text).
do $$
declare r record;
begin
  for r in select * from recon_fk_preservar loop
    if not exists (select 1 from pg_constraint
                    where conname = r.conname
                      and conrelid = ('public.' || r.tabela)::regclass) then
      execute format('alter table public.%I add constraint %I %s',
                     r.tabela, r.conname, r.definicao);
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 5. Backfill a partir das colunas legadas equivalentes, sem inventar
--    dono nem prova: o que não tiver origem equivalente continua nulo
--    e a asserção da seção 9 aborta a transação para decisão humana.
-- ---------------------------------------------------------------------
do $$
begin
  -- modelos: conteudo legado -> cabecalho (original preservado);
  -- variaveis legadas (se array) -> convite_links.
  if exists (select 1 from information_schema.columns
              where table_schema='public'
                and table_name='modelos_mensagens'
                and column_name='conteudo') then
    execute $sql$
      update public.modelos_mensagens
         set cabecalho = conteudo
       where (cabecalho is null or cabecalho = '')
         and conteudo is not null and conteudo <> ''
    $sql$;
  end if;
  if exists (select 1 from information_schema.columns
              where table_schema='public'
                and table_name='modelos_mensagens'
                and column_name='variaveis') then
    execute $sql$
      update public.modelos_mensagens
         set convite_links = variaveis
       where convite_links is null
         and jsonb_typeof(variaveis) = 'array'
    $sql$;
  end if;

  -- links: conta_painel/conta -> usuario; link_afiliado -> link;
  -- criado_em -> gerado_em; hash = sha256(link), mesmo algoritmo do
  -- app (crypto.createHash('sha256').update(link).digest('hex')).
  if exists (select 1 from information_schema.columns
              where table_schema='public'
                and table_name='links_afiliado_registro'
                and column_name='conta_painel') then
    execute $sql$
      update public.links_afiliado_registro
         set usuario = conta_painel
       where usuario is null and conta_painel is not null
    $sql$;
  end if;
  if exists (select 1 from information_schema.columns
              where table_schema='public'
                and table_name='links_afiliado_registro'
                and column_name='conta') then
    execute $sql$
      update public.links_afiliado_registro
         set usuario = conta
       where usuario is null and conta is not null
    $sql$;
  end if;
  if exists (select 1 from information_schema.columns
              where table_schema='public'
                and table_name='links_afiliado_registro'
                and column_name='link_afiliado') then
    execute $sql$
      update public.links_afiliado_registro
         set link = link_afiliado
       where link is null and link_afiliado is not null
    $sql$;
  end if;
  if exists (select 1 from information_schema.columns
              where table_schema='public'
                and table_name='links_afiliado_registro'
                and column_name='criado_em') then
    execute $sql$
      update public.links_afiliado_registro
         set gerado_em = criado_em
       where gerado_em is null and criado_em is not null
    $sql$;
  end if;
end $$;

update public.links_afiliado_registro
   set hash = encode(sha256(convert_to(link, 'UTF8')), 'hex')
 where hash is null and link is not null;

-- Legado ML sem evidência continua sem comprovação (fail-closed),
-- igual ao arquivo aprovado de evidência. Nenhuma prova é fabricada.
update public.links_afiliado_registro
   set comprovacao = 'sem_comprovacao'
 where marketplace = 'mercadolivre'
   and evidencia_titularidade is null
   and comprovacao is null;

-- controle_disparo legado usa chave='global'; o app usa id='global'.
-- Preserva bloqueado/motivo/colunas legadas e nunca desbloqueia.
do $$
begin
  if exists (select 1 from information_schema.columns
              where table_schema='public'
                and table_name='controle_disparo'
                and column_name='chave') then
    execute $sql$ update public.controle_disparo set id = chave
                   where id is null and chave is not null $sql$;
  end if;
end $$;
update public.controle_disparo
   set bloqueado = coalesce(bloqueado, true),
       atualizado_em = coalesce(atualizado_em, now())
 where bloqueado is null or atualizado_em is null;
insert into public.controle_disparo (id, bloqueado, atualizado_em)
select 'global', true, now()
 where not exists (select 1 from public.controle_disparo
                    where id = 'global');
update public.aprovacoes_ofertas
   set versao = greatest(coalesce(versao, 1), 1),
       aprovado_em = coalesce(aprovado_em, now())
 where versao is null or versao < 1 or aprovado_em is null;
update public.envios_auditoria
   set detalhe = coalesce(detalhe, '{}'::jsonb),
       criado_em = coalesce(criado_em, now())
 where detalhe is null or criado_em is null;

-- Defaults e preenchimento dos campos do contrato em modelos.
update public.modelos_mensagens set
  cabecalho     = coalesce(cabecalho, ''),
  rodape        = coalesce(rodape, ''),
  urgencia      = coalesce(urgencia,
                    'Esta oferta pode acabar a qualquer momento!'),
  convite_ativo = coalesce(convite_ativo, false),
  convite_texto = coalesce(convite_texto, ''),
  convite_links = case when jsonb_typeof(convite_links) = 'array'
                       then convite_links else '[]'::jsonb end,
  padrao        = coalesce(padrao, false),
  versao        = greatest(coalesce(versao, 1), 1),
  criado_em     = coalesce(criado_em, now()),
  atualizado_em = coalesce(atualizado_em, criado_em, now())
 where cabecalho is null or rodape is null or urgencia is null
    or convite_ativo is null or convite_texto is null
    or convite_links is null or jsonb_typeof(convite_links) <> 'array'
    or padrao is null or versao is null or versao < 1
    or criado_em is null or atualizado_em is null;

update public.previas_aprovacao_ofertas
   set criado_em = coalesce(criado_em, now())
 where criado_em is null;

update public.links_afiliado_registro
   set gerado_em = coalesce(gerado_em, now())
 where gerado_em is null;

-- Um único padrão por usuário (regra aprovada): se houver duplicados,
-- mantém o mais antigo como padrão; o modelo padrão atual de produção
-- (único registro) não é tocado.
update public.modelos_mensagens m
   set padrao = false
 where m.padrao
   and exists (
     select 1 from public.modelos_mensagens outro
      where outro.usuario = m.usuario and outro.padrao
        and (outro.criado_em, outro.id) < (m.criado_em, m.id)
   );

-- ---------------------------------------------------------------------
-- 6. Defaults + NOT NULL do contrato; relaxa NOT NULL legado fora do
--    contrato (exceto PK) para o app conseguir inserir sem preencher
--    colunas que ele desconhece. Nenhum dado é apagado.
-- ---------------------------------------------------------------------
alter table public.modelos_mensagens
  alter column cabecalho set default '',
  alter column rodape set default '',
  alter column urgencia set default
    'Esta oferta pode acabar a qualquer momento!',
  alter column convite_ativo set default false,
  alter column convite_texto set default '',
  alter column convite_links set default '[]'::jsonb,
  alter column padrao set default false,
  alter column versao set default 1,
  alter column criado_em set default now(),
  alter column atualizado_em set default now();

alter table public.links_afiliado_registro
  alter column gerado_em set default now();

alter table public.previas_aprovacao_ofertas
  alter column criado_em set default now();
alter table public.aprovacoes_ofertas
  alter column versao set default 1,
  alter column aprovado_em set default now();
alter table public.envios_auditoria
  alter column detalhe set default '{}'::jsonb,
  alter column criado_em set default now();
alter table public.controle_disparo
  alter column bloqueado set default true,
  alter column atualizado_em set default now();

do $$
declare
  contrato jsonb := '{
    "modelos_mensagens": ["id","usuario","nome","cabecalho","rodape",
      "urgencia","convite_ativo","convite_texto","convite_links",
      "padrao","versao","criado_em","atualizado_em"],
    "links_afiliado_registro": ["hash","usuario","marketplace",
      "item_id","catalogo_id","shop_id","vendedor","variacao",
      "etiqueta","evidencia_titularidade","comprovacao","link",
      "fonte","gerado_em"],
    "previas_aprovacao_ofertas": ["id","usuario","marketplace",
      "item_id","hash_integral","snapshot","mensagem","modelo_id",
      "modelo_versao","escolha_modelo","link_afiliado","criado_em",
      "aprovacao_id"],
    "aprovacoes_ofertas": ["id","usuario","marketplace","item_id",
      "snapshot","mensagem","versao","aprovado_em"],
    "envios_auditoria": ["id","usuario","aprovacao_id","destino",
      "estado","chave_idempotencia","detalhe","criado_em"],
    "controle_disparo": ["id","bloqueado","atualizado_em"]
  }'::jsonb;
  r record;
begin
  for r in
    select c.table_name, c.column_name
      from information_schema.columns c
     where c.table_schema = 'public'
       and c.table_name in ('modelos_mensagens',
                            'links_afiliado_registro',
                            'previas_aprovacao_ofertas',
                            'aprovacoes_ofertas','envios_auditoria',
                            'controle_disparo')
       and c.is_nullable = 'NO'
       and not (contrato -> c.table_name @> to_jsonb(c.column_name))
       and not exists (
         select 1
           from pg_constraint con
           join pg_class rel on rel.oid = con.conrelid
           join pg_namespace nsp on nsp.oid = rel.relnamespace
           join pg_attribute att
             on att.attrelid = rel.oid and att.attnum = any (con.conkey)
          where con.contype = 'p'
            and nsp.nspname = 'public'
            and rel.relname = c.table_name
            and att.attname = c.column_name)
  loop
    execute format('alter table public.%I alter column %I drop not null',
                   r.table_name, r.column_name);
  end loop;
end $$;

-- Id legado numérico de links (PK bigint sem default/identity) ganha
-- sequência própria: o app insere sem id e o banco preenche.
do $$
declare
  tem_id boolean;
  tem_default boolean;
  eh_identity boolean;
begin
  select exists (select 1 from information_schema.columns
                  where table_schema='public'
                    and table_name='links_afiliado_registro'
                    and column_name='id'),
         coalesce((select column_default is not null
                     from information_schema.columns
                    where table_schema='public'
                      and table_name='links_afiliado_registro'
                      and column_name='id'), false),
         coalesce((select is_identity = 'YES'
                     from information_schema.columns
                    where table_schema='public'
                      and table_name='links_afiliado_registro'
                      and column_name='id'), false)
    into tem_id, tem_default, eh_identity;
  if tem_id and not tem_default and not eh_identity then
    execute 'create sequence if not exists '
            'public.links_afiliado_registro_id_seq';
    execute 'alter sequence public.links_afiliado_registro_id_seq '
            'owned by public.links_afiliado_registro.id';
    execute 'alter table public.links_afiliado_registro '
            'alter column id set default '
            'nextval(''public.links_afiliado_registro_id_seq'')';
    execute 'select setval(''public.links_afiliado_registro_id_seq'', '
            'coalesce((select max(id) from '
            'public.links_afiliado_registro), 0) + 1, false)';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 7. Índices/constraints do contrato. Os únicos em id/hash são o que
--    o PostgREST exige para on_conflict=id/hash do app. Se houver
--    duplicado real, a criação falha e a transação inteira desfaz —
--    nada é apagado para "fazer caber".
-- ---------------------------------------------------------------------
create unique index if not exists modelos_mensagens_id_uidx
  on public.modelos_mensagens (id);
create index if not exists modelos_mensagens_usuario_idx
  on public.modelos_mensagens (usuario);
create unique index if not exists modelos_mensagens_um_padrao_por_usuario
  on public.modelos_mensagens (usuario) where padrao;

create unique index if not exists links_afiliado_registro_hash_uidx
  on public.links_afiliado_registro (hash);
create index if not exists links_afiliado_registro_usuario_idx
  on public.links_afiliado_registro (usuario);
create index if not exists links_afiliado_registro_item_idx2
  on public.links_afiliado_registro (marketplace, item_id);

create unique index if not exists previas_aprovacao_ofertas_id_uidx
  on public.previas_aprovacao_ofertas (id);
create index if not exists previas_aprovacao_usuario_idx
  on public.previas_aprovacao_ofertas (usuario);
create unique index if not exists aprovacoes_ofertas_id_uidx
  on public.aprovacoes_ofertas (id);
create index if not exists aprovacoes_ofertas_usuario_idx
  on public.aprovacoes_ofertas (usuario);
create unique index if not exists envios_auditoria_id_uidx
  on public.envios_auditoria (id);
create index if not exists envios_auditoria_chave_idx2
  on public.envios_auditoria (chave_idempotencia);
create unique index if not exists controle_disparo_id_uidx
  on public.controle_disparo (id);

do $$
begin
  if not exists (select 1 from pg_constraint
                  where conname = 'modelos_mensagens_versao_ck'
                    and conrelid = 'public.modelos_mensagens'::regclass) then
    alter table public.modelos_mensagens
      add constraint modelos_mensagens_versao_ck check (versao >= 1);
  end if;
  if not exists (select 1 from pg_constraint
                  where conname = 'modelos_mensagens_convite_links_ck'
                    and conrelid = 'public.modelos_mensagens'::regclass) then
    alter table public.modelos_mensagens
      add constraint modelos_mensagens_convite_links_ck
      check (jsonb_typeof(convite_links) = 'array');
  end if;
end $$;

-- NOT NULL do contrato (depois do backfill; se sobrar nulo sem origem,
-- a seção 9 aborta antes com mensagem clara).
alter table public.modelos_mensagens
  alter column usuario set not null,
  alter column nome set not null,
  alter column cabecalho set not null,
  alter column rodape set not null,
  alter column urgencia set not null,
  alter column convite_ativo set not null,
  alter column convite_texto set not null,
  alter column convite_links set not null,
  alter column padrao set not null,
  alter column versao set not null,
  alter column criado_em set not null,
  alter column atualizado_em set not null;

alter table public.links_afiliado_registro
  alter column hash set not null,
  alter column usuario set not null,
  alter column link set not null,
  alter column gerado_em set not null;

alter table public.previas_aprovacao_ofertas
  alter column usuario set not null,
  alter column hash_integral set not null,
  alter column snapshot set not null,
  alter column mensagem set not null,
  alter column criado_em set not null;
alter table public.aprovacoes_ofertas
  alter column usuario set not null,
  alter column snapshot set not null,
  alter column mensagem set not null,
  alter column versao set not null,
  alter column aprovado_em set not null;
alter table public.envios_auditoria
  alter column estado set not null,
  alter column detalhe set not null,
  alter column criado_em set not null;
alter table public.controle_disparo
  alter column bloqueado set not null,
  alter column atualizado_em set not null;

-- ---------------------------------------------------------------------
-- 8. RPCs de modelos — corpos idênticos ao arquivo aprovado f0250fa.
--    Drop+create torna a reexecução idempotente mesmo se uma versão
--    divergente tiver sido criada antes.
-- ---------------------------------------------------------------------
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

drop function if exists public.atualizar_modelo_mensagem(
  text, text, integer, text, text, text, text, boolean, text, jsonb,
  boolean, boolean);
create function public.atualizar_modelo_mensagem(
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

-- ---------------------------------------------------------------------
-- 9. RLS + permissões (somente service_role) e asserções finais.
--    Se algo do contrato não estiver de pé, aborta tudo.
-- ---------------------------------------------------------------------
alter table public.modelos_mensagens enable row level security;
alter table public.links_afiliado_registro enable row level security;
alter table public.previas_aprovacao_ofertas enable row level security;
alter table public.aprovacoes_ofertas enable row level security;
alter table public.envios_auditoria enable row level security;
alter table public.controle_disparo enable row level security;

do $$
declare
  papel text;
  t text;
begin
  foreach t in array array['modelos_mensagens','links_afiliado_registro',
                           'previas_aprovacao_ofertas','aprovacoes_ofertas',
                           'envios_auditoria','controle_disparo'] loop
    execute format('revoke all on public.%I from public', t);
    foreach papel in array array['anon','authenticated'] loop
      if exists (select 1 from pg_roles where rolname = papel) then
        execute format('revoke all on public.%I from %I', t, papel);
      end if;
    end loop;
    if exists (select 1 from pg_roles where rolname = 'service_role') then
      execute format(
        'grant select, insert, update, delete on public.%I '
        'to service_role', t);
    end if;
  end loop;

  -- Sequência do id legado de links: o app (service_role) insere sem
  -- id e precisa de usage/select nela; anon/authenticated não.
  if to_regclass('public.links_afiliado_registro_id_seq') is not null then
    execute 'revoke all on sequence '
            'public.links_afiliado_registro_id_seq from public';
    foreach papel in array array['anon','authenticated'] loop
      if exists (select 1 from pg_roles where rolname = papel) then
        execute format(
          'revoke all on sequence '
          'public.links_afiliado_registro_id_seq from %I', papel);
      end if;
    end loop;
    if exists (select 1 from pg_roles where rolname = 'service_role') then
      execute 'grant usage, select on sequence '
              'public.links_afiliado_registro_id_seq to service_role';
    end if;
  end if;

  foreach papel in array array['anon','authenticated'] loop
    if exists (select 1 from pg_roles where rolname = papel) then
      execute format(
        'revoke all on function public.definir_modelo_padrao(text,text) '
        'from %I', papel);
      execute format(
        'revoke all on function public.atualizar_modelo_mensagem('
        'text,text,integer,text,text,text,text,boolean,text,jsonb,'
        'boolean,boolean) from %I', papel);
    end if;
  end loop;
  revoke all on function public.definir_modelo_padrao(text, text)
    from public;
  revoke all on function public.atualizar_modelo_mensagem(
    text, text, integer, text, text, text, text, boolean, text, jsonb,
    boolean, boolean) from public;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.definir_modelo_padrao(text, text)
      to service_role;
    grant execute on function public.atualizar_modelo_mensagem(
      text, text, integer, text, text, text, text, boolean, text, jsonb,
      boolean, boolean) to service_role;
  end if;
end $$;

do $$
declare
  faltando text;
  n bigint;
begin
  select string_agg(tabela || '.' || coluna, ', ') into faltando
    from (values
      ('modelos_mensagens','id'),('modelos_mensagens','usuario'),
      ('modelos_mensagens','nome'),('modelos_mensagens','cabecalho'),
      ('modelos_mensagens','rodape'),('modelos_mensagens','urgencia'),
      ('modelos_mensagens','convite_ativo'),
      ('modelos_mensagens','convite_texto'),
      ('modelos_mensagens','convite_links'),
      ('modelos_mensagens','padrao'),('modelos_mensagens','versao'),
      ('modelos_mensagens','criado_em'),
      ('modelos_mensagens','atualizado_em'),
      ('links_afiliado_registro','hash'),
      ('links_afiliado_registro','usuario'),
      ('links_afiliado_registro','marketplace'),
      ('links_afiliado_registro','item_id'),
      ('links_afiliado_registro','catalogo_id'),
      ('links_afiliado_registro','shop_id'),
      ('links_afiliado_registro','vendedor'),
      ('links_afiliado_registro','variacao'),
      ('links_afiliado_registro','etiqueta'),
      ('links_afiliado_registro','evidencia_titularidade'),
      ('links_afiliado_registro','comprovacao'),
      ('links_afiliado_registro','link'),
      ('links_afiliado_registro','fonte'),
      ('links_afiliado_registro','gerado_em'),
      ('previas_aprovacao_ofertas','id'),
      ('previas_aprovacao_ofertas','usuario'),
      ('previas_aprovacao_ofertas','marketplace'),
      ('previas_aprovacao_ofertas','item_id'),
      ('previas_aprovacao_ofertas','hash_integral'),
      ('previas_aprovacao_ofertas','snapshot'),
      ('previas_aprovacao_ofertas','mensagem'),
      ('previas_aprovacao_ofertas','modelo_id'),
      ('previas_aprovacao_ofertas','modelo_versao'),
      ('previas_aprovacao_ofertas','escolha_modelo'),
      ('previas_aprovacao_ofertas','link_afiliado'),
      ('previas_aprovacao_ofertas','criado_em'),
      ('previas_aprovacao_ofertas','aprovacao_id'),
      ('aprovacoes_ofertas','id'),('aprovacoes_ofertas','usuario'),
      ('aprovacoes_ofertas','marketplace'),
      ('aprovacoes_ofertas','item_id'),('aprovacoes_ofertas','snapshot'),
      ('aprovacoes_ofertas','mensagem'),('aprovacoes_ofertas','versao'),
      ('aprovacoes_ofertas','aprovado_em'),
      ('envios_auditoria','id'),('envios_auditoria','usuario'),
      ('envios_auditoria','aprovacao_id'),
      ('envios_auditoria','destino'),('envios_auditoria','estado'),
      ('envios_auditoria','chave_idempotencia'),
      ('envios_auditoria','detalhe'),('envios_auditoria','criado_em'),
      ('controle_disparo','id'),('controle_disparo','bloqueado'),
      ('controle_disparo','atualizado_em')
    ) as esperado(tabela, coluna)
   where not exists (
     select 1 from information_schema.columns c
      where c.table_schema = 'public'
        and c.table_name = esperado.tabela
        and c.column_name = esperado.coluna);
  if faltando is not null then
    raise exception 'reconciliacao: colunas do contrato ausentes: %',
      faltando;
  end if;

  if (select data_type from information_schema.columns
       where table_schema='public' and table_name='modelos_mensagens'
         and column_name='id') <> 'text'
     or (select data_type from information_schema.columns
       where table_schema='public'
         and table_name='previas_aprovacao_ofertas'
         and column_name='modelo_id') <> 'text' then
    raise exception 'reconciliacao: id/modelo_id nao ficaram text';
  end if;

  if to_regprocedure('public.definir_modelo_padrao(text,text)') is null
     or to_regprocedure(
       'public.atualizar_modelo_mensagem(text,text,integer,text,text,'
       'text,text,boolean,text,jsonb,boolean,boolean)') is null then
    raise exception 'reconciliacao: RPCs de modelos ausentes';
  end if;

  select count(*) into n from public.modelos_mensagens
   where usuario is null or nome is null;
  if n > 0 then
    raise exception
      'reconciliacao: % modelo(s) sem usuario/nome; nao inventar dono', n;
  end if;
  select count(*) into n from public.links_afiliado_registro
   where hash is null or usuario is null or link is null;
  if n > 0 then
    raise exception
      'reconciliacao: % link(s) sem hash/usuario/link; nao inventar', n;
  end if;
  select count(*) into n from public.aprovacoes_ofertas
   where id is null or usuario is null or snapshot is null
      or mensagem is null;
  if n > 0 then
    raise exception
      'reconciliacao: % aprovacao(oes) fora do contrato; nao inventar', n;
  end if;
  select count(*) into n from public.envios_auditoria
   where id is null or estado is null;
  if n > 0 then
    raise exception
      'reconciliacao: % auditoria(s) fora do contrato; nao inventar', n;
  end if;
  if not exists (select 1 from public.controle_disparo
                  where id = 'global' and bloqueado is not null) then
    raise exception 'reconciliacao: controle_disparo global ausente';
  end if;
end $$;

-- PostgREST recarrega o esquema ao fim da transação.
notify pgrst, 'reload schema';

commit;
