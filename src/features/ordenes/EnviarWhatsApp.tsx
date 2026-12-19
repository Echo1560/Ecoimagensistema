import { useState } from 'react'
import { mensajeDeError } from '@/lib/errores'
import { mensajeResultados, mensajeTurno, normalizarCelularEC, urlWhatsApp } from '@/lib/whatsapp'
import { crearEnlaceResultado, urlEnlaceResultado } from '@/features/resultados-paciente/api'
import { datosImpresion } from './api'
import { Button } from '@/components/ui/button'

/**
 * Botones «Enviar turno por WhatsApp» y «Enviar resultados por WhatsApp» (M6-03).
 * Abren WhatsApp con el mensaje prellenado; Recepción confirma el envío.
 */
export function EnviarWhatsApp({
  ordenId,
  telefono,
  conResultados,
}: {
  ordenId: number
  telefono: string
  conResultados: boolean
}) {
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')
  const valido = normalizarCelularEC(telefono) !== null

  async function enviar(que: 'turno' | 'resultados') {
    setError('')
    // Se abre ya, dentro del clic: tras un await el navegador bloquearía la ventana.
    const ventana = window.open('', '_blank')
    if (ventana) ventana.opener = null
    setOcupado(true)
    try {
      const orden = await datosImpresion(ordenId)
      let mensaje: string
      if (que === 'turno') {
        mensaje = mensajeTurno(orden.paciente.nombre, orden.codigo, orden.turnos)
      } else {
        const { token } = await crearEnlaceResultado(ordenId)
        mensaje = mensajeResultados(orden.paciente.nombre, orden.codigo, urlEnlaceResultado(token))
      }
      const url = urlWhatsApp(telefono, mensaje)
      if (!url) throw new Error('El celular del paciente no es válido.')
      if (ventana) ventana.location.href = url
      else window.location.href = url
    } catch (e) {
      ventana?.close()
      setError(mensajeDeError(e))
    } finally {
      setOcupado(false)
    }
  }

  return (
    <div className="space-y-1">
      <div className="flex flex-wrap gap-2">
        <Button
          variant="contorno"
          size="sm"
          type="button"
          onClick={() => void enviar('turno')}
          disabled={ocupado || !valido}
        >
          Enviar turno por WhatsApp
        </Button>
        {conResultados && (
          <Button
            variant="contorno"
            size="sm"
            type="button"
            onClick={() => void enviar('resultados')}
            disabled={ocupado || !valido}
          >
            Enviar resultados por WhatsApp
          </Button>
        )}
      </div>
      {!valido && (
        <p className="text-sm text-muted-foreground">
          El celular del paciente no es válido para WhatsApp (debe ser 09XXXXXXXX).
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-error-fg">
          {error}
        </p>
      )}
    </div>
  )
}
