import { esAdminONegocio } from '@/features/auth/permisos'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { mensajeDeError } from '@/lib/errores'
import { aMonto, esMontoValido, formatearUSD } from '@/lib/dinero'
import { useAuth } from '@/features/auth/auth-context'
import { listarAreas, type Area } from '@/features/usuarios/api'
import { PerfilesCatalogo } from './PerfilesCatalogo'
import {
  actualizarServicio,
  cambiarActivoServicio,
  crearServicio,
  listarServicios,
  type DatosServicio,
  type Servicio,
} from './api'

interface Formulario {
  id: number | null
  codigo: string
  nombre: string
  area: string
  precio: string
  tiempo_entrega: string
  horas: string
  activo: boolean
}

const VACIO: Formulario = {
  id: null,
  codigo: '',
  nombre: '',
  area: '',
  precio: '',
  tiempo_entrega: 'RUTINA',
  horas: '1',
  activo: true,
}

const CLASE_CAMPO = 'w-full rounded border px-3 py-2'
const ETIQUETA_ENTREGA: Record<string, string> = { RUTINA: 'Rutina', ESPECIAL: 'Especial' }

export function CatalogoPage() {
  const { perfil } = useAuth()
  const esAdmin = esAdminONegocio(perfil?.rol)
  const [servicios, setServicios] = useState<Servicio[]>([])
  const [areas, setAreas] = useState<Area[]>([])
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')
  const [busqueda, setBusqueda] = useState('')
  const [filtroArea, setFiltroArea] = useState('')
  const [form, setForm] = useState<Formulario | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let vigente = true
    Promise.all([listarServicios(), listarAreas()])
      .then(([s, a]) => {
        if (!vigente) return
        setServicios(s)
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

  const recargar = () => setVersion((v) => v + 1)

  const visibles = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    return servicios.filter(
      (s) =>
        (esAdmin || s.activo) &&
        (!filtroArea || s.area === filtroArea) &&
        (!q || s.nombre.toLowerCase().includes(q) || s.codigo.toLowerCase().includes(q)),
    )
  }, [servicios, busqueda, filtroArea, esAdmin])

  const nombreArea = (codigo: string) => areas.find((a) => a.codigo === codigo)?.nombre ?? codigo

  function cambiar<K extends keyof Formulario>(campo: K, valor: Formulario[K]) {
    setForm((f) => (f ? { ...f, [campo]: valor } : f))
  }

  function editar(s: Servicio) {
    setError('')
    setForm({
      id: s.id,
      codigo: s.codigo,
      nombre: s.nombre,
      area: s.area,
      precio: aMonto(s.precio),
      tiempo_entrega: s.tiempo_entrega,
      horas: String(s.horas_estimadas),
      activo: s.activo,
    })
  }

  async function guardar(e: FormEvent) {
    e.preventDefault()
    if (!form) return
    const precio = form.precio.trim()
    const horas = Number(form.horas)
    if (!esMontoValido(precio) || precio.startsWith('-')) {
      setError('El precio debe ser un monto válido con hasta 2 decimales, por ejemplo 12.50.')
      return
    }
    if (!Number.isInteger(horas) || horas < 1 || horas > 720) {
      setError('Las horas estimadas deben ser un número entero entre 1 y 720.')
      return
    }
    const datos: DatosServicio = {
      codigo: form.codigo.trim().toUpperCase(),
      nombre: form.nombre.trim(),
      area: form.area,
      precio,
      tiempo_entrega: form.tiempo_entrega,
      horas_estimadas: horas,
      activo: form.activo,
    }
    setGuardando(true)
    setError('')
    try {
      if (form.id === null) await crearServicio(datos)
      else await actualizarServicio(form.id, datos)
      setForm(null)
      recargar()
    } catch (err) {
      setError(mensajeDeError(err))
    } finally {
      setGuardando(false)
    }
  }

  async function alternar(s: Servicio) {
    setError('')
    try {
      await cambiarActivoServicio(s.id, !s.activo)
      recargar()
    } catch (err) {
      setError(mensajeDeError(err))
    }
  }

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Catálogo de servicios</h1>
        {esAdmin && (
          <button
            type="button"
            onClick={() => setForm({ ...VACIO, area: areas[0]?.codigo ?? '' })}
            className="rounded bg-primary px-3 py-2 text-sm font-medium text-primary-foreground"
          >
            Nuevo servicio
          </button>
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
          aria-label={form.id === null ? 'Nuevo servicio' : 'Editar servicio'}
          className="grid max-w-xl gap-3 rounded-lg border bg-surface p-4"
        >
          <h2 className="font-semibold">
            {form.id === null ? 'Nuevo servicio' : 'Editar servicio'}
          </h2>
          <label className="space-y-1 text-sm font-medium">
            Código
            <input
              required
              maxLength={30}
              pattern="[A-Za-z0-9]+(-[A-Za-z0-9]+)*"
              title="Letras y números separados por guiones, por ejemplo ECO-ABD"
              value={form.codigo}
              onChange={(e) => cambiar('codigo', e.target.value)}
              className={CLASE_CAMPO}
            />
          </label>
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
          <label className="space-y-1 text-sm font-medium">
            Precio (USD)
            <input
              required
              inputMode="decimal"
              value={form.precio}
              onChange={(e) => cambiar('precio', e.target.value)}
              className={CLASE_CAMPO}
            />
          </label>
          <p className="-mt-2 text-xs text-muted-foreground">
            El nuevo precio se aplica solo a órdenes nuevas; las anteriores conservan el suyo.
          </p>
          <label className="space-y-1 text-sm font-medium">
            Tiempo de entrega
            <select
              value={form.tiempo_entrega}
              onChange={(e) => cambiar('tiempo_entrega', e.target.value)}
              className={CLASE_CAMPO}
            >
              <option value="RUTINA">Rutina</option>
              <option value="ESPECIAL">Especial</option>
            </select>
          </label>
          <label className="space-y-1 text-sm font-medium">
            Horas estimadas de entrega
            <input
              required
              type="number"
              min={1}
              max={720}
              step={1}
              value={form.horas}
              onChange={(e) => cambiar('horas', e.target.value)}
              className={CLASE_CAMPO}
            />
          </label>
          <label className="flex items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              checked={form.activo}
              onChange={(e) => cambiar('activo', e.target.checked)}
            />
            Activo (se ofrece en órdenes nuevas)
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

      <div className="flex flex-wrap gap-3">
        <label className="text-sm font-medium">
          <span className="sr-only">Buscar servicio</span>
          <input
            type="search"
            placeholder="Buscar por nombre o código"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            className="w-72 rounded border px-3 py-2"
          />
        </label>
        <label className="text-sm font-medium">
          <span className="sr-only">Filtrar por área</span>
          <select
            value={filtroArea}
            onChange={(e) => setFiltroArea(e.target.value)}
            className="rounded border px-3 py-2"
          >
            <option value="">Todas las áreas</option>
            {areas.map((a) => (
              <option key={a.codigo} value={a.codigo}>
                {a.nombre}
              </option>
            ))}
          </select>
        </label>
      </div>

      {cargando ? (
        <p role="status">Cargando…</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border bg-surface">
          <table className="w-full text-left text-sm">
            <thead className="border-b bg-muted">
              <tr>
                <th className="p-2">Código</th>
                <th className="p-2">Servicio</th>
                <th className="p-2">Área</th>
                <th className="p-2 text-right">Precio</th>
                <th className="p-2">Entrega</th>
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
                  <td colSpan={esAdmin ? 7 : 5} className="p-3 text-muted-foreground">
                    No hay servicios que coincidan.
                  </td>
                </tr>
              )}
              {visibles.map((s) => (
                <tr key={s.id} className="border-b last:border-0">
                  <td className="p-2 font-mono text-xs">{s.codigo}</td>
                  <td className="p-2">{s.nombre}</td>
                  <td className="p-2">{nombreArea(s.area)}</td>
                  <td className="p-2 text-right">{formatearUSD(s.precio)}</td>
                  <td className="p-2">
                    {ETIQUETA_ENTREGA[s.tiempo_entrega] ?? s.tiempo_entrega} · {s.horas_estimadas} h
                  </td>
                  {esAdmin && <td className="p-2">{s.activo ? 'Activo' : 'Inactivo'}</td>}
                  {esAdmin && (
                    <td className="space-x-2 p-2 text-right">
                      <button
                        type="button"
                        onClick={() => editar(s)}
                        aria-label={`Editar ${s.nombre}`}
                        className="rounded border px-2 py-1"
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        onClick={() => void alternar(s)}
                        aria-label={`${s.activo ? 'Desactivar' : 'Activar'} ${s.nombre}`}
                        className="rounded border px-2 py-1"
                      >
                        {s.activo ? 'Desactivar' : 'Activar'}
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <PerfilesCatalogo servicios={servicios} esAdmin={esAdmin} />
    </section>
  )
}
