import { render, screen, waitFor } from '@testing-library/react'
import { AuthContext, type EstadoAuth } from '@/features/auth/auth-context'
import { TendenciaLab } from './TendenciaLab'

const api = vi.hoisted(() => ({ tendenciaLabPaciente: vi.fn() }))
vi.mock('./api', () => api)

const punto = (id: number, valor: number, dia: string) => ({
  estudio_id: id,
  validado_at: `2026-12-${dia}T15:00:00Z`,
  valor: String(valor),
  valor_numerico: valor,
  fuera_rango: null,
  bandera: null,
})

describe('TendenciaLab', () => {
  it('dibuja una mini-gráfica con texto alternativo por parámetro', async () => {
    api.tendenciaLabPaciente.mockResolvedValue([
      {
        codigo: 'GLU',
        nombre: 'Glucosa',
        unidad: 'mg/dL',
        puntos: [punto(3, 110, '15'), punto(2, 130, '08'), punto(1, 150, '01')],
      },
    ])
    render(<TendenciaLab pacienteId={1} />)
    const img = await screen.findByRole('img', { name: /Tendencia de Glucosa/ })
    expect(img.getAttribute('aria-label')).toMatch(/150 el .*110 el /)
    expect(screen.getByText('Último: 110')).toBeInTheDocument()
  })

  it('no pinta nada sin datos ni si la consulta falla', async () => {
    api.tendenciaLabPaciente.mockResolvedValueOnce([])
    const { container, rerender } = render(<TendenciaLab pacienteId={1} />)
    await waitFor(() => expect(api.tendenciaLabPaciente).toHaveBeenCalled())
    expect(container).toBeEmptyDOMElement()
    api.tendenciaLabPaciente.mockRejectedValueOnce(new Error('sin permiso'))
    rerender(<TendenciaLab pacienteId={2} />)
    await waitFor(() => expect(api.tendenciaLabPaciente).toHaveBeenCalledTimes(2))
    expect(container).toBeEmptyDOMElement()
  })

  it('no pide nada para un técnico de otra área', () => {
    api.tendenciaLabPaciente.mockClear()
    const valor = { perfil: { rol: 'tecnico', area: 'ECO' } } as EstadoAuth
    render(
      <AuthContext.Provider value={valor}>
        <TendenciaLab pacienteId={1} />
      </AuthContext.Provider>,
    )
    expect(api.tendenciaLabPaciente).not.toHaveBeenCalled()
  })
})
