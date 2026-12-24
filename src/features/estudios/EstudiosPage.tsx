import { Aviso } from '@/components/ui/aviso'
import { buttonVariants } from '@/components/ui/button'
import { CabeceraPagina } from '@/components/ui/cabecera-pagina'
import { EstadoCarga } from '@/components/ui/estado-carga'
import { BadgeEstudio } from '@/components/ui/badge-estado'
import { Link, useNavigate } from 'react-router-dom'
import { useCallback, useEffect, useState } from 'react'
import { EmptyState } from '@/components/ui/empty-state'
import { useAuth } from '@/features/auth/auth-context'
import { mensajeDeError } from '@/lib/errores'
import { formatearFechaHora } from '@/lib/fechas'
import { notificarConPaso } from '@/lib/notificaciones'
import { cambiarEstado, listarEstudiosTrabajo, validarEstudio, type EstudioTrabajo } from './api'
import { ArchivosEstudio } from './ArchivosEstudio'
import { CargaArchivos } from './CargaArchivos'

/** Lista de trabajo del técnico: subir los informes del estudio y avanzar su estado (M3-05). */
export function EstudiosPage() {
  const { perfil } = useAuth()
  const navegar = useNavigate()
  const [estudios, setEstudios] = useState<EstudioTrabajo[] | null>(null)
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('')
  const [abierto, setAbierto] = useState<number | null>(null)
  const [version, setVersion] = useState(0)
  const [ocupado, setOcupado] = useState(false)

  useEffect(() => {
    let vigente = true
    listarEstudiosTrabajo()
      .then((l) => {
        if (!vigente) return
        setEstudios(l)
        setError('')
      })
      .catch((e: unknown) => {
        if (vigente) setError(mensajeDeError(e))
      })
    return () => {
      vigente = false
    }
  }, [version])

  const recargar = useCallback(() => setVersion((v) => v + 1), [])

  async function avanzar(e: EstudioTrabajo, accion: 'iniciar' | 'enviar' | 'validar') {
    setOcupado(true)
    setError('')
    setAviso('')
    try {
      if (accion === 'iniciar') await cambiarEstado(e.id, 'EN_PROCESO')
      if (accion === 'enviar') await cambiarEstado(e.id, 'POR_VALIDAR')
      if (accion === 'validar') await validarEstudio(e.id)
      if (accion === 'iniciar') {
        notificarConPaso(
          'Estudio en proceso.',
          'Redactar informe',
          () => void navegar(`/informe/${e.id}`),
        )
      } else {
        setAviso(
          accion === 'enviar' ? 'Estudio enviado a validar.' : 'Estudio validado y completado.',
        )
      }
      if (accion === 'validar') setAbierto(null)
      recargar()
    } catch (err) {
      setError(mensajeDeError(err))
    } finally {
      setOcupado(false)
    }
  }

  return (
    <section aria-label="Estudios" className="space-y-4">
      <CabeceraPagina
        titulo="Estudios"
        ayuda="Estudios de imagen por atender: suba los archivos o redacte el informe."
      />
      {aviso && <Aviso tipo="exito">{aviso}</Aviso>}
      {error && (
        <Aviso
          tipo="error"
          accion={
            <button
              type="button"
              className={buttonVariants({ variant: 'contorno', size: 'sm' })}
              onClick={recargar}
            >
              Reintentar
            </button>
          }
        >
          {error}
        </Aviso>
      )}
      {estudios === null && !error && <EstadoCarga etiqueta="Cargando estudios…" filas={4} />}
      {estudios?.length === 0 && (
        <EmptyState
          titulo="No hay estudios por atender"
          descripcion="Cuando Recepción registre órdenes con estudios de imagen, aparecerán aquí."
        />
      )}
      <ul className="space-y-2">
        {estudios?.map((e) => {
          const paciente = e.orden?.paciente
          const esAbierto = abierto === e.id
          const sinArchivos = (e.archivo_estudio[0]?.count ?? 0) === 0
          return (
            <li
              key={e.id}
              aria-label={`Estudio ${e.id}`}
              className="rounded-lg border bg-card p-4 text-sm shadow-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">
                  {e.servicio?.nombre ?? 'Estudio'} · {e.orden?.codigo}
                </span>
                <BadgeEstudio estado={e.estado} />
              </div>
              <p className="text-muted-foreground">
                {paciente
                  ? `${paciente.apellidos} ${paciente.nombres} · ${paciente.identificacion} · `
                  : ''}
                {`Entrega: ${formatearFechaHora(e.fecha_compromiso)}`}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {e.orden && (
                  <Link
                    to={`/pacientes/${e.orden.paciente_id}/historial`}
                    state={{
                      origen: '/estudios',
                      paciente: paciente && {
                        nombre: `${paciente.apellidos} ${paciente.nombres}`,
                        identificacion: paciente.identificacion,
                      },
                    }}
                    aria-label={`Historial del paciente del estudio ${e.id}`}
                    className={buttonVariants({ variant: 'contorno', size: 'sm' })}
                  >
                    Historial del paciente
                  </Link>
                )}
                {e.estado === 'PENDIENTE' && (
                  <button
                    type="button"
                    disabled={ocupado}
                    onClick={() => void avanzar(e, 'iniciar')}
                    className={buttonVariants({ variant: 'principal', size: 'sm' })}
                  >
                    Iniciar
                  </button>
                )}
                {e.estado !== 'PENDIENTE' && (
                  <button
                    type="button"
                    aria-expanded={esAbierto}
                    onClick={() => setAbierto(esAbierto ? null : e.id)}
                    className={buttonVariants({ variant: 'contorno', size: 'sm' })}
                  >
                    {esAbierto ? 'Cerrar archivos' : 'Archivos'}
                  </button>
                )}
                {['EN_PROCESO', 'POR_VALIDAR', 'COMPLETADO'].includes(e.estado) && (
                  <Link
                    to={`/informe/${e.id}`}
                    aria-label={`Informe del estudio ${e.id}`}
                    className={buttonVariants({
                      variant: e.estado === 'EN_PROCESO' ? 'principal' : 'contorno',
                      size: 'sm',
                    })}
                  >
                    {e.estado === 'EN_PROCESO' ? 'Redactar informe' : 'Ver informe'}
                  </Link>
                )}
                {e.estado === 'EN_PROCESO' && (
                  <button
                    type="button"
                    disabled={ocupado}
                    onClick={() => void avanzar(e, 'enviar')}
                    className={buttonVariants({ variant: 'contorno', size: 'sm' })}
                  >
                    Enviar a validar
                  </button>
                )}
                {e.estado === 'POR_VALIDAR' &&
                  (perfil?.rol === 'tecnico' || perfil?.rol === 'dueno') && (
                    <button
                      type="button"
                      disabled={ocupado}
                      onClick={() => void avanzar(e, 'validar')}
                      className={buttonVariants({ variant: 'principal', size: 'sm' })}
                    >
                      Validar y completar
                    </button>
                  )}
              </div>
              {sinArchivos && (e.estado === 'EN_PROCESO' || e.estado === 'POR_VALIDAR') && (
                <p className="mt-2 font-medium text-estado-validar-fg">
                  Suba un archivo, o redacte el informe con su conclusión, antes de enviar a
                  validar.
                </p>
              )}
              {esAbierto && (
                <div className="mt-3 space-y-3 border-t pt-3">
                  {(e.estado === 'EN_PROCESO' || e.estado === 'POR_VALIDAR') && (
                    <CargaArchivos estudioId={e.id} onSubido={recargar} />
                  )}
                  <h2 className="font-medium">Archivos del estudio</h2>
                  <ArchivosEstudio estudioId={e.id} version={version} />
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
