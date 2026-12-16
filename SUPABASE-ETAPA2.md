# Etapa 2 — Supabase gratuito: histórico que sobrevive a reinício

## Regra de segredo
- Credencial nunca em chat ou foto.
- O Lucas cadastra direto no painel do Supabase e no servidor (Codespaces/Render), sem mandar a chave para ninguém.
- A chave de serviço fica só no servidor: SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY.

## O que já está preparado sem segredo
- supabase/schema.sql: cria a tabela historico_eventos com RLS ligado e sem policy pública.
- supabaseHistorico.js: grava/lê o histórico pela API REST do Supabase, só pelo servidor.
- whatsappAuto.js: cada registro do histórico local também é espelhado no Supabase quando as variáveis existem; sem variáveis, segue só local e o envio real continua bloqueado.
- scripts/provar-supabase-historico.js: grava um marcador de prova e confere depois do reinício.
- /api/whatsapp-auto/status mostra apenas historicoSupabase.configurado true/false, sem segredo.

## Passo do Lucas (simples)
1. Criar conta/projeto gratuito no Supabase.
2. No projeto, abrir SQL Editor, colar o conteúdo de supabase/schema.sql e rodar uma vez.
3. Em Project Settings > API, copiar a URL do projeto e a chave service_role direto para as variáveis do servidor: SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY. Não colar em chat/foto.
4. Avisar apenas: pronto, cadastrei. Aí a prova roda: gravar marcador, reiniciar o servidor e conferir o mesmo marcador no Supabase.

## Desenho das etapas seguintes (não executar ainda)
- Retomada do lote sem reenviar: tabelas lote_execucoes e lote_itens com chave única por lote+oferta+grupo, status pendente/enviando/enviado/erro, heartbeat e retomada só dos pendentes.
- Lote que não rodou: registro esperado x executado, aviso no painel e botão manual para rodar na mão, com trava contra duplicar.
- Backup semanal para fora do Supabase: exportação agendada das tabelas em arquivo fora do Supabase, com conferência de tamanho/data e aviso se falhar.
- Despertador só na janela do lote: acordar o servidor gratuito só perto do horário do lote e desligar depois, para não gastar as 750 horas.

## Limites desta etapa
- Sem commit/push/Render sem aprovação do Lucas.
- Sem conectar número, sem enviar nada, sem mexer no layout aprovado nem no tablet.
- Envio real continua bloqueado.
