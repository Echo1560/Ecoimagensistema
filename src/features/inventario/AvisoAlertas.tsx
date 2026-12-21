import { esAdminONegocio } from '@/features/auth/permisos'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '@/features/auth/auth-context'
import { cargarAlertas, clavesDeAlertas, contarAlertas } from './alertas'

/** Las alertas vistas se recuerdan por perfil: un Admin no oculta el aviso a otro. */
const claveVistas = (perfilId: string) => `alertas-inventario-vistas:${perfilId}`

function leerVistas(clave: string): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(clave) ?? '[]') as string[])
  } catch {
    return new Set()
  }
}

/** Aviso emergente para el Admin al iniciar sesión si hay alertas de inventario nuevas. */
export function AvisoAlertas() {
  const { perfil } = useAuth()
  const esAdmin = esAdminONegocio(perfil?.rol)
  const perfilId = perfil?.id
  const [total, setTotal] = useState(0)

  useEffect(() => {
    if (!esAdmin || !perfilId) return
    const clave = claveVistas(perfilId)
    let vigente = true
    cargarAlertas(true)
      .then((a) => {
        if (!vigente) return
        const claves = clavesDeAlertas(a)
        const vistas = leerVistas(clave)
        const nuevas = claves.filter((c) => !vistas.has(c))
        // Se recuerdan solo las alertas vigentes: si reaparece una, vuelve a avisar.
        localStorage.setItem(clave, JSON.stringify(claves))
        if (nuevas.length > 0) setTotal(contarAlertas(a))
      })
      .catch(() => {
        // El aviso es complementario: si falla, el panel de alertas muestra el error.
      })
    return () => {
      vigente = false
    }
  }, [esAdmin, perfilId])

  if (!esAdmin || total === 0) return null
  return (
    <div
      role="alertdialog"
      aria-labelledby="aviso-alertas-titulo"
      className="fixed right-4 bottom-4 z-50 max-w-sm space-y-2 rounded-lg border border-estado-validar-fg/40 bg-surface p-4 shadow-lg print:hidden"
    >
      <h2 id="aviso-alertas-titulo" className="font-semibold">
        Alertas de inventario
      </h2>
      <p className="text-sm">
        Hay {total} {total === 1 ? 'alerta' : 'alertas'} de inventario: lotes por vencer, insumos
        bajo el mínimo o faltantes de consumo.
      </p>
      <div className="flex gap-2">
        <Link
          to="/alertas"
          onClick={() => setTotal(0)}
          className="rounded bg-primary px-3 py-1.5 text-sm text-primary-foreground"
        >
          Ver alertas
        </Link>
        <button
          type="button"
          onClick={() => setTotal(0)}
          className="rounded border px-3 py-1.5 text-sm"
        >
          Cerrar
        </button>
      </div>
    </div>
  )
}
