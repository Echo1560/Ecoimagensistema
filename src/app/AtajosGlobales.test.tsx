import { fireEvent, render, screen } from '@testing-library/react'
import { AtajosGlobales } from './AtajosGlobales'

describe('AtajosGlobales', () => {
  it('Ctrl+Enter envía el formulario con el foco', () => {
    const enviar = vi.fn((e: { preventDefault: () => void }) => e.preventDefault())
    render(
      <>
        <AtajosGlobales />
        <form onSubmit={enviar}>
          <input aria-label="monto" />
          <button type="submit">Cobrar</button>
        </form>
      </>,
    )
    fireEvent.keyDown(screen.getByLabelText('monto'), { key: 'Enter', ctrlKey: true })
    expect(enviar).toHaveBeenCalledTimes(1)
  })

  it('Ctrl+Enter no envía si el botón de envío está deshabilitado', () => {
    const enviar = vi.fn((e: { preventDefault: () => void }) => e.preventDefault())
    render(
      <>
        <AtajosGlobales />
        <form onSubmit={enviar}>
          <input aria-label="monto" />
          <button type="submit" disabled>
            Cobrar
          </button>
        </form>
      </>,
    )
    fireEvent.keyDown(screen.getByLabelText('monto'), { key: 'Enter', ctrlKey: true })
    expect(enviar).not.toHaveBeenCalled()
  })

  it('? abre la lista de atajos fuera de los campos', () => {
    render(<AtajosGlobales />)
    fireEvent.keyDown(document.body, { key: '?' })
    expect(screen.getByRole('dialog', { name: 'Atajos de teclado' })).toBeInTheDocument()
  })

  it('? dentro de un input no abre la lista', () => {
    render(
      <>
        <AtajosGlobales />
        <input aria-label="texto" />
      </>,
    )
    fireEvent.keyDown(screen.getByLabelText('texto'), { key: '?' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('? no abre la lista si ya hay un modal abierto', () => {
    render(
      <>
        <AtajosGlobales />
        <div role="dialog" aria-modal="true" aria-label="Otro" />
      </>,
    )
    fireEvent.keyDown(document.body, { key: '?' })
    expect(screen.queryByRole('dialog', { name: 'Atajos de teclado' })).not.toBeInTheDocument()
  })
})
