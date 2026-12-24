import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { aErrorApp } from '@/lib/errores'
import { AuthContext } from './auth-context'
import { LoginPage } from './LoginPage'

it('ante un fallo muestra el error y vuelve a la contraseña sin borrar lo escrito', async () => {
  const iniciarSesion = vi
    .fn()
    .mockRejectedValue(aErrorApp({ code: 'invalid_credentials', message: 'x' }))
  render(
    <AuthContext.Provider
      value={{ cargando: false, perfil: null, iniciarSesion, cerrarSesion: vi.fn() }}
    >
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>
    </AuthContext.Provider>,
  )
  fireEvent.change(screen.getByLabelText('Correo'), { target: { value: 'a@ejemplo.test' } })
  fireEvent.change(screen.getByLabelText('Contraseña'), { target: { value: 'mala' } })
  fireEvent.click(screen.getByRole('button', { name: 'Ingresar' }))
  expect(await screen.findByRole('alert')).toBeInTheDocument()
  expect(screen.getByLabelText('Correo')).toHaveValue('a@ejemplo.test')
  expect(screen.getByLabelText('Contraseña')).toHaveFocus()
  expect(screen.getByLabelText('Contraseña')).not.toHaveAttribute('aria-invalid')
})
