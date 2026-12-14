#!/usr/bin/env bash
# Imprime el SQL que crea o actualiza en Vault los dos secretos que usa pg_cron
# para llamar a la Edge Function enviar-notificaciones. Es idempotente.
#
# Entrada (variables de entorno): NOTIFICACIONES_URL y NOTIFICACIONES_SECRETO.
# OJO: la salida contiene el secreto. Páselo directo a la base de datos; no lo
# guarde en el repositorio ni lo muestre en logs. Ver docs/notificaciones.md.
set -euo pipefail

url="${NOTIFICACIONES_URL:-}"
secreto="${NOTIFICACIONES_SECRETO:-}"

# Los dos valores van dentro de literales SQL: solo se admiten caracteres seguros.
# Los mensajes de error nunca incluyen el valor recibido.
if ! [[ "$url" =~ ^https?://[A-Za-z0-9._:-]+/functions/v1/enviar-notificaciones$ ]]; then
  echo 'NOTIFICACIONES_URL falta o no tiene la forma http(s)://<host>/functions/v1/enviar-notificaciones.' >&2
  exit 1
fi
if ! [[ "$secreto" =~ ^[A-Za-z0-9_-]{32,}$ ]]; then
  echo 'NOTIFICACIONES_SECRETO falta o no es válido: mínimo 32 caracteres, solo letras, números, "-" y "_" (por ejemplo: openssl rand -hex 32).' >&2
  exit 1
fi

cat <<SQL
do \$vault\$
declare
  r    record;
  v_id uuid;
begin
  for r in
    select * from (values
      ('notificaciones_url', '$url'),
      ('notificaciones_secreto', '$secreto')
    ) as t (nombre, valor)
  loop
    select s.id into v_id from vault.secrets s where s.name = r.nombre;
    if v_id is null then
      perform vault.create_secret(r.valor, r.nombre);
    else
      perform vault.update_secret(v_id, r.valor);
    end if;
  end loop;
end
\$vault\$;
SQL
