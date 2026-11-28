import { render, screen } from '@testing-library/react'
import { App } from '@/app/App'

describe('App', () => {
  it('sin sesión, muestra el inicio de sesión con el nombre del centro', async () => {
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Ecoimagen Rocafuerte' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ingresar' })).toBeInTheDocument()
  })
})
