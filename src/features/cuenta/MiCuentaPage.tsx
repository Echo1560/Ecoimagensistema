import { useEffect, useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/features/auth/auth-context'
import { PinCuenta } from '@/features/auth/PinCuenta'
import { esRol, ETIQUETA_ROL } from '@/features/auth/permisos'
import {
  cargarMiResumenDiario,
  suscribirResumenDiario,
  type MiResumenDiario,
} from '@/features/inicio/resumenDiario'
import { mensajeDeError } from '@/lib/errores'

/** «Mi cuenta» (TITA-250): datos del usuario y el interruptor del resumen diario por correo. */
export function MiCuentaPage() {
  const { perfil } = useAuth()
  const [r, setR] = useState<MiResumenDiario | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)

  useEffect(() => {
    let vigente = true
    cargarMiResumenDiario().then(
      (x) => vigente && setR(x),
      (e: unknown) => vigente && setError(mensajeDeError(e)),
    )
    return () => {
      vigente = false
    }
  }, [])

  async function cambiar(activo: boolean) {
    setGuardando(true)
    setError(null)
    try {
      setR(await suscribirResumenDiario(activo))
    } catch (e) {
      setError(mensajeDeError(e))
    } finally {
      setGuardando(false)
    }
  }

  if (!perfil) return null
  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <header>
        <h1 className="text-2xl font-semibold">Mi cuenta</h1>
        <p className="text-sm text-muted-foreground">
          {perfil.nombre} · {esRol(perfil.rol) ? ETIQUETA_ROL[perfil.rol] : perfil.rol}
        </p>
      </header>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Resumen diario por correo</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          {error && (
            <p
              role="alert"
              className="rounded-md border border-error-fg/40 bg-error p-3 text-error-fg"
            >
              {error}
            </p>
          )}
          {!r && !error && <Skeleton data-testid="esqueleto" className="h-6 w-48" />}
          {r && (
            <>
              <label className="flex min-h-10 items-center gap-3 font-medium">
                <input
                  type="checkbox"
                  role="switch"
                  className="size-5 accent-primary"
                  checked={r.suscrito}
                  disabled={guardando}
                  onChange={(e) => void cambiar(e.target.checked)}
                />
                Recibir el resumen diario por correo
              </label>
              <p className="text-muted-foreground">
                Ingresos, egresos, utilidad, estudios y alertas de la jornada
                {r.hora ? `, al cerrar la última caja o a las ${r.hora} como respaldo` : ''}.{' '}
                {r.correo ? `Se envía a ${r.correo}.` : 'Su cuenta no tiene correo.'} Sin internet
                queda en cola y sale cuando vuelva la conexión.
              </p>
            </>
          )}
        </CardContent>
      </Card>
      <PinCuenta />
    </div>
  )
}
