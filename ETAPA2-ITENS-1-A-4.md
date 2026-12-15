# Etapa 2 - itens 1 a 4 (aguardando aprovacao do Lucas)

Despertador pausado. Envio real bloqueado. Nenhum numero conectado.
Layout aprovado e tablet intocados. Nada na main, nada de deploy.

## 1. Estado do lote no Supabase

- Tabelas novas em supabase/schema.sql: lote_estado (config e
  agendamento: ativo, horarios ate 2x/dia, fuso America/Sao_Paulo,
  proximo/ultimo lote), lote_itens (pendente, enviando, enviada,
  duvidosa, erro, simulada) e lote_contador_diario, com funcao
  incrementar_contador_diario atomica.
- loteEstado.js: repositorio Supabase via REST com service_role e
  processarLote. Item e reivindicado (pendente -> enviando, PATCH
  condicional) ANTES do envio e o contador diario incrementa na
  reivindicacao. Na inicializacao, enviando vira duvidosa e nunca
  e reenviado automaticamente.
- whatsappAuto.js usa esse processador; sem as variaveis do Supabase
  cai para o estado local (config.json/log.json), so para dev.
- Prova: node testes/etapa2-lote-reinicio.test.js
  antes do reinicio: oferta-1=enviada oferta-2=enviando
  oferta-3=pendente, contador=2. Depois: oferta-1 pulada (enviada),
  oferta-2 pulada (duvidosa), oferta-3 enviada, contador=3.
  Enviados uma unica vez cada: nada reenviado apos o reinicio.
- Falta o Lucas rodar o schema atualizado no SQL Editor do Supabase
  para as tabelas novas existirem no banco real.

## 2. Sessao do WhatsApp no Render gratuito (explicacao, nada construido)

- Hoje a sessao Baileys fica em .whatsapp-auto/session no disco.
  No Render gratuito o disco e efemero: dorme apos 15 min sem uso,
  e o sistema de arquivos e perdido em spin-down, restart e deploy.
  Disco persistente so em servico pago. Ou seja: sessao no disco
  gratuito significa QR novo a cada volta. Fonte: render.com/docs/free
- Forma segura possivel no gratuito, para aprovacao antes de construir:
  guardar as credenciais da sessao CRIPTOGRAFADAS (AES-256-GCM) numa
  tabela privada do Supabase (RLS ligado, sem policy para anon, so
  service_role), com a chave de criptografia apenas como variavel de
  ambiente no Render (WHATSAPP_SESSION_KEY). Nunca no Git, nunca no
  chat, nunca em texto puro no banco. Na subida, o servidor descriptografa
  em memoria/disco temporario e restaura; a cada creds.update, regrava
  criptografado. Auth state customizado do Baileys (creds + chaves
  Signal serializadas com BufferJSON).
- Riscos que o Lucas precisa aceitar: quem tiver a chave do Render +
  acesso ao banco consegue a sessao; uma unica instancia por vez (duas
  instancias com a mesma sessao derrubam uma a outra); o WhatsApp pode
  invalidar a sessao mesmo assim (logout no aparelho, celular offline
  por muito tempo), e ai o QR volta a ser necessario.
- Alternativa mais simples e segura: servico pago do Render com disco
  persistente montado, sessao gravada nele. Custo mensal, sem cripto.
- Conclusao: existe forma razoavelmente segura no gratuito (cripto +
  Supabase + chave so no Render), mas NAO foi construida. Aguardando
  o Lucas escolher: cripto no gratuito ou disco pago.

## 3. Branch separada

- Branch feat/etapa2-estado-lote-supabase criada a partir da main.
- As 13 alteracoes locais foram commitadas nela (18466ea, 13 arquivos)
  e a branch foi publicada no GitHub. A main nao foi tocada:
  origin/main continua em 829c3aa.
- render.yaml declara branch: main, ou seja, o Render publica a main.
  A conferencia no painel do Render nao foi possivel: o login
  informado foi recusado (Incorrect email or password). Falta o Lucas
  confirmar no painel ou fornecer acesso valido para conferir.

## 4. Variaveis, .gitignore e grant

- render.yaml: SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY declaradas
  com sync: false (valor so no painel do Render, nunca no Git) e
  WHATSAPP_AUTO_REAL_LIBERADO=0 (envio real bloqueado).
- .gitignore confirmado: linha 1 .env, linha 3 .whatsapp-auto/
  (git check-ignore confirma os dois).
- supabase/schema.sql: grant select, insert, update, delete para
  service_role em historico_eventos, lote_estado, lote_itens e
  lote_contador_diario, mais grant execute na funcao do contador.
  RLS ligado e sem policy para anon/authenticated.
- Varredura de segredos nas alteracoes: nenhum sb_secret,
  sb_publishable ou URL real do Supabase no codigo.

## Proximo passo

Parar aqui e aguardar aprovacao do Lucas item a item. Item 5
(escopo minimo da Fase 2) e o despertador so depois.
