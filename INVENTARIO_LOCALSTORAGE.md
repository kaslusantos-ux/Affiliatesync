# Inventário do localStorage

O inventário abaixo é baseado no código; nenhum dado real do navegador foi lido.

| Chave | Módulo | Formato | Cenário demonstrativo | Risco de crescimento | Limite recomendado |
|---|---|---|---|---|---|
| affiliatesync_links_data | Links | JSON | Pequeno | Médio | 5 MB |
| affiliatesync_links_state | Links | JSON | Pequeno | Baixo | 1 MB |
| affiliatesync_settings | Configurações | JSON | Pequeno | Baixo | 1 MB |
| affiliatesync_mining_results | Garimpo | Array JSON | Médio | Alto | 10 MB |
| affiliatesync_mining_runs | Garimpo | Array JSON | Médio | Alto | 10 MB |
| affiliatesync_mining_queue | Garimpo | Array JSON | Pequeno | Médio | 5 MB |
| affiliatesync_batches_* | Lotes | JSON | Médio | Alto | 10 MB |
| affiliatesync_contacts_* | Contatos | JSON | Médio | Alto | 10 MB |
| affiliatesync_consent_templates | Consentimentos | Array JSON | Pequeno | Baixo | 1 MB |
| affiliatesync_whatsapp_templates | Templates | JSON | Médio | Médio | 5 MB |
| affiliatesync_webhook_* | Webhooks | JSON | Médio | Alto | 10 MB |
| affiliatesync_tenant_profile | White-label | JSON | Pequeno; pode conter data URL | Alto por logo | 2 MB |
| affiliatesync_organization | Organização | JSON | Pequeno | Baixo | 1 MB |
| affiliatesync_subscription | Assinatura | JSON | Pequeno | Baixo | 1 MB |
| affiliatesync_members | Membros | Array JSON | Pequeno | Médio | 2 MB |
| affiliatesync_invitations | Convites | Array JSON | Pequeno | Médio | 2 MB |
| affiliatesync_sessions | Sessões | Array JSON | Pequeno | Médio | 5 MB |
| affiliatesync_security_events | Segurança | Array JSON | Médio | Alto | 5 MB |
| affiliatesync_onboarding_state | Onboarding | JSON | Pequeno | Baixo | 1 MB |
| affiliatesync_access_state | Perfil ativo | JSON | Pequeno | Baixo | 1 MB |
| affiliatesync_coupons_* | Cupons | JSON | Médio | Médio | 5 MB |

Data URLs de logotipo têm maior risco de crescimento e não são incluídas no pacote.
