import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from './auth-context'
import { esRol, type Rol } from './permisos'

interface Props {
  /** Si se indica, solo estos roles acceden; los demás vuelven al inicio. */
  roles?: readonly Rol[]
}

export function RutaProtegida({ roles }: Props) {
  const { cargando, perfil } = useAuth()
  const ubicacion = useLocation()

  if (cargando) {
    return (
      <p role="status" className="p-8 text-center text-muted-foreground">
        Cargando…
      </p>
    )
  }
  if (!perfil || !esRol(perfil.rol)) {
    return <Navigate to="/login" replace state={{ desde: ubicacion.pathname }} />
  }
  if (roles && !roles.includes(perfil.rol)) {
    return <Navigate to="/" replace />
  }
  return <Outlet />
}
