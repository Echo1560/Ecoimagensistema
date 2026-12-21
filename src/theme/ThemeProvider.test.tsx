import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Button } from '@/components/ui/button'
import { ThemeProvider } from './ThemeProvider'
import { useTema } from './theme-context'

function Sonda() {
  const { tema, efectivo, cambiarTema } = useTema()
  return (
    <button onClick={() => cambiarTema('noche')}>
      {tema}/{efectivo}
    </button>
  )
}

describe('ThemeProvider', () => {
  beforeEach(() => {
    window.localStorage.clear()
    document.documentElement.classList.remove('dark')
  })
  afterEach(() => window.localStorage.clear())

  it('usa el tema del sistema por defecto', () => {
    render(
      <ThemeProvider>
        <Sonda />
      </ThemeProvider>,
    )
    expect(screen.getByRole('button')).toHaveTextContent('sistema/claro')
    expect(document.documentElement).not.toHaveClass('dark')
  })

  it('cambia a noche, aplica .dark y persiste', () => {
    render(
      <ThemeProvider>
        <Sonda />
      </ThemeProvider>,
    )
    act(() => screen.getByRole('button').click())
    expect(document.documentElement).toHaveClass('dark')
    expect(window.localStorage.getItem('ecoimagen.tema')).toBe('noche')
  })

  it('recupera la elección guardada', () => {
    window.localStorage.setItem('ecoimagen.tema', 'noche')
    render(
      <ThemeProvider>
        <Sonda />
      </ThemeProvider>,
    )
    expect(screen.getByRole('button')).toHaveTextContent('noche/noche')
  })
})

describe('Button', () => {
  it('cargando deshabilita y marca aria-busy', () => {
    render(<Button cargando>Guardar</Button>)
    const b = screen.getByRole('button', { name: 'Guardar' })
    expect(b).toBeDisabled()
    expect(b).toHaveAttribute('aria-busy', 'true')
  })
})
