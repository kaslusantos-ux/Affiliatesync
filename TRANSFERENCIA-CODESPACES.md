# Transferencia Codespaces - plano B (16/12/2026)

## Ja commitado, pushado e publicado (main = ec68ec4)
- bc7d77c Contas: botoes de gerar e copiar convite por pessoa (/contas).
- 7670c09 Shopee: buscar link curto direto por itemId e shopId.
- ec68ec4 Shopee: resolver link curto seguindo redirecionamentos (UA desktop).
- Deploy Render success; /contas e link br.shp.ee/ighDaVZC provados em producao.
- Nada foi enviado ao grupo oficial.

## Somente local neste Codespace (NAO commitado/pushado)
- shopee-conta.js (novo, 93 linhas): criptografia AES-256-GCM, armazenamento Supabase/arquivo local, status/salvar/remover/resolver credenciais por login, fallback ambiente so para lucas-barbara, bloqueio 403 para operador sem Shopee.
- supabase-contas-shopee.sql (novo): tabela contas_shopee, RLS ligado, revoke anon/authenticated, grant service_role.
- .gitignore (modificado): ignora contas-shopee.local.json.
- Este arquivo TRANSFERENCIA-CODESPACES.md.

## Falta para concluir Contas-2 Shopee por conta
1. shopeeApi.js aceitar credenciais por chamada e testar busca + link curto.
2. server.js: tela /minha-shopee, status/conectar/remover da propria conta, rotear buscar/lojas/encurtar/teste pela conta logada.
3. Frontend minimo sem mudar layout aprovado; guia affiliate.shopee.com.br > Open API.
4. Testes isolamento/bloqueio/segredo/criptografia/erro/substituir/remover/fallback/responsivo.
5. Antes de publicar: executar SQL no Supabase e criar SHOPEE_CREDENCIAIS_CHAVE no Render (valor nunca no Git/chat).

## Para a Barbara continuar sem perder nada
- Lucas precisa aprovar separadamente commit/push destes arquivos locais para uma branch (ex.: contas2-shopee-por-conta); sem isso, eles existem so neste Codespace.
- Barbara entra como colaboradora com a conta GitHub real dela e abre Codespace proprio na branch; nao usar senha/codigo dela por terceiros, nao criar conta duplicada.
- O Codespace dela NAO tera .env/segredos automaticamente: configurar variaveis localmente/Codespaces secrets conforme necessario, sem colar segredos no Git. Nomes usados pelo projeto incluem PANEL_PASSWORD, SESSION_SECRET, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SHOPEE_APP_ID, SHOPEE_APP_SECRET e a futura SHOPEE_CREDENCIAIS_CHAVE.
- Maquina atual: 2 CPUs, 7,8 GiB RAM. Uso informado: 90% (US$ 9,75 de US$ 10,80), orcamento US$ 0, renova 2027-01-01.

## Atualizacao 16/12/2026 - Shopee por conta construida na branch
- Branch contas2-shopee-por-conta com tela /minha-shopee, rotas status/conectar/remover, teste busca+link curto ao salvar, roteamento buscar/lojas/encurtar pela conta, bloqueio 403 sem fallback para operadores e fallback ambiente so lucas-barbara.
- Testes locais: shopee-conta-teste.js OK; integracao Mariana sem Shopee: status nao conectado, buscar/lojas/encurtar bloqueados, credencial errada com erro claro.
- NAO publicar na main/Render sem nova aprovacao do Lucas.
- Antes de publicar: 1) no Supabase, abrir SQL Editor e executar integralmente supabase-contas-shopee.sql; 2) no Render, em Environment, criar SHOPEE_CREDENCIAIS_CHAVE com valor forte gerado fora do Git/chat e salvar; 3) so entao merge/deploy aprovado e cada pessoa cola o proprio App ID/Secret em /minha-shopee.
- Secundario PWA: verificar manifest, favicon/apple-touch-icon, tamanhos/maskable e nome para atalho no tablet sair com logo oficial; incluir no proximo publish aprovado.
