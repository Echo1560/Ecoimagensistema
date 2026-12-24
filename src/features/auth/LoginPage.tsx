import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { Aviso } from '@/components/ui/aviso'
import { Button } from '@/components/ui/button'
import { Campo } from '@/components/ui/campo'
import { Input } from '@/components/ui/input'
import { mensajeDeError } from '@/lib/errores'
import { useAuth } from './auth-context'
import { secretoDispositivo } from './cambioUsuario'

export function LoginPage() {
  const { cargando, perfil, iniciarSesion } = useAuth()
  const ubicacion = useLocation()
  const [correo, setCorreo] = useState('')
  const [clave, setClave] = useState('')
  const [error, setError] = useState('')
  const [enviando, setEnviando] = useState(false)
  const campoClave = useRef<HTMLInputElement>(null)

  // El botón estuvo deshabilitado y perdió el foco. Va siempre a la contraseña, sea cual sea el
  // fallo: no debe insinuar si el correo existe.
  useEffect(() => {
    if (error) campoClave.current?.focus()
  }, [error])

  // Única navegación al entrar: con dos, la segunda pisaba lo primero que abría el usuario.
  if (!cargando && perfil) {
    const desde = (ubicacion.state as { desde?: string } | null)?.desde
    return <Navigate to={desde ?? '/'} replace />
  }

  async function enviar(e: FormEvent) {
    e.preventDefault()
    setError('')
    setEnviando(true)
    try {
      await iniciarSesion(correo, clave)
    } catch (err) {
      setError(mensajeDeError(err))
    } finally {
      setEnviando(false)
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-gradient-to-br from-primary/15 via-background to-marca/15 p-4">
      <div className="w-full max-w-sm animate-in overflow-hidden rounded-lg border bg-surface shadow-md duration-panel ease-entrada fade-in-0 slide-in-from-bottom-2 motion-reduce:animate-none">
        <div aria-hidden className="h-1.5 bg-marca" />
        <form onSubmit={(e) => void enviar(e)} className="space-y-4 p-6">
          <div className="flex items-center gap-2">
            <span aria-hidden className="size-3 rounded-full bg-marca" />
            <h1 className="text-xl font-semibold">Ecoimagen Rocafuerte</h1>
          </div>
          <p className="text-sm text-muted-foreground">Inicie sesión para continuar.</p>
          <Campo etiqueta="Correo">
            {(c) => (
              <Input
                {...c}
                type="email"
                autoComplete="username"
                required
                value={correo}
                onChange={(e) => setCorreo(e.target.value)}
              />
            )}
          </Campo>
          <Campo etiqueta="Contraseña">
            {(c) => (
              <Input
                {...c}
                ref={campoClave}
                type="password"
                autoComplete="current-password"
                required
                value={clave}
                onChange={(e) => setClave(e.target.value)}
              />
            )}
          </Campo>
          {error && <Aviso tipo="error">{error}</Aviso>}
          <Button type="submit" cargando={enviando} className="w-full">
            {enviando ? 'Ingresando…' : 'Ingresar'}
          </Button>
          {secretoDispositivo(false) && (
            <p className="text-center text-sm">
              <Link to="/bloqueo" className="text-primary underline-offset-4 hover:underline">
                Cambiar de usuario con PIN
              </Link>
            </p>
          )}
        </form>
      </div>
    </main>
  )
}
