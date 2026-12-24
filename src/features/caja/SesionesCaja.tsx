import { useCallback, useEffect, useState } from 'react'
import { BotonExportarExcel } from '@/components/BotonExportarExcel'
import { formatearUSD } from '@/lib/dinero'
import { mensajeDeError } from '@/lib/errores'
import { formatearFecha } from '@/lib/fechas'
import { useFiltroUrl } from '@/lib/useFiltroUrl'
import { contar } from '@/lib/utils'
import { datosCajaRango, listarSesiones, reabrirCaja, type SesionCaja } from './api'
import { hojasCaja } from './exportar'
import { ReporteSesion } from './ReporteSesion'
import { ArqueoForm } from './ArqueoForm'
import { Aviso } from '@/components/ui/aviso'
import { BarraFiltros } from '@/components/ui/barra-filtros'
import { Button } from '@/components/ui/button'
import { Campo } from '@/components/ui/campo'
import { DialogoConfirmar } from '@/components/ui/dialogo-confirmar'
import { EmptyState } from '@/components/ui/empty-state'
import { EstadoCarga } from '@/components/ui/estado-carga'
import { Input } from '@/components/ui/input'
import { SelectNativo } from '@/components/ui/select-nativo'
import { Tabla } from '@/components/ui/tabla'
import { Textarea } from '@/components/ui/textarea'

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
  const [filtro, setFiltro] = useFiltroUrl('sesiones', ['abiertas'])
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

  async function reabrir(sesion: SesionCaja) {
    await reabrirCaja(sesion.id, motivo)
    setError('')
    setAviso(
      `Caja de ${sesion.cajero ?? 'el cajero'} (${formatearFecha(sesion.jornada)}) reabierta.`,
    )
    setViendo(null)
    await cargar()
    onCambio()
  }

  const visibles = esAdmin
    ? (sesiones?.filter((x) => !filtro || x.estado !== 'CERRADA') ?? null)
    : (sesiones?.filter((x) => x.estado !== 'CERRADA' && x.id !== sesionActualId) ?? null)
  if (!esAdmin && !error && !viendo && !arqueando && !visibles?.length) return null
  const titulo = esAdmin ? 'Sesiones de caja' : 'Cajas de otros días sin cerrar'

  return (
    <section aria-label={titulo} className="space-y-3 rounded-lg border bg-surface p-4">
      <h2 className="text-lg font-semibold">{titulo}</h2>
      {aviso && <Aviso tipo="exito">{aviso}</Aviso>}
      {error && <Aviso tipo="error">{error}</Aviso>}
      {esAdmin && (
        <fieldset className="flex flex-wrap items-end gap-3 rounded-lg border p-3">
          <legend className="px-1 text-sm font-medium">Exportar sesiones y movimientos</legend>
          <Campo etiqueta="Desde">
            {(c) => (
              <Input
                {...c}
                type="date"
                value={desdeExp}
                onChange={(e) => setDesdeExp(e.target.value)}
                className="w-auto"
              />
            )}
          </Campo>
          <Campo etiqueta="Hasta">
            {(c) => (
              <Input
                {...c}
                type="date"
                value={hastaExp}
                onChange={(e) => setHastaExp(e.target.value)}
                className="w-auto"
              />
            )}
          </Campo>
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

      {esAdmin && (
        <BarraFiltros
          etiqueta="Filtrar sesiones de caja"
          activos={filtro !== ''}
          alLimpiar={() => setFiltro('')}
          resultados={visibles ? contar(visibles.length, 'sesión', 'sesiones') : undefined}
        >
          <Campo etiqueta="Estado">
            {(c) => (
              <SelectNativo
                {...c}
                className="w-auto"
                value={filtro}
                onChange={(e) => setFiltro(e.target.value)}
              >
                <option value="">Todas</option>
                <option value="abiertas">Sin cerrar</option>
              </SelectNativo>
            )}
          </Campo>
        </BarraFiltros>
      )}

      {!visibles ? (
        !error && <EstadoCarga filas={2} etiqueta="Cargando sesiones…" />
      ) : (
        <Tabla
          titulo={titulo}
          tarjetas
          filas={visibles}
          claveFila={(s) => s.id}
          columnas={[
            {
              clave: 'jornada',
              titulo: 'Jornada',
              className: 'whitespace-nowrap tabular-nums',
              celda: (s) => formatearFecha(s.jornada),
            },
            { clave: 'cajero', titulo: 'Cajero', celda: (s) => s.cajero ?? '—' },
            { clave: 'estado', titulo: 'Estado', celda: (s) => ETIQUETA_ESTADO[s.estado] },
            {
              clave: 'fondo',
              titulo: 'Fondo',
              numerica: true,
              celda: (s) => formatearUSD(s.fondo_inicial),
            },
          ]}
          acciones={(s) => (
            <>
              {s.estado !== 'CERRADA' && s.id !== sesionActualId && (
                <Button
                  variant="contorno"
                  size="sm"
                  onClick={() => {
                    setArqueando(s)
                    setViendo(null)
                    setAviso('')
                  }}
                >
                  Hacer arqueo
                </Button>
              )}
              {s.estado === 'CERRADA' && (
                <Button
                  variant="contorno"
                  size="sm"
                  onClick={() => {
                    setViendo(s)
                    setArqueando(null)
                  }}
                >
                  Ver reporte
                </Button>
              )}
              {s.estado === 'CERRADA' && esAdmin && (
                <Button
                  variant="contorno"
                  size="sm"
                  onClick={() => {
                    setReabriendo(s)
                    setMotivo('')
                    setAviso('')
                  }}
                >
                  Reabrir
                </Button>
              )}
            </>
          )}
          vacio={
            filtro ? (
              <EmptyState
                titulo="No hay cajas sin cerrar."
                descripcion="Pulse «Limpiar» para ver todas las sesiones."
              />
            ) : (
              <EmptyState
                titulo="Todavía no hay sesiones de caja."
                descripcion="Cuando se abra una caja, aparecerá aquí."
              />
            )
          }
        />
      )}

      {viendo && (
        <div className="space-y-2 border-t pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold">
              Reporte de {viendo.cajero ?? 'cajero'} · {formatearFecha(viendo.jornada)}
            </h3>
            <Button variant="contorno" size="sm" type="button" onClick={() => setViendo(null)}>
              Ocultar
            </Button>
          </div>
          <ReporteSesion key={viendo.id} sesionId={viendo.id} />
        </div>
      )}

      {arqueando && (
        <div className="space-y-2 border-t pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold">
              Arqueo de {arqueando.cajero ?? 'cajero'} · {formatearFecha(arqueando.jornada)}
            </h3>
            <Button variant="contorno" size="sm" type="button" onClick={() => setArqueando(null)}>
              Cancelar arqueo
            </Button>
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

      <DialogoConfirmar
        abierto={reabriendo !== null}
        alCambiar={(abierto) => !abierto && setReabriendo(null)}
        titulo="¿Reabrir la caja?"
        descripcion={
          reabriendo && (
            <>
              Caja de {reabriendo.cajero ?? 'el cajero'} del {formatearFecha(reabriendo.jornada)}.
              Queda registrado quién la reabrió y por qué.
            </>
          )
        }
        confirmar="Sí, reabrir caja"
        tono="principal"
        deshabilitado={!motivo.trim()}
        alConfirmar={() => (reabriendo ? reabrir(reabriendo) : undefined)}
      >
        <Campo etiqueta="Motivo de la reapertura">
          {(c) => (
            <Textarea
              {...c}
              required
              value={motivo}
              maxLength={MAX_MOTIVO}
              onChange={(ev) => setMotivo(ev.target.value)}
              rows={3}
            />
          )}
        </Campo>
      </DialogoConfirmar>
    </section>
  )
}
