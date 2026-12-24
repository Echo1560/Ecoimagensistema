/// <reference lib="dom" />
import AxeBuilder from '@axe-core/playwright'
import { createClient } from '@supabase/supabase-js'
import { expect, test, type Page } from '@playwright/test'
import { entornoSupabase } from './entorno'

// TITA-272: Recepción con el cobro siempre a la vista. Usa la caja del Dueño, que ningún otro
// recorrido toca, y corre al final (orden alfabético): sus cobros moverían las líneas base de
// `tema-accesibilidad` y las cifras exactas de `flujo-completo`. Datos 100 % ficticios.
const CLAVE = 'Demo2026!'
const CORREO = 'dueno@ejemplo.test'
const CEDULA = '1331106656'
const OCHO = ['ECO-ABD', 'LAB-BH', 'LAB-GLU', 'LAB-URE', 'LAB-CRE', 'LAB-AUR', 'LAB-COL', 'LAB-TRI']

test.use({ viewport: { width: 1366, height: 768 } })

async function abrirRecepcion(page: Page) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/#/login')
  await page.getByLabel('Correo').fill(CORREO)
  await page.getByLabel('Contraseña').fill(CLAVE)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: 'Inicio' })).toBeVisible()
  await page.waitForLoadState('networkidle')
  await page.goto('/#/recepcion')
  await expect(page.locator('#busqueda-paciente')).toBeFocused()
}

/** Solo teclado: busca al paciente, F5 y, la primera vez, abre la caja. */
async function abrirOrden(page: Page) {
  await page.keyboard.type(CEDULA)
  await page.keyboard.press('Enter')
  await expect(page.getByRole('article', { name: 'Ficha del paciente' })).toBeVisible()
  await page.keyboard.press('F5')
  const fondo = page.getByLabel('Fondo inicial (USD)')
  const buscador = page.getByLabel(/Buscar servicio/)
  await expect(fondo.or(buscador)).toBeFocused()
  if (await fondo.isVisible()) {
    await page.keyboard.type('50')
    await page.keyboard.press('Enter')
  }
  await expect(buscador).toBeFocused()
}

async function agregar(page: Page, codigos: string[]) {
  for (const codigo of codigos) {
    await page.keyboard.type(codigo)
    await page.keyboard.press('Enter')
    await expect(page.getByLabel(/Buscar servicio/)).toHaveValue('')
    await expect(page.getByLabel(/Buscar servicio/)).toBeFocused()
  }
}

async function contarOrdenesYPagos() {
  const { url, clave } = entornoSupabase()
  const api = createClient(url, clave)
  const { error } = await api.auth.signInWithPassword({ email: CORREO, password: CLAVE })
  expect(error).toBeNull()
  const contar = async (tabla: 'orden' | 'pago') => {
    const r = await api.from(tabla).select('*', { count: 'exact', head: true })
    expect(r.error).toBeNull()
    return r.count!
  }
  return { ordenes: await contar('orden'), pagos: await contar('pago') }
}

const desborde = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

async function sinViolaciones(page: Page) {
  await page.waitForLoadState('networkidle')
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([])
}

test('orden de 2 servicios en efectivo solo con teclado, de la búsqueda a «Terminar»', async ({
  page,
}) => {
  await abrirRecepcion(page)
  await abrirOrden(page)

  // Las flechas eligen otra sugerencia y Enter la agrega.
  await page.keyboard.type('ecografía')
  const opciones = page.getByRole('listbox', { name: 'Resultados de servicios' })
  await expect(opciones.getByRole('option', { selected: true })).toHaveCount(1)
  await page.keyboard.press('ArrowDown')
  const segunda = opciones.getByRole('option').nth(1)
  await expect(segunda).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Enter')
  await agregar(page, ['LAB-BH'])
  await expect(
    page.getByRole('list', { name: 'Servicios de la orden' }).getByRole('listitem'),
  ).toHaveCount(2)

  // Con el buscador vacío, Enter pasa al efectivo; Tab llega a «Exacto».
  await page.keyboard.press('Enter')
  await expect(page.getByLabel('Efectivo recibido (USD)')).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: /^Exacto/ })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByLabel('Efectivo recibido (USD)')).toHaveValue(/^\d+\.\d{2}$/)
  await expect(page.getByText(/Saldo:\s*\$0,00/)).toBeVisible()
  await page.keyboard.press('Control+Enter')

  const cobrada = page.getByLabel('Orden cobrada')
  await expect(cobrada.getByText('Orden pagada')).toBeVisible()
  await expect(cobrada.getByRole('button', { name: 'Terminar' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('article', { name: 'Ficha del paciente' })).toBeVisible()
})

test('con 8 servicios a 1366×768, total, vuelto y «Cobrar» se ven sin desplazar', async ({
  page,
}) => {
  await abrirRecepcion(page)
  await abrirOrden(page)
  await agregar(page, OCHO)
  await page.keyboard.press('Enter')
  await page.keyboard.type('100')
  const cobro = page.getByRole('region', { name: 'Cobro' })
  const claves = [
    cobro.getByText('Total', { exact: true }),
    cobro.getByText(/Vuelto:/),
    cobro.getByRole('button', { name: 'Cobrar' }),
  ]
  const todoALaVista = async () => {
    for (const clave of claves) await expect(clave).toBeInViewport({ ratio: 1 })
  }
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
  await todoALaVista()
  // Ni con el descuento abierto (motivo, usuario y clave), ni al bajar por la página.
  await page.getByRole('button', { name: /^Descuento/ }).click()
  await page.getByLabel('Descuento (USD)').fill('1')
  await expect(page.getByLabel('Clave del Admin')).toBeVisible()
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
  await todoALaVista()
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await todoALaVista()
})

test('«Exacto» descuenta la transferencia y un doble clic o doble Enter no duplica nada', async ({
  page,
}) => {
  await abrirRecepcion(page)
  const antes = await contarOrdenesYPagos()
  // Respuestas lentas: el segundo intento llega con el primero todavía en curso.
  await page.route('**/rest/v1/rpc/**', async (ruta) => {
    await new Promise((r) => setTimeout(r, 300))
    await ruta.continue()
  })

  await abrirOrden(page)
  await agregar(page, ['ECO-ABD', 'LAB-BH'])
  await page.getByLabel('Transferencia (USD)').fill('11')
  await page.getByLabel('Referencia de la transferencia').fill('E2E-272')
  await page.getByRole('button', { name: /^Exacto/ }).click()
  await expect(page.getByLabel('Efectivo recibido (USD)')).toHaveValue('20.00')
  await expect(page.getByText(/Saldo:\s*\$0,00/)).toBeVisible()
  await page.getByRole('button', { name: 'Cobrar' }).dblclick()
  await expect(page.getByText('Orden pagada').first()).toBeVisible()
  // Una orden y dos pagos: efectivo y transferencia.
  expect(await contarOrdenesYPagos()).toEqual({
    ordenes: antes.ordenes + 1,
    pagos: antes.pagos + 2,
  })
  await page.getByRole('button', { name: 'Terminar' }).click()

  await page.keyboard.press('F5')
  await expect(page.getByLabel(/Buscar servicio/)).toBeFocused()
  await agregar(page, ['LAB-GLU'])
  await page.keyboard.press('Enter')
  await page.keyboard.type('5')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await expect(page.getByLabel('Orden cobrada').getByText(/Vuelto:\s*\$2,00/)).toBeVisible()
  expect(await contarOrdenesYPagos()).toEqual({
    ordenes: antes.ordenes + 2,
    pagos: antes.pagos + 3,
  })
})

test('si el Admin no autoriza el descuento, el bloque se abre con el foco en el error y sin perder datos', async ({
  page,
}) => {
  await abrirRecepcion(page)
  const antes = await contarOrdenesYPagos()
  await abrirOrden(page)
  await agregar(page, ['ECO-ABD'])
  const bloque = page.getByRole('button', { name: /^Descuento/ })
  await expect(bloque).toHaveAttribute('aria-expanded', 'false')
  await bloque.click()
  await page.getByLabel('Descuento (USD)').fill('5')
  await page.getByLabel('Motivo del descuento').fill('Convenio de prueba')
  await page.getByLabel('Usuario del Admin (correo)').fill('admin@ejemplo.test')
  await page.getByLabel('Clave del Admin').fill('clave-incorrecta')
  // Plegado: el error lo tiene que abrir.
  await bloque.click()
  await expect(page.getByLabel('Clave del Admin')).toBeHidden()
  await page.getByRole('button', { name: /^Exacto/ }).click()
  await expect(page.getByLabel('Efectivo recibido (USD)')).toHaveValue('20.00')
  await page.getByRole('button', { name: 'Cobrar' }).click()

  await expect(page.getByRole('alert')).toContainText('Correo o contraseña incorrectos')
  await expect(bloque).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByLabel('Clave del Admin')).toBeFocused()
  await expect(page.getByLabel('Descuento (USD)')).toHaveValue('5')
  await expect(page.getByLabel('Motivo del descuento')).toHaveValue('Convenio de prueba')
  await expect(page.getByLabel('Usuario del Admin (correo)')).toHaveValue('admin@ejemplo.test')
  await expect(page.getByLabel('Efectivo recibido (USD)')).toHaveValue('20.00')
  expect(await contarOrdenesYPagos()).toEqual(antes)

  await page.keyboard.type(CLAVE)
  await page.keyboard.press('Enter')
  await expect(page.getByLabel('Orden cobrada')).toContainText('Total $20,00')
})

test('orden externa con adjunto y abono', async ({ page }) => {
  await abrirRecepcion(page)
  await abrirOrden(page)
  await agregar(page, ['ECO-ABD'])
  await page.getByLabel('Origen').selectOption('EXTERNA')
  await page.locator('input[type="file"]').setInputFiles({
    name: 'orden-ficticia.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4\n%%EOF\n'),
  })
  await expect(page.getByText('orden-ficticia.pdf')).toBeVisible()
  await page.getByLabel('Efectivo recibido (USD)').fill('10')
  await page.getByRole('button', { name: 'Registrar abono' }).click()
  const cobrada = page.getByLabel('Orden cobrada')
  await expect(cobrada.getByText('Abono registrado')).toBeVisible()
  await expect(cobrada).toContainText('Saldo pendiente $15,00')
})

for (const tema of ['claro', 'noche'] as const) {
  test(`ficha, alta, orden y cobro: sin desborde ni violaciones AA (${tema})`, async ({ page }) => {
    await page.addInitScript((t) => window.localStorage.setItem('ecoimagen.tema', t), tema)
    await abrirRecepcion(page)
    const revisar = async () => {
      for (const width of [1366, 1093, 820, 390]) {
        await page.setViewportSize({ width, height: width === 390 ? 844 : 768 })
        // La barra superior se reacomoda con JS al cambiar el ancho: se espera a que termine.
        await expect
          .poll(() => desborde(page), { message: `desborde a ${width} px` })
          .toBeLessThanOrEqual(0)
        if (width === 1366 || width === 390) await sinViolaciones(page)
      }
      await page.setViewportSize({ width: 1366, height: 768 })
    }

    await page.keyboard.press('F3')
    await page.getByRole('button', { name: 'Guardar' }).click()
    await expect(page.getByLabel('Identificación', { exact: true })).toBeFocused()
    await revisar()
    await page.keyboard.press('Escape')

    await expect(page.locator('#busqueda-paciente')).toBeFocused()
    await page.keyboard.type(CEDULA)
    await page.keyboard.press('Enter')
    await expect(page.getByRole('listitem', { name: /^Orden ORD-/ }).first()).toBeVisible()
    await revisar()

    await page.keyboard.press('F5')
    await expect(page.getByLabel(/Buscar servicio/)).toBeFocused()
    await agregar(page, OCHO)
    await page.keyboard.type('lab')
    await expect(page.getByRole('listbox', { name: 'Resultados de servicios' })).toBeVisible()
    await sinViolaciones(page)
    // El primer Esc borra la búsqueda y no cancela la orden.
    await page.keyboard.press('Escape')
    await page.keyboard.press('Enter')
    await page.keyboard.type('100')
    await page.getByRole('button', { name: /^Descuento/ }).click()
    await page.getByLabel('Descuento (USD)').fill('1')
    await revisar()

    // En el celular el total y «Cobrar» van al pie, y el campo enfocado no queda debajo.
    await page.setViewportSize({ width: 390, height: 844 })
    const cobrar = page.getByRole('button', { name: 'Cobrar' })
    await page.evaluate(() => window.scrollTo(0, 0))
    await expect(cobrar).toBeInViewport({ ratio: 1 })
    await page.getByLabel('Clave del Admin').focus()
    const [campo, barra] = await Promise.all([
      page.getByLabel('Clave del Admin').boundingBox(),
      page.locator('[data-barra-cobro]').boundingBox(),
    ])
    expect(campo!.y + campo!.height).toBeLessThanOrEqual(barra!.y)
    await page.getByLabel('Descuento (USD)').fill('')
    await cobrar.click()

    // Vuelto, turnos, impresión y «Terminar», sin desplazar también en el celular.
    const cobrada = page.getByLabel('Orden cobrada')
    for (const clave of [
      cobrada.getByText(/Vuelto:/),
      cobrada.getByRole('heading', { name: 'Turnos' }),
      cobrada.getByRole('button', { name: 'Imprimir recibo' }),
      cobrada.getByRole('button', { name: 'Imprimir turnos' }),
      cobrada.getByRole('button', { name: 'Terminar' }),
    ]) {
      await expect(clave).toBeInViewport({ ratio: 1 })
    }
    await revisar()
  })
}
