-- OS-001D CTO-02 (local, NAO aplicado): evidencia vinculada de
-- titularidade ML no registro duravel. Aplicar em homologacao (e so
-- depois, pelos gates, em producao) ANTES de publicar o codigo CTO-02;
-- sem as colunas, o registro relido fica sem_comprovacao e bloqueia
-- (fail-closed, sem prova circular).
-- Registros legados sem evidencia sao preservados para auditoria e
-- marcados sem_comprovacao: nenhum backfill fabrica prova; a
-- reconfirmacao (createLink com origem declarada ou redirect
-- regenerado que confere) completa a evidencia do mesmo registro.
alter table public.links_afiliado_registro add column if not exists etiqueta text;
alter table public.links_afiliado_registro add column if not exists evidencia_titularidade jsonb;
alter table public.links_afiliado_registro add column if not exists comprovacao text;
update public.links_afiliado_registro
   set comprovacao = 'sem_comprovacao'
 where marketplace = 'mercadolivre'
   and evidencia_titularidade is null
   and comprovacao is null;
