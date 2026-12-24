# Despliegue de la demo (GitHub Pages + Supabase Cloud)

Workflow: `.github/workflows/deploy.yml`. Corre en cada push a `main` (también manual desde Actions > Deploy > Run workflow).

Pasos: `check-secrets` → (`migrate` → `functions`) ‖ `build` → `deploy`.

- `check-secrets`: si falta algún secret o variable, falla, dice cuál y dónde cargarlo.
- `migrate`: aplica las migraciones (`supabase db push --remote --include-all`). `--include-all` aplica también las que tengan una marca de tiempo anterior a la última ya aplicada; sin él Supabase las rechaza y el deploy queda en rojo.

### Marcas de tiempo de migraciones

El job `migraciones` de CI (solo en PR; `scripts/check-migraciones.sh`) falla si el PR agrega o renombra una migración con marca de tiempo anterior o igual a la última de `main`, o con un nombre que no sea `AAAAMMDDHHMMSS_descripcion.sql`. Si falla: actualice la rama con `main` y renombre el archivo con una marca mayor (`git mv`). Dos PR con migraciones abiertos a la vez pueden quedar en orden cruzado al mergearse: lo cubre `--include-all` en el deploy, pero el segundo en mergear debe renombrarse si el CI lo pide.

- `functions`: carga el secreto de `limpiar-adjuntos`, despliega **todas** las Edge Functions de `supabase/functions`, configura el envío de notificaciones (secreto generado + correo si está cargado, ver [notificaciones.md](notificaciones.md)) y guarda en Vault la URL y el secreto que usa la limpieza horaria. Se puede repetir: actualiza sin duplicar.
- `deploy`: publica el frontend solo si todo lo anterior terminó bien.

## Secretos y variables

Es la lista completa. El dueño carga las filas marcadas «Dueño»; el resto no se carga a mano.

| Nombre                                                 | Tipo                      | Dónde se carga                                                  | Quién                             | De dónde sale el valor                                                                                                                                                                   |
| ------------------------------------------------------ | ------------------------- | --------------------------------------------------------------- | --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SUPABASE_ACCESS_TOKEN`                                | Secret                    | GitHub > Environment `supabase-demo` > Environment secrets      | Dueño                             | https://supabase.com/dashboard/account/tokens                                                                                                                                            |
| `SUPABASE_DB_PASSWORD`                                 | Secret                    | GitHub > Environment `supabase-demo` > Environment secrets      | Dueño                             | La contraseña elegida al crear el proyecto                                                                                                                                               |
| `SUPABASE_PROJECT_REF`                                 | Secret                    | GitHub > Environment `supabase-demo` > Environment secrets      | Dueño                             | Project Settings > General > _Project ref_                                                                                                                                               |
| `LIMPIEZA_ADJUNTOS_SECRETO`                            | Secret                    | GitHub > Environment `supabase-demo` > Environment secrets      | Dueño                             | Se inventa: `openssl rand -hex 32` (mínimo 32 caracteres; solo letras, números, `-` y `_`)                                                                                               |
| `CORREO_API_KEY`                                       | Secret (opcional)         | GitHub > Environment `supabase-demo` > Environment secrets      | Dueño                             | API key de Resend (plan gratis). Sin ella las notificaciones quedan NO_CONFIGURADA ([notificaciones.md](notificaciones.md)). **Activarla envía datos de pacientes a Resend** (ver abajo) |
| `CORREO_REMITENTE`                                     | Variable (opcional)       | GitHub > Settings > Secrets and variables > Actions > Variables | Dueño                             | `Ecoimagen Rocafuerte <notificaciones@su-dominio>` (dominio verificado en Resend)                                                                                                        |
| `APP_URL`                                              | Variable (opcional)       | GitHub > Settings > Secrets and variables > Actions > Variables | Dueño                             | URL pública del sistema para el enlace de resultados de los correos. Si falta: `https://<usuario>.github.io/<repo>/`                                                                     |
| `VITE_SUPABASE_URL`                                    | Variable                  | GitHub > Settings > Secrets and variables > Actions > Variables | Dueño                             | Project Settings > API                                                                                                                                                                   |
| `VITE_SUPABASE_ANON_KEY`                               | Variable                  | GitHub > Settings > Secrets and variables > Actions > Variables | Dueño                             | Project Settings > API (`anon`; es pública por diseño, la protege RLS)                                                                                                                   |
| `LIMPIEZA_ADJUNTOS_SECRETO`                            | Secreto de Edge Function  | Supabase                                                        | Automático (job `functions`)      | Copia del secret de GitHub                                                                                                                                                               |
| `limpieza_adjuntos_url`                                | Vault                     | Base de datos                                                   | Automático (job `functions`)      | Se arma con `SUPABASE_PROJECT_REF`                                                                                                                                                       |
| `limpieza_adjuntos_secreto`                            | Vault                     | Base de datos                                                   | Automático (job `functions`)      | Copia del secret de GitHub                                                                                                                                                               |
| `NOTIFICACIONES_SECRETO`, `CORREO_*`, `RESULTADOS_URL` | Secretos de Edge Function | Supabase                                                        | Automático (job `functions`)      | Secreto generado en cada deploy; `CORREO_*` de GitHub; `RESULTADOS_URL` = `APP_URL`                                                                                                      |
| `notificaciones_url`, `notificaciones_secreto`         | Vault                     | Base de datos                                                   | Automático (job `functions`)      | URL armada con `SUPABASE_PROJECT_REF`; el mismo secreto generado                                                                                                                         |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`            | Entorno de Edge Functions | Supabase                                                        | Automático (los inyecta Supabase) | —                                                                                                                                                                                        |

> **Privacidad del correo.** Con `CORREO_API_KEY` y `CORREO_REMITENTE` cargados, cada aviso envía a Resend (proveedor externo, fuera de Ecuador) el correo y el nombre del paciente, el código de la orden, los estudios y el enlace de resultados. No se envían valores clínicos. Antes de activarlo, el dueño debe avisar a los pacientes, aceptar el acuerdo de tratamiento de datos de Resend y proteger esa cuenta. Detalle en [notificaciones.md](notificaciones.md#privacidad-datos-que-salen-a-un-tercero). Sin estas variables nada sale: la demo funciona y los avisos quedan `NO_CONFIGURADA`.

## Preparación única (la hace el dueño del repo)

1. **Supabase Cloud (plan gratis)**: crear un proyecto en https://supabase.com/dashboard y reunir los valores de la tabla de arriba.
2. **Environment `supabase-demo` y secrets**: los secrets NO van a nivel repo, sino en un environment restringido a `main`.

   > **Importante**: el environment debe crearse **antes del primer push a `main`**, con la política de despliegue limitada a la rama `main`. Si no existe cuando corre el workflow, GitHub lo crea automáticamente y **sin** restricción de rama.
   1. Repo > Settings > Environments > **New environment** > nombre exacto `supabase-demo`.
   2. En _Deployment branches and tags_ elegir **Selected branches and tags** > Add rule > `main`.
   3. En _Environment secrets_ > Add secret, crear (uno por uno) los 4 secrets que la tabla asigna al dueño.
   4. **Comprobarlo**: Settings > Environments > `supabase-demo` > _Deployment branches and tags_ debe mostrar solo `main`. Si dice "All branches" o no aparece la regla `main`, el environment no está restringido.
   5. Si ya se habían cargado a nivel repo (Settings > Secrets and variables > Actions), borrarlos de ahí.

   Los jobs `check-secrets`, `migrate` y `functions` declaran `environment: supabase-demo`; además solo corren desde `main`, así que un `workflow_dispatch` lanzado desde otra rama no aplica migraciones ni despliega funciones.

3. **Variables**: crear a nivel repo las 2 variables obligatorias de la tabla (y `CORREO_REMITENTE` si se configura el correo).
4. **GitHub Pages**: Settings > Pages > Source: **GitHub Actions**. En repos privados Pages exige un plan de GitHub de pago; con plan gratis el repo debe ser público (decisión del dueño).

Nunca se escriben valores en el repo, issues ni comentarios.

> **Aviso de datos**: la `anon` key queda pública en la web publicada. No cargar datos reales en la demo hasta que RLS esté revisada en todas las tablas.

> **Aviso de seed**: el deploy usa `supabase db push --remote` sin seed. Nunca ejecutes `supabase db reset --remote` ni `supabase db push --remote --include-seed` contra el proyecto de la nube: cualquiera de los dos carga `supabase/seed.sql` y publica un `admin` con la contraseña pública `Demo2026!` (ver README, _Usuarios demo_). Si ocurre por error, borra de inmediato los usuarios `@ejemplo.test` en Authentication > Users.

## Edge Functions

El job `functions` despliega todas las carpetas de `supabase/functions` (hoy `admin-usuarios`, `enviar-notificaciones`, `limpiar-adjuntos` y `url-archivo-estudio`) con la opción `verify_jwt` de `supabase/config.toml`; una función nueva no requiere tocar el workflow. No borra de la nube las funciones que se eliminen del repo: hágalo con `supabase functions delete <nombre>`. Cómo comprobar la limpieza: [adjuntos-huerfanos.md](adjuntos-huerfanos.md).

## Cómo desplegar

Mergear a `main` (los cambios solo de documentación no despliegan). Después de cargar o cambiar un secret, lanzarlo a mano: Actions > Deploy > **Run workflow** sobre `main`. La URL queda en el job `deploy` (`https://<usuario>.github.io/<repo>/`). El `base` de Vite es `./` y el router es `HashRouter`, así que funciona bajo `/<repo>/` sin configuración extra.

## Cómo revertir

- **Frontend**: `git revert <commit>` en `main` y push; el deploy publica la versión anterior. También se puede re-ejecutar el workflow Deploy de un commit anterior (Actions > run anterior > Re-run). Ojo: re-ejecutar un run anterior también re-ejecuta `migrate`; aplica las migraciones pendientes pero **no revierte la BD**.
- **Edge Functions**: el mismo `git revert` en `main`; el deploy vuelve a publicar la versión anterior. Re-ejecutar un run antiguo también republica sus funciones.
- **Base de datos**: las migraciones no se deshacen solas; para revertir un cambio de esquema hace falta una migración nueva. Crear una migración nueva que revierta el cambio (`supabase migration new revertir_xxx`) y mergearla; el deploy la aplica. Para datos, restaurar desde backup de Supabase (no disponible en plan gratis: exportar con `supabase db dump` antes de migraciones riesgosas).

## Aviso del plan gratis

Supabase pausa el proyecto tras 7 días sin actividad. Para reactivarlo: Dashboard > Restore project (los datos se conservan un tiempo limitado). Un push a `main` no lo despierta.
