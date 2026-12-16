# Despertador do lote (branch separada, sem deploy)

- Acorda 5 minutos antes de cada horario do agendamento e mantem acordado so durante a janela do envio; fora dela nao ha ping, para nao gastar as 750 horas do Render gratuito.
- Para acordar um Render dormindo, um cron externo gratuito deve chamar GET /health nos horarios menos 5 minutos (ex.: lote 09:00 e 15:00, chamar 08:55 e 14:55 America/Sao_Paulo) e a cada poucos minutos so ate o lote terminar. Nada de ping o dia todo.
- Retomada sem reenviar: itens enviada/enviando/duvidosa nunca reenviam (estado no Supabase, item 1).
- Lote que nao rodou (mais de 30 min de atraso): registro lote_nao_rodou no historico, aviso no status do painel (despertador.aviso) e botao manual (despertador.botaoManual -> POST /api/whatsapp-auto/rodar-manual), sem mudar layout/tablet.
- Backup semanal fora do Supabase: GET /api/backup/semanal exporta as 5 tabelas em JSON baixavel e grava em backups/; a sessao do WhatsApp nunca sai no backup (so pacote_presente).
- Envio real segue bloqueado nesta etapa; o tick roda em simulacao.
