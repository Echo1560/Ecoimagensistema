// Prepara el paquete de instalación local. Se ejecuta UNA vez, en una máquina
// CON internet y con Node 22+ y Docker; el resultado se copia al servidor del centro.
//
//   node deploy/local/preparar-paquete.mjs [--sin-imagenes]
//
// Deja en deploy/local/:
//   frontend/     la app compilada, con marcadores de URL y anon key (los cambia `instalar`)
//   funciones/    cada Edge Function empaquetada con sus dependencias (sin descargar nada después)
//   imagenes.tar  las imágenes de Docker (con --sin-imagenes se omite; el servidor las bajaría de internet)
import { spawnSync } from 'node:child_process'
import {
  cpSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
  existsSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const aqui = dirname(fileURLToPath(import.meta.url))
const raiz = join(aqui, '..', '..')
const sinImagenes = process.argv.includes('--sin-imagenes')
const win = process.platform === 'win32'

function ejecutar(cmd, args, opciones = {}) {
  const r = spawnSync(cmd, args, { stdio: 'inherit', shell: win, cwd: raiz, ...opciones })
  if (r.status !== 0) {
    console.error(`Falló: ${cmd} ${args.join(' ')}`)
    process.exit(r.status ?? 1)
  }
}

// 1) Frontend con marcadores. VITE_* se incrusta al compilar; `instalar` los reemplaza.
console.log('\n== Frontend ==')
ejecutar('npm', ['run', 'build'], {
  env: {
    ...process.env,
    VITE_SUPABASE_URL: 'https://eco-origen.placeholder',
    VITE_SUPABASE_ANON_KEY: 'ECO_ANON_KEY_PLACEHOLDER',
  },
})
rmSync(join(aqui, 'frontend'), { recursive: true, force: true })
cpSync(join(raiz, 'dist'), join(aqui, 'frontend'), { recursive: true })

// 2) Edge Functions: un solo archivo por función, con supabase-js dentro.
console.log('\n== Edge Functions ==')
const destFunciones = join(aqui, 'funciones')
rmSync(destFunciones, { recursive: true, force: true })
const origen = join(raiz, 'supabase', 'functions')
for (const e of readdirSync(origen, { withFileTypes: true })) {
  if (!e.isDirectory() || !existsSync(join(origen, e.name, 'index.ts'))) continue
  const salida = join(destFunciones, e.name, 'index.ts')
  mkdirSync(dirname(salida), { recursive: true })
  ejecutar('npx', [
    '--yes',
    'deno@2.9.6',
    'bundle',
    '--platform',
    'deno',
    '--output',
    salida,
    join(origen, e.name, 'index.ts'),
  ])
}
// El servicio principal vive aparte (functions-main/) para que no se pise con una función.

// 3) Imágenes de Docker.
if (!sinImagenes) {
  console.log('\n== Imágenes de Docker ==')
  const compose = readFileSync(join(aqui, 'docker-compose.yml'), 'utf8')
  const imagenes = [...compose.matchAll(/^\s+\w+: &img-\w+ (\S+)$/gm)].map((m) => m[1])
  if (imagenes.length === 0) throw new Error('No encontré imágenes en docker-compose.yml')
  for (const i of imagenes) ejecutar('docker', ['pull', i])
  ejecutar('docker', ['save', '-o', join(aqui, 'imagenes.tar'), ...imagenes])
}

writeFileSync(join(aqui, 'VERSION'), `${new Date().toISOString()}\n`)
console.log(
  '\nPaquete listo en deploy/local/. Copie esa carpeta, más supabase/migrations, supabase/seed.sql, supabase/demo y scripts/, al servidor (ver docs/instalacion-local.md).',
)
