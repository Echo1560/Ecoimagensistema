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

export type GrupoMenu = 'Atención' | 'Resultados' | 'Gestión' | 'Configuración'

export const ORDEN_GRUPOS: readonly GrupoMenu[] = [
  'Atención',
  'Resultados',
  'Gestión',
  'Configuración',
]

interface Presentacion {
  icono: LucideIcon
  /** Sin grupo: va suelto arriba del menú. */
  grupo?: GrupoMenu
}

/** Solo presentación: qué icono y grupo lleva cada ruta de `MENU` (los roles viven en permisos.ts). */
export const PRESENTACION: Record<string, Presentacion> = {
  '/': { icono: Home },
  '/recepcion': { icono: UserRound, grupo: 'Atención' },
  '/turnos': { icono: ListOrdered, grupo: 'Atención' },
  '/agenda': { icono: CalendarDays, grupo: 'Atención' },
  '/caja': { icono: Wallet, grupo: 'Atención' },
  '/egresos': { icono: Receipt, grupo: 'Atención' },
  '/estudios': { icono: FlaskConical, grupo: 'Resultados' },
  '/bandeja': { icono: Inbox, grupo: 'Resultados' },
  '/criticos': { icono: Siren, grupo: 'Resultados' },
  '/catalogo': { icono: ClipboardList, grupo: 'Gestión' },
  '/inventario': { icono: Package, grupo: 'Gestión' },
  '/recetas': { icono: BookOpen, grupo: 'Gestión' },
  '/proveedores': { icono: Truck, grupo: 'Gestión' },
  '/plantillas-informe': { icono: FileText, grupo: 'Gestión' },
  '/alertas': { icono: BellRing, grupo: 'Gestión' },
  '/panel': { icono: LayoutDashboard, grupo: 'Gestión' },
  '/medicos': { icono: Stethoscope, grupo: 'Gestión' },
  '/reporte-medicos': { icono: UsersRound, grupo: 'Gestión' },
  '/estado-resultados': { icono: BarChart3, grupo: 'Gestión' },
  '/usuarios': { icono: Users, grupo: 'Gestión' },
  '/auditoria': { icono: ScrollText, grupo: 'Gestión' },
  '/configuracion/limites-criticos': { icono: Siren, grupo: 'Configuración' },
  '/configuracion/centro': { icono: Building2, grupo: 'Configuración' },
  '/configuracion/importar': { icono: FileSpreadsheet, grupo: 'Configuración' },
}
