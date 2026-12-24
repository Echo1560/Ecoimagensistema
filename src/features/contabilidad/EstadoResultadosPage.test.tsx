import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { AuthContext, type EstadoAuth } from '@/features/auth/auth-context'
import type { Perfil, Rol } from '@/features/auth/permisos'
import { RutaProtegida } from '@/features/auth/RutaProtegida'
import { EstadoResultadosPage } from './EstadoResultadosPage'
import type { CostoConsumo, EstadoResultados } from './api'

const api = vi.hoisted(() => ({
  cargarEstadoResultados: vi.fn(),
  cargarCostoConsumo: vi.fn(),
}))

vi.mock('./api', async (importar) => ({
  ...(await importar<typeof import('./api')>()),
  ...api,
}))

// Lunes 14-dic-2026, 12:00 en Ecuador (17:00 UTC).
const AHORA = '2026-12-14T17:00:00Z'

function estado(e: Partial<EstadoResultados> = {}): EstadoResultados {
  return {
    desde: '2026-12-01',
    hasta: '2026-12-31',
    ingresos: { cobros: 500, devoluciones: 20, extraordinarios: 30, total: 510 },
    egresos: {
      GASTOS_FIJOS: 100,
      INSUMOS_REACTIVOS: 60,
      MANTENIMIENTO: 25,
      CAJA_CHICA: 15,
      total: 200,
    },
    utilidad_neta: 310,
    cantidad_cobros: 4,
    cantidad_devoluciones: 1,
    cantidad_extraordinarios: 1,
    ...e,
  }
}

function costo(c: Partial<CostoConsumo> = {}): CostoConsumo {
  return {
    desde: '2026-12-01',
    hasta: '2026-12-31',
    costo_total: '42.75',
    insumos_sin_costo: 0,
    lineas: [
      {
        insumo_id: 1,
        codigo: 'GEL',
        nombre: 'Gel ecográfico',
        unidad: 'frasco',
        categoria: 'INSUMO',
        cantidad_consumo: '3.000',
        cantidad_merma: '0.000',
        cantidad_salida_manual: '0.000',
        costo_consumo: '42.75',
        costo_merma: '0.00',
        costo_salida_manual: '0.00',
        costo_total: '42.75',
        sin_costo: false,
      },
    ],
    ...c,
  }
}

function auth(rol: Rol): EstadoAuth {
  const perfil: Perfil = {
    id: 'u1',
    nombre: 'Usuario Ficticio',
    rol,
    area: null,
    registro_profesional: null,
    activo: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  }
  return { cargando: false, perfil, iniciarSesion: vi.fn(), cerrarSesion: vi.fn() }
}

/** Replica la ruta real: /estado-resultados solo para el Admin. */
function montar(rol: Rol = 'admin', ruta = '/estado-resultados') {
  render(
    <AuthContext.Provider value={auth(rol)}>
      <MemoryRouter initialEntries={[ruta]}>
        <Routes>
          <Route path="/" element={<p>Inicio</p>} />
          <Route element={<RutaProtegida roles={['admin']} />}>
            <Route path="estado-resultados" element={<EstadoResultadosPage />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  )
}

function elegirPeriodo(nombre: 'Hoy' | 'Semana' | 'Mes' | 'Rango libre') {
  fireEvent.click(screen.getByRole('button', { name: nombre }))
}

function ultimaLlamada() {
  return api.cargarEstadoResultados.mock.calls.at(-1)
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(AHORA))
  vi.resetAllMocks()
  api.cargarEstadoResultados.mockResolvedValue(estado())
  api.cargarCostoConsumo.mockResolvedValue(costo())
})

afterEach(() => {
  vi.useRealTimers()
})

describe('EstadoResultadosPage — acceso', () => {
  it('el Admin ve el estado de resultados', async () => {
    montar('admin')
    expect(await screen.findByRole('heading', { name: 'Estado de resultados' })).toBeInTheDocument()
  })

  it.each<Rol>(['recepcion', 'tecnico'])('%s vuelve al inicio sin consultar nada', (rol) => {
    montar(rol)
    expect(screen.getByText('Inicio')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Estado de resultados' })).toBeNull()
    expect(api.cargarEstadoResultados).not.toHaveBeenCalled()
    expect(api.cargarCostoConsumo).not.toHaveBeenCalled()
  })
})

describe('EstadoResultadosPage — rangos en hora Ecuador', () => {
  it('por defecto muestra el mes en curso', async () => {
    montar()
    await screen.findByText('Total ingresos')
    expect(ultimaLlamada()).toEqual(['2026-12-01', '2026-12-31'])
    expect(api.cargarCostoConsumo).toHaveBeenCalledWith('2026-12-01', '2026-12-31')
  })

  it('Hoy consulta solo hoy', async () => {
    montar()
    await screen.findByText('Total ingresos')
    elegirPeriodo('Hoy')
    await waitFor(() => expect(ultimaLlamada()).toEqual(['2026-12-14', '2026-12-14']))
    expect(screen.getByText('14/12/2026')).toBeInTheDocument()
  })

  it('Semana va de lunes a domingo', async () => {
    montar()
    await screen.findByText('Total ingresos')
    elegirPeriodo('Semana')
    await waitFor(() => expect(ultimaLlamada()).toEqual(['2026-12-14', '2026-12-20']))
    expect(screen.getByText('14/12/2026 al 20/12/2026')).toBeInTheDocument()
  })

  it('el domingo la semana todavía empieza el lunes anterior', async () => {
    vi.setSystemTime(new Date('2026-12-20T17:00:00Z'))
    montar()
    await screen.findByText('Total ingresos')
    elegirPeriodo('Semana')
    await waitFor(() => expect(ultimaLlamada()).toEqual(['2026-12-14', '2026-12-20']))
  })

  it('cruce de medianoche: 23:30 en Ecuador (04:30 UTC) sigue siendo el día local', async () => {
    vi.setSystemTime(new Date('2026-12-15T04:30:00Z'))
    montar()
    await screen.findByText('Total ingresos')
    elegirPeriodo('Hoy')
    await waitFor(() => expect(ultimaLlamada()).toEqual(['2026-12-14', '2026-12-14']))
  })

  it('cruce de medianoche: 00:30 en Ecuador (05:30 UTC) ya es el día siguiente', async () => {
    vi.setSystemTime(new Date('2026-12-15T05:30:00Z'))
    montar()
    await screen.findByText('Total ingresos')
    elegirPeriodo('Hoy')
    await waitFor(() => expect(ultimaLlamada()).toEqual(['2026-12-15', '2026-12-15']))
  })

  it('cruce de medianoche en fin de mes: 31-dic 23:30 Ecuador sigue en diciembre', async () => {
    vi.setSystemTime(new Date('2027-01-01T04:30:00Z'))
    montar()
    await screen.findByText('Total ingresos')
    expect(ultimaLlamada()).toEqual(['2026-12-01', '2026-12-31'])
  })

  it.each([
    ['?periodo=HOY', '2026-12-14', '2026-12-14'],
    ['?desde=2026-11-05&hasta=2026-11-20', '2026-11-05', '2026-11-20'],
    ['?periodo=OTRO', '2026-12-01', '2026-12-31'],
  ])('el enlace %s abre ese período', async (consulta, desde, hasta) => {
    montar('admin', `/estado-resultados${consulta}`)
    await screen.findByText('Total ingresos')
    expect(ultimaLlamada()).toEqual([desde, hasta])
  })

  it('Rango libre usa las fechas elegidas', async () => {
    montar()
    await screen.findByText('Total ingresos')
    elegirPeriodo('Rango libre')
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-11-05' } })
    fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '2026-11-20' } })
    await waitFor(() => expect(ultimaLlamada()).toEqual(['2026-11-05', '2026-11-20']))
  })

  it('Rango libre con Desde posterior a Hasta avisa y no consulta', async () => {
    montar()
    await screen.findByText('Total ingresos')
    elegirPeriodo('Rango libre')
    // Parte del rango que estaba a la vista.
    expect(screen.getByLabelText('Hasta')).toHaveValue('2026-12-31')
    const llamadas = api.cargarEstadoResultados.mock.calls.length
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2027-01-02' } })
    expect(
      await screen.findByText('La fecha «Desde» no puede ser posterior a «Hasta».'),
    ).toBeInTheDocument()
    expect(api.cargarEstadoResultados.mock.calls.length).toBe(llamadas)
    expect(screen.queryByText('Total ingresos')).toBeNull()
  })
})

describe('EstadoResultadosPage — resultados', () => {
  it('muestra ingresos, egresos por categoría y utilidad neta de $310,00', async () => {
    montar()
    const tabla = within(await screen.findByRole('region', { name: /imprimible/ }))
    const fila = (etiqueta: string) => tabla.getByText(etiqueta).closest('tr') as HTMLElement
    expect(fila('Cobros')).toHaveTextContent('500,00')
    expect(fila('Devoluciones (−)')).toHaveTextContent('20,00')
    expect(fila('Ingresos extraordinarios')).toHaveTextContent('30,00')
    expect(fila('Total ingresos')).toHaveTextContent('510,00')
    expect(fila('Gastos fijos')).toHaveTextContent('100,00')
    expect(fila('Insumos y reactivos')).toHaveTextContent('60,00')
    expect(fila('Mantenimiento')).toHaveTextContent('25,00')
    expect(fila('Caja chica')).toHaveTextContent('15,00')
    expect(fila('Total egresos')).toHaveTextContent('200,00')
    expect(fila('Utilidad neta')).toHaveTextContent('310,00')
  })

  it('muestra una pérdida con signo negativo', async () => {
    api.cargarEstadoResultados.mockResolvedValue(estado({ utilidad_neta: '-45.50' }))
    montar()
    const fila = (await screen.findByText('Utilidad neta')).closest('tr') as HTMLElement
    expect(fila).toHaveTextContent('45,50')
    expect(fila.textContent).toMatch(/[-−]/)
  })

  it('muestra el costo de consumo aparte, informativo y fuera de la utilidad', async () => {
    montar()
    const seccion = within(
      (await screen.findByRole('heading', { name: /Costo de consumo de insumos/ })).closest(
        'section',
      ) as HTMLElement,
    )
    expect(seccion.getByText(/Gel ecográfico \(frasco\)/)).toBeInTheDocument()
    expect(seccion.getByText('Total costo de consumo').closest('tr')).toHaveTextContent('42,75')
    expect(seccion.getByText(/No forma parte de la utilidad neta/)).toBeInTheDocument()
    const pyg = (
      screen
        .getByRole('heading', { name: /Pérdidas y ganancias/ })
        .closest('section') as HTMLElement
    ).textContent
    expect(pyg).not.toContain('42,75')
  })

  it('indica los insumos sin costo', async () => {
    api.cargarCostoConsumo.mockResolvedValue(
      costo({
        insumos_sin_costo: 2,
        lineas: [{ ...costo().lineas[0]!, sin_costo: true }],
      }),
    )
    montar()
    expect(await screen.findByText(/2 insumo\(s\) sin costo registrado/)).toBeInTheDocument()
    expect(screen.getByText(/· sin costo/)).toBeInTheDocument()
  })

  it('sin consumo muestra el mensaje vacío', async () => {
    api.cargarCostoConsumo.mockResolvedValue(costo({ lineas: [], costo_total: '0.00' }))
    montar()
    expect(await screen.findByText('Sin consumo de insumos en el período.')).toBeInTheDocument()
  })

  it('muestra el error si falla la consulta', async () => {
    api.cargarEstadoResultados.mockRejectedValue(new Error('Sin conexión'))
    montar()
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.queryByText('Total ingresos')).toBeNull()
  })

  it('al cambiar de rango con la consulta pendiente no queda ninguna cifra vieja y Imprimir se desactiva', async () => {
    montar()
    const imprimir = screen.getByRole('button', { name: 'Imprimir / exportar PDF' })
    const region = await screen.findByRole('region', { name: /imprimible/ })
    expect(within(region).getByText('Utilidad neta').closest('tr')).toHaveTextContent('310,00')
    await waitFor(() => expect(imprimir).toBeEnabled())

    // El nuevo rango queda pendiente: promesas que se resuelven a mano.
    let resolverEstado!: (e: EstadoResultados) => void
    let resolverCosto!: (c: CostoConsumo) => void
    api.cargarEstadoResultados.mockReturnValue(
      new Promise<EstadoResultados>((r) => {
        resolverEstado = r
      }),
    )
    api.cargarCostoConsumo.mockReturnValue(
      new Promise<CostoConsumo>((r) => {
        resolverCosto = r
      }),
    )
    elegirPeriodo('Hoy')
    await waitFor(() => expect(ultimaLlamada()).toEqual(['2026-12-14', '2026-12-14']))

    expect(screen.queryByText('Total ingresos')).toBeNull()
    expect(screen.queryByText('310,00')).toBeNull()
    expect(screen.queryByText('42,75')).toBeNull()
    expect(screen.getByRole('button', { name: 'Imprimir / exportar PDF' })).toBeDisabled()

    resolverEstado(
      estado({
        desde: '2026-12-14',
        hasta: '2026-12-14',
        utilidad_neta: 77,
        ingresos: { cobros: 77, devoluciones: 0, extraordinarios: 0, total: 77 },
        egresos: {
          GASTOS_FIJOS: 0,
          INSUMOS_REACTIVOS: 0,
          MANTENIMIENTO: 0,
          CAJA_CHICA: 0,
          total: 0,
        },
      }),
    )
    resolverCosto(costo({ desde: '2026-12-14', hasta: '2026-12-14', costo_total: '9.99' }))

    const fila = (await screen.findByText('Utilidad neta')).closest('tr') as HTMLElement
    expect(fila).toHaveTextContent('77,00')
    expect(screen.queryByText('310,00')).toBeNull()
    expect(screen.getByRole('button', { name: 'Imprimir / exportar PDF' })).toBeEnabled()
  })

  it('Imprimir llama a window.print una vez cargado el informe', async () => {
    const imprimir = vi.spyOn(window, 'print').mockImplementation(() => undefined)
    montar()
    await screen.findByText('Total ingresos')
    fireEvent.click(screen.getByRole('button', { name: 'Imprimir / exportar PDF' }))
    expect(imprimir).toHaveBeenCalledTimes(1)
  })
})
