import { useId } from 'react'
import { Upload, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button, buttonVariants } from './button'

/** Selector de archivos en español, con el nombre de lo elegido. */
export function SelectorArchivo({
  etiqueta,
  ayuda,
  error,
  archivos,
  resumen,
  alElegir,
  accept,
  multiple = false,
  disabled = false,
  className,
}: {
  etiqueta: string
  ayuda?: string
  error?: string
  archivos: File[]
  /** En lugar de los nombres, si la pantalla ya lista los archivos aparte. */
  resumen?: string
  /** Recibe lo elegido, o una lista vacía al quitarlo. */
  alElegir: (archivos: File[]) => void
  accept?: string
  multiple?: boolean
  disabled?: boolean
  className?: string
}) {
  const id = useId()
  const hay = archivos.length > 0
  const descripcion = [error && `${id}-error`, `${id}-nombre`, ayuda && `${id}-ayuda`]
  return (
    <div className={cn('min-w-0 space-y-1 text-sm', className)}>
      <span id={`${id}-etiqueta`} className="block font-medium">
        {etiqueta}
      </span>
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
        <input
          id={id}
          type="file"
          className="peer sr-only min-h-0"
          accept={accept}
          multiple={multiple}
          disabled={disabled}
          aria-labelledby={`${id}-etiqueta ${id}-boton`}
          aria-describedby={descripcion.filter(Boolean).join(' ')}
          aria-invalid={error ? true : undefined}
          onChange={(e) => {
            const elegidos = Array.from(e.target.files ?? [])
            // Se vacía para poder elegir otra vez el mismo archivo.
            e.target.value = ''
            if (elegidos.length > 0) alElegir(elegidos)
          }}
        />
        <label
          id={`${id}-boton`}
          htmlFor={id}
          className={cn(
            buttonVariants({ variant: 'contorno' }),
            'cursor-pointer peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring peer-disabled:pointer-events-none peer-disabled:opacity-50',
            error && 'border-destructive',
          )}
        >
          <Upload aria-hidden />
          {multiple ? 'Elegir archivos' : 'Elegir archivo'}
        </label>
        <span
          id={`${id}-nombre`}
          className={cn('min-w-0 break-all', !hay && 'text-muted-foreground')}
        >
          {resumen ?? (hay ? archivos.map((a) => a.name).join(', ') : 'Ningún archivo elegido')}
        </span>
        {hay && !disabled && (
          <Button
            variant="fantasma"
            size="icon"
            aria-label={archivos.length > 1 ? 'Quitar archivos' : `Quitar ${archivos[0]!.name}`}
            onClick={() => {
              // El botón desaparece: el foco pasa al selector.
              document.getElementById(id)?.focus()
              alElegir([])
            }}
          >
            <X aria-hidden />
          </Button>
        )}
      </div>
      {error && (
        <p id={`${id}-error`} className="text-xs font-medium text-destructive">
          {error}
        </p>
      )}
      {ayuda && (
        <p id={`${id}-ayuda`} className="text-xs text-muted-foreground">
          {ayuda}
        </p>
      )}
    </div>
  )
}
