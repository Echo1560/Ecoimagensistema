/// <reference lib="dom" />
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

// TITA-246: cambio rápido de usuario con PIN en el PC compartido de Recepción.
// Contrato: docs/cambio-rapido-usuario.md. Usa los usuarios demo (Recepción y Laboratorio).
const CLAVE = 'Demo2026!'
const PIN_RECEPCION = '482913'
const PIN_LABORATORIO = '730518'
const PIN_INCORRECTO = '951357'

async function entrarConContrasena(page: Page, correo: string) {
  await page.goto('/#/login')
  await page.getByLabel('Correo').fill(correo)
  await page.getByLabel('Contraseña').fill(CLAVE)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: 'Inicio' })).toBeVisible()
}

async function definirPin(page: Page, pin: string) {
  await page.getByRole('link', { name: 'Mi cuenta' }).click()
  await expect(page.getByRole('heading', { name: 'Mi cuenta', level: 1 })).toBeVisible()
  await page.getByLabel(/PIN nuevo/).fill(pin)
  await page.getByLabel('Repita el PIN').fill(pin)
  await page.getByRole('button', { name: /^(Guardar|Cambiar) PIN$/ }).click()
  await expect(page.getByText('Tiene un PIN definido.')).toBeVisible()
}

async function bloquear(page: Page) {
  await page.getByRole('button', { name: 'Bloquear / Cambiar usuario' }).click()
  await expect(page.getByRole('heading', { name: 'Sesión bloqueada' })).toBeVisible()
}

async function elegirTarjeta(page: Page, nombre: RegExp) {
  await page.getByRole('button', { name: nombre }).click()
}

async function escribirPin(page: Page, pin: string) {
  await page.getByLabel(/^PIN de/).fill(pin)
  await page.getByRole('button', { name: 'Entrar' }).click()
}

test('dos usuarios alternan con PIN en ≤5 s, y 5 PIN incorrectos exigen la contraseña', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })

  // Ambos inician sesión con contraseña en este navegador y definen su PIN.
  await entrarConContrasena(page, 'recepcion@ejemplo.test')
  await definirPin(page, PIN_RECEPCION)
  await bloquear(page)
  await page.getByRole('link', { name: /correo y contraseña/ }).click()
  await entrarConContrasena(page, 'laboratorio@ejemplo.test')
  await definirPin(page, PIN_LABORATORIO)

  // Laboratorio → Recepción con PIN, medido de la tarjeta al Inicio.
  await bloquear(page)
  await expect(page.getByRole('button', { name: /Rubén Demo Recepción/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /Lucía Demo Laboratorista/ })).toBeVisible()
  const inicio = Date.now()
  await elegirTarjeta(page, /Rubén Demo Recepción/)
  await escribirPin(page, PIN_RECEPCION)
  await expect(page.getByRole('heading', { name: 'Inicio' })).toBeVisible()
  expect(Date.now() - inicio).toBeLessThan(5_000)
  // Entró como Recepción: ve «Turnos del día», que el técnico no ve.
  await expect(page.getByRole('link', { name: 'Turnos del día' })).toBeVisible()

  // Y de vuelta al técnico.
  await bloquear(page)
  await elegirTarjeta(page, /Lucía Demo Laboratorista/)
  await escribirPin(page, PIN_LABORATORIO)
  await expect(page.getByRole('heading', { name: 'Inicio' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Turnos del día' })).toHaveCount(0)

  // Cinco PIN incorrectos bloquean el PIN de Recepción y exigen la contraseña.
  await bloquear(page)
  await elegirTarjeta(page, /Rubén Demo Recepción/)
  await escribirPin(page, PIN_INCORRECTO)
  await expect(page.getByText('PIN incorrecto. Le quedan 4 intentos.')).toBeVisible()
  for (let restantes = 3; restantes >= 1; restantes--) {
    await escribirPin(page, PIN_INCORRECTO)
    await expect(
      page.getByText(
        `PIN incorrecto. Le quedan ${restantes} intento${restantes === 1 ? '' : 's'}.`,
      ),
    ).toBeVisible()
  }
  await escribirPin(page, PIN_INCORRECTO)
  await expect(page.getByText(/PIN bloqueado por intentos fallidos/)).toBeVisible()
  // Con el PIN bloqueado, ni el correcto sirve: la tarjeta ya no pide PIN.
  await page.reload()
  await elegirTarjeta(page, /Rubén Demo Recepción/)
  await expect(page.getByText(/está bloqueado/)).toBeVisible()
  await expect(page.getByLabel(/^PIN de/)).toHaveCount(0)

  // La contraseña completa lo desbloquea.
  await page.getByRole('link', { name: /correo y contraseña/ }).click()
  await entrarConContrasena(page, 'recepcion@ejemplo.test')
  await bloquear(page)
  await elegirTarjeta(page, /Rubén Demo Recepción/)
  await escribirPin(page, PIN_RECEPCION)
  await expect(page.getByRole('heading', { name: 'Inicio' })).toBeVisible()
})

for (const tema of ['claro', 'noche'] as const) {
  test(`pantalla de bloqueo y PIN de «Mi cuenta» sin violaciones AA (${tema})`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.addInitScript((t) => window.localStorage.setItem('ecoimagen.tema', t), tema)
    await entrarConContrasena(page, 'recepcion@ejemplo.test')

    await page.getByRole('link', { name: 'Mi cuenta' }).click()
    await expect(page.getByText('PIN para cambio rápido de usuario')).toBeVisible()
    await expect(page.getByLabel(/PIN nuevo/)).toBeVisible()
    await page.waitForLoadState('networkidle')
    let r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
    expect(r.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([])

    await bloquear(page)
    await expect(page.getByRole('button', { name: /Rubén Demo Recepción/ })).toBeVisible()
    await elegirTarjeta(page, /Rubén Demo Recepción/)
    await page.waitForLoadState('networkidle')
    r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
    expect(r.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([])
  })
}
