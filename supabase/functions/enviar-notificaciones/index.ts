// Edge Function `enviar-notificaciones` (M6-01, TITA-173): punto de entrada en
// Deno. La lógica vive en `logica.ts`, sin dependencias de Deno ni de npm, para
// poder probarla con Vitest (`logica.test.ts`). Ver docs/notificaciones.md.
import { manejar } from './logica.ts'

Deno.serve((req) =>
  manejar(req, {
    variable: (nombre) => Deno.env.get(nombre),
    fetch: (url, init) => fetch(url, init),
  }),
)
