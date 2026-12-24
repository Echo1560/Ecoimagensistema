import { useMemo, useState } from 'react'
import { BotonExportarExcel } from '@/components/BotonExportarExcel'
import { AvisoReintentar } from '@/components/ui/aviso'
import { CabeceraPagina } from '@/components/ui/cabecera-pagina'
import { EmptyState } from '@/components/ui/empty-state'
import { EstadoCarga } from '@/components/ui/estado-carga'
import { Tabla, type ColumnaTabla } from '@/components/ui/tabla'
import { FiltroPeriodo } from '@/features/panel/FiltroPeriodo'
import { useDatosDePeriodo, usePeriodo } from '@/features/panel/periodo'
import { aCentavos, desdeCentavos, formatearUSD } from '@/lib/dinero'
import { cn } from '@/lib/utils'
import { reporteMedicos, type FilaReporteMedico } from './api'
import { hojasReporteMedicos } from './exportar'

type Columna = 'nombres' | 'ordenes' | 'estudios' | 'ingresos'
const AREAS = [
  ['lab', 'Lab.'],
  ['eco', 'Eco.'],
  ['rx', 'Rx'],
  ['den', 'Dental'],
] as const

const num = (n: number) => new Intl.NumberFormat('es-EC').format(n)
const usd = (n: string | number) => formatearUSD(n)

const COLUMNAS: ColumnaTabla<FilaReporteMedico>[] = [
  {
    clave: 'nombres',
    titulo: 'Médico',
    ordenable: true,
    className: 'font-medium',
    celda: (f) => (
      <>
        {f.medico_id === null ? 'Sin médico' : f.nombres}
        {f.institucion && (
          <span className="block text-xs font-normal text-muted-foreground">{f.institucion}</span>
        )}
      </>
    ),
  },
  {
    clave: 'ordenes',
    titulo: 'Órdenes',
    ordenable: true,
    numerica: true,
    celda: (f) => num(f.ordenes),
  },
  {
    clave: 'estudios',
    titulo: 'Estudios',
    ordenable: true,
    numerica: true,
    celda: (f) => num(f.estudios),
  },
  ...AREAS.map(([k, titulo]) => ({
    clave: k,
    titulo,
    numerica: true,
    celda: (f: FilaReporteMedico) => (
      <>
        {num(f[`estudios_${k}`])}
        <span className="block text-xs text-muted-foreground">{usd(f[`ingresos_${k}`])}</span>
      </>
    ),
  })),
  {
    clave: 'ingresos',
    titulo: 'Ingresos cobrados',
    ordenable: true,
    numerica: true,
    className: 'font-medium',
    celda: (f) => usd(f.ingresos),
  },
]

function valorOrden(f: FilaReporteMedico, c: Columna): string | number {
  return c === 'nombres' ? f.nombres.toLowerCase() : Number(f[c])
}

/** Reporte por médico solicitante (admin y dueño): órdenes, estudios por área e ingresos cobrados. */
export function ReporteMedicosPage() {
  const periodo = usePeriodo()
  const { desde, hasta } = periodo
  const {
    datos: filas,
    alDia,
    cargando,
    error,
    reintentar,
  } = useDatosDePeriodo(reporteMedicos, periodo)
  const [columna, setColumna] = useState<Columna>('ingresos')
  const [asc, setAsc] = useState(false)

  const ordenadas = useMemo(() => {
    if (!filas) return []
    const s = asc ? 1 : -1
    return [...filas].sort((a, b) => {
      const x = valorOrden(a, columna)
      const y = valorOrden(b, columna)
      return (x < y ? -1 : x > y ? 1 : 0) * s
    })
  }, [filas, columna, asc])

  const totales = useMemo(() => {
    let ingresos = 0n
    const t = { ordenes: 0, estudios: 0 }
    for (const f of filas ?? []) {
      t.ordenes += f.ordenes
      t.estudios += f.estudios
      ingresos += aCentavos(String(f.ingresos))
    }
    return { ...t, ingresos: desdeCentavos(ingresos) }
  }, [filas])

  function ordenarPor(c: Columna) {
    if (c === columna) setAsc((a) => !a)
    else {
      setColumna(c)
      setAsc(c === 'nombres')
    }
  }

  const celdaTotal = 'px-3 py-2.5 text-right whitespace-nowrap tabular-nums'

  return (
    <section className="space-y-4">
      <CabeceraPagina
        titulo="Reporte por médico"
        ayuda="Ingresos cobrados con la misma regla de reparto del Panel; las órdenes anuladas no cuentan."
        acciones={
          <BotonExportarExcel
            reporte="MEDICOS"
            archivo="reporte_por_medico"
            desde={desde}
            hasta={hasta}
            disabled={!alDia || !filas?.length}
            obtenerHojas={() =>
              hojasReporteMedicos(ordenadas, [`Reporte por médico — ${desde} a ${hasta}`])
            }
          />
        }
      />
      <FiltroPeriodo periodo={periodo} />
      {error && <AvisoReintentar alReintentar={reintentar}>{error}</AvisoReintentar>}

      {!filas ? (
        cargando && <EstadoCarga etiqueta="Cargando el reporte…" />
      ) : (
        <div
          aria-busy={cargando}
          className={cn(
            'transition-opacity duration-rapido ease-estandar',
            cargando && 'opacity-60',
          )}
        >
          <Tabla
            titulo="Reporte por médico"
            columnas={COLUMNAS}
            filas={ordenadas}
            claveFila={(f) => f.medico_id ?? 'sin'}
            orden={{
              clave: columna,
              ascendente: asc,
              alOrdenar: (c) => ordenarPor(c as Columna),
            }}
            pie={
              <tr>
                <td className="px-3 py-2.5">Total</td>
                <td className={celdaTotal}>{num(totales.ordenes)}</td>
                <td className={celdaTotal}>{num(totales.estudios)}</td>
                <td colSpan={AREAS.length} />
                <td className={celdaTotal}>{usd(totales.ingresos)}</td>
              </tr>
            }
            vacio={
              <EmptyState
                titulo="Sin órdenes en este rango"
                descripcion="Cuando haya órdenes cobradas en estas fechas, verá aquí los médicos que las solicitaron."
              />
            }
          />
        </div>
      )}
    </section>
  )
}
