import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { buttonVariants } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { listarServicios, type Servicio } from '@/features/catalogo/api'
import { mensajeDeError } from '@/lib/errores'
import {
  actualizarPlantilla,
  cambiarActivaPlantilla,
  crearPlantilla,
  listarPlantillas,
  type PlantillaInforme,
  type SeccionInforme,
} from './api'

const BOTON = buttonVariants({ variant: 'contorno', size: 'sm' })
const BOTON_PRIMARIO = buttonVariants({ variant: 'principal', size: 'sm' })
const AREAS = [
  { codigo: 'ECO', nombre: 'Ecografía' },
  { codigo: 'RX', nombre: 'Rayos X' },
  { codigo: 'DEN', nombre: 'Dental' },
] as const

interface Borrador {
  id: number | null
  area: string
  servicioId: string
  nombre: string
  titulo: string
  secciones: SeccionInforme[]
  conclusion: string
  activo: boolean
}

const NUEVA: Borrador = {
  id: null,
  area: 'ECO',
  servicioId: '',
  nombre: '',
  titulo: '',
  secciones: [{ titulo: '', texto: '' }],
  conclusion: '',
  activo: true,
}

function aBorrador(p: PlantillaInforme): Borrador {
  return {
    id: p.id,
    area: p.area,
    servicioId: p.servicio_id === null ? '' : String(p.servicio_id),
    nombre: p.nombre,
    titulo: p.titulo,
    secciones: p.secciones.map((s) => ({ ...s })),
    conclusion: p.conclusion,
    activo: p.activo,
  }
}

/** Gestión de plantillas de informe de Ecografía, Rayos X y Dental, sin tocar código (TITA-253). */
export function PlantillasInformePage() {
  const [plantillas, setPlantillas] = useState<PlantillaInforme[] | null>(null)
  const [servicios, setServicios] = useState<Servicio[]>([])
  const [editando, setEditando] = useState<Borrador | null>(null)
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let vigente = true
    Promise.all([listarPlantillas(), listarServicios()])
      .then(([p, s]) => {
        if (!vigente) return
        setPlantillas(p)
        setServicios(s)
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

  async function ejecutar(accion: () => Promise<string>) {
    setOcupado(true)
    setError('')
    setAviso('')
    try {
      setAviso(await accion())
      recargar()
    } catch (e) {
      setError(mensajeDeError(e))
    } finally {
      setOcupado(false)
    }
  }

  function guardar(ev: FormEvent) {
    ev.preventDefault()
    if (!editando) return
    const b = editando
    const datos = {
      servicio_id: b.servicioId === '' ? null : Number(b.servicioId),
      nombre: b.nombre.trim(),
      titulo: b.titulo.trim(),
      secciones: b.secciones.map((s) => ({ titulo: s.titulo.trim(), texto: s.texto })),
      conclusion: b.conclusion,
      activo: b.activo,
    }
    void ejecutar(async () => {
      if (b.id === null) await crearPlantilla({ ...datos, area: b.area })
      else await actualizarPlantilla(b.id, datos)
      setEditando(null)
      return 'Plantilla guardada.'
    })
  }

  function cambiarSeccion(i: number, cambio: Partial<SeccionInforme>) {
    setEditando((b) =>
      b ? { ...b, secciones: b.secciones.map((s, j) => (j === i ? { ...s, ...cambio } : s)) } : b,
    )
  }

  const serviciosDelArea = servicios.filter((s) => s.area === editando?.area)

  return (
    <section aria-label="Plantillas de informe" className="mx-auto max-w-3xl space-y-3">
      <h1 className="text-2xl font-semibold">Plantillas de informe</h1>
      <p className="text-sm text-muted-foreground">
        Texto predefinido que el técnico completa al redactar el informe de Ecografía, Rayos X o
        Dental. Marque con ___ los datos por rellenar. Los informes ya firmados no cambian.
      </p>
      {aviso && (
        <p
          role="status"
          className="rounded-md bg-estado-completado p-2 text-sm text-estado-completado-fg"
        >
          {aviso}
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-md bg-error p-2 text-sm text-error-fg">
          {error}
        </p>
      )}
      {!editando && (
        <button type="button" className={BOTON_PRIMARIO} onClick={() => setEditando(NUEVA)}>
          Nueva plantilla
        </button>
      )}

      {editando && (
        <form
          onSubmit={guardar}
          aria-label={editando.id === null ? 'Nueva plantilla' : 'Editar plantilla'}
          className="space-y-3 rounded-lg border bg-card p-3"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="pl-area" className="block text-sm font-medium">
                Área
              </label>
              <select
                id="pl-area"
                value={editando.area}
                disabled={editando.id !== null}
                onChange={(ev) =>
                  setEditando({ ...editando, area: ev.target.value, servicioId: '' })
                }
                className="min-h-10 w-full rounded-md border bg-background px-2 text-sm"
              >
                {AREAS.map((a) => (
                  <option key={a.codigo} value={a.codigo}>
                    {a.nombre}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="pl-servicio" className="block text-sm font-medium">
                Servicio
              </label>
              <select
                id="pl-servicio"
                value={editando.servicioId}
                onChange={(ev) => setEditando({ ...editando, servicioId: ev.target.value })}
                className="min-h-10 w-full rounded-md border bg-background px-2 text-sm"
              >
                <option value="">Todos los servicios del área</option>
                {serviciosDelArea.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nombre}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="pl-nombre" className="block text-sm font-medium">
                Nombre de la plantilla
              </label>
              <Input
                id="pl-nombre"
                value={editando.nombre}
                maxLength={80}
                required
                onChange={(ev) => setEditando({ ...editando, nombre: ev.target.value })}
              />
            </div>
            <div>
              <label htmlFor="pl-titulo" className="block text-sm font-medium">
                Título del informe
              </label>
              <Input
                id="pl-titulo"
                value={editando.titulo}
                maxLength={150}
                required
                onChange={(ev) => setEditando({ ...editando, titulo: ev.target.value })}
              />
            </div>
          </div>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Secciones</legend>
            {editando.secciones.map((s, i) => (
              <div key={i} className="space-y-1 rounded-md border p-2">
                <label htmlFor={`pl-sec-t-${i}`} className="block text-sm">
                  Título de la sección {i + 1}
                </label>
                <Input
                  id={`pl-sec-t-${i}`}
                  value={s.titulo}
                  maxLength={120}
                  required
                  onChange={(ev) => cambiarSeccion(i, { titulo: ev.target.value })}
                />
                <label htmlFor={`pl-sec-x-${i}`} className="block text-sm">
                  Texto predefinido de la sección {i + 1}
                </label>
                <Textarea
                  id={`pl-sec-x-${i}`}
                  value={s.texto}
                  rows={2}
                  maxLength={4000}
                  onChange={(ev) => cambiarSeccion(i, { texto: ev.target.value })}
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    className={BOTON}
                    disabled={i === 0}
                    aria-label={`Subir la sección ${i + 1}`}
                    onClick={() =>
                      setEditando((b) => {
                        if (!b) return b
                        const l = [...b.secciones]
                        ;[l[i - 1], l[i]] = [l[i]!, l[i - 1]!]
                        return { ...b, secciones: l }
                      })
                    }
                  >
                    Subir
                  </button>
                  <button
                    type="button"
                    className={BOTON}
                    disabled={editando.secciones.length === 1}
                    aria-label={`Quitar la sección ${i + 1}`}
                    onClick={() =>
                      setEditando((b) =>
                        b ? { ...b, secciones: b.secciones.filter((_, j) => j !== i) } : b,
                      )
                    }
                  >
                    Quitar
                  </button>
                </div>
              </div>
            ))}
            <button
              type="button"
              className={BOTON}
              disabled={editando.secciones.length >= 30}
              onClick={() =>
                setEditando({
                  ...editando,
                  secciones: [...editando.secciones, { titulo: '', texto: '' }],
                })
              }
            >
              Agregar sección
            </button>
          </fieldset>

          <div>
            <label htmlFor="pl-conclusion" className="block text-sm font-medium">
              Conclusión predefinida (opcional)
            </label>
            <Textarea
              id="pl-conclusion"
              value={editando.conclusion}
              rows={2}
              maxLength={4000}
              onChange={(ev) => setEditando({ ...editando, conclusion: ev.target.value })}
            />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={editando.activo}
              onChange={(ev) => setEditando({ ...editando, activo: ev.target.checked })}
            />
            Activa (se ofrece al redactar informes)
          </label>
          <div className="flex gap-2">
            <button type="submit" disabled={ocupado} className={BOTON_PRIMARIO}>
              Guardar plantilla
            </button>
            <button type="button" className={BOTON} onClick={() => setEditando(null)}>
              Cancelar
            </button>
          </div>
        </form>
      )}

      {plantillas === null && !error && (
        <p className="text-sm text-muted-foreground">Cargando plantillas…</p>
      )}
      {plantillas?.length === 0 && <EmptyState titulo="No hay plantillas" />}
      {AREAS.map((a) => {
        const lista = plantillas?.filter((p) => p.area === a.codigo) ?? []
        if (lista.length === 0) return null
        return (
          <section key={a.codigo} aria-label={a.nombre} className="space-y-1">
            <h2 className="font-medium">{a.nombre}</h2>
            <ul className="space-y-1">
              {lista.map((p) => (
                <li
                  key={p.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card p-2 text-sm"
                >
                  <span>
                    <span className="font-medium">{p.nombre}</span>
                    {!p.activo && <span className="text-muted-foreground"> · Inactiva</span>}
                    {p.servicio_id !== null && (
                      <span className="text-muted-foreground">
                        {' '}
                        · {servicios.find((s) => s.id === p.servicio_id)?.nombre ?? 'Un servicio'}
                      </span>
                    )}
                  </span>
                  <span className="flex gap-2">
                    <button
                      type="button"
                      className={BOTON}
                      aria-label={`Editar ${p.nombre}`}
                      onClick={() => setEditando(aBorrador(p))}
                    >
                      Editar
                    </button>
                    <button
                      type="button"
                      className={BOTON}
                      disabled={ocupado}
                      aria-label={`${p.activo ? 'Desactivar' : 'Activar'} ${p.nombre}`}
                      onClick={() =>
                        void ejecutar(async () => {
                          await cambiarActivaPlantilla(p.id, !p.activo)
                          return p.activo ? 'Plantilla desactivada.' : 'Plantilla activada.'
                        })
                      }
                    >
                      {p.activo ? 'Desactivar' : 'Activar'}
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )
      })}
    </section>
  )
}
