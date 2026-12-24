import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { INTERVALO_SONDEO_MS, TurnosPage } from './TurnosPage'
import type { TurnoDia } from './api'
import {
  armarCola,
  contarTurnos,
  esperaDe,
  esperaPorArea,
  filtrarTurnos,
  listosParaEntregar,
} from './turnos'

/** El menú de Radix se abre con el puntero o el teclado, no con `click`. */
function abrirMenu(fila: HTMLElement) {
  fireEvent.keyDown(within(fila).getByRole('button', { name: /^Más acciones/ }), { key: 'Enter' })
  return within(screen.getByRole('menu'))
}

function dibujar() {
  return render(
    <MemoryRouter>
      <TurnosPage />
    </MemoryRouter>,
  )
}

const api = vi.hoisted(() => ({
  listarTurnosDia: vi.fn(),
  llamarTurno: vi.fn(),
  marcarNoSePresento: vi.fn(),
  deshacerNoSePresento: vi.fn(),
}))
vi.mock('./api', () => api)

function turno(p: Partial<TurnoDia>): TurnoDia {
  return {
    id: 1,
    turno: 'LAB-001',
    numero: 1,
    area: 'LAB',
    fecha: '2026-12-20',
    hora: '2026-12-20T14:00:00Z',
    orden_id: 1,
    orden_codigo: 'ORD-1',
    estado_pago: 'PAGADO',
    paciente_id: 1,
    paciente_nombres: 'Paciente',
    paciente_apellidos: 'Ficticio',
    paciente_identificacion: '0000000000',
    servicios: ['Biometría hemática'],
    estudios: 1,
    estudios_anulados: 0,
    estado: 'EN_ESPERA',
    con_cita: false,
    llamado_at: null,
    llamados: 0,
    no_se_presento_at: null,
    ...p,
  }
}

const DIA: TurnoDia[] = [
  turno({ id: 1, turno: 'LAB-001', numero: 1, estado: 'ENTREGADO' }),
  turno({ id: 2, turno: 'LAB-003', numero: 3, estado: 'EN_ESPERA', paciente_apellidos: 'Zuñiga' }),
  turno({ id: 3, turno: 'LAB-002', numero: 2, estado: 'EN_ESPERA', paciente_apellidos: 'Alvarez' }),
  turno({ id: 4, turno: 'LAB-004', numero: 4, estado: 'EN_ATENCION' }),
  turno({ id: 5, turno: 'ECO-001', numero: 1, area: 'ECO', estado: 'POR_PAGAR' }),
  turno({ id: 6, turno: 'RX-001', numero: 1, area: 'RX', estado: 'ANULADO' }),
  turno({ id: 7, turno: 'ECO-002', numero: 2, area: 'ECO', estado: 'LISTO' }),
]

describe('lógica de turnos', () => {
  it('cuenta por estado', () => {
    expect(contarTurnos(DIA)).toEqual({
      total: 7,
      enEspera: 2,
      enAtencion: 1,
      listos: 1,
      entregados: 1,
      porPagar: 1,
      ausentes: 0,
    })
  })

  it('un ausente cuenta aparte y su filtro muestra lo mismo que su contador', () => {
    const dia = [...DIA, turno({ id: 8, turno: 'LAB-008', no_se_presento_at: '2026-12-20T15:00Z' })]
    expect(contarTurnos(dia)).toMatchObject({ total: 8, enEspera: 2, ausentes: 1 })
    const con = (estado: string) => filtrarTurnos(dia, { area: '', estado, texto: '' })
    expect(con('EN_ESPERA')).toHaveLength(2)
    expect(con('NO_SE_PRESENTO').map((t) => t.turno)).toEqual(['LAB-008'])
  })

  it('ordena la espera por número y deja los por pagar aparte', () => {
    const lab = armarCola(DIA).find((c) => c.area === 'LAB')
    if (!lab) throw new Error('sin LAB')
    expect(lab.enEspera.map((t) => t.turno)).toEqual(['LAB-002', 'LAB-003'])
    expect(lab.enAtencion.map((t) => t.turno)).toEqual(['LAB-004'])
    expect(lab.atendidos.map((t) => t.turno)).toEqual(['LAB-001'])
    const eco = armarCola(DIA).find((c) => c.area === 'ECO')
    if (!eco) throw new Error('sin ECO')
    expect(eco.enEspera).toHaveLength(0)
    expect(eco.porPagar.map((t) => t.turno)).toEqual(['ECO-001'])
  })

  it('filtra por área, estado y texto sin tildes', () => {
    expect(filtrarTurnos(DIA, { area: 'ECO', estado: '', texto: '' })).toHaveLength(2)
    expect(filtrarTurnos(DIA, { area: '', estado: 'ANULADO', texto: '' })).toHaveLength(1)
    expect(filtrarTurnos(DIA, { area: '', estado: '', texto: 'zuniga' })).toHaveLength(1)
    expect(filtrarTurnos(DIA, { area: '', estado: '', texto: 'lab-00' })).toHaveLength(4)
  })
})

describe('espera y resumen', () => {
  const t0 = new Date('2026-12-20T14:00:00Z').getTime()
  const min = (m: number) => t0 + m * 60_000

  it('pasa a ámbar a los 20 min y a rojo a los 40', () => {
    const t = { hora: '2026-12-20T14:00:00Z', estado: 'EN_ESPERA' }
    expect(esperaDe(t, min(19))).toEqual({ minutos: 19, nivel: 'normal' })
    expect(esperaDe(t, min(20))?.nivel).toBe('ambar')
    expect(esperaDe(t, min(39))?.nivel).toBe('ambar')
    expect(esperaDe(t, min(40))?.nivel).toBe('rojo')
  })

  it('no corre para entregados ni anulados', () => {
    expect(esperaDe({ hora: '2026-12-20T14:00:00Z', estado: 'ENTREGADO' }, min(90))).toBeNull()
    expect(esperaDe({ hora: '2026-12-20T14:00:00Z', estado: 'ANULADO' }, min(90))).toBeNull()
  })

  it('cuenta la espera por área y los listos', () => {
    expect(esperaPorArea(DIA)).toEqual({ LAB: 2, ECO: 0, RX: 0, DEN: 0 })
    expect(listosParaEntregar(DIA).map((t) => t.turno)).toEqual(['ECO-002'])
  })
})

describe('TurnosPage', () => {
  beforeEach(() => {
    api.listarTurnosDia.mockReset()
    api.listarTurnosDia.mockResolvedValue(DIA)
  })

  it('muestra la lista con todos los turnos, entregados y anulados incluidos, y los contadores', async () => {
    dibujar()
    expect(await screen.findByRole('row', { name: /LAB-001/ })).toHaveTextContent('Entregado')
    expect(screen.getByRole('row', { name: /RX-001/ })).toHaveTextContent('Anulado')
    expect(screen.getAllByRole('row')).toHaveLength(8)
    const resumen = screen.getByLabelText('Resumen de turnos de hoy')
    expect(within(resumen).getByText('Total').nextElementSibling).toHaveTextContent('7')
    expect(within(resumen).getByText('En espera').nextElementSibling).toHaveTextContent('2')
  })

  it('marca «Con cita» solo en los turnos que nacieron de una cita (TITA-254)', async () => {
    api.listarTurnosDia.mockResolvedValue([
      turno({ id: 1, turno: 'ECO-001', area: 'ECO', con_cita: true }),
      turno({ id: 2, turno: 'ECO-002', area: 'ECO', numero: 2, con_cita: false }),
    ])
    dibujar()
    expect(await screen.findByRole('row', { name: /ECO-001/ })).toHaveTextContent('Con cita')
    expect(screen.getByRole('row', { name: /ECO-002/ })).not.toHaveTextContent('Con cita')
  })

  it('filtra la lista por estado y por búsqueda', async () => {
    dibujar()
    await screen.findByRole('row', { name: /LAB-001/ })
    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'ANULADO' } })
    expect(screen.getAllByRole('row')).toHaveLength(2)
    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: '' } })
    fireEvent.change(screen.getByLabelText('Buscar'), { target: { value: 'ECO-002' } })
    expect(screen.getAllByRole('row')).toHaveLength(2)
  })

  it('la cola marca el siguiente y separa por pagar', async () => {
    dibujar()
    await screen.findByRole('row', { name: /LAB-001/ })
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Cola' }))
    const lab = screen.getByRole('region', { name: 'Laboratorio' })
    const espera = within(lab)
      .getAllByRole('listitem')
      .filter((li) => li.textContent?.includes('LAB-00'))
    const siguiente = espera.find((li) => li.dataset.siguiente === 'true')
    expect(siguiente).toHaveTextContent('LAB-002')
    expect(within(lab).getByText(/Ya atendidos \(1\)/)).toBeInTheDocument()
    const eco = screen.getByRole('region', { name: 'Ecografía' })
    expect(within(eco).getByText(/Por pagar \(1\)/)).toBeInTheDocument()
    expect(within(eco).getByText(/No se atienden hasta cobrar/)).toBeInTheDocument()
  })

  it('se actualiza solo por sondeo', async () => {
    vi.useFakeTimers()
    try {
      dibujar()
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1)
      })
      expect(api.listarTurnosDia).toHaveBeenCalledTimes(1)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(INTERVALO_SONDEO_MS)
      })
      expect(api.listarTurnosDia).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('el sondeo no cierra un menú abierto ni borra los filtros', async () => {
    vi.useFakeTimers()
    try {
      dibujar()
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1)
      })
      fireEvent.change(screen.getByLabelText('Buscar'), { target: { value: 'LAB-002' } })
      abrirMenu(screen.getByRole('row', { name: /LAB-002/ }))
      api.listarTurnosDia.mockResolvedValue([])
      await act(async () => {
        await vi.advanceTimersByTimeAsync(INTERVALO_SONDEO_MS * 2)
      })
      expect(screen.getByRole('menu')).toBeInTheDocument()
      fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
      await act(async () => {
        await vi.advanceTimersByTimeAsync(INTERVALO_SONDEO_MS)
      })
      expect(screen.queryByRole('menu')).toBeNull()
      expect(screen.getByText('Ningún turno coincide con estos filtros')).toBeInTheDocument()
      expect(screen.getByLabelText('Buscar')).toHaveValue('LAB-002')
    } finally {
      vi.useRealTimers()
    }
  })

  it('el sondeo deja el foco en el mismo turno aunque cambie de sección', async () => {
    vi.useFakeTimers()
    try {
      dibujar()
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1)
      })
      fireEvent.mouseDown(screen.getByRole('tab', { name: 'Cola' }))
      screen.getByRole('button', { name: 'Llamar · LAB-002' }).focus()
      api.listarTurnosDia.mockResolvedValue(
        DIA.map((t) => (t.id === 3 ? { ...t, estado: 'EN_ATENCION' } : t)),
      )
      await act(async () => {
        await vi.advanceTimersByTimeAsync(INTERVALO_SONDEO_MS)
      })
      expect(screen.getByRole('button', { name: 'Llamar · LAB-002' })).toHaveFocus()
    } finally {
      vi.useRealTimers()
    }
  })

  it('muestra el error si la consulta falla', async () => {
    api.listarTurnosDia.mockRejectedValue(new Error('x'))
    dibujar()
    expect(await screen.findByRole('alert')).toBeInTheDocument()
  })

  it('el contador «Listos para entregar» muestra solo los listos y se quita al repetir', async () => {
    dibujar()
    await screen.findByRole('row', { name: /LAB-001/ })
    const boton = screen.getByRole('button', { name: /Listos para entregar\s*1/ })
    fireEvent.click(boton)
    expect(boton).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getAllByRole('row')).toHaveLength(2)
    expect(screen.getByRole('row', { name: /ECO-002/ })).toBeInTheDocument()
    fireEvent.click(boton)
    expect(screen.getAllByRole('row')).toHaveLength(8)
  })

  it('ofrece Cobrar, Entregar resultado y Reimprimir según el estado, con el paciente precargado', async () => {
    dibujar()
    const porPagar = await screen.findByRole('row', { name: /ECO-001/ })
    expect(within(porPagar).getByRole('link', { name: /Cobrar/ })).toHaveAttribute(
      'href',
      '/recepcion',
    )
    expect(within(porPagar).queryByRole('link', { name: /Entregar resultado/ })).toBeNull()
    const listo = screen.getByRole('row', { name: /ECO-002/ })
    expect(within(listo).getByRole('link', { name: /Entregar resultado/ })).toBeInTheDocument()
    expect(within(listo).queryByRole('link', { name: /Cobrar/ })).toBeNull()
    const anulado = screen.getByRole('row', { name: /RX-001/ })
    expect(within(anulado).queryAllByRole('link')).toHaveLength(0)
    expect(within(anulado).queryAllByRole('button')).toHaveLength(0)
    expect(
      abrirMenu(listo).getByRole('menuitem', { name: 'Reimprimir ticket' }),
    ).toBeInTheDocument()
  })

  it('el código lleva el área como texto y como color', async () => {
    dibujar()
    const fila = await screen.findByRole('row', { name: /ECO-001/ })
    expect(within(fila).getByText('ECO-001')).toHaveAttribute('data-area', 'ECO')
    expect(within(fila).getByText('Ecografía')).toBeInTheDocument()
  })

  it('Llamar llama al turno y vuelve a cargar', async () => {
    api.llamarTurno.mockResolvedValue({})
    dibujar()
    const fila = await screen.findByRole('row', { name: /LAB-002/ })
    await act(async () => {
      fireEvent.click(within(fila).getByRole('button', { name: 'Llamar · LAB-002' }))
    })
    expect(api.llamarTurno).toHaveBeenCalledWith(3)
    expect(screen.getByText('Turno LAB-002 llamado.')).toBeInTheDocument()
    expect(api.listarTurnosDia).toHaveBeenCalledTimes(2)
  })

  it('muestra «Llamado hace X min» y ofrece volver a llamar', async () => {
    api.listarTurnosDia.mockResolvedValue([
      turno({
        id: 9,
        turno: 'LAB-009',
        llamado_at: new Date(Date.now() - 5 * 60_000).toISOString(),
        llamados: 1,
      }),
    ])
    dibujar()
    const fila = await screen.findByRole('row', { name: /LAB-009/ })
    expect(fila).toHaveTextContent('Llamado hace 5 min')
    expect(
      within(fila).getByRole('button', { name: 'Volver a llamar · LAB-009' }),
    ).toHaveTextContent('Volver a llamar')
  })

  it('«No se presentó» saca el turno de la cola y se puede deshacer', async () => {
    api.marcarNoSePresento.mockResolvedValue({})
    api.deshacerNoSePresento.mockResolvedValue({})
    const ausente = turno({
      id: 8,
      turno: 'LAB-008',
      numero: 8,
      no_se_presento_at: '2026-12-20T15:00:00Z',
    })
    api.listarTurnosDia.mockResolvedValue([ausente, turno({ id: 7, turno: 'LAB-007', numero: 7 })])
    dibujar()
    const fila = await screen.findByRole('row', { name: /LAB-008/ })
    expect(fila).toHaveTextContent('No se presentó')
    expect(within(fila).queryByRole('button', { name: /Llamar/ })).toBeNull()
    await act(async () => {
      fireEvent.click(within(fila).getByRole('button', { name: /Deshacer/ }))
    })
    expect(api.deshacerNoSePresento).toHaveBeenCalledWith(8)

    const opciones = abrirMenu(screen.getByRole('row', { name: /LAB-007/ }))
    await act(async () => {
      fireEvent.click(opciones.getByRole('menuitem', { name: 'No se presentó' }))
    })
    expect(api.marcarNoSePresento).toHaveBeenCalledWith(7)
  })

  it('en la cola los ausentes salen de «En espera» y van aparte', () => {
    const cola = armarCola([
      turno({ id: 1, turno: 'LAB-001', numero: 1, no_se_presento_at: '2026-12-20T15:00:00Z' }),
      turno({ id: 2, turno: 'LAB-002', numero: 2 }),
    ])
    const lab = cola.find((c) => c.area === 'LAB')!
    expect(lab.enEspera.map((t) => t.turno)).toEqual(['LAB-002'])
    expect(lab.ausentes.map((t) => t.turno)).toEqual(['LAB-001'])
  })
})
