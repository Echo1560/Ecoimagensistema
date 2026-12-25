# Ecoimagen Rocafuerte — Sistema de gestión

Sistema médico-operativo, inventario y contabilidad (Recepción/Caja, Laboratorio, Ecografía, Radiología ósea y Dental).
El plan aprobado está en [`docs/PLAN.md`](docs/PLAN.md) (fuente de verdad).

Stack: Vite + React + TypeScript (strict), Tailwind CSS v4 + shadcn/ui, `HashRouter` (compatible con GitHub Pages), Supabase.

## Requisitos

- Node.js 22 o superior y npm
- Docker (solo para Supabase local)

## Probar la demo

Con Docker Desktop encendido: `npm ci` y `npm run demo` (enciende Supabase local y abre la app; no hace falta `.env.local`). Guía paso a paso para no técnicos: [`docs/guia-demo.md`](docs/guia-demo.md).

## Correr en local

```bash
npm ci
cp .env.example .env.local   # completar VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY
npm run dev
```

Nunca se versionan archivos `.env*` con valores; solo `.env.example`.

## Scripts

| Script                        | Qué hace                           |
| ----------------------------- | ---------------------------------- |
| `npm run dev`                 | Servidor de desarrollo             |
| `npm run lint`                | ESLint                             |
| `npm run typecheck`           | TypeScript (strict)                |
| `npm run typecheck:functions` | `deno check` de las Edge Functions |
| `npm test`                    | Vitest                             |
| `npm run build`               | Build de producción                |
| `npm run format`              | Prettier                           |

## Supabase local

```bash
npx supabase start
npx supabase db reset   # aplica supabase/migrations
npx supabase test db    # pgTAP en supabase/tests
```

### Usuarios demo (solo local)

`supabase db reset` carga `supabase/seed.sql` (y los parámetros de laboratorio de `supabase/demo/`) con un usuario por rol. **Contraseña de todos: `Demo2026!`** (pública, solo para la demo local; `supabase db push` no aplica el seed, así que en la nube no existen).

| Correo                     | Rol         | Área              |
| -------------------------- | ----------- | ----------------- |
| `admin@ejemplo.test`       | `admin`     | —                 |
| `recepcion@ejemplo.test`   | `recepcion` | —                 |
| `laboratorio@ejemplo.test` | `tecnico`   | Laboratorio       |
| `ecografia@ejemplo.test`   | `tecnico`   | Ecografía         |
| `rx@ejemplo.test`          | `tecnico`   | Radiología Ósea   |
| `dental@ejemplo.test`      | `tecnico`   | Radiología Dental |

> **Aviso — nunca contra la nube**: no ejecutes `supabase db reset --remote` ni `supabase db push --remote --include-seed` contra el proyecto de Supabase Cloud. Los dos cargan `supabase/seed.sql` y dejan publicado un `admin` con la contraseña pública `Demo2026!`. Si ocurre por error, borra los usuarios `@ejemplo.test` en Auth (Dashboard > Authentication > Users) de inmediato.

Todos los datos del seed son ficticios. Los pacientes demo (10, con cédulas inventadas de dígito verificador válido) se cargan cuando exista la tabla `paciente` (M1-01). Los parámetros y rangos de laboratorio del seed son **de ejemplo, no oficiales**; cómo los ajusta el laboratorio: `docs/parametros-laboratorio.md`.

## Estructura

- `src/app`: shell, rutas
- `src/features/<modulo>`: funcionalidades por módulo
- `src/lib`, `src/types`: utilidades y tipos
- `supabase/migrations`, `supabase/tests`: esquema y pruebas pgTAP
- `docs/`: plan y convenciones

## Impresora térmica de 80 mm

El recibo y los turnos se imprimen desde el navegador (`window.print()`): botones **Imprimir recibo** e **Imprimir turnos** al terminar el cobro, y para reimprimir en la ficha del paciente (sección Órdenes). El reporte de cierre de caja usa el mismo papel. Se recomienda Chrome o Edge.

En la PC de Recepción:

1. Instalar el controlador del fabricante y, en las propiedades de la impresora en Windows, elegir papel de **80 mm** (rollo) y activar el corte automático si lo tiene.
2. Imprimir un recibo y, en el diálogo del navegador, abrir **Más ajustes** y configurar:

| Ajuste            | Valor                              |
| ----------------- | ---------------------------------- |
| Destino           | La impresora térmica               |
| Tamaño del papel  | 80 mm (rollo)                      |
| Márgenes          | Ninguno                            |
| Escala            | 100 (predeterminada), no «Ajustar» |
| Encabezado y pie  | Desactivado                        |
| Gráficos de fondo | No hace falta                      |

El navegador recuerda estos valores. Los turnos salen en una página por área; si la impresora no corta entre ellos, revisar la opción de corte por página del controlador.

**Sin impresora**: elegir destino **Guardar como PDF**; el PDF debe salir de 80 mm de ancho.

> **Pendiente de probar en el centro**: la impresión no se ha probado en una impresora térmica real. Si con `window.print()` no sale legible, el plan B es impresión ESC/POS directa (ver `docs/PLAN.md`).

Opcional, para imprimir sin diálogo: abrir Chrome con `--kiosk-printing` en un acceso directo y dejar la térmica como impresora predeterminada.

## CI

`.github/workflows/ci.yml` corre solo en PR (no en push a `main`, ni en borradores): `changes` (filtro de rutas), `rapido` (lint, format, typecheck, Vitest, build, `deno check`, deploy-local), `supabase` (un solo `supabase start`: pgTAP, Vault, tipos, concurrencia y E2E) y `ci-ok`. Cache de npm y Playwright por lockfile y cancelación de ejecuciones obsoletas. `ci-ok` es el check requerido (con "rama al día"). Reglas para minimizar minutos en [CONTRIBUTING.md](CONTRIBUTING.md).

## Despliegue

`.github/workflows/deploy.yml` publica la demo en GitHub Pages, aplica las migraciones y despliega las Edge Functions en Supabase Cloud en cada push a `main`. Secrets y variables requeridos, pasos de preparación, cómo desplegar y cómo revertir: [`docs/despliegue.md`](docs/despliegue.md).

## Instalación local sin internet

Paquete para el servidor del centro (Docker Compose con Supabase autoalojado, TLS en la LAN, frontend estático, migraciones y funciones incluidas): [`docs/instalacion-local.md`](docs/instalacion-local.md). Se prepara con `node deploy/local/preparar-paquete.mjs` y se instala con `deploy/local/instalar.ps1` (Windows) o `instalar.sh`. Respaldos cifrados y restauración: [`docs/respaldos.md`](docs/respaldos.md).
