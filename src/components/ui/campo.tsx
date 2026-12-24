import { useId, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** Lo que `Campo` entrega al control para unirlo con su etiqueta, su ayuda y su error. */
export interface PropsControl {
  id: string
  'aria-describedby': string | undefined
  'aria-invalid': true | undefined
}

/**
 * Etiqueta, control, ayuda y error unidos:
 * `<Campo etiqueta="Celular" error={e}>{(c) => <Input {...c} />}</Campo>`.
 * Sirve con `Input`, `Textarea`, `SelectTrigger` y los controles nativos.
 */
export function Campo({
  etiqueta,
  opcional = false,
  ayuda,
  error,
  className,
  children,
}: {
  etiqueta: string
  opcional?: boolean
  ayuda?: ReactNode
  error?: string
  className?: string
  children: (control: PropsControl) => ReactNode
}) {
  const id = useId()
  const idAyuda = `${id}-ayuda`
  const idError = `${id}-error`
  const descripcion = [error && idError, ayuda && idAyuda].filter(Boolean).join(' ')
  return (
    <div className={cn('min-w-0 space-y-1', className)}>
      <label htmlFor={id} className="block text-sm font-medium">
        {etiqueta}{' '}
        {opcional && <span className="font-normal text-muted-foreground">(opcional)</span>}
      </label>
      {children({
        id,
        'aria-describedby': descripcion || undefined,
        'aria-invalid': error ? true : undefined,
      })}
      {error && (
        <p id={idError} className="text-xs font-medium text-destructive">
          {error}
        </p>
      )}
      {ayuda && (
        <p id={idAyuda} className="text-xs text-muted-foreground">
          {ayuda}
        </p>
      )}
    </div>
  )
}
