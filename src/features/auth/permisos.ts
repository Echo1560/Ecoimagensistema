import type { Tables } from '@/types/db'

export type Rol = 'admin' | 'recepcion' | 'tecnico'
export type Perfil = Tables<'perfil_usuario'>

export const ETIQUETA_ROL: Record<Rol, string> = {
  admin: 'Administrador',
  recepcion: 'Recepción',
  tecnico: 'Técnico',
}

export function esRol(valor: string): valor is Rol {
  return valor === 'admin' || valor === 'recepcion' || valor === 'tecnico'
}

export interface ItemMenu {
  ruta: string
  etiqueta: string
  roles: readonly Rol[]
}

/** Menú de la aplicación. Cada módulo nuevo agrega aquí su entrada con los roles que la ven. */
export const MENU: readonly ItemMenu[] = [
  { ruta: '/', etiqueta: 'Inicio', roles: ['admin', 'recepcion', 'tecnico'] },
  { ruta: '/recepcion', etiqueta: 'Recepción', roles: ['admin', 'recepcion'] },
  { ruta: '/estudios', etiqueta: 'Estudios', roles: ['admin', 'tecnico'] },
  { ruta: '/caja', etiqueta: 'Caja', roles: ['admin', 'recepcion'] },
  { ruta: '/egresos', etiqueta: 'Egresos', roles: ['admin', 'recepcion'] },
  { ruta: '/bandeja', etiqueta: 'Bandeja', roles: ['admin', 'tecnico'] },
  { ruta: '/inventario', etiqueta: 'Inventario', roles: ['admin', 'tecnico'] },
  { ruta: '/estado-resultados', etiqueta: 'Estado de resultados', roles: ['admin'] },
  { ruta: '/alertas', etiqueta: 'Alertas', roles: ['admin'] },
  { ruta: '/catalogo', etiqueta: 'Catálogo', roles: ['admin', 'recepcion'] },
  { ruta: '/recetas', etiqueta: 'Recetas', roles: ['admin'] },
  { ruta: '/proveedores', etiqueta: 'Proveedores', roles: ['admin'] },
  { ruta: '/usuarios', etiqueta: 'Usuarios', roles: ['admin'] },
  { ruta: '/auditoria', etiqueta: 'Auditoría', roles: ['admin'] },
]

export function menuParaRol(rol: Rol): ItemMenu[] {
  return MENU.filter((item) => item.roles.includes(rol))
}
