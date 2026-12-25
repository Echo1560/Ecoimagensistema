import type { Tables } from '@/types/db'

export type Rol = 'admin' | 'dueno' | 'recepcion' | 'tecnico'
export type Perfil = Tables<'perfil_usuario'>

export const ETIQUETA_ROL: Record<Rol, string> = {
  admin: 'Administrador',
  dueno: 'Dueño',
  recepcion: 'Recepción',
  tecnico: 'Técnico',
}

export function esRol(valor: string): valor is Rol {
  return valor === 'admin' || valor === 'dueno' || valor === 'recepcion' || valor === 'tecnico'
}

/** Admin y Dueño comparten el trabajo de negocio y clínico; ambos gestionan usuarios; solo Admin ve la auditoría y toca cuentas Admin. */
export function esAdminONegocio(rol: string | undefined): boolean {
  return rol === 'admin' || rol === 'dueno'
}

export interface ItemMenu {
  ruta: string
  etiqueta: string
  roles: readonly Rol[]
}

/** Menú de la aplicación. Cada módulo nuevo agrega aquí su entrada con los roles que la ven. */
export const MENU: readonly ItemMenu[] = [
  { ruta: '/', etiqueta: 'Inicio', roles: ['admin', 'dueno', 'recepcion', 'tecnico'] },
  { ruta: '/recepcion', etiqueta: 'Recepción', roles: ['admin', 'dueno', 'recepcion'] },
  { ruta: '/turnos', etiqueta: 'Turnos del día', roles: ['admin', 'dueno', 'recepcion'] },
  {
    ruta: '/agenda',
    etiqueta: 'Agenda de citas',
    roles: ['admin', 'dueno', 'recepcion', 'tecnico'],
  },
  { ruta: '/estudios', etiqueta: 'Estudios', roles: ['admin', 'dueno', 'tecnico'] },
  { ruta: '/caja', etiqueta: 'Caja', roles: ['admin', 'dueno', 'recepcion'] },
  { ruta: '/egresos', etiqueta: 'Egresos', roles: ['admin', 'dueno', 'recepcion'] },
  { ruta: '/bandeja', etiqueta: 'Bandeja', roles: ['admin', 'dueno', 'tecnico'] },
  { ruta: '/criticos', etiqueta: 'Valores críticos', roles: ['admin', 'dueno'] },
  { ruta: '/inventario', etiqueta: 'Inventario', roles: ['admin', 'dueno', 'tecnico'] },
  { ruta: '/panel', etiqueta: 'Panel del negocio', roles: ['admin', 'dueno'] },
  { ruta: '/medicos', etiqueta: 'Médicos', roles: ['admin', 'dueno'] },
  { ruta: '/reporte-medicos', etiqueta: 'Reporte por médico', roles: ['admin', 'dueno'] },
  { ruta: '/estado-resultados', etiqueta: 'Estado de resultados', roles: ['admin', 'dueno'] },
  { ruta: '/alertas', etiqueta: 'Alertas', roles: ['admin', 'dueno'] },
  { ruta: '/catalogo', etiqueta: 'Catálogo', roles: ['admin', 'dueno', 'recepcion'] },
  { ruta: '/recetas', etiqueta: 'Recetas', roles: ['admin', 'dueno'] },
  { ruta: '/proveedores', etiqueta: 'Proveedores', roles: ['admin', 'dueno'] },
  { ruta: '/plantillas-informe', etiqueta: 'Plantillas de informe', roles: ['admin', 'dueno'] },
  { ruta: '/usuarios', etiqueta: 'Usuarios', roles: ['admin', 'dueno'] },
  {
    ruta: '/configuracion/centro',
    etiqueta: 'Datos del centro',
    roles: ['admin', 'dueno', 'recepcion', 'tecnico'],
  },
  {
    ruta: '/configuracion/limites-criticos',
    etiqueta: 'Límites críticos',
    roles: ['admin'],
  },
  { ruta: '/configuracion/importar', etiqueta: 'Importar desde Excel', roles: ['admin', 'dueno'] },
  { ruta: '/auditoria', etiqueta: 'Auditoría', roles: ['admin'] },
]

export function menuParaRol(rol: Rol): ItemMenu[] {
  return MENU.filter((item) => item.roles.includes(rol))
}
