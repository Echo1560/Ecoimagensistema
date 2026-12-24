import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Aviso, AvisoReintentar } from '@/components/ui/aviso'
import { BarraFiltros } from '@/components/ui/barra-filtros'
import { Button } from '@/components/ui/button'
import { CabeceraPagina } from '@/components/ui/cabecera-pagina'
import { Campo } from '@/components/ui/campo'
import { EmptyState } from '@/components/ui/empty-state'
import { EstadoCarga } from '@/components/ui/estado-carga'
import { Input } from '@/components/ui/input'
import { ListaPestanas, PanelPestana, Pestana, Pestanas } from '@/components/ui/pestanas'
import { SelectNativo } from '@/components/ui/select-nativo'
import { Tabla } from '@/components/ui/tabla'
import { listarUsuarios } from '@/features/usuarios/api'
import { mensajeDeError } from '@/lib/errores'
import { contar } from '@/lib/utils'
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

/** Filas por página. La consulta no cambia: se reparte en pantalla lo que ya llegó (H16). */
const FILAS_PAGINA = 25

const ETIQUETA_ACCION: Record<string, string> = {
  INSERT: 'Creación',
  UPDATE: 'Modificación',
  DELETE: 'Eliminación',
}

type Vista = 'cambios' | 'accesos'

const SIN_FILTROS = { tabla: '', pacienteId: '', usuarioId: '', desde: '', hasta: '' }

function DetalleCambio({ registro }: { registro: RegistroAuditoria }) {
  const cambios = diferencias(registro)
  return (
    <table className="w-full text-left text-xs" aria-label="Antes y después">
      <thead>
        <tr className="text-muted-foreground">
          <th scope="col" className="p-1 font-medium">
            Campo
          </th>
          <th scope="col" className="p-1 font-medium">
            Antes
          </th>
          <th scope="col" className="p-1 font-medium">
            Después
          </th>
        </tr>
      </thead>
      <tbody>
        {cambios.map((c) => (
          <tr key={c.campo} className="border-t align-top">
            <td className="p-1 font-medium break-all">{c.campo}</td>
            <td className="p-1 break-all">{valorATexto(c.antes)}</td>
            <td className="p-1 break-all">{valorATexto(c.despues)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** Reparte las filas en páginas. `aria-disabled` en los extremos, para no perder el foco. */
function Paginado<T>({
  filas,
  pagina,
  alCambiar,
  children,
}: {
  filas: T[]
  pagina: number
  alCambiar: (pagina: number) => void
  children: (visibles: T[]) => ReactNode
}) {
  const inicio = useRef<HTMLDivElement>(null)
  const total = Math.max(1, Math.ceil(filas.length / FILAS_PAGINA))
  const actual = Math.min(pagina, total)
  const desde = (actual - 1) * FILAS_PAGINA

  function ir(nueva: number) {
    if (nueva < 1 || nueva > total) return
    alCambiar(nueva)
    // La página nueva se lee desde su primera fila, no desde el pie.
    inicio.current?.scrollIntoView?.({ block: 'start' })
  }

  return (
    <div
      ref={inicio}
      className="scroll-mt-[calc(var(--alto-barra)+var(--alto-franja)+1rem)] space-y-3"
    >
      {children(filas.slice(desde, desde + FILAS_PAGINA))}
      {total > 1 && (
        <nav aria-label="Páginas" className="flex flex-wrap items-center justify-between gap-3">
          <p role="status" className="text-sm text-muted-foreground tabular-nums">
            Página {actual} de {total} · filas {desde + 1} a{' '}
            {Math.min(desde + FILAS_PAGINA, filas.length)}
          </p>
          <div className="flex gap-2">
            <Button
              variant="contorno"
              className="aria-disabled:cursor-default aria-disabled:opacity-50"
              aria-disabled={actual === 1}
              onClick={() => ir(actual - 1)}
            >
              <ChevronLeft aria-hidden />
              Anterior
            </Button>
            <Button
              variant="contorno"
              className="aria-disabled:cursor-default aria-disabled:opacity-50"
              aria-disabled={actual === total}
              onClick={() => ir(actual + 1)}
            >
              Siguiente
              <ChevronRight aria-hidden />
            </Button>
          </div>
        </nav>
      )}
    </div>
  )
}

/** Visor de auditoría y de accesos a expedientes (Admin, RF-36 / RNF-08). */
export function AuditoriaPage() {
  const [vista, setVista] = useState<Vista>('cambios')
  const [usuarios, setUsuarios] = useState<Map<string, string>>(new Map())
  const [filtros, setFiltros] = useState(SIN_FILTROS)
  const [pagina, setPagina] = useState(1)
  const [cambios, setCambios] = useState<RegistroAuditoria[]>([])
  const [accesos, setAccesos] = useState<AccesoExpediente[]>([])
  const [abierto, setAbierto] = useState<number | null>(null)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0)

  const { tabla, pacienteId, usuarioId, desde, hasta } = filtros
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
        // Las filas anteriores son de otros filtros: dejarlas haría creer que son el resultado.
        if (vista === 'cambios') setCambios([])
        else setAccesos([])
      })
      .finally(() => {
        if (vigente) setCargando(false)
      })
    return () => {
      vigente = false
    }
  }, [vista, tabla, pacienteId, usuarioId, desde, hasta, rangoValido, version])

  const nombreUsuario = useMemo(
    () => (id: string | null) => (id === null ? 'Sistema' : (usuarios.get(id) ?? id)),
    [usuarios],
  )
  const filas = vista === 'cambios' ? cambios : accesos
  const hayFiltros =
    (vista === 'cambios' ? tabla : pacienteId) !== '' || `${usuarioId}${desde}${hasta}` !== ''

  function irAPagina(n: number) {
    setPagina(n)
    setAbierto(null)
  }

  function filtrar(cambio: Partial<typeof SIN_FILTROS>) {
    setFiltros((f) => ({ ...f, ...cambio }))
    irAPagina(1)
  }

  const vacio =
    cargando || error || !rangoValido ? (
      <></>
    ) : hayFiltros ? (
      <EmptyState
        titulo="No hay registros con esos filtros."
        accion={
          <Button variant="contorno" onClick={() => filtrar(SIN_FILTROS)}>
            Limpiar filtros
          </Button>
        }
      />
    ) : (
      <EmptyState titulo="Aún no hay registros." />
    )

  const contenido = (tablaFilas: ReactNode) => (
    <div className="space-y-4">
      <BarraFiltros
        etiqueta="Filtrar auditoría"
        activos={hayFiltros}
        alLimpiar={() => filtrar(SIN_FILTROS)}
        resultados={
          cargando
            ? 'Buscando…'
            : error || !rangoValido
              ? undefined
              : contar(filas.length, 'registro', 'registros')
        }
      >
        {vista === 'cambios' ? (
          <Campo etiqueta="Tabla" className="max-sm:w-full">
            {(c) => (
              <Input
                {...c}
                placeholder="p. ej. servicio"
                value={tabla}
                onChange={(e) => filtrar({ tabla: e.target.value })}
              />
            )}
          </Campo>
        ) : (
          <Campo etiqueta="N.º de paciente" className="max-sm:w-full sm:w-36">
            {(c) => (
              <Input
                {...c}
                type="number"
                min={1}
                value={pacienteId}
                onChange={(e) => filtrar({ pacienteId: e.target.value })}
              />
            )}
          </Campo>
        )}
        <Campo etiqueta="Usuario" className="max-sm:w-full">
          {(c) => (
            <SelectNativo
              {...c}
              value={usuarioId}
              onChange={(e) => filtrar({ usuarioId: e.target.value })}
            >
              <option value="">Todos</option>
              {[...usuarios.entries()].map(([id, nombre]) => (
                <option key={id} value={id}>
                  {nombre}
                </option>
              ))}
            </SelectNativo>
          )}
        </Campo>
        <Campo etiqueta="Desde" className="max-sm:flex-1 max-sm:basis-[45%]">
          {(c) => (
            <Input
              {...c}
              type="date"
              value={desde}
              onChange={(e) => filtrar({ desde: e.target.value })}
            />
          )}
        </Campo>
        <Campo etiqueta="Hasta" className="max-sm:flex-1 max-sm:basis-[45%]">
          {(c) => (
            <Input
              {...c}
              type="date"
              value={hasta}
              onChange={(e) => filtrar({ hasta: e.target.value })}
            />
          )}
        </Campo>
      </BarraFiltros>

      {!rangoValido && (
        <Aviso tipo="error">La fecha «Desde» no puede ser posterior a «Hasta».</Aviso>
      )}
      {error && (
        <AvisoReintentar alReintentar={() => setVersion((v) => v + 1)}>{error}</AvisoReintentar>
      )}
      {filas.length >= LIMITE_FILAS && (
        <p className="text-sm text-muted-foreground">
          Se muestran los {LIMITE_FILAS} más recientes. Use los filtros para acotar la búsqueda.
        </p>
      )}
      {cargando && rangoValido && filas.length === 0 && <EstadoCarga filas={8} />}
      {tablaFilas}
    </div>
  )

  return (
    <section className="space-y-4">
      <CabeceraPagina
        titulo="Auditoría"
        ayuda="Quién hizo qué y cuándo. Nadie puede borrar ni editar estos registros."
      />
      <Pestanas
        value={vista}
        onValueChange={(v) => {
          setVista(v as Vista)
          irAPagina(1)
        }}
      >
        <ListaPestanas aria-label="Tipo de registro">
          <Pestana value="cambios">Cambios en datos</Pestana>
          <Pestana value="accesos">Accesos a expedientes</Pestana>
        </ListaPestanas>

        <PanelPestana value="cambios">
          {contenido(
            <Paginado filas={cambios} pagina={pagina} alCambiar={irAPagina}>
              {(visibles) => (
                <Tabla
                  titulo="Cambios en datos"
                  tarjetas
                  filas={visibles}
                  claveFila={(r) => r.id}
                  vacio={vacio}
                  columnas={[
                    {
                      clave: 'fecha',
                      titulo: 'Fecha',
                      className: 'whitespace-nowrap tabular-nums',
                      celda: (r) => formatearFechaHora(r.fecha),
                    },
                    {
                      clave: 'usuario',
                      titulo: 'Usuario',
                      celda: (r) => nombreUsuario(r.usuario_id),
                    },
                    { clave: 'tabla', titulo: 'Tabla', celda: (r) => r.tabla },
                    {
                      clave: 'registro',
                      titulo: 'Registro',
                      className: 'tabular-nums max-sm:break-all',
                      celda: (r) => r.registro_id,
                    },
                    {
                      clave: 'accion',
                      titulo: 'Acción',
                      celda: (r) => ETIQUETA_ACCION[r.accion] ?? r.accion,
                    },
                    {
                      clave: 'detalle',
                      titulo: 'Detalle',
                      className:
                        'sm:w-2/5 max-sm:flex-col max-sm:items-stretch max-sm:gap-1 max-sm:text-left',
                      celda: (r) => (
                        <>
                          <Button
                            variant="contorno"
                            size="sm"
                            aria-expanded={abierto === r.id}
                            onClick={() => setAbierto(abierto === r.id ? null : r.id)}
                          >
                            {abierto === r.id ? 'Ocultar' : 'Ver antes/después'}
                          </Button>
                          {abierto === r.id && (
                            <div className="mt-2">
                              <DetalleCambio registro={r} />
                            </div>
                          )}
                        </>
                      ),
                    },
                  ]}
                />
              )}
            </Paginado>,
          )}
        </PanelPestana>

        <PanelPestana value="accesos">
          {contenido(
            <Paginado filas={accesos} pagina={pagina} alCambiar={irAPagina}>
              {(visibles) => (
                <Tabla
                  titulo="Accesos a expedientes"
                  tarjetas
                  filas={visibles}
                  claveFila={(a) => a.id}
                  vacio={vacio}
                  columnas={[
                    {
                      clave: 'fecha',
                      titulo: 'Fecha',
                      className: 'whitespace-nowrap tabular-nums',
                      celda: (a) => formatearFechaHora(a.fecha),
                    },
                    {
                      clave: 'usuario',
                      titulo: 'Usuario',
                      celda: (a) => nombreUsuario(a.usuario_id),
                    },
                    {
                      clave: 'paciente',
                      titulo: 'Paciente',
                      className: 'tabular-nums',
                      celda: (a) => a.paciente_id,
                    },
                    {
                      clave: 'recurso',
                      titulo: 'Recurso consultado',
                      className: 'break-all',
                      celda: (a) => a.recurso,
                    },
                  ]}
                />
              )}
            </Paginado>,
          )}
        </PanelPestana>
      </Pestanas>
    </section>
  )
}
