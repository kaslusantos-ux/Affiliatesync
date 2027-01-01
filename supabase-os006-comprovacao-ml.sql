-- OS-006 V3 (parecer Claude): migracao idempotente da comprovacao
-- operacional ML. Aplicar em homologacao ANTES de publicar o codigo
-- (e em producao somente pelos gates CTO/Claude + CEO). Sem as
-- colunas, o codigo cai em schemaFallback: evidencia nao persiste,
-- registro relido fica sem_comprovacao e bloqueia (fail-closed).
-- Nenhum backfill fabrica prova: legado sem evidencia/hash continua
-- sem_comprovacao ate recomprovar no garimpo/busca pelo link.
alter table public.links_afiliado_registro
  add column if not exists etiqueta text;
alter table public.links_afiliado_registro
  add column if not exists evidencia_titularidade jsonb;
alter table public.links_afiliado_registro
  add column if not exists comprovacao text;
alter table public.links_afiliado_registro
  add column if not exists catalogo_id text;
-- Listagem da comprovacao por conta (comprovacaoOperacionalMl):
-- usuario + marketplace ordenado por gerado_em desc, limite 50.
create index if not exists links_afiliado_registro_usuario_mkt_gerado_idx
  on public.links_afiliado_registro (usuario, marketplace, gerado_em desc);
update public.links_afiliado_registro
   set comprovacao = 'sem_comprovacao'
 where marketplace = 'mercadolivre'
   and evidencia_titularidade is null
   and comprovacao is null;
-- Verificacao (somente leitura, rodar apos aplicar):
-- select column_name from information_schema.columns
--  where table_schema='public'
--    and table_name='links_afiliado_registro'
--    and column_name in ('etiqueta','evidencia_titularidade',
--                        'comprovacao','catalogo_id');
-- select comprovacao, count(*) from public.links_afiliado_registro
--  where marketplace='mercadolivre' group by comprovacao;
