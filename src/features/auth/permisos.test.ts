import { esRol, menuParaRol } from './permisos'

describe('permisos', () => {
  it('los médicos y su reporte son solo de admin y dueño', () => {
    for (const rol of ['admin', 'dueno'] as const) {
      const rutas = menuParaRol(rol).map((i) => i.ruta)
      expect(rutas).toContain('/medicos')
      expect(rutas).toContain('/reporte-medicos')
    }
    for (const rol of ['recepcion', 'tecnico'] as const) {
      const rutas = menuParaRol(rol).map((i) => i.ruta)
      expect(rutas).not.toContain('/medicos')
      expect(rutas).not.toContain('/reporte-medicos')
    }
  })

  it('recepción no ve el menú de usuarios', () => {
    const rutas = menuParaRol('recepcion').map((i) => i.ruta)
    expect(rutas).toContain('/')
    expect(rutas).not.toContain('/usuarios')
  })

  it('el técnico no ve el menú de usuarios y el admin sí', () => {
    expect(menuParaRol('tecnico').map((i) => i.ruta)).not.toContain('/usuarios')
    expect(menuParaRol('admin').map((i) => i.ruta)).toContain('/usuarios')
  })

  it('el dueño ve el negocio y la clínica, pero no Usuarios ni Auditoría', () => {
    const rutas = menuParaRol('dueno').map((i) => i.ruta)
    for (const r of [
      '/',
      '/recepcion',
      '/estudios',
      '/caja',
      '/egresos',
      '/bandeja',
      '/inventario',
    ]) {
      expect(rutas).toContain(r)
    }
    for (const r of [
      '/panel',
      '/estado-resultados',
      '/alertas',
      '/catalogo',
      '/recetas',
      '/proveedores',
    ]) {
      expect(rutas).toContain(r)
    }
    expect(rutas).not.toContain('/usuarios')
    expect(rutas).not.toContain('/auditoria')
  })

  it('esRol acepta dueno', () => {
    expect(esRol('dueno')).toBe(true)
  })

  it('esRol rechaza valores desconocidos', () => {
    expect(esRol('admin')).toBe(true)
    expect(esRol('superusuario')).toBe(false)
    expect(esRol('')).toBe(false)
  })
})
