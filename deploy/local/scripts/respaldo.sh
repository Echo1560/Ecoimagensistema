#!/bin/sh
# Parte «archivos y paquete cifrado» de respaldar/restaurar (M7-03). Imagen de Edge Runtime (trae openssl).
#   respaldo.sh diario|semanal        empaqueta bd.dump + archivos + .env, cifra, verifica y rota
#   respaldo.sh restaurar <archivo>   descifra y restaura los archivos (storage y caddy); deja bd.dump en /trabajo
#   respaldo.sh comprobar <archivo>   comprueba que la clave abre el respaldo (no toca nada)
#   respaldo.sh extraer-env <archivo> descifra solo el .env (a /destino/.env si no existe)
# Clave: variable ECO_RESPALDO_CLAVE. Cifrado AES-256-CBC + PBKDF2 (openssl enc).
set -eu
umask 077   # nada de lo que se escribe aquí (volcados, .env, respaldos) es legible por otras cuentas
modo="${1:-}"
[ -n "${ECO_RESPALDO_CLAVE:-}" ] || { echo "[respaldo] Falta ECO_RESPALDO_CLAVE." >&2; exit 1; }
T=/trabajo
cifrar()  { openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -pass env:ECO_RESPALDO_CLAVE; }
descifrar() { openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass env:ECO_RESPALDO_CLAVE; }
parcial=""
limpiar() { rm -rf "${T:?}"/* 2>/dev/null || true; [ -z "$parcial" ] || rm -f "$parcial"; }   # nada en claro ni a medias queda en disco
trap limpiar EXIT

case "$modo" in
  diario|semanal)
    [ -f "$T/bd.dump" ] || { echo "[respaldo] Falta bd.dump (lo genera respaldo-bd)." >&2; exit 1; }
    if [ "$modo" = diario ]; then dir=/respaldos/diario; else dir=/semanal; fi
    mkdir -p "$dir"
    tar -C /datos/storage -cf "$T/storage.tar" .
    tar -C /datos/caddy -cf "$T/caddy.tar" .
    cp /entorno/.env "$T/env"
    nombre="ecoimagen-$modo-$(date +%Y%m%d-%H%M%S).tar.enc"
    parcial="$dir/$nombre.parcial"
    tar -C "$T" -cf - bd.dump migraciones.txt storage.tar caddy.tar env | cifrar > "$parcial"
    # Comprobar que se puede descifrar y leer antes de darlo por bueno.
    descifrar < "$parcial" | tar -tf - > /dev/null
    mv "$parcial" "$dir/$nombre"; parcial=""
    ( cd "$dir" && sha256sum "$nombre" > "$nombre.sha256" )
    # En Linux el contenedor es root: dejar los archivos a nombre de quien instaló (ECO_UID/ECO_GID).
    [ -z "${ECO_UID:-}" ] || chown "$ECO_UID:${ECO_GID:-$ECO_UID}" "$dir" "$dir/$nombre" "$dir/$nombre.sha256"
    echo "[respaldo] Creado $dir/$nombre ($(du -h "$dir/$nombre" | cut -f1))."
    echo "[respaldo] bytes=$(wc -c < "$dir/$nombre" | tr -d ' ')"   # lo lee respaldar para el registro (TITA-251)
    # Rotación: diarios 30 días; semanales las últimas 8.
    if [ "$modo" = diario ]; then
      find "$dir" -name 'ecoimagen-diario-*' -mtime +30 -exec rm -f {} +
    else
      ls -1t "$dir"/ecoimagen-semanal-*.tar.enc 2>/dev/null | tail -n +9 | while read -r f; do rm -f "$f" "$f.sha256"; done
    fi
    ;;
  restaurar)
    archivo="${2:?Uso: respaldo.sh restaurar <archivo>}"
    [ -f "$archivo" ] || { echo "[restaurar] No existe $archivo." >&2; exit 1; }
    if [ -f "$archivo.sha256" ]; then
      ( cd "$(dirname "$archivo")" && sha256sum -c "$(basename "$archivo").sha256" >/dev/null 2>&1 ) \
        || { echo "[restaurar] El .sha256 no coincide: el archivo está dañado o fue modificado. No se restaura." >&2; exit 1; }
    else
      echo "[restaurar] Aviso: no hay .sha256; solo se verifica que descifre." >&2
    fi
    descifrar < "$archivo" | tar -C "$T" -xf - || { echo "[restaurar] No se pudo descifrar: ¿clave incorrecta o archivo dañado?" >&2; exit 1; }
    for d in storage caddy; do
      find "/datos/$d" -mindepth 1 -delete
      tar -C "/datos/$d" -xf "$T/$d.tar"
    done
    # Dejar solo lo que necesita respaldo-bd (el resto contiene secretos).
    rm -f "$T/storage.tar" "$T/caddy.tar" "$T/env"
    trap - EXIT
    echo "[restaurar] Archivos de estudios y certificados restaurados."
    ;;
  comprobar)
    archivo="${2:?Uso: respaldo.sh comprobar <archivo>}"
    if [ -f "$archivo.sha256" ]; then
      ( cd "$(dirname "$archivo")" && sha256sum -c "$(basename "$archivo").sha256" >/dev/null 2>&1 )         || { echo "[restaurar] El .sha256 no coincide: el archivo está dañado o fue modificado. No se restaura." >&2; exit 1; }
    fi
    descifrar < "$archivo" | tar -tf - > /dev/null 2>&1 || { echo "[restaurar] No se pudo abrir el respaldo: clave incorrecta o archivo dañado." >&2; exit 1; }
    echo "[restaurar] Respaldo legible."
    ;;
  extraer-env)
    archivo="${2:?Uso: respaldo.sh extraer-env <archivo>}"
    [ ! -e /destino/.env ] || { echo "[restaurar] Ya existe .env: no se sobrescribe." >&2; exit 1; }
    ( umask 077; descifrar < "$archivo" | tar -xOf - env > /destino/.env ) || { rm -f /destino/.env; echo "[restaurar] No se pudo descifrar: ¿clave incorrecta?" >&2; exit 1; }
    [ -z "${ECO_UID:-}" ] || chown "$ECO_UID:${ECO_GID:-$ECO_UID}" /destino/.env
    echo "[restaurar] .env recuperado del respaldo."
    ;;
  *) echo "Uso: respaldo.sh diario|semanal|restaurar|comprobar|extraer-env <archivo>" >&2; exit 2 ;;
esac
