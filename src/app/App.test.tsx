import { render, screen } from '@testing-library/react'
import { App } from '@/app/App'

describe('App', () => {
  it('muestra el nombre del centro', () => {
    render(<App />)
    expect(screen.getByRole('heading', { name: 'Ecoimagen Rocafuerte' })).toBeInTheDocument()
  })
})
