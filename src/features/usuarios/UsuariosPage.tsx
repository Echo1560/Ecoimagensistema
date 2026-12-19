import { useEffect, useState, type FormEvent } from 'react'
import { mensajeDeError } from '@/lib/errores'
import { useAuth } from '@/features/auth/auth-context'
import { ETIQUETA_ROL, esRol, type Perfil } from '@/features/auth/permisos'
import {
  administrarUsuario,
  listarAreas,
  listarUsuarios,
  type AccionUsuario,
  type Area,
} from './api'

interface Formulario {
  id: string | null
  correo: string
  clave: string
  nombre: string
  rol: string
  area: string
  registro: string
}

const VACIO: Formulario = {
  id: null,
  correo: '',
  clave: '',
  nombre: '',
  rol: 'recepcion',
  area: '',
  registro: '',
}

const CLASE_CAMPO = 'w-full rounded border px-3 py-2'

export function UsuariosPage() {
  const { perfil: yo } = useAuth()
  const [usuarios, setUsuarios] = useState<Perfil[]>([])
  const [areas, setAreas] = useState<Area[]>([])
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')
  const [form, setForm] = useState<Formulario | null>(null)
  const [guardando, setGuardando] = useState(false)

  const [version, setVersion] = useState(0)

  useEffect(() => {
    let vigente = true
    Promise.all([listarUsuarios(), listarAreas()])
      .then(([u, a]) => {
        if (!vigente) return
        setUsuarios(u)
        setAreas(a)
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

  const cargar = () => setVersion((v) => v + 1)

  async function ejecutar(accion: AccionUsuario): Promise<boolean> {
    setError('')
    try {
      await administrarUsuario(accion)
      cargar()
      return true
    } catch (e) {
      setError(mensajeDeError(e))
      return false
    }
  }

  async function guardar(e: FormEvent) {
    e.preventDefault()
    if (!form) return
    const datos = {
      nombre: form.nombre,
      rol: form.rol,
      area: form.rol === 'tecnico' ? form.area || null : null,
      registro_profesional: form.registro || null,
    }
    setGuardando(true)
    const ok = await ejecutar(
      form.id
        ? { accion: 'editar', id: form.id, ...datos }
        : { accion: 'crear', correo: form.correo, clave: form.clave, ...datos },
    )
    setGuardando(false)
    if (ok) setForm(null)
  }

  function editar(u: Perfil) {
    setForm({
      id: u.id,
      correo: '',
      clave: '',
      nombre: u.nombre,
      rol: u.rol,
      area: u.area ?? '',
      registro: u.registro_profesional ?? '',
    })
  }

  function cambiar<K extends keyof Formulario>(campo: K, valor: Formulario[K]) {
    setForm((f) => (f ? { ...f, [campo]: valor } : f))
  }

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Usuarios</h1>
        <button
          type="button"
          onClick={() => setForm({ ...VACIO })}
          className="rounded bg-primary px-3 py-2 text-sm font-medium text-primary-foreground"
        >
          Nuevo usuario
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
          aria-label={form.id ? 'Editar usuario' : 'Nuevo usuario'}
          className="grid max-w-xl gap-3 rounded-lg border bg-surface p-4"
        >
          <h2 className="font-semibold">{form.id ? 'Editar usuario' : 'Nuevo usuario'}</h2>
          {!form.id && (
            <>
              <label className="space-y-1 text-sm font-medium">
                Correo
                <input
                  type="email"
                  required
                  value={form.correo}
                  onChange={(e) => cambiar('correo', e.target.value)}
                  className={CLASE_CAMPO}
                />
              </label>
              <label className="space-y-1 text-sm font-medium">
                Contraseña inicial (mínimo 8 caracteres)
                <input
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={form.clave}
                  onChange={(e) => cambiar('clave', e.target.value)}
                  className={CLASE_CAMPO}
                />
              </label>
            </>
          )}
          <label className="space-y-1 text-sm font-medium">
            Nombre completo
            <input
              required
              maxLength={120}
              value={form.nombre}
              onChange={(e) => cambiar('nombre', e.target.value)}
              className={CLASE_CAMPO}
            />
          </label>
          <label className="space-y-1 text-sm font-medium">
            Rol
            <select
              value={form.rol}
              onChange={(e) => cambiar('rol', e.target.value)}
              disabled={form.id === yo?.id}
              className={CLASE_CAMPO}
            >
              {(Object.keys(ETIQUETA_ROL) as (keyof typeof ETIQUETA_ROL)[]).map((r) => (
                <option key={r} value={r}>
                  {ETIQUETA_ROL[r]}
                </option>
              ))}
            </select>
          </label>
          {form.rol === 'tecnico' && (
            <label className="space-y-1 text-sm font-medium">
              Área
              <select
                required
                value={form.area}
                onChange={(e) => cambiar('area', e.target.value)}
                className={CLASE_CAMPO}
              >
                <option value="">Seleccione un área</option>
                {areas.map((a) => (
                  <option key={a.codigo} value={a.codigo}>
                    {a.nombre}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="space-y-1 text-sm font-medium">
            Registro profesional (opcional)
            <input
              maxLength={60}
              value={form.registro}
              onChange={(e) => cambiar('registro', e.target.value)}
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
                <th className="p-2">Rol</th>
                <th className="p-2">Área</th>
                <th className="p-2">Estado</th>
                <th className="p-2">
                  <span className="sr-only">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {usuarios.map((u) => (
                <tr key={u.id} className="border-b last:border-0">
                  <td className="p-2">{u.nombre}</td>
                  <td className="p-2">{esRol(u.rol) ? ETIQUETA_ROL[u.rol] : u.rol}</td>
                  <td className="p-2">{areas.find((a) => a.codigo === u.area)?.nombre ?? '—'}</td>
                  <td className="p-2">{u.activo ? 'Activo' : 'Desactivado'}</td>
                  <td className="space-x-2 p-2 text-right">
                    <button
                      type="button"
                      onClick={() => editar(u)}
                      aria-label={`Editar a ${u.nombre}`}
                      className="rounded border px-2 py-1"
                    >
                      Editar
                    </button>
                    {u.id !== yo?.id && (
                      <button
                        type="button"
                        onClick={() =>
                          void ejecutar({ accion: u.activo ? 'desactivar' : 'activar', id: u.id })
                        }
                        aria-label={`${u.activo ? 'Desactivar' : 'Activar'} a ${u.nombre}`}
                        className="rounded border px-2 py-1"
                      >
                        {u.activo ? 'Desactivar' : 'Activar'}
                      </button>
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
