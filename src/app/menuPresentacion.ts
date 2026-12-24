import {
  BarChart3,
  BellRing,
  BookOpen,
  CalendarDays,
  Building2,
  Siren,
  FileSpreadsheet,
  LayoutDashboard,
  ClipboardList,
  FileText,
  FlaskConical,
  Home,
  Inbox,
  ListOrdered,
  Package,
  ScrollText,
  Truck,
  Users,
  UserRound,
  Wallet,
  Receipt,
  Stethoscope,
  UsersRound,
  type LucideIcon,
} from 'lucide-react'
import { esAdminONegocio, menuParaRol, type ItemMenu, type Rol } from '@/features/auth/permisos'

/** Solo presentación: icono y nombre corto de cada ruta de `MENU` (los roles viven en permisos.ts). */
export const PRESENTACION: Record<string, { icono: LucideIcon; corta?: string }> = {
  '/': { icono: Home },
  '/recepcion': { icono: UserRound },
  '/turnos': { icono: ListOrdered, corta: 'Turnos' },
  '/agenda': { icono: CalendarDays, corta: 'Agenda' },
  '/caja': { icono: Wallet },
  '/egresos': { icono: Receipt },
  '/estudios': { icono: FlaskConical },
  '/bandeja': { icono: Inbox },
  '/criticos': { icono: Siren },
  '/catalogo': { icono: ClipboardList },
  '/inventario': { icono: Package },
  '/recetas': { icono: BookOpen },
  '/proveedores': { icono: Truck },
  '/plantillas-informe': { icono: FileText },
  '/alertas': { icono: BellRing },
  '/panel': { icono: LayoutDashboard },
  '/medicos': { icono: Stethoscope },
  '/reporte-medicos': { icono: UsersRound },
  '/estado-resultados': { icono: BarChart3 },
  '/usuarios': { icono: Users },
  '/auditoria': { icono: ScrollText },
  '/configuracion/limites-criticos': { icono: Siren },
  '/configuracion/centro': { icono: Building2 },
  '/configuracion/importar': { icono: FileSpreadsheet },
}

/** Grupos de Dueño y Administrador, con sus módulos en orden. */
const GRUPOS: readonly { nombre: string; rutas: readonly string[] }[] = [
  { nombre: 'Atención', rutas: ['/recepcion', '/turnos', '/agenda', '/caja', '/egresos'] },
  { nombre: 'Resultados', rutas: ['/bandeja', '/estudios', '/criticos'] },
  { nombre: 'Inventario', rutas: ['/inventario', '/alertas', '/recetas', '/proveedores'] },
  { nombre: 'Negocio', rutas: ['/panel', '/estado-resultados', '/reporte-medicos'] },
  {
    nombre: 'Configuración',
    rutas: [
      '/catalogo',
      '/medicos',
      '/plantillas-informe',
      '/configuracion/limites-criticos',
      '/configuracion/centro',
      '/configuracion/importar',
      '/usuarios',
      '/auditoria',
    ],
  },
]

/** Orden de los enlaces directos de Recepción y Técnico. */
const DIRECTOS = [
  '/recepcion',
  '/turnos',
  '/bandeja',
  '/estudios',
  '/agenda',
  '/caja',
  '/egresos',
  '/catalogo',
  '/inventario',
]

/** Recepción y Técnico solo consultan estos módulos: van en el menú de usuario. */
const EN_MENU_USUARIO = ['/configuracion/centro']

/** Entre 768 y 1023 px estos grupos se juntan en «Más». */
const GRUPOS_EN_MAS = ['Negocio', 'Configuración']

export interface Grupo {
  nombre: string
  items: ItemMenu[]
}

export interface MenuOrganizado {
  /** Enlaces directos de la barra; Inicio va siempre primero. */
  enlaces: ItemMenu[]
  /** Desplegables (solo Dueño y Administrador). */
  grupos: Grupo[]
  /** Módulos que van en el menú de usuario. */
  usuario: ItemMenu[]
}

/**
 * Reparte lo que ya decidió `menuParaRol` entre la barra y el menú de usuario. Una ruta nueva
 * que aún no tenga sitio aparece al final: nunca desaparece del menú.
 */
export function organizarMenu(rol: Rol): MenuOrganizado {
  const menu = menuParaRol(rol)
  const tomar = (rutas: readonly string[]) =>
    rutas.flatMap((r) => menu.find((i) => i.ruta === r) ?? [])
  const inicio = tomar(['/'])

  if (!esAdminONegocio(rol)) {
    const usuario = tomar(EN_MENU_USUARIO)
    const directos = tomar(DIRECTOS)
    const puestos = new Set([...inicio, ...usuario, ...directos])
    return {
      enlaces: [...inicio, ...directos, ...menu.filter((i) => !puestos.has(i))],
      grupos: [],
      usuario,
    }
  }

  const grupos = GRUPOS.map((g) => ({ nombre: g.nombre, items: tomar(g.rutas) }))
  const puestos = new Set([...inicio, ...grupos.flatMap((g) => g.items)])
  grupos[grupos.length - 1]!.items.push(...menu.filter((i) => !puestos.has(i)))
  return { enlaces: inicio, grupos: grupos.filter((g) => g.items.length > 0), usuario: [] }
}

/** Desplegables de la barra: cada uno con una o más secciones («Más» tiene dos). */
export function desplegables(
  grupos: Grupo[],
  conMas: boolean,
): { nombre: string; secciones: Grupo[] }[] {
  const suelto = (g: Grupo) => ({ nombre: g.nombre, secciones: [g] })
  if (!conMas) return grupos.map(suelto)
  const enMas = grupos.filter((g) => GRUPOS_EN_MAS.includes(g.nombre))
  return [
    ...grupos.filter((g) => !enMas.includes(g)).map(suelto),
    ...(enMas.length > 0 ? [{ nombre: 'Más', secciones: enMas }] : []),
  ]
}

/** Módulo al que pertenece la página, también en las rutas de detalle. */
export function moduloActivo(
  pathname: string,
  menu: readonly ItemMenu[],
  origen?: string,
): ItemMenu | undefined {
  const buscar = (...rutas: (string | undefined)[]) => {
    for (const r of rutas) {
      const item = menu.find((i) => i.ruta === r)
      if (item) return item
    }
    return undefined
  }
  // Recepción abre los resultados y el informe desde la ficha del paciente.
  if (pathname.startsWith('/laboratorio/')) return buscar('/bandeja', '/recepcion')
  if (pathname.startsWith('/informe/')) return buscar('/estudios', '/recepcion')
  if (pathname.startsWith('/pacientes/')) return buscar(origen, '/bandeja', '/recepcion')
  return buscar(pathname)
}

/** Título de la pestaña: «Caja · Ecoimagen». */
export function tituloDePagina(pathname: string, menu: readonly ItemMenu[]): string {
  const detalle: [string, string][] = [
    ['/laboratorio/', 'Resultados de laboratorio'],
    ['/informe/', 'Informe del estudio'],
    ['/pacientes/', 'Historial del paciente'],
    ['/cuenta', 'Mi cuenta'],
    ['/_ui', 'Componentes base'],
  ]
  const nombre =
    menu.find((i) => i.ruta === pathname)?.etiqueta ??
    detalle.find(([prefijo]) => pathname.startsWith(prefijo))?.[1] ??
    'Inicio'
  return `${nombre} · Ecoimagen`
}
