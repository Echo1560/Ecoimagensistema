import { useCallback, useEffect, useState, type CSSProperties } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { FileUp, History, PackageCheck, Undo2 } from 'lucide-react'
import { Aviso } from '@/components/ui/aviso'
import { BadgeEstudio } from '@/components/ui/badge-estado'
import { BarraFiltros } from '@/components/ui/barra-filtros'
import { Button, buttonVariants } from '@/components/ui/button'
import { CabeceraPagina } from '@/components/ui/cabecera-pagina'
import { Campo } from '@/components/ui/campo'
import { campoBase, Input } from '@/components/ui/input'
import { MenuAcciones, type AccionMenu } from '@/components/ui/menu-acciones'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/features/auth/auth-context'
import { hoyEcuador } from '@/features/pacientes/valores'
import { mensajeDeError } from '@/lib/errores'
import { formatearFechaHora } from '@/lib/fechas'
import { notificarConPaso } from '@/lib/notificaciones'
import { useFiltroUrl } from '@/lib/useFiltroUrl'
import { cn } from '@/lib/utils'
import { llamarTurno, turnoIdDe } from '@/features/turnos/api'
import { cambiarEstado, listarBandeja, type EstadoDestino, type EstudioBandeja } from './api'
import { accionesDe, agruparBandeja, pasoDe } from './bandeja'

const AREAS = [
  { codigo: '', nombre: 'Todas las áreas' },
  { codigo: 'LAB', nombre: 'Laboratorio' },
  { codigo: 'ECO', nombre: 'Ecografía' },
  { codigo: 'RX', nombre: 'Radiología Ósea' },
  { codigo: 'DEN', nombre: 'Radiología Dental' },
]

/** Columnas de la bandeja; el código es el valor de `?estado=` en la dirección. */
const COLUMNAS = [
  { codigo: 'ATRASADO', titulo: 'Atrasados', grupo: 'atrasados', conLlamar: false },
  { codigo: 'PENDIENTE', titulo: 'Pendientes', grupo: 'pendientes', conLlamar: true },
  { codigo: 'EN_PROCESO', titulo: 'En proceso', grupo: 'enProceso', conLlamar: true },
  { codigo: 'POR_VALIDAR', titulo: 'Por validar', grupo: 'porValidar', conLlamar: false },
  { codigo: 'COMPLETADO', titulo: 'Completados', grupo: 'completados', conLlamar: false },
] as const
const CODIGOS = COLUMNAS.map((c) => c.codigo)

interface PropsAcciones {
  ocupado: boolean
  onAccion: (e: EstudioBandeja, destino: EstadoDestino) => void
  onLlamar?: (e: EstudioBandeja) => void
}

const ICONO_DESTINO = {
  EN_PROCESO: <Undo2 />,
  POR_VALIDAR: <FileUp />,
  ENTREGADO: <PackageCheck />,
}

function Tarjeta({ e, ocupado, onAccion, onLlamar }: PropsAcciones & { e: EstudioBandeja }) {
  const navegar = useNavigate()
  const sinPago = e.estado === 'PENDIENTE' && e.estado_pago !== 'PAGADO'
  const paciente = `${e.paciente_apellidos} ${e.paciente_nombres}`
  const paso = pasoDe(e)

  const secundarias: AccionMenu[] = [
    {
      etiqueta: 'Historial del paciente',
      icono: <History />,
      alElegir: () =>
        void navegar(`/pacientes/${e.paciente_id}/historial`, {
          state: { origen: '/bandeja', paciente: { nombre: paciente } },
        }),
    },
  ]
  for (const a of accionesDe(e.estado)) {
    if (e.estado === 'PENDIENTE') continue // «Iniciar» es la acción principal.
    if (a.destino !== 'POR_VALIDAR') {
      secundarias.push({
        etiqueta: a.etiqueta,
        icono: ICONO_DESTINO[a.destino],
        deshabilitada: ocupado,
        alElegir: () => onAccion(e, a.destino),
      })
    } else if (e.area !== 'LAB') {
      // Las imágenes se envían a validar desde Estudios, donde se suben los archivos; los
      // resultados de laboratorio, desde su pantalla (valida los obligatorios).
      secundarias.push({
        etiqueta: 'Cargar archivos',
        icono: ICONO_DESTINO.POR_VALIDAR,
        alElegir: () => void navegar('/estudios'),
      })
    }
  }

  return (
    <li
      className={cn(
        'rounded-lg border p-3 shadow-xs transition-colors duration-rapido ease-estandar',
        e.atrasado ? 'border-destructive bg-error' : 'bg-card',
      )}
      data-atrasado={e.atrasado ? 'true' : 'false'}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 font-medium break-words">
          <span className="whitespace-nowrap tabular-nums">{e.turno ?? 'Sin turno'}</span> ·{' '}
          {e.servicio}
        </p>
        <MenuAcciones
          registro={`${e.turno ?? e.orden_codigo}, ${e.servicio}`}
          acciones={secundarias}
          className="-mt-2 -mr-2"
        />
      </div>
      <p className="text-sm break-words">{paciente}</p>
      <p className="mt-1 flex flex-wrap gap-x-2 text-xs text-muted-foreground tabular-nums">
        <span className="whitespace-nowrap">Orden {e.orden_codigo}</span>
        <span className="whitespace-nowrap">Entrega: {formatearFechaHora(e.fecha_compromiso)}</span>
        {e.atrasado && <strong className="text-error-fg">Atrasado</strong>}
      </p>
      {e.atrasado && (
        <p className="mt-1 text-xs">
          Estado: <BadgeEstudio estado={e.estado ?? ''} />
        </p>
      )}
      {e.estado_pago !== 'PAGADO' && (
        <p className="mt-1 text-xs font-medium text-estado-validar-fg">
          Pago pendiente en Recepción{sinPago ? ': no se puede iniciar hasta que se pague.' : ''}
        </p>
      )}
      <div className="mt-2 flex gap-2">
        {e.estado === 'PENDIENTE' && (
          <Button
            size="sm"
            className="min-w-0 flex-1 px-2"
            disabled={ocupado || sinPago}
            onClick={() => onAccion(e, 'EN_PROCESO')}
          >
            Iniciar
          </Button>
        )}
        {paso && (
          <Link
            to={paso.ruta}
            className={cn(
              buttonVariants({ variant: paso.principal ? 'principal' : 'contorno', size: 'sm' }),
              'min-w-0 flex-1 px-2',
            )}
          >
            {paso.etiqueta}
          </Link>
        )}
        {onLlamar && e.turno && (
          <Button
            variant="contorno"
            size="sm"
            className="px-2.5"
            disabled={ocupado}
            aria-label={`Llamar turno ${e.turno}`}
            onClick={() => onLlamar(e)}
          >
            Llamar
          </Button>
        )}
      </div>
    </li>
  )
}

function Columna({
  titulo,
  items,
  sola,
  ...acciones
}: PropsAcciones & { titulo: string; items: EstudioBandeja[]; sola: boolean }) {
  return (
    <section aria-label={titulo} className="min-w-0 space-y-2">
      <h2 className="font-semibold">
        {titulo} <span className="tabular-nums">({items.length})</span>
      </h2>
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">Sin estudios.</p>
      ) : (
        <ul className={sola ? 'grid items-start gap-2 md:grid-cols-2 xl:grid-cols-3' : 'space-y-2'}>
          {items.map((e) => (
            <Tarjeta key={e.id} e={e} {...acciones} />
          ))}
        </ul>
      )}
    </section>
  )
}

/** Bandeja de trabajo por área (M3-03, RF-11). */
export function BandejaPage() {
  const { perfil } = useAuth()
  const navegar = useNavigate()
  const esTecnico = perfil?.rol === 'tecnico'
  const [fecha, setFecha] = useState(hoyEcuador())
  const [area, setArea] = useState('')
  const [turno, setTurno] = useState('')
  const [estado, setEstado] = useFiltroUrl('estado', CODIGOS)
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
  const columnas = COLUMNAS.filter((c) => !estado || c.codigo === estado).map((c) => ({
    ...c,
    items: g[c.grupo],
  }))
  const total = columnas.reduce((n, c) => n + c.items.length, 0)
  // Las columnas vacías se estrechan y dejan el sitio a las que tienen trabajo.
  const anchos = columnas
    .map((c) => (total > 0 && c.items.length === 0 ? '8.5rem' : 'minmax(0,1fr)'))
    .join(' ')

  const cambiar = useCallback(
    async (e: EstudioBandeja, destino: EstadoDestino) => {
      setOcupado(true)
      setError('')
      try {
        await cambiarEstado(e.id, destino)
        const paso = e.estado === 'PENDIENTE' ? pasoDe({ ...e, estado: destino }) : null
        if (paso) {
          notificarConPaso(
            `${e.servicio} en proceso.`,
            paso.etiqueta,
            () => void navegar(paso.ruta),
          )
        }
        setVersion((v) => v + 1)
      } catch (err) {
        setError(mensajeDeError(err))
      } finally {
        setOcupado(false)
      }
    },
    [navegar],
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
      <CabeceraPagina titulo="Bandeja de trabajo" />
      <BarraFiltros
        busqueda={{
          etiqueta: 'Turno',
          valor: turno,
          alCambiar: setTurno,
          placeholder: 'Ej. L-003',
        }}
        activos={turno !== '' || area !== '' || estado !== '' || fecha !== hoyEcuador()}
        alLimpiar={() => {
          setTurno('')
          setArea('')
          setEstado('')
          setFecha(hoyEcuador())
        }}
        resultados={
          estudios === null ? undefined : `${total} ${total === 1 ? 'estudio' : 'estudios'}`
        }
      >
        <Campo etiqueta="Fecha">
          {(c) => (
            <Input
              {...c}
              type="date"
              value={fecha}
              onChange={(ev) => setFecha(ev.target.value)}
              className="w-auto"
            />
          )}
        </Campo>
        {!esTecnico && (
          <Campo etiqueta="Área">
            {(c) => (
              <select
                {...c}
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
            )}
          </Campo>
        )}
        <Campo etiqueta="Estado">
          {(c) => (
            <select
              {...c}
              value={estado}
              onChange={(ev) => setEstado(ev.target.value)}
              className={`${campoBase} min-h-10 w-auto`}
            >
              <option value="">Todos los estados</option>
              {COLUMNAS.map((k) => (
                <option key={k.codigo} value={k.codigo}>
                  {k.titulo}
                </option>
              ))}
            </select>
          )}
        </Campo>
      </BarraFiltros>
      <p role="status" className="text-sm font-medium empty:hidden">
        {aviso}
      </p>
      {error && (
        <Aviso
          tipo="error"
          accion={
            <Button variant="contorno" size="sm" onClick={() => setVersion((v) => v + 1)}>
              Reintentar
            </Button>
          }
        >
          {error}
        </Aviso>
      )}
      {estudios === null ? (
        !error && (
          <div
            role="status"
            aria-label="Cargando bandeja"
            className="grid animate-aparecer-tarde gap-4 md:grid-cols-2 xl:grid-cols-5"
          >
            {[0, 1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-32" />
            ))}
          </div>
        )
      ) : (
        <div
          className={cn('grid gap-4', !estado && 'md:grid-cols-2 xl:grid-cols-(--columnas)')}
          style={{ '--columnas': anchos } as CSSProperties}
        >
          {columnas.map((c) => (
            <Columna
              key={c.titulo}
              titulo={c.titulo}
              items={c.items}
              sola={estado !== ''}
              ocupado={ocupado}
              onAccion={cambiar}
              onLlamar={c.conLlamar ? llamar : undefined}
            />
          ))}
        </div>
      )}
    </div>
  )
}
