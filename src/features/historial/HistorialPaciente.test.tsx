import { MemoryRouter } from 'react-router-dom'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ErrorApp } from '@/lib/errores'
import { HistorialPaciente } from './HistorialPaciente'
import type { OrdenHistorial } from './api'

const api = vi.hoisted(() => ({
  historialPaciente: vi.fn(),
  tendenciaLabPaciente: vi.fn(),
  cambiarEstado: vi.fn(),
  listarArchivosEstudios: vi.fn(),
}))

vi.mock('@/lib/almacenamiento', () => ({ listarArchivosEstudios: api.listarArchivosEstudios }))
vi.mock('./api', () => ({
  historialPaciente: api.historialPaciente,
  tendenciaLabPaciente: api.tendenciaLabPaciente,
}))
vi.mock('@/features/estudios/api', () => ({ cambiarEstado: api.cambiarEstado }))
vi.mock('@/features/estudios/ArchivosEstudio', () => ({
  ArchivosEstudio: ({ estudioId }: { estudioId: number }) => (
    <p>Archivos del estudio {estudioId}</p>
  ),
}))

const LAB: OrdenHistorial = {
  orden_id: 1,
  codigo: 'ORD-000001',
  fecha: '2026-12-01',
  created_at: '2026-12-01T15:00:00Z',
  estado_pago: 'PAGADO',
  anulada_at: null,
  estudios: [
    {
      id: 10,
      servicio: 'Hematología',
      area: 'LAB',
      estado: 'COMPLETADO',
      fecha_compromiso: '2026-12-01T20:00:00Z',
      iniciado_at: '2026-12-01T16:00:00Z',
      validado_at: '2026-12-01T18:00:00Z',
      validado_nombre: 'Lab Ficticia',
      entregado_at: null,
      tiene_resultados: true,
      archivos: [],
    },
  ],
}

const ECO: OrdenHistorial = {
  orden_id: 2,
  codigo: 'ORD-000002',
  fecha: '2026-12-05',
  created_at: '2026-12-05T15:00:00Z',
  estado_pago: 'ANULADO',
  anulada_at: '2026-12-05T17:00:00Z',
  estudios: [
    {
      id: 20,
      servicio: 'Ecografía renal',
      area: 'ECO',
      estado: 'ANULADO',
      fecha_compromiso: '2026-12-05T20:00:00Z',
      iniciado_at: null,
      validado_at: null,
      validado_nombre: null,
      entregado_at: null,
      tiene_resultados: false,
      archivos: [
        {
          id: 1,
          nombre_original: 'informe.pdf',
          tipo_mime: 'application/pdf',
          created_at: '2026-12-05T16:00:00Z',
        },
      ],
    },
  ],
}

function pintar(puedeEntregar?: boolean) {
  return render(
    <MemoryRouter>
      <HistorialPaciente pacienteId={7} puedeEntregar={puedeEntregar} />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  api.tendenciaLabPaciente.mockResolvedValue([])
  api.listarArchivosEstudios.mockResolvedValue({ 20: [] })
})

describe('HistorialPaciente', () => {
  it('pide los archivos de todos los estudios en una sola consulta', async () => {
    const otro: OrdenHistorial = {
      ...LAB,
      orden_id: 3,
      codigo: 'ORD-000003',
      estudios: [{ ...ECO.estudios[0]!, id: 30 }],
    }
    api.historialPaciente.mockResolvedValue([ECO, otro])
    pintar()
    await screen.findByText('Archivos del estudio 20')
    expect(await screen.findByText('Archivos del estudio 30')).toBeInTheDocument()
    expect(api.listarArchivosEstudios).toHaveBeenCalledTimes(1)
    expect(api.listarArchivosEstudios).toHaveBeenCalledWith([20, 30])
  })

  it('muestra las órdenes en el orden recibido, con estados, enlace a resultados y archivos', async () => {
    api.historialPaciente.mockResolvedValue([ECO, LAB])
    pintar()
    const items = await screen.findAllByRole('listitem', { name: /Historial de la orden/ })
    expect(api.historialPaciente).toHaveBeenCalledWith(7, { area: '', desde: '', hasta: '' })
    expect(items.map((i) => i.getAttribute('aria-label'))).toEqual([
      'Historial de la orden ORD-000002',
      'Historial de la orden ORD-000001',
    ])
    expect(within(items[0]!).getByText(/Anulada el/)).toBeInTheDocument()
    expect(await within(items[0]!).findByText('Archivos del estudio 20')).toBeInTheDocument()
    expect(within(items[1]!).getByText('Completado')).toBeInTheDocument()
    expect(within(items[1]!).getByText(/Validado por Lab Ficticia: /)).toBeInTheDocument()
    expect(
      within(items[1]!).getByRole('link', { name: 'Ver resultados de Hematología' }),
    ).toHaveAttribute('href', '/laboratorio/10')
  })

  it('vuelve a consultar con el área y las fechas elegidas', async () => {
    api.historialPaciente.mockResolvedValue([LAB])
    pintar()
    await screen.findByRole('listitem', { name: /ORD-000001/ })
    fireEvent.change(screen.getByLabelText('Área'), { target: { value: 'LAB' } })
    await waitFor(() =>
      expect(api.historialPaciente).toHaveBeenLastCalledWith(7, {
        area: 'LAB',
        desde: '',
        hasta: '',
      }),
    )
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-12-01' } })
    await waitFor(() =>
      expect(api.historialPaciente).toHaveBeenLastCalledWith(7, {
        area: 'LAB',
        desde: '2026-12-01',
        hasta: '',
      }),
    )
  })

  it('avisa y oculta la lista si el rango de fechas es inválido, sin consultar', async () => {
    api.historialPaciente.mockResolvedValue([LAB])
    pintar()
    await screen.findByRole('listitem', { name: /ORD-000001/ })
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-12-10' } })
    fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '2026-12-01' } })
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'La fecha inicial no puede ser posterior a la final.',
    )
    expect(screen.queryByRole('listitem', { name: /ORD-000001/ })).not.toBeInTheDocument()
    expect(api.historialPaciente).toHaveBeenCalledTimes(2)
  })

  it('distingue "sin historial" de "sin resultados con esos filtros" y permite quitarlos', async () => {
    api.historialPaciente.mockResolvedValue([])
    pintar()
    expect(await screen.findByText('El paciente no tiene historial todavía.')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Área'), { target: { value: 'RX' } })
    expect(await screen.findByText('No hay registros con esos filtros.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Quitar filtros' }))
    expect(await screen.findByText('El paciente no tiene historial todavía.')).toBeInTheDocument()
  })

  it('muestra el error de la API', async () => {
    api.historialPaciente.mockRejectedValue(new ErrorApp('PERMISO_DENEGADO', 'Sin permiso'))
    pintar()
    expect(await screen.findByRole('alert')).toBeInTheDocument()
  })

  it('vuelve a mostrar "Cargando archivos…" al recargar la lista', async () => {
    api.historialPaciente.mockImplementation(() => Promise.resolve([structuredClone(ECO)]))
    api.listarArchivosEstudios.mockResolvedValueOnce({ 20: [] })
    pintar()
    await screen.findByText('Archivos del estudio 20')
    let liberar: (v: Record<number, never[]>) => void = () => {}
    api.listarArchivosEstudios.mockReturnValueOnce(
      new Promise((r) => {
        liberar = r
      }),
    )
    fireEvent.change(screen.getByLabelText('Área'), { target: { value: 'ECO' } })
    expect(await screen.findByText('Cargando archivos…')).toBeInTheDocument()
    expect(screen.queryByText('Archivos del estudio 20')).toBeNull()
    liberar({ 20: [] })
    expect(await screen.findByText('Archivos del estudio 20')).toBeInTheDocument()
  })

  describe('con puedeEntregar (Recepción)', () => {
    const SIN_FLAG: OrdenHistorial = {
      ...LAB,
      estudios: [{ ...LAB.estudios[0]!, tiene_resultados: false }],
    }

    it('sin puedeEntregar no muestra el botón de entrega', async () => {
      api.historialPaciente.mockResolvedValue([LAB])
      pintar()
      await screen.findByRole('listitem', { name: /ORD-000001/ })
      expect(screen.queryByRole('button', { name: /Marcar entregado/ })).toBeNull()
    })

    it('el enlace a resultados depende solo de tiene_resultados (la BD lo decide)', async () => {
      api.historialPaciente.mockResolvedValue([SIN_FLAG])
      pintar(true)
      await screen.findByRole('listitem', { name: /ORD-000001/ })
      expect(screen.queryByRole('link', { name: /Ver resultados/ })).toBeNull()
    })

    it('enlaza a los resultados cuando la BD marca tiene_resultados', async () => {
      api.historialPaciente.mockResolvedValue([LAB])
      pintar(true)
      expect(
        await screen.findByRole('link', { name: 'Ver resultados de Hematología' }),
      ).toHaveAttribute('href', '/laboratorio/10')
    })

    it('no enlaza si el estudio no es de laboratorio completado', async () => {
      const eco: OrdenHistorial = {
        ...LAB,
        estudios: [{ ...LAB.estudios[0]!, area: 'ECO', tiene_resultados: false }],
      }
      api.historialPaciente.mockResolvedValue([eco])
      pintar(true)
      await screen.findByRole('listitem', { name: /ORD-000001/ })
      expect(screen.queryByRole('link', { name: /Ver resultados/ })).toBeNull()
    })

    it('marca el estudio como entregado y recarga el historial', async () => {
      api.historialPaciente.mockResolvedValue([LAB])
      api.cambiarEstado.mockResolvedValue(undefined)
      pintar(true)
      fireEvent.click(await screen.findByRole('button', { name: 'Marcar entregado Hematología' }))
      await waitFor(() => expect(api.cambiarEstado).toHaveBeenCalledWith(10, 'ENTREGADO'))
      expect(await screen.findByText('Hematología marcado como entregado.')).toBeInTheDocument()
      await waitFor(() => expect(api.historialPaciente).toHaveBeenCalledTimes(2))
    })

    it('muestra el error si falla la entrega', async () => {
      api.historialPaciente.mockResolvedValue([LAB])
      api.cambiarEstado.mockRejectedValue(new ErrorApp('PERMISO_DENEGADO', 'Sin permiso'))
      pintar(true)
      fireEvent.click(await screen.findByRole('button', { name: 'Marcar entregado Hematología' }))
      expect(await screen.findByRole('alert')).toBeInTheDocument()
    })

    it('no ofrece la entrega si el estudio ya está ENTREGADO', async () => {
      const entregado: OrdenHistorial = {
        ...LAB,
        estudios: [{ ...LAB.estudios[0]!, estado: 'ENTREGADO' }],
      }
      api.historialPaciente.mockResolvedValue([entregado])
      pintar(true)
      await screen.findByRole('listitem', { name: /ORD-000001/ })
      expect(screen.queryByRole('button', { name: /Marcar entregado/ })).toBeNull()
    })
  })
})
