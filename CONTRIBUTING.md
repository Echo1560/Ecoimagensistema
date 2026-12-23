# Contribuir

## Antes de hacer push (obligatorio, también para los agentes)

GitHub Actions cuenta minutos (repo privado: 3 000 al mes) y cada job se cobra redondeado al minuto. Cada push a un PR vuelve a correr el CI, así que valide **en local primero**:

```bash
npm run lint && npm run typecheck && npm test
supabase test db   # solo si toca supabase/ (requiere `supabase start`)
```

- Agrupe los commits y haga **un push** cuando todo pase; no un push por cada arreglo pequeño.
- Abra el PR como **borrador** mientras siga trabajando: el CI no corre en borradores. Al pasarlo a "Ready for review" corre una vez.
- Los cambios solo de `docs/**` o `**/*.md` pasan el gate sin arrancar Node ni Supabase.

## CI

- `.github/workflows/ci.yml` corre **solo en PR** (no se repite en `main`, ese código ya pasó por el PR). Jobs: `changes` (filtro de rutas), `rapido` (lint, format, typecheck, unit, build, `deno check`, deploy-local), `supabase` (un solo `supabase start`: pgTAP, Vault, tipos, concurrencia y E2E) y `ci-ok`.
- `ci-ok` es el único check requerido. En la protección de `main` active también **Require branches to be up to date before merging**, para que lo probado en el PR sea lo que llega a `main`.
- Deploy (`deploy.yml`, push a `main`): 2 jobs, `backend` (secrets, migraciones, funciones) y `pages` (publica solo si `backend` salió bien).

## Minutos cobrados (estimación)

| Caso                             | Antes      | Después |
| -------------------------------- | ---------- | ------- |
| PR típico (front + BD), por push | 12–16      | ~10–11  |
| Merge a `main` (CI)              | 12–16      | 0       |
| Deploy                           | 5          | 2–3     |
| PR solo de docs / borrador       | ~3 / 12–16 | ~2 / 0  |
