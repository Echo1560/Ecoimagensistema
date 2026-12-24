/// <reference lib="dom" />
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

// TITA-275: inventario y mantenimientos con el mismo patrón. No mueve stock y deja cada registro
// como estaba: `tema-accesibilidad` compara después las capturas de Catálogo e Inventario.
const CLAVE = 'Demo2026!'
const ANCHOS = [1366, 1093, 820, 390]

test.use({ actionTimeout: 10_000 })

async function entrar(page: Page, tema = 'claro') {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.addInitScript((t) => window.localStorage.setItem('ecoimagen.tema', t), tema)
  await page.goto('/#/login')
  await page.getByLabel('Correo').fill('admin@ejemplo.test')
  await page.getByLabel('Contraseña').fill(CLAVE)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: 'Inicio' })).toBeVisible()
}

async function ir(page: Page, ruta: string, titulo: string) {
  await page.waitForLoadState('networkidle')
  await page.goto(`/#${ruta}`)
  await expect(page.getByRole('heading', { name: titulo, level: 1 })).toBeVisible()
  await page.waitForLoadState('networkidle')
}

/** Con reintento: tras cambiar el ancho, la barra superior tarda un pintado en reacomodarse. */
async function sinDesborde(page: Page, donde: string) {
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const sobra = (e: Element | null) => (e ? e.scrollWidth - e.clientWidth : 0)
          return Math.max(
            sobra(document.documentElement),
            sobra(document.querySelector('[role="dialog"]')),
          )
        }),
      { message: donde, timeout: 3_000 },
    )
    .toBeLessThanOrEqual(0)
}

async function sinViolaciones(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([])
}

const pulsar = (nombre: string | RegExp) => (page: Page) =>
  page.getByRole('button', { name: nombre }).first().click()

const PANTALLAS: {
  nombre: string
  ruta: string
  titulo: string
  /** Deja la pantalla con datos antes de medir. */
  preparar?: (page: Page) => Promise<void>
  dialogo?: (page: Page) => Promise<void>
}[] = [
  {
    nombre: 'Inventario e ingreso',
    ruta: '/inventario',
    titulo: 'Inventario',
    dialogo: pulsar(/^Ingresar mercadería de/),
  },
  {
    nombre: 'Kardex',
    ruta: '/inventario',
    titulo: 'Inventario',
    dialogo: async (page) => {
      await page
        .getByRole('button', { name: /^Más acciones de/ })
        .first()
        .click()
      await page.getByRole('menuitem', { name: 'Ver kardex' }).click()
      await expect(page.getByRole('dialog').getByRole('table')).toBeVisible()
    },
  },
  { nombre: 'Alertas', ruta: '/alertas', titulo: 'Alertas de inventario' },
  {
    nombre: 'Recetas',
    ruta: '/recetas',
    titulo: 'Receta de insumos por servicio',
    preparar: async (page) => {
      const servicio = page.getByLabel('Servicio', { exact: true })
      const opcion = servicio.locator('option', { hasText: 'LAB-GLU' })
      await servicio.selectOption(await opcion.getAttribute('value'))
      await expect(page.getByRole('table', { name: 'Receta del servicio' })).toBeVisible()
    },
    dialogo: pulsar('Agregar insumo'),
  },
  {
    nombre: 'Proveedores',
    ruta: '/proveedores',
    titulo: 'Proveedores',
    dialogo: pulsar('Nuevo proveedor'),
  },
  {
    nombre: 'Catálogo',
    ruta: '/catalogo',
    titulo: 'Catálogo de servicios',
    dialogo: pulsar('Nuevo servicio'),
  },
  {
    nombre: 'Perfiles',
    ruta: '/catalogo',
    titulo: 'Catálogo de servicios',
    preparar: async (page) => {
      const pestana = page.getByRole('tab', { name: 'Perfiles de laboratorio' })
      await pestana.click()
      await expect(page.getByRole('table', { name: 'Perfiles de laboratorio' })).toBeVisible()
    },
    dialogo: pulsar('Nuevo perfil'),
  },
  {
    nombre: 'Médicos',
    ruta: '/medicos',
    titulo: 'Médicos solicitantes',
    dialogo: pulsar('Nuevo médico'),
  },
  {
    nombre: 'Plantillas',
    ruta: '/plantillas-informe',
    titulo: 'Plantillas de informe',
    dialogo: pulsar('Nueva plantilla'),
  },
]

for (const p of PANTALLAS) {
  for (const tema of ['claro', 'noche'] as const) {
    test(`${p.nombre}: sin desborde ni violaciones AA (${tema})`, async ({ page }) => {
      await page.setViewportSize({ width: 1366, height: 768 })
      await entrar(page, tema)
      await ir(page, p.ruta, p.titulo)
      await p.preparar?.(page)
      for (const width of ANCHOS) {
        await page.setViewportSize({ width, height: 844 })
        await sinDesborde(page, `a ${width} px`)
        if (width === 1366 || width === 390) await sinViolaciones(page)
      }
      if (!p.dialogo) return
      await p.dialogo(page)
      await expect(page.getByRole('dialog')).toBeVisible()
      await sinViolaciones(page)
      for (const width of ANCHOS) {
        await page.setViewportSize({ width, height: 844 })
        await sinDesborde(page, `diálogo a ${width} px`)
      }
      await page.keyboard.press('Escape')
      await expect(page.getByRole('dialog')).toHaveCount(0)
    })
  }
}

test('un formulario con cambios pide confirmación al cerrarse; sin cambios, se cierra', async ({
  page,
}) => {
  await entrar(page)
  await ir(page, '/proveedores', 'Proveedores')
  const nuevo = page.getByRole('button', { name: 'Nuevo proveedor' })
  const dialogo = page.getByRole('dialog')
  const pregunta = page.getByRole('alertdialog', { name: '¿Cerrar sin guardar?' })
  const nombre = page.getByLabel('Nombre', { exact: true })

  const cierres: [string, () => Promise<void>][] = [
    ['Esc', () => page.keyboard.press('Escape')],
    ['clic fuera', () => page.mouse.click(5, 400)],
    ['Cancelar', () => dialogo.getByRole('button', { name: 'Cancelar' }).click()],
    ['X', () => dialogo.getByRole('button', { name: 'Cerrar' }).click()],
  ]
  for (const [forma, cerrar] of cierres) {
    await test.step(forma, async () => {
      await nuevo.click()
      await expect(nombre).toBeFocused()
      await cerrar()
      await expect(dialogo).toHaveCount(0)
      await expect(nuevo).toBeFocused()

      await nuevo.click()
      await nombre.fill('Proveedor a medias')
      await cerrar()
      await expect(pregunta).toBeVisible()
      await pregunta.getByRole('button', { name: 'Seguir editando' }).click()
      await expect(pregunta).toHaveCount(0)
      await expect(nombre).toHaveValue('Proveedor a medias')
      await cerrar()
      await pregunta.getByRole('button', { name: 'Sí, descartar' }).click()
      await expect(dialogo).toHaveCount(0)
      await expect(nuevo).toBeFocused()
    })
  }
  await expect(page.getByText('Proveedor a medias')).toHaveCount(0)
})

test('filtrar no pierde el foco y anuncia el número de resultados', async ({ page }) => {
  await entrar(page)
  for (const [ruta, titulo, campo, texto, anuncio] of [
    ['/inventario', 'Inventario', 'Buscar insumo', 'zzz', '0 insumos'],
    ['/proveedores', 'Proveedores', 'Buscar proveedor', 'zzz', '0 proveedores'],
    ['/catalogo', 'Catálogo de servicios', 'Buscar servicio', 'glucosa', '1 servicio'],
    ['/medicos', 'Médicos solicitantes', 'Buscar médico', 'zzz', '0 médicos'],
    ['/plantillas-informe', 'Plantillas de informe', 'Buscar plantilla', 'zzz', '0 plantillas'],
  ] as const) {
    await ir(page, ruta, titulo)
    const buscador = page.getByLabel(campo)
    await buscador.click()
    await page.keyboard.type(texto, { delay: 60 })
    await expect(page.getByRole('search').getByRole('status')).toHaveText(anuncio)
    await expect(buscador).toBeFocused()
    await expect(buscador).toHaveValue(texto)
    await page.getByRole('button', { name: 'Limpiar filtros' }).first().click()
    await expect(buscador).toHaveValue('')
    await expect(buscador).toBeFocused()
  }
})

test('«Deshacer» deja el registro como estaba', async ({ page }) => {
  await entrar(page)
  const casos: [
    ruta: string,
    titulo: string,
    boton: RegExp,
    preparar?: (typeof PANTALLAS)[0]['preparar'],
  ][] = [
    ['/catalogo', 'Catálogo de servicios', /^Desactivar /],
    ['/proveedores', 'Proveedores', /^Desactivar a /],
    ['/plantillas-informe', 'Plantillas de informe', /^Desactivar /],
    [
      '/recetas',
      'Receta de insumos por servicio',
      /^Desactivar /,
      PANTALLAS.find((p) => p.ruta === '/recetas')!.preparar,
    ],
  ]
  for (const [ruta, titulo, boton, preparar] of casos) {
    await test.step(titulo, async () => {
      await ir(page, ruta, titulo)
      await preparar?.(page)
      const desactivar = page.getByRole('button', { name: boton }).first()
      const nombre = (await desactivar.getAttribute('aria-label'))!
      const fila = page.getByRole('row').filter({
        has: page.getByRole('button', {
          name: nombre.replace('Desactivar', 'Activar'),
          exact: true,
        }),
      })
      const antes = await page.getByRole('table').first().innerText()
      await desactivar.click()
      await expect(fila).toHaveCount(1)
      await page.getByRole('button', { name: 'Deshacer' }).click()
      await expect(fila).toHaveCount(0)
      // El aviso tarda un instante en irse; el paso siguiente abre otro igual.
      await expect(page.getByRole('button', { name: 'Deshacer' })).toHaveCount(0)
      expect(await page.getByRole('table').first().innerText()).toBe(antes)
    })
  }
})

test('«Deshacer» también actualiza la tabla si se salió y se volvió a entrar', async ({ page }) => {
  await entrar(page)
  await ir(page, '/proveedores', 'Proveedores')
  const desactivar = page.getByRole('button', { name: /^Desactivar a / }).first()
  const nombre = (await desactivar.getAttribute('aria-label'))!
  await desactivar.click()
  const activar = page.getByRole('button', {
    name: nombre.replace('Desactivar', 'Activar'),
    exact: true,
  })
  await expect(activar).toBeVisible()
  await ir(page, '/alertas', 'Alertas de inventario')
  await ir(page, '/proveedores', 'Proveedores')
  await expect(activar).toBeVisible()
  await page.getByRole('button', { name: 'Deshacer' }).click()
  await expect(page.getByRole('button', { name: nombre, exact: true })).toBeVisible()
  await expect(activar).toHaveCount(0)
})

test('si falla la red al deshacer, se avisa y la tabla muestra el estado real', async ({
  page,
}) => {
  await entrar(page)
  await ir(page, '/catalogo', 'Catálogo de servicios')
  const desactivar = page.getByRole('button', { name: /^Desactivar / }).first()
  const nombre = (await desactivar.getAttribute('aria-label'))!.replace('Desactivar', 'Activar')
  const activar = page.getByRole('button', { name: nombre, exact: true })
  await desactivar.click()
  await expect(activar).toBeVisible()
  await page.route('**/rest/v1/servicio?id=*', (r) => r.abort())
  await page.getByRole('button', { name: 'Deshacer' }).click()
  await expect(page.getByRole('alert')).toContainText('No se pudo deshacer.')
  await expect(activar).toBeVisible()
  await page.unroute('**/rest/v1/servicio?id=*')
  await activar.click()
  await expect(activar).toHaveCount(0)
})

test('la cabecera del Catálogo queda fija bajo la barra', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 500 })
  await entrar(page)
  await ir(page, '/catalogo', 'Catálogo de servicios')
  await page.mouse.move(600, 400)
  await page.mouse.wheel(0, 700)
  const cabecera = page.getByRole('columnheader', { name: 'Precio' })
  await expect(cabecera).toBeInViewport({ ratio: 1 })
  await expect(async () => {
    const barra = (await page.getByRole('banner').boundingBox())!
    const th = (await cabecera.boundingBox())!
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(200)
    expect(Math.abs(th.y - (barra.y + barra.height))).toBeLessThanOrEqual(2)
  }).toPass()
})

test('la lista de reposición se imprime sola y completa, aunque haya una búsqueda', async ({
  page,
}) => {
  await entrar(page)
  await ir(page, '/alertas', 'Alertas de inventario')
  const lista = page.getByRole('table', { name: 'Lista de reposición' })
  await expect(lista).toBeVisible()
  const filas = await lista.getByRole('row').count()
  expect(filas).toBeGreaterThan(1)
  await page.getByLabel('Buscar en las alertas').fill('zzz')
  await expect(page.getByRole('table', { name: 'Lista de reposición' })).toHaveCount(0)
  await page.emulateMedia({ media: 'print' })
  await expect(page.getByText('Ecoimagen Rocafuerte — Lista de reposición (')).toBeVisible()
  await expect(page.getByRole('heading')).toHaveCount(0)
  await expect(page.getByRole('button')).toHaveCount(0)
  await expect(page.getByRole('row')).toHaveCount(filas)
  await expect(page.getByRole('columnheader')).toHaveText([
    'Insumo',
    'Stock',
    'Mínimo',
    'A reponer',
    'Estado',
  ])
})
