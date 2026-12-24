import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Loader2 } from 'lucide-react'
import { formatearUSD } from '@/lib/dinero'
import { mensajeDeError } from '@/lib/errores'
import { cerrarCaja, cuadreCaja, type Cuadre } from './api'
import {
  DENOMINACIONES,
  aLineas,
  cantidadValida,
  clave,
  diferencia,
  resultado,
  subtotal,
  totalContado,
} from './conteo'
import { Aviso } from '@/components/ui/aviso'
import { Button } from '@/components/ui/button'
import { Campo } from '@/components/ui/campo'
import { DialogoConfirmar } from '@/components/ui/dialogo-confirmar'
import { EstadoCarga } from '@/components/ui/estado-carga'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'

const MAX_OBS = 300

/** Arqueo por denominación con total y diferencia en vivo; cierra la caja con confirmación. */
export function ArqueoForm({ sesionId, onCerrada }: { sesionId: number; onCerrada: () => void }) {
  const [cuadre, setCuadre] = useState<Cuadre | null>(null)
  const [error, setError] = useState('')
  const [textos, setTextos] = useState<Record<string, string>>({})
  const [observacion, setObservacion] = useState('')
  const [confirmando, setConfirmando] = useState(false)
  const [verificando, setVerificando] = useState(false)
  const formulario = useRef<HTMLFormElement>(null)

  useEffect(() => {
    let vigente = true
    cuadreCaja(sesionId)
      .then((c) => vigente && setCuadre(c))
      .catch((e: unknown) => vigente && setError(mensajeDeError(e)))
    return () => {
      vigente = false
    }
  }, [sesionId])

  const { cantidades, invalido } = useMemo(() => {
    const c: Record<string, number> = {}
    let malo = false
    for (const d of DENOMINACIONES) {
      const n = cantidadValida(textos[clave(d)] ?? '')
      if (n === null) malo = true
      else c[clave(d)] = n
    }
    return { cantidades: c, invalido: malo }
  }, [textos])

  if (!cuadre) {
    return error ? (
      <Aviso tipo="error">{error}</Aviso>
    ) : (
      <EstadoCarga forma="ficha" etiqueta="Cargando caja…" />
    )
  }

  const contado = invalido ? '0.00' : totalContado(cantidades)
  const dif = diferencia(contado, cuadre.efectivo_esperado)
  const res = resultado(dif)
  const textoDif =
    res === 'CUADRA'
      ? 'La caja cuadra'
      : `${res === 'FALTANTE' ? 'Faltante' : 'Sobrante'} de ${formatearUSD(dif.replace('-', ''))}`
  const claseDif =
    res === 'CUADRA'
      ? 'bg-estado-completado text-estado-completado-fg'
      : res === 'FALTANTE'
        ? 'bg-error text-error-fg'
        : 'bg-estado-validar text-estado-validar-fg'

  // Vuelve a pedir el cuadre: pudo entrar un cobro desde que se abrió la pantalla.
  async function pedirConfirmacion() {
    if (verificando) return
    setVerificando(true)
    setError('')
    try {
      setCuadre(await cuadreCaja(sesionId))
      setConfirmando(true)
    } catch (e) {
      setError(mensajeDeError(e))
    } finally {
      setVerificando(false)
    }
  }

  /** Enter pasa al campo siguiente y Mayús+Enter al anterior: contar billetes nunca cierra la caja. */
  function pasarConEnter(ev: KeyboardEvent<HTMLFormElement>) {
    if (ev.key !== 'Enter' || !(ev.target instanceof HTMLInputElement)) return
    ev.preventDefault()
    const campos = Array.from(
      formulario.current?.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
        'input, textarea',
      ) ?? [],
    )
    const destino = campos[campos.indexOf(ev.target) + (ev.shiftKey ? -1 : 1)]
    destino?.focus()
    destino?.select()
  }

  return (
    // En el celular, la diferencia queda sola y pegajosa arriba; con espacio, todo el cuadre al lado.
    <div className="flex max-w-5xl flex-col gap-4 md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] md:items-start">
      <form
        ref={formulario}
        aria-label="Arqueo de caja"
        className="space-y-3 rounded-lg border bg-surface p-4"
        onSubmit={(ev) => ev.preventDefault()}
        onKeyDown={pasarConEnter}
      >
        <h2 className="text-lg font-semibold">Contar el efectivo</h2>
        <p className="text-sm text-muted-foreground">
          Escriba cuántos billetes y monedas hay de cada valor. Lo que no tenga, déjelo vacío. Enter
          pasa al siguiente.
        </p>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-muted-foreground">
              <th scope="col" className="py-1 font-medium">
                Denominación
              </th>
              <th scope="col" className="py-1 font-medium">
                Cantidad
              </th>
              <th scope="col" className="py-1 text-right font-medium">
                Subtotal
              </th>
            </tr>
          </thead>
          <tbody>
            {DENOMINACIONES.map((d) => {
              const k = clave(d)
              const malo = cantidadValida(textos[k] ?? '') === null
              return (
                <tr key={k} className="border-t">
                  <td className="py-0.5">
                    <label htmlFor={`cant-${k}`}>{d.etiqueta}</label>
                  </td>
                  <td className="py-0.5">
                    <Input
                      id={`cant-${k}`}
                      inputMode="numeric"
                      enterKeyHint="next"
                      autoComplete="off"
                      value={textos[k] ?? ''}
                      onChange={(ev) => setTextos((t) => ({ ...t, [k]: ev.target.value }))}
                      aria-invalid={malo || undefined}
                      aria-describedby={malo ? 'cantidad-invalida' : undefined}
                      className="w-24 tabular-nums max-md:scroll-mt-20"
                    />
                  </td>
                  <td className="py-0.5 text-right whitespace-nowrap tabular-nums">
                    {formatearUSD(subtotal(d, cantidades[k] ?? 0))}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {invalido && (
          <p id="cantidad-invalida" role="alert" className="text-sm text-error-fg">
            Use solo números enteros (0 a 100000) en las cantidades.
          </p>
        )}
        <Campo etiqueta="Observación" opcional>
          {(c) => (
            <Textarea
              {...c}
              value={observacion}
              maxLength={MAX_OBS}
              onChange={(ev) => setObservacion(ev.target.value)}
              rows={2}
            />
          )}
        </Campo>
      </form>

      <section
        aria-label="Resumen del cuadre"
        className="space-y-3 max-md:contents md:sticky md:top-[calc(var(--alto-barra)+1rem)]"
      >
        <div className="space-y-2 rounded-lg border bg-surface p-4">
          <h2 className="text-lg font-semibold">Cuadre</h2>
          <dl className="space-y-1 text-sm">
            <Linea t="Fondo inicial" v={cuadre.fondo_inicial} />
            <Linea t="+ Cobros en efectivo" v={cuadre.pagos_efectivo} />
            <Linea t="− Devoluciones en efectivo" v={cuadre.devoluciones_efectivo} />
            <Linea t="− Egresos de caja chica" v={cuadre.egresos_efectivo} />
            <Linea t="+ Ingresos extraordinarios" v={cuadre.ingresos_efectivo} />
            <Linea t="Efectivo esperado" v={cuadre.efectivo_esperado} fuerte />
            <Linea t="Efectivo contado" v={contado} fuerte />
          </dl>
          <p className="text-xs text-muted-foreground">
            Transferencias cobradas: {formatearUSD(cuadre.pagos_transferencia)} (no entran en el
            efectivo).
          </p>
        </div>
        <p
          role="status"
          className={cn(
            'rounded-lg p-3 text-center text-lg font-bold tabular-nums max-md:sticky max-md:top-[calc(var(--alto-barra)+0.5rem)] max-md:z-pegajoso max-md:order-first max-md:shadow-md',
            claseDif,
          )}
        >
          {textoDif}
        </p>
        {error && <Aviso tipo="error">{error}</Aviso>}
        <Button
          className="w-full"
          disabled={invalido}
          aria-busy={verificando || undefined}
          onClick={() => void pedirConfirmacion()}
        >
          {verificando && <Loader2 className="animate-spin" aria-hidden />}
          Cerrar caja
        </Button>
      </section>

      <DialogoConfirmar
        abierto={confirmando}
        alCambiar={setConfirmando}
        titulo={`¿Cerrar la caja${cuadre.cajero ? ` de ${cuadre.cajero}` : ''}?`}
        descripcion="Al cerrar ya no se podrán registrar cobros ni cambios en esta caja. Solo el administrador puede reabrirla."
        cancelar="Volver a contar"
        confirmar="Sí, cerrar caja"
        tono="principal"
        alConfirmar={async () => {
          await cerrarCaja(sesionId, aLineas(cantidades), observacion)
          onCerrada()
        }}
      >
        <p>
          Contó {formatearUSD(contado)} y se esperaban {formatearUSD(cuadre.efectivo_esperado)}:{' '}
          <strong>{textoDif.toLowerCase()}</strong>.
        </p>
      </DialogoConfirmar>
    </div>
  )
}

function Linea({ t, v, fuerte }: { t: string; v: string; fuerte?: boolean }) {
  return (
    <div className={`flex justify-between gap-2 ${fuerte ? 'border-t pt-1 font-semibold' : ''}`}>
      <dt>{t}</dt>
      <dd className="tabular-nums">{formatearUSD(v)}</dd>
    </div>
  )
}
