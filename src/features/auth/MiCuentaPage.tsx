import { useEffect, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { mensajeDeError } from '@/lib/errores'
import { useAuth } from './auth-context'
import { definirPin, estadoPin, quitarPin, type EstadoPin } from './cambioUsuario'
import { ETIQUETA_ROL, esRol } from './permisos'

export function MiCuentaPage() {
  const { perfil } = useAuth()
  const [estado, setEstado] = useState<EstadoPin | null>(null)
  const [error, setError] = useState('')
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
      setError('Los dos PIN no coinciden.')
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
    <div className="max-w-xl space-y-4">
      <h1 className="text-2xl font-semibold">Mi cuenta</h1>
      <Card>
        <CardContent className="pt-6">
          <p className="font-medium">{perfil.nombre}</p>
          <p className="text-sm text-muted-foreground">
            {esRol(perfil.rol) ? ETIQUETA_ROL[perfil.rol] : perfil.rol}
          </p>
        </CardContent>
      </Card>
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
              <div className="space-y-1">
                <label htmlFor="pin-nuevo" className="text-sm font-medium">
                  PIN nuevo (4 a 6 dígitos)
                </label>
                <Input
                  id="pin-nuevo"
                  type="password"
                  inputMode="numeric"
                  autoComplete="new-password"
                  pattern="[0-9]{4,6}"
                  minLength={4}
                  maxLength={6}
                  required
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="pin-repetido" className="text-sm font-medium">
                  Repita el PIN
                </label>
                <Input
                  id="pin-repetido"
                  type="password"
                  inputMode="numeric"
                  autoComplete="new-password"
                  pattern="[0-9]{4,6}"
                  minLength={4}
                  maxLength={6}
                  required
                  value={repetido}
                  onChange={(e) => setRepetido(e.target.value.replace(/\D/g, ''))}
                />
              </div>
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
          {error && (
            <p
              role="alert"
              className="rounded-md bg-error px-3 py-2 text-sm font-medium text-error-fg"
            >
              {error}
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
