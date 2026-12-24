import { Link } from 'react-router-dom'
import { Keyboard, LogOut, Monitor, Moon, Sun, UserRound } from 'lucide-react'
import { ETIQUETA_ROL, type ItemMenu, type Perfil, type Rol } from '@/features/auth/permisos'
import { cn } from '@/lib/utils'
import { useTema, type Tema } from '@/theme/theme-context'
import { Desplegable } from './Desplegable'
import { PRESENTACION } from './menuPresentacion'
import { FILA_MENU } from './estilosBarra'

const TEMAS: { tema: Tema; etiqueta: string; Icono: typeof Sun }[] = [
  { tema: 'claro', etiqueta: 'Claro', Icono: Sun },
  { tema: 'noche', etiqueta: 'Noche', Icono: Moon },
  { tema: 'sistema', etiqueta: 'Sistema', Icono: Monitor },
]

function iniciales(nombre: string): string {
  const partes = nombre.trim().split(/\s+/)
  return partes
    .slice(0, 2)
    .map((p) => p.charAt(0).toLocaleUpperCase('es'))
    .join('')
}

export function MenuUsuario({
  perfil,
  rol,
  items,
  pathname,
  abierto,
  alCambiar,
  alVerAtajos,
  alCerrarSesion,
}: {
  perfil: Perfil
  rol: Rol
  /** Módulos de solo consulta (Datos del centro en Recepción y Técnico). */
  items: ItemMenu[]
  pathname: string
  abierto: boolean
  alCambiar: (abierto: boolean) => void
  alVerAtajos: () => void
  alCerrarSesion: () => void
}) {
  const { tema, cambiarTema } = useTema()
  return (
    <Desplegable
      abierto={abierto}
      alCambiar={alCambiar}
      etiqueta={`Menú de usuario: ${perfil.nombre}`}
      claseBoton="flex size-10 shrink-0 items-center justify-center rounded-full"
      boton={
        <span
          aria-hidden
          className="flex size-8 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground"
        >
          {iniciales(perfil.nombre)}
        </span>
      }
      className="flex h-full items-center sm:relative"
      clasePanel="inset-x-2 sm:inset-x-auto sm:right-0 sm:w-72"
    >
      <div className="border-b px-3 py-2 text-sm">
        <p className="font-medium break-words">{perfil.nombre}</p>
        <p className="text-xs text-muted-foreground">{ETIQUETA_ROL[rol]}</p>
      </div>
      <ul className="py-1">
        <li>
          <Link
            to="/cuenta"
            aria-current={pathname === '/cuenta' ? 'page' : undefined}
            className={FILA_MENU}
          >
            <UserRound aria-hidden />
            Mi cuenta
          </Link>
        </li>
        {items.map((i) => {
          const Icono = PRESENTACION[i.ruta]?.icono
          return (
            <li key={i.ruta}>
              <Link
                to={i.ruta}
                aria-current={pathname === i.ruta ? 'page' : undefined}
                className={FILA_MENU}
              >
                {Icono && <Icono aria-hidden />}
                {i.etiqueta}
              </Link>
            </li>
          )
        })}
      </ul>
      <div role="group" aria-label="Tema" className="border-y px-2 py-2">
        <p aria-hidden className="px-1 pb-1 text-xs font-medium text-muted-foreground">
          Tema
        </p>
        <div className="grid grid-cols-3 gap-1">
          {TEMAS.map(({ tema: t, etiqueta, Icono }) => (
            <button
              key={t}
              type="button"
              aria-pressed={tema === t}
              onClick={() => cambiarTema(t)}
              className="flex items-center justify-center gap-1.5 rounded-md border border-transparent text-xs font-medium text-muted-foreground transition-colors duration-rapido ease-estandar hover:bg-muted hover:text-foreground aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:text-primary dark:aria-pressed:text-foreground [&_svg]:size-3.5"
            >
              <Icono aria-hidden />
              {etiqueta}
            </button>
          ))}
        </div>
      </div>
      <div className="pt-1">
        <button type="button" onClick={alVerAtajos} className={cn(FILA_MENU, 'w-full')}>
          <Keyboard aria-hidden />
          Atajos de teclado
          <kbd aria-hidden className="ml-auto rounded border bg-muted px-1.5 text-xs">
            ?
          </kbd>
        </button>
        <button type="button" onClick={alCerrarSesion} className={cn(FILA_MENU, 'w-full')}>
          <LogOut aria-hidden />
          Cerrar sesión
        </button>
      </div>
    </Desplegable>
  )
}
