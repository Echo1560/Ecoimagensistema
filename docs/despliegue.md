# Despliegue de la demo (GitHub Pages + Supabase Cloud)

Workflow: `.github/workflows/deploy.yml`. Corre en cada push a `main` (también manual desde Actions > Deploy > Run workflow).

Pasos: `check-secrets` → (`migrate` ‖ `build`) → `deploy`. Si falta algún secret o variable, el job `check-secrets` falla y nombra cuál falta. Las migraciones (`supabase db push`) se aplican antes de publicar el frontend.

## Preparación única (la hace el dueño del repo)

1. **Supabase Cloud (plan gratis)**: crear un proyecto en https://supabase.com/dashboard. Anotar la _Project ref_ (Project Settings > General), la contraseña de la base de datos (la elegida al crear el proyecto), la URL y la `anon` key (Project Settings > API), y crear un _access token_ en https://supabase.com/dashboard/account/tokens.
2. **Environment `supabase-demo` y secrets**: los secrets NO van a nivel repo, sino en un environment restringido a `main`.

   > **Importante**: el environment debe crearse **antes del primer push a `main`**, con la política de despliegue limitada a la rama `main`. Si no existe cuando corre el workflow, GitHub lo crea automáticamente y **sin** restricción de rama.
   1. Repo > Settings > Environments > **New environment** > nombre exacto `supabase-demo`.
   2. En _Deployment branches and tags_ elegir **Selected branches and tags** > Add rule > `main`.
   3. En _Environment secrets_ > Add secret, crear los 3 (uno por uno):
      - `SUPABASE_ACCESS_TOKEN`
      - `SUPABASE_DB_PASSWORD`
      - `SUPABASE_PROJECT_REF`
   4. **Comprobarlo**: Settings > Environments > `supabase-demo` > _Deployment branches and tags_ debe mostrar solo `main`. Si dice "All branches" o no aparece la regla `main`, el environment no está restringido.
   5. Si ya se habían cargado a nivel repo (Settings > Secrets and variables > Actions), borrarlos de ahí.

   Los jobs `check-secrets` y `migrate` declaran `environment: supabase-demo`; además solo corren desde `main`, así que un `workflow_dispatch` lanzado desde otra rama no aplica migraciones.

3. **Variables** (a nivel repo: Settings > Secrets and variables > Actions > _Variables_; la anon key es pública por diseño, la protege RLS):
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
4. **GitHub Pages**: Settings > Pages > Source: **GitHub Actions**. En repos privados Pages exige un plan de GitHub de pago; con plan gratis el repo debe ser público (decisión del dueño).

Nunca se escriben valores en el repo, issues ni comentarios.

> **Aviso de datos**: la `anon` key queda pública en la web publicada. No cargar datos reales en la demo hasta que RLS esté revisada en todas las tablas.

> **Aviso de seed**: el deploy usa `supabase db push` sin seed. Nunca ejecutes `supabase db reset --linked` ni `supabase db push --include-seed` contra el proyecto de la nube: cualquiera de los dos carga `supabase/seed.sql` y publica un `admin` con la contraseña pública `Demo2026!` (ver README, _Usuarios demo_). Si ocurre por error, borra de inmediato los usuarios `@ejemplo.test` en Authentication > Users.

## Edge Functions

El workflow no despliega las Edge Functions. Se despliegan a mano con `supabase functions deploy <nombre>`. `limpiar-adjuntos` necesita además el secreto `LIMPIEZA_ADJUNTOS_SECRETO` y dos secretos en Vault: ver [adjuntos-huerfanos.md](adjuntos-huerfanos.md). Si no se configura, la limpieza horaria de adjuntos huérfanos no hace nada.

## Cómo desplegar

Mergear a `main`. La URL queda en el job `deploy` (`https://<usuario>.github.io/<repo>/`). El `base` de Vite es `./` y el router es `HashRouter`, así que funciona bajo `/<repo>/` sin configuración extra.

## Cómo revertir

- **Frontend**: `git revert <commit>` en `main` y push; el deploy publica la versión anterior. También se puede re-ejecutar el workflow Deploy de un commit anterior (Actions > run anterior > Re-run). Ojo: re-ejecutar un run anterior también re-ejecuta `migrate`; aplica las migraciones pendientes pero **no revierte la BD**.
- **Base de datos**: las migraciones no se deshacen solas; para revertir un cambio de esquema hace falta una migración nueva. Crear una migración nueva que revierta el cambio (`supabase migration new revertir_xxx`) y mergearla; el deploy la aplica. Para datos, restaurar desde backup de Supabase (no disponible en plan gratis: exportar con `supabase db dump` antes de migraciones riesgosas).

## Aviso del plan gratis

Supabase pausa el proyecto tras 7 días sin actividad. Para reactivarlo: Dashboard > Restore project (los datos se conservan un tiempo limitado). Un push a `main` no lo despierta.
