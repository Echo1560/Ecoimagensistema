import { NavLink } from 'react-router-dom'
import { LogOut } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { ETIQUETA_ROL, type ItemMenu, type Rol } from '@/features/auth/permisos'
import { ORDEN_GRUPOS, PRESENTACION } from './menuPresentacion'

interface Props {
  menu: ItemMenu[]
  nombre: string
  rol: Rol
  /** Solo escritorio: muestra únicamente los iconos. */
  colapsado?: boolean
  alNavegar?: () => void
  alCerrarSesion: () => void
}

function Enlace({
  item,
  colapsado,
  alNavegar,
}: {
  item: ItemMenu
  colapsado: boolean
  alNavegar?: () => void
}) {
  const Icono = PRESENTACION[item.ruta]?.icono
  return (
    <NavLink
      to={item.ruta}
      end={item.ruta === '/'}
      onClick={alNavegar}
      title={colapsado ? item.etiqueta : undefined}
      aria-label={colapsado ? item.etiqueta : undefined}
      className={({ isActive }) =>
        cn(
          'group relative flex min-h-10 items-center gap-3 rounded-md px-3 text-sm font-medium transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
          colapsado && 'justify-center px-0',
          isActive
            ? 'bg-primary/10 text-primary dark:text-foreground'
            : 'text-muted-foreground hover:bg-muted hover:text-foreground',
        )
      }
    >
      {({ isActive }) => (
        <>
          <span
            aria-hidden
            className={cn(
              'absolute top-2 bottom-2 left-0 w-1 origin-center rounded-r bg-marca transition-transform duration-150 ease-[var(--easing)]',
              isActive ? 'scale-y-100' : 'scale-y-0',
            )}
          />
          {Icono && <Icono className="size-4 shrink-0" aria-hidden />}
          {!colapsado && <span className="truncate">{item.etiqueta}</span>}
        </>
      )}
    </NavLink>
  )
}

export function MenuLateral({
  menu,
  nombre,
  rol,
  colapsado = false,
  alNavegar,
  alCerrarSesion,
}: Props) {
  const sueltos = menu.filter((i) => !PRESENTACION[i.ruta]?.grupo)
  return (
    <div className="flex h-full flex-col">
      <nav aria-label="Principal" className="flex-1 space-y-4 overflow-y-auto p-2">
        <div className="space-y-1">
          {sueltos.map((item) => (
            <Enlace key={item.ruta} item={item} colapsado={colapsado} alNavegar={alNavegar} />
          ))}
        </div>
        {ORDEN_GRUPOS.map((grupo) => {
          const items = menu.filter((i) => PRESENTACION[i.ruta]?.grupo === grupo)
          if (items.length === 0) return null
          return (
            <div key={grupo} role="group" aria-label={grupo} className="space-y-1">
              {colapsado ? (
                <hr className="mx-2 border-border" />
              ) : (
                <p className="px-3 pb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                  {grupo}
                </p>
              )}
              {items.map((item) => (
                <Enlace key={item.ruta} item={item} colapsado={colapsado} alNavegar={alNavegar} />
              ))}
            </div>
          )
        })}
      </nav>
      <div className="space-y-2 border-t p-3">
        {!colapsado && (
          <div className="px-1 text-sm">
            <p className="truncate font-medium">{nombre}</p>
            <p className="text-xs text-muted-foreground">{ETIQUETA_ROL[rol]}</p>
            {(rol === 'admin' || rol === 'dueno') && (
              <NavLink
                to="/cuenta"
                onClick={alNavegar}
                className="mt-1 inline-block min-h-6 text-xs font-medium underline underline-offset-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                Mi cuenta
              </NavLink>
            )}
          </div>
        )}
        <Button
          variant="contorno"
          size="sm"
          onClick={alCerrarSesion}
          className={cn('w-full', colapsado && 'px-0')}
          aria-label="Cerrar sesión"
          title="Cerrar sesión"
        >
          <LogOut aria-hidden />
          {!colapsado && 'Cerrar sesión'}
        </Button>
      </div>
    </div>
  )
}
