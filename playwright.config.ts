import { defineConfig, devices } from '@playwright/test'
import { entornoSupabase } from './e2e/entorno'

// E2E del flujo completo (M7-07). Necesita Supabase local encendido (`supabase start`):
// la URL y la clave salen de `supabase status` o de E2E_SUPABASE_URL / E2E_SUPABASE_ANON_KEY.
// Con E2E_BASE_URL se prueba una instalación ya levantada (p. ej. la local con Caddy, M7-02):
// no se arranca Vite y se acepta su certificado interno (la confianza en la CA se prueba aparte).
const BASE_EXTERNA = process.env.E2E_BASE_URL
const PUERTO = Number(process.env.E2E_PUERTO ?? 5199)
const { url, clave } = BASE_EXTERNA ? { url: '', clave: '' } : entornoSupabase()

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.ts',
  // Un solo flujo largo con estado compartido en la BD: nada en paralelo.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 10_000 },
  // Líneas base visuales (R8): una carpeta por sistema operativo, el render cambia entre ellos.
  snapshotPathTemplate: '{testDir}/lineas-base/{platform}/{arg}{ext}',
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: BASE_EXTERNA ?? `http://localhost:${PUERTO}`,
    ignoreHTTPSErrors: Boolean(BASE_EXTERNA),
    locale: 'es-EC',
    timezoneId: 'America/Guayaquil',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: BASE_EXTERNA
    ? undefined
    : {
        command: `npm run dev -- --port ${PUERTO} --strictPort`,
        url: `http://localhost:${PUERTO}`,
        reuseExistingServer: false,
        timeout: 60_000,
        env: { VITE_SUPABASE_URL: url, VITE_SUPABASE_ANON_KEY: clave },
      },
})
