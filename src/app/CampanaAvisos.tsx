import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Bell, DatabaseBackup, Package, Siren } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import { detalleAviso } from '@/features/inicio/respaldo'
import { cn } from '@/lib/utils'
import { Desplegable } from './Desplegable'
import { useAvisos } from './useAvisos'

const URGENTE = 'border-destructive bg-error text-error-fg'
const ATENCION = 'border-estado-validar-fg/40 bg-estado-validar text-estado-validar-fg'

function Fila({
  icono,
  tono,
  titulo,
  children,
}: {
  icono: ReactNode
  tono: string
  titulo: string
  children: ReactNode
}) {
  return (
    <li className={cn('flex items-start gap-3 rounded-md border p-3 text-sm', tono)}>
      <span className="mt-0.5 [&_svg]:size-4">{icono}</span>
      <div className="min-w-0 space-y-1">
        <p className="font-semibold">{titulo}</p>
        {children}
      </div>
    </li>
  )
}

const ENLACE = 'inline-flex min-h-6 items-center font-medium underline underline-offset-2'

/** Campana de avisos: valores críticos, respaldos e inventario. Solo Dueño y Administrador. */
export function CampanaAvisos({
  perfilId,
  abierto,
  alCambiar,
}: {
  perfilId: string
  abierto: boolean
  alCambiar: (abierto: boolean) => void
}) {
  const a = useAvisos(perfilId)
  const nada = a.sinAvisar === 0 && !a.respaldoMal && a.alertas === 0

  function cambiar(abrir: boolean) {
    if (abrir) a.refrescar()
    alCambiar(abrir)
  }

  return (
    <Desplegable
      abierto={abierto}
      alCambiar={cambiar}
      alCerrarse={a.marcarVistas}
      etiqueta={
        a.pendientes > 0
          ? `Avisos: ${a.pendientes} ${a.pendientes === 1 ? 'pendiente' : 'pendientes'}`
          : 'Avisos'
      }
      claseBoton={cn(
        buttonVariants({ variant: 'fantasma', size: 'icon' }),
        'relative aria-expanded:bg-muted',
      )}
      boton={
        <>
          <Bell aria-hidden />
          {a.pendientes > 0 && (
            <span
              aria-hidden
              data-testid="globo-avisos"
              className="absolute top-0.5 right-0 flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-destructive px-1 text-xs leading-none font-semibold text-destructive-foreground tabular-nums"
            >
              {a.pendientes > 99 ? '99+' : a.pendientes}
            </span>
          )}
        </>
      }
      className="flex h-full items-center sm:relative"
      clasePanel="inset-x-2 p-3 sm:inset-x-auto sm:right-0 sm:w-88"
    >
      <h2 className="mb-2 font-semibold">Avisos</h2>
      {nada && a.fallos.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {a.cargando ? 'Consultando…' : 'No hay avisos pendientes.'}
        </p>
      )}
      <ul className="space-y-2">
        {a.sinAvisar > 0 && (
          <Fila
            icono={<Siren aria-hidden />}
            tono={URGENTE}
            titulo={
              a.sinAvisar === 1
                ? '1 estudio con valores críticos sin avisar'
                : `${a.sinAvisar} estudios con valores críticos sin avisar`
            }
          >
            <Link to="/criticos" className={ENLACE}>
              Ver valores críticos
            </Link>
          </Fila>
        )}
        {a.respaldoMal && (
          <Fila
            icono={<DatabaseBackup aria-hidden />}
            tono={a.respaldoMal.estado === 'FALLO' ? URGENTE : ATENCION}
            titulo={
              a.respaldoMal.estado === 'FALLO' ? 'El respaldo falló' : 'Falta un respaldo reciente'
            }
          >
            <p>{detalleAviso(a.respaldoMal)}</p>
          </Fila>
        )}
        {a.alertas > 0 && (
          <Fila
            icono={<Package aria-hidden />}
            tono="bg-surface"
            titulo={`${a.alertas} ${a.alertas === 1 ? 'alerta' : 'alertas'} de inventario${
              a.nuevas > 0 ? ` (${a.nuevas} ${a.nuevas === 1 ? 'nueva' : 'nuevas'})` : ''
            }`}
          >
            <p className="text-muted-foreground">
              Lotes por vencer, insumos bajo el mínimo o faltantes de consumo.
            </p>
            <Link to="/alertas" className={cn(ENLACE, 'text-primary')}>
              Ver alertas
            </Link>
          </Fila>
        )}
      </ul>
      {a.fallos.length > 0 && (
        <p role="status" className="mt-2 text-sm text-muted-foreground">
          No se pudo consultar: {a.fallos.join(', ')}.
        </p>
      )}
    </Desplegable>
  )
}
