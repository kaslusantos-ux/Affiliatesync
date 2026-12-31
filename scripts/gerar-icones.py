#!/usr/bin/env python3
"""Gera icones PWA/favicon a partir das logos oficiais.
Producao: logo oficial azul (public/logo-affiliatesync.png) sobre fundo
escuro da identidade (#0f172a).
Homologacao: logo propria laranja/amarela aprovada pelo CEO/CTO
(public/logo-affiliatesync-homologacao.png), SEM faixa TESTE; a
identificacao de teste fica no nome do atalho (AffiliateSync TESTE).
Uso: python3 scripts/gerar-icones.py
"""
from PIL import Image
import os

RAIZ = os.path.join(os.path.dirname(__file__), '..')
LOGO = os.path.join(RAIZ, 'public', 'logo-affiliatesync.png')
LOGO_HOMOLOGACAO = os.path.join(RAIZ, 'public', 'logo-affiliatesync-homologacao.png')
ICONES = os.path.join(RAIZ, 'public', 'icons')
FUNDO = (15, 23, 42, 255)      # #0f172a (background_color do manifesto)
FUNDO_HOMOLOGACAO = (27, 42, 97, 255)  # azul-marinho da logo de homologacao


def base(tamanho, escala, teste=False):
    logo = Image.open(LOGO_HOMOLOGACAO if teste else LOGO).convert('RGBA')
    img = Image.new('RGBA', (tamanho, tamanho),
                    FUNDO_HOMOLOGACAO if teste else FUNDO)
    lado = int(tamanho * escala)
    logo = logo.resize((lado, lado), Image.LANCZOS)
    img.alpha_composite(logo, ((tamanho - lado) // 2, (tamanho - lado) // 2))
    return img


def salvar(img, nome):
    caminho = os.path.join(ICONES, nome)
    img.save(caminho, 'PNG', optimize=True)
    print(nome, img.size, os.path.getsize(caminho), 'bytes')


os.makedirs(ICONES, exist_ok=True)
# Producao (logo oficial)
salvar(base(192, 0.92), 'icon-192.png')
salvar(base(512, 0.92), 'icon-512.png')
salvar(base(512, 0.72), 'icon-maskable-512.png')   # zona segura maskable
salvar(base(180, 0.92), 'apple-touch-icon.png')
salvar(base(32, 0.96), 'favicon-32.png')
salvar(base(16, 0.96), 'favicon-16.png')
# Homologacao (logo propria laranja/amarela, sem faixa; margens Android)
salvar(base(192, 0.92, teste=True), 'icon-homologacao-192.png')
salvar(base(512, 0.92, teste=True), 'icon-homologacao-512.png')
salvar(base(512, 0.72, teste=True), 'icon-homologacao-maskable-512.png')
salvar(base(180, 0.92, teste=True), 'apple-touch-icon-homologacao.png')
salvar(base(32, 0.96, teste=True), 'favicon-homologacao-32.png')
# favicon.ico multi-tamanho (producao)
ico = base(64, 0.96)
ico.save(os.path.join(RAIZ, 'public', 'favicon.ico'),
         sizes=[(16, 16), (32, 32), (48, 48)])
print('favicon.ico', os.path.getsize(os.path.join(RAIZ, 'public', 'favicon.ico')), 'bytes')
