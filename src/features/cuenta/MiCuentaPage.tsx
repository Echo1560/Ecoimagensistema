import { useEffect, useState } from 'react'
import { Aviso, AvisoReintentar } from '@/components/ui/aviso'
import { CabeceraPagina } from '@/components/ui/cabecera-pagina'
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
  const [errorCarga, setErrorCarga] = useState('')
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0)
  const [guardando, setGuardando] = useState(false)
  // El resumen diario es solo del administrador y el dueño: para los demás roles ni se pide.
  const recibeResumen = perfil?.rol === 'admin' || perfil?.rol === 'dueno'

  useEffect(() => {
    if (!recibeResumen) return
    let vigente = true
    cargarMiResumenDiario().then(
      (x) => {
        if (!vigente) return
        setR(x)
        setErrorCarga('')
      },
      (e: unknown) => vigente && setErrorCarga(mensajeDeError(e)),
    )
    return () => {
      vigente = false
    }
  }, [version, recibeResumen])

  async function cambiar(activo: boolean) {
    setGuardando(true)
    setError('')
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
    <section className="flex max-w-160 flex-col gap-6">
      <CabeceraPagina
        titulo="Mi cuenta"
        ayuda={`${perfil.nombre} · ${esRol(perfil.rol) ? ETIQUETA_ROL[perfil.rol] : perfil.rol}`}
      />
      {recibeResumen && (
        <Card>
          <CardHeader>
            <CardTitle>Resumen diario por correo</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 text-sm">
            {errorCarga && (
              <AvisoReintentar alReintentar={() => setVersion((v) => v + 1)}>
                {errorCarga}
              </AvisoReintentar>
            )}
            {error && <Aviso tipo="error">{error}</Aviso>}
            {!r && !errorCarga && (
              <div role="status" className="animate-aparecer-tarde">
                <span className="sr-only">Cargando…</span>
                <Skeleton className="h-6 w-48" />
              </div>
            )}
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
      )}
      <PinCuenta />
    </section>
  )
}
