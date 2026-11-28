# Despliegue de la demo (GitHub Pages + Supabase Cloud)

Workflow: `.github/workflows/deploy.yml`. Corre en cada push a `main` (también manual desde Actions > Deploy > Run workflow).

Pasos: `check-secrets` → (`migrate` ‖ `build`) → `deploy`. Si falta algún secret o variable, el job `check-secrets` falla y nombra cuál falta. Las migraciones (`supabase db push`) se aplican antes de publicar el frontend.

## Preparación única (la hace el dueño del repo)

1. **Supabase Cloud (plan gratis)**: crear un proyecto en https://supabase.com/dashboard. Anotar la _Project ref_ (Project Settings > General), la contraseña de la base de datos (la elegida al crear el proyecto), la URL y la `anon` key (Project Settings > API), y crear un _access token_ en https://supabase.com/dashboard/account/tokens.
2. **Secrets** (repo > Settings > Secrets and variables > Actions > _Secrets_):
   - `SUPABASE_ACCESS_TOKEN`
   - `SUPABASE_DB_PASSWORD`
   - `SUPABASE_PROJECT_REF`
3. **Variables** (misma pantalla > _Variables_; la anon key es pública por diseño, la protege RLS):
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
4. **GitHub Pages**: Settings > Pages > Source: **GitHub Actions**. En repos privados Pages exige un plan de GitHub de pago; con plan gratis el repo debe ser público (decisión del dueño).

Nunca se escriben valores en el repo, issues ni comentarios.

## Cómo desplegar

Mergear a `main`. La URL queda en el job `deploy` (`https://<usuario>.github.io/<repo>/`). El `base` de Vite es `./` y el router es `HashRouter`, así que funciona bajo `/<repo>/` sin configuración extra.

## Cómo revertir

- **Frontend**: `git revert <commit>` en `main` y push; el deploy publica la versión anterior. También se puede re-ejecutar el workflow Deploy de un commit anterior (Actions > run anterior > Re-run).
- **Base de datos**: las migraciones no se deshacen solas. Crear una migración nueva que revierta el cambio (`supabase migration new revertir_xxx`) y mergearla; el deploy la aplica. Para datos, restaurar desde backup de Supabase (no disponible en plan gratis: exportar con `supabase db dump` antes de migraciones riesgosas).

## Aviso del plan gratis

Supabase pausa el proyecto tras 7 días sin actividad. Para reactivarlo: Dashboard > Restore project (los datos se conservan un tiempo limitado). Un push a `main` no lo despierta.
