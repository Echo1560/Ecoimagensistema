#!/bin/sh
# Copia el frontend compilado a /www y escribe la URL y la anon key de esta
# instalación (el paquete se compila con marcadores; ver preparar-paquete.mjs).
set -eu
[ -f /frontend/index.html ] || { echo "Falta deploy/local/frontend (ejecute: node deploy/local/preparar-paquete.mjs)" >&2; exit 1; }
rm -rf /www/*
cp -r /frontend/. /www/
# `|` como separador: la URL lleva `/`. La anon key y la URL solo tienen caracteres seguros.
find /www -type f \( -name '*.js' -o -name '*.html' \) -exec \
  sed -i "s|https://eco-origen.placeholder|${ECO_ORIGEN}|g; s|ECO_ANON_KEY_PLACEHOLDER|${ANON_KEY}|g" {} +
echo "[frontend] Publicado para ${ECO_ORIGEN}"
