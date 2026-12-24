/// <reference lib="dom" />
import { expect, type Locator, type Page } from '@playwright/test'

// Ayudas para moverse por la barra superior (TITA-271). Los módulos pueden estar a la vista, en
// un grupo desplegable, en «Más», en el panel «Menú» o en el menú de usuario, según rol y ancho.

const barra = (page: Page) => page.getByRole('banner')
const menuUsuario = (page: Page) => barra(page).getByRole('button', { name: /^Menú de usuario/ })

/** Un panel que se cierra sigue en la página unos milisegundos: sus enlaces no cuentan. */
const sinPanelesCerrandose = (page: Page) =>
  expect(barra(page).locator('[data-state="closed"]')).toHaveCount(0)

async function abrir(page: Page, boton: Locator) {
  if ((await boton.getAttribute('aria-expanded')) !== 'true') await boton.click()
  await expect(boton).toHaveAttribute('aria-expanded', 'true')
  await sinPanelesCerrandose(page)
}

/** Botones que esconden módulos, de izquierda a derecha y con el menú de usuario al final. */
async function menus(page: Page): Promise<Locator[]> {
  await expect(menuUsuario(page)).toBeVisible()
  const movil = barra(page).getByRole('button', { name: 'Menú', exact: true })
  if (await movil.isVisible()) return [movil, menuUsuario(page)]
  const grupos = barra(page).getByRole('navigation', { name: 'Principal' }).getByRole('button')
  return [...(await grupos.all()), menuUsuario(page)]
}

/** Abre un módulo (o «Mi cuenta») por su nombre completo, esté donde esté en la barra. */
export async function irA(page: Page, modulo: string) {
  const enlace = barra(page).getByRole('link', { name: modulo, exact: true })
  await expect(menuUsuario(page)).toBeVisible()
  await sinPanelesCerrandose(page)
  if ((await enlace.count()) === 0) {
    for (const menu of await menus(page)) {
      await abrir(page, menu)
      if ((await enlace.count()) > 0) break
    }
  }
  await enlace.first().click()
}

export async function cerrarSesion(page: Page) {
  await abrir(page, menuUsuario(page))
  await barra(page).getByRole('button', { name: 'Cerrar sesión' }).click()
  await expect(page.getByRole('button', { name: 'Ingresar' })).toBeVisible()
}

/**
 * Nombres de todos los módulos que ofrece la barra, abriendo cada menú. Para comprobar que un rol
 * NO ve algo hay que usar esto: un enlace dentro de un menú cerrado no se encuentra nunca.
 */
export async function modulosDelMenu(page: Page): Promise<string[]> {
  const nombres = new Set<string>()
  const leer = async () => {
    const vistos = await barra(page)
      .getByRole('link')
      .evaluateAll((as) => as.map((a) => a.getAttribute('aria-label') ?? a.textContent ?? ''))
    for (const n of vistos) nombres.add(n.trim())
  }
  await expect(menuUsuario(page)).toBeVisible()
  await leer()
  for (const menu of await menus(page)) {
    await abrir(page, menu)
    await leer()
  }
  await page.keyboard.press('Escape')
  return [...nombres]
}
