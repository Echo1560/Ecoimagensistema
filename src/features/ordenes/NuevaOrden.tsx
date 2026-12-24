import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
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
import { calcularCobro } from './cobro'
import { ImprimirOrden } from './ImprimirOrden'
import { SelectorMedico, type MedicoElegido } from '@/features/medicos/SelectorMedico'
import { Button } from '@/components/ui/button'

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

const CLASE_CAMPO = 'w-full rounded border px-3 py-2'

function normalizar(t: string): string {
  return t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

function montoTexto(t: string): string {
  return t.trim().replace(',', '.')
}

export function NuevaOrden({ paciente, onCerrar, ordenDeCita }: Props) {
  const [caja, setCaja] = useState<CajaActual | null | undefined>(undefined)
  const [servicios, setServicios] = useState<Servicio[]>([])
  const [errorCarga, setErrorCarga] = useState('')

  const [busqueda, setBusqueda] = useState('')
  const [elegidos, setElegidos] = useState<ServicioOrden[]>([])
  const [perfiles, setPerfiles] = useState<PerfilExamen[]>([])
  const [aviso, setAviso] = useState('')
  const [cargandoPerfil, setCargandoPerfil] = useState(false)
  const [origen, setOrigen] = useState<'VENTANILLA' | 'EXTERNA'>('VENTANILLA')
  const [medico, setMedico] = useState<MedicoElegido>({ id: null, texto: '' })
  const [archivo, setArchivo] = useState<File | null>(null)
  // Ruta del adjunto ya subido (archivo + ruta), para no volver a subirlo en un reintento.
  const subido = useRef<{ archivo: File; ruta: string } | null>(null)

  const [descuento, setDescuento] = useState('')
  const [motivo, setMotivo] = useState('')
  const [correoAdmin, setCorreoAdmin] = useState('')
  const [claveAdmin, setClaveAdmin] = useState('')

  const [efectivo, setEfectivo] = useState('')
  const [transferencia, setTransferencia] = useState('')
  const [referencia, setReferencia] = useState('')

  const [fondo, setFondo] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState('')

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
  const entrada = useRef<HTMLInputElement>(null)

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
  }, [])

  useEffect(() => {
    if (caja?.puede_cobrar) entrada.current?.focus()
  }, [caja])

  const sugerencias = useMemo(() => {
    const q = normalizar(busqueda.trim())
    if (q === '') return []
    const ids = new Set(elegidos.map((s) => s.id))
    return servicios
      .filter((s) => !ids.has(s.id) && normalizar(`${s.codigo} ${s.nombre}`).includes(q))
      .slice(0, 8)
  }, [busqueda, servicios, elegidos])

  const sugerenciasPerfil = useMemo(() => {
    const q = normalizar(busqueda.trim())
    if (q === '') return []
    return perfiles.filter((p) => normalizar(p.nombre).includes(q)).slice(0, 3)
  }, [busqueda, perfiles])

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

  function agregar(s: Servicio) {
    if (elegidos.length >= 50) return
    setElegidos((l) => [...l, s])
    setBusqueda('')
    entrada.current?.focus()
  }

  async function agregarPerfil(p: PerfilExamen) {
    if (cargandoPerfil) return
    setCargandoPerfil(true)
    setError('')
    setAviso('')
    try {
      const r = await expandirPerfil(p.id)
      const ids = new Set(elegidos.map((s) => s.id))
      const candidatos = r.servicios.filter((s) => !ids.has(s.id))
      const nuevos = candidatos.slice(0, Math.max(0, 50 - elegidos.length))
      const sinLugar = candidatos.length - nuevos.length
      setElegidos((l) => [...l, ...nuevos])
      const partes = [
        nuevos.length === 0
          ? `El perfil ${r.nombre} no agregó servicios nuevos.`
          : `Perfil ${r.nombre}: se agregó ${nuevos.length} ${nuevos.length === 1 ? 'servicio' : 'servicios'}.`,
        ...(sinLugar > 0
          ? [`La orden admite hasta 50 servicios: ${sinLugar} del perfil no se agregó.`]
          : []),
        ...r.omitidos.map((o) => `${o.nombre} no se agregó porque está desactivado.`),
      ]
      setAviso(partes.join(' '))
      setBusqueda('')
      entrada.current?.focus()
    } catch (err) {
      setError(mensajeDeError(err))
    } finally {
      setCargandoPerfil(false)
    }
  }

  function validar(): string {
    if (elegidos.length === 0) return 'Agregue al menos un servicio.'
    if (!descuentoValido) return 'El descuento debe ser un monto válido y no mayor que el subtotal.'
    if (pideAdmin) {
      if (motivo.trim() === '') return 'Ingrese el motivo del descuento.'
      if (correoAdmin.trim() === '' || claveAdmin === '') {
        return 'El descuento necesita el usuario y la clave de un Administrador.'
      }
    }
    if (archivo) {
      const e = errorAdjunto(archivo)
      if (e) return e
    }
    if (!cobro.valido) return cobro.error ?? 'Revise los montos.'
    if (hayTransferencia && referencia.trim() === '') {
      return 'Ingrese el número de referencia de la transferencia.'
    }
    if (
      comparar(total, '0') > 0 &&
      comparar(cobro.efectivoAplicado, '0') === 0 &&
      !hayTransferencia
    ) {
      return 'Ingrese lo que paga el cliente en efectivo o por transferencia.'
    }
    return ''
  }

  async function confirmar(e: FormEvent) {
    e.preventDefault()
    if (enviando) return
    const problema = validar()
    if (problema) {
      setError(problema)
      return
    }
    setError('')
    setEnviando(true)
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
      if (err instanceof ErrorApp && err.codigo === 'DESCUENTO_NO_AUTORIZADO') setAutorizacion(null)
      setError(mensajeDeError(err))
    } finally {
      setEnviando(false)
    }
  }

  async function abrir(e: FormEvent) {
    e.preventDefault()
    const f = montoTexto(fondo)
    if (!esMontoValido(f) || comparar(f, '0') < 0) {
      setError('Ingrese un fondo inicial válido (por ejemplo 50.00).')
      return
    }
    setError('')
    setEnviando(true)
    try {
      await abrirCaja(aMonto(f))
      setCaja(await cajaActual())
    } catch (err) {
      setError(mensajeDeError(err))
    } finally {
      setEnviando(false)
    }
  }

  const nombre = `${paciente.apellidos} ${paciente.nombres}`

  if (errorCarga) {
    return (
      <div className="max-w-2xl space-y-3">
        <p
          role="alert"
          className="rounded border border-error-fg/40 bg-error p-3 text-sm text-error-fg"
        >
          {errorCarga}
        </p>
        <Button variant="contorno" type="button" onClick={onCerrar}>
          Volver a la ficha
        </Button>
      </div>
    )
  }
  if (caja === undefined) return <p aria-live="polite">Cargando…</p>

  if (resultado) {
    return (
      <article
        aria-label="Orden cobrada"
        className="max-w-2xl space-y-4 rounded-lg border bg-surface p-4"
      >
        <h2 className="text-xl font-semibold">
          {resultado.estado_pago === 'PAGADO' ? 'Orden pagada' : 'Abono registrado'}
        </h2>
        <p>
          {resultado.codigo} · {nombre} · Total {formatearUSD(aMonto(resultado.total))}
          {resultado.estado_pago !== 'PAGADO' && (
            <> · Saldo pendiente {formatearUSD(aMonto(resultado.saldo))}</>
          )}
        </p>
        {resultado.recibo && (
          <p className="text-lg font-medium">
            Recibo {resultado.recibo.numero} · {formatearUSD(aMonto(resultado.recibo.total))}
          </p>
        )}
        {comparar(cobro.vuelto, '0') > 0 && (
          <p className="rounded-lg bg-estado-completado p-3 text-2xl font-bold text-estado-completado-fg tabular-nums">
            Vuelto: {formatearUSD(cobro.vuelto)}
          </p>
        )}
        {orden && (
          <div>
            <h3 className="text-sm font-medium text-muted-foreground">Turnos</h3>
            <ul className="mt-1 flex flex-wrap gap-2">
              {orden.turnos.map((t) => (
                <li key={t.codigo} className="rounded border px-3 py-2 text-lg font-semibold">
                  {t.codigo}
                </li>
              ))}
            </ul>
          </div>
        )}
        <ImprimirOrden ordenId={resultado.orden_id} conRecibo={resultado.recibo !== null} />
        <Button type="button" autoFocus onClick={onCerrar}>
          Terminar
        </Button>
      </article>
    )
  }

  if (!caja?.puede_cobrar) {
    const cerrada = caja?.estado === 'CERRADA'
    return (
      <form
        onSubmit={(e) => void abrir(e)}
        aria-label="Abrir caja"
        className="max-w-md space-y-3 rounded-lg border bg-surface p-4"
      >
        <h2 className="text-xl font-semibold">
          {cerrada ? 'Caja cerrada' : 'Abra la caja primero'}
        </h2>
        {cerrada ? (
          <p>Su caja de hoy ya se cerró. Pida al administrador que la reabra.</p>
        ) : (
          <>
            <p>Para cobrar una orden necesita tener la caja abierta hoy.</p>
            <label className="block text-sm font-medium">
              Fondo inicial (USD)
              <input
                value={fondo}
                onChange={(e) => setFondo(e.target.value)}
                inputMode="decimal"
                autoFocus
                placeholder="0.00"
                className={CLASE_CAMPO}
              />
            </label>
          </>
        )}
        {error && (
          <p
            role="alert"
            className="rounded border border-error-fg/40 bg-error p-2 text-sm text-error-fg"
          >
            {error}
          </p>
        )}
        <div className="flex gap-2">
          {!cerrada && (
            <Button type="submit" disabled={enviando}>
              {enviando ? 'Abriendo…' : 'Abrir caja'}
            </Button>
          )}
          <Button variant="contorno" type="button" onClick={onCerrar}>
            Volver a la ficha
          </Button>
        </div>
      </form>
    )
  }

  return (
    <form
      onSubmit={(e) => void confirmar(e)}
      aria-label="Nueva orden"
      className="max-w-3xl space-y-4"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !orden) onCerrar()
      }}
    >
      <h2 className="text-xl font-semibold">Nueva orden — {nombre}</h2>

      <fieldset disabled={orden !== null} className="space-y-3 rounded-lg border bg-surface p-4">
        <legend className="px-1 text-sm font-medium">Servicios</legend>
        <div className="space-y-1">
          <label htmlFor="buscar-servicio" className="block text-sm font-medium">
            Buscar servicio (código o nombre) y presione Enter
          </label>
          <input
            id="buscar-servicio"
            ref={entrada}
            autoComplete="off"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                // Enter agrega primero un servicio; el perfil solo si nada más coincide.
                const primero = sugerencias[0]
                const perfil = sugerenciasPerfil[0]
                if (primero) agregar(primero)
                else if (perfil) void agregarPerfil(perfil)
              }
            }}
            className={CLASE_CAMPO}
          />
          {(sugerencias.length > 0 || sugerenciasPerfil.length > 0) && (
            <ul aria-label="Resultados de servicios" className="divide-y rounded border">
              {sugerenciasPerfil.map((p) => {
                const activos = p.servicios.filter((v) => v.activo)
                return (
                  <li key={`perfil-${p.id}`}>
                    <Button
                      variant="fantasma"
                      className="h-auto w-full justify-between rounded-none whitespace-normal text-left font-normal"
                      type="button"
                      aria-label={`Perfil ${p.nombre}`}
                      onClick={() => void agregarPerfil(p)}
                    >
                      <span>
                        <span className="rounded bg-muted px-1.5 py-0.5 text-xs font-medium">
                          Perfil
                        </span>{' '}
                        {p.nombre}{' '}
                        <span className="text-sm text-muted-foreground">
                          ({activos.length} {activos.length === 1 ? 'servicio' : 'servicios'})
                        </span>
                      </span>
                      <span className="font-medium">
                        {formatearUSD(sumar(...activos.map((v) => aMonto(v.precio))))}
                      </span>
                    </Button>
                  </li>
                )
              })}
              {sugerencias.map((s) => (
                <li key={s.id}>
                  <Button
                    variant="fantasma"
                    className="h-auto w-full justify-between rounded-none whitespace-normal text-left font-normal"
                    type="button"
                    onClick={() => agregar(s)}
                  >
                    <span>
                      <span className="text-sm text-muted-foreground">{s.codigo}</span> {s.nombre}
                    </span>
                    <span className="font-medium">{formatearUSD(aMonto(s.precio))}</span>
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {busqueda.trim() !== '' && sugerencias.length === 0 && sugerenciasPerfil.length === 0 && (
            <p className="text-sm text-muted-foreground">No hay servicios que coincidan.</p>
          )}
        </div>

        {aviso && (
          <p role="status" className="rounded border bg-muted p-2 text-sm">
            {aviso}
          </p>
        )}

        {elegidos.length > 0 && (
          <ul aria-label="Servicios de la orden" className="divide-y rounded border">
            {elegidos.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-2 px-3 py-2">
                <span>
                  <span className="text-sm text-muted-foreground">{s.area}</span> {s.nombre}
                </span>
                <span className="flex items-center gap-3">
                  <span className="font-medium">{formatearUSD(aMonto(s.precio))}</span>
                  <Button
                    variant="contorno"
                    size="sm"
                    type="button"
                    aria-label={`Quitar ${s.nombre}`}
                    onClick={() => setElegidos((l) => l.filter((x) => x.id !== s.id))}
                  >
                    Quitar
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm font-medium">
            Origen
            <select
              value={origen}
              onChange={(e) => {
                setOrigen(e.target.value as 'VENTANILLA' | 'EXTERNA')
                if (e.target.value !== 'EXTERNA') setArchivo(null)
              }}
              className={CLASE_CAMPO}
            >
              <option value="VENTANILLA">Ventanilla</option>
              <option value="EXTERNA">Externa (orden de otro médico)</option>
            </select>
          </label>
          <div className="block text-sm font-medium">
            Médico solicitante (opcional)
            <SelectorMedico value={medico} onChange={setMedico} className={CLASE_CAMPO} />
          </div>
        </div>
        {origen === 'EXTERNA' && (
          <label className="block text-sm font-medium">
            Foto o PDF de la orden médica (opcional, máx. 5 MB)
            <input
              type="file"
              accept={ACCEPT_ADJUNTO}
              onChange={(e) => {
                const f = e.target.files?.[0] ?? null
                const problema = f ? errorAdjunto(f) : null
                if (problema) {
                  setError(problema)
                  e.target.value = ''
                  setArchivo(null)
                } else {
                  setError('')
                  setArchivo(f)
                }
              }}
              className={CLASE_CAMPO}
            />
          </label>
        )}
      </fieldset>

      <fieldset disabled={orden !== null} className="space-y-3 rounded-lg border bg-surface p-4">
        <legend className="px-1 text-sm font-medium">
          Descuento (requiere autorización de Admin)
        </legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm font-medium">
            Descuento (USD)
            <input
              value={descuento}
              onChange={(e) => setDescuento(e.target.value)}
              inputMode="decimal"
              placeholder="0.00"
              className={CLASE_CAMPO}
            />
          </label>
          {hayDescuento && (
            <label className="block text-sm font-medium">
              Motivo del descuento
              <input
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
                className={CLASE_CAMPO}
              />
            </label>
          )}
        </div>
        {hayDescuento && autorizado && orden === null && (
          <p className="text-sm text-muted-foreground">
            Descuento autorizado por el Administrador.
          </p>
        )}
        {pideAdmin && (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm font-medium">
              Usuario del Admin (correo)
              <input
                type="email"
                autoComplete="off"
                value={correoAdmin}
                onChange={(e) => setCorreoAdmin(e.target.value)}
                className={CLASE_CAMPO}
              />
            </label>
            <label className="block text-sm font-medium">
              Clave del Admin
              <input
                type="password"
                autoComplete="off"
                value={claveAdmin}
                onChange={(e) => setClaveAdmin(e.target.value)}
                className={CLASE_CAMPO}
              />
            </label>
          </div>
        )}
        {!descuentoValido && (
          <p className="text-sm text-error-fg">El descuento no es válido o supera el subtotal.</p>
        )}
      </fieldset>

      <section aria-label="Cobro" className="space-y-3 rounded-lg border bg-surface p-4">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-right sm:max-w-xs">
          <dt className="text-left text-sm text-muted-foreground">Subtotal</dt>
          <dd>{formatearUSD(subtotal)}</dd>
          <dt className="text-left text-sm text-muted-foreground">Descuento</dt>
          <dd>-{formatearUSD(descuentoMonto)}</dd>
          <dt className="text-left font-semibold">Total</dt>
          <dd className="text-3xl font-bold tabular-nums">{formatearUSD(total)}</dd>
        </dl>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block text-sm font-medium">
            Efectivo recibido (USD)
            <input
              value={efectivo}
              onChange={(e) => setEfectivo(e.target.value)}
              inputMode="decimal"
              placeholder="0.00"
              className={CLASE_CAMPO}
            />
          </label>
          <label className="block text-sm font-medium">
            Transferencia (USD)
            <input
              value={transferencia}
              onChange={(e) => setTransferencia(e.target.value)}
              inputMode="decimal"
              placeholder="0.00"
              className={CLASE_CAMPO}
            />
          </label>
          {hayTransferencia && (
            <label className="block text-sm font-medium">
              Referencia de la transferencia
              <input
                value={referencia}
                onChange={(e) => setReferencia(e.target.value)}
                maxLength={100}
                className={CLASE_CAMPO}
              />
            </label>
          )}
        </div>
        <p aria-live="polite" className="text-lg">
          Saldo: <strong>{formatearUSD(cobro.saldo)}</strong>
          {comparar(cobro.vuelto, '0') > 0 && (
            <>
              {' '}
              · Vuelto:{' '}
              <strong className="rounded bg-estado-completado px-2 py-0.5 text-2xl text-estado-completado-fg tabular-nums">
                {formatearUSD(cobro.vuelto)}
              </strong>
            </>
          )}
        </p>
      </section>

      {error && (
        <p
          role="alert"
          className="rounded border border-error-fg/40 bg-error p-3 text-sm text-error-fg"
        >
          {error}
        </p>
      )}
      {orden && (
        <p className="text-sm text-muted-foreground">
          {ordenDeCita
            ? `La orden ${orden.codigo} nació de la cita. Registre el cobro: no se creará otra orden.`
            : `La orden ${orden.codigo} ya se creó. Corrija el dato indicado y confirme de nuevo: no se creará otra.`}
        </p>
      )}

      <div className="flex gap-2">
        <Button type="submit" disabled={enviando || elegidos.length === 0}>
          {enviando
            ? 'Procesando…'
            : comparar(cobro.saldo, '0') > 0 && comparar(cobro.saldo, total) < 0
              ? 'Registrar abono'
              : 'Cobrar'}
        </Button>
        <Button variant="contorno" type="button" onClick={onCerrar}>
          {orden ? 'Salir' : 'Cancelar (Esc)'}
        </Button>
      </div>
    </form>
  )
}
