// Edge Function `url-archivo-estudio` (M3-02): punto de entrada en Deno.
// La lógica vive en `logica.ts`, sin dependencias de Deno ni de npm, para poder
// probarla con Vitest (`logica.test.ts`).
import { createClient } from 'npm:@supabase/supabase-js@2'
import { manejar, type ClienteServicio, type ClienteUsuario } from './logica.ts'

const SIN_SESION = { persistSession: false, autoRefreshToken: false }

Deno.serve((req) =>
  manejar(req, {
    variable: (nombre) => Deno.env.get(nombre),
    crearClienteUsuario: (url, anonKey, authorization) =>
      createClient(url, anonKey, {
        auth: SIN_SESION,
        global: { headers: { Authorization: authorization } },
      }) as unknown as ClienteUsuario,
    crearClienteServicio: (url, serviceKey) =>
      createClient(url, serviceKey, { auth: SIN_SESION }) as unknown as ClienteServicio,
  }),
)
