import { useEffect, useState, type FormEvent } from 'react'
import { mensajeDeError } from '@/lib/errores'
import {
  actualizarProveedor,
  cambiarActivoProveedor,
  crearProveedor,
  listarProveedores,
  type Proveedor,
} from './api'

interface Formulario {
  id: number | null
  nombre: string
  ruc: string
  telefono: string
  correo: string
  contacto: string
}

const VACIO: Formulario = { id: null, nombre: '', ruc: '', telefono: '', correo: '', contacto: '' }
const CLASE_CAMPO = 'w-full rounded border px-3 py-2'

export function ProveedoresPage() {
  const [proveedores, setProveedores] = useState<Proveedor[]>([])
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')
  const [form, setForm] = useState<Formulario | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let vigente = true
    listarProveedores()
      .then((p) => {
        if (!vigente) return
        setProveedores(p)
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

  function cambiar<K extends keyof Formulario>(campo: K, valor: Formulario[K]) {
    setForm((f) => (f ? { ...f, [campo]: valor } : f))
  }

  async function guardar(e: FormEvent) {
    e.preventDefault()
    if (!form) return
    const vacioANulo = (v: string) => v.trim() || null
    const datos = {
      nombre: form.nombre.trim(),
      ruc: vacioANulo(form.ruc),
      telefono: vacioANulo(form.telefono),
      correo: vacioANulo(form.correo),
      contacto: vacioANulo(form.contacto),
    }
    setGuardando(true)
    setError('')
    try {
      if (form.id === null) {
        await crearProveedor({ ...datos, activo: true })
      } else {
        const actual = proveedores.find((p) => p.id === form.id)
        await actualizarProveedor(form.id, { ...datos, activo: actual?.activo ?? true })
      }
      setForm(null)
      setVersion((v) => v + 1)
    } catch (err) {
      setError(mensajeDeError(err))
    } finally {
      setGuardando(false)
    }
  }

  async function alternar(p: Proveedor) {
    setError('')
    try {
      await cambiarActivoProveedor(p.id, !p.activo)
      setVersion((v) => v + 1)
    } catch (err) {
      setError(mensajeDeError(err))
    }
  }

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Proveedores</h1>
        <button
          type="button"
          onClick={() => setForm({ ...VACIO })}
          className="rounded bg-primary px-3 py-2 text-sm font-medium text-primary-foreground"
        >
          Nuevo proveedor
        </button>
      </div>

      {error && (
        <p
          role="alert"
          className="rounded border border-destructive/40 bg-error p-3 text-sm text-error-fg"
        >
          {error}
        </p>
      )}

      {form && (
        <form
          onSubmit={(e) => void guardar(e)}
          aria-label={form.id ? 'Editar proveedor' : 'Nuevo proveedor'}
          className="grid max-w-xl gap-3 rounded-lg border bg-surface p-4"
        >
          <h2 className="font-semibold">{form.id ? 'Editar proveedor' : 'Nuevo proveedor'}</h2>
          <label className="space-y-1 text-sm font-medium">
            Nombre
            <input
              required
              maxLength={120}
              value={form.nombre}
              onChange={(e) => cambiar('nombre', e.target.value)}
              className={CLASE_CAMPO}
            />
          </label>
          <label className="space-y-1 text-sm font-medium">
            RUC (13 dígitos, opcional)
            <input
              inputMode="numeric"
              pattern="[0-9]{13}"
              title="El RUC tiene 13 dígitos"
              maxLength={13}
              value={form.ruc}
              onChange={(e) => cambiar('ruc', e.target.value)}
              className={CLASE_CAMPO}
            />
          </label>
          <label className="space-y-1 text-sm font-medium">
            Teléfono (opcional)
            <input
              maxLength={30}
              value={form.telefono}
              onChange={(e) => cambiar('telefono', e.target.value)}
              className={CLASE_CAMPO}
            />
          </label>
          <label className="space-y-1 text-sm font-medium">
            Correo (opcional)
            <input
              type="email"
              maxLength={120}
              value={form.correo}
              onChange={(e) => cambiar('correo', e.target.value)}
              className={CLASE_CAMPO}
            />
          </label>
          <label className="space-y-1 text-sm font-medium">
            Contacto (opcional)
            <input
              maxLength={120}
              value={form.contacto}
              onChange={(e) => cambiar('contacto', e.target.value)}
              className={CLASE_CAMPO}
            />
          </label>
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={guardando}
              className="rounded bg-primary px-3 py-2 text-sm font-medium text-primary-foreground disabled:opacity-60"
            >
              {guardando ? 'Guardando…' : 'Guardar'}
            </button>
            <button
              type="button"
              onClick={() => setForm(null)}
              className="rounded border px-3 py-2 text-sm font-medium"
            >
              Cancelar
            </button>
          </div>
        </form>
      )}

      {cargando ? (
        <p role="status">Cargando…</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border bg-surface">
          <table className="w-full text-left text-sm">
            <thead className="border-b bg-muted">
              <tr>
                <th className="p-2">Nombre</th>
                <th className="p-2">RUC</th>
                <th className="p-2">Teléfono</th>
                <th className="p-2">Contacto</th>
                <th className="p-2">Estado</th>
                <th className="p-2">
                  <span className="sr-only">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {proveedores.map((p) => (
                <tr key={p.id} className="border-b last:border-0">
                  <td className="p-2">{p.nombre}</td>
                  <td className="p-2">{p.ruc ?? '—'}</td>
                  <td className="p-2">{p.telefono ?? '—'}</td>
                  <td className="p-2">{p.contacto ?? '—'}</td>
                  <td className="p-2">{p.activo ? 'Activo' : 'Desactivado'}</td>
                  <td className="space-x-2 p-2 text-right">
                    <button
                      type="button"
                      onClick={() =>
                        setForm({
                          id: p.id,
                          nombre: p.nombre,
                          ruc: p.ruc ?? '',
                          telefono: p.telefono ?? '',
                          correo: p.correo ?? '',
                          contacto: p.contacto ?? '',
                        })
                      }
                      aria-label={`Editar a ${p.nombre}`}
                      className="rounded border px-2 py-1"
                    >
                      Editar
                    </button>
                    <button
                      type="button"
                      onClick={() => void alternar(p)}
                      aria-label={`${p.activo ? 'Desactivar' : 'Activar'} a ${p.nombre}`}
                      className="rounded border px-2 py-1"
                    >
                      {p.activo ? 'Desactivar' : 'Activar'}
                    </button>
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
