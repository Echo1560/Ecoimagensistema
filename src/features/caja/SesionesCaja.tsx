import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { BotonExportarExcel } from '@/components/BotonExportarExcel'
import { formatearUSD } from '@/lib/dinero'
import { mensajeDeError } from '@/lib/errores'
import { datosCajaRango, listarSesiones, reabrirCaja, type SesionCaja } from './api'
import { hojasCaja } from './exportar'
import { ReporteSesion } from './ReporteSesion'
import { ArqueoForm } from './ArqueoForm'

const MAX_MOTIVO = 300
const ETIQUETA_ESTADO = { ABIERTA: 'Abierta', CERRADA: 'Cerrada', REABIERTA: 'Reabierta' } as const

interface Props {
  esAdmin: boolean
  /** Sesión de hoy del usuario: su arqueo ya está arriba en la pantalla. */
  sesionActualId: number | null
  /** Se llama al cerrar o reabrir una caja, para recargar la pantalla. */
  onCambio: () => void
}

/**
 * Admin: sesiones de caja recientes, su reporte de cierre y reapertura con motivo.
 * Recepción: solo sus cajas de otros días que quedaron sin cerrar.
 */
export function SesionesCaja({ esAdmin, sesionActualId, onCambio }: Props) {
  const [sesiones, setSesiones] = useState<SesionCaja[] | null>(null)
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('')
  const [viendo, setViendo] = useState<SesionCaja | null>(null)
  const [arqueando, setArqueando] = useState<SesionCaja | null>(null)
  const [reabriendo, setReabriendo] = useState<SesionCaja | null>(null)
  const [motivo, setMotivo] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [desdeExp, setDesdeExp] = useState('')
  const [hastaExp, setHastaExp] = useState('')

  const cargar = useCallback(async () => {
    try {
      setSesiones(await listarSesiones())
    } catch (e) {
      setError(mensajeDeError(e))
    }
  }, [])

  useEffect(() => {
    let vigente = true
    listarSesiones()
      .then((s) => vigente && setSesiones(s))
      .catch((e: unknown) => vigente && setError(mensajeDeError(e)))
    return () => {
      vigente = false
    }
  }, [])

  async function reabrir(ev: FormEvent) {
    ev.preventDefault()
    if (!reabriendo || !motivo.trim()) return
    setEnviando(true)
    setError('')
    try {
      await reabrirCaja(reabriendo.id, motivo)
      setAviso(`Caja de ${reabriendo.cajero ?? 'el cajero'} (${reabriendo.jornada}) reabierta.`)
      setReabriendo(null)
      setMotivo('')
      setViendo(null)
      await cargar()
      onCambio()
    } catch (e) {
      setError(mensajeDeError(e))
    } finally {
      setEnviando(false)
    }
  }

  const visibles = esAdmin
    ? sesiones
    : (sesiones?.filter((x) => x.estado !== 'CERRADA' && x.id !== sesionActualId) ?? null)
  if (!esAdmin && !error && !viendo && !arqueando && !visibles?.length) return null
  const titulo = esAdmin ? 'Sesiones de caja' : 'Cajas de otros días sin cerrar'

  return (
    <section aria-label={titulo} className="space-y-3 rounded border bg-white p-4">
      <h2 className="text-lg font-semibold">{titulo}</h2>
      {aviso && (
        <p role="status" className="rounded bg-green-50 p-3 text-green-800">
          {aviso}
        </p>
      )}
      {error && (
        <p role="alert" className="rounded bg-red-50 p-3 text-red-800">
          {error}
        </p>
      )}
      {esAdmin && (
        <fieldset className="flex flex-wrap items-end gap-3 rounded border p-3">
          <legend className="px-1 text-sm font-medium">Exportar sesiones y movimientos</legend>
          <label className="space-y-1 text-sm">
            Desde
            <input
              type="date"
              value={desdeExp}
              onChange={(e) => setDesdeExp(e.target.value)}
              className="block rounded border px-2 py-1"
            />
          </label>
          <label className="space-y-1 text-sm">
            Hasta
            <input
              type="date"
              value={hastaExp}
              onChange={(e) => setHastaExp(e.target.value)}
              className="block rounded border px-2 py-1"
            />
          </label>
          <BotonExportarExcel
            reporte="CAJA"
            archivo="caja"
            desde={desdeExp}
            hasta={hastaExp}
            disabled={!desdeExp || !hastaExp || desdeExp > hastaExp}
            obtenerHojas={async () =>
              hojasCaja(await datosCajaRango(desdeExp, hastaExp), [
                'Ecoimagen Rocafuerte — Caja',
                `Jornadas del ${desdeExp} al ${hastaExp}`,
              ])
            }
          />
        </fieldset>
      )}

      {!visibles ? (
        <p>Cargando sesiones…</p>
      ) : visibles.length === 0 ? (
        <p>Todavía no hay sesiones de caja.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-slate-600">
                <th className="py-1">Jornada</th>
                <th className="py-1">Cajero</th>
                <th className="py-1">Estado</th>
                <th className="py-1 text-right">Fondo</th>
                <th className="py-1">
                  <span className="sr-only">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {visibles.map((s) => (
                <tr key={s.id} className="border-t">
                  <td className="py-1">{s.jornada}</td>
                  <td className="py-1">{s.cajero ?? '—'}</td>
                  <td className="py-1">{ETIQUETA_ESTADO[s.estado]}</td>
                  <td className="py-1 text-right tabular-nums">{formatearUSD(s.fondo_inicial)}</td>
                  <td className="space-x-2 py-1 text-right">
                    {s.estado !== 'CERRADA' && s.id !== sesionActualId && (
                      <button
                        type="button"
                        onClick={() => {
                          setArqueando(s)
                          setViendo(null)
                          setAviso('')
                        }}
                        className="rounded border px-2 py-1 hover:bg-slate-100"
                      >
                        Hacer arqueo
                      </button>
                    )}
                    {s.estado === 'CERRADA' && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setViendo(s)
                            setArqueando(null)
                          }}
                          className="rounded border px-2 py-1 hover:bg-slate-100"
                        >
                          Ver reporte
                        </button>
                        {esAdmin && (
                          <button
                            type="button"
                            onClick={() => {
                              setReabriendo(s)
                              setMotivo('')
                              setAviso('')
                            }}
                            className="rounded border px-2 py-1 hover:bg-slate-100"
                          >
                            Reabrir
                          </button>
                        )}
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {viendo && (
        <div className="space-y-2 border-t pt-3">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold">
              Reporte de {viendo.cajero ?? 'cajero'} · {viendo.jornada}
            </h3>
            <button
              type="button"
              onClick={() => setViendo(null)}
              className="rounded border px-2 py-1"
            >
              Ocultar
            </button>
          </div>
          <ReporteSesion key={viendo.id} sesionId={viendo.id} />
        </div>
      )}

      {arqueando && (
        <div className="space-y-2 border-t pt-3">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold">
              Arqueo de {arqueando.cajero ?? 'cajero'} · {arqueando.jornada}
            </h3>
            <button
              type="button"
              onClick={() => setArqueando(null)}
              className="rounded border px-2 py-1"
            >
              Cancelar arqueo
            </button>
          </div>
          <ArqueoForm
            key={arqueando.id}
            sesionId={arqueando.id}
            onCerrada={() => {
              setViendo(arqueando)
              setArqueando(null)
              void cargar()
              onCambio()
            }}
          />
        </div>
      )}

      {reabriendo && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="titulo-reabrir"
          className="fixed inset-0 z-10 flex items-center justify-center bg-black/40 p-4"
        >
          <form
            onSubmit={(ev) => void reabrir(ev)}
            className="w-full max-w-md space-y-3 rounded bg-white p-4 shadow-lg"
          >
            <h2 id="titulo-reabrir" className="text-lg font-semibold">
              Reabrir caja
            </h2>
            <p className="text-sm">
              Caja de {reabriendo.cajero ?? 'el cajero'} del {reabriendo.jornada}. Queda registrado
              quién la reabrió y por qué.
            </p>
            <div>
              <label htmlFor="motivo-reapertura" className="block text-sm font-medium">
                Motivo de la reapertura
              </label>
              <textarea
                id="motivo-reapertura"
                required
                value={motivo}
                maxLength={MAX_MOTIVO}
                onChange={(ev) => setMotivo(ev.target.value)}
                rows={3}
                className="w-full rounded border px-3 py-2"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={enviando}
                onClick={() => setReabriendo(null)}
                className="rounded border px-4 py-2 hover:bg-slate-100"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={enviando || !motivo.trim()}
                className="rounded bg-slate-900 px-4 py-2 font-medium text-white disabled:opacity-50"
              >
                {enviando ? 'Reabriendo…' : 'Reabrir caja'}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  )
}
