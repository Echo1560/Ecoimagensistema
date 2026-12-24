/// <reference lib="dom" />
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

// Rediseño R8: regresión visual, accesibilidad (axe), impresión B/N y reduced motion,
// en tema claro y noche. Solo lectura sobre datos demo (supabase/seed.sql).
const CLAVE = 'Demo2026!'
const TEMAS = ['claro', 'noche'] as const
type Tema = (typeof TEMAS)[number]

// Las líneas base de `inicio` y `panel` suponen que `flujo-completo.spec.ts` corrió antes en la
// misma BD (orden alfabético, `workers: 1`). Solo con este archivo, el panel sale «Sin ventas».
// `preparar` deja la pantalla en un estado que no depende del día en que corre el CI.
type Pantalla = {
  ruta: string
  nombre: string
  titulo: string
  preparar?: (page: Page) => Promise<void>
  /** Solo antes de la captura: oculta lo que depende del día y no estaba en la línea base. */
  prepararCaptura?: (page: Page) => Promise<void>
}

// Panel: rango libre de los últimos 30 días. Los datos demo son relativos a hoy, así que la
// ventana se mueve con ellos; el mes en curso, en cambio, cambia las cifras a inicio de mes.
async function rangoUltimos30Dias(page: Page) {
  await page.getByRole('button', { name: 'Rango libre' }).click()
  const [desde, hasta] = await page.evaluate(() => {
    const iso = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    const hoy = new Date()
    const antes = new Date(hoy)
    antes.setDate(hoy.getDate() - 30)
    return [iso(antes), iso(hoy)]
  })
  await page.getByLabel('Desde').fill(desde)
  await page.getByLabel('Hasta').fill(hasta)
  await page.waitForLoadState('networkidle')
  await expect(page.getByText(`${desde} al ${hasta}`)).toBeVisible()
  // Sin foco en los campos de fecha: el anillo de foco ensucia la captura.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
}

// Pantallas principales del administrador (ven todo el menú).
const PANTALLAS: Pantalla[] = [
  {
    ruta: '/',
    nombre: 'inicio',
    titulo: 'Inicio',
    // «Resumen de ayer» (TITA-250) cambia con el día: se oculta para no mover la línea base.
    prepararCaptura: async (page) => {
      await page.addStyleTag({ content: '[data-testid="resumen-ayer"]{display:none!important}' })
    },
  },
  { ruta: '/catalogo', nombre: 'catalogo', titulo: 'Catálogo de servicios' },
  { ruta: '/inventario', nombre: 'inventario', titulo: 'Inventario' },
  {
    ruta: '/panel',
    nombre: 'panel',
    titulo: 'Panel del negocio',
    preparar: rangoUltimos30Dias,
  },
  { ruta: '/_ui', nombre: 'componentes', titulo: 'Componentes base' },
]

// Pantallas nuevas sin línea base visual: solo accesibilidad.
const PANTALLAS_SOLO_AXE: Pantalla[] = [
  { ruta: '/cuenta', nombre: 'mi-cuenta', titulo: 'Mi cuenta' },
]

async function fijarTema(page: Page, tema: Tema) {
  await page.addInitScript((t) => window.localStorage.setItem('ecoimagen.tema', t), tema)
}

async function entrarAdmin(page: Page) {
  await page.goto('/#/login')
  await page.getByLabel('Correo').fill('admin@ejemplo.test')
  await page.getByLabel('Contraseña').fill(CLAVE)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: 'Inicio' })).toBeVisible()
}

// La app usa HashRouter: la ruta va después de `#`. `page.goto('/catalogo')` abriría Inicio.
async function abrir(page: Page, ruta: string, titulo: string) {
  // Tras el login hay una segunda navegación a Inicio que puede pisar esta (H15 de TITA-269): se
  // comprueba el título cuando la página ya está quieta, para no revisar la pantalla equivocada.
  await expect(async () => {
    if (ruta !== '/') await page.goto(`/#${ruta}`)
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(250)
    await expect(page.getByRole('heading', { name: titulo, exact: true, level: 1 })).toBeVisible({
      timeout: 3_000,
    })
  }).toPass({ timeout: 20_000 })
}

for (const tema of TEMAS) {
  test.describe(`tema ${tema}`, () => {
    test.beforeEach(async ({ page }) => {
      // Sin transiciones: axe y las capturas no deben leer colores a medio camino.
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await fijarTema(page, tema)
    })

    test(`el tema ${tema} se aplica a la raíz`, async ({ page }) => {
      await page.goto('/#/login')
      const html = page.locator('html')
      if (tema === 'noche') await expect(html).toHaveClass(/dark/)
      else await expect(html).not.toHaveClass(/dark/)
    })

    test(`login sin violaciones de accesibilidad (${tema})`, async ({ page }) => {
      await page.goto('/#/login')
      await expect(page.getByRole('button', { name: 'Ingresar' })).toBeVisible()
      const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
      expect(r.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([])
    })

    test(`captura del login (${tema})`, async ({ page }) => {
      await page.goto('/#/login')
      await expect(page.getByRole('button', { name: 'Ingresar' })).toBeVisible()
      await expect(page).toHaveScreenshot(`login-${tema}.png`, { maxDiffPixelRatio: 0.02 })
    })

    for (const p of [...PANTALLAS, ...PANTALLAS_SOLO_AXE]) {
      test(`${p.nombre}: accesibilidad AA (${tema})`, async ({ page }) => {
        await entrarAdmin(page)
        await abrir(page, p.ruta, p.titulo)
        await p.preparar?.(page)
        const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
        expect(r.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([])
      })
    }

    for (const p of PANTALLAS) {
      test(`${p.nombre}: captura (${tema})`, async ({ page }) => {
        await entrarAdmin(page)
        await abrir(page, p.ruta, p.titulo)
        await p.preparar?.(page)
        await p.prepararCaptura?.(page)
        await expect(page).toHaveScreenshot(`${p.nombre}-${tema}.png`, {
          maxDiffPixelRatio: 0.02,
          animations: 'disabled',
          // El aviso de alertas aparece de forma asíncrona: taparlo evita capturas inestables.
          // En /panel el rango de fechas cambia con el calendario: también se tapa.
          mask: [
            page.getByRole('alertdialog'),
            page.getByText(/ al .* comparado con /),
            // Los campos de fecha del rango libre muestran la fecha de hoy.
            page.locator('input[type="date"]'),
          ],
          caret: 'hide',
        })
      })
    }
  })
}

test.describe('impresión en blanco y negro con tema noche', () => {
  test('con el tema noche activo, el papel sale blanco con texto negro', async ({ page }) => {
    await fijarTema(page, 'noche')
    await entrarAdmin(page)
    await abrir(page, '/catalogo', 'Catálogo de servicios')
    // En pantalla es oscuro...
    const enPantalla = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
    expect(enPantalla).not.toBe('rgb(255, 255, 255)')
    // ...y al imprimir, blanco y negro.
    await page.emulateMedia({ media: 'print' })
    const impreso = await page.evaluate(() => {
      const e = getComputedStyle(document.body)
      return { fondo: e.backgroundColor, texto: e.color }
    })
    expect(impreso).toEqual({ fondo: 'rgb(255, 255, 255)', texto: 'rgb(0, 0, 0)' })
  })

  test('las variables de color se fuerzan a blanco y negro al imprimir', async ({ page }) => {
    await fijarTema(page, 'noche')
    await page.goto('/#/login')
    await page.emulateMedia({ media: 'print' })
    const v = await page.evaluate(() => {
      const s = getComputedStyle(document.documentElement)
      return ['--background', '--foreground', '--surface', '--border'].map((n) =>
        s.getPropertyValue(n).trim().toLowerCase(),
      )
    })
    expect(v).toEqual(['#fff', '#000', '#fff', '#000'])
  })
})

test.describe('reduced motion', () => {
  for (const ruta of ['/', '/_ui']) {
    test(`${ruta}: sin animaciones ni transiciones largas cuando el usuario lo pide`, async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await fijarTema(page, 'claro')
      await entrarAdmin(page)
      await abrir(page, ruta, ruta === '/' ? 'Inicio' : 'Componentes base')
      const largas = await page.evaluate(() => {
        const aMs = (s: string) =>
          s.split(',').map((x) => (x.trim().endsWith('ms') ? parseFloat(x) : parseFloat(x) * 1000))
        return Array.from(document.querySelectorAll<HTMLElement>('body *'))
          .filter((el) => {
            const c = window.getComputedStyle(el)
            return [...aMs(c.animationDuration), ...aMs(c.transitionDuration)].some((d) => d > 1)
          })
          .slice(0, 5)
          .map((el) => el.tagName + '.' + el.className)
      })
      expect(largas).toEqual([])
    })
  }
})

// TITA-247: el Panel y Inicio caben en un celular (390 px) sin desborde horizontal, en claro y noche.
test.describe('panel en el celular (390 px)', () => {
  test.use({ viewport: { width: 390, height: 844 } })
  for (const tema of TEMAS) {
    for (const p of [
      { ruta: '/panel', titulo: 'Panel del negocio' },
      { ruta: '/', titulo: 'Inicio' },
    ]) {
      test(`${p.ruta}: sin desborde horizontal ni violaciones AA (${tema})`, async ({ page }) => {
        await page.emulateMedia({ reducedMotion: 'reduce' })
        await fijarTema(page, tema)
        await entrarAdmin(page)
        await abrir(page, p.ruta, p.titulo)
        const desborde = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        )
        expect(desborde).toBeLessThanOrEqual(0)
        const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
        expect(r.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([])
      })
    }
  }
})

// TITA-270: base visual. `/_ui` reúne los componentes comunes.
test.describe('componentes base', () => {
  const abrirUi = async (page: Page) => {
    await entrarAdmin(page)
    await abrir(page, '/_ui', 'Componentes base')
  }

  for (const ancho of [1366, 1093, 820, 390]) {
    test(`/_ui no desborda a ${ancho} px`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: 844 })
      await abrirUi(page)
      const desborde = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      )
      expect(desborde).toBeLessThanOrEqual(0)
    })
  }

  for (const tema of TEMAS) {
    test(`diálogo, menú y móvil sin violaciones AA (${tema})`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await fijarTema(page, tema)
      await abrirUi(page)
      const violaciones = async () => {
        const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
        return r.violations.map((v) => `${v.id}: ${v.nodes.length}`)
      }
      await page.getByRole('button', { name: 'Más acciones de Hemograma completo' }).click()
      await expect(page.getByRole('menu')).toBeVisible()
      expect(await violaciones()).toEqual([])
      await page.keyboard.press('Escape')
      await page.getByRole('button', { name: 'Cerrar caja' }).click()
      await expect(page.getByRole('alertdialog', { name: '¿Cerrar la caja?' })).toBeVisible()
      expect(await violaciones()).toEqual([])
      await page.keyboard.press('Escape')
      await page.setViewportSize({ width: 390, height: 844 })
      expect(await violaciones()).toEqual([])
    })
  }

  test('el diálogo de confirmar tapa toda la pantalla, enfoca Cancelar y devuelve el foco', async ({
    page,
  }) => {
    await abrirUi(page)
    const origen = page.getByRole('button', { name: 'Cerrar caja' })
    await origen.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('button', { name: 'Cancelar' })).toBeFocused()
    // En la barra superior, lo que está encima es el velo y no la barra.
    const encima = await page.evaluate(() => {
      const el = document.elementFromPoint(window.innerWidth - 20, 20)
      const c = el?.getBoundingClientRect()
      return { barra: Boolean(el?.closest('header')), ancho: c?.width, alto: c?.height }
    })
    const { innerWidth, innerHeight } = await page.evaluate(() => ({
      innerWidth: document.documentElement.clientWidth,
      innerHeight: window.innerHeight,
    }))
    expect(encima.barra).toBe(false)
    expect(encima.ancho).toBeGreaterThanOrEqual(innerWidth)
    expect(encima.alto).toBe(innerHeight)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('alertdialog', { name: '¿Cerrar la caja?' })).toBeHidden()
    await expect(origen).toBeFocused()
  })

  test('la cabecera de la tabla queda fija bajo la barra desde 1024 px', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 400 })
    await abrirUi(page)
    const cabecera = page.getByRole('columnheader', { name: 'Servicio' })
    await cabecera.evaluate((el) => {
      window.scrollTo(0, window.scrollY + el.getBoundingClientRect().top - 20)
    })
    const [barra, th] = await Promise.all([
      page.locator('header').first().boundingBox(),
      cabecera.boundingBox(),
    ])
    expect(Math.abs(th!.y - (barra!.y + barra!.height))).toBeLessThanOrEqual(1)
  })

  for (const tema of TEMAS) {
    test(`las tarjetas con bg-card tienen fondo surface (${tema})`, async ({ page }) => {
      await fijarTema(page, tema)
      await entrarAdmin(page)
      await abrir(page, '/turnos', 'Turnos del día')
      const [tarjeta, superficie] = await page.evaluate(() => {
        const sonda = document.createElement('div')
        sonda.style.backgroundColor = 'var(--surface)'
        document.body.append(sonda)
        const esperado = getComputedStyle(sonda).backgroundColor
        sonda.remove()
        const el = document.querySelector('main .bg-card')
        return [el && getComputedStyle(el).backgroundColor, esperado]
      })
      expect(tarjeta).toBe(superficie)
    })
  }

  test('no pide nada a otros dominios', async ({ page, baseURL }) => {
    const ajenas: string[] = []
    // La API es el otro origen permitido: se reconoce por sus rutas.
    const api = /^\/(auth|rest|storage|functions|realtime)\/v1\//
    page.on('request', (r) => {
      const u = new URL(r.url())
      if (!u.protocol.startsWith('http') || u.origin === new URL(baseURL!).origin) return
      if (!api.test(u.pathname)) ajenas.push(r.url())
    })
    await abrirUi(page)
    expect(ajenas).toEqual([])
  })
})
