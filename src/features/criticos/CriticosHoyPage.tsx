import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Siren } from 'lucide-react'
import { EmptyState } from '@/components/ui/empty-state'
import { Skeleton } from '@/components/ui/skeleton'
import { mensajeDeError } from '@/lib/errores'
import { ETIQUETA_MEDIO, fechaHora, type MedioAviso } from '@/features/estudios/resultados'
import { listarCriticosHoy, type CriticoHoy } from './api'

/** «Valores críticos de hoy» para admin y dueño: primero los que aún no tienen aviso. */
export function CriticosHoyPage() {
  const [filas, setFilas] = useState<CriticoHoy[] | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let vigente = true
    listarCriticosHoy().then(
      (f) => vigente && setFilas(f),
      (e: unknown) => vigente && setError(mensajeDeError(e)),
    )
    return () => {
      vigente = false
    }
  }, [])

  return (
    <section aria-label="Valores críticos de hoy" className="mx-auto max-w-6xl space-y-3">
      <h1 className="text-2xl font-semibold">Valores críticos de hoy</h1>
      <p className="text-sm text-muted-foreground">
        Resultados de laboratorio fuera de los límites críticos, ingresados hoy. Los que no tienen
        aviso registrado aparecen primero.
      </p>
      {error && (
        <p role="alert" className="rounded-md bg-error p-2 text-sm text-error-fg">
          {error}
        </p>
      )}
      {!filas && !error && (
        <div role="status" aria-label="Cargando valores críticos" className="space-y-2">
          <Skeleton className="h-8" />
          <Skeleton className="h-8" />
        </div>
      )}
      {filas && filas.length === 0 && (
        <EmptyState
          icono={<Siren />}
          titulo="Hoy no hay valores críticos"
          descripcion="Cuando un resultado pase el límite crítico de su parámetro, aparecerá aquí."
        />
      )}
      {filas && filas.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b text-left">
                <th className="py-1 pr-2">Paciente</th>
                <th className="py-1 pr-2">Estudio</th>
                <th className="py-1 pr-2">Parámetro</th>
                <th className="py-1 pr-2">Valor</th>
                <th className="py-1 pr-2">Estado</th>
                <th className="py-1">Aviso</th>
              </tr>
            </thead>
            <tbody>
              {filas.map((f, i) => (
                <tr
                  key={`${f.estudio_id}-${f.parametro}-${i}`}
                  className={`border-b ${f.notificado_a ? '' : 'bg-destructive/15'}`}
                  data-sin-aviso={f.notificado_a ? 'false' : 'true'}
                >
                  <td className="py-1 pr-2">{f.paciente_nombre}</td>
                  <td className="py-1 pr-2">
                    <Link className="underline" to={`/laboratorio/${f.estudio_id}`}>
                      {f.servicio} · {f.orden_codigo}
                    </Link>
                  </td>
                  <td className="py-1 pr-2">{f.parametro}</td>
                  <td className="py-1 pr-2">
                    <strong className="inline-flex items-center gap-1 rounded bg-destructive px-1.5 py-0.5 text-destructive-foreground">
                      {f.valor} {f.unidad ?? ''} · {f.critico === 'BAJO' ? 'bajo' : 'alto'}
                    </strong>
                  </td>
                  <td className="py-1 pr-2">{f.validado_at ? 'Validado' : 'Sin validar'}</td>
                  <td className="py-1">
                    {f.notificado_a ? (
                      <>
                        {f.notificado_a} · {ETIQUETA_MEDIO[f.medio as MedioAviso] ?? f.medio} ·{' '}
                        {f.notificado_at ? fechaHora(f.notificado_at) : ''}
                      </>
                    ) : (
                      <strong className="text-destructive">Sin avisar</strong>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
