import { fireEvent, render, screen, within } from '@testing-library/react'

import { MemoryRouter } from 'react-router-dom'
import { PanelNegocioPage } from './PanelNegocioPage'
import { rangoPanel, type PanelNegocio } from './api'

const api = vi.hoisted(() => ({ cargarPanelNegocio: vi.fn() }))
vi.mock('./api', async (original) => ({
  ...(await original<typeof import('./api')>()),
  cargarPanelNegocio: api.cargarPanelNegocio,
}))

const cmp = (actual: number, anterior: number) => ({
  actual,
  anterior,
  diferencia: actual - anterior,
  porcentaje: anterior ? Math.round(((actual - anterior) / anterior) * 1000) / 10 : null,
})
const area = (a: string, nombre: string, monto: number, porcentaje: number) => ({
  area: a,
  nombre,
  monto,
  porcentaje,
})
const op = (a: string, nombre: string) => ({
  area: a,
  nombre,
  pendientes: 1,
  en_proceso: 0,
  por_validar: 2,
  listos_entrega: 3,
  atrasados: 0,
})

function panel(vacio = false): PanelNegocio {
  const n = vacio ? 0 : 1
  return {
    desde: '2026-12-01',
    hasta: '2026-12-31',
    anterior: { desde: '2026-11-01', hasta: '2026-11-30' },
    generado_at: '2026-12-20T00:00:00Z',
    cifras: {
      ingresos: cmp(74 * n, 30),
      egresos: cmp(20 * n, 7),
      utilidad: cmp(54 * n, 23),
      estudios: cmp(4 * n, 4),
      ordenes: cmp(2 * n, 1),
      ticket_promedio: cmp(37 * n, 30),
    },
    ingresos_por_area: [
      area('LAB', 'Laboratorio', 10 * n, 13.5),
      area('ECO', 'Ecografía', 40 * n, 54),
      area('RX', 'Radiología ósea', 24 * n, 32.5),
      area('DEN', 'Radiología dental', 0, 0),
      area('OTROS', 'Otros ingresos', 0, 0),
    ],
    tendencia: {
      granularidad: 'dia',
      puntos: vacio
        ? []
        : [{ fecha: '2026-12-10', hasta: '2026-12-10', ingresos: 74, estudios: 4 }],
    },
    top_servicios: {
      por_monto: vacio
        ? []
        : [
            {
              servicio_id: 1,
              codigo: 'ECO-ABD',
              nombre: 'Eco abdominal',
              area: 'ECO',
              cantidad: 2,
              monto: 60,
            },
          ],
      por_cantidad: vacio
        ? []
        : [
            {
              servicio_id: 1,
              codigo: 'ECO-ABD',
              nombre: 'Eco abdominal',
              area: 'ECO',
              cantidad: 2,
              monto: 60,
            },
          ],
    },
    formas_pago: vacio
      ? []
      : [
          {
            metodo: 'EFECTIVO',
            cobros: 54,
            cantidad_cobros: 3,
            devoluciones: 10,
            extraordinarios: 0,
            neto: 44,
            porcentaje: 59.5,
          },
        ],
    egresos_por_categoria: vacio
      ? []
      : [{ categoria: 'GASTOS_FIJOS', monto: 20, cantidad: 1, porcentaje: 100 }],
    control: {
      descuentos: { monto: 6, cantidad: 1 },
      anulaciones: { monto: 10, cantidad: 1 },
      devoluciones: { monto: 10, cantidad: 1 },
      pagos_anulados: { monto: 0, cantidad: 0 },
      arqueos: { cierres: 1, con_diferencia: 1, faltante: 84, sobrante: 0, neto: -84, detalle: [] },
      cajas_abiertas: [
        {
          sesion_id: 2,
          cajero: 'Ana',
          jornada: '2026-12-20',
          estado: 'ABIERTA',
          abierta_at: '2026-12-20T13:00:00Z',
          de_dias_anteriores: false,
        },
      ],
    },
    pacientes: { atendidos: 2 * n, nuevos: n, recurrentes: n },
    operacion: {
      estudios_por_area: [op('LAB', 'Laboratorio'), op('ECO', 'Ecografía')],
      inventario: {
        lotes_vencidos: 1,
        lotes_por_vencer: 0,
        reposicion_pendiente: 0,
        reposicion_pedida: 0,
        bajo_minimo: 0,
        faltantes: 0,
      },
    },
  }
}

function montar() {
  return render(
    <MemoryRouter>
      <PanelNegocioPage />
    </MemoryRouter>,
  )
}

describe('PanelNegocioPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: true, media: q }))
  })
  afterEach(() => vi.unstubAllGlobals())

  it('muestra esqueletos y luego todas las secciones con enlaces', async () => {
    api.cargarPanelNegocio.mockResolvedValue(panel())
    montar()
    expect(screen.getAllByTestId('esqueleto').length).toBeGreaterThan(0)
    expect(await screen.findByText('Ingresos cobrados')).toBeInTheDocument()
    await screen.findByRole('heading', { name: 'Ingresos por área' })
    for (const t of [
      'Tendencia diaria',
      'Servicios más vendidos',
      'Formas de pago',
      'Egresos por categoría',
      'Control',
      'Pacientes',
      'Operación: estudios por área',
      'Operación: alertas de inventario',
    ]) {
      expect(screen.getByRole('heading', { name: t })).toBeInTheDocument()
    }
    expect(screen.getAllByText('Efectivo').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Gastos fijos').length).toBeGreaterThan(0)
    expect(screen.getAllByRole('link', { name: /de Egresos por categoría/ })[0]).toHaveAttribute(
      'href',
      '/egresos',
    )
  })

  it('los gráficos traen tabla alternativa para lectores de pantalla', async () => {
    api.cargarPanelNegocio.mockResolvedValue(panel())
    montar()
    const fig = await screen.findByRole('figure', { name: 'Ingresos por área' })
    const tabla = within(fig).getByRole('table', { name: 'Ingresos por área' })
    expect(within(tabla).getByRole('row', { name: /Ecografía/ })).toBeInTheDocument()
  })

  it('sin ventas muestra el estado vacío', async () => {
    api.cargarPanelNegocio.mockResolvedValue(panel(true))
    montar()
    expect(await screen.findByText('Sin ventas en este periodo')).toBeInTheDocument()
    expect(screen.getByText('Sin servicios vendidos en el periodo.')).toBeInTheDocument()
  })

  it('cambiar el periodo vuelve a pedir los datos', async () => {
    api.cargarPanelNegocio.mockResolvedValue(panel())
    montar()
    await screen.findByRole('heading', { name: 'Ingresos por área' })
    fireEvent.click(screen.getByRole('button', { name: 'Año' }))
    expect(api.cargarPanelNegocio).toHaveBeenCalledTimes(2)
    expect(api.cargarPanelNegocio.mock.calls[1]?.[0]).toMatch(/-01-01$/)
  })

  it('muestra el error de la RPC', async () => {
    api.cargarPanelNegocio.mockRejectedValue(new Error('boom'))
    montar()
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo cargar el panel')
  })
})

describe('rangoPanel', () => {
  it('calcula día, semana, mes y año', () => {
    expect(rangoPanel('HOY', '2026-12-20')).toEqual(['2026-12-20', '2026-12-20'])
    expect(rangoPanel('SEMANA', '2026-12-20')).toEqual(['2026-12-14', '2026-12-20'])
    expect(rangoPanel('MES', '2026-02-10')).toEqual(['2026-02-01', '2026-02-28'])
    expect(rangoPanel('ANIO', '2026-12-20')).toEqual(['2026-01-01', '2026-12-31'])
  })
})
