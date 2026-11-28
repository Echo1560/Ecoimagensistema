// Edge Function `admin-usuarios` (M0-07): punto de entrada en Deno.
// La lógica (validación, permisos, acciones) vive en `logica.ts`, sin dependencias
// de Deno ni de npm, para poder probarla con Vitest (`logica.test.ts`).
import { createClient } from 'npm:@supabase/supabase-js@2'
import { manejar, type ClienteAdmin } from './logica.ts'

Deno.serve((req) =>
  manejar(req, {
    variable: (nombre) => Deno.env.get(nombre),
    crearCliente: (url, clave, cabeceras) =>
      createClient(url, clave, {
        auth: { persistSession: false, autoRefreshToken: false },
        global: { headers: cabeceras ?? {} },
      }) as unknown as ClienteAdmin,
  }),
)
