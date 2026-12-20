import { esAdminONegocio } from '@/features/auth/permisos'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '@/features/auth/auth-context'
import { aMonto, comparar, esMontoValido, formatearUSD } from '@/lib/dinero'
import { mensajeDeError } from '@/lib/errores'
import { abrirCaja, cajaActual, type CajaActual } from './api'
import { ArqueoForm } from './ArqueoForm'
import { ReporteSesion } from './ReporteSesion'
import { SesionesCaja } from './SesionesCaja'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'

function AbrirCaja({ onAbierta }: { onAbierta: () => void }) {
  const [fondo, setFondo] = useState('')
  const [error, setError] = useState('')
  const [enviando, setEnviando] = useState(false)

  async function abrir(ev: FormEvent) {
    ev.preventDefault()
    const texto = fondo.trim().replace(',', '.')
    if (!esMontoValido(texto) || comparar(texto, '0') < 0) {
      setError('Escriba un monto de 0 o más, con hasta 2 decimales.')
      return
    }
    setEnviando(true)
    setError('')
    try {
      await abrirCaja(aMonto(texto))
      onAbierta()
    } catch (e) {
      setError(mensajeDeError(e))
    } finally {
      setEnviando(false)
    }
  }

  return (
    <form
      onSubmit={(ev) => void abrir(ev)}
      aria-label="Abrir caja"
      className="mx-auto max-w-sm space-y-3 rounded border bg-surface p-4"
    >
      <h2 className="text-lg font-semibold">Abrir caja</h2>
      <p className="text-sm text-muted-foreground">Todavía no ha abierto su caja de hoy.</p>
      <div>
        <label htmlFor="fondo-inicial" className="block text-sm font-medium">
          Fondo inicial (USD)
        </label>
        <input
          id="fondo-inicial"
          inputMode="decimal"
          autoComplete="off"
          required
          value={fondo}
          onChange={(ev) => setFondo(ev.target.value)}
          className="w-full rounded border px-3 py-2"
        />
      </div>
      {error && (
        <p role="alert" className="rounded bg-error p-3 text-error-fg">
          {error}
        </p>
      )}
      <Button className="w-full" type="submit" disabled={enviando}>
        {enviando ? 'Abriendo…' : 'Abrir caja'}
      </Button>
    </form>
  )
}

/** Caja del día: apertura, arqueo y cierre; con la caja cerrada, solo el reporte (M2-02). */
export function CajaPage() {
  const { perfil } = useAuth()
  // undefined = cargando; null = sin caja hoy.
  const [caja, setCaja] = useState<CajaActual | null | undefined>(undefined)
  const [error, setError] = useState('')
  // Sube al reabrir la caja desde la lista, para volver a montar el arqueo o el reporte.
  const [version, setVersion] = useState(0)

  const cargar = useCallback(async () => {
    try {
      setError('')
      setCaja(await cajaActual())
    } catch (e) {
      setError(mensajeDeError(e))
    }
  }, [])

  useEffect(() => {
    let vigente = true
    cajaActual()
      .then((c) => vigente && setCaja(c))
      .catch((e: unknown) => vigente && setError(mensajeDeError(e)))
    return () => {
      vigente = false
    }
  }, [])

  function recargar() {
    setVersion((v) => v + 1)
    void cargar()
  }

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Caja</h1>
      {error && (
        <p role="alert" className="rounded bg-error p-3 text-error-fg">
          {error}
        </p>
      )}
      {caja === undefined ? (
        !error && (
          <div role="status" className="space-y-2">
            <span className="sr-only">Cargando caja…</span>
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        )
      ) : caja === null ? (
        <AbrirCaja onAbierta={recargar} />
      ) : caja.estado === 'CERRADA' ? (
        <div className="space-y-3">
          <p role="status" className="rounded bg-muted p-3 text-center">
            Su caja de hoy está cerrada. Solo el administrador puede reabrirla.
          </p>
          <ReporteSesion key={`${caja.sesion_id}-${version}`} sesionId={caja.sesion_id} />
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-center text-sm text-muted-foreground">
            Caja {caja.estado === 'REABIERTA' ? 'reabierta' : 'abierta'} · jornada {caja.jornada} ·
            fondo inicial {formatearUSD(caja.fondo_inicial)}
          </p>
          <ArqueoForm
            key={`${caja.sesion_id}-${version}`}
            sesionId={caja.sesion_id}
            onCerrada={recargar}
          />
        </div>
      )}
      {caja !== undefined && (
        <SesionesCaja
          key={version}
          esAdmin={esAdminONegocio(perfil?.rol)}
          sesionActualId={caja?.sesion_id ?? null}
          onCambio={() => void cargar()}
        />
      )}
    </div>
  )
}
