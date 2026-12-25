/// <reference lib="dom" />
import { readFileSync } from 'node:fs'
import AxeBuilder from '@axe-core/playwright'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { entornoSupabase } from './entorno'

// TITA-278: prueba completa del rediseño. Extiende `tema-accesibilidad.spec.ts` a TODAS las rutas
// de `routes.tsx` y a los 4 roles. Se llama `zz-` para correr al final: crea órdenes y cierra una
// caja, y eso cambiaría las líneas base visuales del Panel. Datos 100 % ficticios.
const CLAVE = 'Demo2026!'
const ANCHOS = [1366, 1093, 820, 390]
const PACIENTE = { identificacion: '1340351731', nacimiento: '1975-11-02' }
const BIOMETRIA: [string, string][] = [
  ['WBC', '7.00'],
  ['RBC', '5.00'],
  ['HGB', '14.0'],
  ['HCT', '42.0'],
  ['VCM', '90.0'],
  ['HCM', '30.0'],
  ['CHCM', '33.0'],
  ['PLT', '250'],
  ['NEU', '60'],
  ['LIN', '30'],
  ['MON', '6'],
  ['EOS', '3'],
  ['BAS', '1'],
]

type Cuenta = 'admin' | 'dueno' | 'recepcion' | 'laboratorio' | 'ecografia'
const PERSONAL: Cuenta[] = ['admin', 'dueno', 'recepcion', 'laboratorio']
const ADMIN_DUENO: Cuenta[] = ['admin', 'dueno']
const VENTANILLA: Cuenta[] = ['admin', 'dueno', 'recepcion']
const TECNICA: Cuenta[] = ['admin', 'dueno', 'laboratorio', 'ecografia']

/** `ruta` es el `path` de routes.tsx; `cuentas` vacío = pantalla sin sesión. */
const RUTAS: { ruta: string; titulo: string | RegExp; cuentas: Cuenta[] }[] = [
  { ruta: '/login', titulo: 'Ecoimagen Rocafuerte', cuentas: [] },
  { ruta: '/bloqueo', titulo: 'Sesión bloqueada', cuentas: [] },
  { ruta: '/r/:token', titulo: /Ecoimagen/i, cuentas: [] },
  { ruta: '/', titulo: 'Inicio', cuentas: [...PERSONAL, 'ecografia'] },
  { ruta: '*', titulo: 'Inicio', cuentas: ['admin'] },
  { ruta: '/sala', titulo: 'Llamando', cuentas: VENTANILLA },
  { ruta: '/cuenta', titulo: 'Mi cuenta', cuentas: PERSONAL },
  { ruta: '/recepcion', titulo: 'Recepción', cuentas: VENTANILLA },
  { ruta: '/turnos', titulo: 'Turnos del día', cuentas: VENTANILLA },
  { ruta: '/catalogo', titulo: 'Catálogo de servicios', cuentas: VENTANILLA },
  { ruta: '/caja', titulo: 'Caja', cuentas: VENTANILLA },
  { ruta: '/egresos', titulo: /^(Egresos e ingresos|Caja chica)$/, cuentas: VENTANILLA },
  { ruta: '/agenda', titulo: 'Agenda de citas', cuentas: PERSONAL },
  { ruta: '/estudios', titulo: 'Estudios', cuentas: TECNICA },
  { ruta: '/bandeja', titulo: 'Bandeja de trabajo', cuentas: TECNICA },
  { ruta: '/inventario', titulo: 'Inventario', cuentas: TECNICA },
  { ruta: '/laboratorio/:estudioId', titulo: 'Resultados de laboratorio', cuentas: PERSONAL },
  {
    ruta: '/informe/:estudioId',
    titulo: 'Informe del estudio',
    cuentas: [...VENTANILLA, 'ecografia'],
  },
  { ruta: '/configuracion/centro', titulo: 'Datos del centro', cuentas: PERSONAL },
  { ruta: '/pacientes/:pacienteId/historial', titulo: 'Historial del paciente', cuentas: TECNICA },
  { ruta: '/_ui', titulo: 'Componentes base', cuentas: ['admin'] },
  { ruta: '/usuarios', titulo: 'Usuarios', cuentas: ['admin', 'dueno'] },
  { ruta: '/configuracion/limites-criticos', titulo: /Límites críticos/, cuentas: ['admin'] },
  { ruta: '/auditoria', titulo: 'Auditoría', cuentas: ['admin'] },
  { ruta: '/configuracion/importar', titulo: 'Importar desde Excel', cuentas: ADMIN_DUENO },
  { ruta: '/panel', titulo: 'Panel del negocio', cuentas: ADMIN_DUENO },
  { ruta: '/medicos', titulo: 'Médicos solicitantes', cuentas: ADMIN_DUENO },
  { ruta: '/reporte-medicos', titulo: 'Reporte por médico', cuentas: ADMIN_DUENO },
  { ruta: '/criticos', titulo: 'Valores críticos de hoy', cuentas: ADMIN_DUENO },
  { ruta: '/estado-resultados', titulo: 'Estado de resultados', cuentas: ADMIN_DUENO },
  { ruta: '/alertas', titulo: 'Alertas de inventario', cuentas: ADMIN_DUENO },
  { ruta: '/proveedores', titulo: 'Proveedores', cuentas: ADMIN_DUENO },
  { ruta: '/recetas', titulo: 'Receta de insumos por servicio', cuentas: ADMIN_DUENO },
  { ruta: '/plantillas-informe', titulo: 'Plantillas de informe', cuentas: ADMIN_DUENO },
]

const datos = { lab: 0, eco: 0, paciente: 0, token: '' }

const direccion = (ruta: string) =>
  ruta === '*'
    ? '/no-existe'
    : ruta
        .replace(':token', datos.token)
        .replace('/laboratorio/:estudioId', `/laboratorio/${datos.lab}`)
        .replace('/informe/:estudioId', `/informe/${datos.eco}`)
        .replace(':pacienteId', String(datos.paciente))

async function api(cuenta: Cuenta): Promise<SupabaseClient> {
  const { url, clave } = entornoSupabase()
  const c = createClient(url, clave, { auth: { persistSession: false } })
  const { error } = await c.auth.signInWithPassword({
    email: `${cuenta}@ejemplo.test`,
    password: CLAVE,
  })
  expect(error).toBeNull()
  return c
}

async function rpc<T>(c: SupabaseClient, nombre: string, args?: object): Promise<T> {
  const { data, error } = await c.rpc(nombre, args)
  expect(error, `${nombre}: ${error?.message}`).toBeNull()
  return data as T
}

/** Orden pagada por transferencia (no mueve el efectivo) con el estudio ya iniciado. */
async function estudioIniciado(servicio: string): Promise<{ id: number; orden: number }> {
  const c = await api('admin')
  const caja = await rpc<{ sesion_id: number; estado: string } | null>(c, 'caja_actual')
  if (!caja) await rpc(c, 'abrir_caja', { p_fondo_inicial: 50 })
  else if (caja.estado === 'CERRADA')
    await rpc(c, 'reabrir_caja', { p_sesion_id: caja.sesion_id, p_motivo: 'Prueba e2e' })
  const s = await c.from('servicio').select('id').eq('codigo', servicio).single()
  const orden = await rpc<{ orden_id: number }>(c, 'crear_orden', {
    p_paciente_id: datos.paciente,
    p_servicios: [s.data!.id],
    p_origen: 'VENTANILLA',
  })
  const o = await c.from('orden').select('total').eq('id', orden.orden_id).single()
  await rpc(c, 'registrar_pagos', {
    p_orden_id: orden.orden_id,
    p_pagos: [{ metodo: 'TRANSFERENCIA', monto: o.data!.total, referencia: 'E2E-U9' }],
  })
  const e = await c.from('estudio').select('id').eq('orden_id', orden.orden_id).single()
  await rpc(c, 'cambiar_estado', { p_estudio_id: e.data!.id, p_estado: 'EN_PROCESO' })
  return { id: e.data!.id as number, orden: orden.orden_id }
}

// Un estudio de laboratorio y uno de ecografía firmados, para que sus pantallas tengan contenido.
test.beforeAll(async () => {
  const admin = await api('admin')
  const p = await admin
    .from('paciente')
    .select('id')
    .eq('identificacion', PACIENTE.identificacion)
    .single()
  datos.paciente = p.data!.id as number

  const lab = await estudioIniciado('LAB-BH')
  const laboratorio = await api('laboratorio')
  await rpc(laboratorio, 'guardar_resultados', {
    p_estudio_id: lab.id,
    p_resultados: BIOMETRIA.map(([codigo, valor]) => ({ codigo, valor })),
  })
  await rpc(laboratorio, 'cambiar_estado', { p_estudio_id: lab.id, p_estado: 'POR_VALIDAR' })
  await rpc(laboratorio, 'validar_estudio', { p_estudio_id: lab.id })
  datos.lab = lab.id

  const eco = await estudioIniciado('ECO-ABD')
  const ecografia = await api('ecografia')
  await rpc(ecografia, 'guardar_informe_imagen', {
    p_estudio_id: eco.id,
    p_plantilla_id: null,
    p_titulo: 'Ecografía de abdomen',
    p_secciones: [{ titulo: 'Hígado', texto: 'Tamaño y ecogenicidad normales.' }],
    p_conclusion: 'Sin alteraciones.',
  })
  await rpc(ecografia, 'cambiar_estado', { p_estudio_id: eco.id, p_estado: 'POR_VALIDAR' })
  await rpc(ecografia, 'validar_estudio', { p_estudio_id: eco.id })
  datos.eco = eco.id

  const enlace = await rpc<{ token: string }>(admin, 'crear_enlace_resultado', {
    p_orden_id: lab.orden,
  })
  datos.token = enlace.token
})

test('el recorrido incluye todas las rutas de routes.tsx', () => {
  const fuente = readFileSync('src/app/routes.tsx', 'utf8')
  const declaradas = [...fuente.matchAll(/<Route\s[^>]*?\bpath=(?:"|\{['"`])([^"'`]+)/g)].map(
    ([, r]) => (r === '*' || r.startsWith('/') ? r : `/${r}`),
  )
  if (/<Route\s+index\b/.test(fuente)) declaradas.push('/')
  expect(RUTAS.map((r) => r.ruta).sort()).toEqual(declaradas.sort())
})

/**
 * Deja la app sin internet (todo lo que no sea ella o Supabase se corta) y anota lo que se intentó
 * pedir fuera, los errores de consola y las excepciones.
 */
async function vigilar(page: Page, baseURL: string) {
  const permitidos = [new URL(baseURL).host, new URL(entornoSupabase().url).host]
  const fallos: string[] = []
  const ajena = (url: string) => {
    const u = new URL(url)
    return /^(https?|wss?):$/.test(u.protocol) && !permitidos.includes(u.host)
  }
  await page.context().route('**/*', (ruta) => {
    const url = ruta.request().url()
    if (!ajena(url)) return ruta.continue()
    fallos.push(`${page.url()}: solicitud externa ${url}`)
    return ruta.abort()
  })
  page.on('websocket', (ws) => {
    if (ajena(ws.url())) fallos.push(`${page.url()}: websocket externo ${ws.url()}`)
  })
  page.on('console', (m) => {
    if (m.type() === 'error') fallos.push(`${page.url()}: consola: ${m.text()}`)
  })
  page.on('pageerror', (e) => fallos.push(`${page.url()}: excepción: ${e.message}`))
  return fallos
}

async function entrar(page: Page, cuenta: Cuenta) {
  await page.goto('/#/login')
  await page.getByLabel('Correo').fill(`${cuenta}@ejemplo.test`)
  await page.getByLabel('Contraseña').fill(CLAVE)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: 'Inicio' })).toBeVisible()
}

async function abrir(page: Page, ruta: string, titulo: string | RegExp) {
  await page.goto(`/#${ruta}`)
  await expect(
    page.getByRole('heading', { name: titulo, exact: true, level: 1 }).first(),
  ).toBeVisible()
  await page.waitForLoadState('networkidle')
}

const fijarNoche = (page: Page, noche: boolean) =>
  page.evaluate((n) => document.documentElement.classList.toggle('dark', n), noche)

const violaciones = async (page: Page) => {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
  return r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
}

/** Axe (claro y noche), movimiento reducido, sin internet y desborde en los cuatro anchos. */
async function revisar(page: Page, donde: string) {
  for (const noche of [false, true]) {
    await fijarNoche(page, noche)
    expect.soft(await violaciones(page), `axe ${donde} (${noche ? 'noche' : 'claro'})`).toEqual([])
  }
  await fijarNoche(page, false)

  const estado = await page.evaluate(async () => {
    await document.fonts.ready
    const aMs = (s: string) =>
      s.split(',').map((x) => (x.trim().endsWith('ms') ? parseFloat(x) : parseFloat(x) * 1000))
    return {
      tipografia: document.fonts.check('16px "Inter Variable"'),
      conMovimiento: Array.from(document.querySelectorAll<HTMLElement>('body *'))
        .filter((el) => {
          const c = getComputedStyle(el)
          return [...aMs(c.animationDuration), ...aMs(c.transitionDuration)].some((d) => d > 1)
        })
        .slice(0, 5)
        .map((el) => `${el.tagName}.${el.getAttribute('class')}`),
    }
  })
  expect.soft(estado.tipografia, `tipografía ${donde}`).toBe(true)
  expect.soft(estado.conMovimiento, `movimiento reducido ${donde}`).toEqual([])

  for (const width of ANCHOS) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 768 })
    // Con espera: la barra superior cambia de forma un instante después que la ventana.
    await expect
      .soft(async () => {
        const desborde = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        )
        expect(desborde, `desborde ${donde} a ${width} px`).toBeLessThanOrEqual(0)
      })
      .toPass({ timeout: 3_000 })
    // En el celular cambia la estructura (barra y tablas en tarjetas): axe otra vez.
    if (width === 390) expect.soft(await violaciones(page), `axe ${donde} (390 px)`).toEqual([])
  }
  await page.setViewportSize({ width: 1366, height: 768 })
}

test.describe('recorrido completo', () => {
  test.use({ viewport: { width: 1366, height: 768 } })

  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
  })

  test('sin sesión', async ({ page, baseURL }) => {
    const fallos = await vigilar(page, baseURL!)
    for (const r of RUTAS.filter((x) => x.cuentas.length === 0)) {
      await test.step(r.ruta, async () => {
        await abrir(page, direccion(r.ruta), r.titulo)
        await revisar(page, r.ruta)
      })
    }
    expect(fallos).toEqual([])
  })

  for (const cuenta of [...PERSONAL, 'ecografia' as const]) {
    test(`como ${cuenta}`, async ({ page, baseURL }) => {
      test.setTimeout(300_000)
      const fallos = await vigilar(page, baseURL!)
      await entrar(page, cuenta)
      for (const r of RUTAS.filter((x) => x.cuentas.includes(cuenta))) {
        await test.step(r.ruta, async () => {
          await abrir(page, direccion(r.ruta), r.titulo)
          await revisar(page, `${r.ruta} como ${cuenta}`)
        })
      }
      // Los iconos van dentro de la app: se ven aunque no haya internet.
      await expect(page.getByRole('banner').locator('svg').first()).toBeVisible()
      expect(fallos).toEqual([])
    })
  }
})

/** Avanza con Tab hasta que el control tiene el foco: si no se llega con el teclado, falla. */
async function tabHasta(page: Page, destino: Locator) {
  await expect(destino).toBeVisible()
  for (let i = 0; i < 80; i++) {
    if (await destino.evaluate((el) => el === document.activeElement)) return
    await page.keyboard.press('Tab')
  }
  await expect(destino).toBeFocused()
}

// El cobro solo con teclado ya lo prueba `ventanilla-cobro.spec.ts`.
test.describe('solo teclado', () => {
  test.use({ viewport: { width: 1366, height: 768 } })

  test('resultados: ingresar, enviar a validar y firmar', async ({ page }) => {
    const { id } = await estudioIniciado('LAB-BH')
    await entrar(page, 'laboratorio')
    await abrir(page, `/laboratorio/${id}`, 'Resultados de laboratorio')
    await page.locator('#res-WBC').focus()
    for (const [codigo, valor] of BIOMETRIA) {
      await expect(page.locator(`#res-${codigo}`)).toBeFocused()
      await page.keyboard.type(valor)
      await page.keyboard.press('Enter')
    }
    await tabHasta(page, page.getByRole('button', { name: 'Guardar y enviar a validar' }))
    await page.keyboard.press('Enter')
    const firmar = page.getByRole('button', { name: 'Validar y firmar' })
    await tabHasta(page, firmar)
    await page.keyboard.press('Enter')
    await expect(page.getByText('Estudio validado y completado.')).toBeVisible()
  })

  test('arqueo: contar, cerrar la caja y confirmar', async ({ page }) => {
    await estudioIniciado('LAB-GLU') // deja la caja del administrador abierta
    await entrar(page, 'admin')
    await abrir(page, '/caja', 'Caja')
    const arqueo = page.getByRole('form', { name: 'Arqueo de caja' })
    await arqueo.getByRole('textbox').first().focus()
    await page.keyboard.type('1')
    await page.keyboard.press('Enter')
    await expect(arqueo.getByRole('textbox').nth(1)).toBeFocused()
    await tabHasta(page, page.getByRole('button', { name: 'Cerrar caja' }))
    await page.keyboard.press('Enter')
    await expect(page.getByRole('button', { name: 'Volver a contar' })).toBeFocused()
    await tabHasta(page, page.getByRole('button', { name: 'Sí, cerrar caja' }))
    await page.keyboard.press('Enter')
    await expect(page.getByRole('button', { name: 'Imprimir reporte (80 mm)' })).toBeVisible()
  })
})

// El papel no depende del tema: con `print` emulado, claro y noche dan la misma imagen, en blanco.
test.describe('impresiones en claro y noche', () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    // El diálogo de impresión no existe en la prueba: lo marcado para imprimir se queda marcado.
    await page.addInitScript(() => {
      window.print = () => {
        const marcados = document.querySelectorAll('.a-imprimir')
        setTimeout(() => marcados.forEach((e) => e.classList.add('a-imprimir')))
      }
    })
    await entrar(page, 'admin')
  })

  async function revisarPapel(page: Page, contiene: string | RegExp) {
    const papel = page.locator('.a-imprimir')
    await page.emulateMedia({ media: 'print', reducedMotion: 'reduce' })
    await expect(papel.first()).toBeVisible()
    await expect(papel.first()).toContainText(contiene)
    const fotos: Buffer[] = []
    for (const noche of [false, true]) {
      await fijarNoche(page, noche)
      const colores = await page.evaluate(() => {
        const c = getComputedStyle(document.body)
        return [c.backgroundColor, c.color]
      })
      expect(colores).toEqual(['rgb(255, 255, 255)', 'rgb(0, 0, 0)'])
      fotos.push(await page.screenshot({ fullPage: true, animations: 'disabled' }))
      await test.info().attach(`papel-${noche ? 'noche' : 'claro'}`, {
        body: fotos.at(-1)!,
        contentType: 'image/png',
      })
    }
    expect(fotos[0].equals(fotos[1]), 'el papel cambia con el tema').toBe(true)
    await page.emulateMedia({ media: 'screen', reducedMotion: 'reduce' })
  }

  async function ordenesDelPaciente(page: Page) {
    await abrir(page, '/recepcion', 'Recepción')
    await page.locator('#busqueda-paciente').fill(PACIENTE.identificacion)
    await page.keyboard.press('Enter')
    await expect(page.getByRole('article', { name: 'Ficha del paciente' })).toBeVisible()
  }

  test('recibo', async ({ page }) => {
    await ordenesDelPaciente(page)
    await page.getByRole('button', { name: 'Imprimir recibo' }).first().click()
    await revisarPapel(page, /Recibo/i)
  })

  test('tickets de turno', async ({ page }) => {
    await ordenesDelPaciente(page)
    await page.getByRole('button', { name: 'Imprimir turnos' }).first().click()
    await revisarPapel(page, /Turno/i)
  })

  test('cierre de caja', async ({ page }) => {
    await abrir(page, '/caja', 'Caja')
    await page.getByRole('button', { name: 'Imprimir reporte (80 mm)' }).first().click()
    await revisarPapel(page, /Efectivo/i)
  })

  test('informe de laboratorio', async ({ page }) => {
    await abrir(page, `/laboratorio/${datos.lab}`, 'Resultados de laboratorio')
    await page.getByRole('button', { name: 'Imprimir informe' }).click()
    await revisarPapel(page, 'DEMO-LAB-0001')
  })

  test('informe de imagen', async ({ page }) => {
    await abrir(page, `/informe/${datos.eco}`, 'Informe del estudio')
    await page.getByRole('button', { name: 'Imprimir informe' }).click()
    await revisarPapel(page, 'Sin alteraciones.')
  })

  test('estado de resultados', async ({ page }) => {
    await abrir(page, '/estado-resultados', 'Estado de resultados')
    await page.getByRole('button', { name: /^Imprimir/ }).click()
    await revisarPapel(page, /Utilidad/i)
  })

  test('lista de reposición', async ({ page }) => {
    await abrir(page, '/alertas', 'Alertas de inventario')
    await page.getByRole('button', { name: 'Imprimir lista' }).click()
    await revisarPapel(page, /reposición/i)
  })
})
