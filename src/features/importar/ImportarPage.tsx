import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { mensajeDeError } from '@/lib/errores'
import { cn } from '@/lib/utils'
import { importarExcel, type EstadoFila, type ResultadoImportacion } from './api'
import { ErrorArchivo, descargarPlantilla, errorArchivo, leerExcel, type FilaExcel } from './excel'
import { DEFINICIONES, definicionDe, type TipoImportacion } from './plantillas'

const ETIQUETA_ESTADO: Record<EstadoFila, string> = {
  NUEVA: 'Nueva',
  ACTUALIZADA: 'Actualizada',
  SIN_CAMBIOS: 'Sin cambios',
  ERROR: 'Con error',
}
const CLASE_ESTADO: Record<EstadoFila, string> = {
  NUEVA: 'bg-estado-completado text-estado-completado-fg',
  ACTUALIZADA: 'bg-estado-proceso text-estado-proceso-fg',
  SIN_CAMBIOS: 'bg-estado-pendiente text-estado-pendiente-fg',
  ERROR: 'bg-error text-error-fg',
}

/**
 * Importar desde Excel (TITA-249). Flujo: elegir tipo → descargar plantilla →
 * subir .xlsx → vista previa fila por fila (no guarda) → aplicar (todo o nada).
 */
export function ImportarPage() {
  const [tipo, setTipo] = useState<TipoImportacion>('SERVICIOS')
  const [archivo, setArchivo] = useState<File | null>(null)
  const [filas, setFilas] = useState<FilaExcel[] | null>(null)
  const [previa, setPrevia] = useState<ResultadoImportacion | null>(null)
  const [aplicada, setAplicada] = useState<ResultadoImportacion | null>(null)
  const [error, setError] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const entrada = useRef<HTMLInputElement>(null)
  const def = definicionDe(tipo)

  function reiniciar() {
    setArchivo(null)
    setFilas(null)
    setPrevia(null)
    setAplicada(null)
    setError('')
    if (entrada.current) entrada.current.value = ''
  }

  function cambiarTipo(t: TipoImportacion) {
    setTipo(t)
    reiniciar()
  }

  async function elegirArchivo(f: File | undefined) {
    reiniciar()
    if (!f) return
    const e = errorArchivo(f)
    if (e) {
      setError(e)
      return
    }
    setOcupado(true)
    try {
      const leidas = await leerExcel(f, tipo)
      setArchivo(f)
      setFilas(leidas)
      setPrevia(await importarExcel(tipo, leidas, false, f.name))
    } catch (err) {
      setError(err instanceof ErrorArchivo ? err.message : mensajeDeError(err))
    } finally {
      setOcupado(false)
    }
  }

  async function aplicar() {
    if (!archivo || !filas) return
    setOcupado(true)
    setError('')
    try {
      const r = await importarExcel(tipo, filas, true, archivo.name)
      setAplicada(r)
      setPrevia(null)
      toast.success('Importación aplicada.')
    } catch (err) {
      setError(mensajeDeError(err))
    } finally {
      setOcupado(false)
    }
  }

  async function bajarPlantilla() {
    try {
      await descargarPlantilla(tipo)
    } catch (err) {
      setError(mensajeDeError(err))
    }
  }

  const resultado = aplicada ?? previa
  const hayErrores = (previa?.resumen.errores ?? 0) > 0
  const nada = previa ? previa.resumen.nuevas + previa.resumen.actualizadas === 0 : false

  return (
    <section className="space-y-4">
      <div>
        <p className="text-sm text-muted-foreground">Configuración</p>
        <h1 className="text-2xl font-semibold">Importar desde Excel</h1>
        <p className="text-sm text-muted-foreground">
          Cargue servicios, insumos o el stock inicial desde una plantilla. Primero verá una vista
          previa; no se guarda nada hasta que lo confirme.
        </p>
      </div>

      <fieldset className="grid gap-2 sm:grid-cols-3">
        <legend className="sr-only">Qué desea importar</legend>
        {DEFINICIONES.map((d) => (
          <label
            key={d.tipo}
            className={cn(
              'flex cursor-pointer flex-col gap-1 rounded-lg border bg-surface p-3 text-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring',
              tipo === d.tipo && 'border-primary ring-1 ring-primary',
            )}
          >
            <span className="flex items-center gap-2 font-medium">
              <input
                type="radio"
                name="tipo-importacion"
                checked={tipo === d.tipo}
                onChange={() => cambiarTipo(d.tipo)}
              />
              {d.nombre}
            </span>
            <span className="text-muted-foreground">{d.descripcion}</span>
          </label>
        ))}
      </fieldset>

      <div className="space-y-3 rounded-lg border bg-surface p-4">
        <h2 className="font-medium">1. Plantilla</h2>
        <p className="text-sm text-muted-foreground">
          Columnas:{' '}
          {def.columnas.map((c, i) => (
            <span key={c.clave}>
              {i > 0 && ', '}
              <strong>{c.titulo}</strong>
              {c.obligatoria ? '*' : ''}
            </span>
          ))}
          . (*) obligatoria.
        </p>
        <Button type="button" variant="contorno" size="sm" onClick={() => void bajarPlantilla()}>
          Descargar plantilla (.xlsx)
        </Button>

        <h2 className="pt-2 font-medium">2. Archivo</h2>
        <label className="block space-y-1 text-sm">
          <span>Elegir el Excel completado (.xlsx, hasta 2000 filas)</span>
          <input
            ref={entrada}
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            disabled={ocupado}
            onChange={(e) => void elegirArchivo(e.target.files?.[0])}
            className="block text-sm"
          />
        </label>
      </div>

      {error && (
        <p
          role="alert"
          className="rounded border border-destructive/40 bg-error p-3 text-sm text-error-fg"
        >
          {error}
        </p>
      )}
      {ocupado && <p role="status">Procesando…</p>}

      {resultado && (
        <div className="space-y-3 rounded-lg border bg-surface p-4">
          <h2 className="font-medium">
            {aplicada ? 'Importación aplicada' : '3. Vista previa (aún no se guardó nada)'}
          </h2>
          <ul aria-label="Resumen" className="flex flex-wrap gap-2 text-sm">
            {(
              [
                ['NUEVA', resultado.resumen.nuevas],
                ['ACTUALIZADA', resultado.resumen.actualizadas],
                ['SIN_CAMBIOS', resultado.resumen.sin_cambios],
                ['ERROR', resultado.resumen.errores],
              ] as const
            ).map(([estado, n]) => (
              <li
                key={estado}
                className={cn('rounded-full px-3 py-1 font-medium', CLASE_ESTADO[estado])}
              >
                {n} {ETIQUETA_ESTADO[estado].toLowerCase()}
                {n === 1 || estado === 'SIN_CAMBIOS' ? '' : 's'}
              </li>
            ))}
          </ul>

          {hayErrores && (
            <p role="alert" className="text-sm text-error-fg">
              Hay filas con error: no se puede aplicar. Corrija el Excel y vuelva a subirlo.
            </p>
          )}

          <div className="max-h-[28rem] overflow-auto rounded border">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Resultado fila por fila</caption>
              <thead className="sticky top-0 bg-muted">
                <tr>
                  <th scope="col" className="px-3 py-2">
                    Fila
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Registro
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Resultado
                  </th>
                </tr>
              </thead>
              <tbody>
                {resultado.filas.map((f) => (
                  <tr key={f.fila} className="border-t align-top">
                    <td className="px-3 py-2 tabular-nums">{f.fila}</td>
                    <td className="px-3 py-2">{f.descripcion}</td>
                    <td className="px-3 py-2">
                      <span
                        className={cn(
                          'inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap',
                          CLASE_ESTADO[f.estado],
                        )}
                      >
                        {ETIQUETA_ESTADO[f.estado]}
                      </span>
                      {f.errores.length > 0 && (
                        <ul className="mt-1 list-disc pl-4 text-error-fg">
                          {f.errores.map((e) => (
                            <li key={e}>{e}</li>
                          ))}
                        </ul>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap gap-2">
            {previa && (
              <Button
                type="button"
                cargando={ocupado}
                disabled={ocupado || hayErrores || nada}
                onClick={() => void aplicar()}
              >
                Aplicar importación
              </Button>
            )}
            <Button type="button" variant="contorno" onClick={reiniciar} disabled={ocupado}>
              {aplicada ? 'Importar otro archivo' : 'Cancelar'}
            </Button>
          </div>
          {previa && nada && !hayErrores && (
            <p className="text-sm text-muted-foreground">
              Todo el archivo ya está cargado: no hay nada que cambiar.
            </p>
          )}
        </div>
      )}
    </section>
  )
}
