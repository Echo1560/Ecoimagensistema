/// <reference lib="dom" />
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

// TITA-241: Configuración → Datos del centro. Deja los datos como estaban al terminar,
// porque `tema-accesibilidad.spec.ts` corre después sobre la misma BD.
const CLAVE = 'Demo2026!'
const TITULO = 'Datos del centro'

async function entrar(page: Page, correo: string) {
  await page.goto('/#/login')
  await page.getByLabel('Correo').fill(correo)
  await page.getByLabel('Contraseña').fill(CLAVE)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: 'Inicio' })).toBeVisible()
}

async function abrir(page: Page) {
  await page.getByRole('link', { name: TITULO }).click()
  await expect(page.getByRole('heading', { name: TITULO, level: 1 })).toBeVisible()
  await expect(page.getByLabel('Nombre comercial')).toHaveValue(/.+/)
  await page.waitForLoadState('networkidle')
}

for (const tema of ['claro', 'noche'] as const) {
  test(`datos del centro: accesibilidad AA (${tema})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.addInitScript((t) => window.localStorage.setItem('ecoimagen.tema', t), tema)
    await entrar(page, 'admin@ejemplo.test')
    await abrir(page)
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
    expect(r.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([])
  })
}

// Un SVG con script: se guarda como PNG (el bucket solo acepta PNG) y el script nunca corre.
const SVG = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="80"><script>window.__svg=1</script>' +
    '<rect width="200" height="80" fill="#1d4ed8"/><text x="20" y="50" fill="#fff">ECO</text></svg>',
)

test('el admin sube un logo SVG: se guarda como PNG a color y en blanco y negro', async ({
  page,
}) => {
  await entrar(page, 'admin@ejemplo.test')
  await abrir(page)
  await page.getByLabel(/Subir logo|Cambiar logo/).setInputFiles({
    name: 'logo.svg',
    mimeType: 'image/svg+xml',
    buffer: SVG,
  })
  await page.getByRole('button', { name: 'Guardar' }).click()
  await expect(page.getByText('Datos del centro guardados').last()).toBeVisible()
  const logo = page.getByRole('img', { name: 'Logo actual del centro' })
  await expect(logo).toBeVisible()
  const src = (await logo.getAttribute('src')) ?? ''
  expect(src).toMatch(/\/storage\/v1\/object\/public\/centro\/logo\/[0-9a-f-]{36}\.png$/)
  const color = await page.request.get(src)
  expect(color.headers()['content-type']).toBe('image/png')
  const mono = await page.request.get(src.replace(/\.png$/, '-mono.png'))
  expect(mono.headers()['content-type']).toBe('image/png')
  expect(await page.evaluate(() => (window as unknown as { __svg?: number }).__svg)).toBeUndefined()

  // Se quita para dejar la BD como estaba.
  await page.getByRole('button', { name: 'Quitar logo' }).click()
  await page.getByRole('button', { name: 'Guardar' }).click()
  await expect(page.getByText('Datos del centro guardados').last()).toBeVisible()
  await expect(logo).toHaveCount(0)
})

test('el dueño cambia el teléfono y se guarda; recepción solo lo lee', async ({ page }) => {
  await entrar(page, 'dueno@ejemplo.test')
  await abrir(page)
  const telefonos = page.getByLabel('Teléfonos (opcional)')
  const antes = await telefonos.inputValue()
  await telefonos.fill('05 000 0241')
  await expect(page.getByLabel('Vista previa del membrete')).toContainText('05 000 0241')
  await page.getByRole('button', { name: 'Guardar' }).click()
  await expect(page.getByText('Datos del centro guardados').last()).toBeVisible()

  await page.reload()
  await expect(page.getByLabel('Teléfonos (opcional)')).toHaveValue('05 000 0241')

  // Recepción ve los datos guardados, sin poder editarlos.
  await page.getByRole('button', { name: 'Cerrar sesión' }).click()
  await entrar(page, 'recepcion@ejemplo.test')
  await abrir(page)
  await expect(page.getByLabel('Teléfonos (opcional)')).toHaveValue('05 000 0241')
  await expect(page.getByLabel('Teléfonos (opcional)')).toHaveAttribute('readonly', '')
  await expect(page.getByRole('button', { name: 'Guardar' })).toHaveCount(0)

  // Se deja como estaba.
  await page.getByRole('button', { name: 'Cerrar sesión' }).click()
  await entrar(page, 'dueno@ejemplo.test')
  await abrir(page)
  await page.getByLabel('Teléfonos (opcional)').fill(antes)
  await page.getByRole('button', { name: 'Guardar' }).click()
  await expect(page.getByText('Datos del centro guardados').last()).toBeVisible()
})
