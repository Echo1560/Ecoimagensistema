import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { AuthContext, type EstadoAuth } from '@/features/auth/auth-context'
import type { Perfil } from '@/features/auth/permisos'
import { AgendaPage } from './AgendaPage'
import type { Cita } from './api'

const api = vi.hoisted(() => ({
  listarCitas: vi.fn(),
  listarPacientesCitas: vi.fn(),
  cuposDelDia: vi.fn(),
  telefonoPaciente: vi.fn(),
  cambiarEstadoCita: vi.fn(),
  crearOrdenDeCita: vi.fn(),
  agendarCita: vi.fn(),
  listarHorarios: vi.fn(),
  listarBloqueos: vi.fn(),
  guardarHorario: vi.fn(),
  guardarBloqueo: vi.fn(),
}))
vi.mock('./api', () => api)
vi.mock('@/features/catalogo/api', () => ({
  listarServicios: vi
    .fn()
    .mockResolvedValue([{ id: 7, area: 'ECO', nombre: 'Eco abdominal', activo: true }]),
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

function cita(p: Partial<Cita>): Cita {
  return {
    id: 1,
    area: 'ECO',
    fecha: '2026-12-22',
    hora: '09:00:00',
    duracion_min: 30,
    estado: 'AGENDADA',
    forzada: false,
    motivo_forzado: null,
    motivo_cancelacion: null,
    nombre_rapido: null,
    telefono_rapido: null,
    nota: null,
    orden_id: null,
    paciente_id: 10,
    servicio_id: 7,
    created_at: '',
    created_by: null,
    updated_at: '',
    ...p,
  }
}

function Destino() {
  const l = useLocation()
  return <p>recepcion {JSON.stringify(l.state)}</p>
}

function montar(rol: string) {
  const perfil = { id: 'u', nombre: 'U', rol, area: null, activo: true } as unknown as Perfil
  const auth: EstadoAuth = {
    cargando: false,
    perfil,
    iniciarSesion: vi.fn(),
    cerrarSesion: vi.fn(),
  }
  return render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter initialEntries={['/agenda']}>
        <Routes>
          <Route path="/agenda" element={<AgendaPage />} />
          <Route path="/recepcion" element={<Destino />} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  api.listarCitas.mockResolvedValue([cita({})])
  api.listarPacientesCitas.mockResolvedValue([{ id: 10, nombres: 'Ana', apellidos: 'Ficticia' }])
  api.cuposDelDia.mockResolvedValue([
    { hora: '09:00:00', duracion_min: 30, citas: 1, bloqueado: false, motivo_bloqueo: null },
    { hora: '09:30:00', duracion_min: 30, citas: 0, bloqueado: false, motivo_bloqueo: null },
  ])
  api.listarHorarios.mockResolvedValue([])
  api.listarBloqueos.mockResolvedValue([])
})

describe('AgendaPage', () => {
  it('muestra los cupos del día y la cita', async () => {
    montar('recepcion')
    expect(await screen.findByText('Ficticia Ana')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Forzar cita a las 09:00/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Agendar a las 09:30/ })).toBeInTheDocument()
  })

  it('el técnico solo mira: sin botones de gestión ni configuración', async () => {
    montar('tecnico')
    await screen.findByText('Ficticia Ana')
    expect(
      screen.queryByRole('button', { name: /Agendar|Forzar|Llegó|Cancelar|Más acciones/ }),
    ).toBeNull()
    expect(screen.queryByText('Horario y bloqueos')).toBeNull()
  })

  it('solo admin y dueño ven la configuración de horario', async () => {
    montar('dueno')
    expect(await screen.findByText('Horario y bloqueos')).toBeInTheDocument()
  })

  it('Llegó → Crear orden con paciente registrado lleva a Recepción', async () => {
    api.crearOrdenDeCita.mockResolvedValue({ orden_id: 3, codigo: 'ORD-3' })
    montar('recepcion')
    fireEvent.click(await screen.findByRole('button', { name: /Llegó, crear orden/ }))
    await waitFor(() => expect(api.crearOrdenDeCita).toHaveBeenCalledWith(1, undefined))
    expect(
      await screen.findByText(/recepcion.*"pacienteId":10.*"servicioId":7/),
    ).toBeInTheDocument()
  })

  it('en una cita de registro rápido pide completar la ficha antes de crear la orden', async () => {
    api.listarCitas.mockResolvedValue([
      cita({ paciente_id: null, nombre_rapido: 'Luis Rápido', telefono_rapido: '0991234567' }),
    ])
    montar('recepcion')
    fireEvent.click(await screen.findByRole('button', { name: /Llegó, crear orden/ }))
    expect(await screen.findByText('Registrar al paciente')).toBeInTheDocument()
    expect(api.crearOrdenDeCita).not.toHaveBeenCalled()
  })

  it('una cita con orden creada no ofrece crear otra', async () => {
    api.listarCitas.mockResolvedValue([cita({ estado: 'LLEGO', orden_id: 4 })])
    montar('recepcion')
    expect(await screen.findByText('Orden creada')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Llegó, crear orden/ })).toBeNull()
  })

  it('confirmar cambia el estado por la RPC', async () => {
    api.cambiarEstadoCita.mockResolvedValue('CONFIRMADA')
    montar('recepcion')
    fireEvent.click(await screen.findByRole('button', { name: /Confirmar ·/ }))
    await waitFor(() => expect(api.cambiarEstadoCita).toHaveBeenCalledWith(1, 'CONFIRMADA'))
  })

  it('el recordatorio abre WhatsApp con el texto de la cita', async () => {
    api.telefonoPaciente.mockResolvedValue('0991234567')
    const abrir = vi.spyOn(window, 'open').mockReturnValue(null)
    montar('recepcion')
    fireEvent.keyDown(await screen.findByRole('button', { name: /^Más acciones/ }), {
      key: 'Enter',
    })
    fireEvent.click(screen.getByRole('menuitem', { name: 'Recordar por WhatsApp' }))
    await waitFor(() => expect(abrir).toHaveBeenCalled())
    const url = String(abrir.mock.calls[0]![0])
    expect(url).toContain('https://wa.me/593991234567')
    expect(decodeURIComponent(url)).toContain('Eco abdominal')
    abrir.mockRestore()
  })

  it('la vista semanal lista las citas de la semana', async () => {
    montar('recepcion')
    await screen.findByText('Ficticia Ana')
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Semana' }))
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: /Ver el día/ })).toHaveLength(7),
    )
  })

  it('sin cupos, solo quien puede configurar el horario recibe el botón', async () => {
    api.listarCitas.mockResolvedValue([])
    api.cuposDelDia.mockResolvedValue([])
    const { unmount } = montar('recepcion')
    expect(await screen.findByText(/Pida al administrador/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Configurar el horario' })).toBeNull()
    expect(document.body).not.toHaveTextContent('Configure el horario')
    unmount()
    montar('dueno')
    fireEvent.click(await screen.findByRole('button', { name: 'Configurar el horario' }))
    expect(screen.getByText('Horario y bloqueos')).toHaveFocus()
  })

  it('con las flechas, una respuesta atrasada no pisa el día elegido', async () => {
    montar('recepcion')
    await screen.findByText('Ficticia Ana')
    let soltar: (citas: Cita[]) => void = () => {}
    api.listarCitas.mockReturnValueOnce(new Promise<Cita[]>((r) => (soltar = r)))
    fireEvent.click(screen.getByRole('button', { name: 'Día siguiente' }))
    await waitFor(() => expect(api.listarCitas).toHaveBeenCalledTimes(2))
    expect(screen.queryByText('Ficticia Ana')).toBeNull()
    api.listarCitas.mockResolvedValue([cita({ paciente_id: null, nombre_rapido: 'Del día dos' })])
    fireEvent.click(screen.getByRole('button', { name: 'Día siguiente' }))
    expect(await screen.findByText('Del día dos')).toBeInTheDocument()
    await act(async () => soltar([cita({ paciente_id: null, nombre_rapido: 'Atrasada' })]))
    expect(screen.queryByText('Atrasada')).toBeNull()
    expect(screen.getByText('Del día dos')).toBeInTheDocument()
  })

  it('cancelar pide confirmación y manda el motivo', async () => {
    api.cambiarEstadoCita.mockResolvedValue('CANCELADA')
    montar('recepcion')
    fireEvent.keyDown(await screen.findByRole('button', { name: /^Más acciones/ }), {
      key: 'Enter',
    })
    fireEvent.click(screen.getByRole('menuitem', { name: 'Cancelar cita' }))
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('Ficticia Ana')
    expect(api.cambiarEstadoCita).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText('Motivo (opcional)'), { target: { value: 'Viaje' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sí, cancelar cita' }))
    await waitFor(() => expect(api.cambiarEstadoCita).toHaveBeenCalledWith(1, 'CANCELADA', 'Viaje'))
  })

  it('forzar un cupo ocupado exige el motivo', async () => {
    montar('recepcion')
    fireEvent.click(await screen.findByRole('button', { name: /Forzar cita a las 09:00/ }))
    expect(await screen.findByLabelText('Motivo para forzar el cupo')).toBeInTheDocument()
  })
})
