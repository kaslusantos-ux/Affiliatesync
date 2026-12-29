# OS-002 Missão 3 — Operação Família (homologação)
- Um lote executando por usuário: índice parcial único + token executor.
- Pausa/cancelamento durante envio preserva resultado; confirmado/incerto não reenvia.
- Lease renovado; executor antigo sem token não sobrescreve.
- Identidade da oferta sobrescrita pelo dono autenticado; aprovação durável validada e snapshot armazenado.
- Sem WhatsApp: reconexão controlada (cooldown, sem loop), lote não consumido, aviso e tolerância 10 min.
- lucas-teste: somente HOMOLOGACAO=1, operador, QR controlado, transporte real desativado em homologação.
- Backup semanal inclui agendamentos_lote.
Produção/main/principal intocados; promoção exige Claude+CTO+CEO.
