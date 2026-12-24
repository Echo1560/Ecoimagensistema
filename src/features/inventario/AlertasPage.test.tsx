import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./alertas', async (orig) => ({
  ...(await orig<typeof import('./alertas')>()),
  cargarAlertas: vi.fn(),
}))
vi.mock('./api', () => ({ marcarReposicionPedida: vi.fn() }))

import { cargarAlertas, type Alertas } from './alertas'
import { marcarReposicionPedida } from './api'
import { AlertasPage } from './AlertasPage'

const conReposicion = {
  lotes: [],
  faltantes: [],
  reposicion: [
    {
      id: 7,
      nombre: 'Gel',
      codigo: 'G1',
      unidad: 'u',
      stock_actual: 1,
      stock_minimo_actual: 5,
      faltante: 4,
      estado: 'PENDIENTE',
    },
  ],
} as unknown as Alertas

beforeEach(() => {
  vi.mocked(cargarAlertas).mockReset()
  vi.mocked(marcarReposicionPedida).mockReset()
})

describe('AlertasPage', () => {
  it('quita el mensaje de éxito cuando después aparece un error', async () => {
    vi.mocked(cargarAlertas).mockResolvedValueOnce(conReposicion)
    vi.mocked(marcarReposicionPedida).mockResolvedValue(undefined as never)
    // La recarga posterior al guardado falla.
    vi.mocked(cargarAlertas).mockRejectedValueOnce(new Error('sin red'))
    render(<AlertasPage />, { wrapper: MemoryRouter })
    fireEvent.click(await screen.findByRole('button', { name: /Marcar Gel como pedido/ }))
    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument())
    expect(screen.queryByText(/marcado como pedido/)).toBeNull()
  })

  it('?tipo= muestra solo esas alertas y las cuenta; «Limpiar» vuelve a mostrar todas', async () => {
    vi.mocked(cargarAlertas).mockResolvedValue(conReposicion)
    render(
      <MemoryRouter initialEntries={['/alertas?tipo=faltantes']}>
        <AlertasPage />
      </MemoryRouter>,
    )
    expect(await screen.findByText('0 alertas')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Lista de reposición' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Limpiar filtros' }))
    expect(screen.getByText('1 alerta')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Lista de reposición' })).toBeInTheDocument()
  })
})
