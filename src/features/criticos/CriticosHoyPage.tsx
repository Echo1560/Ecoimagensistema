import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Siren } from 'lucide-react'
import { Aviso } from '@/components/ui/aviso'
import { Button } from '@/components/ui/button'
import { CabeceraPagina } from '@/components/ui/cabecera-pagina'
import { EmptyState } from '@/components/ui/empty-state'
import { EstadoCarga } from '@/components/ui/estado-carga'
import { Tabla } from '@/components/ui/tabla'
import { mensajeDeError } from '@/lib/errores'
import { formatearFechaHora } from '@/lib/fechas'
import { ETIQUETA_MEDIO, type MedioAviso } from '@/features/estudios/resultados'
import { listarCriticosHoy, type CriticoHoy } from './api'

/** «Valores críticos de hoy» para admin y dueño: primero los que aún no tienen aviso. */
export function CriticosHoyPage() {
  const [filas, setFilas] = useState<CriticoHoy[] | null>(null)
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let vigente = true
    listarCriticosHoy().then(
      (f) => {
        if (!vigente) return
        setFilas(f)
        setError('')
      },
      (e: unknown) => vigente && setError(mensajeDeError(e)),
    )
    return () => {
      vigente = false
    }
  }, [version])

  return (
    <section aria-label="Valores críticos de hoy" className="space-y-4">
      <CabeceraPagina
        titulo="Valores críticos de hoy"
        ayuda="Resultados de laboratorio fuera de los límites críticos, ingresados hoy. Los que no tienen aviso registrado aparecen primero."
      />
      {error && (
        <Aviso
          tipo="error"
          accion={
            <Button variant="contorno" size="sm" onClick={() => setVersion((v) => v + 1)}>
              Reintentar
            </Button>
          }
        >
          {error}
        </Aviso>
      )}
      {!filas && !error && <EstadoCarga etiqueta="Cargando valores críticos" />}
      {filas && (
        <Tabla
          titulo="Valores críticos de hoy"
          tarjetas
          filas={filas.map((f, i) => ({ ...f, clave: `${f.estudio_id}-${f.parametro}-${i}` }))}
          claveFila={(f) => f.clave}
          datosFila={(f) => ({ 'data-sin-aviso': f.notificado_a ? 'false' : 'true' })}
          claseFila={(f) =>
            f.notificado_a
              ? undefined
              : 'bg-destructive/15 hover:bg-destructive/15 max-sm:bg-destructive/15'
          }
          vacio={
            <EmptyState
              icono={<Siren />}
              titulo="Hoy no hay valores críticos"
              descripcion="Cuando un resultado pase el límite crítico de su parámetro, aparecerá aquí."
            />
          }
          columnas={[
            { clave: 'paciente', titulo: 'Paciente', celda: (f) => f.paciente_nombre },
            {
              clave: 'estudio',
              titulo: 'Estudio',
              celda: (f) => (
                <Link className="underline" to={`/laboratorio/${f.estudio_id}`}>
                  {f.servicio} · {f.orden_codigo}
                </Link>
              ),
            },
            { clave: 'parametro', titulo: 'Parámetro', celda: (f) => f.parametro },
            {
              clave: 'valor',
              titulo: 'Valor',
              celda: (f) => (
                <strong className="inline-flex items-center gap-1 rounded bg-destructive px-1.5 py-0.5 text-destructive-foreground">
                  <Siren aria-hidden className="size-4 shrink-0" />
                  {f.valor} {f.unidad ?? ''} · {f.critico === 'BAJO' ? 'bajo' : 'alto'}
                </strong>
              ),
            },
            {
              clave: 'estado',
              titulo: 'Estado',
              celda: (f) => (f.validado_at ? 'Validado' : 'Sin validar'),
            },
            {
              clave: 'aviso',
              titulo: 'Aviso',
              celda: (f) =>
                f.notificado_a ? (
                  <>
                    {f.notificado_a} · {ETIQUETA_MEDIO[f.medio as MedioAviso] ?? f.medio} ·{' '}
                    {f.notificado_at ? formatearFechaHora(f.notificado_at) : ''}
                  </>
                ) : (
                  <strong className="text-destructive">Sin avisar</strong>
                ),
            },
          ]}
        />
      )}
    </section>
  )
}
