import { Link } from 'react-router-dom'
import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '@/features/auth/auth-context'
import { mensajeDeError } from '@/lib/errores'
import { cambiarEstado, listarEstudiosTrabajo, validarEstudio, type EstudioTrabajo } from './api'
import { ETIQUETA_ESTADO_ESTUDIO } from './bandeja'
import { ArchivosEstudio } from './ArchivosEstudio'
import { CargaArchivos } from './CargaArchivos'

/** Lista de trabajo del técnico: subir los informes del estudio y avanzar su estado (M3-05). */
export function EstudiosPage() {
  const { perfil } = useAuth()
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
      setAviso(
        accion === 'iniciar'
          ? 'Estudio en proceso.'
          : accion === 'enviar'
            ? 'Estudio enviado a validar.'
            : 'Estudio validado y completado.',
      )
      if (accion === 'validar') setAbierto(null)
      recargar()
    } catch (err) {
      setError(mensajeDeError(err))
    } finally {
      setOcupado(false)
    }
  }

  return (
    <section aria-label="Estudios" className="mx-auto max-w-3xl space-y-3">
      <h1 className="text-2xl font-semibold">Estudios</h1>
      {aviso && (
        <p role="status" className="rounded border border-emerald-300 bg-emerald-50 p-2 text-sm">
          {aviso}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      {estudios === null && !error && <p className="text-sm text-slate-600">Cargando estudios…</p>}
      {estudios?.length === 0 && (
        <p className="text-sm text-slate-600">No hay estudios por atender.</p>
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
              className="rounded border bg-surface p-3 text-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">
                  {e.servicio?.nombre ?? 'Estudio'} · {e.orden?.codigo}
                </span>
                <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium">
                  {ETIQUETA_ESTADO_ESTUDIO[e.estado] ?? e.estado}
                </span>
              </div>
              <p className="text-slate-600">
                {paciente
                  ? `${paciente.apellidos} ${paciente.nombres} · ${paciente.identificacion}`
                  : ''}
                {` · Compromiso ${e.fecha_compromiso}`}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {e.orden && (
                  <Link
                    to={`/pacientes/${e.orden.paciente_id}/historial`}
                    state={{ origen: '/estudios' }}
                    aria-label={`Historial del paciente del estudio ${e.id}`}
                    className="rounded border px-3 py-1 font-medium hover:bg-slate-100"
                  >
                    Historial del paciente
                  </Link>
                )}
                {e.estado === 'PENDIENTE' && (
                  <button
                    type="button"
                    disabled={ocupado}
                    onClick={() => void avanzar(e, 'iniciar')}
                    className="rounded border px-3 py-1 font-medium hover:bg-slate-100 disabled:opacity-50"
                  >
                    Iniciar
                  </button>
                )}
                {e.estado !== 'PENDIENTE' && (
                  <button
                    type="button"
                    aria-expanded={esAbierto}
                    onClick={() => setAbierto(esAbierto ? null : e.id)}
                    className="rounded border px-3 py-1 font-medium hover:bg-slate-100"
                  >
                    {esAbierto ? 'Cerrar archivos' : 'Archivos'}
                  </button>
                )}
                {e.estado === 'EN_PROCESO' && (
                  <button
                    type="button"
                    disabled={ocupado || sinArchivos}
                    onClick={() => void avanzar(e, 'enviar')}
                    className="rounded border px-3 py-1 font-medium hover:bg-slate-100 disabled:opacity-50"
                  >
                    Enviar a validar
                  </button>
                )}
                {e.estado === 'POR_VALIDAR' && perfil?.rol === 'tecnico' && (
                  <button
                    type="button"
                    disabled={ocupado || sinArchivos}
                    onClick={() => void avanzar(e, 'validar')}
                    className="rounded bg-slate-900 px-3 py-1 font-medium text-white disabled:opacity-50"
                  >
                    Validar y completar
                  </button>
                )}
              </div>
              {sinArchivos && (e.estado === 'EN_PROCESO' || e.estado === 'POR_VALIDAR') && (
                <p className="mt-2 text-amber-800">
                  Suba al menos un archivo antes de enviar a validar.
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
