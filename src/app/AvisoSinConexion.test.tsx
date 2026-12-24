import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AvisoSinConexion } from '@/app/AvisoSinConexion'

function fijarConexion(enLinea: boolean) {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(enLinea)
}

describe('AvisoSinConexion', () => {
  afterEach(() => vi.restoreAllMocks())

  it('con conexión no muestra nada', () => {
    fijarConexion(true)
    render(<AvisoSinConexion />)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('sin conexión muestra el aviso', () => {
    fijarConexion(false)
    render(<AvisoSinConexion />)
    expect(screen.getByRole('alert')).toHaveTextContent('Sin conexión')
  })

  it('aparece al perder la conexión y desaparece al recuperarla', () => {
    fijarConexion(true)
    render(<AvisoSinConexion />)
    act(() => {
      fijarConexion(false)
      window.dispatchEvent(new Event('offline'))
    })
    expect(screen.getByRole('alert')).toBeInTheDocument()
    act(() => {
      fijarConexion(true)
      window.dispatchEvent(new Event('online'))
    })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
