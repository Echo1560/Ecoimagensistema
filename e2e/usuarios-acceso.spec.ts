/// <reference lib="dom" />
import { readFileSync } from 'node:fs'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

// TITA-277: usuarios, auditoría, configuración, acceso, sala y resultados del paciente. Deja los
// datos como estaban. La sala y `/r/:token` usan respuestas fijas: aquí se prueba la pantalla.
const CLAVE = 'Demo2026!'
const ANCHOS = [1366, 1093, 820, 390]
const TEMAS = ['claro', 'noche'] as const
const TOKEN = 'a'.repeat(64)

test.use({ actionTimeout: 10_000 })

async function fijarTema(page: Page, tema: string) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.addInitScript((t) => window.localStorage.setItem('ecoimagen.tema', t), tema)
}

async function entrar(page: Page, correo = 'admin@ejemplo.test') {
  await page.goto('/#/login')
  await page.getByLabel('Correo').fill(correo)
  await page.getByLabel('Contraseña').fill(CLAVE)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: 'Inicio' })).toBeVisible()
}

async function ir(page: Page, ruta: string, titulo: string) {
  await page.waitForLoadState('networkidle')
  await page.goto(`/#${ruta}`)
  await expect(page.getByRole('heading', { name: titulo, level: 1 })).toBeVisible()
  await page.waitForLoadState('networkidle')
}

/** Axe A y AA a 1366 y 390 px, y sin desborde de la página ni del diálogo en los cuatro anchos. */
async function revisar(page: Page, donde: string) {
  for (const width of ANCHOS) {
    await page.setViewportSize({ width, height: 844 })
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const sobra = (e: Element | null) => (e ? e.scrollWidth - e.clientWidth : 0)
            return Math.max(
              sobra(document.documentElement),
              sobra(document.querySelector('[role="dialog"], [role="alertdialog"]')),
            )
          }),
        { message: `${donde} a ${width} px`, timeout: 3_000 },
      )
      .toBeLessThanOrEqual(0)
    if (width !== 1366 && width !== 390) continue
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
    expect(
      r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`),
      `${donde} a ${width} px`,
    ).toEqual([])
  }
  await page.setViewportSize({ width: 1366, height: 768 })
}

const INFORME = {
  estudio_id: 1,
  version: 1,
  motivo_correccion: null,
  validado_at: '2026-12-10T15:00:00Z',
  validado_nombre: 'Técnica Ficticia',
  validado_registro: 'REG-1',
  servicio: 'Glucosa',
  orden: 'ORD-000123',
  paciente: {
    nombre: 'Ficticia Ana',
    identificacion: '0000000000',
    sexo: 'Femenino',
    edad: '36 años',
  },
  parametros: [
    {
      codigo: 'GLU',
      nombre: 'Glucosa',
      tipo: 'NUMERICO',
      unidad: 'mg/dL',
      rango_minimo: 70,
      rango_maximo: 100,
      rango_texto: null,
      valor: '130',
      fuera_rango: true,
      bandera: 'ALTO',
    },
  ],
}

/** El servidor de resultados, con respuestas fijas. Anota lo que se le envía. */
async function simularResultados(page: Page) {
  const pedidos: Record<string, unknown>[] = []
  await page.route('**/functions/v1/resultados-paciente', async (r) => {
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 200, headers: cors })
    const cuerpo = r.request().postDataJSON() as Record<string, unknown>
    pedidos.push(cuerpo)
    const respuesta =
      cuerpo.accion === 'estado'
        ? { estado: 'OK' }
        : cuerpo.fecha_nacimiento !== '1990-05-04'
          ? { estado: 'FECHA_INCORRECTA', intentos_restantes: 4 }
          : cuerpo.accion === 'abrir'
            ? {
                estado: 'OK',
                paciente: 'Ana Ficticia',
                orden: 'ORD-000123',
                fecha: '2026-12-10',
                expira_at: '2026-12-17T15:00:00Z',
                estudios: [
                  {
                    id: 1,
                    servicio: 'Glucosa',
                    area: 'Laboratorio',
                    listo: true,
                    informe: true,
                    archivos: [
                      {
                        id: 7,
                        nombre: `${'resultado-de-laboratorio-'.repeat(4)}.pdf`,
                        tipo_mime: 'application/pdf',
                        tamano_bytes: 1000,
                      },
                    ],
                  },
                  {
                    id: 2,
                    servicio: 'Ecografía abdominal',
                    area: 'Ecografía',
                    listo: false,
                    informe: false,
                    archivos: [],
                  },
                ],
              }
            : { estado: 'OK', tipo: 'INFORME', informe: INFORME }
    return r.fulfill({ json: respuesta, headers: cors })
  })
  return pedidos
}

for (const tema of TEMAS) {
  test(`usuarios y auditoría: AA y anchos (${tema})`, async ({ page }) => {
    await fijarTema(page, tema)
    await entrar(page)
    await ir(page, '/usuarios', 'Usuarios')
    await revisar(page, 'Usuarios')
    await page.getByRole('button', { name: 'Nuevo usuario' }).click()
    await page.getByLabel('Rol').selectOption('tecnico')
    await expect(page.getByLabel('Área')).toBeVisible()
    await revisar(page, 'Nuevo usuario')
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Sí, descartar' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)

    await ir(page, '/auditoria', 'Auditoría')
    await page.getByRole('button', { name: 'Ver antes/después' }).first().click()
    await expect(page.getByRole('table', { name: 'Antes y después' })).toBeVisible()
    await revisar(page, 'Auditoría')
    await page.getByRole('tab', { name: 'Accesos a expedientes' }).click()
    await expect(page.getByLabel('N.º de paciente')).toBeVisible()
    await page.waitForLoadState('networkidle')
    await revisar(page, 'Accesos')
  })

  test(`configuración y mi cuenta: AA y anchos (${tema})`, async ({ page }) => {
    await fijarTema(page, tema)
    await entrar(page)
    await ir(page, '/configuracion/limites-criticos', 'Límites críticos de laboratorio')
    await page.getByRole('button', { name: 'Nuevo límite' }).click()
    await page.getByLabel('Crítico bajo').fill('abc')
    await page.getByLabel('Parámetro').selectOption({ index: 1 })
    await page.getByRole('button', { name: 'Guardar límite' }).click()
    await expect(page.getByText('Escriba un número.')).toBeVisible()
    await expect(page.getByLabel('Crítico bajo')).toBeFocused()
    await revisar(page, 'Nuevo límite')
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Sí, descartar' }).click()

    await ir(page, '/configuracion/centro', 'Datos del centro')
    await revisar(page, 'Datos del centro')
    await ir(page, '/cuenta', 'Mi cuenta')
    await expect(page.getByLabel('Repita el PIN')).toBeVisible()
    await revisar(page, 'Mi cuenta')
  })

  test(`importar: vista previa sin guardar, AA y anchos (${tema})`, async ({ page }) => {
    await fijarTema(page, tema)
    await entrar(page)
    await ir(page, '/configuracion/importar', 'Importar desde Excel')
    await expect(page.getByText('Ningún archivo elegido')).toBeVisible()
    const descarga = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Descargar plantilla (.xlsx)' }).click()
    const plantilla = await (await descarga).path()
    const aplicadas: unknown[] = []
    page.on('request', (r) => {
      if (r.url().includes('/rpc/') && r.postData()?.includes('"p_aplicar":true')) {
        aplicadas.push(r.url())
      }
    })
    const selector = page.getByLabel('Excel completado')
    await selector.setInputFiles({
      name: 'servicios.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: readFileSync(plantilla),
    })
    const titulo = page.getByRole('heading', { name: /Vista previa \(aún no se guardó nada\)/ })
    await expect(titulo).toBeFocused()
    await expect(page.getByText('servicios.xlsx')).toBeVisible()
    await revisar(page, 'Importar')
    await page.getByRole('button', { name: 'Cancelar' }).click()
    await expect(titulo).toHaveCount(0)
    await expect(selector).toBeFocused()
    expect(aplicadas).toEqual([])

    await selector.setInputFiles({
      name: 'a.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('x'),
    })
    await expect(page.getByRole('alert')).toBeFocused()
  })

  test(`sala: AA, anchos y legible en 1920×1080 (${tema})`, async ({ page }) => {
    await fijarTema(page, tema)
    await entrar(page, 'recepcion@ejemplo.test')
    await page.route('**/rpc/sala_llamados', (r) =>
      r.fulfill({
        json: ['LAB-012', 'ECO-003', 'RX-001', 'DEN-004', 'LAB-011'].map((codigo, i) => ({
          codigo,
          area: codigo.split('-')[0],
          llamado_at: `2026-12-24T15:0${9 - i}:00Z`,
        })),
      }),
    )
    await page.goto('/#/sala')
    const codigo = page.getByTestId('sala-actual')
    await expect(codigo).toHaveText('LAB-012')
    await revisar(page, 'Sala')
    // En una pantalla de 1366×768 también cabe todo sin desplazar.
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollHeight))
      .toBeLessThanOrEqual(768)
    await page.setViewportSize({ width: 1920, height: 1080 })
    // Todo cabe sin desplazar y nada baja de 24 px, salvo el botón de sonido.
    // Con reintento: tras cambiar el ancho, la página tarda un pintado en reacomodarse.
    await expect(async () => {
      const medidas = await page.evaluate(() => ({
        alto: document.documentElement.scrollHeight,
        menor: Math.min(
          ...Array.from(document.querySelectorAll('main p, main h1, main h2'), (e) =>
            parseFloat(getComputedStyle(e).fontSize),
          ),
        ),
      }))
      expect(medidas.alto).toBeLessThanOrEqual(1080)
      expect(medidas.menor).toBeGreaterThanOrEqual(24)
      const tamano = await codigo.evaluate((e) => parseFloat(getComputedStyle(e).fontSize))
      expect(tamano).toBeGreaterThanOrEqual(200)
    }).toPass({ timeout: 5_000 })
  })

  test(`resultados del paciente: sin sesión, AA, anchos e impresión (${tema})`, async ({
    page,
  }) => {
    await fijarTema(page, tema)
    const pedidos = await simularResultados(page)
    await page.goto(`/#/r/${TOKEN}`)
    await expect(page.getByText('Resultados de sus exámenes')).toBeVisible()
    // Ni la barra del sistema ni datos del paciente antes de confirmar.
    await expect(page.getByRole('navigation')).toHaveCount(0)
    await expect(page.getByRole('button')).toHaveText(['Ver mis resultados'])
    await revisar(page, 'Confirmar fecha')

    await page.getByLabel('Fecha de nacimiento').fill('1990-05-05')
    await page.getByRole('button', { name: 'Ver mis resultados' }).click()
    await expect(page.getByRole('alert')).toContainText('Le quedan 4 intentos')
    await page.getByLabel('Fecha de nacimiento').fill('1990-05-04')
    await page.getByRole('button', { name: 'Ver mis resultados' }).click()
    await expect(page.getByText('Orden ORD-000123 del 10/12/2026.')).toBeVisible()
    await revisar(page, 'Estudios')

    await page.getByRole('button', { name: 'Ver informe' }).click()
    await expect(page.getByText('Informe de laboratorio')).toBeVisible()
    await revisar(page, 'Informe')
    await page.emulateMedia({ media: 'print' })
    await expect(page.getByText('Informe de laboratorio')).toBeVisible()
    await expect(page.getByRole('button')).toHaveCount(0)
    await expect(page.getByText('Resultados de sus exámenes')).toBeHidden()
    // En desarrollo React repite el primer efecto: «estado» puede salir dos veces.
    const acciones = pedidos.map((p) => p.accion)
    expect(acciones.slice(acciones.lastIndexOf('estado'))).toEqual([
      'estado',
      'abrir',
      'abrir',
      'descargar',
    ])
  })
}

test('auditoría: 25 filas por página y un filtro vuelve a la primera', async ({ page }) => {
  await fijarTema(page, 'claro')
  await entrar(page)
  const consultas: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'GET' && r.url().includes('/rest/v1/audit_log')) consultas.push(r.url())
  })
  await ir(page, '/auditoria', 'Auditoría')
  const filas = page.getByRole('table', { name: 'Cambios en datos' }).getByRole('row')
  await expect(filas).toHaveCount(26)
  const antes = consultas.length
  expect(consultas.at(-1)).toContain('limit=200')
  const siguiente = page.getByRole('button', { name: 'Siguiente' })
  await siguiente.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByText(/^Página 2 de /)).toBeVisible()
  await expect(siguiente).toBeFocused()
  // La página nueva se lee desde su primera fila, sin quedar debajo de la barra.
  await expect(filas.nth(1)).toBeInViewport()
  expect(consultas.length).toBe(antes)
  await page.getByLabel('Desde').fill('2020-01-01')
  await expect(page.getByText(/^Página 1 de /)).toBeVisible()
})

test('desactivar un usuario pide confirmación, le corta el acceso y se puede reactivar', async ({
  page,
}) => {
  await fijarTema(page, 'claro')
  await entrar(page)
  await ir(page, '/usuarios', 'Usuarios')
  const fila = page.getByRole('row').filter({ hasText: 'Dental' })
  const desactivar = fila.getByRole('button', { name: /^Desactivar a / })
  await desactivar.click()
  const dialogo = page.getByRole('alertdialog')
  await expect(dialogo).toContainText('Perderá el acceso')
  await expect(dialogo.getByRole('button', { name: 'Cancelar' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(dialogo).toHaveCount(0)
  await expect(desactivar).toBeFocused()

  await desactivar.click()
  await dialogo.getByRole('button', { name: 'Sí, desactivar' }).click()
  await expect(dialogo).toHaveCount(0)
  await expect(fila.getByText('Desactivado', { exact: true })).toBeVisible()
  await fila.getByRole('button', { name: /^Activar a / }).click()
  await expect(fila.getByText('Activo', { exact: true })).toBeVisible()
})

test('el login no revela si el correo existe', async ({ page }) => {
  const mensajes: string[] = []
  for (const correo of ['nadie@ejemplo.test', 'admin@ejemplo.test']) {
    await page.goto('/#/login')
    await page.getByLabel('Correo').fill(correo)
    await page.getByLabel('Contraseña').fill('incorrecta-1')
    await page.getByRole('button', { name: 'Ingresar' }).click()
    const alerta = page.getByRole('alert')
    await expect(alerta).toBeVisible()
    mensajes.push(await alerta.innerText())
    await expect(page.getByLabel('Contraseña')).toBeFocused()
    await page.reload()
  }
  expect(mensajes[0]).toBe(mensajes[1])
})

test('el PIN no sale en la dirección, el título ni la consola', async ({ page }) => {
  const PIN = '846205'
  const consola: string[] = []
  const direcciones: string[] = []
  page.on('console', (m) => consola.push(m.text()))
  page.on('request', (r) => direcciones.push(r.url()))
  await fijarTema(page, 'claro')
  await entrar(page, 'ecografia@ejemplo.test')
  await ir(page, '/cuenta', 'Mi cuenta')
  const sinPin = async () => {
    direcciones.push(page.url())
    expect(await page.title()).not.toContain(PIN)
    expect(consola.concat(direcciones).filter((t) => t.includes(PIN))).toEqual([])
  }
  await page.getByLabel(/PIN nuevo/).fill(PIN)
  await page.getByLabel('Repita el PIN').fill('846200')
  await page.getByRole('button', { name: 'Guardar PIN' }).click()
  await expect(page.getByText('Los dos PIN no coinciden.')).toBeVisible()
  await expect(page.getByLabel('Repita el PIN')).toBeFocused()
  await page.getByLabel('Repita el PIN').fill(PIN)
  await page.getByRole('button', { name: 'Guardar PIN' }).click()
  await expect(page.getByText('Tiene un PIN definido.')).toBeVisible()
  await sinPin()

  await page.getByRole('button', { name: 'Bloquear / Cambiar usuario' }).click()
  await page.getByRole('button', { name: /Ecograf/ }).click()
  await page.getByLabel(/^PIN de/).fill('111111')
  await page.getByRole('button', { name: 'Entrar' }).click()
  await expect(page.getByText('PIN incorrecto. Le quedan 4 intentos.')).toBeVisible()
  await expect(page.getByLabel(/^PIN de/)).toBeFocused()
  await page.getByLabel(/^PIN de/).fill(PIN)
  await sinPin()
  await page.getByRole('button', { name: 'Entrar' }).click()
  await expect(page.getByRole('heading', { name: 'Inicio' })).toBeVisible()
  await sinPin()
  // Se deja como estaba: con PIN no se puede quitar, hace falta la contraseña.
  await page.getByRole('button', { name: 'Bloquear / Cambiar usuario' }).click()
  await page.getByRole('link', { name: /correo y contraseña/ }).click()
  await entrar(page, 'ecografia@ejemplo.test')
  await ir(page, '/cuenta', 'Mi cuenta')
  await page.getByRole('button', { name: 'Quitar PIN' }).click()
  await expect(page.getByText('Aún no tiene PIN.')).toBeVisible()
})
