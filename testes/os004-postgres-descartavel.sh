#!/usr/bin/env bash
# OS-004: valida atomicidade/idempotencia do SQL em PostgreSQL descartavel
# e isolado (cluster temporario, socket local, apagado ao fim).
# Uso: bash testes/os004-postgres-descartavel.sh [dir-bin-postgres]
set -euo pipefail
cd "$(dirname "$0")/.."
PGBIN="${1:-$(dirname "$(command -v initdb || ls /usr/lib/postgresql/*/bin/initdb 2>/dev/null | tail -1)")}"
[ -x "$PGBIN/initdb" ] || { echo "initdb nao encontrado"; exit 2; }
"$PGBIN/postgres" --version
TMP="$(mktemp -d /tmp/os004-pg.XXXXXX)"
PORT=$(( (RANDOM % 20000) + 20000 ))
cleanup() {
  run_pg "$PGBIN/pg_ctl -D $TMP/data -m immediate stop" >/dev/null 2>&1 || true
  rm -rf "$TMP"
}
# PostgreSQL recusa rodar como root: usa nobody nesse caso.
if [ "$(id -u)" = "0" ]; then
  chown nobody:nogroup "$TMP" 2>/dev/null || chown nobody "$TMP"
  run_pg() { su -s /bin/bash nobody -c "$1"; }
else
  run_pg() { bash -c "$1"; }
fi
trap cleanup EXIT
run_pg "$PGBIN/initdb -D $TMP/data -A trust -U postgres" >/dev/null
run_pg "$PGBIN/pg_ctl -D $TMP/data -o '-k $TMP -p $PORT -c listen_addresses= ' -l $TMP/log -w start" >/dev/null
PSQL="$PGBIN/psql -h $TMP -p $PORT -U postgres -d postgres -v ON_ERROR_STOP=1 -qAt"
# Papeis equivalentes aos do Supabase (o SQL concede/revoga sobre eles).
$PSQL -c "create role anon; create role authenticated; create role service_role bypassrls;"
# Aplica o SQL versionado DUAS vezes (idempotencia de reaplicacao).
$PSQL -f supabase-os004-contadores.sql >/dev/null
$PSQL -f supabase-os004-contadores.sql >/dev/null
echo "PASS sql aplicado 2x (idempotente)"
DIA="$($PSQL -c "select (now() at time zone 'America/Sao_Paulo')::date")"
echo "dia Brasilia: $DIA"

# --- Assercoes funcionais (atomico/idempotente/retomada/semeadura) ---
$PSQL <<SQL
do \$\$
declare r record; id1 uuid := gen_random_uuid(); id2 uuid := gen_random_uuid();
begin
  -- semeadura atomica na 1a reserva: legado 80 -> 81, restantes ok
  select * into r from public.reservar_envio_diario('lucas-barbara', date '$DIA', 200, id1, 80);
  assert r.contador = 81 and not r.duplicada and not r.retomada, 'semeadura 80->81';
  -- mesmo id reservado: duplicada, sem contar de novo
  select * into r from public.reservar_envio_diario('lucas-barbara', date '$DIA', 200, id1, 300);
  assert r.contador = 81 and r.duplicada, 'duplicada nao conta';
  -- liberacao idempotente
  select * into r from public.liberar_envio_diario(id1);
  assert r.contador = 80, 'liberar 81->80';
  assert not exists (select 1 from public.liberar_envio_diario(id1)), 'liberar 2x vazio';
  -- legado desatualizado (300) nao sobrescreve contagem valida (80)
  select * into r from public.semear_contador_diario('lucas-barbara', date '$DIA', 300);
  assert r.contador = 80, 'semear stale nao infla';
  -- retomada manual da liberada: consome exatamente 1
  select * into r from public.reservar_envio_diario('lucas-barbara', date '$DIA', 200, id1, 300);
  assert r.contador = 81 and r.retomada, 'retomada 80->81';
  -- reserva de outro usuario rejeitada
  begin
    perform public.reservar_envio_diario('rafael', date '$DIA', 100, id1, 0);
    raise exception 'deveria rejeitar outro usuario';
  exception when others then
    if sqlerrm not like '%outro usuario%' then raise; end if;
  end;
  -- limite: sem gravar reserva; subir limite permite o mesmo id
  perform public.reservar_envio_diario('patricia', date '$DIA', 1, gen_random_uuid(), 0);
  assert not exists (select 1 from public.reservar_envio_diario('patricia', date '$DIA', 1, id2, 0)), 'limite cheio vazio';
  select * into r from public.reservar_envio_diario('patricia', date '$DIA', 400, id2, 0);
  assert r.contador = 2, 'subir limite permite';
  -- consultar: null sem linha, numero com linha
  assert (select enviados from public.consultar_contadores_diarios(date '$DIA') where usuario='mariana') is null, 'consultar null sem linha';
  assert (select enviados from public.consultar_contadores_diarios(date '$DIA') where usuario='patricia') = 2, 'consultar patricia=2';
  -- validacoes
  begin
    perform public.reservar_envio_diario('desconhecido', date '$DIA', 100, gen_random_uuid(), 0);
    raise exception 'deveria rejeitar usuario';
  exception when others then if sqlerrm not like '%nao aprovado%' then raise; end if; end;
  begin
    perform public.reservar_envio_diario('mariana', date '$DIA', 401, gen_random_uuid(), 0);
    raise exception 'deveria rejeitar limite 401';
  exception when others then if sqlerrm not like '%entre 1 e 400%' then raise; end if; end;
end \$\$;
SQL
echo "PASS assercoes funcionais (semeadura/duplicada/liberar/retomada/limite/validacao)"

# --- Permissoes: anon/authenticated sem acesso; service_role executa ---
if $PSQL -c "set role anon; select * from public.contadores_diarios_envio" >/dev/null 2>&1; then
  echo "FAIL anon leu tabela"; exit 1; fi
if $PSQL -c "set role authenticated; select * from public.reservar_envio_diario('mariana', date '$DIA', 100, gen_random_uuid(), 0)" >/dev/null 2>&1; then
  echo "FAIL authenticated executou RPC"; exit 1; fi
$PSQL -c "set role service_role; select contador from public.reservar_envio_diario('mariana', date '$DIA', 100, gen_random_uuid(), 0)" >/dev/null
echo "PASS permissoes (anon/authenticated negados, service_role ok)"

# --- Concorrencia real: 20+20 sessoes paralelas, limites 5 e 3 ---
# mariana ja tem 1 (service_role acima); usa rafael(5) e lucas-teste(3).
conc() { # usuario limite n arquivo
  for i in $(seq 1 "$3"); do
    $PSQL -c "select contador from public.reservar_envio_diario('$1', date '$DIA', $2, gen_random_uuid(), 0)" >> "$4" 2>/dev/null &
  done
}
: > "$TMP/rafael.out"; : > "$TMP/teste.out"
conc rafael 5 20 "$TMP/rafael.out"
conc lucas-teste 3 20 "$TMP/teste.out"
wait
n_r=$(grep -c . "$TMP/rafael.out"); n_t=$(grep -c . "$TMP/teste.out")
echo "concorrencia: rafael=$n_r/5 lucas-teste=$n_t/3"
[ "$n_r" = "5" ] && [ "$n_t" = "3" ] || { echo "FAIL concorrencia ultrapassou"; exit 1; }
echo "PASS concorrencia sem ultrapassar, isolados"

# --- Mesmo id em paralelo: conta 1x; liberar em paralelo: decrementa 1x ---
ID="$($PSQL -c "select gen_random_uuid()")"
$PSQL -c "select * from public.semear_contador_diario('mariana', date '$DIA', 0)" >/dev/null
antes="$($PSQL -c "select enviados from public.contadores_diarios_envio where usuario='mariana' and dia=date '$DIA'")"
for i in $(seq 1 10); do
  $PSQL -c "select contador from public.reservar_envio_diario('mariana', date '$DIA', 400, '$ID', 0)" >/dev/null 2>&1 &
done; wait
depois="$($PSQL -c "select enviados from public.contadores_diarios_envio where usuario='mariana' and dia=date '$DIA'")"
[ "$depois" = "$((antes + 1))" ] || { echo "FAIL mesmo id paralelo: $antes->$depois"; exit 1; }
for i in $(seq 1 10); do
  $PSQL -c "select contador from public.liberar_envio_diario('$ID')" >/dev/null 2>&1 &
done; wait
final="$($PSQL -c "select enviados from public.contadores_diarios_envio where usuario='mariana' and dia=date '$DIA'")"
[ "$final" = "$antes" ] || { echo "FAIL liberar paralelo: $depois->$final esperado $antes"; exit 1; }
echo "PASS mesmo id paralelo conta 1x; liberar paralelo decrementa 1x"

# --- Retomada concorrente da liberada: so uma reativa ---
for i in $(seq 1 10); do
  $PSQL -c "select contador from public.reservar_envio_diario('mariana', date '$DIA', 400, '$ID', 0)" >/dev/null 2>&1 &
done; wait
final="$($PSQL -c "select enviados from public.contadores_diarios_envio where usuario='mariana' and dia=date '$DIA'")"
[ "$final" = "$((antes + 1))" ] || { echo "FAIL retomada paralela: esperado $((antes+1)) obtido $final"; exit 1; }
echo "PASS retomada paralela reativa 1x"
echo "TODOS OS TESTES POSTGRES DESCARTAVEL PASSARAM"
