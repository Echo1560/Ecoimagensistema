import { render, screen } from '@testing-library/react'
import { ResumenAyer } from './ResumenAyer'
import type { ResumenDiario } from './resumenDiario'

const api = vi.hoisted(() => ({ cargarResumenDeAyer: vi.fn() }))
vi.mock('./resumenDiario', async (orig) => ({
  ...(await orig<typeof import('./resumenDiario')>()),
  cargarResumenDeAyer: api.cargarResumenDeAyer,
}))

const resumen = (o: Partial<ResumenDiario> = {}): ResumenDiario => ({
  fecha: '2026-12-20',
  guardado: true,
  version: 1,
  datos: {
    fecha: '2026-12-20',
    ingresos: 120,
    egresos: 20,
    utilidad: 100,
    ordenes: 4,
    estudios: 6,
    formas_pago: [
      { metodo: 'EFECTIVO', monto: 90 },
      { metodo: 'TRANSFERENCIA', monto: 30 },
    ],
    areas: [{ area: 'LAB', nombre: 'Laboratorio', ingresos: 120, ordenes: 1, estudios: 2 }],
    alertas: {
      atrasados: 2,
      cajas_abiertas: 0,
      inventario: {
        lotes_vencidos: 0,
        lotes_por_vencer: 1,
        reposicion_pendiente: 0,
        bajo_minimo: 0,
        faltantes: 0,
      },
    },
  },
  ...o,
})

describe('ResumenAyer', () => {
  beforeEach(() => vi.clearAllMocks())

  it('muestra cifras, métodos de pago, áreas y alertas de la jornada', async () => {
    api.cargarResumenDeAyer.mockResolvedValue(resumen())
    render(<ResumenAyer />)
    expect(await screen.findByText(/Resumen de ayer · 20\/12\/2026/)).toBeInTheDocument()
    expect(screen.getByText('Utilidad').nextSibling).toHaveTextContent('100,00')
    expect(screen.getByText(/Efectivo .*90,00 · Transferencia .*30,00/)).toBeInTheDocument()
    expect(screen.getByText(/Laboratorio: 1 orden, 2 estudios/)).toBeInTheDocument()
    expect(screen.getByTestId('resumen-ayer-alertas')).toHaveTextContent(
      'Por revisar: 2 estudios atrasados, 1 lote vencido o por vencer.',
    )
    expect(screen.queryByText(/Calculado ahora/)).not.toBeInTheDocument()
  })

  it('muestra los valores críticos y cuántos no tienen aviso', async () => {
    const base = resumen()
    api.cargarResumenDeAyer.mockResolvedValue(
      resumen({
        datos: {
          ...base.datos,
          alertas: { ...base.datos.alertas, criticos: 2, criticos_sin_aviso: 1 },
        },
      }),
    )
    render(<ResumenAyer />)
    expect(await screen.findByTestId('resumen-ayer-alertas')).toHaveTextContent(
      '2 estudios con valores críticos (1 sin aviso registrado)',
    )
  })

  it('avisa cuando se calculó al vuelo', async () => {
    api.cargarResumenDeAyer.mockResolvedValue(resumen({ guardado: false, version: null }))
    render(<ResumenAyer />)
    expect(await screen.findByText(/Calculado ahora/)).toBeInTheDocument()
  })

  it('muestra el error sin romper Inicio', async () => {
    api.cargarResumenDeAyer.mockRejectedValue(new Error('sin permiso'))
    render(<ResumenAyer />)
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No se pudo cargar el resumen de ayer',
    )
  })
})
