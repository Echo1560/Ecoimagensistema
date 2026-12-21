// Edge Function `cambiar-usuario` (TITA-246): punto de entrada en Deno. La
// lógica vive en `logica.ts`, sin dependencias de Deno ni de npm, para poder
// probarla con Vitest. Ver docs/cambio-rapido-usuario.md.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { manejar, type ClienteAuth, type ClienteServicio } from './logica.ts'

const SIN_SESION = { persistSession: false, autoRefreshToken: false }

Deno.serve((req) =>
  manejar(req, {
    variable: (nombre) => Deno.env.get(nombre),
    crearClienteServicio: (url, clave) =>
      createClient(url, clave, { auth: SIN_SESION }) as unknown as ClienteServicio,
    crearClienteAuth: (url, clave) =>
      createClient(url, clave, { auth: SIN_SESION }) as unknown as ClienteAuth,
  }),
)
