# Bloco A — base aprovada 20/12 em homologação (22/12/2026)

Homologação por blocos, produção intacta. Nada vai para produção sem aprovação
separada do Lucas. Bloco B só começa depois que o Lucas aprovar o Bloco A no
aparelho e a tag de fim de bloco aprovado for marcada.

## Base

- Commit base da UI: `666e7914a7cefdefc1b275d1a80f36353fadf65e`
- Tag: `ui-aprovada-20261220`
- UI inteira da base: `public/index.html`, `public/js/*` e os três CSS
  (`public/css/celular.css`, `public/css/tablet.css`, `public/css/notebook.css`)
  restaurados desse commit. O pacote antigo empilhado
  (`public/js/homologacao-pacote.js`) saiu; os itens dele voltam um a um nos
  Blocos B e C, cada um com aprovação.
- Única exceção, sem nenhum efeito visual: uma linha do `index.html` mantém a
  correção de destino do lote do PR #101, que já está em produção
  (`loteAcompanharPrimeiroEnvio(window.__gruposDestinoSelecionados||...)` em vez
  de passar a variável inexistente `destino`). Sem ela o CI reprova
  (`testes/urgente-ml-destino.test.js`, mesmo teste da main) e o envio de lote
  em homologação quebraria. Layout, CSS e JS são os da base; se o Lucas quiser
  a base byte a byte mesmo assim, é reverter essa linha e o teste juntos.

## Travas (CI: `node --test testes/`)

- `testes/bloco-a-base-aprovada.test.js`
  - Hash SHA-256 travado de `tablet.css` e `notebook.css` iguais aos da base.
    Mudar qualquer um dos dois exige aprovação do Lucas e atualização
    deliberada do hash no teste.
  - Escopo por ambiente: toda regra de topo de cada CSS fica dentro da faixa
    `@media` exclusiva do aparelho (celular até 640px; tablet 641–1180px ou
    1181–1366px com toque; notebook 1181px+ com mouse ou acima de 1366px) ou
    sob o seletor raiz `html[data-ambiente="<aparelho>"]`.
  - `index.html` carrega os três CSS e `ambientes.js`, tem as páginas
    Dashboard, Garimpo, Ofertas, Lotes e Gerador, mostra "Descontinhos da
    Babi" e não carrega mais o pacote antigo.

## Referência visual (antes/depois)

Capturas de referência da base aprovada, nas três larguras e cinco páginas:

| Largura | Aparelho | Páginas |
|---|---|---|
| 390px | celular | Dashboard, Garimpo, Ofertas, Lotes, Gerador |
| 820px | tablet | Dashboard, Garimpo, Ofertas, Lotes, Gerador |
| 1440px | notebook | Dashboard, Garimpo, Ofertas, Lotes, Gerador |

Sanidade em cada captura: sem rolagem horizontal, nada fora da tela,
"Descontinhos da Babi" sem corte, sem espaço vazio no fim da página e nenhuma
oferta duplicada. Em homologação não há credenciais de produção, então busca
real, card completo, cupom real e prévia do WhatsApp não se provam aqui —
só o layout da base.

## Fim do bloco

1. Lucas confere a homologação no aparelho (celular e tablet).
2. Aprovado, marca-se a tag de fim do Bloco A.
3. Só então o Bloco B (compartilhados) começa. Sem empilhar blocos ou páginas.
