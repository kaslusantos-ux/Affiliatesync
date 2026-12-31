-- OS-004 consolidacao (NAO EXECUTADO - analise CTO/Claude; aplicar somente
-- com autorizacao expressa, antes de habilitar o deploy).
-- Unica fonte persistente de contagem diaria por usuario+data (Brasilia):
-- contadores_diarios_envio + reservas_envio_diario, reserva atomica e
-- liberacao idempotente via RPC. Padrao 100, teto administrativo 400/conta.
-- Preservacao: a primeira reserva do dia semeia atomicamente o contador
-- comercial existente SOMENTE na criacao da linha; legado/espelho
-- desatualizado nunca sobrescreve contagem valida do banco. Reserva
-- liberada antes do transporte pode ser retomada manualmente (mesmo id,
-- reativa consumindo 1; a liberacao ja devolveu 1). Rodar este SQL nao
-- apaga dados.

create table if not exists public.contadores_diarios_envio (
  usuario text not null check (usuario in ('lucas-barbara','patricia','mariana','rafael','lucas-teste')),
  dia date not null,
  enviados integer not null default 0 check (enviados >= 0),
  atualizado_em timestamptz not null default now(),
  primary key (usuario, dia)
);

create table if not exists public.reservas_envio_diario (
  id uuid primary key,
  usuario text not null check (usuario in ('lucas-barbara','patricia','mariana','rafael','lucas-teste')),
  dia date not null,
  estado text not null default 'reservada' check (estado in ('reservada','liberada')),
  criado_em timestamptz not null default now(),
  liberado_em timestamptz
);
create index if not exists reservas_envio_diario_usuario_dia_idx
  on public.reservas_envio_diario (usuario, dia);

-- Permissoes restritas ao servico autorizado (service_role, chave so no
-- servidor). anon/authenticated/public: sem tabelas (RLS, sem policies)
-- e sem executar funcoes.
alter table public.contadores_diarios_envio enable row level security;
alter table public.reservas_envio_diario enable row level security;
revoke all on public.contadores_diarios_envio from public, anon, authenticated;
revoke all on public.reservas_envio_diario from public, anon, authenticated;
grant select, insert, update on public.contadores_diarios_envio to service_role;
grant select, insert, update on public.reservas_envio_diario to service_role;

create or replace function public.validar_contador_diario(p_usuario text, p_dia date, p_limite integer)
returns void language plpgsql immutable as $$
begin
  if p_usuario not in ('lucas-barbara','patricia','mariana','rafael','lucas-teste') then
    raise exception 'usuario nao aprovado para contador diario: %', p_usuario;
  end if;
  if p_limite is null or p_limite < 1 or p_limite > 400 then
    raise exception 'limite diario invalido: inteiro entre 1 e 400';
  end if;
  if p_dia is null then
    raise exception 'dia obrigatorio para contador diario';
  end if;
end $$;

-- Reserva atomica: trava a linha do contador, confere limite e incrementa
-- na mesma transacao; concorrencia nao ultrapassa. Mesmo id reservado
-- devolve a mesma reserva sem contar de novo (duplicada=true). Mesmo id
-- LIBERADO (antes do transporte) e retomado manualmente: reativa a mesma
-- reserva consumindo 1 (retomada=true), respeitando o limite; se o limite
-- estiver atingido, continua liberada e pode retomar depois. Limite
-- atingido retorna vazio e nao grava reserva nova. p_enviados_existentes
-- (legado) so vale na criacao da linha do contador.
drop function if exists public.reservar_envio_diario(text, date, integer, uuid);
drop function if exists public.reservar_envio_diario(text, date, integer, uuid, integer);
create function public.reservar_envio_diario(
  p_usuario text, p_dia date, p_limite integer, p_reserva_id uuid,
  p_enviados_existentes integer default 0)
returns table (contador integer, duplicada boolean, retomada boolean)
language plpgsql security definer set search_path = public as $$
declare
  v_atual integer;
  v_usuario text;
  v_dia date;
  v_estado text;
begin
  perform public.validar_contador_diario(p_usuario, p_dia, p_limite);
  if p_reserva_id is null then
    raise exception 'id de reserva obrigatorio';
  end if;
  if p_dia < ((now() at time zone 'America/Sao_Paulo')::date - 1)
     or p_dia > ((now() at time zone 'America/Sao_Paulo')::date + 1) then
    raise exception 'dia fora da janela de Brasilia: %', p_dia;
  end if;
  insert into public.contadores_diarios_envio (usuario, dia, enviados)
  values (p_usuario, p_dia, least(400, greatest(0, coalesce(p_enviados_existentes, 0))))
  on conflict (usuario, dia) do nothing;
  select c.enviados into v_atual
    from public.contadores_diarios_envio c
   where c.usuario = p_usuario and c.dia = p_dia
   for update;
  select r.usuario, r.dia, r.estado into v_usuario, v_dia, v_estado
    from public.reservas_envio_diario r
   where r.id = p_reserva_id
   for update;
  if found then
    if v_usuario <> p_usuario or v_dia <> p_dia then
      raise exception 'reserva pertence a outro usuario/dia';
    end if;
    if v_estado = 'reservada' then
      return query select v_atual, true, false;
      return;
    end if;
    -- liberada: retomada manual
    if v_atual >= p_limite then
      return;
    end if;
    update public.reservas_envio_diario
       set estado = 'reservada', liberado_em = null
     where id = p_reserva_id;
    update public.contadores_diarios_envio
       set enviados = enviados + 1, atualizado_em = now()
     where usuario = p_usuario and dia = p_dia
    returning enviados into v_atual;
    return query select v_atual, false, true;
    return;
  end if;
  if v_atual >= p_limite then
    return;
  end if;
  insert into public.reservas_envio_diario (id, usuario, dia)
  values (p_reserva_id, p_usuario, p_dia);
  update public.contadores_diarios_envio
     set enviados = enviados + 1, atualizado_em = now()
   where usuario = p_usuario and dia = p_dia
  returning enviados into v_atual;
  return query select v_atual, false, false;
end $$;

-- Liberacao idempotente persistente: so reservada->liberada decrementa,
-- uma unica vez, mesmo apos reinicio. Repetir retorna vazio. Ordem de
-- travas igual a da reserva (contador -> reserva), sem deadlock entre
-- liberar e retomar concorrentes.
create or replace function public.liberar_envio_diario(p_reserva_id uuid)
returns table (usuario text, dia date, contador integer)
language plpgsql security definer set search_path = public as $$
declare
  v_usuario text;
  v_dia date;
  v_contador integer;
begin
  select r.usuario, r.dia into v_usuario, v_dia
    from public.reservas_envio_diario r
   where r.id = p_reserva_id;
  if not found then
    return;
  end if;
  insert into public.contadores_diarios_envio (usuario, dia, enviados)
  values (v_usuario, v_dia, 0)
  on conflict on constraint contadores_diarios_envio_pkey do nothing;
  select c.enviados into v_contador
    from public.contadores_diarios_envio c
   where c.usuario = v_usuario and c.dia = v_dia
   for update;
  update public.reservas_envio_diario r
     set estado = 'liberada', liberado_em = now()
   where r.id = p_reserva_id and r.estado = 'reservada'
  returning r.usuario, r.dia into v_usuario, v_dia;
  if not found then
    return;
  end if;
  update public.contadores_diarios_envio c
     set enviados = greatest(0, c.enviados - 1), atualizado_em = now()
   where c.usuario = v_usuario and c.dia = v_dia
  returning c.enviados into v_contador;
  return query select v_usuario, v_dia, coalesce(v_contador, 0);
end $$;

create or replace function public.consultar_contadores_diarios(p_dia date)
returns table (usuario text, enviados integer)
language sql security definer set search_path = public as $$
  -- enviados null = ainda sem linha no banco (legado vale p/ semeadura);
  -- numero (inclusive 0) = banco e a fonte definitiva.
  select u.usuario, c.enviados
    from (values ('lucas-barbara'), ('patricia'), ('mariana'), ('rafael'), ('lucas-teste')) as u(usuario)
    left join public.contadores_diarios_envio c
      on c.usuario = u.usuario and c.dia = p_dia;
$$;

-- Semeadura do contador comercial existente: SOMENTE na criacao da
-- linha (insert-only, teto 400). Valor legado/desatualizado nunca
-- sobrescreve contagem valida ja existente no banco.
create or replace function public.semear_contador_diario(
  p_usuario text, p_dia date, p_enviados integer)
returns table (contador integer)
language plpgsql security definer set search_path = public as $$
declare
  v_contador integer;
begin
  perform public.validar_contador_diario(p_usuario, p_dia, 400);
  insert into public.contadores_diarios_envio (usuario, dia, enviados)
  values (p_usuario, p_dia, least(400, greatest(0, coalesce(p_enviados, 0))))
  on conflict (usuario, dia) do nothing;
  select c.enviados into v_contador
    from public.contadores_diarios_envio c
   where c.usuario = p_usuario and c.dia = p_dia;
  return query select coalesce(v_contador, 0);
end $$;

revoke all on function public.validar_contador_diario(text, date, integer) from public, anon, authenticated;
revoke all on function public.reservar_envio_diario(text, date, integer, uuid, integer) from public, anon, authenticated;
revoke all on function public.liberar_envio_diario(uuid) from public, anon, authenticated;
revoke all on function public.consultar_contadores_diarios(date) from public, anon, authenticated;
revoke all on function public.semear_contador_diario(text, date, integer) from public, anon, authenticated;
grant execute on function public.reservar_envio_diario(text, date, integer, uuid, integer) to service_role;
grant execute on function public.liberar_envio_diario(uuid) to service_role;
grant execute on function public.consultar_contadores_diarios(date) to service_role;
grant execute on function public.semear_contador_diario(text, date, integer) to service_role;
