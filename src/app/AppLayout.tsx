import { useState } from 'react'
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { Lock, Menu, PanelLeftClose, PanelLeftOpen, UserRound } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/features/auth/auth-context'
import { AvisoAlertas } from '@/features/inventario/AvisoAlertas'
import { bloquearSesion } from '@/features/auth/cambioUsuario'
import { esRol, menuParaRol } from '@/features/auth/permisos'
import { cn } from '@/lib/utils'
import { ConmutadorTema } from '@/theme/ConmutadorTema'
import { AtajosGlobales } from './AtajosGlobales'
import { AvisoSinConexion } from './AvisoSinConexion'
import { BuscadorGlobal } from './BuscadorGlobal'
import { MenuLateral } from './MenuLateral'

const CLAVE_COLAPSADO = 'menu-colapsado'

function leerColapsado(): boolean {
  try {
    return window.localStorage.getItem(CLAVE_COLAPSADO) === '1'
  } catch {
    return false
  }
}

export function AppLayout() {
  const { perfil, cerrarSesion } = useAuth()
  const ubicacion = useLocation()
  const navegar = useNavigate()
  const [colapsado, setColapsado] = useState(leerColapsado)
  const [cajon, setCajon] = useState(false)
  if (!perfil || !esRol(perfil.rol)) return null
  const rol = perfil.rol
  const menu = menuParaRol(rol)

  function alternarColapso() {
    const nuevo = !colapsado
    setColapsado(nuevo)
    try {
      window.localStorage.setItem(CLAVE_COLAPSADO, nuevo ? '1' : '0')
    } catch {
      // Sin almacenamiento: el estado vale solo para esta sesión.
    }
  }

  // Primero se navega a la pantalla de bloqueo y luego se cierra la sesión, para que
  // la ruta protegida no redirija a /login en medio. `bloqueando` evita que la pantalla
  // de bloqueo devuelva a Inicio mientras la sesión todavía existe.
  const bloquear = () => {
    void navegar('/bloqueo', { replace: true, state: { bloqueando: true } })
    void bloquearSesion()
  }
  const salir = () => void cerrarSesion()
  const marca = (
    <span className="flex items-center gap-2 font-semibold">
      <span aria-hidden className="size-3 shrink-0 rounded-full bg-marca" />
      <span className={cn('truncate', colapsado && 'md:sr-only')}>Ecoimagen Rocafuerte</span>
    </span>
  )

  return (
    <div className="min-h-screen bg-background md:flex">
      <aside
        className={cn(
          'sticky top-0 hidden h-screen shrink-0 flex-col border-r bg-surface transition-[width] duration-150 ease-[var(--easing)] md:flex',
          colapsado ? 'w-16' : 'w-60',
        )}
      >
        <div
          className={cn('flex h-14 items-center border-b px-4', colapsado && 'justify-center px-0')}
        >
          {colapsado ? (
            <span
              aria-hidden
              className="size-3 rounded-full bg-marca"
              title="Ecoimagen Rocafuerte"
            />
          ) : (
            marca
          )}
        </div>
        <div className="min-h-0 flex-1">
          <MenuLateral
            menu={menu}
            nombre={perfil.nombre}
            rol={rol}
            colapsado={colapsado}
            alCerrarSesion={salir}
          />
        </div>
      </aside>

      <DialogPrimitive.Root open={cajon} onOpenChange={setCajon}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/50 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:duration-150 md:hidden" />
          <DialogPrimitive.Content
            aria-describedby={undefined}
            className="fixed inset-y-0 left-0 z-50 w-64 max-w-[85vw] border-r bg-surface shadow-lg data-[state=closed]:animate-out data-[state=closed]:slide-out-to-left data-[state=open]:animate-in data-[state=open]:slide-in-from-left data-[state=open]:duration-150 md:hidden"
          >
            <DialogPrimitive.Title className="flex h-14 items-center border-b px-4">
              {marca}
            </DialogPrimitive.Title>
            <div className="h-[calc(100%-3.5rem)]">
              <MenuLateral
                menu={menu}
                nombre={perfil.nombre}
                rol={rol}
                alNavegar={() => setCajon(false)}
                alCerrarSesion={salir}
              />
            </div>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>

      <div className="flex min-w-0 flex-1 flex-col">
        <AvisoSinConexion />
        <header className="sticky top-0 z-30 border-t-2 border-t-marca border-b bg-surface">
          <div className="flex h-14 items-center gap-2 px-3">
            <Button
              variant="fantasma"
              size="icon"
              className="md:hidden"
              onClick={() => setCajon(true)}
              aria-label="Abrir menú"
            >
              <Menu aria-hidden />
            </Button>
            <Button
              variant="fantasma"
              size="icon"
              className="hidden md:inline-flex"
              onClick={alternarColapso}
              aria-label={colapsado ? 'Expandir menú' : 'Contraer menú'}
              aria-expanded={!colapsado}
            >
              {colapsado ? <PanelLeftOpen aria-hidden /> : <PanelLeftClose aria-hidden />}
            </Button>
            <BuscadorGlobal rol={rol} />
            <div className="ml-auto flex items-center gap-1">
              <Button variant="fantasma" size="sm" asChild>
                <Link to="/cuenta" aria-label="Mi cuenta" title="Mi cuenta">
                  <UserRound aria-hidden />
                  <span className="hidden lg:inline">Mi cuenta</span>
                </Link>
              </Button>
              <Button
                variant="fantasma"
                size="sm"
                onClick={bloquear}
                aria-label="Bloquear / Cambiar usuario"
                title="Bloquear / Cambiar usuario"
              >
                <Lock aria-hidden />
                <span className="hidden lg:inline">Cambiar usuario</span>
              </Button>
              <AtajosGlobales conTurnos={rol !== 'tecnico'} />
              <ConmutadorTema />
            </div>
          </div>
        </header>
        <main className="min-w-0 flex-1 p-4">
          <div
            key={ubicacion.pathname}
            className="animate-in fade-in-0 duration-150 motion-reduce:animate-none"
          >
            <Outlet />
          </div>
        </main>
      </div>
      <AvisoAlertas />
    </div>
  )
}
