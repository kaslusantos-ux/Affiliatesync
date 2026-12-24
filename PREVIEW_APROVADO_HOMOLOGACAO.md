# Preview aprovado — homologação (TRAVA)

Aprovado pelo Lucas em 23/12/2026 (mensagem das 21:03 BRT no grupo AffiliateSync_TESTE, bolsa R$ 45,90). Não alterar sem nova aprovação e novo teste só no grupo AffiliateSync_TESTE.

## Configuração travada

- Envio de oferta ML no WhatsApp: texto + linkPreview, sem foto como anexo.
- Preview gerado pelo fluxo de produção: getUrlInfo do Baileys sobre a página OG da homologação (ofertaPreview.montarUrlPreview), com fetchOpts user-agent facebookexternalhit/1.1 e uploadImage=sock.waUploadToServer.
- linkPreview: canonical-url = URL OG da homologação; matched-text = link meli.la; previewType = 0; title = Toque para abrir; description vazia; jpegThumbnail = hqThumbnail/jpegThumbnail do getUrlInfo; highQualityThumbnail completo (directPath, mediaKey, fileSha256, fileEncSha256, width, height).
- Resultado esperado: foto grande no topo, cartão clicável Toque para abrir, link meli.la, título, preço e urgência no texto.
- Proibido voltar ao upload manual sharp/thumbnail plano (foto pequena lateral) e proibido foto+legenda como anexo (clicar abre a foto).
- De/Por: De riscado (~De R$ X~) somente com precoAntigo real do Hub/card ML; Por normal (nunca Por apenas). Sem precoAntigo real, não inventar De.
- Comissão: Comissão: ver no Hub, sem percentual inventado.
- Sessão WhatsApp homologação isolada: homologacao-principal; restauração automática após deploy, sem QR.
- Testes somente no grupo AffiliateSync_TESTE. Nunca no grupo oficial sem instrução explícita.

## Trava automática

Teste: testes/previewAprovadoHomologacao.test.js — verifica os marcadores acima em whatsappAuto.js e mercadolivreApi.js. Se falhar, a configuração aprovada foi mexida.
