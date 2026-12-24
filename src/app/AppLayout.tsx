import { useRef } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '@/features/auth/auth-context'
import { esRol, menuParaRol, type Perfil, type Rol } from '@/features/auth/permisos'
import { useSalirCon } from '@/lib/salida'
import { AvisoSinConexion } from './AvisoSinConexion'
import { BarraSuperior } from './BarraSuperior'
import { tituloDePagina } from './menuPresentacion'
import { useCambioDePagina } from './useCambioDePagina'

export function AppLayout() {
  const { perfil } = useAuth()
  if (!perfil || !esRol(perfil.rol)) return null
  return <Marco perfil={perfil} rol={perfil.rol} />
}

function Marco({ perfil, rol }: { perfil: Perfil; rol: Rol }) {
  const { cerrarSesion } = useAuth()
  const { pathname } = useLocation()
  const navegar = useNavigate()
  const salirCon = useSalirCon()
  const main = useRef<HTMLElement>(null)
  useCambioDePagina(main, pathname, tituloDePagina(pathname, menuParaRol(rol)))

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <a
        href="#contenido"
        // HashRouter: el ancla no puede cambiar la dirección, solo mueve el foco.
        onClick={(e) => {
          e.preventDefault()
          main.current?.focus()
        }}
        className="sr-only z-notificacion rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground focus:not-sr-only focus:fixed focus:top-2 focus:left-2 print:hidden"
      >
        Saltar al contenido
      </a>
      <AvisoSinConexion />
      <BarraSuperior
        perfil={perfil}
        rol={rol}
        // La pantalla de bloqueo cierra la sesión una vez montada (`bloqueando`): si se cerrara
        // aquí, la ruta protegida redirigiría a /login antes de que termine la navegación.
        alBloquear={() => void navegar('/bloqueo', { replace: true, state: { bloqueando: true } })}
        alCerrarSesion={() => salirCon(() => void cerrarSesion())}
      />
      <main
        ref={main}
        id="contenido"
        tabIndex={-1}
        className="mx-auto w-full max-w-[1536px] min-w-0 flex-1 p-4 outline-none"
      >
        <div key={pathname} className="animate-aparecer">
          <Outlet />
        </div>
      </main>
    </div>
  )
}
