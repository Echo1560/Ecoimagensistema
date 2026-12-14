// Edge Function `resultados-paciente` (M6-02, TITA-174): punto de entrada en
// Deno. La lógica vive en `logica.ts`, sin dependencias de Deno ni de npm, para
// poder probarla con Vitest (`logica.test.ts`). Ver docs/enlace-resultados.md.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { manejar, type ClientePublico, type ClienteServicio } from './logica.ts'

const SIN_SESION = { persistSession: false, autoRefreshToken: false }

Deno.serve((req) =>
  manejar(req, {
    variable: (nombre) => Deno.env.get(nombre),
    crearClientePublico: (url, anonKey) =>
      createClient(url, anonKey, { auth: SIN_SESION }) as unknown as ClientePublico,
    crearClienteServicio: (url, serviceKey) =>
      createClient(url, serviceKey, { auth: SIN_SESION }) as unknown as ClienteServicio,
  }),
)
