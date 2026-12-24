import { useEffect, useRef, useState } from 'react'
import { Download } from 'lucide-react'
import { toast } from 'sonner'
import { Aviso } from '@/components/ui/aviso'
import { Button } from '@/components/ui/button'
import { CabeceraPagina } from '@/components/ui/cabecera-pagina'
import { EstadoCarga } from '@/components/ui/estado-carga'
import { SelectorArchivo } from '@/components/ui/selector-archivo'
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
  const zonaArchivo = useRef<HTMLDivElement>(null)
  const avisoError = useRef<HTMLDivElement>(null)
  const tituloResultado = useRef<HTMLHeadingElement>(null)
  const def = definicionDe(tipo)
  const resultado = aplicada ?? previa

  // El selector y los botones se deshabilitan mientras se procesa y pierden el foco: pasa a lo
  // nuevo, que además queda a la vista.
  useEffect(() => {
    if (resultado) tituloResultado.current?.focus()
  }, [resultado])
  useEffect(() => {
    if (error) avisoError.current?.focus()
  }, [error])

  function reiniciar() {
    setArchivo(null)
    setFilas(null)
    setPrevia(null)
    setAplicada(null)
    setError('')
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

  const hayErrores = (previa?.resumen.errores ?? 0) > 0
  const nada = previa ? previa.resumen.nuevas + previa.resumen.actualizadas === 0 : false

  return (
    <section className="space-y-4">
      <CabeceraPagina
        titulo="Importar desde Excel"
        ayuda="Cargue servicios, insumos o el stock inicial desde una plantilla. Primero verá una vista previa; no se guarda nada hasta que lo confirme."
      />

      <fieldset className="grid gap-2 sm:grid-cols-3">
        <legend className="sr-only">Qué desea importar</legend>
        {DEFINICIONES.map((d) => (
          <label
            key={d.tipo}
            className={cn(
              'flex cursor-pointer flex-col gap-1 rounded-lg border bg-surface p-3 text-sm transition-colors duration-rapido ease-estandar hover:bg-muted/50 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring',
              tipo === d.tipo && 'border-primary ring-1 ring-primary',
            )}
          >
            <span className="flex items-center gap-2 font-medium">
              <input
                type="radio"
                className="size-4 shrink-0 accent-primary"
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
        <h2 className="text-lg font-semibold">1. Plantilla</h2>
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
        <Button variant="contorno" size="sm" onClick={() => void bajarPlantilla()}>
          <Download aria-hidden />
          Descargar plantilla (.xlsx)
        </Button>

        <h2 className="pt-2 text-lg font-semibold">2. Archivo</h2>
        <div ref={zonaArchivo}>
          <SelectorArchivo
            etiqueta="Excel completado"
            ayuda="Archivo .xlsx, hasta 2000 filas."
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            archivos={archivo ? [archivo] : []}
            disabled={ocupado}
            alElegir={([f]) => void elegirArchivo(f)}
          />
        </div>
      </div>

      {error && (
        <Aviso ref={avisoError} tipo="error" tabIndex={-1} className="outline-none">
          {error}
        </Aviso>
      )}
      {ocupado && !resultado && <EstadoCarga etiqueta="Procesando el archivo…" />}

      {resultado && (
        <div className="space-y-3 rounded-lg border bg-surface p-4">
          <h2
            ref={tituloResultado}
            tabIndex={-1}
            className="scroll-mt-[calc(var(--alto-barra)+1rem)] text-lg font-semibold outline-none"
          >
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
            <Aviso tipo="error">
              Hay filas con error: no se puede aplicar. Corrija el Excel y vuelva a subirlo.
            </Aviso>
          )}

          <div
            // Con hasta 2000 filas, la tabla se desplaza en su caja y «Aplicar» queda cerca.
            role="region"
            aria-label="Resultado fila por fila"
            tabIndex={0}
            className="max-h-[28rem] overflow-auto rounded-lg border"
          >
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Resultado fila por fila</caption>
              <thead className="sticky top-0 bg-muted text-xs text-muted-foreground">
                <tr>
                  <th scope="col" className="h-10 px-3 font-medium">
                    Fila
                  </th>
                  <th scope="col" className="h-10 px-3 font-medium">
                    Registro
                  </th>
                  <th scope="col" className="h-10 px-3 font-medium">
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
                cargando={ocupado}
                disabled={hayErrores || nada}
                onClick={() => void aplicar()}
              >
                Aplicar importación
              </Button>
            )}
            <Button
              variant="contorno"
              disabled={ocupado}
              onClick={() => {
                reiniciar()
                // El botón desaparece: el foco vuelve al selector.
                zonaArchivo.current?.querySelector('input')?.focus()
              }}
            >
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
