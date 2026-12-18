# Etapa: fila no servidor por usuario + remocao pos-envio confirmado

Data: 2026-12-18. Branch: `feat/fila-por-usuario` (PR #12).

## O que muda

- Fila de ofertas aprovadas passa a viver no servidor separada por conta:
  `GET/PUT /api/whatsapp-auto/fila` (sessao obrigatoria; o dono e sempre a
  conta logada, nunca um parametro do cliente). Mesma conta em
  celular/tablet/computador le a mesma fila; outra conta nao le nem apaga.
- Persistencia em `public.fila_aprovadas` no Supabase
  (`supabase/migrations/20261218_fila_por_usuario.sql`, aditiva e
  idempotente, RLS ligado sem policy publica, so `service_role`).
  Sem a migracao, o servidor usa memoria do processo e nada quebra.
- Oferta com envio automatico confirmado (`enviada`) sai da fila e das
  selecionadas no servidor e na tela, e fica registrada no historico
  (`historico_eventos` com `usuario`) e nos links enviados do garimpo.
- Pendente, erro, duvidosa, pulada e nao ticada permanecem na fila.
- Item de `lote_itens` ganha dono (`oferta._usuario` e coluna `usuario`
  tolerante a banco antigo); item pendente de outro usuario nao e
  reivindicado por outra conta.
- Layout aprovado nao muda: nenhum CSS/HTML visual foi alterado, so um
  `<script>` novo (`public/js/fila-usuario.js`) e ligacoes de dados.

## Ordem segura de entrada

1. Confirmar que nao ha lote ativo (`/api/whatsapp-auto/status`:
   `processando: false`, agendamento inativo) e que o destino nao sera
   usado durante a janela.
2. Rodar a migracao no SQL Editor do Supabase (pode rodar 2x).
3. CI verde no PR, merge na `main` e deploy no Render fora de lote ativo.
4. Prova somente em `AffiliateSync_TESTE` com poucas ofertas novas:
   antes (fila/selecionadas), enviar, depois (enviadas fora da fila,
   pendente/erro/duvidosa/nao ticada dentro, historico com usuario).
5. Restaurar destino/configuracao anterior sem enviar nada oficial.

## Rollback

- Codigo: reverter o merge (a fila local do aparelho continua existindo).
- Banco: comandos comentados no fim da migracao
  (`drop table fila_aprovadas`, remover colunas `usuario`).

## Limites desta etapa

- Envio automatico continua restrito a admin e ao destino configurado;
  operadores ganham fila propria sincronizada, mas nao um destino proprio.
- Configuracao do WhatsApp (grupo, intervalo, limite diario) continua
  global de proposito: e a mesma conexao/numero para todos.
