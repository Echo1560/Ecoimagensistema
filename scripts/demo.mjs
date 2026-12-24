// Demo local en un comando: `npm run demo` (ver docs/guia-demo.md).
// Enciende Supabase en este PC y abre la app conectada a él. No escribe archivos
// .env: pasa la URL y la clave anónima locales como variables de entorno, que
// tienen prioridad sobre cualquier .env.local.
//   npm run demo                  conserva los datos de la vez anterior
//   npm run demo -- --reiniciar   borra la base local y vuelve a los datos demo
//   npm run demo -- --datos       agrega 3 meses de actividad ficticia (se combina con --reiniciar)
import { execSync, spawn } from 'node:child_process'

// CLI instalado por `npm ci` (fijado en package.json, misma versión que en CI).
const SUPABASE = 'npx --no-install supabase'

function fallar(mensaje) {
  console.error(`\n[demo] ${mensaje}`)
  process.exit(1)
}

function correr(comando, siFalla) {
  try {
    execSync(comando, { stdio: 'inherit' })
  } catch {
    fallar(siFalla)
  }
}

try {
  execSync('docker info', { stdio: 'ignore' })
} catch {
  fallar('Docker no responde. Abra Docker Desktop, espere a que arranque y repita el comando.')
}

console.log('[demo] Encendiendo Supabase local (la primera vez descarga varios GB y tarda)...')
correr(
  `${SUPABASE} start`,
  'Supabase no arrancó. Si arriba dice "port is already allocated", hay otro proyecto de ' +
    'Supabase encendido: vea "Si algo falla" en docs/guia-demo.md.',
)

if (process.argv.includes('--reiniciar')) {
  console.log('[demo] Borrando los datos locales y cargando los datos demo...')
  // --local explícito: este script nunca toca una base en la nube.
  correr(`${SUPABASE} db reset --local`, 'No se pudo reiniciar la base de datos local.')
} else {
  // Si se actualizó el código, aplica las migraciones nuevas sin borrar datos.
  correr(`${SUPABASE} migration up --local`, 'No se pudo actualizar la base de datos local.')
}

if (process.argv.includes('--datos')) {
  console.log('[demo] Cargando 3 meses de actividad ficticia (puede tardar uno o dos minutos)...')
  correr(
    `${SUPABASE} db query --local --file supabase/demo/datos-3-meses.sql`,
    'No se pudieron cargar los datos de 3 meses.',
  )
}

let estado
try {
  estado = execSync(`${SUPABASE} status -o env`, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  })
} catch {
  fallar('No se pudo leer el estado de Supabase local.')
}
const leer = (nombre) => estado.match(new RegExp(`^${nombre}="?([^"\\r\\n]+)"?`, 'm'))?.[1]
const url = leer('API_URL')
const clave = leer('ANON_KEY')
if (!url || !clave) fallar('No se pudo leer la dirección y la clave de Supabase local.')

console.log('\n[demo] Abriendo la app. Para detenerla: Ctrl+C.')
const vite = spawn('npm run dev -- --open', {
  stdio: 'inherit',
  shell: true,
  env: { ...process.env, VITE_SUPABASE_URL: url, VITE_SUPABASE_ANON_KEY: clave },
})
vite.on('exit', (codigo) => process.exit(codigo ?? 0))
