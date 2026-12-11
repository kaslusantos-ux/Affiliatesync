# Implementação White-Label

## 1. Resumo

O sistema foi ampliado com onboarding, perfil de marca, organização, plano demonstrativo, membros, convites, sessões, monitor de acessos e eventos de segurança. A implementação usa localStorage e não cria autenticação, cobrança ou integração real.

## 2. Estruturas criadas

- `affiliatesync_tenant_profile`
- `affiliatesync_organization`
- `affiliatesync_subscription`
- `affiliatesync_members`
- `affiliatesync_invitations`
- `affiliatesync_sessions`
- `affiliatesync_security_events`
- `affiliatesync_onboarding_state`
- `affiliatesync_access_state`

## 3. Onboarding

Foi criado onboarding de seis etapas com persistência da etapa e rascunho. Há retomada após recarregar, validação, opção de salvar para continuar e configuração padrão demonstrativa.

## 4. Marca

O cenário padrão é:

- Página: BaptistiniGarage
- Operador: Rafael
- Segmento: Automotivo
- Assinatura: BaptistiniGarage
- Cores: `#2563EB`, `#0EA5E9`, `#F97316`

A marca foi aplicada na sidebar, título da página, variáveis controladas, configurações, templates novos, previews e novos conteúdos de lote.

## 5. Planos

O plano Profissional demonstrativo possui 3 assentos, 1 marca e 2 sessões por usuário. O estado é `trial`, exibido como “Período de avaliação”. Nenhum preço ou cobrança foi criado.

## 6. Equipe

Foram implementados proprietário, administrador, operador, analista e revisor, com permissões demonstrativas e proteção do proprietário único.

## 7. Convites

Convites usam `@example.invalid`, não enviam e-mail e não reservam assento. A aceitação consome o assento ativo.

## 8. Sessões

Sessões simuladas possuem dispositivo, navegador, plataforma e expiração. A terceira sessão ativa por usuário é marcada como nova autenticação necessária em vez de revogar a sessão atual.

## 9. Permissões

As permissões são validadas apenas no navegador. O aplicativo informa que a proteção comercial real exige backend, banco de dados e validação de servidor.

## 10. Monitor de acessos

Existe monitor demonstrativo com níveis Normal, Atenção e Risco elevado. Os eventos são apenas simulados e não afirmam fraude.

## 11. Segurança

- Nenhuma senha é armazenada.
- Nenhum token é armazenado.
- Nenhum IP é armazenado.
- Nenhum dado bancário é armazenado.
- Nenhuma API foi conectada.
- Nenhuma mensagem foi enviada.

## 12. Testes

36 testes isolados em JSDOM passaram. Foram cobridos onboarding, configurações, plano, convites, assentos, membros, sessões, marca, segurança e registros legados.

## 13. Limitações locais

Os dados são apenas locais e podem ser alterados pelo navegador. Não existe proteção contra adulteração no frontend.

## 14. Pendências para produção

Autenticação real, backend, banco de dados, validação comercial no servidor, OAuth, cobrança e armazenamento seguro de sessões exigem implementação posterior.

## 15. Auditoria complementar recomendada

Recomenda-se teste visual interativo nos cinco breakpoints exigidos e homologação manual dos fluxos de onboarding, equipe e marca.
