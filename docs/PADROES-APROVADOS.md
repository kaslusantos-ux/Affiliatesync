# Padrões aprovados — AffiliateSync

Registrado a pedido do Lucas em 18/12/2026. Toda melhoria futura deve respeitar estes padrões e passar nos testes de regressão do CI (`node --test testes/`) antes de merge e deploy. Não mudar comportamento aprovado sem nova aprovação.

## Layout por aparelho (isolado)

- Mobile, tablet e notebook têm layout próprio e isolado: `public/css/celular.css`, `public/css/tablet.css` e `public/css/notebook.css`, carregados por último.
- Regra de um aparelho não pode quebrar os outros. Ajuste de fonte, quebra ou largura deve ser mínimo e só no aparelho afetado.
- Nome lateral sempre completo: **Descontinhos da Babi**, sem corte em nenhum aparelho.
- Botões arredondados, nas posições aprovadas, com espaçamento uniforme.
- Garimpo: botão **Buscar pela loja** logo abaixo do **Buscar pelo link**, mesmo tamanho; campo **Nome da loja** alinhado com os botões.

## Caixinha padrão (modal próprio)

- Todas as notificações, avisos, erros e confirmações usam a caixinha própria dark roxo/azul (`avisoCaixinha` / `confirmarCaixinha`).
- Proibido `alert`, `confirm` e `prompt` do navegador na interface (teste `testes/sem-alert-nativo.test.js`).
- Mensagens claras em português, sem texto técnico, sem código de erro cru para o usuário.

## Comportamentos aprovados (não regredir)

- Preview clicável com um link e urgência.
- Fila no servidor, por usuário; item enviado some sem refresh.
- Misturar ofertas continua funcionando como aprovado.
- Busca por link no Garimpo cria fila.
- Destino de envio sempre explícito, nunca presumido.

## Deploy

- **Sem deploy com lote ativo.** Confirmar lote livre antes de merge/deploy (PR marcado `[AGUARDA LOTE]` enquanto houver lote).
- Só merge com CI verde; depois conferir o deploy no Render e fazer prova visual (ex.: cupons sem cupom na caixinha e tela do Garimpo).
- Prova de teste registrada no PR: testes, merge, Render e prova visual.

## Garimpo — botão da loja (travado 19/12/2026, print tablet do Lucas)

- Tablet e notebook (arquivos isolados `tablet.css`/`notebook.css`): **Buscar pela loja** logo abaixo do **Buscar pelo link**, alinhado à direita sob ele, mesma largura (196px), altura (56px) e fonte (16px); nunca faixa de largura total.
- Campo **Nome da loja** à esquerda, na mesma linha do botão da loja; campos do link e da loja uniformes (56px).
- Celular (≤640px, `celular.css`) preservado: botões empilhados em largura total.
- Nome **Descontinhos da Babi** completo preservado. Teste: `testes/garimpo-botao-loja.test.js`.
