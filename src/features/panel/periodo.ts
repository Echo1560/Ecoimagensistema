import { useCallback, useEffect, useState } from 'react'
import { mensajeDeError } from '@/lib/errores'
import { hoyEcuador, rangoPanel, type PeriodoPanel } from './api'

const PERIODOS: readonly string[] = ['HOY', 'SEMANA', 'MES', 'ANIO']
const FECHA = /^\d{4}-\d{2}-\d{2}$/

export interface Periodo {
  periodo: PeriodoPanel
  desde: string
  hasta: string
  /** Las dos fechas están puestas y en orden: solo entonces se consulta. */
  valido: boolean
  elegir: (periodo: PeriodoPanel) => void
  cambiarDesde: (fecha: string) => void
  cambiarHasta: (fecha: string) => void
}

/** Período de un reporte. Con `enlace` empieza en el que trae la dirección (`rutaConPeriodo`). */
export function usePeriodo(enlace?: URLSearchParams): Periodo {
  const [{ periodo, libre }, setEstado] = useState(() => leerPeriodo(enlace))
  const [desde, hasta] = periodo === 'RANGO' ? libre : rangoPanel(periodo, hoyEcuador())
  return {
    periodo,
    desde,
    hasta,
    valido: desde !== '' && hasta !== '' && desde <= hasta,
    // «Rango libre» parte de las fechas que ya están a la vista.
    elegir: (p) => setEstado({ periodo: p, libre: [desde, hasta] }),
    cambiarDesde: (f) => setEstado({ periodo: 'RANGO', libre: [f, hasta] }),
    cambiarHasta: (f) => setEstado({ periodo: 'RANGO', libre: [desde, f] }),
  }
}

function leerPeriodo(enlace?: URLSearchParams): {
  periodo: PeriodoPanel
  libre: [string, string]
} {
  const periodo = enlace?.get('periodo') ?? ''
  const desde = enlace?.get('desde') ?? ''
  const hasta = enlace?.get('hasta') ?? ''
  if (FECHA.test(desde) && FECHA.test(hasta)) return { periodo: 'RANGO', libre: [desde, hasta] }
  return {
    periodo: PERIODOS.includes(periodo) ? (periodo as PeriodoPanel) : 'MES',
    libre: ['', ''],
  }
}

/** Enlace a un reporte que se abre con el mismo período. */
export function rutaConPeriodo(
  ruta: string,
  p: Pick<Periodo, 'periodo' | 'desde' | 'hasta'>,
): string {
  return p.periodo === 'RANGO'
    ? `${ruta}?desde=${p.desde}&hasta=${p.hasta}`
    : `${ruta}?periodo=${p.periodo}`
}

/**
 * Datos de un reporte para el período elegido. Mientras llega el nuevo, `datos` conserva el
 * anterior y `alDia` es falso; si la consulta falla, no quedan cifras de otro período.
 * `cargar` debe ser estable (una función de módulo).
 */
export function useDatosDePeriodo<T>(
  cargar: (desde: string, hasta: string) => Promise<T>,
  { desde, hasta, valido }: Periodo,
) {
  const clave = `${desde}|${hasta}`
  const [ultimo, setUltimo] = useState<{ clave: string; datos: T } | null>(null)
  const [fallo, setFallo] = useState<{ clave: string; mensaje: string } | null>(null)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    if (!valido) return
    let vigente = true
    cargar(desde, hasta).then(
      (datos) => {
        if (!vigente) return
        setUltimo({ clave: `${desde}|${hasta}`, datos })
        setFallo(null)
      },
      (e: unknown) => {
        if (vigente) setFallo({ clave: `${desde}|${hasta}`, mensaje: mensajeDeError(e) })
      },
    )
    return () => {
      vigente = false
    }
  }, [cargar, desde, hasta, valido, version])

  const reintentar = useCallback(() => {
    setFallo(null)
    setVersion((v) => v + 1)
  }, [])

  const error = valido && fallo?.clave === clave ? fallo.mensaje : ''
  const alDia = valido && !error && ultimo?.clave === clave
  return {
    datos: valido && !error ? (ultimo?.datos ?? null) : null,
    alDia,
    cargando: valido && !error && !alDia,
    error,
    reintentar,
  }
}
