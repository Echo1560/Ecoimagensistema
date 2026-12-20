import { buttonVariants } from '@/components/ui/button'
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
  const entrada = useRef<HTMLInputElement>(null)
  const vistas = useRef<string[]>([])

  useEffect(() => {
    const urls = vistas.current
    return () => urls.forEach((u) => URL.revokeObjectURL(u))
  }, [])

  function agregar(lista: FileList | null) {
    if (!lista) return
    const nuevos: Pendiente[] = []
    const malos: string[] = []
    for (const archivo of Array.from(lista)) {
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
    agregar(e.dataTransfer.files)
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

  async function subirTodos() {
    setSubiendo(true)
    let alguno = false
    for (const item of items.filter((i) => i.estado === 'lista' || i.estado === 'error')) {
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

  const porSubir = items.filter((i) => i.estado === 'lista' || i.estado === 'error').length

  return (
    <div className="space-y-2">
      <div
        onDragOver={(e) => {
          e.preventDefault()
          setEncima(true)
        }}
        onDragLeave={() => setEncima(false)}
        onDrop={soltar}
        className={`rounded-lg border-2 border-dashed p-4 text-center text-sm transition-[transform,background-color,border-color] duration-150 ${
          encima ? 'scale-[1.01] border-primary bg-secondary' : 'border-input'
        }`}
      >
        <p>Arrastre aquí los archivos (PDF, JPG o PNG, hasta 20 MB) o</p>
        <button
          type="button"
          onClick={() => entrada.current?.click()}
          className={cn(buttonVariants({ variant: 'contorno', size: 'sm' }), 'mt-1')}
        >
          Elegir archivos
        </button>
        <input
          ref={entrada}
          type="file"
          multiple
          accept={ACCEPT_ARCHIVO_ESTUDIO}
          aria-label="Archivos del estudio"
          className="sr-only"
          onChange={(e) => {
            agregar(e.target.files)
            e.target.value = ''
          }}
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
      {porSubir > 0 && (
        <button
          type="button"
          onClick={() => void subirTodos()}
          disabled={subiendo}
          className={buttonVariants({ variant: 'principal', size: 'sm' })}
        >
          {subiendo ? 'Subiendo…' : `Subir ${porSubir} archivo${porSubir === 1 ? '' : 's'}`}
        </button>
      )}
    </div>
  )
}
