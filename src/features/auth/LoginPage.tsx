import { useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { Button } from '@/components/ui/button'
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
          <div className="space-y-1">
            <label htmlFor="correo" className="text-sm font-medium">
              Correo
            </label>
            <Input
              id="correo"
              type="email"
              autoComplete="username"
              required
              value={correo}
              onChange={(e) => setCorreo(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="clave" className="text-sm font-medium">
              Contraseña
            </label>
            <Input
              id="clave"
              type="password"
              autoComplete="current-password"
              required
              value={clave}
              onChange={(e) => setClave(e.target.value)}
            />
          </div>
          {error && (
            <p
              role="alert"
              className="rounded-md bg-error px-3 py-2 text-sm font-medium text-error-fg"
            >
              {error}
            </p>
          )}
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
