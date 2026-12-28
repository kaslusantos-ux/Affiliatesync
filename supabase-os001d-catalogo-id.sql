-- Homologacao apenas. Par item x catalogo no registro de titularidade.
alter table public.links_afiliado_registro add column if not exists catalogo_id text;
