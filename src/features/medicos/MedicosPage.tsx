import { useCallback, useEffect, useState } from 'react'
import { Merge, Pencil, Plus, Stethoscope } from 'lucide-react'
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
import { recuperarFoco } from '@/components/ui/foco'
import { Input } from '@/components/ui/input'
import { MenuAcciones } from '@/components/ui/menu-acciones'
import { SelectNativo } from '@/components/ui/select-nativo'
import { Tabla } from '@/components/ui/tabla'
import { useAlternarActivo } from '@/lib/alternarActivo'
import { mensajeDeError } from '@/lib/errores'
import { useFormularioDialogo } from '@/lib/formulario'
import { contar } from '@/lib/utils'
import {
  actualizarMedico,
  crearMedico,
  fusionarMedicos,
  listarMedicos,
  type DatosMedico,
  type Medico,
} from './api'

interface Formulario extends DatosMedico {
  id: number | null
}

const VACIO: Formulario = { id: null, nombres: '', especialidad: '', telefono: '', institucion: '' }
const FUSION_VACIA = { origenId: 0, origen: '', destinoId: '', motivo: '' }

const aDatos = (m: Medico): DatosMedico => ({
  nombres: m.nombres,
  especialidad: m.especialidad ?? '',
  telefono: m.telefono ?? '',
  institucion: m.institucion ?? '',
})

/** Gestión del catálogo de médicos solicitantes y fusión de duplicados (admin y dueño). */
export function MedicosPage() {
  const [medicos, setMedicos] = useState<Medico[]>([])
  const [texto, setTexto] = useState('')
  const [verInactivos, setVerInactivos] = useState(false)
  const [cargando, setCargando] = useState(true)
  const [errorCarga, setErrorCarga] = useState('')
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [version, setVersion] = useState(0)
  const form = useFormularioDialogo(VACIO)
  const fusion = useFormularioDialogo(FUSION_VACIA)
  const recargar = useCallback(() => setVersion((v) => v + 1), [])
  const { alternar, errorAlternar, limpiarError } = useAlternarActivo(recargar)

  useEffect(() => {
    let vigente = true
    const t = setTimeout(
      () => {
        listarMedicos(texto.trim())
          .then((m) => {
            if (!vigente) return
            setMedicos(m)
            setErrorCarga('')
          })
          .catch((e: unknown) => {
            if (vigente) setErrorCarga(mensajeDeError(e))
          })
          .finally(() => {
            if (vigente) setCargando(false)
          })
      },
      texto ? 200 : 0,
    )
    return () => {
      vigente = false
      clearTimeout(t)
    }
  }, [texto, version])

  // Al desactivar, la fila sale de la lista con el botón que tenía el foco.
  useEffect(recuperarFoco, [medicos])

  const visibles = verInactivos ? medicos : medicos.filter((m) => m.activo)
  const ocultos = medicos.length - visibles.length

  function limpiarFiltros() {
    setTexto('')
    setVerInactivos(false)
  }

  function abrir(datos: Formulario) {
    limpiarError()
    setError('')
    form.abrir(datos)
  }

  function abrirFusion(m: Medico) {
    limpiarError()
    setError('')
    fusion.abrir({ ...FUSION_VACIA, origenId: m.id, origen: m.nombres })
  }

  async function enviar(accion: () => Promise<void>) {
    setGuardando(true)
    setError('')
    try {
      await accion()
      recargar()
    } catch (err) {
      setError(mensajeDeError(err))
    } finally {
      setGuardando(false)
    }
  }

  const guardar = () =>
    enviar(async () => {
      const f = form.valores
      if (f.id === null) {
        const r = await crearMedico(f)
        if (r.creado) toast.success(`Se agregó a ${r.nombres}.`)
        else {
          toast.info(`${r.nombres} ya estaba en el catálogo; no se duplicó.`, { duration: 8000 })
        }
      } else {
        const actual = medicos.find((m) => m.id === f.id)
        await actualizarMedico(f.id, f, actual?.activo ?? true)
        toast.success('Médico actualizado.')
      }
      form.cerrar()
    })

  const confirmarFusion = () =>
    enviar(async () => {
      const { origenId, origen, destinoId, motivo } = fusion.valores
      const r = await fusionarMedicos(origenId, Number(destinoId), motivo)
      const destino = medicos.find((m) => m.id === r.destino_id)
      toast.success(
        `${origen} se fusionó en ${destino?.nombres ?? 'el médico elegido'}: ${r.ordenes_reasignadas} orden(es) reasignada(s).`,
        { duration: 8000 },
      )
      fusion.cerrar()
    })

  const cambiarActivo = (m: Medico) =>
    alternar({
      clave: m.id,
      activar: !m.activo,
      ejecutar: async (activo, deshaciendo) => {
        // La RPC reescribe todos los datos: al deshacer se leen otra vez, por si se editaron.
        const actual = deshaciendo ? (await listarMedicos()).find((x) => x.id === m.id) : m
        await actualizarMedico(m.id, aDatos(actual ?? m), activo)
      },
      activado: `${m.nombres} activado.`,
      desactivado: `${m.nombres} desactivado.`,
    })

  const candidatos = medicos.filter((m) => m.activo && m.id !== fusion.valores.origenId)

  return (
    <section className="space-y-4">
      <CabeceraPagina
        titulo="Médicos solicitantes"
        ayuda="Quién pide los estudios. También se agregan al crear una orden."
        acciones={
          <Button onClick={() => abrir(VACIO)}>
            <Plus aria-hidden />
            Nuevo médico
          </Button>
        }
      />

      {errorCarga && <AvisoReintentar alReintentar={recargar}>{errorCarga}</AvisoReintentar>}
      {errorAlternar && <Aviso tipo="error">{errorAlternar}</Aviso>}

      <BarraFiltros
        etiqueta="Filtrar médicos"
        busqueda={{
          etiqueta: 'Buscar médico',
          valor: texto,
          alCambiar: setTexto,
          placeholder: 'Nombre del médico',
        }}
        activos={texto !== '' || verInactivos}
        alLimpiar={limpiarFiltros}
        resultados={cargando ? undefined : contar(visibles.length, 'médico', 'médicos')}
      >
        <Casilla checked={verInactivos} onChange={(e) => setVerInactivos(e.target.checked)}>
          Mostrar desactivados
        </Casilla>
      </BarraFiltros>

      {cargando ? (
        <EstadoCarga />
      ) : errorCarga && medicos.length === 0 ? null : (
        <Tabla
          titulo="Médicos solicitantes"
          tarjetas
          columnas={[
            {
              clave: 'nombres',
              titulo: 'Nombres',
              className: 'font-medium',
              celda: (m) => m.nombres,
            },
            {
              clave: 'especialidad',
              titulo: 'Especialidad',
              celda: (m) => m.especialidad ?? '—',
            },
            {
              clave: 'telefono',
              titulo: 'Teléfono',
              className: 'tabular-nums',
              celda: (m) => m.telefono ?? '—',
            },
            { clave: 'institucion', titulo: 'Institución', celda: (m) => m.institucion ?? '—' },
            { clave: 'ordenes', titulo: 'Órdenes', numerica: true, celda: (m) => m.ordenes },
            {
              clave: 'estado',
              titulo: 'Estado',
              celda: (m) => (m.activo ? 'Activo' : 'Desactivado'),
            },
          ]}
          filas={visibles}
          claveFila={(m) => m.id}
          acciones={(m) => (
            <>
              <Button
                size="sm"
                variant="contorno"
                aria-label={`Editar ${m.nombres}`}
                onClick={() => abrir({ id: m.id, ...aDatos(m) })}
              >
                <Pencil aria-hidden />
                Editar
              </Button>
              <Button
                size="sm"
                variant="fantasma"
                aria-label={`${m.activo ? 'Desactivar' : 'Activar'} ${m.nombres}`}
                onClick={() => void cambiarActivo(m)}
              >
                {m.activo ? 'Desactivar' : 'Activar'}
              </Button>
              {m.activo && (
                <MenuAcciones
                  registro={m.nombres}
                  acciones={[
                    {
                      etiqueta: 'Fusionar con otro médico',
                      icono: <Merge aria-hidden />,
                      alElegir: () => abrirFusion(m),
                    },
                  ]}
                />
              )}
            </>
          )}
          vacio={
            texto || ocultos > 0 ? (
              <EmptyState
                titulo="Ningún médico coincide"
                descripcion={
                  ocultos > 0
                    ? `Hay ${contar(ocultos, 'desactivado', 'desactivados')} que no se muestran.`
                    : 'Pruebe con otra parte del nombre.'
                }
                accion={
                  ocultos > 0 ? (
                    <Button variant="contorno" onClick={() => setVerInactivos(true)}>
                      Mostrar desactivados
                    </Button>
                  ) : (
                    <Button variant="contorno" onClick={limpiarFiltros}>
                      Limpiar filtros
                    </Button>
                  )
                }
              />
            ) : (
              <EmptyState
                icono={<Stethoscope aria-hidden />}
                titulo="Sin médicos"
                descripcion="Los médicos se agregan al crear una orden o con «Nuevo médico»."
              />
            )
          }
        />
      )}

      <DialogoFormulario
        abierto={form.abierto}
        alCerrar={form.cerrar}
        titulo={form.valores.id === null ? 'Nuevo médico' : 'Editar médico'}
        conCambios={form.conCambios}
        guardando={guardando}
        error={error}
        alEnviar={() => void guardar()}
      >
        <Campo etiqueta="Nombres">
          {(c) => (
            <Input
              {...c}
              required
              maxLength={150}
              value={form.valores.nombres}
              onChange={(e) => form.cambiar({ nombres: e.target.value })}
            />
          )}
        </Campo>
        <DosColumnas>
          <Campo etiqueta="Especialidad" opcional>
            {(c) => (
              <Input
                {...c}
                maxLength={100}
                value={form.valores.especialidad}
                onChange={(e) => form.cambiar({ especialidad: e.target.value })}
              />
            )}
          </Campo>
          <Campo etiqueta="Teléfono" opcional>
            {(c) => (
              <Input
                {...c}
                maxLength={30}
                value={form.valores.telefono}
                onChange={(e) => form.cambiar({ telefono: e.target.value })}
              />
            )}
          </Campo>
        </DosColumnas>
        <Campo etiqueta="Institución" opcional>
          {(c) => (
            <Input
              {...c}
              maxLength={150}
              value={form.valores.institucion}
              onChange={(e) => form.cambiar({ institucion: e.target.value })}
            />
          )}
        </Campo>
      </DialogoFormulario>

      <DialogoFormulario
        abierto={fusion.abierto}
        alCerrar={fusion.cerrar}
        titulo="Fusionar médicos duplicados"
        descripcion={
          <>
            Las órdenes de <strong>{fusion.valores.origen}</strong> pasan al médico que elija y este
            queda desactivado. Queda registrado en la auditoría.
          </>
        }
        conCambios={fusion.conCambios}
        guardando={guardando}
        error={error}
        guardar="Fusionar"
        guardandoTexto="Fusionando…"
        deshabilitado={!fusion.valores.destinoId || !fusion.valores.motivo.trim()}
        alEnviar={() => void confirmarFusion()}
      >
        <Campo etiqueta="Fusionar en (el que se conserva)">
          {(c) => (
            <SelectNativo
              {...c}
              required
              value={fusion.valores.destinoId}
              onChange={(e) => fusion.cambiar({ destinoId: e.target.value })}
            >
              <option value="">Elija un médico…</option>
              {candidatos.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.nombres}
                  {m.institucion ? ` · ${m.institucion}` : ''} ({m.ordenes} órdenes)
                </option>
              ))}
            </SelectNativo>
          )}
        </Campo>
        <Campo etiqueta="Motivo">
          {(c) => (
            <Input
              {...c}
              required
              maxLength={300}
              value={fusion.valores.motivo}
              onChange={(e) => fusion.cambiar({ motivo: e.target.value })}
            />
          )}
        </Campo>
      </DialogoFormulario>
    </section>
  )
}
