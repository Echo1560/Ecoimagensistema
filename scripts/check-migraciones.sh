#!/usr/bin/env bash
# Falla si el PR agrega una migración con marca de tiempo anterior o igual a la última de la rama base.
# Supabase rechaza en `db push` (deploy) las migraciones más viejas que la última aplicada en la nube.
# Uso: BASE_REF=main bash scripts/check-migraciones.sh   (requiere origin/$BASE_REF; ver docs/despliegue.md)
set -euo pipefail

base="origin/${BASE_REF:-main}"
dir="supabase/migrations"

ultima="$(git ls-tree --name-only "$base" "$dir/" | sed 's#.*/##' | grep -E '^[0-9]{14}_.*\.sql$' | sort | tail -n 1 || true)"
if [ -z "$ultima" ]; then
  echo "La rama base no tiene migraciones; nada que comparar."
  exit 0
fi
ultima_ts="${ultima%%_*}"
echo "Última migración en ${base#origin/}: $ultima"

fallo=0
while IFS= read -r archivo; do
  [ -z "$archivo" ] && continue
  nombre="${archivo##*/}"
  if ! [[ "$nombre" =~ ^[0-9]{14}_.+\.sql$ ]]; then
    echo "::error file=$archivo,title=Nombre de migración inválido::Debe ser AAAAMMDDHHMMSS_descripcion.sql (supabase migration new)."
    fallo=1
    continue
  fi
  ts="${nombre%%_*}"
  if [ "$ts" -le "$ultima_ts" ]; then
    echo "::error file=$archivo,title=Marca de tiempo de migración antigua::$nombre no es posterior a la última de ${base#origin/} ($ultima). Renómbrela con una marca mayor (por ejemplo: git mv, o supabase migration new) después de actualizar con ${base#origin/}."
    fallo=1
  fi
done < <(git diff --name-only --diff-filter=AR "$base"...HEAD -- "$dir/*.sql")

[ "$fallo" -eq 0 ] && echo "Marcas de tiempo de migraciones OK."
exit "$fallo"
