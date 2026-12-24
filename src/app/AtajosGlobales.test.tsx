import { fireEvent, render as renderBase, screen } from '@testing-library/react'
import { useState, type ReactElement } from 'react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { AtajosGlobales as Atajos } from './AtajosGlobales'

const alBloquear = vi.fn()

function AtajosGlobales({ conTurnos }: { conTurnos?: boolean }) {
  const [abierto, setAbierto] = useState(false)
  return (
    <Atajos
      conTurnos={conTurnos}
      abierto={abierto}
      alCambiar={setAbierto}
      alBloquear={alBloquear}
    />
  )
}

function render(ui: ReactElement) {
  return renderBase(<MemoryRouter>{ui}</MemoryRouter>)
}

function Ruta() {
  return <p data-testid="ruta">{useLocation().pathname}</p>
}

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

  it('F8 abre Turnos del día solo si el rol lo tiene', () => {
    render(
      <>
        <AtajosGlobales conTurnos />
        <Ruta />
      </>,
    )
    fireEvent.keyDown(document.body, { key: 'F8' })
    expect(screen.getByTestId('ruta')).toHaveTextContent('/turnos')
  })

  it('F8 no hace nada sin permiso de Turnos', () => {
    render(
      <>
        <AtajosGlobales />
        <Ruta />
      </>,
    )
    fireEvent.keyDown(document.body, { key: 'F8' })
    expect(screen.getByTestId('ruta')).toHaveTextContent('/')
    expect(screen.getByTestId('ruta')).not.toHaveTextContent('/turnos')
  })

  it('F9 bloquea la sesión, también desde un campo; con Ctrl no', () => {
    render(
      <>
        <AtajosGlobales />
        <input aria-label="texto" />
      </>,
    )
    fireEvent.keyDown(screen.getByLabelText('texto'), { key: 'F9', ctrlKey: true })
    expect(alBloquear).not.toHaveBeenCalled()
    fireEvent.keyDown(screen.getByLabelText('texto'), { key: 'F9' })
    expect(alBloquear).toHaveBeenCalledTimes(1)
  })
})
