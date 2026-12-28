-- RO historico idempotente (2026-12-27): aplicar SOMENTE no Supabase
-- de HOMOLOGACAO. Idempotente, nao apaga dados.
alter table public.historico_eventos
  add column if not exists chave_idempotencia text;
create unique index if not exists historico_eventos_chave_uidx
  on public.historico_eventos (chave_idempotencia)
  where chave_idempotencia is not null;
