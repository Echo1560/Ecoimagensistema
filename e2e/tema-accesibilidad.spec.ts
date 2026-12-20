/// <reference lib="dom" />
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

// Rediseño R8: regresión visual, accesibilidad (axe), impresión B/N y reduced motion,
// en tema claro y noche. Solo lectura sobre datos demo (supabase/seed.sql).
const CLAVE = 'Demo2026!'
const TEMAS = ['claro', 'noche'] as const
type Tema = (typeof TEMAS)[number]

// Pantallas principales del administrador (ven todo el menú). Con `esperar` se espera a que cargue.
const PANTALLAS = [
  { ruta: '/', nombre: 'inicio', titulo: 'Inicio' },
  { ruta: '/catalogo', nombre: 'catalogo', titulo: 'Catálogo de servicios' },
  { ruta: '/inventario', nombre: 'inventario', titulo: 'Inventario' },
  { ruta: '/panel', nombre: 'panel', titulo: 'Panel del negocio' },
  { ruta: '/_ui', nombre: 'componentes', titulo: 'Componentes base' },
] as const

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
  if (ruta !== '/') await page.goto(`/#${ruta}`)
  await expect(page.getByRole('heading', { name: titulo, exact: true, level: 1 })).toBeVisible()
  await page.waitForLoadState('networkidle')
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

    for (const p of PANTALLAS) {
      test(`${p.nombre}: accesibilidad AA (${tema})`, async ({ page }) => {
        await entrarAdmin(page)
        await abrir(page, p.ruta, p.titulo)
        const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
        expect(r.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([])
      })

      test(`${p.nombre}: captura (${tema})`, async ({ page }) => {
        await entrarAdmin(page)
        await abrir(page, p.ruta, p.titulo)
        await expect(page).toHaveScreenshot(`${p.nombre}-${tema}.png`, {
          maxDiffPixelRatio: 0.02,
          animations: 'disabled',
          // El aviso de alertas aparece de forma asíncrona: taparlo evita capturas inestables.
          // En /panel el rango de fechas cambia con el calendario: también se tapa.
          mask: [page.getByRole('alertdialog'), page.getByText(/ al .* comparado con /)],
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
