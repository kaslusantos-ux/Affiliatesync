# Persistência e segurança — AffiliateSync

## Hoje (ambiente atual)
- Sessão do WhatsApp automático, configuração, histórico de envios e contador diário ficam em arquivos no servidor (.whatsapp-auto/, fora do git). Sobrevivem a reinício do processo no mesmo disco.
- Fila/lotes aprovados e usuários cadastrados ficam no localStorage do aparelho. Isso NÃO é persistência de servidor e não sincroniza entre aparelhos.
- Rotas sensíveis (QR, conectar, enviar lote) exigem autenticação do painel; em produção sem PANEL_PASSWORD o servidor falha fechado (503).
- Antes de envio automático real: reconsulta de preço na Shopee; sem confirmação, oferta fica retida (preco_nao_confirmado). Registro 'enviando' antes de mandar; queda no meio vira 'duvidosa' e nunca reenvia sozinha. Fuso America/Sao_Paulo.

## Antes do Render/número real (exige nuvem/banco)
- Disco do Render pode ser efêmero: sessão, histórico, lotes e contador precisam de banco (Supabase) e/ou disco persistente pago. Sem isso, reinício/deploy pode apagar sessão e histórico.
- Login individual por usuário (hoje senha única do painel + cadastro local no aparelho).
- Backup e retenção do histórico para a medição de 30 dias.
