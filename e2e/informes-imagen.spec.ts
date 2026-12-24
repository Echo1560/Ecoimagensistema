/// <reference lib="dom" />
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { cerrarSesion, irA, modulosDelMenu } from './navegacion'

// TITA-253: informe de Ecografía con plantilla dentro del sistema:
// redactar → enviar a validar → firmar → corregir (queda la versión anterior) → imprimir en Recepción.
// Datos 100 % ficticios; deja la caja del administrador como la encontró.
const CLAVE = 'Demo2026!'
const CEDULA = '1300000013'

async function entrar(page: Page, correo: string) {
  await page.goto('/login')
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

test('Eco: redactar con plantilla → firmar → corregir → Recepción imprime, sin subir archivos', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })

  // 1. Caja, paciente y orden de ecografía pagada por transferencia. Se hace con el administrador:
  // el recorrido completo ya cerró la caja de hoy de Recepción y solo el administrador puede reabrirla.
  await entrar(page, 'admin@ejemplo.test')
  await irA(page, 'Caja')
  // Si la caja del administrador ya estaba abierta, solo se abre (y luego se cierra) si estaba cerrada.
  const fondo = page.getByLabel('Fondo inicial (USD)')
  const cuadre = page.getByRole('heading', { name: 'Cuadre' })
  await expect(fondo.or(cuadre)).toBeVisible()
  const abriCaja = await fondo.isVisible()
  if (abriCaja) {
    await fondo.fill('50')
    await page.getByRole('button', { name: 'Abrir caja' }).last().click()
    await expect(cuadre).toBeVisible()
  }
  await irA(page, 'Recepción')
  await page.locator('#busqueda-paciente').fill(CEDULA)
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: `Crear paciente con ${CEDULA}` }).click()
  await page.getByLabel('Apellidos').fill('Prueba Informe')
  await page.getByLabel('Nombres').fill('Marta')
  await page.getByLabel('Sexo').selectOption({ label: 'Femenino' })
  await page.getByLabel('Fecha de nacimiento').fill('1985-03-20')
  await page.getByLabel('Celular (WhatsApp)').fill('0991234568')
  await page.getByRole('button', { name: 'Guardar' }).click()
  await expect(page.getByLabel('Ficha del paciente')).toBeVisible()
  await page.getByRole('button', { name: /Nueva orden/ }).click()
  await page.getByLabel(/Buscar servicio/).fill('ECO-ABD')
  await page.keyboard.press('Enter')
  await page.getByLabel('Transferencia (USD)').fill('25')
  await page.getByLabel('Referencia de la transferencia').fill('E2E-INF-001')
  await page.getByRole('button', { name: 'Cobrar' }).click()
  const cobrada = page.getByLabel('Orden cobrada')
  await expect(cobrada.getByText('Orden pagada')).toBeVisible()
  // El técnico no ve el nombre del paciente en Estudios: la tarjeta se reconoce por el código de la orden.
  const orden = (await cobrada.innerText()).match(/ORD-\d+/)?.[0]
  expect(orden).toBeTruthy()
  await cobrada.getByRole('button', { name: 'Terminar' }).click()
  await cerrarSesion(page)

  // 2. Técnico de Eco: inicia, elige la plantilla y guarda el borrador
  await entrar(page, 'ecografia@ejemplo.test')
  await irA(page, 'Estudios')
  const tarjeta = page.getByRole('listitem').filter({ hasText: orden! })
  await tarjeta.getByRole('button', { name: 'Iniciar' }).click()
  await tarjeta.getByRole('link', { name: /Informe del estudio/ }).click()
  await expect(page.getByRole('heading', { name: 'Informe del estudio', level: 1 })).toBeVisible()
  await page.getByLabel('Plantilla del informe').selectOption({ label: 'Abdomen completo' })
  // Dentro de la pantalla: la notificación de «Iniciar» ofrece un botón con el mismo nombre.
  await page
    .getByRole('region', { name: 'Informe del estudio' })
    .getByRole('button', { name: 'Redactar informe' })
    .click()
  await expect(
    page.getByRole('button', { name: 'Redactar informe', includeHidden: true }),
  ).toHaveCount(0)
  await expect(page.getByLabel('Hígado')).toContainText('ecogenicidad normales')
  await page.getByLabel(/Conclusión/).fill('Estudio ecográfico abdominal sin alteraciones.')
  await page.getByRole('button', { name: 'Guardar borrador' }).click()
  await expect(page.getByText('Borrador guardado.')).toBeVisible()
  const urlInforme = page.url()

  // Accesibilidad AA del editor, en claro y en noche
  await sinViolaciones(page)
  await page.evaluate(() => window.localStorage.setItem('ecoimagen.tema', 'noche'))
  await page.reload()
  await expect(page.getByLabel('Hígado')).toBeVisible()
  await sinViolaciones(page)
  await page.evaluate(() => window.localStorage.removeItem('ecoimagen.tema'))
  await page.reload()

  // 3. Enviar a validar y firmar, sin subir ningún archivo
  await page.getByRole('button', { name: 'Guardar y enviar a validar' }).click()
  await expect(page.getByText('Estudio enviado a validar.')).toBeVisible()
  await page.getByRole('button', { name: 'Validar y firmar' }).click()
  await expect(page.getByText('Estudio validado y completado.')).toBeVisible()
  await expect(page.getByText(/Firmado por .*DEMO-ECO-0001/)).toBeVisible()

  // 4. Corregir con motivo: la versión anterior queda visible
  await page.getByRole('button', { name: 'Corregir informe' }).click()
  await page.getByLabel('Motivo de la corrección').fill('Se aclara el tamaño del hígado')
  await page.getByRole('button', { name: 'Abrir corrección' }).click()
  await expect(page.getByText('Corrección en borrador (versión 2)')).toBeVisible()
  await page.getByLabel(/Conclusión/).fill('Hígado de tamaño normal. Sin alteraciones.')
  await page.getByRole('button', { name: 'Guardar y firmar corrección' }).click()
  await expect(page.getByText('Corrección firmada: es la nueva versión del informe.')).toBeVisible()
  await expect(page.getByText('Informe corregido — versión 2', { exact: true })).toBeVisible()
  await page
    .getByRole('region', { name: 'Versiones del informe' })
    .getByRole('button', { name: 'Ver esta versión' })
    .click()
  await expect(page.getByText('Está viendo la versión 1, que fue reemplazada.')).toBeVisible()
  await expect(
    page.getByText('Estudio ecográfico abdominal sin alteraciones.').first(),
  ).toBeVisible()
  await cerrarSesion(page)

  // 5. Recepción lee el informe firmado y lo imprime con el membrete y la leyenda
  await entrar(page, 'recepcion@ejemplo.test')
  await page.goto(urlInforme)
  await expect(page.getByText('Informe corregido — versión 2', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Imprimir informe' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Corregir informe' })).toHaveCount(0)
  await page.emulateMedia({ media: 'print', reducedMotion: 'reduce' })
  const hoja = page.locator('.informe-a4')
  await expect(hoja).toContainText('CONFIDENCIAL')
  await expect(hoja).toContainText('Prueba Informe')
  await expect(hoja).toContainText('INFORME CORREGIDO — versión 2')
  await expect(hoja).toContainText('Hígado de tamaño normal')
  await expect(hoja).toContainText('Registro profesional: DEMO-ECO-0001')
  await expect(hoja.locator('[data-membrete="a4"]')).toBeVisible()
  await page.emulateMedia({ media: 'screen' })

  // 6. Se deja la caja como estaba
  if (abriCaja) {
    await cerrarSesion(page)
    await entrar(page, 'admin@ejemplo.test')
    await irA(page, 'Caja')
    await page.getByLabel('Billete de $50').fill('1')
    await expect(page.getByText('La caja cuadra')).toBeVisible()
    await page.getByRole('button', { name: 'Cerrar caja' }).click()
    await page.getByRole('button', { name: 'Sí, cerrar caja' }).click()
    await expect(
      page.getByLabel('Reporte de cierre de caja').getByText('CIERRE DE CAJA'),
    ).toBeVisible()
  }
})

for (const tema of ['claro', 'noche'] as const) {
  test(`plantillas de informe: el dueño las ve y crea una; accesibilidad AA (${tema})`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.addInitScript((t) => window.localStorage.setItem('ecoimagen.tema', t), tema)
    await entrar(page, 'dueno@ejemplo.test')
    await irA(page, 'Plantillas de informe')
    await expect(
      page.getByRole('heading', { name: 'Plantillas de informe', level: 1 }),
    ).toBeVisible()
    await expect(page.getByText('Abdomen completo')).toBeVisible()
    await expect(page.getByText('Panorámica')).toBeVisible()
    await sinViolaciones(page)

    if (tema === 'claro') {
      await page.getByRole('button', { name: 'Nueva plantilla' }).click()
      await page.getByLabel('Nombre de la plantilla').fill('Plantilla E2E')
      await page.getByLabel('Título del informe').fill('Informe de prueba E2E')
      await page.getByLabel('Título de la sección 1').fill('Hallazgos')
      await page.getByLabel('Texto predefinido de la sección 1').fill('Sin hallazgos de ___')
      await sinViolaciones(page)
      await page.getByRole('button', { name: 'Guardar plantilla' }).click()
      await expect(page.getByText('Plantilla guardada.')).toBeVisible()
      await expect(page.getByText('Plantilla E2E')).toBeVisible()
      // No se pueden borrar: se desactiva para dejar el catálogo limpio.
      await page.getByRole('button', { name: 'Desactivar Plantilla E2E' }).click()
      await expect(page.getByText('Plantilla desactivada.')).toBeVisible()
    }
  })
}

test('recepción y técnico no ven las plantillas de informe en el menú', async ({ page }) => {
  await entrar(page, 'recepcion@ejemplo.test')
  expect(await modulosDelMenu(page)).not.toContain('Plantillas de informe')
  await cerrarSesion(page)
  await entrar(page, 'ecografia@ejemplo.test')
  expect(await modulosDelMenu(page)).not.toContain('Plantillas de informe')
})
