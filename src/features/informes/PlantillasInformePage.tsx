import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowUp, FileText, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Aviso, AvisoReintentar } from '@/components/ui/aviso'
import { BarraFiltros } from '@/components/ui/barra-filtros'
import { Button } from '@/components/ui/button'
import { CabeceraPagina } from '@/components/ui/cabecera-pagina'
import { Campo } from '@/components/ui/campo'
import { Casilla } from '@/components/ui/casilla'
import { DialogoFormulario, DosColumnas } from '@/components/ui/dialogo-formulario'
import { EmptyState } from '@/components/ui/empty-state'
import { EstadoCarga } from '@/components/ui/estado-carga'
import { Input } from '@/components/ui/input'
import { SelectNativo } from '@/components/ui/select-nativo'
import { Tabla } from '@/components/ui/tabla'
import { Textarea } from '@/components/ui/textarea'
import { listarServicios, type Servicio } from '@/features/catalogo/api'
import { useAlternarActivo } from '@/lib/alternarActivo'
import { mensajeDeError } from '@/lib/errores'
import { useFormularioDialogo } from '@/lib/formulario'
import { contar } from '@/lib/utils'
import {
  actualizarPlantilla,
  cambiarActivaPlantilla,
  crearPlantilla,
  listarPlantillas,
  type PlantillaInforme,
  type SeccionInforme,
} from './api'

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

const ordenArea = (codigo: string) => AREAS.findIndex((a) => a.codigo === codigo)

/** Gestión de plantillas de informe de Ecografía, Rayos X y Dental, sin tocar código (TITA-253). */
export function PlantillasInformePage() {
  const [plantillas, setPlantillas] = useState<PlantillaInforme[] | null>(null)
  const [servicios, setServicios] = useState<Servicio[]>([])
  const [errorCarga, setErrorCarga] = useState('')
  const [busqueda, setBusqueda] = useState('')
  const [filtroArea, setFiltroArea] = useState('')
  const [errorGuardar, setErrorGuardar] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [version, setVersion] = useState(0)
  const form = useFormularioDialogo(NUEVA)
  const editando = form.valores
  const recargar = useCallback(() => setVersion((v) => v + 1), [])
  const { alternar, errorAlternar, limpiarError } = useAlternarActivo(recargar)

  useEffect(() => {
    let vigente = true
    Promise.all([listarPlantillas(), listarServicios()])
      .then(([p, s]) => {
        if (!vigente) return
        setPlantillas(p)
        setServicios(s)
        setErrorCarga('')
      })
      .catch((e: unknown) => {
        if (vigente) setErrorCarga(mensajeDeError(e))
      })
    return () => {
      vigente = false
    }
  }, [version])

  const visibles = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    return (plantillas ?? [])
      .filter(
        (p) =>
          (!filtroArea || p.area === filtroArea) &&
          (!q || p.nombre.toLowerCase().includes(q) || p.titulo.toLowerCase().includes(q)),
      )
      .sort((a, b) => ordenArea(a.area) - ordenArea(b.area))
  }, [plantillas, busqueda, filtroArea])

  const hayFiltros = busqueda !== '' || filtroArea !== ''

  function limpiarFiltros() {
    setBusqueda('')
    setFiltroArea('')
  }

  function abrir(datos: Borrador) {
    limpiarError()
    setErrorGuardar('')
    form.abrir(datos)
  }

  async function guardar() {
    const b = editando
    const datos = {
      servicio_id: b.servicioId === '' ? null : Number(b.servicioId),
      nombre: b.nombre.trim(),
      titulo: b.titulo.trim(),
      secciones: b.secciones.map((s) => ({ titulo: s.titulo.trim(), texto: s.texto })),
      conclusion: b.conclusion,
      activo: b.activo,
    }
    setGuardando(true)
    setErrorGuardar('')
    try {
      if (b.id === null) await crearPlantilla({ ...datos, area: b.area })
      else await actualizarPlantilla(b.id, datos)
      form.cerrar()
      toast.success('Plantilla guardada.')
      recargar()
    } catch (e) {
      setErrorGuardar(mensajeDeError(e))
    } finally {
      setGuardando(false)
    }
  }

  const cambiarSeccion = (i: number, cambio: Partial<SeccionInforme>) =>
    form.cambiar({
      secciones: editando.secciones.map((s, j) => (j === i ? { ...s, ...cambio } : s)),
    })

  function subirSeccion(i: number) {
    const l = [...editando.secciones]
    ;[l[i - 1], l[i]] = [l[i]!, l[i - 1]!]
    form.cambiar({ secciones: l })
  }

  const serviciosDelArea = servicios.filter((s) => s.area === editando.area)

  return (
    <section aria-label="Plantillas de informe" className="space-y-4">
      <CabeceraPagina
        titulo="Plantillas de informe"
        ayuda="Texto que el técnico completa al redactar. Marque con ___ los datos por rellenar. Los informes ya firmados no cambian."
        acciones={
          <Button onClick={() => abrir(NUEVA)}>
            <Plus aria-hidden />
            Nueva plantilla
          </Button>
        }
      />

      {errorCarga && <AvisoReintentar alReintentar={recargar}>{errorCarga}</AvisoReintentar>}
      {errorAlternar && <Aviso tipo="error">{errorAlternar}</Aviso>}

      <BarraFiltros
        etiqueta="Filtrar plantillas"
        busqueda={{
          etiqueta: 'Buscar plantilla',
          valor: busqueda,
          alCambiar: setBusqueda,
          placeholder: 'Nombre o título del informe',
        }}
        activos={hayFiltros}
        alLimpiar={limpiarFiltros}
        resultados={plantillas ? contar(visibles.length, 'plantilla', 'plantillas') : undefined}
      >
        <Campo etiqueta="Filtrar por área" className="max-sm:w-full">
          {(c) => (
            <SelectNativo {...c} value={filtroArea} onChange={(e) => setFiltroArea(e.target.value)}>
              <option value="">Todas las áreas</option>
              {AREAS.map((a) => (
                <option key={a.codigo} value={a.codigo}>
                  {a.nombre}
                </option>
              ))}
            </SelectNativo>
          )}
        </Campo>
      </BarraFiltros>

      {plantillas === null ? (
        !errorCarga && <EstadoCarga etiqueta="Cargando plantillas…" filas={8} />
      ) : (
        <Tabla
          titulo="Plantillas de informe"
          tarjetas
          columnas={[
            {
              clave: 'nombre',
              titulo: 'Plantilla',
              className: 'font-medium',
              celda: (p) => p.nombre,
            },
            {
              clave: 'area',
              titulo: 'Área',
              celda: (p) => AREAS.find((a) => a.codigo === p.area)?.nombre ?? p.area,
            },
            {
              clave: 'servicio',
              titulo: 'Se ofrece en',
              celda: (p) =>
                p.servicio_id === null
                  ? 'Toda el área'
                  : (servicios.find((s) => s.id === p.servicio_id)?.nombre ?? 'Un servicio'),
            },
            {
              clave: 'estado',
              titulo: 'Estado',
              celda: (p) => (p.activo ? 'Activa' : 'Inactiva'),
            },
          ]}
          filas={visibles}
          claveFila={(p) => p.id}
          acciones={(p) => (
            <>
              <Button
                variant="contorno"
                size="sm"
                aria-label={`Editar ${p.nombre}`}
                onClick={() => abrir(aBorrador(p))}
              >
                <Pencil aria-hidden />
                Editar
              </Button>
              <Button
                variant="fantasma"
                size="sm"
                aria-label={`${p.activo ? 'Desactivar' : 'Activar'} ${p.nombre}`}
                onClick={() =>
                  void alternar({
                    clave: p.id,
                    activar: !p.activo,
                    ejecutar: (activo) => cambiarActivaPlantilla(p.id, activo),
                    activado: 'Plantilla activada.',
                    desactivado: 'Plantilla desactivada.',
                  })
                }
              >
                {p.activo ? 'Desactivar' : 'Activar'}
              </Button>
            </>
          )}
          vacio={
            hayFiltros ? (
              <EmptyState
                titulo="Ninguna plantilla coincide"
                descripcion="Pruebe con otro nombre o área."
                accion={
                  <Button variant="contorno" onClick={limpiarFiltros}>
                    Limpiar filtros
                  </Button>
                }
              />
            ) : (
              <EmptyState
                icono={<FileText aria-hidden />}
                titulo="No hay plantillas"
                descripcion="Cree la primera con «Nueva plantilla»."
              />
            )
          }
        />
      )}

      <DialogoFormulario
        abierto={form.abierto}
        alCerrar={form.cerrar}
        titulo={editando.id === null ? 'Nueva plantilla' : 'Editar plantilla'}
        conCambios={form.conCambios}
        guardando={guardando}
        error={errorGuardar}
        guardar="Guardar plantilla"
        alEnviar={() => void guardar()}
        className="max-w-3xl"
      >
        <DosColumnas>
          <Campo etiqueta="Área">
            {(c) => (
              <SelectNativo
                {...c}
                value={editando.area}
                disabled={editando.id !== null}
                onChange={(ev) => form.cambiar({ area: ev.target.value, servicioId: '' })}
              >
                {AREAS.map((a) => (
                  <option key={a.codigo} value={a.codigo}>
                    {a.nombre}
                  </option>
                ))}
              </SelectNativo>
            )}
          </Campo>
          <Campo etiqueta="Servicio">
            {(c) => (
              <SelectNativo
                {...c}
                value={editando.servicioId}
                onChange={(ev) => form.cambiar({ servicioId: ev.target.value })}
              >
                <option value="">Todos los servicios del área</option>
                {serviciosDelArea.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nombre}
                  </option>
                ))}
              </SelectNativo>
            )}
          </Campo>
          <Campo etiqueta="Nombre de la plantilla">
            {(c) => (
              <Input
                {...c}
                value={editando.nombre}
                maxLength={80}
                required
                onChange={(ev) => form.cambiar({ nombre: ev.target.value })}
              />
            )}
          </Campo>
          <Campo etiqueta="Título del informe">
            {(c) => (
              <Input
                {...c}
                value={editando.titulo}
                maxLength={150}
                required
                onChange={(ev) => form.cambiar({ titulo: ev.target.value })}
              />
            )}
          </Campo>
        </DosColumnas>

        <fieldset className="min-w-0 space-y-3">
          <legend className="text-sm font-medium">Secciones</legend>
          {editando.secciones.map((s, i) => (
            <div key={i} className="space-y-3 rounded-md border p-3">
              <Campo etiqueta={`Título de la sección ${i + 1}`}>
                {(c) => (
                  <Input
                    {...c}
                    value={s.titulo}
                    maxLength={120}
                    required
                    onChange={(ev) => cambiarSeccion(i, { titulo: ev.target.value })}
                  />
                )}
              </Campo>
              <Campo etiqueta={`Texto predefinido de la sección ${i + 1}`}>
                {(c) => (
                  <Textarea
                    {...c}
                    value={s.texto}
                    rows={2}
                    maxLength={4000}
                    onChange={(ev) => cambiarSeccion(i, { texto: ev.target.value })}
                  />
                )}
              </Campo>
              <div className="flex gap-2">
                <Button
                  variant="contorno"
                  size="sm"
                  disabled={i === 0}
                  aria-label={`Subir la sección ${i + 1}`}
                  onClick={() => subirSeccion(i)}
                >
                  <ArrowUp aria-hidden />
                  Subir
                </Button>
                <Button
                  variant="fantasma"
                  size="sm"
                  disabled={editando.secciones.length === 1}
                  aria-label={`Quitar la sección ${i + 1}`}
                  onClick={() =>
                    form.cambiar({ secciones: editando.secciones.filter((_, j) => j !== i) })
                  }
                >
                  <Trash2 aria-hidden />
                  Quitar
                </Button>
              </div>
            </div>
          ))}
          <Button
            variant="contorno"
            size="sm"
            disabled={editando.secciones.length >= 30}
            onClick={() =>
              form.cambiar({ secciones: [...editando.secciones, { titulo: '', texto: '' }] })
            }
          >
            <Plus aria-hidden />
            Agregar sección
          </Button>
        </fieldset>

        <Campo etiqueta="Conclusión predefinida" opcional>
          {(c) => (
            <Textarea
              {...c}
              value={editando.conclusion}
              rows={2}
              maxLength={4000}
              onChange={(ev) => form.cambiar({ conclusion: ev.target.value })}
            />
          )}
        </Campo>
        <Casilla
          checked={editando.activo}
          onChange={(ev) => form.cambiar({ activo: ev.target.checked })}
        >
          Activa (se ofrece al redactar informes)
        </Casilla>
      </DialogoFormulario>
    </section>
  )
}
