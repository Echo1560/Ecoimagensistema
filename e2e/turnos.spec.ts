/// <reference lib="dom" />
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

// TITA-239: recorrido de Recepción por «Turnos del día» (lista y cola) y accesibilidad AA.
// Solo lectura sobre datos demo; no depende de que haya turnos hoy.
const CLAVE = 'Demo2026!'

async function entrarRecepcion(page: Page) {
  await page.goto('/#/login')
  await page.getByLabel('Correo').fill('recepcion@ejemplo.test')
  await page.getByLabel('Contraseña').fill(CLAVE)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: 'Inicio' })).toBeVisible()
}

for (const tema of ['claro', 'noche'] as const) {
  test(`recepción: turnos del día, lista y cola, sin violaciones AA (${tema})`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.addInitScript((t) => window.localStorage.setItem('ecoimagen.tema', t), tema)
    await entrarRecepcion(page)
    // Tarjeta del Inicio y atajo F8 llevan a la misma pantalla.
    await expect(page.getByRole('link', { name: /En espera/ })).toBeVisible()
    await page.getByRole('link', { name: /En espera/ }).click()
    await expect(page.getByRole('heading', { name: 'Turnos del día', level: 1 })).toBeVisible()
    await page.getByRole('link', { name: 'Inicio', exact: true }).first().click()
    await page.keyboard.press('F8')
    await expect(page.getByRole('heading', { name: 'Turnos del día', level: 1 })).toBeVisible()
    await expect(page.getByLabel('Resumen de turnos de hoy')).toBeVisible()
    await expect(page.getByRole('button', { name: /Listos para entregar/ })).toBeVisible()
    await page.waitForLoadState('networkidle')
    let r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
    expect(r.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([])

    await page.getByRole('tab', { name: 'Cola' }).click()
    await expect(page.getByRole('region', { name: 'Laboratorio' })).toBeVisible()
    r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
    expect(r.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([])
  })
}

test('el técnico no ve Turnos del día y la ruta le está prohibida', async ({ page }) => {
  await page.goto('/#/login')
  await page.getByLabel('Correo').fill('laboratorio@ejemplo.test')
  await page.getByLabel('Contraseña').fill(CLAVE)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: 'Inicio' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Turnos del día' })).toHaveCount(0)
  await page.goto('/#/turnos')
  await expect(page.getByRole('heading', { name: 'Inicio' })).toBeVisible()
})
