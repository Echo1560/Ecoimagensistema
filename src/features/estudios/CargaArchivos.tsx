import { buttonVariants } from '@/components/ui/button'
import { SelectorArchivo } from '@/components/ui/selector-archivo'
import { cn } from '@/lib/utils'
import { useEffect, useRef, useState, type DragEvent } from 'react'
import { mensajeDeError } from '@/lib/errores'
import {
  ACCEPT_ARCHIVO_ESTUDIO,
  errorArchivoEstudio,
  subirArchivoEstudio,
} from '@/lib/almacenamiento'

interface Pendiente {
  clave: number
  archivo: File
  /** Vista previa solo para imágenes. */
  vista: string | null
  estado: 'lista' | 'subiendo' | 'subido' | 'error'
  error: string
}

let contador = 0

/**
 * Arrastrar o elegir varios PDF/JPG/PNG de un estudio, con vista previa, y subirlos.
 * La validación de aquí es una primera barrera; Storage y la BD la repiten.
 */
export function CargaArchivos({
  estudioId,
  onSubido,
}: {
  estudioId: number
  onSubido: () => void
}) {
  const [items, setItems] = useState<Pendiente[]>([])
  const [encima, setEncima] = useState(false)
  const [rechazos, setRechazos] = useState<string[]>([])
  const [subiendo, setSubiendo] = useState(false)
  const vistas = useRef<string[]>([])

  useEffect(() => {
    const urls = vistas.current
    return () => urls.forEach((u) => URL.revokeObjectURL(u))
  }, [])

  function agregar(lista: File[]) {
    const nuevos: Pendiente[] = []
    const malos: string[] = []
    for (const archivo of lista) {
      const error = errorArchivoEstudio(archivo)
      if (error) {
        malos.push(`${archivo.name}: ${error}`)
        continue
      }
      let vista: string | null = null
      if (archivo.type.startsWith('image/')) {
        vista = URL.createObjectURL(archivo)
        vistas.current.push(vista)
      }
      nuevos.push({ clave: ++contador, archivo, vista, estado: 'lista', error: '' })
    }
    setRechazos(malos)
    setItems((prev) => [...prev, ...nuevos])
  }

  function soltar(e: DragEvent) {
    e.preventDefault()
    setEncima(false)
    agregar(Array.from(e.dataTransfer.files))
  }

  function quitar(clave: number) {
    const quitado = items.find((i) => i.clave === clave)
    if (quitado?.vista) {
      URL.revokeObjectURL(quitado.vista)
      vistas.current = vistas.current.filter((u) => u !== quitado.vista)
    }
    setItems((prev) => prev.filter((i) => i.clave !== clave))
  }

  function marcar(clave: number, cambios: Partial<Pendiente>) {
    setItems((prev) => prev.map((i) => (i.clave === clave ? { ...i, ...cambios } : i)))
  }

  const porSubir = items.filter((i) => i.estado === 'lista' || i.estado === 'error')

  async function subirTodos() {
    setSubiendo(true)
    let alguno = false
    for (const item of porSubir) {
      marcar(item.clave, { estado: 'subiendo', error: '' })
      try {
        await subirArchivoEstudio(estudioId, item.archivo)
        marcar(item.clave, { estado: 'subido' })
        alguno = true
      } catch (e) {
        marcar(item.clave, { estado: 'error', error: mensajeDeError(e) })
      }
    }
    setSubiendo(false)
    if (alguno) onSubido()
  }

  return (
    <div className="space-y-2">
      <div
        onDragOver={(e) => {
          e.preventDefault()
          setEncima(true)
        }}
        onDragLeave={() => setEncima(false)}
        onDrop={soltar}
        className={cn(
          'rounded-lg border-2 border-dashed p-4 transition-colors duration-rapido ease-estandar',
          encima ? 'border-primary bg-secondary' : 'border-input',
        )}
      >
        <SelectorArchivo
          etiqueta="Archivos del estudio"
          ayuda="Arrastre aquí los archivos o elíjalos: PDF, JPG o PNG, hasta 20 MB cada uno."
          accept={ACCEPT_ARCHIVO_ESTUDIO}
          multiple
          disabled={subiendo}
          archivos={[]}
          resumen={items.length > 0 ? 'Vea la lista de abajo' : undefined}
          alElegir={agregar}
        />
      </div>
      {rechazos.length > 0 && (
        <ul role="alert" className="space-y-0.5 text-sm text-error-fg">
          {rechazos.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      )}
      {items.length > 0 && (
        <ul className="space-y-2" aria-label="Archivos por subir">
          {items.map((i) => (
            <li
              key={i.clave}
              className="flex items-center gap-3 rounded-md border bg-card p-2 text-sm"
            >
              {i.vista ? (
                <img
                  src={i.vista}
                  alt={`Vista previa de ${i.archivo.name}`}
                  className="h-12 w-12 rounded object-cover"
                />
              ) : (
                <span className="flex h-12 w-12 items-center justify-center rounded bg-muted text-xs font-medium">
                  PDF
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate">{i.archivo.name}</span>
                <span className="block text-xs text-muted-foreground">
                  {i.estado === 'subiendo' && 'Subiendo…'}
                  {i.estado === 'subido' && 'Subido'}
                  {i.estado === 'lista' && 'Lista para subir'}
                  {i.estado === 'error' && <span className="text-error-fg">{i.error}</span>}
                </span>
              </span>
              {i.estado !== 'subiendo' && i.estado !== 'subido' && (
                <button
                  type="button"
                  onClick={() => quitar(i.clave)}
                  aria-label={`Quitar ${i.archivo.name}`}
                  className={buttonVariants({ variant: 'contorno', size: 'sm' })}
                >
                  Quitar
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {porSubir.length > 0 && (
        <button
          type="button"
          onClick={() => void subirTodos()}
          disabled={subiendo}
          className={buttonVariants({ variant: 'principal', size: 'sm' })}
        >
          {subiendo
            ? 'Subiendo…'
            : `Subir ${porSubir.length} archivo${porSubir.length === 1 ? '' : 's'}`}
        </button>
      )}
    </div>
  )
}
