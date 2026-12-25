/// <reference lib="dom" />
import { expect, test, type Page } from '@playwright/test'

// TITA-286: insumos dados de alta a mano, contra la base real (permisos y RLS del Dueño).
// Los insumos no se borran: la prueba deja el suyo desactivado. Va después de
// `tema-accesibilidad` para no mover las capturas de Inventario.
const CLAVE = 'Demo2026!'
const NOMBRE = `Papel E2E ${Date.now()}`

test.use({ actionTimeout: 10_000 })

async function entrarInventario(page: Page, correo: string) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/#/login')
  await page.getByLabel('Correo').fill(correo)
  await page.getByLabel('Contraseña').fill(CLAVE)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: 'Inicio' })).toBeVisible()
  await page.waitForLoadState('networkidle')
  await page.goto('/#/inventario')
  await expect(page.getByRole('heading', { name: 'Inventario', level: 1 })).toBeVisible()
  await page.waitForLoadState('networkidle')
}

async function elegirDelMenu(page: Page, registro: string, accion: string) {
  await page.getByRole('button', { name: `Más acciones de ${registro}` }).click()
  await page.getByRole('menuitem', { name: accion }).click()
}

test('el Dueño crea, ingresa, edita, desactiva y activa un insumo', async ({ page }) => {
  await entrarInventario(page, 'dueno@ejemplo.test')
  const dialogo = page.getByRole('dialog')
  const fila = (nombre: string) => page.getByRole('row').filter({ hasText: nombre })
  const buscar = page.getByLabel('Buscar insumo')

  await page.getByRole('button', { name: 'Nuevo insumo' }).click()
  await dialogo.getByLabel('Nombre').fill(NOMBRE)
  await dialogo.getByLabel('Unidad').fill('caja')
  await dialogo.getByLabel('Categoría').selectOption('ASEO_GENERAL')
  await dialogo.getByLabel('Stock mínimo').fill('2,5')
  await dialogo.getByRole('button', { name: 'Guardar' }).click()

  await expect(dialogo).toContainText('El insumo ya quedó guardado.')
  await dialogo.getByLabel('Proveedor').selectOption({ index: 1 })
  await dialogo.getByLabel('Número de lote').fill('E2E-1')
  await dialogo.getByLabel('Fecha de caducidad').fill('2030-01-31')
  await dialogo.getByLabel('Cantidad (caja)').fill('10')
  await dialogo.getByRole('button', { name: 'Ingresar' }).click()
  await expect(dialogo).toHaveCount(0)

  await buscar.fill(NOMBRE)
  await expect(fila(NOMBRE)).toContainText('10')

  const editado = `${NOMBRE} editado`
  await elegirDelMenu(page, NOMBRE, 'Editar')
  await expect(dialogo.getByLabel('Código')).toHaveValue(/^INS-\d{4,}$/)
  await dialogo.getByLabel('Nombre').fill(editado)
  await dialogo.getByRole('button', { name: 'Guardar' }).click()
  await expect(dialogo).toHaveCount(0)
  await expect(fila(editado)).toBeVisible()

  await elegirDelMenu(page, editado, 'Desactivar')
  await expect(fila(editado)).toHaveCount(0)

  await page.getByLabel('Ver desactivados').check()
  await expect(fila(editado)).toContainText('(desactivado)')
  await elegirDelMenu(page, editado, 'Activar')
  await expect(fila(editado)).not.toContainText('(desactivado)')

  // Se deja desactivado para no cambiar lo que ven las demás pruebas.
  await elegirDelMenu(page, editado, 'Desactivar')
  await expect(fila(editado)).toContainText('(desactivado)')
})

test('el Técnico no ve los botones de administrar insumos', async ({ page }) => {
  await entrarInventario(page, 'laboratorio@ejemplo.test')
  await expect(page.getByRole('row').nth(1)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Nuevo insumo' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Más acciones de/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Ingresar mercadería/ })).toHaveCount(0)
  await expect(page.getByLabel('Ver desactivados')).toHaveCount(0)
})
