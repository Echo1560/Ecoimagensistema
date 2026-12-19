import { execSync } from 'node:child_process'

/** URL y clave anónima del Supabase local: variables E2E_* o `supabase status`. */
export function entornoSupabase(): { url: string; clave: string } {
  if (process.env.E2E_BASE_URL && !process.env.E2E_SUPABASE_ANON_KEY) {
    throw new Error(
      'E2E_BASE_URL está definido pero falta E2E_SUPABASE_ANON_KEY: defina la clave anónima para probar la instalación local.',
    )
  }
  // Instalación local ya levantada: la API sale por la misma URL de la web (Caddy).
  if (process.env.E2E_BASE_URL && process.env.E2E_SUPABASE_ANON_KEY) {
    return { url: process.env.E2E_BASE_URL, clave: process.env.E2E_SUPABASE_ANON_KEY }
  }
  let url = process.env.E2E_SUPABASE_URL
  let clave = process.env.E2E_SUPABASE_ANON_KEY
  if (!url || !clave) {
    const estado = execSync('npx --no-install supabase status -o env', {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    const leer = (n: string) => estado.match(new RegExp(`^${n}="?([^"\\r\\n]+)"?`, 'm'))?.[1]
    url ??= leer('API_URL')
    clave ??= leer('ANON_KEY')
  }
  if (!url || !clave) throw new Error('No se pudo leer la URL y la clave de Supabase local.')
  return { url, clave }
}
