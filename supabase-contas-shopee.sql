-- Contas-2 Shopee por conta: executar no Supabase antes de publicar.
-- Credenciais ficam criptografadas pela aplicacao; a chave fica so no Render.
create table if not exists public.contas_shopee (
  login text primary key,
  app_id_criptografado text not null,
  secret_criptografado text not null,
  atualizado_em timestamptz not null default now()
);
alter table public.contas_shopee enable row level security;
revoke all on public.contas_shopee from anon, authenticated;
grant select, insert, update, delete on public.contas_shopee to service_role;
