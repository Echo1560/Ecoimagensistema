import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SalaPage, INTERVALO_SALA_MS } from './SalaPage'

const listarSala = vi.fn()
vi.mock('@/features/turnos/api', () => ({ listarSala: () => listarSala() }))

const l = (codigo: string, area: string, min: number) => ({
  codigo,
  area,
  llamado_at: `2026-12-21T15:${String(min).padStart(2, '0')}:00Z`,
})

describe('SalaPage', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    listarSala.mockReset()
  })
  afterEach(() => vi.useRealTimers())

  it('muestra el último llamado en grande y los anteriores, sin datos del paciente', async () => {
    listarSala.mockResolvedValue([
      l('ECO-003', 'ECO', 5),
      l('LAB-012', 'LAB', 3),
      l('RX-001', 'RX', 1),
    ])
    render(<SalaPage onAviso={vi.fn()} />)
    await act(() => vi.advanceTimersByTimeAsync(10))
    expect(screen.getByTestId('sala-actual')).toHaveTextContent('ECO-003')
    expect(screen.getByLabelText('Últimos llamados')).toHaveTextContent('LAB-012')
    expect(screen.getByLabelText('Últimos llamados')).toHaveTextContent('RX-001')
  })

  it('suena solo cuando aparece un llamado nuevo y el sonido está activado', async () => {
    const aviso = vi.fn()
    listarSala.mockResolvedValue([l('LAB-001', 'LAB', 1)])
    render(<SalaPage onAviso={aviso} />)
    await act(() => vi.advanceTimersByTimeAsync(10))
    // Activar el sonido hace sonar una prueba; se descarta.
    await act(async () => screen.getByRole('button', { name: 'Activar sonido' }).click())
    aviso.mockClear()

    await act(() => vi.advanceTimersByTimeAsync(INTERVALO_SALA_MS))
    expect(aviso).not.toHaveBeenCalled() // mismo llamado

    listarSala.mockResolvedValue([l('ECO-002', 'ECO', 2), l('LAB-001', 'LAB', 1)])
    await act(() => vi.advanceTimersByTimeAsync(INTERVALO_SALA_MS))
    expect(aviso).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('sala-actual')).toHaveTextContent('ECO-002')
  })

  it('sin llamados lo dice', async () => {
    listarSala.mockResolvedValue([])
    render(<SalaPage onAviso={vi.fn()} />)
    await act(() => vi.advanceTimersByTimeAsync(10))
    expect(screen.getByText('Aún no hay turnos llamados.')).toBeInTheDocument()
  })
})
