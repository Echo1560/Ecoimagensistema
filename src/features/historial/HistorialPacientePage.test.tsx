import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { HistorialPacientePage } from './HistorialPacientePage'

vi.mock('./HistorialPaciente', () => ({
  HistorialPaciente: ({
    pacienteId,
    puedeEntregar,
  }: {
    pacienteId: number
    puedeEntregar?: boolean
  }) => (
    <p>
      Historial {pacienteId} {puedeEntregar ? 'con entrega' : 'sin entrega'}
    </p>
  ),
}))

function ir(ruta: string, state?: unknown) {
  render(
    <MemoryRouter initialEntries={[{ pathname: ruta, state }]}>
      <Routes>
        <Route path="pacientes/:pacienteId/historial" element={<HistorialPacientePage />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('HistorialPacientePage', () => {
  it('abre el historial del paciente de la ruta, sin marcar entregas', () => {
    ir('/pacientes/7/historial')
    expect(screen.getByText('Historial 7 sin entrega')).toBeInTheDocument()
  })

  it('rechaza un identificador no válido', () => {
    ir('/pacientes/abc/historial')
    expect(screen.getByRole('alert')).toHaveTextContent('Paciente no válido.')
  })

  it('"Volver" va a la bandeja por defecto', () => {
    ir('/pacientes/7/historial')
    expect(screen.getByRole('link', { name: /Volver a la bandeja/ })).toHaveAttribute(
      'href',
      '/bandeja',
    )
  })

  it('"Volver" regresa a Estudios si se llegó desde allí', () => {
    ir('/pacientes/7/historial', { origen: '/estudios' })
    expect(screen.getByRole('link', { name: /Volver a estudios/ })).toHaveAttribute(
      'href',
      '/estudios',
    )
  })

  it('ignora un origen desconocido', () => {
    ir('/pacientes/7/historial', { origen: 'https://x.test' })
    expect(screen.getByRole('link', { name: /Volver a la bandeja/ })).toHaveAttribute(
      'href',
      '/bandeja',
    )
  })

  it.each(['constructor', 'toString', '__proto__'])(
    'ignora un origen heredado del prototipo (%s)',
    (origen) => {
      ir('/pacientes/7/historial', { origen })
      expect(screen.getByRole('link', { name: /Volver a la bandeja/ })).toHaveAttribute(
        'href',
        '/bandeja',
      )
    },
  )
})
