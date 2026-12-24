/// <reference lib="dom" />
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

// TITA-276: Inicio por rol, Panel y reportes. Solo lectura: usa lo que dejaron los recorridos
// anteriores (o la base recién sembrada).
const CLAVE = 'Demo2026!'

test.use({ viewport: { width: 1366, height: 768 } })

async function entrar(page: Page, rol: string) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/#/login')
  await page.getByLabel('Correo').fill(`${rol}@ejemplo.test`)
  await page.getByLabel('Contraseña').fill(CLAVE)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: 'Inicio' })).toBeVisible()
  await expect(page.getByTestId('esqueleto')).toHaveCount(0)
}

const tarjeta = (page: Page, titulo: string) =>
  page
    .getByRole('main')
    .getByRole('link')
    .filter({ has: page.getByRole('heading', { name: titulo, exact: true }) })

/** Valor que leen los lectores de pantalla: el final, sin la cuenta animada. */
const cifra = async (page: Page, titulo: string) =>
  (await tarjeta(page, titulo).locator('.sr-only').first().textContent())!.trim()

/** Número de registros que anuncia la barra de filtros de la pantalla de destino. */
const registros = (page: Page, unidad: RegExp) =>
  page.getByRole('main').getByRole('search').getByRole('status').filter({ hasText: unidad })

const ACCION = {
  recepcion: 'Nueva orden',
  laboratorio: 'Abrir bandeja',
  admin: 'Panel del negocio',
  dueno: 'Panel del negocio',
}

const TARJETAS: Record<keyof typeof ACCION, [string, RegExp][]> = {
  recepcion: [
    ['En espera', /turnos?$/],
    ['Turnos listos para entregar', /turnos?$/],
    ['Turnos de hoy', /turnos?$/],
  ],
  laboratorio: [
    ['Atrasados', /estudios?$/],
    ['Pendientes', /estudios?$/],
    ['En proceso', /estudios?$/],
    ['Por validar', /estudios?$/],
    ['Completados', /estudios?$/],
  ],
  admin: [
    ['Cajas abiertas', /sesi(ón|ones)$/],
    ['Alertas de stock', /alertas?$/],
    ['Faltantes de consumo', /alertas?$/],
  ],
  dueno: [
    ['Cajas abiertas', /sesi(ón|ones)$/],
    ['Alertas de stock', /alertas?$/],
    ['Faltantes de consumo', /alertas?$/],
  ],
}

for (const rol of Object.keys(ACCION) as (keyof typeof ACCION)[]) {
  test(`${rol}: acción y pendientes sin desplazar, y cada tarjeta coincide con su pantalla`, async ({
    page,
  }) => {
    await entrar(page, rol)
    const accion = page.getByRole('main').getByRole('link', { name: ACCION[rol], exact: true })
    await expect(accion.first()).toBeInViewport({ ratio: 1 })
    for (const [titulo] of TARJETAS[rol])
      await expect(tarjeta(page, titulo)).toBeInViewport({ ratio: 1 })

    for (const [titulo, unidad] of TARJETAS[rol]) {
      const valor = await cifra(page, titulo)
      await tarjeta(page, titulo).click()
      await expect(registros(page, unidad)).toHaveText(new RegExp(`^${valor} `))
      await page.goBack()
      await expect(page.getByTestId('esqueleto')).toHaveCount(0)
    }
  })
}

test('admin: los ingresos de Inicio son el total del Estado de resultados de ese período', async ({
  page,
}) => {
  await entrar(page, 'admin')
  for (const titulo of ['Ingresos de hoy', 'Ingresos de la semana']) {
    const valor = await cifra(page, titulo)
    await tarjeta(page, titulo).click()
    await expect(page.getByRole('row', { name: /^Total ingresos/ })).toContainText(valor)
    await page.goBack()
    await expect(page.getByTestId('esqueleto')).toHaveCount(0)
  }
})

const PAGINAS = {
  recepcion: [['/', 'Inicio']],
  laboratorio: [
    ['/', 'Inicio'],
    ['/bandeja?estado=PENDIENTE', 'Bandeja de trabajo'],
  ],
  admin: [
    ['/', 'Inicio'],
    ['/panel', 'Panel del negocio'],
    ['/estado-resultados', 'Estado de resultados'],
    ['/reporte-medicos', 'Reporte por médico'],
    ['/caja?sesiones=abiertas', 'Caja'],
    ['/alertas?tipo=stock', 'Alertas de inventario'],
  ],
  dueno: [['/', 'Inicio']],
} as const

for (const tema of ['claro', 'noche'] as const) {
  for (const [rol, paginas] of Object.entries(PAGINAS)) {
    test(`${rol}: sin desborde ni violaciones AA (${tema})`, async ({ page }) => {
      await page.addInitScript((t) => window.localStorage.setItem('ecoimagen.tema', t), tema)
      await entrar(page, rol)
      for (const [ruta, titulo] of paginas) {
        await page.goto(`/#${ruta}`)
        await expect(page.getByRole('heading', { name: titulo, level: 1 })).toBeVisible()
        await page.waitForLoadState('networkidle')
        for (const ancho of [1366, 1093, 820, 390]) {
          await page.setViewportSize({ width: ancho, height: 768 })
          // La barra se vuelve a dibujar tras cambiar el ancho: se mide cuando ya se asentó.
          await expect
            .poll(
              () =>
                page.evaluate(
                  () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
                ),
              { message: `${ruta} a ${ancho} px` },
            )
            .toBeLessThanOrEqual(0)
          if (ancho !== 1366 && ancho !== 390) continue
          const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
          expect(
            r.violations.map((v) => `${v.id}: ${v.nodes.length}`),
            `${ruta} a ${ancho} px`,
          ).toEqual([])
        }
        await page.setViewportSize({ width: 1366, height: 768 })
      }
    })
  }
}

// TITA-281: los nombres largos de servicio desbordaban el celular. Los datos locales no llegan a ese
// ancho, así que se cambian los rankings de la respuesta real de `panel_negocio`.
const SERVICIOS_LARGOS = Array.from({ length: 10 }, (_, i) => ({
  servicio_id: i + 1,
  codigo: `LARGO-${i + 1}`,
  area: 'LABORATORIO',
  nombre: `${i + 1}. Hemoglobina glicosilada y perfil metabólico completo de control`,
  cantidad: 100 - i,
  monto: 1000 - i,
}))
const TABLAS_SERVICIOS = ['Los 10 servicios con más ingresos', 'Los 10 servicios más pedidos']

for (const rol of ['dueno', 'admin']) {
  test(`${rol}: nombres largos de servicio sin desborde en celular`, async ({ page }) => {
    await page.route('**/rest/v1/rpc/panel_negocio', async (route) => {
      const respuesta = await route.fetch()
      const json = await respuesta.json()
      json.top_servicios = { por_monto: SERVICIOS_LARGOS, por_cantidad: SERVICIOS_LARGOS }
      await route.fulfill({ response: respuesta, json })
    })
    await entrar(page, rol)

    for (const [ruta, titulo] of [
      ['/', 'Inicio'],
      ['/panel', 'Panel del negocio'],
    ]) {
      await page.goto(`/#${ruta}`)
      await expect(page.getByRole('heading', { name: titulo, level: 1 })).toBeVisible()
      // El Inicio del admin no incluye el panel: ahí no hay rankings.
      if (ruta === '/panel' || rol === 'dueno')
        for (const nombre of TABLAS_SERVICIOS)
          await expect(page.getByRole('table', { name: nombre })).toHaveCount(1)
      await page.waitForLoadState('networkidle')

      for (const ancho of [390, 360]) {
        await page.setViewportSize({ width: ancho, height: 768 })
        await expect
          .poll(
            () =>
              page.evaluate(
                () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
              ),
            { message: `${ruta} a ${ancho} px` },
          )
          .toBeLessThanOrEqual(0)
      }
      await page.setViewportSize({ width: 1366, height: 768 })
    }
  })
}
