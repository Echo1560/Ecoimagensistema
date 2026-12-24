import { menuParaRol, type Rol } from '@/features/auth/permisos'
import {
  desplegables,
  moduloActivo,
  organizarMenu,
  PRESENTACION,
  tituloDePagina,
} from './menuPresentacion'

const ROLES: Rol[] = ['admin', 'dueno', 'recepcion', 'tecnico']

describe('organizarMenu', () => {
  it.each(ROLES)('%s: barra y menú de usuario suman exactamente su menú', (rol) => {
    const m = organizarMenu(rol)
    const rutas = [...m.enlaces, ...m.grupos.flatMap((g) => g.items), ...m.usuario].map(
      (i) => i.ruta,
    )
    expect([...rutas].sort()).toEqual(
      menuParaRol(rol)
        .map((i) => i.ruta)
        .sort(),
    )
  })

  it.each(ROLES)('%s: «Más» junta grupos sin perder módulos', (rol) => {
    const { grupos } = organizarMenu(rol)
    const conMas = desplegables(grupos, true).flatMap((d) => d.secciones)
    expect(conMas).toEqual(grupos)
  })

  it('Recepción y Técnico: enlaces directos, con «Datos del centro» en el menú de usuario', () => {
    const etiquetas = (rol: Rol) =>
      organizarMenu(rol).enlaces.map((i) => PRESENTACION[i.ruta]?.corta ?? i.etiqueta)
    expect(etiquetas('recepcion')).toEqual([
      'Inicio',
      'Recepción',
      'Turnos',
      'Agenda',
      'Caja',
      'Egresos',
      'Catálogo',
    ])
    expect(etiquetas('tecnico')).toEqual(['Inicio', 'Bandeja', 'Estudios', 'Agenda', 'Inventario'])
    for (const rol of ['recepcion', 'tecnico'] as const) {
      expect(organizarMenu(rol).grupos).toEqual([])
      expect(organizarMenu(rol).usuario.map((i) => i.etiqueta)).toEqual(['Datos del centro'])
    }
  })

  it('Dueño y Administrador: Inicio y cinco grupos', () => {
    for (const rol of ['admin', 'dueno'] as const) {
      const m = organizarMenu(rol)
      expect(m.enlaces.map((i) => i.etiqueta)).toEqual(['Inicio'])
      expect(m.grupos.map((g) => g.nombre)).toEqual([
        'Atención',
        'Resultados',
        'Inventario',
        'Negocio',
        'Configuración',
      ])
    }
  })
})

describe('moduloActivo', () => {
  const activo = (rol: Rol, ruta: string, origen?: string) =>
    moduloActivo(ruta, menuParaRol(rol), origen)?.ruta

  it.each([
    ['admin', '/caja', undefined, '/caja'],
    ['tecnico', '/laboratorio/5', undefined, '/bandeja'],
    ['tecnico', '/informe/5', undefined, '/estudios'],
    ['tecnico', '/pacientes/7/historial', '/estudios', '/estudios'],
    ['tecnico', '/pacientes/7/historial', undefined, '/bandeja'],
    ['recepcion', '/laboratorio/5', undefined, '/recepcion'],
    ['admin', '/cuenta', undefined, undefined],
  ] as const)('%s en %s (origen %s) marca %s', (rol, ruta, origen, esperado) => {
    expect(activo(rol, ruta, origen)).toBe(esperado)
  })
})

it('título de la pestaña', () => {
  const menu = menuParaRol('admin')
  expect(tituloDePagina('/caja', menu)).toBe('Caja · Ecoimagen')
  expect(tituloDePagina('/laboratorio/3', menu)).toBe('Resultados de laboratorio · Ecoimagen')
  expect(tituloDePagina('/cuenta', menu)).toBe('Mi cuenta · Ecoimagen')
})
