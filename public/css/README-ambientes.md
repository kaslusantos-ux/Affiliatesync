# Ambientes separados - AffiliateSync (14/12/2026)

Regra de ouro: ajuste de um aparelho vai SOMENTE no arquivo dele.
Nunca escrever regra de aparelho solta no index.html.

| Aparelho | Arquivo | Faixa exclusiva |
|---|---|---|
| Celular | public/css/celular.css | ate 640px |
| Tablet (APROVADO/TRAVADO) | public/css/tablet.css | 641-1180px, ou 1181-1366px com toque |
| Notebook | public/css/notebook.css | 1181px+ com mouse, ou acima de 1366px |

- As faixas nao se sobrepoem: mexer num arquivo nao alcanca o outro aparelho.
- public/js/ambientes.js marca data-ambiente no html com as mesmas faixas.
- Os tres CSS sao carregados por ultimo no index.html, para travar cada faixa
  contra regras globais antigas (ex.: reserva de 386px da busca no tablet).
- Conferir sempre: node testes/ambientes.test.js
- Teste visual: /ambientes-teste.html (390x844, 820x1180, 1180x820, 1366x768).
