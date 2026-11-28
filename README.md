# Ecoimagen Rocafuerte — Sistema de gestión

Sistema médico-operativo, inventario y contabilidad (Recepción/Caja, Laboratorio, Ecografía, Radiología ósea y Dental).
El plan aprobado está en [`docs/PLAN.md`](docs/PLAN.md) (fuente de verdad).

Stack: Vite + React + TypeScript (strict), Tailwind CSS v4 + shadcn/ui, `HashRouter` (compatible con GitHub Pages), Supabase.

## Requisitos

- Node.js 22 o superior y npm
- Docker (solo para Supabase local)

## Correr en local

```bash
npm ci
cp .env.example .env.local   # completar VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY
npm run dev
```

Nunca se versionan archivos `.env*` con valores; solo `.env.example`.

## Scripts

| Script              | Qué hace               |
| ------------------- | ---------------------- |
| `npm run dev`       | Servidor de desarrollo |
| `npm run lint`      | ESLint                 |
| `npm run typecheck` | TypeScript (strict)    |
| `npm test`          | Vitest                 |
| `npm run build`     | Build de producción    |
| `npm run format`    | Prettier               |

## Supabase local

```bash
npx supabase start
npx supabase db reset   # aplica supabase/migrations
npx supabase test db    # pgTAP en supabase/tests
```

## Estructura

- `src/app`: shell, rutas
- `src/features/<modulo>`: funcionalidades por módulo
- `src/lib`, `src/types`: utilidades y tipos
- `supabase/migrations`, `supabase/tests`: esquema y pruebas pgTAP
- `docs/`: plan y convenciones
