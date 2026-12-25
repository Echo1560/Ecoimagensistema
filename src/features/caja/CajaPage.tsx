import { esAdminONegocio } from '@/features/auth/permisos'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '@/features/auth/auth-context'
import { aMonto, comparar, esMontoValido, formatearUSD } from '@/lib/dinero'
import { mensajeDeError } from '@/lib/errores'
import { formatearFecha } from '@/lib/fechas'
import { abrirCaja, cajaActual, type CajaActual } from './api'
import { ArqueoForm } from './ArqueoForm'
import { ReporteSesion } from './ReporteSesion'
import { SesionesCaja } from './SesionesCaja'
import { Aviso } from '@/components/ui/aviso'
import { Button } from '@/components/ui/button'
import { CabeceraPagina } from '@/components/ui/cabecera-pagina'
import { EstadoCarga } from '@/components/ui/estado-carga'
import { Input } from '@/components/ui/input'

function AbrirCaja({ onAbierta }: { onAbierta: () => void }) {
  const [fondo, setFondo] = useState('')
  const [error, setError] = useState('')
  const [enviando, setEnviando] = useState(false)
  const campo = useRef<HTMLInputElement>(null)

  async function abrir(ev: FormEvent) {
    ev.preventDefault()
    const texto = fondo.trim().replace(',', '.')
    if (!esMontoValido(texto) || comparar(texto, '0') < 0) {
      setError('Escriba un monto de 0 o más, con hasta 2 decimales.')
      campo.current?.focus()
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
      className="max-w-sm space-y-3 rounded-lg border bg-surface p-4"
    >
      <h2 className="text-lg font-semibold">Abrir caja</h2>
      <p className="text-sm text-muted-foreground">Todavía no ha abierto su caja de hoy.</p>
      <div>
        <label htmlFor="fondo-inicial" className="block text-sm font-medium">
          Fondo inicial (USD)
        </label>
        <Input
          ref={campo}
          id="fondo-inicial"
          inputMode="decimal"
          autoComplete="off"
          required
          value={fondo}
          onChange={(ev) => setFondo(ev.target.value)}
        />
      </div>
      {error && <Aviso tipo="error">{error}</Aviso>}
      <Button className="w-full" type="submit" cargando={enviando}>
        Abrir caja
      </Button>
    </form>
  )
}

/** Caja del día: apertura, arqueo y cierre; con la caja cerrada, solo el reporte (M2-02). */
export function CajaPage() {
  const { perfil } = useAuth()
  // Quien llega desde «Cajas abiertas» de Inicio ve primero la lista, no su propia caja.
  const [enlace] = useSearchParams()
  const [listaPrimero] = useState(() => enlace.get('sesiones') === 'abiertas')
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

  const sesiones = caja !== undefined && (
    <SesionesCaja
      key={version}
      esAdmin={esAdminONegocio(perfil?.rol)}
      sesionActualId={caja?.sesion_id ?? null}
      onCambio={() => void cargar()}
    />
  )

  return (
    <div className="space-y-4">
      <CabeceraPagina titulo="Caja" />
      {error && <Aviso tipo="error">{error}</Aviso>}
      {listaPrimero && sesiones}
      {caja === undefined ? (
        !error && <EstadoCarga forma="ficha" etiqueta="Cargando caja…" />
      ) : caja === null ? (
        <AbrirCaja onAbierta={recargar} />
      ) : caja.estado === 'CERRADA' ? (
        <div className="space-y-3">
          <Aviso>Su caja de hoy está cerrada. Solo el administrador puede reabrirla.</Aviso>
          <ReporteSesion key={`${caja.sesion_id}-${version}`} sesionId={caja.sesion_id} />
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Caja {caja.estado === 'REABIERTA' ? 'reabierta' : 'abierta'} · jornada{' '}
            {formatearFecha(caja.jornada)} · fondo inicial {formatearUSD(caja.fondo_inicial)}
          </p>
          <ArqueoForm
            key={`${caja.sesion_id}-${version}`}
            sesionId={caja.sesion_id}
            onCerrada={recargar}
          />
        </div>
      )}
      {!listaPrimero && sesiones}
    </div>
  )
}
