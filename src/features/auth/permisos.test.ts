import { esRol, menuParaRol } from './permisos'

describe('permisos', () => {
  it('recepción no ve el menú de usuarios', () => {
    const rutas = menuParaRol('recepcion').map((i) => i.ruta)
    expect(rutas).toContain('/')
    expect(rutas).not.toContain('/usuarios')
  })

  it('el técnico no ve el menú de usuarios y el admin sí', () => {
    expect(menuParaRol('tecnico').map((i) => i.ruta)).not.toContain('/usuarios')
    expect(menuParaRol('admin').map((i) => i.ruta)).toContain('/usuarios')
  })

  it('esRol rechaza valores desconocidos', () => {
    expect(esRol('admin')).toBe(true)
    expect(esRol('superusuario')).toBe(false)
    expect(esRol('')).toBe(false)
  })
})
