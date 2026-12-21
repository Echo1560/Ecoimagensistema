import { useEffect, useMemo, useState } from 'react'
import { BotonExportarExcel } from '@/components/BotonExportarExcel'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { hoyEcuador } from '@/features/contabilidad/api'
import { rangoPanel } from '@/features/panel/api'
import { aCentavos, desdeCentavos, formatearUSD } from '@/lib/dinero'
import { mensajeDeError } from '@/lib/errores'
import { reporteMedicos, type FilaReporteMedico } from './api'
import { hojasReporteMedicos } from './exportar'

type Columna = 'nombres' | 'ordenes' | 'estudios' | 'ingresos'
const ETIQUETA_COLUMNA: Record<Columna, string> = {
  nombres: 'Médico',
  ordenes: 'Órdenes',
  estudios: 'Estudios',
  ingresos: 'Ingresos cobrados',
}
const AREAS = [
  ['lab', 'Lab.'],
  ['eco', 'Eco.'],
  ['rx', 'Rx'],
  ['den', 'Dental'],
] as const

const num = (n: number) => new Intl.NumberFormat('es-EC').format(n)
const usd = (n: string | number) => formatearUSD(n)

function valorOrden(f: FilaReporteMedico, c: Columna): string | number {
  return c === 'nombres' ? f.nombres.toLowerCase() : Number(f[c])
}

/** Reporte por médico solicitante (admin y dueño): órdenes, estudios por área e ingresos cobrados. */
export function ReporteMedicosPage() {
  const [desde, setDesde] = useState(() => rangoPanel('MES', hoyEcuador())[0])
  const [hasta, setHasta] = useState(() => rangoPanel('MES', hoyEcuador())[1])
  const [filas, setFilas] = useState<FilaReporteMedico[] | null>(null)
  const [error, setError] = useState('')
  const [columna, setColumna] = useState<Columna>('ingresos')
  const [asc, setAsc] = useState(false)

  const rangoValido = Boolean(desde && hasta && desde <= hasta)

  useEffect(() => {
    if (!rangoValido) return
    let vigente = true
    reporteMedicos(desde, hasta)
      .then((r) => {
        if (!vigente) return
        setFilas(r)
        setError('')
      })
      .catch((e: unknown) => {
        if (vigente) setError(mensajeDeError(e))
      })
    return () => {
      vigente = false
    }
  }, [desde, hasta, rangoValido])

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

  const cabecera = (c: Columna, derecha = true) => (
    <TableHead
      className={derecha ? 'text-right' : undefined}
      aria-sort={columna === c ? (asc ? 'ascending' : 'descending') : 'none'}
    >
      <Button variant="fantasma" size="sm" className="-mx-3" onClick={() => ordenarPor(c)}>
        {ETIQUETA_COLUMNA[c]}
        <span aria-hidden>{columna === c ? (asc ? '▲' : '▼') : ''}</span>
      </Button>
    </TableHead>
  )

  const cargando = rangoValido && filas === null && !error

  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">Reporte por médico</h1>
      <p className="text-sm text-muted-foreground">
        Ingresos cobrados con la misma regla de reparto del Panel; las órdenes anuladas no cuentan.
      </p>

      <div className="flex flex-wrap items-end gap-4">
        <label className="space-y-1 text-sm font-medium">
          Desde
          <input
            type="date"
            value={desde}
            onChange={(e) => setDesde(e.target.value)}
            className="block rounded border px-3 py-2"
          />
        </label>
        <label className="space-y-1 text-sm font-medium">
          Hasta
          <input
            type="date"
            value={hasta}
            onChange={(e) => setHasta(e.target.value)}
            className="block rounded border px-3 py-2"
          />
        </label>
        <BotonExportarExcel
          reporte="MEDICOS"
          archivo="reporte_por_medico"
          desde={desde}
          hasta={hasta}
          disabled={!rangoValido || !filas || filas.length === 0}
          obtenerHojas={() =>
            hojasReporteMedicos(ordenadas, [`Reporte por médico — ${desde} a ${hasta}`])
          }
        />
      </div>

      {!rangoValido && (
        <p role="alert" className="text-sm text-error-fg">
          Elija un rango válido: la fecha inicial no puede ser posterior a la final.
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="rounded border border-destructive/40 bg-error p-3 text-sm text-error-fg"
        >
          {error}
        </p>
      )}

      {cargando ? (
        <Skeleton data-testid="esqueleto" className="h-40 w-full" />
      ) : rangoValido && filas && filas.length === 0 ? (
        <EmptyState
          titulo="Sin órdenes en este rango"
          descripcion="Cuando haya órdenes cobradas en estas fechas, verá aquí los médicos que las solicitaron."
        />
      ) : (
        rangoValido &&
        filas && (
          <Table>
            <TableHeader>
              <TableRow>
                {cabecera('nombres', false)}
                {cabecera('ordenes')}
                {cabecera('estudios')}
                {AREAS.map(([k, e]) => (
                  <TableHead key={k} className="text-right">
                    {e}
                  </TableHead>
                ))}
                {cabecera('ingresos')}
              </TableRow>
            </TableHeader>
            <TableBody>
              {ordenadas.map((f) => (
                <TableRow key={f.medico_id ?? 'sin'}>
                  <TableCell className="font-medium">
                    {f.medico_id === null ? 'Sin médico' : f.nombres}
                    {f.institucion && (
                      <span className="block text-xs font-normal text-muted-foreground">
                        {f.institucion}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{num(f.ordenes)}</TableCell>
                  <TableCell className="text-right tabular-nums">{num(f.estudios)}</TableCell>
                  {AREAS.map(([k]) => (
                    <TableCell key={k} className="text-right tabular-nums">
                      {num(f[`estudios_${k}`])}
                      <span className="block text-xs text-muted-foreground">
                        {usd(f[`ingresos_${k}`])}
                      </span>
                    </TableCell>
                  ))}
                  <TableCell className="text-right font-medium tabular-nums">
                    {usd(f.ingresos)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
            <tfoot className="border-t bg-muted/60">
              <TableRow>
                <TableCell className="font-semibold">Total</TableCell>
                <TableCell className="text-right font-semibold tabular-nums">
                  {num(totales.ordenes)}
                </TableCell>
                <TableCell className="text-right font-semibold tabular-nums">
                  {num(totales.estudios)}
                </TableCell>
                <TableCell colSpan={AREAS.length} />
                <TableCell className="text-right font-semibold tabular-nums">
                  {usd(totales.ingresos)}
                </TableCell>
              </TableRow>
            </tfoot>
          </Table>
        )
      )}
    </section>
  )
}
