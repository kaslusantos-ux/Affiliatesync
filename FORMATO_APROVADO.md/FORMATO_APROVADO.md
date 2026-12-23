# Formato de oferta aprovado — 2026-12-23

Padrão aprovado por Lucas no screenshot do grupo AffiliateSync_TESTE em 2026-12-23. Tag: `formato-aprovado-20261223`. Não alterar sem nova aprovação de Lucas; qualquer mudança deve atualizar este documento e `testes/formato-aprovado-20261223.test.js` no mesmo PR.

## Mensagem (Shopee e Mercado Livre, todas as rotas)

Vale para lote, Gerador rápido, envio individual do Garimpo e manual. O formato é aplicado no servidor, como padrão, pelo formatador central (`ofertaFormato.js`).

```text
*Título do produto*

Por R$ 39,90

Cupom: CODIGO (somente quando houver cupom real; preservar)

https://link-original-da-oferta

_Esta oferta pode acabar a qualquer momento!_
```

Regras travadas:

- Só o título do produto em negrito: `*título*`. Nenhuma outra linha em negrito.
- Urgência em itálico, sem negrito: `_urgência_`.
- Blocos separados por linha em branco (texto espaçado).
- Preço como `Por R$ ...` (nunca `Por apenas`); `De R$ ...` somente quando houver preço anterior real.
- Link original visível e clicável no corpo, sem página intermediária no texto.
- Cupom e pagamento reais são preservados; cupom nunca é inventado.
- Sem marca/loja no texto (sem `Descontinhos da Babi`, sem `Loja Oficial: ...`).
- Sem aviso de publicidade no texto (sem `#publicidade`, sem `Link de afiliado`).
- Sem emoji no início do título.
- Mensagem editada à mão mantém cupom/pagamento e recebe o mesmo estilo; reformatar é idempotente.
- Texto comum sem link e sem preço não vira oferta.

## Preview do WhatsApp

- Texto com `linkPreview` (cartão de link), não foto com legenda; foto com legenda é só fallback quando o preview falha.
- Título do cartão: somente `Toque para abrir`.
- Descrição do cartão: vazia. Sem título do produto duplicado no cartão.
- O mesmo vale para `linkPreviewInfo` e para o Open Graph da página do token (`og:title` = `Toque para abrir`, `og:description` vazia, sem marca em `og:site_name`).

## Saúde e reversão

- `GET /saude` (e `/health`): `status`, `commit` e `formatoOfertaV2`, sem credenciais.
- Chave de reversão: definir `OFERTA_FORMATO_V2=off` no Render e reiniciar o serviço. Manter a variável disponível por 24h após deploy que toque o formato.

## Testes que travam o padrão

- `testes/formato-aprovado-20261223.test.js` — Shopee e ML no formatador central, rota lote (`mensagemPronta`), Gerador/preview (`gerarTextoOferta`), payload (`montarPayloadOferta`) e preview (`aplicarPreviewCompartilhado`) nas rotas lote, gerador-rapido, garimpo e manual.
- Complementares: `testes/preview-compartilhado.test.js`, `testes/ofertaFormatoEtapa1.test.js`, `testes/oferta-preview.test.js`, `testes/whatsapp-auto-mensagem.test.js`.

## Prova aprovada

- Grupo de teste: AffiliateSync_TESTE (nunca testar no grupo oficial).
- Última prova antes da aprovação: Shopee “Kit 10 Panos de Copa de Microfibra 35x55 toalha de Prato Luxo”, R$ 39,90, lote confirmado pelo painel em 2026-12-23 13:38 America/Sao_Paulo; Lucas aprovou o screenshot como perfeito.
