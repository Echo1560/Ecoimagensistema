import { buttonVariants } from '@/components/ui/button'
import { BadgeEstudio } from '@/components/ui/badge-estado'
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { campoBase, Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/features/auth/auth-context'
import { hoyEcuador } from '@/features/pacientes/valores'
import { mensajeDeError } from '@/lib/errores'
import { llamarTurno, turnoIdDe } from '@/features/turnos/api'
import { cambiarEstado, listarBandeja, type EstudioBandeja } from './api'
import { accionesDe, agruparBandeja } from './bandeja'

const AREAS = [
  { codigo: '', nombre: 'Todas las áreas' },
  { codigo: 'LAB', nombre: 'Laboratorio' },
  { codigo: 'ECO', nombre: 'Ecografía' },
  { codigo: 'RX', nombre: 'Radiología Ósea' },
  { codigo: 'DEN', nombre: 'Radiología Dental' },
]

function Tarjeta({
  e,
  ocupado,
  onAccion,
  onLlamar,
}: {
  e: EstudioBandeja
  ocupado: boolean
  onAccion: (e: EstudioBandeja, destino: ReturnType<typeof accionesDe>[number]['destino']) => void
  onLlamar?: (e: EstudioBandeja) => void
}) {
  const sinPago = e.estado === 'PENDIENTE' && e.estado_pago !== 'PAGADO'
  const hora = new Date(e.fecha_compromiso).toLocaleString('es-EC', {
    timeZone: 'America/Guayaquil',
    dateStyle: 'short',
    timeStyle: 'short',
  })
  return (
    <li
      className={`rounded-lg border p-3 shadow-xs transition-colors ${e.atrasado ? 'border-destructive bg-error' : 'bg-card'}`}
      data-atrasado={e.atrasado ? 'true' : 'false'}
    >
      <p className="font-medium">
        {e.turno ?? 'Sin turno'} · {e.servicio}
      </p>
      <p className="text-sm">
        {e.paciente_apellidos} {e.paciente_nombres}
      </p>
      <p className="text-xs text-muted-foreground">
        Orden {e.orden_codigo} · Entrega: {hora}
        {e.atrasado && <strong className="ml-1 text-error-fg">Atrasado</strong>}
      </p>
      {e.atrasado && (
        <p className="text-xs">
          Estado: <BadgeEstudio estado={e.estado ?? ''} />
        </p>
      )}
      {e.estado_pago !== 'PAGADO' && (
        <p className="text-xs font-medium text-estado-validar-fg">
          Pago pendiente en Recepción{sinPago ? ': no se puede iniciar hasta que se pague.' : ''}
        </p>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        {onLlamar && e.turno && (
          <Button
            variant="principal"
            size="sm"
            disabled={ocupado}
            aria-label={`Llamar turno ${e.turno}`}
            onClick={() => onLlamar(e)}
          >
            Llamar
          </Button>
        )}
        <Link
          to={`/pacientes/${e.paciente_id}/historial`}
          state={{ origen: '/bandeja' }}
          aria-label={`Historial del paciente ${e.paciente_apellidos} ${e.paciente_nombres}`}
          className={buttonVariants({ variant: 'contorno', size: 'sm' })}
        >
          Historial del paciente
        </Link>
        {e.area === 'LAB' && ['EN_PROCESO', 'POR_VALIDAR', 'COMPLETADO'].includes(e.estado) && (
          <Link
            to={`/laboratorio/${e.id}`}
            className={buttonVariants({ variant: 'principal', size: 'sm' })}
          >
            {e.estado === 'EN_PROCESO'
              ? 'Ingresar resultados'
              : e.estado === 'POR_VALIDAR'
                ? 'Revisar y validar'
                : 'Ver informe'}
          </Link>
        )}
        {e.area !== 'LAB' && ['EN_PROCESO', 'POR_VALIDAR', 'COMPLETADO'].includes(e.estado) && (
          <Link
            to={`/informe/${e.id}`}
            className={buttonVariants({
              variant: e.estado === 'EN_PROCESO' ? 'principal' : 'contorno',
              size: 'sm',
            })}
          >
            {e.estado === 'EN_PROCESO' ? 'Redactar informe' : 'Ver informe'}
          </Link>
        )}
        {accionesDe(e.estado)
          // Los resultados de laboratorio se envían a validar desde su pantalla (valida los obligatorios).
          .filter((a) => !(e.area === 'LAB' && a.destino === 'POR_VALIDAR'))
          .map((a) =>
            // Las imágenes se envían a validar desde Estudios, donde se suben los archivos.
            a.destino === 'POR_VALIDAR' && e.area !== 'LAB' ? (
              <Link
                key={a.destino + a.etiqueta}
                to="/estudios"
                className={buttonVariants({ variant: 'contorno', size: 'sm' })}
              >
                Cargar archivos
              </Link>
            ) : (
              <Button
                key={a.destino + a.etiqueta}
                variant="contorno"
                size="sm"
                disabled={ocupado || (sinPago && a.destino === 'EN_PROCESO')}
                onClick={() => onAccion(e, a.destino)}
              >
                {a.etiqueta}
              </Button>
            ),
          )}
      </div>
    </li>
  )
}

function Columna({
  titulo,
  items,
  ocupado,
  onAccion,
  onLlamar,
}: {
  titulo: string
  items: EstudioBandeja[]
  ocupado: boolean
  onAccion: (e: EstudioBandeja, destino: ReturnType<typeof accionesDe>[number]['destino']) => void
  onLlamar?: (e: EstudioBandeja) => void
}) {
  return (
    <section aria-label={titulo} className="space-y-2">
      <h2 className="font-semibold">
        {titulo} ({items.length})
      </h2>
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">Sin estudios.</p>
      ) : (
        <ul className="space-y-2">
          {items.map((e) => (
            <Tarjeta key={e.id} e={e} ocupado={ocupado} onAccion={onAccion} onLlamar={onLlamar} />
          ))}
        </ul>
      )}
    </section>
  )
}

/** Bandeja de trabajo por área (M3-03, RF-11). */
export function BandejaPage() {
  const { perfil } = useAuth()
  const esTecnico = perfil?.rol === 'tecnico'
  const [fecha, setFecha] = useState(hoyEcuador())
  const [area, setArea] = useState('')
  const [turno, setTurno] = useState('')
  const [estudios, setEstudios] = useState<EstudioBandeja[] | null>(null)
  const [error, setError] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let vigente = true
    // El servidor trae los atrasados de cualquier día más los de la fecha elegida.
    listarBandeja({ fecha, area: esTecnico ? undefined : area })
      .then((l) => {
        if (!vigente) return
        setEstudios(l)
        setError('')
      })
      .catch((e: unknown) => {
        if (vigente) setError(mensajeDeError(e))
      })
    return () => {
      vigente = false
    }
  }, [fecha, area, esTecnico, version])

  const g = agruparBandeja(estudios ?? [], turno)

  const cambiar = useCallback(
    async (e: EstudioBandeja, destino: Parameters<typeof cambiarEstado>[1]) => {
      setOcupado(true)
      setError('')
      try {
        await cambiarEstado(e.id, destino)
        setVersion((v) => v + 1)
      } catch (err) {
        setError(mensajeDeError(err))
      } finally {
        setOcupado(false)
      }
    },
    [],
  )

  const [aviso, setAviso] = useState('')
  const llamar = useCallback(async (e: EstudioBandeja) => {
    setError('')
    try {
      await llamarTurno(await turnoIdDe(e.orden_id, e.area))
      setAviso(`Turno ${e.turno} llamado.`)
    } catch (err) {
      setError(mensajeDeError(err))
    }
  }, [])

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Bandeja de trabajo</h1>
      <div className="flex flex-wrap gap-3">
        <div>
          <label htmlFor="bandeja-fecha" className="block text-sm font-medium">
            Fecha
          </label>
          <Input
            id="bandeja-fecha"
            type="date"
            value={fecha}
            onChange={(ev) => setFecha(ev.target.value)}
            className="w-auto"
          />
        </div>
        <div>
          <label htmlFor="bandeja-turno" className="block text-sm font-medium">
            Turno
          </label>
          <Input
            id="bandeja-turno"
            value={turno}
            onChange={(ev) => setTurno(ev.target.value)}
            placeholder="Ej. L-003"
            className="w-auto"
          />
        </div>
        {!esTecnico && (
          <div>
            <label htmlFor="bandeja-area" className="block text-sm font-medium">
              Área
            </label>
            <select
              id="bandeja-area"
              value={area}
              onChange={(ev) => setArea(ev.target.value)}
              className={`${campoBase} min-h-10 w-auto`}
            >
              {AREAS.map((a) => (
                <option key={a.codigo} value={a.codigo}>
                  {a.nombre}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
      <p role="status" className="text-sm font-medium empty:hidden">
        {aviso}
      </p>
      {error && (
        <p role="alert" className="rounded-md bg-error p-3 text-error-fg">
          {error}
        </p>
      )}
      {estudios === null && !error ? (
        <div
          role="status"
          aria-label="Cargando bandeja"
          className="grid gap-4 md:grid-cols-2 xl:grid-cols-5"
        >
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-32" />
          ))}
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
          <Columna titulo="Atrasados" items={g.atrasados} ocupado={ocupado} onAccion={cambiar} />
          <Columna
            titulo="Pendientes"
            items={g.pendientes}
            ocupado={ocupado}
            onAccion={cambiar}
            onLlamar={llamar}
          />
          <Columna
            titulo="En proceso"
            items={g.enProceso}
            ocupado={ocupado}
            onAccion={cambiar}
            onLlamar={llamar}
          />
          <Columna titulo="Por validar" items={g.porValidar} ocupado={ocupado} onAccion={cambiar} />
          <Columna
            titulo="Completados"
            items={g.completados}
            ocupado={ocupado}
            onAccion={cambiar}
          />
        </div>
      )}
    </div>
  )
}
