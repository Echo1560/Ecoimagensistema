/// <reference lib="dom" />
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { irA } from './navegacion'

// TITA-271: barra superior por rol y ancho, teclado, foco, impresión y cambio de página.
// Solo lectura sobre datos demo.
const CLAVE = 'Demo2026!'
const ROLES = {
  admin: { correo: 'admin@ejemplo.test', ruta: '/caja' },
  dueno: { correo: 'dueno@ejemplo.test', ruta: '/configuracion/importar' },
  recepcion: { correo: 'recepcion@ejemplo.test', ruta: '/turnos' },
  tecnico: { correo: 'laboratorio@ejemplo.test', ruta: '/bandeja' },
} as const
const ANCHOS = [1366, 1280, 1093, 1024, 820, 768, 390]

async function entrar(page: Page, rol: keyof typeof ROLES) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/#/login')
  await page.getByLabel('Correo').fill(ROLES[rol].correo)
  await page.getByLabel('Contraseña').fill(CLAVE)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: 'Inicio' })).toBeVisible()
}

/** Textos cortados, elementos que se pisan o se salen de la barra. */
function fallosDeLaBarra(page: Page) {
  return page.evaluate(() => {
    const barra = document.querySelector('header')!
    const visible = (el: Element) => {
      const c = el.getBoundingClientRect()
      return c.width > 1 && c.height > 1
    }
    const fallos: string[] = []
    const raiz = document.documentElement
    if (raiz.scrollWidth > raiz.clientWidth) fallos.push('la página desborda')
    for (const fila of Array.from(barra.children)) {
      const piezas = Array.from(fila.querySelectorAll('a, button, p')).filter(visible)
      const cajas = piezas
        .map((el) => ({ el, c: el.getBoundingClientRect() }))
        .sort((a, b) => a.c.left - b.c.left)
      cajas.forEach(({ el, c }, i) => {
        const nombre = el.getAttribute('aria-label') ?? el.textContent
        if (c.left < 0 || c.right > raiz.clientWidth) fallos.push(`${nombre}: fuera`)
        if (el.scrollWidth > el.clientWidth + 1) fallos.push(`${nombre}: cortado`)
        if (c.height > 60) fallos.push(`${nombre}: en dos líneas`)
        const sig = cajas[i + 1]
        if (sig && c.right > sig.c.left + 0.5) fallos.push(`${nombre}: pisa al siguiente`)
      })
    }
    return fallos
  })
}

const desborde = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

async function violaciones(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
  return r.violations.map((v) => `${v.id}: ${v.nodes.length}`)
}

for (const rol of Object.keys(ROLES) as (keyof typeof ROLES)[]) {
  test(`${rol}: la barra no desborda ni corta textos en ningún ancho`, async ({ page }) => {
    await entrar(page, rol)
    await page.goto(`/#${ROLES[rol].ruta}`)
    await page.waitForLoadState('networkidle')
    for (const width of ANCHOS) {
      await page.setViewportSize({ width, height: 768 })
      const barra = page.getByRole('banner')
      const conMenu = barra.getByRole('button', { name: 'Menú', exact: true })
      if (width < 768) await expect(conMenu).toBeVisible()
      else await expect(conMenu).toHaveCount(0)
      // La barra se reacomoda con JS un instante después que la ventana: se espera a que termine.
      await expect.poll(() => fallosDeLaBarra(page), { message: `${width} px` }).toEqual([])
      // Cada panel abierto cabe a lo ancho.
      for (const boton of await barra.locator('button[aria-expanded]').all()) {
        await boton.click()
        await expect(boton).toHaveAttribute('aria-expanded', 'true')
        expect(await desborde(page), `${width} px, panel abierto`).toBeLessThanOrEqual(0)
        const c = (await barra.locator('[data-state="open"]').boundingBox())!
        expect(c.x).toBeGreaterThanOrEqual(0)
        expect(c.x + c.width).toBeLessThanOrEqual(width)
        await page.keyboard.press('Escape')
        // Sin restos del panel que se cierra: la medida siguiente es solo de la barra.
        await expect(barra.locator('[data-state]')).toHaveCount(0)
      }
    }
  })
}

test('la segunda fila más larga (Configuración del administrador) cabe desde 1024 px', async ({
  page,
}) => {
  await entrar(page, 'admin')
  await irA(page, 'Usuarios')
  const fila = page.getByRole('navigation', { name: 'Módulos de Configuración' })
  // `irA` abrió el grupo: su panel sigue en la página mientras se desvanece y sus enlaces,
  // apilados, contarían como si se pisaran.
  await expect(page.getByRole('banner').locator('[data-state]')).toHaveCount(0)
  for (const width of ANCHOS.filter((a) => a >= 1024)) {
    await page.setViewportSize({ width, height: 768 })
    await expect(fila.getByRole('link')).toHaveCount(8)
    expect(await fallosDeLaBarra(page), `${width} px`).toEqual([])
  }
})

for (const tema of ['claro', 'noche'] as const) {
  test(`menús abiertos sin violaciones AA (${tema})`, async ({ page }) => {
    await page.addInitScript((t) => window.localStorage.setItem('ecoimagen.tema', t), tema)
    await entrar(page, 'admin')
    await irA(page, 'Caja')
    await page.waitForLoadState('networkidle')
    const barra = page.getByRole('banner')
    for (const nombre of ['Configuración', /^Avisos/, /^Menú de usuario/]) {
      await barra.getByRole('button', { name: nombre }).click()
      await page.waitForLoadState('networkidle')
      expect(await violaciones(page)).toEqual([])
    }
    await page.keyboard.press('Control+k')
    await expect(page.getByRole('option', { name: 'Nuevo paciente' })).toBeVisible()
    expect(await violaciones(page)).toEqual([])
    await page.keyboard.press('Escape')
    await page.setViewportSize({ width: 390, height: 844 })
    await barra.getByRole('button', { name: 'Menú', exact: true }).click()
    expect(await violaciones(page)).toEqual([])
  })
}

test('teclado: abrir, recorrer, cerrar y navegar sin ratón', async ({ page }) => {
  await entrar(page, 'admin')
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Inicio' })).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'Saltar al contenido' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('banner').getByRole('link', { name: 'Inicio' })).toBeFocused()
  await page.keyboard.press('Tab')
  const atencion = page.getByRole('button', { name: 'Atención' })
  await expect(atencion).toBeFocused()
  for (const tecla of ['Enter', 'Space']) {
    await page.keyboard.press(tecla)
    await expect(atencion).toHaveAttribute('aria-expanded', 'true')
    await page.keyboard.press('Escape')
    await expect(atencion).toHaveAttribute('aria-expanded', 'false')
    await expect(atencion).toBeFocused()
  }
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('link', { name: 'Recepción' })).toBeFocused()
  // Al salir el foco del panel, se cierra.
  await page.keyboard.press('End')
  await page.keyboard.press('Tab')
  await expect(atencion).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByRole('button', { name: 'Resultados' })).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'Egresos', level: 1 })).toBeVisible()
  await expect(atencion).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByRole('main')).toBeFocused()
  await expect(page).toHaveTitle('Egresos · Ecoimagen')
})

test('un clic entre módulos del mismo grupo; la página nueva empieza arriba', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 500 })
  await entrar(page, 'admin')
  await irA(page, 'Catálogo')
  // Con los servicios ya cargados: antes, la página es corta y no se desplaza.
  await expect(page.getByText('LAB-BH').first()).toBeVisible()
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(100)
  const barra = page.getByRole('banner')
  expect((await barra.boundingBox())!.y).toBe(0)
  const fila = page.getByRole('navigation', { name: 'Módulos de Configuración' })
  await expect(fila.getByRole('link', { name: 'Catálogo' })).toHaveAttribute('aria-current', 'page')
  await fila.getByRole('link', { name: 'Usuarios' }).click()
  await expect(page.getByRole('heading', { name: 'Usuarios', level: 1 })).toBeVisible()
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
})

test('lo enfocado con Tab nunca queda debajo de la barra', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 500 })
  await entrar(page, 'admin')
  await irA(page, 'Catálogo')
  // Con los servicios ya cargados: antes, la página es corta y no se desplaza.
  await expect(page.getByText('LAB-BH').first()).toBeVisible()
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  const ultimo = page.locator('main button:visible').last()
  await ultimo.focus()
  const alto = (await page.getByRole('banner').boundingBox())!.height
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('Shift+Tab')
    const y = await page.evaluate(() => {
      const el = document.activeElement
      return el?.closest('main') && el.tagName !== 'MAIN' ? el.getBoundingClientRect().top : null
    })
    if (y === null) break
    expect(y).toBeGreaterThanOrEqual(alto - 0.5)
  }
})

test('Ctrl+K va a una pantalla y F9 bloquea la sesión', async ({ page }) => {
  await entrar(page, 'recepcion')
  await page.keyboard.press('Control+k')
  await page.keyboard.type('catalogo')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'Catálogo de servicios' })).toBeVisible()
  await page.keyboard.press('Control+k')
  await page.keyboard.type('nuevo pac')
  await expect(page.getByRole('option', { name: 'Nuevo paciente' })).toHaveAttribute(
    'aria-selected',
    'true',
  )
  await page.keyboard.press('Enter')
  await expect(page.getByLabel('Apellidos')).toBeVisible()
  // El foco es del formulario, no vuelve al buscador.
  await expect(page.locator('main form :focus')).toHaveCount(1)
  await page.keyboard.press('F9')
  await expect(page.getByRole('heading', { name: 'Sesión bloqueada' })).toBeVisible()
})

test('la campana es solo de Dueño y Administrador', async ({ page }) => {
  const consultas: string[] = []
  page.on('request', (r) => {
    if (/resumen_valores_criticos_hoy|estado_respaldo|revisar_lista_reposicion/.test(r.url())) {
      consultas.push(r.url())
    }
  })
  await entrar(page, 'recepcion')
  await page.waitForLoadState('networkidle')
  await expect(page.getByRole('button', { name: /^Avisos/ })).toHaveCount(0)
  expect(consultas).toEqual([])
})

test('al entrar se respeta la página pedida', async ({ page }) => {
  await page.goto('/#/egresos')
  await page.getByLabel('Correo').fill(ROLES.admin.correo)
  await page.getByLabel('Contraseña').fill(CLAVE)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: 'Egresos', level: 1 })).toBeVisible()
  await page.waitForLoadState('networkidle')
  await expect(page).toHaveURL(/#\/egresos$/)
})

test('la barra no sale al imprimir, haya o no bloque de impresión', async ({ page }) => {
  await entrar(page, 'admin')
  for (const [modulo, titulo] of [
    ['Catálogo', 'Catálogo de servicios'],
    ['Estado de resultados', 'Estado de resultados'],
  ] as const) {
    await irA(page, modulo)
    await expect(page.getByRole('heading', { name: titulo, level: 1 })).toBeVisible()
    await page.waitForLoadState('networkidle')
    await page.emulateMedia({ media: 'print' })
    await expect(page.locator('header').first()).toBeHidden()
    await expect(page.getByRole('link', { name: 'Saltar al contenido' })).toBeHidden()
    await page.emulateMedia({ media: 'screen' })
  }
})
