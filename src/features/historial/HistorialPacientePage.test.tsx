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

function ir(ruta: string) {
  render(
    <MemoryRouter initialEntries={[ruta]}>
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
})
