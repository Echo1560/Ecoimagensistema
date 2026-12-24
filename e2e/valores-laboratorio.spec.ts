/// <reference lib="dom" />
import AxeBuilder from '@axe-core/playwright'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { expect, test, type Page } from '@playwright/test'
import { entornoSupabase } from './entorno'
import { cerrarSesion, irA } from './navegacion'

// TITA-273: resultados con el teclado, salir con cambios sin guardar, valores críticos, anchos y
// accesibilidad de Bandeja, Resultados, Estudios, Informe e Historial. Datos 100 % ficticios.
// Va después de `tema-accesibilidad` (orden alfabético): sus órdenes cambiarían la captura del Panel.
const CLAVE = 'Demo2026!'
const ANCHOS = [1366, 1093, 820, 390]
const PACIENTE = { identificacion: '1334590815', apellidos: 'Vera Demo' }
const BIOMETRIA: [string, string][] = [
  ['WBC', '7.00'],
  ['RBC', '5.00'],
  ['HGB', '14.0'],
  ['HCT', '42.0'],
  ['VCM', '90.0'],
  ['HCM', '30.0'],
  ['CHCM', '33.0'],
  ['PLT', '250'],
  ['NEU', '60'],
  ['LIN', '30'],
  ['MON', '6'],
  ['EOS', '3'],
  ['BAS', '1'],
]

async function api(correo: string): Promise<SupabaseClient> {
  const { url, clave } = entornoSupabase()
  const c = createClient(url, clave, { auth: { persistSession: false } })
  const { error } = await c.auth.signInWithPassword({ email: correo, password: CLAVE })
  expect(error).toBeNull()
  return c
}

async function rpc<T>(c: SupabaseClient, nombre: string, args?: object): Promise<T> {
  const { data, error } = await c.rpc(nombre, args)
  expect(error, nombre).toBeNull()
  return data as T
}

/** Orden pagada por transferencia (no mueve el efectivo) con el estudio ya iniciado. */
async function estudioIniciado(servicio: string): Promise<{ id: number; codigo: string }> {
  const c = await api('admin@ejemplo.test')
  // `informes-imagen` abre y cierra la caja del administrador: si ya está cerrada, se reabre.
  const caja = await rpc<{ sesion_id: number; estado: string } | null>(c, 'caja_actual')
  if (!caja) await rpc(c, 'abrir_caja', { p_fondo_inicial: 50 })
  else if (caja.estado === 'CERRADA')
    await rpc(c, 'reabrir_caja', { p_sesion_id: caja.sesion_id, p_motivo: 'Prueba e2e' })
  const p = await c
    .from('paciente')
    .select('id')
    .eq('identificacion', PACIENTE.identificacion)
    .single()
  const s = await c.from('servicio').select('id').eq('codigo', servicio).single()
  const orden = await rpc<{ orden_id: number }>(c, 'crear_orden', {
    p_paciente_id: p.data!.id,
    p_servicios: [s.data!.id],
    p_origen: 'VENTANILLA',
  })
  const o = await c.from('orden').select('codigo, total').eq('id', orden.orden_id).single()
  await rpc(c, 'registrar_pagos', {
    p_orden_id: orden.orden_id,
    p_pagos: [{ metodo: 'TRANSFERENCIA', monto: o.data!.total, referencia: 'E2E-U4' }],
  })
  const e = await c.from('estudio').select('id').eq('orden_id', orden.orden_id).single()
  await rpc(c, 'cambiar_estado', { p_estudio_id: e.data!.id, p_estado: 'EN_PROCESO' })
  return { id: e.data!.id as number, codigo: o.data!.codigo as string }
}

async function estadoDe(id: number) {
  const c = await api('laboratorio@ejemplo.test')
  const r = await rpc<{ estado: string; parametros: { valor: string | null }[] }>(
    c,
    'resultados_estudio',
    { p_estudio_id: id },
  )
  return { estado: r.estado, guardados: r.parametros.filter((p) => p.valor !== null).length }
}

async function entrar(page: Page, correo: string) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/#/login')
  await page.getByLabel('Correo').fill(correo)
  await page.getByLabel('Contraseña').fill(CLAVE)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: 'Inicio' })).toBeVisible()
}

async function revisar(page: Page, donde: string) {
  await page.waitForLoadState('networkidle')
  for (const width of ANCHOS) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 768 })
    // Con espera: la barra superior cambia de forma un instante después que la ventana.
    await expect
      .poll(
        () =>
          page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
          ),
        { message: `${donde}, ${width} px`, timeout: 3_000 },
      )
      .toBeLessThanOrEqual(0)
    if (width === 1366 || width === 390) {
      const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
      expect(
        r.violations.map((v) => `${v.id}: ${v.nodes.length}`),
        `${donde}, ${width} px`,
      ).toEqual([])
    }
  }
  await page.setViewportSize({ width: 1366, height: 768 })
}

const dialogo = (page: Page) => page.getByRole('alertdialog', { name: '¿Salir sin guardar?' })

test('biometría completa con Enter, sin ratón; Enter nunca guarda ni envía', async ({ page }) => {
  const { id } = await estudioIniciado('LAB-BH')
  await page.setViewportSize({ width: 1366, height: 768 })
  await entrar(page, 'laboratorio@ejemplo.test')
  await page.goto(`/#/laboratorio/${id}`)
  await expect(page.getByText('0 de 13 obligatorios')).toBeVisible()
  await page.locator('#res-WBC').focus()
  for (const [i, [codigo, valor]] of BIOMETRIA.entries()) {
    const campo = page.locator(`#res-${codigo}`)
    await expect(campo).toBeFocused()
    // El campo enfocado se ve entero: ni bajo la franja del paciente ni bajo la barra de acciones.
    const tapado = await campo.evaluate((el) => {
      const c = el.getBoundingClientRect()
      return [c.top + 2, c.bottom - 2].some(
        (y) => document.elementFromPoint(c.left + c.width / 2, y) !== el,
      )
    })
    expect(tapado, `${codigo} tapado`).toBe(false)
    await page.keyboard.type(valor)
    if (i === 1) {
      await page.keyboard.press('Shift+Enter')
      await expect(page.locator('#res-WBC')).toBeFocused()
      await page.keyboard.press('Enter')
      await expect(campo).toBeFocused()
    }
    await page.keyboard.press('Enter')
  }
  await expect(page.getByText('13 de 13 obligatorios')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Guardar', exact: true })).toBeFocused()

  // Enter mantenido en el último campo: ni guarda ni envía.
  await page.locator('#res-BAS').focus()
  for (let i = 0; i < 6; i++) await page.keyboard.down('Enter')
  await page.keyboard.up('Enter')
  await page.waitForTimeout(500)
  expect(await estadoDe(id)).toEqual({ estado: 'EN_PROCESO', guardados: 0 })
})

test('con cambios sin guardar, cualquier salida pide confirmación; sin cambios, ninguna', async ({
  page,
}) => {
  const { id } = await estudioIniciado('LAB-BH')
  await page.setViewportSize({ width: 1366, height: 768 })
  await entrar(page, 'laboratorio@ejemplo.test')
  await irA(page, 'Bandeja')
  await expect(page.getByRole('heading', { name: 'Bandeja de trabajo' })).toBeVisible()
  const abrir = async () => {
    await page.locator(`a[href="#/laboratorio/${id}"]`).click()
    await expect(page.locator('#res-WBC')).toBeVisible()
  }
  const avisos: string[] = []
  page.on('dialog', (d) => {
    avisos.push(d.type())
    void d.accept()
  })

  // Sin cambios no pide nada.
  await abrir()
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'Bandeja de trabajo' })).toBeVisible()
  await abrir()

  const campo = page.locator('#res-WBC')
  await campo.fill('7.5')
  const salidas: [string, () => Promise<unknown>][] = [
    ['módulo de la barra', () => irA(page, 'Inventario')],
    ['volver', () => page.getByRole('link', { name: 'Volver a la bandeja' }).click()],
    ['Atrás del navegador', () => page.evaluate(() => window.history.back())],
    ['F9', () => page.keyboard.press('F9')],
    [
      'Ctrl+K',
      async () => {
        await page.keyboard.press('Control+k')
        await page.getByRole('combobox', { name: /Cédula o nombre/ }).fill('Inventario')
        await page.keyboard.press('Enter')
      },
    ],
    [
      'cerrar sesión',
      async () => {
        await page.getByRole('button', { name: /^Menú de usuario/ }).click()
        await page.getByRole('button', { name: 'Cerrar sesión' }).click()
      },
    ],
  ]
  for (const [nombre, salir] of salidas) {
    await salir()
    await expect(dialogo(page), nombre).toBeVisible()
    await expect(dialogo(page).getByText('La pantalla aún NO está bloqueada.'), nombre).toHaveCount(
      nombre === 'F9' ? 1 : 0,
    )
    await expect(page.getByRole('button', { name: 'Seguir editando' }), nombre).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(dialogo(page), nombre).toHaveCount(0)
    await expect(campo, nombre).toHaveValue('7.5')
    expect(page.url(), nombre).toContain(`/laboratorio/${id}`)
    // El foco no se pierde al cancelar.
    expect(await page.evaluate(() => document.activeElement !== document.body), nombre).toBe(true)
  }

  // Cerrar o recargar la pestaña: pregunta el navegador.
  await page.reload()
  expect(avisos).toEqual(['beforeunload'])
  await expect(campo).toHaveValue('')

  // Atrás, confirmado: sale de verdad.
  await campo.fill('7.5')
  await page.evaluate(() => window.history.back())
  await page.getByRole('button', { name: 'Sí, salir sin guardar' }).click()
  await expect(page.getByRole('heading', { name: 'Bandeja de trabajo' })).toBeVisible()

  // Después de guardar no pide nada.
  await abrir()
  await campo.fill('7.5')
  await page.getByRole('button', { name: 'Guardar', exact: true }).click()
  await expect(page.getByText('Resultados guardados.')).toBeVisible()
  await page.reload()
  await expect(campo).toHaveValue(/^7[.,]5/)
  expect(avisos).toHaveLength(1)
  await irA(page, 'Inventario')
  await expect(page.getByRole('heading', { name: 'Inventario', level: 1 })).toBeVisible()
  expect((await estadoDe(id)).guardados).toBe(1)
})

for (const tema of ['claro', 'noche'] as const) {
  test(`crítico: exige el aviso; corregir, descartar, versiones y anterior; AA y anchos (${tema})`, async ({
    page,
  }) => {
    await page.addInitScript((t) => window.localStorage.setItem('ecoimagen.tema', t), tema)
    const { id, codigo } = await estudioIniciado('LAB-BH')
    await page.setViewportSize({ width: 1366, height: 768 })
    await entrar(page, 'laboratorio@ejemplo.test')
    await irA(page, 'Bandeja')
    await expect(page.getByRole('listitem').filter({ hasText: codigo })).toBeVisible()
    await revisar(page, 'Bandeja')

    await page.goto(`/#/laboratorio/${id}`)
    for (const [c, valor] of BIOMETRIA)
      await page.locator(`#res-${c}`).fill(c === 'HGB' ? '5.0' : valor)
    const fila = page.getByRole('row').filter({ has: page.locator('#res-HGB') })
    await expect(fila).toHaveAttribute('data-critico', 'true')
    await expect(fila.getByText('CRÍTICO bajo')).toBeVisible()
    await expect(fila.getByText('CRÍTICO bajo').locator('svg')).toBeVisible()
    await revisar(page, 'Resultados')
    // El técnico no ve el contacto del paciente.
    await expect(page.locator('body')).not.toContainText('0990000003')
    await expect(page.locator('body')).not.toContainText('carmen.vera@ejemplo.test')

    await page.getByRole('button', { name: 'Guardar y enviar a validar' }).click()
    await expect(page.getByText('Estudio enviado a validar.')).toBeVisible()
    await page.getByRole('button', { name: 'Validar y firmar' }).click()
    const aviso = page.getByRole('form', { name: 'Aviso de valores críticos' })
    await expect(aviso.getByLabel('Avisó a (nombre)')).toBeFocused()
    await expect(aviso.getByRole('button', { name: 'Registrar aviso y validar' })).toBeDisabled()
    expect((await estadoDe(id)).estado).toBe('POR_VALIDAR')
    await revisar(page, 'Aviso de críticos')
    await aviso.getByLabel('Avisó a (nombre)').fill('Dra. Ficticia')
    await aviso.getByLabel('Teléfono').check()
    // Con el aviso completo, Enter en cualquiera de sus campos no firma.
    await expect(aviso.getByRole('button', { name: 'Registrar aviso y validar' })).toBeEnabled()
    for (const campo of ['Avisó a (nombre)', 'Teléfono', 'Hora del aviso']) {
      await aviso.getByLabel(campo).press('Enter')
    }
    await page.waitForTimeout(500)
    await expect(aviso).toBeVisible()
    expect((await estadoDe(id)).estado).toBe('POR_VALIDAR')
    await aviso.getByRole('button', { name: 'Registrar aviso y validar' }).click()
    await expect(page.getByText('Estudio validado y completado.')).toBeVisible()
    await expect(page.getByTestId('aviso-critico-registrado')).toContainText('Dra. Ficticia')

    // Corregir y descartar: el informe firmado queda como estaba.
    const corregir = async (version: number) => {
      await page.getByRole('button', { name: 'Corregir informe' }).click()
      await page.getByLabel('Motivo de la corrección').fill('Prueba de corrección')
      await page.getByRole('button', { name: 'Abrir corrección' }).click()
      await expect(page.getByText(`Corrección en borrador (versión ${version})`)).toBeVisible()
    }
    await corregir(2)
    await page.getByRole('button', { name: 'Descartar corrección' }).click()
    await page.getByRole('button', { name: 'Sí, descartar corrección' }).click()
    await expect(page.getByText('Corrección descartada.')).toBeVisible()
    await expect(page.locator('#res-HGB')).toHaveText(/^5/)

    // Corregir y firmar: queda la versión anterior.
    // El número del borrador descartado no se reutiliza.
    await corregir(3)
    await page.locator('#res-HGB').fill('14.0')
    await page.getByRole('button', { name: 'Guardar y firmar corrección' }).click()
    await expect(page.getByText('Informe corregido — versión 3').first()).toBeVisible()
    await page.getByRole('button', { name: 'Ver esta versión' }).click()
    await expect(page.getByText('Está viendo la versión 1, que fue reemplazada.')).toBeVisible()
    await expect(page.locator('#res-HGB')).toHaveText(/^5/)
    await expect(page.getByRole('button', { name: 'Imprimir informe' })).toHaveCount(0)

    // En otro estudio del mismo paciente sale el resultado anterior con su tendencia.
    const otro = await estudioIniciado('LAB-BH')
    await page.goto(`/#/laboratorio/${otro.id}`)
    await page.locator('#res-HGB').fill('15')
    const previo = page
      .getByRole('row')
      .filter({ has: page.locator('#res-HGB') })
      .locator('[data-previo]')
    await expect(previo).toContainText('14')
    await expect(previo).toContainText('subió respecto al anterior')
  })

  test(`Estudios, informe e historial: guardia, AA y anchos (${tema})`, async ({ page }) => {
    await page.addInitScript((t) => window.localStorage.setItem('ecoimagen.tema', t), tema)
    const { id } = await estudioIniciado('ECO-ABD')
    await page.setViewportSize({ width: 1366, height: 768 })
    await entrar(page, 'ecografia@ejemplo.test')
    await irA(page, 'Estudios')
    const tarjeta = page.getByRole('listitem', { name: `Estudio ${id}`, exact: true })
    await tarjeta.getByRole('button', { name: 'Archivos' }).click()
    await expect(tarjeta.getByText('Elegir archivos')).toBeVisible()
    await revisar(page, 'Estudios')

    await tarjeta.getByRole('link', { name: /Informe del estudio/ }).click()
    await page.getByLabel('Plantilla del informe').selectOption({ label: 'Abdomen completo' })
    await page.getByRole('button', { name: 'Redactar informe' }).click()
    await page.getByLabel(/Conclusión/).fill('Sin alteraciones.')
    await revisar(page, 'Informe')
    await irA(page, 'Inventario')
    await expect(dialogo(page)).toBeVisible()
    await page.getByRole('button', { name: 'Seguir editando' }).click()
    await expect(page.getByLabel(/Conclusión/)).toHaveValue('Sin alteraciones.')
    await page.getByRole('button', { name: 'Guardar borrador' }).click()
    await expect(page.getByText('Borrador guardado.')).toBeVisible()
    await page.getByRole('link', { name: 'Volver a Estudios' }).click()
    await expect(page.getByRole('heading', { name: 'Estudios', level: 1 })).toBeVisible()

    await tarjeta.getByRole('link', { name: /Historial del paciente/ }).click()
    await expect(page.getByRole('heading', { name: 'Historial del paciente' })).toBeVisible()
    await expect(
      page.getByRole('listitem', { name: /Historial de la orden/ }).first(),
    ).toBeVisible()
    await revisar(page, 'Historial')
    await cerrarSesion(page)
  })

  test(`críticos de hoy y límites: AA y anchos (${tema})`, async ({ page }) => {
    await page.addInitScript((t) => window.localStorage.setItem('ecoimagen.tema', t), tema)
    await entrar(page, 'admin@ejemplo.test')
    for (const [ruta, titulo] of [
      ['criticos', 'Valores críticos de hoy'],
      ['configuracion/limites-criticos', 'Límites críticos de laboratorio'],
    ] as const) {
      await page.goto(`/#/${ruta}`)
      await expect(page.getByRole('heading', { name: titulo, level: 1 })).toBeVisible()
      await revisar(page, titulo)
    }
  })
}
