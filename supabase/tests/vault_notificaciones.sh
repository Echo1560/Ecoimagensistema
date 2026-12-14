#!/usr/bin/env bash
# Prueba scripts/sql-vault-notificaciones.sh contra la base LOCAL (`supabase db start`):
# rechaza valores inválidos, crea los dos secretos de Vault y, al repetirlo, los
# actualiza sin duplicarlos. Usa valores aleatorios y los borra al terminar.
set -euo pipefail
cd "$(dirname "$0")/../.."

tmp=$(mktemp -d)
limpiar_tmp() { rm -rf "$tmp"; }
trap limpiar_tmp EXIT

consulta() { # $1 = SQL
  printf '%s\n' "$1" >"$tmp/consulta.sql"
  supabase db query --file "$tmp/consulta.sql" >/dev/null
}

# No pisar una configuración local existente.
consulta "do \$\$ begin
  if exists (select 1 from vault.secrets where name like 'notificaciones\_%') then
    raise exception 'Ya hay secretos notificaciones_* en Vault: ejecute esta prueba sobre una base recién creada.';
  end if;
end \$\$;"

for malo in '' 'corto' "abcdefghijklmnopqrstuvwxyz012345'; drop table x; --"; do
  if NOTIFICACIONES_URL=http://kong:8000/functions/v1/enviar-notificaciones \
    NOTIFICACIONES_SECRETO="$malo" bash scripts/sql-vault-notificaciones.sh >/dev/null 2>&1; then
    echo 'El script aceptó un secreto inválido.' >&2
    exit 1
  fi
done

aplicar() { # $1 = url, $2 = secreto
  NOTIFICACIONES_URL="$1" NOTIFICACIONES_SECRETO="$2" \
    bash scripts/sql-vault-notificaciones.sh >"$tmp/vault.sql"
  supabase db query --file "$tmp/vault.sql" >/dev/null
}

comprobar() { # $1 = url, $2 = secreto
  consulta "do \$\$ begin
    if (select count(*) from vault.decrypted_secrets where name like 'notificaciones\_%') <> 2
       or not exists (select 1 from vault.decrypted_secrets
                      where name = 'notificaciones_url' and decrypted_secret = '$1')
       or not exists (select 1 from vault.decrypted_secrets
                      where name = 'notificaciones_secreto' and decrypted_secret = '$2') then
      raise exception 'Los secretos de Vault no quedaron como se esperaba.';
    end if;
  end \$\$;"
}

url1=http://kong:8000/functions/v1/enviar-notificaciones
url2=https://abcdefghijklmnopqrst.supabase.co/functions/v1/enviar-notificaciones
secreto1=$(openssl rand -hex 32)
secreto2=$(openssl rand -hex 32)

aplicar "$url1" "$secreto1"
comprobar "$url1" "$secreto1"
aplicar "$url1" "$secreto1" # repetir no falla ni duplica
comprobar "$url1" "$secreto1"
aplicar "$url2" "$secreto2" # rotar actualiza
comprobar "$url2" "$secreto2"

consulta "delete from vault.secrets where name like 'notificaciones\_%';"
echo 'Vault de las notificaciones: OK'
