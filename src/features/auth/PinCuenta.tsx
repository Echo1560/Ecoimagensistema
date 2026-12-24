import { useEffect, useRef, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { Aviso } from '@/components/ui/aviso'
import { Button } from '@/components/ui/button'
import { Campo } from '@/components/ui/campo'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { mensajeDeError } from '@/lib/errores'
import { useAuth } from './auth-context'
import { definirPin, estadoPin, quitarPin, type EstadoPin } from './cambioUsuario'

/** Tarjeta de PIN de «Mi cuenta» (TITA-246): se muestra dentro de la página de la cuenta. */
export function PinCuenta() {
  const { perfil } = useAuth()
  const [estado, setEstado] = useState<EstadoPin | null>(null)
  const [error, setError] = useState('')
  const [noCoinciden, setNoCoinciden] = useState(false)
  const campoRepetido = useRef<HTMLInputElement>(null)
  const [pin, setPin] = useState('')
  const [repetido, setRepetido] = useState('')
  const [guardando, setGuardando] = useState(false)

  useEffect(() => {
    let vigente = true
    estadoPin()
      .then((e) => vigente && setEstado(e))
      .catch((e) => vigente && setError(mensajeDeError(e)))
    return () => {
      vigente = false
    }
  }, [])

  async function guardar(e: FormEvent) {
    e.preventDefault()
    setError('')
    if (pin !== repetido) {
      setNoCoinciden(true)
      campoRepetido.current?.focus()
      return
    }
    setGuardando(true)
    try {
      await definirPin(pin)
      setPin('')
      setRepetido('')
      setEstado(await estadoPin())
      toast.success('PIN guardado.')
    } catch (err) {
      setError(mensajeDeError(err))
    } finally {
      setGuardando(false)
    }
  }

  async function quitar() {
    setError('')
    setGuardando(true)
    try {
      await quitarPin()
      setEstado(await estadoPin())
      toast.success('PIN quitado.')
    } catch (err) {
      setError(mensajeDeError(err))
    } finally {
      setGuardando(false)
    }
  }

  if (!perfil) return null
  const conContrasena = estado?.sesion_con_contrasena ?? false

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>PIN para cambio rápido de usuario</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Con un PIN de 4 a 6 dígitos puede volver a entrar sin escribir correo y contraseña, en
            este equipo y durante 12 horas después de iniciar sesión con contraseña. 5 PIN
            incorrectos seguidos lo bloquean.
          </p>
          {estado && (
            <p role="status" className="text-sm font-medium">
              {estado.bloqueado
                ? 'Su PIN está bloqueado: inicie sesión con contraseña para desbloquearlo.'
                : estado.pin_definido
                  ? 'Tiene un PIN definido.'
                  : 'Aún no tiene PIN.'}
            </p>
          )}
          {estado && !conContrasena && (
            <p className="text-sm text-muted-foreground">
              Para definir o cambiar el PIN, cierre sesión y entre con su contraseña.
            </p>
          )}
          {conContrasena && (
            <form onSubmit={(e) => void guardar(e)} className="space-y-3">
              <Campo etiqueta="PIN nuevo (4 a 6 dígitos)">
                {(c) => (
                  <Input
                    {...c}
                    type="password"
                    inputMode="numeric"
                    autoComplete="new-password"
                    pattern="[0-9]{4,6}"
                    minLength={4}
                    maxLength={6}
                    required
                    value={pin}
                    onChange={(e) => {
                      setNoCoinciden(false)
                      setPin(e.target.value.replace(/\D/g, ''))
                    }}
                  />
                )}
              </Campo>
              <Campo
                etiqueta="Repita el PIN"
                error={noCoinciden ? 'Los dos PIN no coinciden.' : undefined}
              >
                {(c) => (
                  <Input
                    {...c}
                    ref={campoRepetido}
                    type="password"
                    inputMode="numeric"
                    autoComplete="new-password"
                    pattern="[0-9]{4,6}"
                    minLength={4}
                    maxLength={6}
                    required
                    value={repetido}
                    onChange={(e) => {
                      setNoCoinciden(false)
                      setRepetido(e.target.value.replace(/\D/g, ''))
                    }}
                  />
                )}
              </Campo>
              <div className="flex gap-2">
                <Button type="submit" cargando={guardando}>
                  {estado?.pin_definido ? 'Cambiar PIN' : 'Guardar PIN'}
                </Button>
                {estado?.pin_definido && (
                  <Button
                    type="button"
                    variant="contorno"
                    disabled={guardando}
                    onClick={() => void quitar()}
                  >
                    Quitar PIN
                  </Button>
                )}
              </div>
            </form>
          )}
          {error && <Aviso tipo="error">{error}</Aviso>}
        </CardContent>
      </Card>
    </>
  )
}
