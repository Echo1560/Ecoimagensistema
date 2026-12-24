/// <reference lib="dom" />
import AxeBuilder from '@axe-core/playwright'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { expect, test, type Page } from '@playwright/test'
import { entornoSupabase } from './entorno'

// TITA-274: Turnos, Agenda, Caja y Egresos. Corre al final (orden alfabético) y usa la caja del
// Dueño, como `ventanilla-cobro`: ningún recorrido posterior depende de ella. Datos ficticios.
const CLAVE = 'Demo2026!'
const DUENO = 'dueno@ejemplo.test'
const RECEPCION = 'recepcion@ejemplo.test'

test.use({ viewport: { width: 1366, height: 768 } })

async function rpc<T>(c: SupabaseClient, nombre: string, args?: object): Promise<T> {
  const { data, error } = await c.rpc(nombre, args)
  expect(error, nombre).toBeNull()
  return data as T
}

/** Deja abierta la caja del Dueño y crea turnos: dos pagados y uno por pagar. */
test.beforeAll(async () => {
  const { url, clave } = entornoSupabase()
  const c = createClient(url, clave, { auth: { persistSession: false } })
  const { error } = await c.auth.signInWithPassword({ email: DUENO, password: CLAVE })
  expect(error).toBeNull()
  const caja = await rpc<{ sesion_id: number; estado: string } | null>(c, 'caja_actual')
  if (!caja) await rpc(c, 'abrir_caja', { p_fondo_inicial: 50 })
  else if (caja.estado === 'CERRADA')
    await rpc(c, 'reabrir_caja', { p_sesion_id: caja.sesion_id, p_motivo: 'Prueba e2e' })
  const p = await c.from('paciente').select('id').order('id').limit(1).single()
  for (const [codigo, pagar] of [
    ['LAB-BH', true],
    ['ECO-ABD', true],
    ['LAB-GLU', false],
  ] as const) {
    const s = await c.from('servicio').select('id').eq('codigo', codigo).single()
    const orden = await rpc<{ orden_id: number }>(c, 'crear_orden', {
      p_paciente_id: p.data!.id,
      p_servicios: [s.data!.id],
      p_origen: 'VENTANILLA',
    })
    if (!pagar) continue
    const o = await c.from('orden').select('total').eq('id', orden.orden_id).single()
    await rpc(c, 'registrar_pagos', {
      p_orden_id: orden.orden_id,
      p_pagos: [{ metodo: 'TRANSFERENCIA', monto: o.data!.total, referencia: 'E2E-U5' }],
    })
  }
})

async function entrar(page: Page, correo: string, ruta: string, titulo: string) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/#/login')
  await page.getByLabel('Correo').fill(correo)
  await page.getByLabel('Contraseña').fill(CLAVE)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: 'Inicio' })).toBeVisible()
  await page.waitForLoadState('networkidle')
  await abrir(page, ruta, titulo)
}

async function abrir(page: Page, ruta: string, titulo: string) {
  await page.goto(`/#${ruta}`)
  await expect(page.getByRole('heading', { name: titulo, level: 1 })).toBeVisible()
  await page.waitForLoadState('networkidle')
}

async function sinViolaciones(page: Page, donde: string) {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
  expect(
    r.violations.map((v) => `${v.id}: ${v.nodes.length}`),
    donde,
  ).toEqual([])
}

const esTurnos = (url: string) => url.includes('/rest/v1/turno_dia')

test('turnos: una fila de acciones, contadores que filtran y un sondeo que no estorba', async ({
  page,
  browser,
}) => {
  await entrar(page, RECEPCION, '/turnos', 'Turnos del día')
  const filas = page.getByRole('table', { name: 'Turnos de hoy' }).locator('tbody tr')
  await expect(filas.first()).toBeVisible()

  // Código, hora y espera en una línea, y todos los botones a la misma altura.
  const medidas = await filas.evaluateAll((trs) =>
    trs.map((tr) => {
      const centro = (el: Element) => {
        const c = el.getBoundingClientRect()
        return Math.round(c.top + c.height / 2)
      }
      const linea = Array.from(
        tr.querySelectorAll('td:first-child > span:last-child > span > span'),
      )
      return {
        turno: new Set(linea.map(centro)).size,
        altos: linea.map((el) => el.getBoundingClientRect().height),
        acciones: new Set(
          Array.from(tr.querySelectorAll('td:last-child :is(a, button)')).map(centro),
        ).size,
      }
    }),
  )
  for (const m of medidas) {
    expect(m.altos.length).toBeGreaterThanOrEqual(2)
    expect(m.turno).toBe(1)
    expect(Math.max(...m.altos)).toBeLessThan(36)
    expect(m.acciones).toBeLessThanOrEqual(1)
  }

  // El contador filtra y dice lo mismo que la lista.
  const porPagar = page.getByRole('button', { name: /^Por pagar/ })
  await porPagar.click()
  await expect(porPagar).toHaveAttribute('aria-pressed', 'true')
  await expect(porPagar).toContainText(String(await filas.count()))
  await expect(filas.first().getByRole('link', { name: /^Cobrar/ })).toBeVisible()
  await page.getByRole('button', { name: 'Limpiar filtros' }).click()

  // Con el menú abierto pasa un sondeo entero: no se cierra, y los filtros y el foco siguen.
  const fila = page.getByRole('row', { name: /LAB-\d+.*En espera/ }).last()
  const codigo = (await fila.innerText()).match(/LAB-\d+/)![0]
  await page.getByLabel('Buscar', { exact: true }).fill(codigo)
  await expect(filas).toHaveCount(1)
  const mas = page.getByRole('button', { name: `Más acciones de ${codigo}` })
  await mas.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('menuitem', { name: 'No se presentó' })).toBeVisible()
  await page.waitForTimeout(13_000)
  await expect(page.getByRole('menuitem', { name: 'No se presentó' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(mas).toBeFocused()
  await page.waitForResponse((r) => esTurnos(r.url()), { timeout: 15_000 })
  await expect(mas).toBeFocused()
  await expect(page.getByLabel('Buscar', { exact: true })).toHaveValue(codigo)
  await expect(filas).toHaveCount(1)

  // La sala recibe el llamado.
  const sala = await browser.newContext({ locale: 'es-EC', timezoneId: 'America/Guayaquil' })
  const tv = await sala.newPage()
  await tv.goto('/#/login')
  await tv.getByLabel('Correo').fill(RECEPCION)
  await tv.getByLabel('Contraseña').fill(CLAVE)
  await tv.getByRole('button', { name: 'Ingresar' }).click()
  await expect(tv.getByRole('heading', { name: 'Inicio' })).toBeVisible()
  await tv.goto('/#/sala')
  await page.getByRole('button', { name: `Llamar · ${codigo}` }).click()
  await expect(page.getByText(`Turno ${codigo} llamado.`)).toBeVisible()
  await expect(tv.getByText(codigo).first()).toBeVisible()
  await sala.close()

  // «Reimprimir ticket» sigue llevando a la ficha del paciente.
  await mas.click()
  await page.getByRole('menuitem', { name: 'Reimprimir ticket' }).click()
  await expect(page.getByRole('article', { name: 'Ficha del paciente' })).toBeVisible()
})

test('caja: arqueo solo con teclado, cierre con cuadre fresco y reapertura', async ({ page }) => {
  await entrar(page, DUENO, '/caja', 'Caja')
  const form = page.getByRole('form', { name: 'Arqueo de caja' })
  await form.getByLabel('Billete de $100').focus()
  for (let i = 0; i < 13; i++) {
    await expect(form.getByRole('textbox').nth(i)).toBeFocused()
    await page.keyboard.type('1')
    await page.keyboard.press('Enter')
  }
  // Tras la última moneda sigue la observación: no se cierra ni se pregunta nada.
  await expect(page.getByLabel('Observación (opcional)')).toBeFocused()
  await expect(page.getByRole('alertdialog')).toHaveCount(0)

  // El cuadre no se esconde bajo la barra al llegar al final del conteo.
  await page.evaluate(() => window.scrollTo(0, 400))
  const cuadre = page.getByRole('heading', { name: 'Cuadre', exact: true })
  const barra = (await page.getByRole('banner').boundingBox())!
  expect((await cuadre.boundingBox())!.y).toBeGreaterThanOrEqual(barra.y + barra.height)

  const cerrar = page.getByRole('button', { name: 'Cerrar caja', exact: true })
  await cerrar.focus()
  const pedido = page.waitForRequest((r) => r.url().includes('/rpc/cuadre_caja'))
  await page.keyboard.press('Enter')
  await pedido
  const dialogo = page.getByRole('alertdialog', { name: /¿Cerrar la caja/ })
  await expect(dialogo.getByRole('button', { name: 'Volver a contar' })).toBeFocused()
  // El velo tapa toda la pantalla, barra incluida.
  const encima = await page.evaluate(() => {
    const el = document.elementFromPoint(window.innerWidth - 40, 20)
    return { barra: Boolean(el?.closest('header')), alto: el?.getBoundingClientRect().height }
  })
  expect(encima).toEqual({ barra: false, alto: 768 })
  await sinViolaciones(page, 'diálogo de cierre')
  await page.keyboard.press('Escape')
  await expect(cerrar).toBeFocused()

  await page.keyboard.press('Enter')
  await dialogo.getByRole('button', { name: 'Sí, cerrar caja' }).click()
  await expect(
    page.getByLabel('Reporte de cierre de caja').getByText('CIERRE DE CAJA'),
  ).toBeVisible()

  const sesion = page
    .getByRole('table', { name: 'Sesiones de caja' })
    .getByRole('row', { name: /Dueño|Dueña/ })
    .first()
  await sesion.getByRole('button', { name: 'Reabrir' }).click()
  const reabrir = page.getByRole('alertdialog', { name: '¿Reabrir la caja?' })
  await expect(reabrir.getByRole('button', { name: 'Sí, reabrir caja' })).toBeDisabled()
  await reabrir.getByLabel('Motivo de la reapertura').fill('Prueba e2e')
  await reabrir.getByRole('button', { name: 'Sí, reabrir caja' }).click()
  await expect(reabrir).toBeHidden()
  await expect(form).toBeVisible()
})

test('agenda: las flechas mueven día y semana, y Recepción no lee lo que no puede hacer', async ({
  page,
}) => {
  await entrar(page, RECEPCION, '/agenda', 'Agenda de citas')
  await page.getByLabel('Fecha', { exact: true }).fill('2027-01-14')
  const titulo = page.getByRole('heading', { level: 2 })
  await expect(titulo).toHaveText('jueves, 14 de enero de 2027')
  await page.getByRole('button', { name: 'Día siguiente' }).click()
  await expect(titulo).toHaveText('viernes, 15 de enero de 2027')
  await page.getByRole('tab', { name: 'Semana' }).click()
  await page.getByRole('button', { name: 'Semana anterior' }).click()
  await expect(page.getByLabel('Fecha', { exact: true })).toHaveValue('2027-01-08')
  await page.getByRole('tab', { name: 'Día' }).click()
  // Radiología Ósea no tiene horario en los datos demo.
  await page.getByLabel('Área').selectOption({ label: 'Radiología Ósea' })
  await expect(page.getByText('Pida al administrador que configure el horario.')).toBeVisible()
  await expect(page.getByRole('main')).not.toContainText('Configure el horario')
})

test('egresos: el alta se abre en un diálogo y el error queda junto al monto', async ({ page }) => {
  await entrar(page, DUENO, '/egresos', 'Egresos e ingresos')
  const nuevo = page.getByRole('button', { name: 'Nuevo egreso' })
  await nuevo.click()
  const form = page.getByRole('form', { name: 'Nuevo egreso' })
  await form.getByLabel('Concepto').fill('Prueba e2e')
  await form.getByLabel('Monto (USD)').fill('0')
  await page.keyboard.press('Enter')
  await expect(form.getByLabel('Monto (USD)')).toBeFocused()
  await expect(form.getByLabel('Monto (USD)')).toHaveAccessibleDescription(/mayor a cero/)
  await sinViolaciones(page, 'diálogo de egreso')
  await page.keyboard.press('Escape')
  await expect(nuevo).toBeFocused()
})

for (const tema of ['claro', 'noche'] as const) {
  test(`las cuatro pantallas no desbordan y cumplen AA (${tema})`, async ({ page }) => {
    await page.addInitScript((t) => window.localStorage.setItem('ecoimagen.tema', t), tema)
    await entrar(page, DUENO, '/turnos', 'Turnos del día')
    for (const [ruta, titulo] of [
      ['/turnos', 'Turnos del día'],
      ['/agenda', 'Agenda de citas'],
      ['/caja', 'Caja'],
      ['/egresos', 'Egresos e ingresos'],
    ] as const) {
      await abrir(page, ruta, titulo)
      for (const width of [1366, 1093, 820, 390]) {
        await page.setViewportSize({ width, height: width === 390 ? 844 : 768 })
        await expect
          .poll(
            () =>
              page.evaluate(
                () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
              ),
            { message: `${titulo}, ${width} px`, timeout: 3_000 },
          )
          .toBeLessThanOrEqual(0)
        if (width === 1366 || width === 390) await sinViolaciones(page, `${titulo}, ${width} px`)
      }
    }
  })
}
