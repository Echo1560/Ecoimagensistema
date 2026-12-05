// Edge Function `limpiar-adjuntos` (TITA-194): punto de entrada en Deno.
// La lógica vive en `logica.ts`, sin dependencias de Deno ni de npm, para poder
// probarla con Vitest (`logica.test.ts`).
import { createClient } from 'npm:@supabase/supabase-js@2'
import { manejar, type ClienteLimpieza } from './logica.ts'

Deno.serve((req) =>
  manejar(req, {
    variable: (nombre) => Deno.env.get(nombre),
    crearCliente: (url, clave) =>
      createClient(url, clave, {
        auth: { persistSession: false, autoRefreshToken: false },
      }) as unknown as ClienteLimpieza,
  }),
)
