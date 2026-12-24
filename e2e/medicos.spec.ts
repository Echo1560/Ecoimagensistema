/// <reference lib="dom" />
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

// TITA-242: médicos solicitantes como catálogo. Recepción crea un médico desde la orden
// (autocompletar + «+ Agregar»), el administrador lo ve y fusiona, y el reporte por médico
// pasa axe AA en claro y noche. Usa datos demo (supabase/seed.sql).
const CLAVE = 'Demo2026!'

async function entrar(page: Page, correo: string) {
  await page.goto('/#/login')
  await page.getByLabel('Correo').fill(correo)
  await page.getByLabel('Contraseña').fill(CLAVE)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: 'Inicio' })).toBeVisible()
}

async function sinViolaciones(page: Page) {
  await page.waitForLoadState('networkidle')
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([])
}

for (const tema of ['claro', 'noche'] as const) {
  test(`admin: médicos y reporte por médico, sin violaciones AA (${tema})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.addInitScript((t) => window.localStorage.setItem('ecoimagen.tema', t), tema)
    await entrar(page, 'admin@ejemplo.test')

    await page.goto('/#/medicos')
    await expect(
      page.getByRole('heading', { name: 'Médicos solicitantes', level: 1 }),
    ).toBeVisible()
    await page.getByRole('button', { name: 'Nuevo médico' }).click()
    await expect(page.getByRole('form', { name: 'Nuevo médico' })).toBeVisible()
    await sinViolaciones(page)

    await page.goto('/#/reporte-medicos')
    await expect(page.getByRole('heading', { name: 'Reporte por médico', level: 1 })).toBeVisible()
    await expect(page.getByLabel('Desde')).toBeVisible()
    await sinViolaciones(page)
  })
}

test('recepción no ve Médicos ni el reporte y las rutas están prohibidas', async ({ page }) => {
  await entrar(page, 'recepcion@ejemplo.test')
  await expect(page.getByRole('link', { name: 'Reporte por médico' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Médicos', exact: true })).toHaveCount(0)
  await page.goto('/#/reporte-medicos')
  await expect(page.getByRole('heading', { name: 'Reporte por médico' })).toHaveCount(0)
})
