import { useState, type KeyboardEvent } from 'react'
import { flushSync } from 'react-dom'
import { Link, useLocation } from 'react-router-dom'
import { ChevronDown, Lock, Menu, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  esAdminONegocio,
  menuParaRol,
  type ItemMenu,
  type Perfil,
  type Rol,
} from '@/features/auth/permisos'
import { useMedia } from '@/lib/useMedia'
import { cn } from '@/lib/utils'
import { AtajosGlobales } from './AtajosGlobales'
import { BuscadorGlobal } from './BuscadorGlobal'
import { CampanaAvisos } from './CampanaAvisos'
import { Desplegable } from './Desplegable'
import { FILA_MENU } from './estilosBarra'
import { MenuUsuario } from './MenuUsuario'
import {
  desplegables,
  moduloActivo,
  organizarMenu,
  PRESENTACION,
  type Grupo,
} from './menuPresentacion'

const NIVEL_1 =
  'group relative flex h-full items-center gap-1 px-2.5 text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors duration-rapido ease-estandar hover:text-foreground focus-visible:-outline-offset-2 aria-[current]:text-primary'

/** Raya coral del módulo activo: crece desde el centro. */
function Raya({ activa }: { activa: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        'absolute inset-x-2.5 bottom-0 h-[3px] rounded-t bg-marca transition-transform duration-base ease-estandar',
        activa ? 'scale-x-100' : 'scale-x-0',
      )}
    />
  )
}

/** `page` en la página misma; `true` si es un detalle que pertenece al módulo. */
function actual(item: ItemMenu, activo: ItemMenu | undefined, pathname: string) {
  if (item !== activo) return undefined
  return item.ruta === pathname ? 'page' : 'true'
}

function ListaModulos({
  items,
  activo,
  pathname,
}: {
  items: ItemMenu[]
  activo: ItemMenu | undefined
  pathname: string
}) {
  return (
    <ul>
      {items.map((i) => {
        const Icono = PRESENTACION[i.ruta]?.icono
        return (
          <li key={i.ruta}>
            <Link to={i.ruta} aria-current={actual(i, activo, pathname)} className={FILA_MENU}>
              {Icono && <Icono aria-hidden />}
              {i.etiqueta}
            </Link>
          </li>
        )
      })}
    </ul>
  )
}

/** Secciones de un desplegable. El título solo aparece si hay más de una. */
function Secciones({
  secciones,
  conTitulo,
  ...resto
}: {
  secciones: Grupo[]
  conTitulo: boolean
  activo: ItemMenu | undefined
  pathname: string
}) {
  return secciones.map((s) =>
    conTitulo ? (
      <div key={s.nombre} role="group" aria-label={s.nombre} className="pb-1">
        <p
          aria-hidden
          className="px-3 pt-2 pb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase"
        >
          {s.nombre}
        </p>
        <ListaModulos items={s.items} {...resto} />
      </div>
    ) : (
      <ListaModulos key={s.nombre} items={s.items} {...resto} />
    ),
  )
}

/** Flechas izquierda y derecha: pasan entre los elementos de la barra. */
function moverEnBarra(e: KeyboardEvent<HTMLElement>) {
  const paso = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
  if (!paso || e.ctrlKey || e.metaKey || e.altKey) return
  const nivel = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[data-nivel-barra]'))
  const i = nivel.indexOf(e.target as HTMLElement)
  if (i < 0) return
  e.preventDefault()
  nivel[(i + paso + nivel.length) % nivel.length]?.focus()
}

/**
 * Barra superior, siempre a la vista. Qué módulos ve cada rol lo decide `menuParaRol`; aquí solo
 * se reparten: enlaces directos (Recepción y Técnico) o grupos desplegables (Dueño y Admin).
 */
export function BarraSuperior({
  perfil,
  rol,
  alBloquear,
  alCerrarSesion,
}: {
  perfil: Perfil
  rol: Rol
  alBloquear: () => void
  alCerrarSesion: () => void
}) {
  const { pathname, state, key } = useLocation()
  const [atajos, setAtajos] = useState(false)
  const movil = !useMedia('(min-width: 768px)', true)
  const ancha = useMedia('(min-width: 1024px)', true)

  // Uno abierto a la vez. Vale para la página en que se abrió: al navegar se cierra solo.
  const [abierto, setAbierto] = useState<{ cual: string; pagina: string } | null>(null)
  const cual = abierto?.pagina === key ? abierto.cual : null
  const control = (nombre: string) => ({
    abierto: cual === nombre,
    alCambiar: (abrir: boolean) =>
      setAbierto((a) => (abrir ? { cual: nombre, pagina: key } : a?.cual === nombre ? null : a)),
  })

  const { enlaces, grupos, usuario } = organizarMenu(rol)
  const origen = (state as { origen?: string } | null)?.origen
  const activo = moduloActivo(pathname, menuParaRol(rol), origen)
  const grupoActivo = grupos.find((g) => g.items.some((i) => i === activo))
  const datos = { activo, pathname }
  const esNegocio = esAdminONegocio(rol)

  function verAtajos() {
    // El botón del menú se desmonta: el diálogo debe devolver el foco al menú de usuario.
    const boton = document.activeElement
      ?.closest('[data-menu-usuario]')
      ?.querySelector<HTMLElement>('[data-nivel-barra]')
    flushSync(() => setAbierto(null))
    boton?.focus()
    setAtajos(true)
  }

  return (
    <header
      data-segunda-fila={ancha && grupoActivo ? '' : undefined}
      className="sticky top-0 z-barra h-(--alto-barra) border-t-2 border-b border-t-marca bg-surface print:hidden"
    >
      <div className="flex h-14 items-center gap-1 px-2 md:gap-2 md:px-4">
        {movil && (
          <Desplegable
            {...control('menu')}
            etiqueta="Menú"
            claseBoton="flex size-10 items-center justify-center rounded-md hover:bg-muted [&_svg]:size-5"
            boton={cual === 'menu' ? <X aria-hidden /> : <Menu aria-hidden />}
            className="flex h-full items-center"
            clasePanel="inset-x-0 max-h-[calc(100dvh-var(--alto-barra))] rounded-none border-x-0 p-2 data-[state=open]:slide-in-from-top-4 data-[state=open]:duration-panel"
          >
            <nav aria-label="Principal">
              <ListaModulos items={enlaces} {...datos} />
              <Secciones secciones={grupos} conTitulo {...datos} />
            </nav>
          </Desplegable>
        )}

        <p className="flex shrink-0 items-center gap-2 text-sm font-semibold">
          <span aria-hidden className="size-3 rounded-full bg-marca" />
          <span className="max-[22rem]:sr-only md:sr-only xl:not-sr-only">Ecoimagen</span>
        </p>

        {!movil && (
          <nav aria-label="Principal" onKeyDown={moverEnBarra} className="h-full xl:ml-3">
            <ul className="flex h-full items-stretch">
              {enlaces.map((i) => (
                <li key={i.ruta}>
                  <Link
                    to={i.ruta}
                    data-nivel-barra
                    // El nombre completo se conserva para lectores de pantalla y al pasar el ratón.
                    aria-label={PRESENTACION[i.ruta]?.corta ? i.etiqueta : undefined}
                    title={PRESENTACION[i.ruta]?.corta ? i.etiqueta : undefined}
                    aria-current={actual(i, activo, pathname)}
                    className={NIVEL_1}
                  >
                    {PRESENTACION[i.ruta]?.corta ?? i.etiqueta}
                    <Raya activa={i === activo} />
                  </Link>
                </li>
              ))}
              {desplegables(grupos, !ancha).map((d) => {
                const dentro = d.secciones.some((s) => s === grupoActivo)
                return (
                  <li key={d.nombre}>
                    <Desplegable
                      {...control(d.nombre)}
                      activo={dentro}
                      claseBoton={cn(NIVEL_1, 'aria-expanded:text-foreground')}
                      boton={
                        <>
                          {d.nombre}
                          <ChevronDown
                            aria-hidden
                            className="size-3.5 transition-transform duration-base ease-estandar group-aria-expanded:rotate-180"
                          />
                          <Raya activa={dentro} />
                        </>
                      }
                      className="relative h-full"
                      clasePanel="left-0 min-w-60"
                    >
                      <Secciones
                        secciones={d.secciones}
                        conTitulo={d.secciones.length > 1}
                        {...datos}
                      />
                    </Desplegable>
                  </li>
                )
              })}
            </ul>
          </nav>
        )}

        <div className="ml-auto flex h-full shrink-0 items-center gap-1 md:gap-2">
          <BuscadorGlobal rol={rol} />
          {esNegocio && <CampanaAvisos perfilId={perfil.id} {...control('avisos')} />}
          <Button
            variant="fantasma"
            size="icon"
            onClick={alBloquear}
            aria-label="Bloquear / Cambiar usuario"
            title="Bloquear / Cambiar usuario (F9)"
          >
            <Lock aria-hidden />
          </Button>
          <div data-menu-usuario className="h-full">
            <MenuUsuario
              perfil={perfil}
              rol={rol}
              items={usuario}
              pathname={pathname}
              {...control('usuario')}
              alVerAtajos={verAtajos}
              alCerrarSesion={alCerrarSesion}
            />
          </div>
        </div>
      </div>

      {ancha && grupoActivo && (
        <nav
          aria-label={`Módulos de ${grupoActivo.nombre}`}
          className="flex h-10 items-center gap-1 border-t bg-background px-2"
        >
          {grupoActivo.items.map((i) => (
            <Link
              key={i.ruta}
              to={i.ruta}
              aria-current={actual(i, activo, pathname)}
              className="flex h-8 items-center rounded-md px-2.5 text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors duration-rapido ease-estandar hover:bg-muted hover:text-foreground aria-[current]:bg-secondary aria-[current]:text-secondary-foreground"
            >
              {i.etiqueta}
            </Link>
          ))}
        </nav>
      )}
      <AtajosGlobales
        conTurnos={rol !== 'tecnico'}
        abierto={atajos}
        alCambiar={setAtajos}
        alBloquear={alBloquear}
      />
    </header>
  )
}
