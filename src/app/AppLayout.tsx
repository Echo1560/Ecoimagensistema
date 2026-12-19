import { NavLink, Outlet } from 'react-router-dom'
import { useAuth } from '@/features/auth/auth-context'
import { AvisoAlertas } from '@/features/inventario/AvisoAlertas'
import { ConmutadorTema } from '@/theme/ConmutadorTema'
import { ETIQUETA_ROL, esRol, menuParaRol } from '@/features/auth/permisos'

export function AppLayout() {
  const { perfil, cerrarSesion } = useAuth()
  if (!perfil || !esRol(perfil.rol)) return null
  const menu = menuParaRol(perfil.rol)

  return (
    <div className="min-h-screen bg-background">
      <header className="flex flex-wrap items-center gap-4 border-b bg-surface px-4 py-2">
        <span className="font-semibold">Ecoimagen Rocafuerte</span>
        <nav aria-label="Principal" className="flex gap-1">
          {menu.map((item) => (
            <NavLink
              key={item.ruta}
              to={item.ruta}
              end={item.ruta === '/'}
              className={({ isActive }) =>
                `rounded px-3 py-1.5 text-sm ${isActive ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'}`
              }
            >
              {item.etiqueta}
            </NavLink>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-3 text-sm">
          <ConmutadorTema />
          <span>
            {perfil.nombre} · {ETIQUETA_ROL[perfil.rol]}
          </span>
          <button
            type="button"
            onClick={() => void cerrarSesion()}
            className="rounded border px-3 py-1.5 font-medium hover:bg-muted"
          >
            Cerrar sesión
          </button>
        </div>
      </header>
      <main className="p-4">
        <Outlet />
      </main>
      <AvisoAlertas />
    </div>
  )
}
