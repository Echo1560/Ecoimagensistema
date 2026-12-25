import { createClient } from '@supabase/supabase-js'
import { expect, test, type Page } from '@playwright/test'
import { entornoSupabase } from './entorno'
import { cerrarSesion, irA, modulosDelMenu } from './navegacion'

// Datos 100 % ficticios. Contraseña de los usuarios demo: supabase/seed.sql.
const CLAVE = 'Demo2026!'
const CEDULA = '1300000005'
const CORREO_PACIENTE = 'paciente.e2e@ejemplo.test'

async function entrar(page: Page, correo: string) {
  await page.goto('/login')
  await page.getByLabel('Correo').fill(correo)
  await page.getByLabel('Contraseña').fill(CLAVE)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: 'Inicio' })).toBeVisible()
}

// Valores dentro de rango para un adulto: la biometría completa (todos obligatorios).
// La clave es el código del parámetro; el campo de la pantalla tiene id `res-<código>`.
const BIOMETRIA: Record<string, string> = {
  WBC: '7.00',
  RBC: '5.00',
  HGB: '15.0',
  HCT: '45.0',
  VCM: '90.0',
  HCM: '30.0',
  CHCM: '33.0',
  PLT: '250',
  NEU: '60',
  LIN: '30',
  MON: '6',
  EOS: '3',
  BAS: '1',
}

test('paciente → orden → cobro mixto → turno → resultado → validación → aviso → cierre de caja → P&G', async ({
  page,
}) => {
  // 1. Recepción: abrir caja
  await entrar(page, 'recepcion@ejemplo.test')
  await irA(page, 'Caja')
  await page.getByLabel('Fondo inicial (USD)').fill('50')
  await page.getByRole('button', { name: 'Abrir caja' }).last().click()
  await expect(page.getByRole('heading', { name: 'Cuadre' })).toBeVisible()

  // 2. Paciente nuevo (con correo, para que se encole el aviso de turno)
  await irA(page, 'Recepción')
  await page.locator('#busqueda-paciente').fill(CEDULA)
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: `Crear paciente con ${CEDULA}` }).click()
  await page.getByLabel('Apellidos').fill('Prueba E2E')
  await page.getByLabel('Nombres').fill('Carlos')
  await page.getByLabel('Sexo').selectOption({ label: 'Masculino' })
  await page.getByLabel('Fecha de nacimiento').fill('1990-06-15')
  await page.getByLabel('Celular (WhatsApp)').fill('0991234567')
  await page.getByLabel('Correo electrónico').fill(CORREO_PACIENTE)
  await page.getByRole('button', { name: 'Guardar' }).click()
  await expect(page.getByLabel('Ficha del paciente')).toBeVisible()

  // 3. Orden con cobro mixto: $31,00 = $11 transferencia + $20 efectivo (entrega $25)
  await page.getByRole('button', { name: /Nueva orden/ }).click()
  for (const codigo of ['ECO-ABD', 'LAB-BH']) {
    await page.getByLabel(/Buscar servicio/).fill(codigo)
    await page.keyboard.press('Enter')
  }
  await expect(page.getByText('$31,00').first()).toBeVisible()
  await page.getByLabel('Transferencia (USD)').fill('11')
  await page.getByLabel('Referencia de la transferencia').fill('E2E-001')
  await page.getByLabel('Efectivo recibido (USD)').fill('25')
  await expect(page.getByText(/Vuelto:\s*\$5,00/).first()).toBeVisible()
  await page.getByRole('button', { name: 'Cobrar' }).click()

  // 4. Recibo y turnos
  const cobrada = page.getByLabel('Orden cobrada')
  await expect(cobrada.getByText('Orden pagada')).toBeVisible()
  await expect(cobrada.getByText(/Recibo/i).first()).toBeVisible()
  await cobrada.getByRole('button', { name: 'Terminar' }).click()

  // 5. Técnico de laboratorio: inicia, ingresa resultados, envía y valida
  await cerrarSesion(page)
  await entrar(page, 'laboratorio@ejemplo.test')
  await irA(page, 'Bandeja')
  const tarjeta = page.getByRole('listitem').filter({ hasText: 'Prueba E2E' }).filter({
    hasText: 'Biometría',
  })
  await tarjeta.getByRole('button', { name: 'Iniciar' }).click()
  await tarjeta.getByRole('link', { name: 'Ingresar resultados' }).click()
  for (const [codigo, valor] of Object.entries(BIOMETRIA)) {
    await page.locator(`#res-${codigo}`).fill(valor)
  }
  await page.getByRole('button', { name: 'Guardar y enviar a validar' }).click()
  await expect(page.getByText('Estudio enviado a validar.')).toBeVisible()
  await page.getByRole('button', { name: 'Validar y firmar' }).click()
  await expect(page.getByText('Estudio validado y completado.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Imprimir informe' })).toBeVisible()

  // 6. Los avisos al paciente quedaron en la cola (turno y resultado)
  await cerrarSesion(page)
  const { url, clave } = entornoSupabase()
  const api = createClient(url, clave)
  const { error: errLogin } = await api.auth.signInWithPassword({
    email: 'recepcion@ejemplo.test',
    password: CLAVE,
  })
  expect(errLogin).toBeNull()
  const { data: paciente, error: errPaciente } = await api
    .from('paciente')
    .select('id')
    .eq('identificacion', CEDULA)
    .single()
  expect(errPaciente).toBeNull()
  const { data: avisos, error: errAvisos } = await api
    .from('notificacion')
    .select('tipo, canal, estado')
    .eq('paciente_id', paciente!.id)
  expect(errAvisos).toBeNull()
  const tipos = (avisos ?? []).map((a) => a.tipo)
  expect(tipos).toContain('TURNO')
  expect(tipos).toContain('RESULTADO')

  // 7. Recepción: cierra la caja con arqueo exacto
  await entrar(page, 'recepcion@ejemplo.test')
  await irA(page, 'Caja')
  await expect(page.getByText('$70,00').first()).toBeVisible() // 50 de fondo + 20 en efectivo
  await page.getByLabel('Billete de $50').fill('1')
  await page.getByLabel('Billete de $20').fill('1')
  await expect(page.getByText('La caja cuadra')).toBeVisible()
  await page.getByRole('button', { name: 'Cerrar caja' }).click()
  await page.getByRole('button', { name: 'Sí, cerrar caja' }).click()
  const reporte = page.getByLabel('Reporte de cierre de caja')
  await expect(reporte.getByText('CIERRE DE CAJA')).toBeVisible()
  await cerrarSesion(page)

  // 8. Administrador: P&G del día: los cobros son los $31,00 de la orden (el seed puede traer otros ingresos)
  await entrar(page, 'admin@ejemplo.test')
  await irA(page, 'Estado de resultados')
  const pyg = page.getByRole('region', { name: /Pérdidas y ganancias/ })
  await expect(pyg.getByRole('row', { name: /^Cobros/ })).toContainText('$31,00')
})

test('dueño: ve el negocio, la clínica y Usuarios, sin Auditoría', async ({ page }) => {
  await entrar(page, 'dueno@ejemplo.test')
  await expect(page.getByRole('heading', { name: 'Ingresos por área' })).toBeVisible()
  // Con todos los grupos y el menú de usuario abiertos: cerrados, la prueba pasaría siempre.
  const modulos = await modulosDelMenu(page)
  for (const nombre of [
    'Estudios',
    'Bandeja',
    'Caja',
    'Egresos',
    'Estado de resultados',
    'Panel del negocio',
    'Datos del centro',
  ]) {
    expect(modulos).toContain(nombre)
  }
  expect(modulos).toContain('Usuarios')
  expect(modulos).not.toContain('Auditoría')
  await irA(page, 'Usuarios')
  await expect(page.getByRole('heading', { name: 'Usuarios', level: 1 })).toBeVisible()
  await expect(page.getByText('Solo el Administrador').first()).toBeVisible()
  await page.goto('/auditoria')
  await expect(page.getByRole('heading', { name: 'Inicio' })).toBeVisible()
})

// TITA-285: el dueño reportó «no tiene permisos» al editar nombre y rol.
test('administrador: crea una cuenta, le cambia nombre y rol y la elimina', async ({ page }) => {
  const marca = Date.now()
  const nombre = `Cuenta E2E ${marca}`
  const nuevo = `Renombrada E2E ${marca}`
  await entrar(page, 'admin@ejemplo.test')
  await irA(page, 'Usuarios')

  await page.getByRole('button', { name: 'Nuevo usuario' }).click()
  await page.getByLabel('Correo').fill(`cuenta.${marca}@ejemplo.test`)
  await page.getByLabel('Contraseña inicial').fill('Clave-e2e-2026')
  await page.getByLabel('Nombre completo').fill(nombre)
  await page.getByRole('button', { name: 'Guardar' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await page.getByRole('button', { name: `Editar a ${nombre}` }).click()
  await page.getByLabel('Nombre completo').fill(nuevo)
  await page.getByLabel('Rol').selectOption('dueno')
  await page.getByRole('button', { name: 'Guardar' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await page.reload()
  const fila = page.getByRole('row').filter({ hasText: nuevo })
  await expect(fila).toContainText('Dueño')

  await fila.getByRole('button', { name: `Más acciones de ${nuevo}` }).click()
  await page.getByRole('menuitem', { name: 'Eliminar cuenta' }).click()
  await page.getByRole('button', { name: 'Sí, eliminar' }).click()
  await expect(fila).toHaveCount(0)
})
