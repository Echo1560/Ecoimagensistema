# Limpieza de adjuntos huérfanos

Recepción sube la foto o el PDF de una orden externa **antes** de llamar a `crear_orden`. Si después `crear_orden` falla y la orden no se crea, el archivo queda en el bucket `adjuntos-orden` sin ninguna orden que lo use: es un **huérfano**. Contiene datos de salud, así que no debe quedarse ahí.

## Cómo funciona

```mermaid
sequenceDiagram
  participant Cron as pg_cron (cada hora, minuto 17)
  participant BD as app.solicitar_limpieza_adjuntos()
  participant Fn as Edge Function limpiar-adjuntos
  participant API as API de Storage
  Cron->>BD: select app.solicitar_limpieza_adjuntos()
  BD->>Fn: POST (pg_net) con x-limpieza-secreto
  Fn->>API: rpc adjuntos_orden_huerfanos('24 hours')
  Fn->>API: storage.remove(rutas)
  API-->>Fn: borra la fila y el archivo
```

- **Qué se borra**: lo decide SQL, en `public.adjuntos_orden_huerfanos(p_umbral, p_limite)`. Son los objetos del bucket `adjuntos-orden` que **ninguna orden referencia** y que se subieron **hace más de 24 horas**. El umbral nunca baja de 1 hora, así que un archivo recién subido no se lista mientras su orden se está creando. Solo `service_role` puede ejecutar la función.
- **Quién borra**: la Edge Function `limpiar-adjuntos`, con la API de Storage. Esa API borra la fila **y** el archivo. Un `DELETE` por SQL no sirve: Supabase lo bloquea y, aunque se permitiera, el archivo seguiría en el disco.
- **Protección**: un trigger de `storage.objects` (`adjunto_orden_proteger_borrado`) impide borrar un adjunto que una orden usa, venga el borrado de donde venga. Además, el trigger de `orden` bloquea el objeto (`FOR SHARE`) mientras crea la orden, así que la limpieza no puede borrarlo a mitad de camino.
- **Cuándo**: `pg_cron` ejecuta la tarea `limpiar-adjuntos-huerfanos` a los 17 minutos de cada hora. Se eligió cada hora y no una vez al día porque el PC del centro puede estar apagado de noche.
- **Sin internet**: las llamadas quedan en la red local (Postgres → Kong → Edge Runtime → Storage). Para instalarlo sin internet, ver [Despliegue local sin internet](#despliegue-local-sin-internet-m7-02).

## Configuración (una vez por entorno)

La tarea necesita dos secretos en **Vault** (`limpieza_adjuntos_url`, `limpieza_adjuntos_secreto`) y uno en la **Edge Function** (`LIMPIEZA_ADJUNTOS_SECRETO`, el mismo valor). Los valores nunca van al repositorio. Mientras falten los de Vault, la tarea no hace nada y deja el aviso `Limpieza de adjuntos sin configurar` en el log de Postgres.

La lista completa de secretos y variables, con quién carga cada uno, está en una sola tabla: [despliegue.md > Secretos y variables](despliegue.md#secretos-y-variables).

### Nube (demo)

Es automático: el dueño carga el secret `LIMPIEZA_ADJUNTOS_SECRETO` en GitHub y el job `functions` de `deploy.yml` hace el resto en cada deploy.

### Local con la CLI de Supabase

1. En `supabase/functions/.env` (está en `.gitignore`) agregue `LIMPIEZA_ADJUNTOS_SECRETO=<secreto>` y sirva las funciones con `supabase functions serve --env-file supabase/functions/.env`.
2. Guarde la URL y el mismo secreto en Vault (en Git Bash; se puede repetir). El host de Kong dentro de Docker es `supabase_kong_<project_id>`:

   ```bash
   read -rs LIMPIEZA_ADJUNTOS_SECRETO && export LIMPIEZA_ADJUNTOS_SECRETO   # pegar el secreto
   export LIMPIEZA_ADJUNTOS_URL=http://supabase_kong_ecoimagen:8000/functions/v1/limpiar-adjuntos
   bash scripts/sql-vault-limpieza.sh | docker exec -i supabase_db_ecoimagen psql -U postgres -d postgres -v ON_ERROR_STOP=1
   ```

### Comprobar que funciona

En el SQL Editor o con `psql`:

```sql
select app.solicitar_limpieza_adjuntos();          -- devuelve el id de la petición
select status_code, content from net._http_response order by id desc limit 1;
-- 200 {"encontrados":N,"borrados":N,"fallidos":0}
```

Para **cambiar el secreto**: en la nube, actualice el secret de GitHub y ejecute Actions > Deploy > Run workflow; en local, repita los dos pasos.

## Despliegue local sin internet (M7-02)

En el Supabase autoalojado (Docker Compose) no corre `deploy.yml`. El paquete de instalación de M7-02 debe hacer lo siguiente. **Todavía no está probado en un autoalojado.**

1. **Migraciones**: `supabase db push --remote="postgresql://postgres:<clave>@<host>:5432/postgres" --yes`. Crean las extensiones `pg_cron` y `pg_net` y la tarea horaria; ambas vienen en la imagen `supabase/postgres`.
2. **Funciones**: copiar las carpetas de `supabase/functions` a `volumes/functions/` del Docker Compose (sin borrar su `main/`) y reiniciar el servicio `functions`.
3. **Secreto de la función**: agregar `LIMPIEZA_ADJUNTOS_SECRETO` al `.env` del servidor y pasarlo en `environment:` del servicio `functions`.
4. **JWT**: el autoalojado no lee el `verify_jwt` por función de `config.toml`. Debe quedar `FUNCTIONS_VERIFY_JWT=false`, porque `pg_cron` llama sin JWT. Cada función se protege sola: `limpiar-adjuntos` exige el secreto compartido y `admin-usuarios` exige una sesión de un Admin activo. Toda función nueva debe validar también a quien la llama.
5. **Vault**:

   ```bash
   export LIMPIEZA_ADJUNTOS_URL=http://kong:8000/functions/v1/limpiar-adjuntos
   # LIMPIEZA_ADJUNTOS_SECRETO: el mismo valor del paso 3
   bash scripts/sql-vault-limpieza.sh | docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1
   ```

6. **Dependencias sin internet**: las funciones importan `npm:@supabase/supabase-js@2`, que el Edge Runtime descarga la primera vez. M7-02 debe precargar esa caché (o empaquetar las funciones) mientras haya internet y probar una invocación con la red desconectada.
7. Comprobar con las dos consultas de _Comprobar que funciona_.

## Operación

- **Ver las ejecuciones**: `select * from cron.job_run_details where jobid = (select jobid from cron.job where jobname = 'limpiar-adjuntos-huerfanos') order by start_time desc limit 10;`.
- **Ver los huérfanos pendientes** (como `postgres`): `select * from public.adjuntos_orden_huerfanos();`.
- **Permisos de pg_net** (TITA-197): Supabase da `EXECUTE` sobre `net.http_get`/`net.http_post` a `anon` y `authenticated` (lo hace `supabase_admin`, dueño de las funciones, con el event trigger `issue_pg_net_access`). El rol `postgres`, que aplica las migraciones, no puede revocarlo; la migración `20261205050000` lo revoca solo si el rol que migra es superusuario o dueño. La protección efectiva es que `anon`/`authenticated` solo ejecutan SQL por PostgREST/GraphQL, que exponen `public` y `graphql_public`, y ninguna función que puedan ejecutar llama a `net.*` (lo vigila `supabase/tests/15_purga_autorizaciones_pg_net_test.sql`). En el Supabase autoalojado del centro se puede revocar como `supabase_admin`: `revoke execute on function net.http_get(text, jsonb, jsonb, integer), net.http_post(text, jsonb, jsonb, jsonb, integer) from anon, authenticated;` (hay que repetirlo si se recrea la extensión).
- **Pausar la limpieza**: `select cron.unschedule('limpiar-adjuntos-huerfanos');`. Para reactivarla, use el `cron.schedule(...)` de la migración `20261204190000_descuento_atomico_adjuntos.sql`.
- **Respuestas de la función**: `401` si el secreto no coincide, `500` si falta configuración, y si no `200` con `{encontrados, borrados, fallidos}`. `fallidos > 0` indica que una orden empezó a usar el archivo justo antes de borrarlo: el archivo se conserva, como debe ser.
