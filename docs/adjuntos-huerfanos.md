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
- **Sin internet**: todo ocurre dentro de la red local (Postgres → Kong → Edge Runtime → Storage). No hace falta salir a internet.

## Configuración (una vez por entorno)

La tarea necesita dos secretos en **Vault** y uno en la **Edge Function**. Los valores nunca van al repositorio. Mientras falten, la tarea no hace nada y deja el aviso `Limpieza de adjuntos sin configurar` en el log de Postgres.

1. Genere un secreto largo (al menos 32 caracteres), por ejemplo `openssl rand -hex 32`.
2. Guárdelo en la Edge Function:
   - **Local**: en `supabase/functions/.env` (está en `.gitignore`) agregue `LIMPIEZA_ADJUNTOS_SECRETO=<secreto>` y sirva las funciones con `supabase functions serve --env-file supabase/functions/.env` (así se probó: ver el PR de TITA-194).
   - **Nube**: `supabase secrets set LIMPIEZA_ADJUNTOS_SECRETO=<secreto>` y `supabase functions deploy limpiar-adjuntos`.
3. Guarde la URL y el mismo secreto en Vault (SQL Editor o `psql`):

   ```sql
   -- Local (red interna de Docker):
   select vault.create_secret('http://kong:8000/functions/v1/limpiar-adjuntos', 'limpieza_adjuntos_url');
   -- Nube: 'https://<project-ref>.supabase.co/functions/v1/limpiar-adjuntos'
   select vault.create_secret('<secreto>', 'limpieza_adjuntos_secreto');
   ```

   Con la CLI de Supabase, el host de Kong dentro de Docker se llama `supabase_kong_<project_id>` (por ejemplo `http://supabase_kong_ecoimagen:8000/...`).

4. Compruebe que funciona:

   ```sql
   select app.solicitar_limpieza_adjuntos();          -- devuelve el id de la petición
   select status_code, content from net._http_response order by id desc limit 1;
   -- 200 {"encontrados":N,"borrados":N,"fallidos":0}
   ```

Para cambiar el secreto, actualícelo en los dos lugares: `vault.update_secret(...)` y el secreto de la función.

## Operación

- **Ver las ejecuciones**: `select * from cron.job_run_details where jobid = (select jobid from cron.job where jobname = 'limpiar-adjuntos-huerfanos') order by start_time desc limit 10;`.
- **Ver los huérfanos pendientes** (como `postgres`): `select * from public.adjuntos_orden_huerfanos();`.
- **Permisos de pg_net** (TITA-197): Supabase da `EXECUTE` sobre `net.http_get`/`net.http_post` a `anon` y `authenticated` (lo hace `supabase_admin`, dueño de las funciones, con el event trigger `issue_pg_net_access`). El rol `postgres`, que aplica las migraciones, no puede revocarlo; la migración `20261205050000` lo revoca solo si el rol que migra es superusuario o dueño. La protección efectiva es que `anon`/`authenticated` solo ejecutan SQL por PostgREST/GraphQL, que exponen `public` y `graphql_public`, y ninguna función que puedan ejecutar llama a `net.*` (lo vigila `supabase/tests/15_purga_autorizaciones_pg_net_test.sql`). En el Supabase autoalojado del centro se puede revocar como `supabase_admin`: `revoke execute on function net.http_get(text, jsonb, jsonb, integer), net.http_post(text, jsonb, jsonb, jsonb, integer) from anon, authenticated;` (hay que repetirlo si se recrea la extensión).
- **Pausar la limpieza**: `select cron.unschedule('limpiar-adjuntos-huerfanos');`. Para reactivarla, use el `cron.schedule(...)` de la migración `20261204190000_descuento_atomico_adjuntos.sql`.
- **Respuestas de la función**: `401` si el secreto no coincide, `500` si falta configuración, y si no `200` con `{encontrados, borrados, fallidos}`. `fallidos > 0` indica que una orden empezó a usar el archivo justo antes de borrarlo: el archivo se conserva, como debe ser.
