import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { mensajeDeError } from '@/lib/errores'
import { aMonto, formatearUSD, sumar } from '@/lib/dinero'
import { Button } from '@/components/ui/button'
import { guardarPerfil, listarPerfiles, type PerfilExamen, type Servicio } from './api'

interface Props {
  servicios: Servicio[]
  esAdmin: boolean
}

interface Formulario {
  id: number | null
  nombre: string
  activo: boolean
  seleccion: Set<number>
}

const CLASE_CAMPO = 'w-full rounded border px-3 py-2'

function totalPerfil(p: PerfilExamen): string {
  return formatearUSD(sumar(...p.servicios.filter((s) => s.activo).map((s) => aMonto(s.precio))))
}

/** Perfiles de laboratorio: agrupan servicios; cada uno conserva su precio. */
export function PerfilesCatalogo({ servicios, esAdmin }: Props) {
  const [perfiles, setPerfiles] = useState<PerfilExamen[]>([])
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')
  const [form, setForm] = useState<Formulario | null>(null)
  const [filtro, setFiltro] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let vigente = true
    listarPerfiles()
      .then((p) => {
        if (!vigente) return
        setPerfiles(p)
        setError('')
      })
      .catch((e: unknown) => {
        if (vigente) setError(mensajeDeError(e))
      })
      .finally(() => {
        if (vigente) setCargando(false)
      })
    return () => {
      vigente = false
    }
  }, [version])

  const visibles = esAdmin ? perfiles : perfiles.filter((p) => p.activo)

  // Un servicio desactivado solo se ofrece si ya está en el perfil (la BD no deja agregarlo).
  const opciones = useMemo(() => {
    const q = filtro.trim().toLowerCase()
    return servicios.filter(
      (s) =>
        (s.activo || form?.seleccion.has(s.id)) &&
        (!q || s.nombre.toLowerCase().includes(q) || s.codigo.toLowerCase().includes(q)),
    )
  }, [servicios, filtro, form])

  function editar(p: PerfilExamen) {
    setError('')
    setFiltro('')
    setForm({
      id: p.id,
      nombre: p.nombre,
      activo: p.activo,
      seleccion: new Set(p.servicios.map((s) => s.id)),
    })
  }

  function alternarServicio(id: number) {
    setForm((f) => {
      if (!f) return f
      const seleccion = new Set(f.seleccion)
      if (seleccion.has(id)) seleccion.delete(id)
      else seleccion.add(id)
      return { ...f, seleccion }
    })
  }

  async function guardar(e: FormEvent) {
    e.preventDefault()
    if (!form) return
    const nombre = form.nombre.trim()
    if (nombre === '' || nombre.length > 80) {
      setError('El nombre del perfil es obligatorio y admite hasta 80 caracteres.')
      return
    }
    if (form.seleccion.size === 0) {
      setError('Elija al menos un servicio para el perfil.')
      return
    }
    if (form.seleccion.size > 50) {
      setError('Un perfil admite hasta 50 servicios.')
      return
    }
    setGuardando(true)
    setError('')
    try {
      await guardarPerfil({
        id: form.id,
        nombre,
        activo: form.activo,
        servicios: [...form.seleccion],
      })
      setForm(null)
      setVersion((v) => v + 1)
    } catch (err) {
      setError(mensajeDeError(err))
    } finally {
      setGuardando(false)
    }
  }

  return (
    <section aria-labelledby="titulo-perfiles" className="space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <h2 id="titulo-perfiles" className="text-xl font-semibold">
            Perfiles de laboratorio
          </h2>
          <p className="text-sm text-muted-foreground">
            Un perfil agrupa servicios; cada uno conserva su precio y el total es la suma.
          </p>
        </div>
        {esAdmin && (
          <Button
            type="button"
            onClick={() => {
              setError('')
              setFiltro('')
              setForm({ id: null, nombre: '', activo: true, seleccion: new Set() })
            }}
          >
            Nuevo perfil
          </Button>
        )}
      </div>

      {error && (
        <p
          role="alert"
          className="rounded border border-destructive/40 bg-error p-3 text-sm text-error-fg"
        >
          {error}
        </p>
      )}

      {esAdmin && form && (
        <form
          onSubmit={(e) => void guardar(e)}
          aria-label={form.id === null ? 'Nuevo perfil' : 'Editar perfil'}
          className="grid max-w-xl gap-3 rounded-lg border bg-surface p-4"
        >
          <h3 className="font-semibold">{form.id === null ? 'Nuevo perfil' : 'Editar perfil'}</h3>
          <label className="space-y-1 text-sm font-medium">
            Nombre del perfil
            <input
              required
              maxLength={80}
              value={form.nombre}
              onChange={(e) => setForm({ ...form, nombre: e.target.value })}
              className={CLASE_CAMPO}
            />
          </label>
          <label className="flex items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              checked={form.activo}
              onChange={(e) => setForm({ ...form, activo: e.target.checked })}
            />
            Activo (se ofrece en Recepción)
          </label>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">
              Servicios del perfil ({form.seleccion.size})
            </legend>
            <input
              type="search"
              aria-label="Buscar servicio para el perfil"
              placeholder="Buscar por nombre o código"
              value={filtro}
              onChange={(e) => setFiltro(e.target.value)}
              className={CLASE_CAMPO}
            />
            <ul className="max-h-60 divide-y overflow-y-auto rounded border">
              {opciones.length === 0 && (
                <li className="p-2 text-sm text-muted-foreground">
                  No hay servicios que coincidan.
                </li>
              )}
              {opciones.map((s) => (
                <li key={s.id}>
                  <label className="flex items-center gap-2 px-3 py-1.5 text-sm">
                    <input
                      type="checkbox"
                      checked={form.seleccion.has(s.id)}
                      onChange={() => alternarServicio(s.id)}
                    />
                    <span className="font-mono text-xs">{s.codigo}</span>
                    <span className="flex-1">
                      {s.nombre}
                      {!s.activo && ' (desactivado)'}
                    </span>
                    <span>{formatearUSD(aMonto(s.precio))}</span>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
          <div className="flex gap-2">
            <Button type="submit" disabled={guardando}>
              {guardando ? 'Guardando…' : 'Guardar perfil'}
            </Button>
            <Button type="button" variant="contorno" onClick={() => setForm(null)}>
              Cancelar
            </Button>
          </div>
        </form>
      )}

      {cargando ? (
        <p role="status">Cargando perfiles…</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border bg-surface">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Perfiles de laboratorio</caption>
            <thead className="border-b bg-muted">
              <tr>
                <th className="p-2">Perfil</th>
                <th className="p-2">Servicios</th>
                <th className="p-2 text-right">Total</th>
                {esAdmin && <th className="p-2">Estado</th>}
                {esAdmin && (
                  <th className="p-2">
                    <span className="sr-only">Acciones</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {visibles.length === 0 && (
                <tr>
                  <td colSpan={esAdmin ? 5 : 3} className="p-3 text-muted-foreground">
                    No hay perfiles.
                  </td>
                </tr>
              )}
              {visibles.map((p) => (
                <tr key={p.id} className="border-b last:border-0">
                  <td className="p-2 font-medium">{p.nombre}</td>
                  <td className="p-2">{p.servicios.map((s) => s.nombre).join(', ')}</td>
                  <td className="p-2 text-right">{totalPerfil(p)}</td>
                  {esAdmin && <td className="p-2">{p.activo ? 'Activo' : 'Inactivo'}</td>}
                  {esAdmin && (
                    <td className="p-2 text-right">
                      <Button
                        type="button"
                        variant="contorno"
                        size="sm"
                        aria-label={`Editar perfil ${p.nombre}`}
                        onClick={() => editar(p)}
                      >
                        Editar
                      </Button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
