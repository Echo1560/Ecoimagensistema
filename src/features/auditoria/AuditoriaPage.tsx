import { useEffect, useMemo, useState } from 'react'
import { mensajeDeError } from '@/lib/errores'
import { listarUsuarios } from '@/features/usuarios/api'
import {
  LIMITE_FILAS,
  diferencias,
  formatearFechaHora,
  listarAccesos,
  listarAuditoria,
  valorATexto,
  type AccesoExpediente,
  type RegistroAuditoria,
} from './api'

const CLASE_CAMPO = 'rounded border px-3 py-2'
const ETIQUETA_ACCION: Record<string, string> = {
  INSERT: 'Creación',
  UPDATE: 'Modificación',
  DELETE: 'Eliminación',
}

type Vista = 'cambios' | 'accesos'

function DetalleCambio({ registro }: { registro: RegistroAuditoria }) {
  const cambios = diferencias(registro)
  return (
    <table className="w-full text-left text-xs">
      <thead>
        <tr className="text-muted-foreground">
          <th className="p-1">Campo</th>
          <th className="p-1">Antes</th>
          <th className="p-1">Después</th>
        </tr>
      </thead>
      <tbody>
        {cambios.map((c) => (
          <tr key={c.campo} className="border-t align-top">
            <td className="p-1 font-medium">{c.campo}</td>
            <td className="break-all p-1">{valorATexto(c.antes)}</td>
            <td className="break-all p-1">{valorATexto(c.despues)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** Visor de auditoría y de accesos a expedientes (Admin, RF-36 / RNF-08). */
export function AuditoriaPage() {
  const [vista, setVista] = useState<Vista>('cambios')
  const [usuarios, setUsuarios] = useState<Map<string, string>>(new Map())
  const [tabla, setTabla] = useState('')
  const [pacienteId, setPacienteId] = useState('')
  const [usuarioId, setUsuarioId] = useState('')
  const [desde, setDesde] = useState('')
  const [hasta, setHasta] = useState('')
  const [cambios, setCambios] = useState<RegistroAuditoria[]>([])
  const [accesos, setAccesos] = useState<AccesoExpediente[]>([])
  const [abierto, setAbierto] = useState<number | null>(null)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')

  const rangoValido = desde === '' || hasta === '' || desde <= hasta

  useEffect(() => {
    let vigente = true
    listarUsuarios()
      .then((l) => {
        if (vigente) setUsuarios(new Map(l.map((u) => [u.id, u.nombre])))
      })
      .catch(() => {
        /* el filtro por usuario queda vacío; las filas muestran el identificador */
      })
    return () => {
      vigente = false
    }
  }, [])

  useEffect(() => {
    if (!rangoValido) return
    let vigente = true
    // eslint-disable-next-line react-hooks/set-state-in-effect -- indicador de carga
    setCargando(true)
    const consulta =
      vista === 'cambios'
        ? listarAuditoria({ tabla, usuarioId, desde, hasta }).then((r) => {
            if (vigente) setCambios(r)
          })
        : listarAccesos({ pacienteId, usuarioId, desde, hasta }).then((r) => {
            if (vigente) setAccesos(r)
          })
    consulta
      .then(() => {
        if (vigente) setError('')
      })
      .catch((e: unknown) => {
        if (!vigente) return
        setError(mensajeDeError(e))
        if (vista === 'cambios') setCambios([])
        else setAccesos([])
      })
      .finally(() => {
        if (vigente) setCargando(false)
      })
    return () => {
      vigente = false
    }
  }, [vista, tabla, pacienteId, usuarioId, desde, hasta, rangoValido])

  const nombreUsuario = useMemo(
    () => (id: string | null) => (id === null ? 'Sistema' : (usuarios.get(id) ?? id)),
    [usuarios],
  )
  const filas = vista === 'cambios' ? cambios : accesos

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Auditoría</h1>

      <div role="tablist" aria-label="Tipo de registro" className="flex gap-1">
        {(
          [
            ['cambios', 'Cambios en datos'],
            ['accesos', 'Accesos a expedientes'],
          ] as const
        ).map(([v, etiqueta]) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={vista === v}
            onClick={() => setVista(v)}
            className={`rounded px-3 py-1.5 text-sm ${vista === v ? 'bg-primary text-primary-foreground' : 'border hover:bg-accent'}`}
          >
            {etiqueta}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-end gap-3">
        {vista === 'cambios' ? (
          <label className="space-y-1 text-sm font-medium">
            Tabla
            <input
              type="text"
              className={`${CLASE_CAMPO} block`}
              placeholder="p. ej. servicio"
              value={tabla}
              onChange={(e) => setTabla(e.target.value)}
            />
          </label>
        ) : (
          <label className="space-y-1 text-sm font-medium">
            N.º de paciente
            <input
              type="number"
              min={1}
              className={`${CLASE_CAMPO} block w-36`}
              value={pacienteId}
              onChange={(e) => setPacienteId(e.target.value)}
            />
          </label>
        )}
        <label className="space-y-1 text-sm font-medium">
          Usuario
          <select
            className={`${CLASE_CAMPO} block`}
            value={usuarioId}
            onChange={(e) => setUsuarioId(e.target.value)}
          >
            <option value="">Todos</option>
            {[...usuarios.entries()].map(([id, nombre]) => (
              <option key={id} value={id}>
                {nombre}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-sm font-medium">
          Desde
          <input
            type="date"
            className={`${CLASE_CAMPO} block`}
            value={desde}
            onChange={(e) => setDesde(e.target.value)}
          />
        </label>
        <label className="space-y-1 text-sm font-medium">
          Hasta
          <input
            type="date"
            className={`${CLASE_CAMPO} block`}
            value={hasta}
            onChange={(e) => setHasta(e.target.value)}
          />
        </label>
      </div>

      {!rangoValido && (
        <p role="alert" className="text-sm text-destructive">
          La fecha «Desde» no puede ser posterior a «Hasta».
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {cargando && rangoValido && <p className="text-sm text-muted-foreground">Cargando…</p>}
      {!cargando && !error && rangoValido && filas.length === 0 && (
        <p className="text-sm text-muted-foreground">No hay registros con esos filtros.</p>
      )}
      {filas.length >= LIMITE_FILAS && (
        <p className="text-sm text-muted-foreground">
          Se muestran los {LIMITE_FILAS} más recientes. Use los filtros para acotar la búsqueda.
        </p>
      )}

      {vista === 'cambios' && cambios.length > 0 && (
        <div className="overflow-x-auto rounded-lg border bg-surface">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted">
              <tr>
                <th className="p-2">Fecha</th>
                <th className="p-2">Usuario</th>
                <th className="p-2">Tabla</th>
                <th className="p-2">Registro</th>
                <th className="p-2">Acción</th>
                <th className="p-2">Detalle</th>
              </tr>
            </thead>
            <tbody>
              {cambios.map((r) => (
                <tr key={r.id} className="border-t align-top">
                  <td className="p-2 whitespace-nowrap">{formatearFechaHora(r.fecha)}</td>
                  <td className="p-2">{nombreUsuario(r.usuario_id)}</td>
                  <td className="p-2">{r.tabla}</td>
                  <td className="p-2">{r.registro_id}</td>
                  <td className="p-2">{ETIQUETA_ACCION[r.accion] ?? r.accion}</td>
                  <td className="p-2">
                    <button
                      type="button"
                      aria-expanded={abierto === r.id}
                      onClick={() => setAbierto(abierto === r.id ? null : r.id)}
                      className="rounded border px-2 py-1 text-xs font-medium hover:bg-accent"
                    >
                      {abierto === r.id ? 'Ocultar' : 'Ver antes/después'}
                    </button>
                    {abierto === r.id && (
                      <div className="mt-2">
                        <DetalleCambio registro={r} />
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {vista === 'accesos' && accesos.length > 0 && (
        <div className="overflow-x-auto rounded-lg border bg-surface">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted">
              <tr>
                <th className="p-2">Fecha</th>
                <th className="p-2">Usuario</th>
                <th className="p-2">Paciente</th>
                <th className="p-2">Recurso consultado</th>
              </tr>
            </thead>
            <tbody>
              {accesos.map((a) => (
                <tr key={a.id} className="border-t">
                  <td className="p-2 whitespace-nowrap">{formatearFechaHora(a.fecha)}</td>
                  <td className="p-2">{nombreUsuario(a.usuario_id)}</td>
                  <td className="p-2">{a.paciente_id}</td>
                  <td className="p-2 break-all">{a.recurso}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
