/// <reference lib="dom" />
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

// Va después de flujo-completo (orden alfabético): cobra órdenes y ese flujo comprueba el total de Cobros del día en P&G.
// TITA-254: agendar → llegó → orden → turno, y accesibilidad AA de la agenda.
// Datos 100 % ficticios sobre el seed demo.
const CLAVE = 'Demo2026!'
// Una cédula válida y ficticia por tema (el paciente se crea una sola vez).
const CEDULA = { claro: '1300000070', noche: '1300000088' } as const
// Un cupo distinto por tema: así la segunda corrida no encuentra el cupo ocupado.
const CUPO = { claro: '22:30', noche: '23:00' } as const

async function entrar(page: Page, correo: string) {
  await page.goto('/#/login')
  await page.getByLabel('Correo').fill(correo)
  await page.getByLabel('Contraseña').fill(CLAVE)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: 'Inicio' })).toBeVisible()
}

for (const tema of ['claro', 'noche'] as const) {
  test(`agenda: agendar → llegó → orden → turno, sin violaciones AA (${tema})`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.addInitScript((t) => window.localStorage.setItem('ecoimagen.tema', t), tema)

    // 1. El administrador deja horario para todos los días de Ecografía.
    await entrar(page, 'admin@ejemplo.test')
    await page.getByRole('link', { name: 'Agenda de citas' }).click()
    await expect(page.getByRole('heading', { name: 'Agenda de citas', level: 1 })).toBeVisible()
    await page.getByText('Horario y bloqueos').click()
    for (const dia of ['1', '2', '3', '4', '5', '6', '7']) {
      await page.getByLabel('Día', { exact: true }).selectOption(dia)
      await page.getByLabel('Desde', { exact: true }).fill('00:00')
      await page.getByLabel('Hasta', { exact: true }).fill('23:30')
      await page.getByLabel('Minutos por cupo').fill('30')
      await page.getByRole('button', { name: 'Agregar horario' }).click()
      await page.waitForTimeout(150)
    }
    await page.waitForLoadState('networkidle')
    let r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
    expect(r.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([])

    // 2. Se agenda con registro rápido en un cupo de la noche.
    // Con el mismo usuario: la caja de Recepción la usa el flujo completo y no se comparte.
    await page.getByRole('link', { name: 'Agenda de citas' }).click()
    await page.getByRole('button', { name: 'Hoy' }).click()
    await page
      .getByRole('button', { name: new RegExp(`(Agendar|Forzar cita) a las ${CUPO[tema]}`) })
      .click()
    await page.getByLabel('Registro rápido (paciente aún no registrado)').check()
    await page.getByLabel('Nombre', { exact: true }).fill(`Prueba Cita ${tema}`)
    await page.getByLabel('Teléfono').fill('0991234567')
    await page.getByLabel('Servicio').selectOption({ label: 'Ecografía abdominal' })
    await page.getByRole('button', { name: /Agendar cita|Forzar y agendar/ }).click()
    await expect(page.getByText(`Prueba Cita ${tema}`)).toBeVisible()
    r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
    expect(r.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([])

    // 3. Llegó → Crear orden: se completa la ficha y se cobra la orden de la cita.
    await page
      .getByRole('button', { name: /Llegó, crear orden/ })
      .last()
      .click()
    await expect(page.getByText('Registrar al paciente')).toBeVisible()
    await page.getByRole('textbox', { name: 'Identificación' }).fill(CEDULA[tema])
    await page.getByLabel('Apellidos').fill('Prueba Cita')
    await page.getByLabel('Sexo').selectOption({ label: 'Masculino' })
    await page.getByLabel('Fecha de nacimiento').fill('1990-06-15')
    await page.getByRole('button', { name: 'Guardar' }).click()

    // 4. Cobro de esa orden (caja abierta por el usuario) y turno con la marca «Con cita».
    const abrir = page.getByLabel('Fondo inicial (USD)')
    await expect(abrir.or(page.getByLabel('Efectivo recibido (USD)'))).toBeVisible()
    if (await abrir.isVisible()) {
      await abrir.fill('50')
      await page.getByRole('button', { name: 'Abrir caja' }).last().click()
    }
    await expect(page.getByText(/nació de la cita/)).toBeVisible()
    await page.getByLabel('Efectivo recibido (USD)').fill('100')
    await page.getByRole('button', { name: 'Cobrar' }).click()
    await expect(page.getByLabel('Orden cobrada').getByText('Orden pagada')).toBeVisible()
    await page.goto('/#/turnos')
    await expect(
      page
        .getByRole('row', { name: /ECO-\d+/ })
        .filter({ hasText: 'Con cita' })
        .first(),
    ).toBeVisible()
  })
}

test('el técnico ve la agenda de su área pero no puede gestionarla', async ({ page }) => {
  await entrar(page, 'ecografia@ejemplo.test')
  await page.getByRole('link', { name: 'Agenda de citas' }).click()
  await expect(page.getByRole('heading', { name: 'Agenda de citas', level: 1 })).toBeVisible()
  await expect(page.getByRole('button', { name: /Agendar|Forzar cita/ })).toHaveCount(0)
  await expect(page.getByText('Horario y bloqueos')).toHaveCount(0)
})
