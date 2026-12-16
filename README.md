# Affiliatesync

AffiliateSync é um protótipo demonstrativo do painel
Descontinhos da Babi para centralizar ofertas, cupons, links, templates,
lotes, contatos, estatísticas e configurações.

## Requisitos

- Node.js já instalado.
- Dependências locais já presentes no projeto.
- Navegador moderno.

## Execução local

```sh
node server.js
```

Por padrão, o servidor usa `localhost:3000`. Para escolher outra porta:

```sh
PORT=3100 node server.js
```

## Modos demonstrativos

Esta versão opera com:

- `MARKETPLACE_MODE=mock`
- `CHANNEL_MODE=mock`
- `AUTH_MODE=mock`
- `BILLING_MODE=mock`

## Funcionalidades

- Painel, ofertas, garimpo, lotes, contatos e cupons.
- Templates, webhooks simulados, estatísticas e links.
- White-label com a marca Descontinhos da Babi.
- Organização demonstrativa liderada por Lucas.
- Troca simulada de usuário, equipe e permissões locais.
- Sessões simuladas e restauração da identidade padrão.

## Dados demonstrativos

Use somente dados fictícios com domínio `example.invalid`. A marca usa
as cores `#7C3AED`, `#0EA5E9` e `#10B981`. A logo personalizada é
processada apenas no navegador e os dados são persistidos no localStorage.

## Limitações

- Não há autenticação real.
- Não há cobrança real.
- Não há OAuth ou API real conectada.
- Não há envio real de mensagens.
- Os dados locais podem ser alterados pelo usuário do navegador.
- Não existe proteção efetiva contra adulteração no frontend.

## Próximos passos para produção

Produção requer backend, banco de dados, autenticação real, validação
de permissões no servidor, OAuth, cobrança, armazenamento seguro de
sessões e revisão de privacidade e conformidade.
