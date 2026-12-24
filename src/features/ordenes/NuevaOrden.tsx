import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ChevronDown } from 'lucide-react'
import { toast } from 'sonner'
import {
  aMonto,
  comparar,
  esMontoValido,
  formatearUSD,
  restar,
  sumar,
  type Monto,
} from '@/lib/dinero'
import { ErrorApp, mensajeDeError } from '@/lib/errores'
import {
  expandirPerfil,
  listarPerfiles,
  listarServicios,
  type PerfilExamen,
  type Servicio,
} from '@/features/catalogo/api'
import type { Paciente } from '@/features/pacientes/api'
import { ACCEPT_ADJUNTO, errorAdjunto } from './adjunto'
import {
  abrirCaja,
  autorizarDescuento,
  cajaActual,
  crearOrden,
  registrarPagos,
  subirAdjunto,
  usuarioActual,
  type CajaActual,
  type OrdenCreada,
  type PagoEnviado,
  type ResultadoCobro,
} from './api'
import { BuscadorServicios } from './BuscadorServicios'
import { calcularCobro } from './cobro'
import { OrdenCobrada } from './OrdenCobrada'
import { SelectorMedico, type MedicoElegido } from '@/features/medicos/SelectorMedico'
import { Aviso } from '@/components/ui/aviso'
import { Button } from '@/components/ui/button'
import { Campo } from '@/components/ui/campo'
import { EstadoCarga } from '@/components/ui/estado-carga'
import { campoBase, Input } from '@/components/ui/input'
import { SelectorArchivo } from '@/components/ui/selector-archivo'
import { cn } from '@/lib/utils'

/** Orden que ya creó «Llegó → Crear orden» desde la agenda (TITA-254): solo falta cobrarla. */
export interface OrdenDeCita {
  orden: OrdenCreada
  servicioId: number
}

interface Props {
  paciente: Paciente
  onCerrar: () => void
  ordenDeCita?: OrdenDeCita
}

/** Lo que la orden necesita de un servicio (el catálogo o un perfil expandido). */
type ServicioOrden = Pick<Servicio, 'id' | 'codigo' | 'nombre' | 'area' | 'precio'>

const MAX_SERVICIOS = 50

/** Dónde se muestra un error. Salvo los tres últimos, es el `name` del campo. */
type CampoOrden =
  | 'servicios'
  | 'descuento'
  | 'motivo'
  | 'correoAdmin'
  | 'claveAdmin'
  | 'efectivo'
  | 'transferencia'
  | 'referencia'
  | 'fondo'
  | 'archivo'
  /** El Admin no autorizó el descuento. */
  | 'autorizacion'
  /** De la orden o del cobro completo: se ve junto a «Cobrar». */
  | 'general'

interface ErrorOrden {
  campo: CampoOrden
  mensaje: string
}

const DEL_DESCUENTO: CampoOrden[] = [
  'descuento',
  'motivo',
  'correoAdmin',
  'claveAdmin',
  'autorizacion',
]

function montoTexto(t: string): string {
  return t.trim().replace(',', '.')
}

export function NuevaOrden({ paciente, onCerrar, ordenDeCita }: Props) {
  const [caja, setCaja] = useState<CajaActual | null | undefined>(undefined)
  const [servicios, setServicios] = useState<Servicio[]>([])
  const [errorCarga, setErrorCarga] = useState('')
  const [intento, setIntento] = useState(0)

  const [elegidos, setElegidos] = useState<ServicioOrden[]>([])
  const [perfiles, setPerfiles] = useState<PerfilExamen[]>([])
  const [aviso, setAviso] = useState('')
  const [cargandoPerfil, setCargandoPerfil] = useState(false)
  const [origen, setOrigen] = useState<'VENTANILLA' | 'EXTERNA'>('VENTANILLA')
  const [medico, setMedico] = useState<MedicoElegido>({ id: null, texto: '' })
  const [archivo, setArchivo] = useState<File | null>(null)
  // Ruta del adjunto ya subido (archivo + ruta), para no volver a subirlo en un reintento.
  const subido = useRef<{ archivo: File; ruta: string } | null>(null)

  const [descuentoAbierto, setDescuentoAbierto] = useState(false)
  const [descuento, setDescuento] = useState('')
  const [motivo, setMotivo] = useState('')
  const [correoAdmin, setCorreoAdmin] = useState('')
  const [claveAdmin, setClaveAdmin] = useState('')

  const [efectivo, setEfectivo] = useState('')
  const [transferencia, setTransferencia] = useState('')
  const [referencia, setReferencia] = useState('')

  const [fondo, setFondo] = useState('')
  const [enviando, setEnviando] = useState(false)
  // `enviando` llega con el siguiente render; esto frena el segundo clic desde el primero.
  const enCurso = useRef(false)
  const [error, setError] = useState<ErrorOrden | null>(null)

  // Estado del proceso: si la orden ya se creó, un reintento no la vuelve a crear.
  const [orden, setOrden] = useState<OrdenCreada | null>(ordenDeCita?.orden ?? null)
  // Autorización del Admin (token de un solo uso) para el descuento y motivo con
  // que se pidió. Se obtiene ANTES de crear la orden: si la clave es incorrecta
  // no se crea nada.
  const [autorizacion, setAutorizacion] = useState<{
    token: string
    descuento: Monto
    motivo: string
  } | null>(null)
  const [resultado, setResultado] = useState<ResultadoCobro | null>(null)
  const formulario = useRef<HTMLFormElement>(null)

  useEffect(() => {
    let vivo = true
    // Los perfiles son una ayuda: si no cargan, la orden se arma servicio por servicio.
    const cargarPerfiles = listarPerfiles().catch((): PerfilExamen[] => [])
    Promise.all([cajaActual(), listarServicios(), cargarPerfiles])
      .then(([c, s, p]) => {
        if (!vivo) return
        setCaja(c)
        setServicios(s.filter((x) => x.activo))
        const deCita = ordenDeCita && s.find((x) => x.id === ordenDeCita.servicioId)
        if (deCita) setElegidos([deCita])
        setPerfiles(p.filter((x) => x.activo && x.servicios.some((v) => v.activo)))
      })
      .catch((e: unknown) => {
        if (vivo) setErrorCarga(mensajeDeError(e))
      })
    return () => {
      vivo = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al abrir: la orden de la cita no cambia
  }, [intento])

  // El foco va al campo del error (o al mensaje, si no es de un campo).
  useEffect(() => {
    if (error) enfocar(error.campo === 'autorizacion' ? 'claveAdmin' : error.campo)
  }, [error])

  function enfocar(nombre: string) {
    formulario.current?.querySelector<HTMLElement>(`[name="${nombre}"], #error-${nombre}`)?.focus()
  }

  function fallar(campo: CampoOrden, mensaje: string) {
    if (DEL_DESCUENTO.includes(campo)) setDescuentoAbierto(true)
    setError({ campo, mensaje })
  }

  const errorDe = (campo: CampoOrden) => (error?.campo === campo ? error.mensaje : undefined)

  const subtotal: Monto = sumar(...elegidos.map((s) => aMonto(s.precio)))
  const descuentoTxt = montoTexto(descuento)
  const descuentoValido =
    descuentoTxt === '' || (esMontoValido(descuentoTxt) && comparar(descuentoTxt, subtotal) <= 0)
  const descuentoMonto: Monto =
    descuentoTxt !== '' && descuentoValido ? aMonto(descuentoTxt) : '0.00'
  const hayDescuento = comparar(descuentoMonto, '0') > 0
  const autorizado =
    autorizacion !== null &&
    autorizacion.descuento === descuentoMonto &&
    autorizacion.motivo === motivo.trim()
  const pideAdmin = hayDescuento && orden === null && !autorizado
  const total = restar(subtotal, descuentoMonto)
  const cobro = calcularCobro({ total, efectivo, transferencia })
  const hayTransferencia = comparar(cobro.transferencia, '0') > 0

  // Lo que falta en efectivo: el total menos la transferencia (`null` si esta no es válida).
  const sinEfectivo = calcularCobro({ total, efectivo: '', transferencia })
  const faltaEnEfectivo = sinEfectivo.valido ? sinEfectivo.saldo : null

  function agregar(s: Servicio) {
    setError(null)
    if (elegidos.length >= MAX_SERVICIOS) {
      setAviso(`La orden admite hasta ${MAX_SERVICIOS} servicios.`)
      return
    }
    setElegidos((l) => [...l, s])
  }

  function quitar(id: number) {
    setElegidos((l) => l.filter((x) => x.id !== id))
    // El botón desaparece: el foco pasa al buscador.
    enfocar('servicios')
  }

  async function agregarPerfil(p: PerfilExamen): Promise<boolean> {
    if (cargandoPerfil) return false
    setCargandoPerfil(true)
    setError(null)
    setAviso('')
    try {
      const r = await expandirPerfil(p.id)
      const ids = new Set(elegidos.map((s) => s.id))
      const candidatos = r.servicios.filter((s) => !ids.has(s.id))
      const nuevos = candidatos.slice(0, Math.max(0, MAX_SERVICIOS - elegidos.length))
      const sinLugar = candidatos.length - nuevos.length
      setElegidos((l) => [...l, ...nuevos])
      const partes = [
        nuevos.length === 0
          ? `El perfil ${r.nombre} no agregó servicios nuevos.`
          : `Perfil ${r.nombre}: se agregó ${nuevos.length} ${nuevos.length === 1 ? 'servicio' : 'servicios'}.`,
        ...(sinLugar > 0
          ? [
              `La orden admite hasta ${MAX_SERVICIOS} servicios: ${sinLugar} del perfil no se agregó.`,
            ]
          : []),
        ...r.omitidos.map((o) => `${o.nombre} no se agregó porque está desactivado.`),
      ]
      setAviso(partes.join(' '))
      return true
    } catch (err) {
      fallar('servicios', mensajeDeError(err))
      return false
    } finally {
      setCargandoPerfil(false)
    }
  }

  function validar(): ErrorOrden | null {
    if (elegidos.length === 0) {
      return { campo: 'servicios', mensaje: 'Agregue al menos un servicio.' }
    }
    if (!descuentoValido) {
      return {
        campo: 'descuento',
        mensaje: 'El descuento debe ser un monto válido y no mayor que el subtotal.',
      }
    }
    if (pideAdmin) {
      if (motivo.trim() === '') {
        return { campo: 'motivo', mensaje: 'Ingrese el motivo del descuento.' }
      }
      if (correoAdmin.trim() === '' || claveAdmin === '') {
        return {
          campo: correoAdmin.trim() === '' ? 'correoAdmin' : 'claveAdmin',
          mensaje: 'El descuento necesita el usuario y la clave de un Administrador.',
        }
      }
    }
    if (archivo) {
      const e = errorAdjunto(archivo)
      if (e) return { campo: 'archivo', mensaje: e }
    }
    if (!cobro.valido) {
      const soloEfectivo = calcularCobro({ total, efectivo, transferencia: '' })
      return {
        campo: soloEfectivo.valido ? 'transferencia' : 'efectivo',
        mensaje: cobro.error ?? 'Revise los montos.',
      }
    }
    if (hayTransferencia && referencia.trim() === '') {
      return {
        campo: 'referencia',
        mensaje: 'Ingrese el número de referencia de la transferencia.',
      }
    }
    if (
      comparar(total, '0') > 0 &&
      comparar(cobro.efectivoAplicado, '0') === 0 &&
      !hayTransferencia
    ) {
      return {
        campo: 'efectivo',
        mensaje: 'Ingrese lo que paga el cliente en efectivo o por transferencia.',
      }
    }
    return null
  }

  async function confirmar(e: FormEvent) {
    e.preventDefault()
    if (enCurso.current) return
    const problema = validar()
    if (problema) {
      fallar(problema.campo, problema.mensaje)
      return
    }
    enCurso.current = true
    setError(null)
    setEnviando(true)
    // Dónde se muestra lo que falle en cada paso.
    let paso: CampoOrden = 'general'
    try {
      let actual = orden
      if (!actual) {
        // Se vuelve a comprobar la caja: pudo cerrarse mientras se armaba la orden.
        const c = await cajaActual()
        if (!c?.puede_cobrar) {
          setCaja(c)
          return
        }
        // 1) Descuento: primero la autorización del Admin. Su clave se borra
        //    siempre, salga bien o mal.
        let token: string | null = null
        if (hayDescuento) {
          if (autorizado) {
            token = autorizacion.token
          } else {
            paso = 'autorizacion'
            try {
              token = await autorizarDescuento({
                descuento: descuentoMonto,
                motivo,
                correoAdmin,
                claveAdmin,
                paraUsuario: await usuarioActual(),
              })
            } finally {
              setClaveAdmin('')
            }
            paso = 'general'
            setAutorizacion({ token, descuento: descuentoMonto, motivo: motivo.trim() })
          }
        }
        // 2) Adjunto y orden (con el descuento, en una transacción).
        let adjunto: string | null = null
        if (archivo && origen === 'EXTERNA') {
          if (subido.current?.archivo !== archivo) {
            subido.current = { archivo, ruta: await subirAdjunto(archivo) }
          }
          adjunto = subido.current.ruta
        }
        actual = await crearOrden({
          pacienteId: paciente.id,
          servicios: elegidos.map((s) => s.id),
          origen,
          medico: medico.texto,
          medicoId: medico.id,
          adjunto,
          autorizacionDescuento: token,
        })
        setOrden(actual)
      }
      const pagos: PagoEnviado[] = []
      if (comparar(cobro.efectivoAplicado, '0') > 0) {
        pagos.push({ metodo: 'EFECTIVO', monto: cobro.efectivoAplicado })
      }
      if (hayTransferencia) {
        pagos.push({
          metodo: 'TRANSFERENCIA',
          monto: cobro.transferencia,
          referencia: referencia.trim(),
        })
      }
      const pagado = await registrarPagos(actual.orden_id, pagos)
      setResultado(pagado)
      toast.success(pagado.estado_pago === 'PAGADO' ? 'Orden pagada' : 'Abono registrado')
    } catch (err) {
      // Autorización usada o vencida: el próximo intento vuelve a pedir la clave.
      if (err instanceof ErrorApp && err.codigo === 'DESCUENTO_NO_AUTORIZADO') {
        setAutorizacion(null)
        paso = 'autorizacion'
      }
      fallar(paso, mensajeDeError(err))
    } finally {
      enCurso.current = false
      setEnviando(false)
    }
  }

  async function abrir(e: FormEvent) {
    e.preventDefault()
    if (enCurso.current) return
    const f = montoTexto(fondo)
    if (!esMontoValido(f) || comparar(f, '0') < 0) {
      fallar('fondo', 'Ingrese un fondo inicial válido (por ejemplo 50.00).')
      return
    }
    enCurso.current = true
    setError(null)
    setEnviando(true)
    try {
      await abrirCaja(aMonto(f))
      setCaja(await cajaActual())
    } catch (err) {
      fallar('general', mensajeDeError(err))
    } finally {
      enCurso.current = false
      setEnviando(false)
    }
  }

  const nombre = `${paciente.apellidos} ${paciente.nombres}`

  if (errorCarga) {
    return (
      <div className="max-w-2xl space-y-3">
        <Aviso
          tipo="error"
          accion={
            <Button
              variant="contorno"
              size="sm"
              onClick={() => {
                setErrorCarga('')
                setIntento((n) => n + 1)
              }}
            >
              Reintentar
            </Button>
          }
        >
          {errorCarga}
        </Aviso>
        <Button variant="contorno" onClick={onCerrar}>
          Volver a la ficha
        </Button>
      </div>
    )
  }
  if (caja === undefined) return <EstadoCarga forma="ficha" className="max-w-2xl" />

  if (resultado) {
    return (
      <OrdenCobrada
        nombre={nombre}
        resultado={resultado}
        vuelto={cobro.vuelto}
        turnos={orden?.turnos ?? []}
        onTerminar={onCerrar}
      />
    )
  }

  const errorGeneral = error?.campo === 'general' && (
    <Aviso tipo="error" id="error-general" tabIndex={-1} className="outline-none">
      {error.mensaje}
    </Aviso>
  )

  if (!caja?.puede_cobrar) {
    const cerrada = caja?.estado === 'CERRADA'
    return (
      <form
        ref={formulario}
        onSubmit={(e) => void abrir(e)}
        noValidate
        aria-label="Abrir caja"
        className="max-w-md space-y-4 rounded-lg border bg-surface p-4 shadow-sm"
      >
        <h2 className="text-lg font-semibold">
          {cerrada ? 'Caja cerrada' : 'Abra la caja primero'}
        </h2>
        {cerrada ? (
          <p>Su caja de hoy ya se cerró. Pida al administrador que la reabra.</p>
        ) : (
          <>
            <p>Para cobrar una orden necesita tener la caja abierta hoy.</p>
            <Campo etiqueta="Fondo inicial (USD)" error={errorDe('fondo')}>
              {(c) => (
                <Input
                  {...c}
                  name="fondo"
                  value={fondo}
                  onChange={(e) => {
                    setFondo(e.target.value)
                    setError(null)
                  }}
                  inputMode="decimal"
                  autoComplete="off"
                  autoFocus
                  placeholder="0.00"
                />
              )}
            </Campo>
          </>
        )}
        {errorGeneral}
        <div className="flex flex-wrap gap-2">
          {!cerrada && (
            <Button type="submit" cargando={enviando}>
              {enviando ? 'Abriendo…' : 'Abrir caja'}
            </Button>
          )}
          <Button variant="contorno" autoFocus={cerrada} onClick={onCerrar}>
            Volver a la ficha
          </Button>
        </div>
      </form>
    )
  }

  const ordenBloqueada = orden !== null || enviando
  const esAbono = comparar(cobro.saldo, '0') > 0 && comparar(cobro.saldo, total) < 0

  return (
    <form
      ref={formulario}
      onSubmit={(e) => void confirmar(e)}
      noValidate
      aria-label="Nueva orden"
      className="space-y-4 max-lg:pb-36"
      // Al corregir cualquier dato se retira el error; el del archivo lo pone su propio selector.
      onChange={(e) => {
        const campo: EventTarget = e.target
        const esArchivo = campo instanceof HTMLInputElement && campo.type === 'file'
        if (error && !esArchivo) setError(null)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !ordenBloqueada) onCerrar()
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 className="min-w-0 text-lg font-semibold break-words">Nueva orden — {nombre}</h2>
        <Button variant="contorno" onClick={onCerrar} disabled={enviando}>
          {orden ? 'Salir' : 'Cancelar (Esc)'}
        </Button>
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] xl:grid-cols-[minmax(0,1fr)_25rem]">
        <fieldset disabled={ordenBloqueada} className="min-w-0 space-y-4">
          <legend className="sr-only">Datos de la orden</legend>
          <section
            aria-labelledby="titulo-servicios"
            className="space-y-3 rounded-lg border bg-surface p-4 shadow-sm"
          >
            <div className="flex items-baseline justify-between gap-2">
              <h3 id="titulo-servicios" className="font-semibold">
                Servicios
              </h3>
              {elegidos.length > 0 && (
                <p aria-live="polite" className="text-sm text-muted-foreground">
                  {elegidos.length} en la orden
                </p>
              )}
            </div>
            <BuscadorServicios
              servicios={servicios.filter((s) => !elegidos.some((x) => x.id === s.id))}
              perfiles={perfiles}
              alElegirServicio={agregar}
              alElegirPerfil={agregarPerfil}
              alTerminar={() => {
                if (elegidos.length > 0) enfocar('efectivo')
              }}
            />
            {error?.campo === 'servicios' && <Aviso tipo="error">{error.mensaje}</Aviso>}
            {aviso && <Aviso>{aviso}</Aviso>}

            {elegidos.length > 0 && (
              <ul
                aria-label="Servicios de la orden"
                className="divide-y overflow-hidden rounded-md border"
              >
                {elegidos.map((s) => (
                  <li
                    key={s.id}
                    className="flex animate-resaltar items-center justify-between gap-2 py-1 pr-1 pl-3 text-sm"
                  >
                    <span className="min-w-0">
                      <span className="text-muted-foreground">{s.area}</span> {s.nombre}
                    </span>
                    <span className="flex items-center gap-2">
                      <span className="font-medium tabular-nums">
                        {formatearUSD(aMonto(s.precio))}
                      </span>
                      <Button
                        variant="fantasma"
                        size="sm"
                        aria-label={`Quitar ${s.nombre}`}
                        onClick={() => quitar(s.id)}
                      >
                        Quitar
                      </Button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section
            aria-labelledby="titulo-origen"
            className="space-y-3 rounded-lg border bg-surface p-4 shadow-sm"
          >
            <h3 id="titulo-origen" className="font-semibold">
              Origen y médico
            </h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <Campo etiqueta="Origen">
                {(c) => (
                  <select
                    {...c}
                    value={origen}
                    onChange={(e) => {
                      setOrigen(e.target.value as 'VENTANILLA' | 'EXTERNA')
                      if (e.target.value !== 'EXTERNA') setArchivo(null)
                    }}
                    className={campoBase}
                  >
                    <option value="VENTANILLA">Ventanilla</option>
                    <option value="EXTERNA">Externa (orden de otro médico)</option>
                  </select>
                )}
              </Campo>
              <div className="min-w-0 space-y-1">
                <span aria-hidden className="block text-sm font-medium">
                  Médico solicitante{' '}
                  <span className="font-normal text-muted-foreground">(opcional)</span>
                </span>
                <SelectorMedico
                  value={medico}
                  onChange={setMedico}
                  className={cn(campoBase, 'min-h-10')}
                />
              </div>
            </div>
            {origen === 'EXTERNA' && (
              <SelectorArchivo
                etiqueta="Foto o PDF de la orden médica (opcional, máx. 5 MB)"
                accept={ACCEPT_ADJUNTO}
                archivos={archivo ? [archivo] : []}
                error={errorDe('archivo')}
                disabled={ordenBloqueada}
                alElegir={([f]) => {
                  const problema = f ? errorAdjunto(f) : null
                  setArchivo(f && !problema ? f : null)
                  if (problema) fallar('archivo', problema)
                  else setError(null)
                }}
              />
            )}
          </section>
        </fieldset>

        {/*
          Desde 1024 px, pegado bajo la barra y con alto máximo: si algo no cabe (el descuento
          abierto), se desplaza lo de arriba y el total con «Cobrar» no se mueve. Los 10 rem son
          las dos cabeceras. Por debajo, el total y «Cobrar» son una barra fija al pie.
        */}
        <section
          aria-label="Cobro"
          className="min-w-0 rounded-lg border bg-surface shadow-sm lg:sticky lg:top-[calc(var(--alto-barra)+1rem)] lg:flex lg:max-h-[calc(100dvh-var(--alto-barra)-10rem)] lg:min-h-80 lg:flex-col"
        >
          <div className="space-y-3 p-4 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
            {orden && (
              <Aviso>
                {ordenDeCita
                  ? `La orden ${orden.codigo} nació de la cita. Registre el cobro: no se creará otra orden.`
                  : `La orden ${orden.codigo} ya se creó. Corrija el dato indicado y confirme de nuevo: no se creará otra.`}
              </Aviso>
            )}
            <fieldset disabled={enviando} className="min-w-0 space-y-3">
              <legend className="mb-3 font-semibold">Cobro</legend>
              <Campo etiqueta="Efectivo recibido (USD)" error={errorDe('efectivo')}>
                {(c) => (
                  <div className="flex gap-2">
                    <Input
                      {...c}
                      name="efectivo"
                      value={efectivo}
                      onChange={(e) => setEfectivo(e.target.value)}
                      inputMode="decimal"
                      autoComplete="off"
                      placeholder="0.00"
                      autoFocus={orden !== null}
                      className="tabular-nums"
                    />
                    <Button
                      variant="contorno"
                      aria-label="Exacto: llenar el efectivo con lo que falta"
                      disabled={elegidos.length === 0 || faltaEnEfectivo === null}
                      onClick={() => {
                        if (faltaEnEfectivo === null) return
                        setEfectivo(comparar(faltaEnEfectivo, '0') > 0 ? faltaEnEfectivo : '')
                        setError(null)
                      }}
                    >
                      Exacto
                    </Button>
                  </div>
                )}
              </Campo>
              <div className={cn('grid gap-3', hayTransferencia && 'sm:grid-cols-2')}>
                <Campo etiqueta="Transferencia (USD)" error={errorDe('transferencia')}>
                  {(c) => (
                    <Input
                      {...c}
                      name="transferencia"
                      value={transferencia}
                      onChange={(e) => setTransferencia(e.target.value)}
                      inputMode="decimal"
                      autoComplete="off"
                      placeholder="0.00"
                      className="tabular-nums"
                    />
                  )}
                </Campo>
                {hayTransferencia && (
                  <Campo etiqueta="Referencia" error={errorDe('referencia')}>
                    {(c) => (
                      <Input
                        {...c}
                        name="referencia"
                        aria-label="Referencia de la transferencia"
                        value={referencia}
                        onChange={(e) => setReferencia(e.target.value)}
                        autoComplete="off"
                        maxLength={100}
                      />
                    )}
                  </Campo>
                )}
              </div>
            </fieldset>

            <fieldset disabled={ordenBloqueada} className="min-w-0 border-t pt-2">
              <legend className="sr-only">Descuento</legend>
              <Button
                variant="fantasma"
                className="w-full justify-between px-2"
                aria-expanded={descuentoAbierto}
                aria-controls="bloque-descuento"
                onClick={() => setDescuentoAbierto((x) => !x)}
              >
                <span>
                  Descuento{' '}
                  <span className="font-normal text-muted-foreground">
                    {hayDescuento ? `−${formatearUSD(descuentoMonto)}` : '(lo autoriza un Admin)'}
                  </span>
                </span>
                <ChevronDown
                  aria-hidden
                  className={cn(
                    'transition-transform duration-base ease-estandar',
                    descuentoAbierto && 'rotate-180',
                  )}
                />
              </Button>
              <div id="bloque-descuento" hidden={!descuentoAbierto} className="space-y-3 pt-2">
                <Campo
                  etiqueta="Descuento (USD)"
                  error={
                    errorDe('descuento') ??
                    (descuentoValido
                      ? undefined
                      : 'El descuento no es válido o supera el subtotal.')
                  }
                >
                  {(c) => (
                    <Input
                      {...c}
                      name="descuento"
                      value={descuento}
                      onChange={(e) => setDescuento(e.target.value)}
                      inputMode="decimal"
                      autoComplete="off"
                      placeholder="0.00"
                      className="tabular-nums"
                    />
                  )}
                </Campo>
                {hayDescuento && (
                  <Campo etiqueta="Motivo del descuento" error={errorDe('motivo')}>
                    {(c) => (
                      <Input
                        {...c}
                        name="motivo"
                        autoComplete="off"
                        value={motivo}
                        onChange={(e) => setMotivo(e.target.value)}
                      />
                    )}
                  </Campo>
                )}
                {hayDescuento && autorizado && orden === null && (
                  <p className="text-sm text-muted-foreground">
                    Descuento autorizado por el Administrador.
                  </p>
                )}
                {pideAdmin && (
                  <>
                    {error?.campo === 'autorizacion' && (
                      <Aviso tipo="error" id="error-autorizacion">
                        {error.mensaje}
                      </Aviso>
                    )}
                    <Campo etiqueta="Usuario del Admin (correo)" error={errorDe('correoAdmin')}>
                      {(c) => (
                        <Input
                          {...c}
                          type="email"
                          name="correoAdmin"
                          autoComplete="off"
                          value={correoAdmin}
                          onChange={(e) => setCorreoAdmin(e.target.value)}
                        />
                      )}
                    </Campo>
                    <Campo etiqueta="Clave del Admin" error={errorDe('claveAdmin')}>
                      {(c) => (
                        <Input
                          {...c}
                          {...(error?.campo === 'autorizacion' && {
                            'aria-invalid': true,
                            'aria-describedby': 'error-autorizacion',
                          })}
                          type="password"
                          name="claveAdmin"
                          autoComplete="off"
                          value={claveAdmin}
                          onChange={(e) => setClaveAdmin(e.target.value)}
                        />
                      )}
                    </Campo>
                  </>
                )}
              </div>
            </fieldset>
          </div>

          <div
            data-barra-cobro
            className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 border-t bg-surface p-4 max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:z-pegajoso max-lg:py-3 max-lg:pb-[max(0.75rem,env(safe-area-inset-bottom))] max-lg:shadow-lg lg:grid-cols-1 lg:rounded-b-lg"
          >
            <div className="min-w-0">
              {hayDescuento && (
                <p className="text-sm text-muted-foreground tabular-nums">
                  Subtotal {formatearUSD(subtotal)} · Descuento −{formatearUSD(descuentoMonto)}
                </p>
              )}
              <p className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="font-semibold">Total</span>
                <strong className="text-2xl font-bold tabular-nums lg:text-3xl">
                  {formatearUSD(total)}
                </strong>
              </p>
              <p
                aria-live="polite"
                className="flex flex-wrap items-center justify-between gap-x-3 tabular-nums lg:min-h-9"
              >
                <span className="whitespace-nowrap">
                  Saldo: <strong>{formatearUSD(cobro.saldo)}</strong>
                </span>
                {comparar(cobro.vuelto, '0') > 0 && (
                  <span className="rounded bg-estado-completado px-2 py-0.5 whitespace-nowrap text-estado-completado-fg lg:text-lg">
                    Vuelto: <strong>{formatearUSD(cobro.vuelto)}</strong>
                  </span>
                )}
              </p>
            </div>
            <Button
              type="submit"
              size="lg"
              className="lg:w-full"
              cargando={enviando}
              disabled={elegidos.length === 0}
            >
              {enviando ? 'Procesando…' : esAbono ? 'Registrar abono' : 'Cobrar'}
            </Button>
            {errorGeneral && <div className="col-span-full lg:order-first">{errorGeneral}</div>}
          </div>
        </section>
      </div>
    </form>
  )
}
