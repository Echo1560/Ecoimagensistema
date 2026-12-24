import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { AuthContext, type EstadoAuth } from '@/features/auth/auth-context'
import type { Perfil } from '@/features/auth/permisos'
import { CatalogoPage } from './CatalogoPage'
import type { Servicio } from './api'

const sonner = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }))
vi.mock('sonner', () => ({ toast: sonner }))

const api = vi.hoisted(() => ({
  listarServicios: vi.fn(),
  crearServicio: vi.fn(),
  actualizarServicio: vi.fn(),
  cambiarActivoServicio: vi.fn(),
  listarAreas: vi.fn(),
  listarPerfiles: vi.fn(),
  guardarPerfil: vi.fn(),
}))

vi.mock('./api', () => ({
  listarServicios: api.listarServicios,
  crearServicio: api.crearServicio,
  actualizarServicio: api.actualizarServicio,
  cambiarActivoServicio: api.cambiarActivoServicio,
  listarPerfiles: api.listarPerfiles,
  guardarPerfil: api.guardarPerfil,
}))
vi.mock('@/features/usuarios/api', () => ({ listarAreas: api.listarAreas }))

function servicio(p: Partial<Servicio>): Servicio {
  return {
    id: 1,
    codigo: 'ECO-ABD',
    nombre: 'Eco abdominal',
    area: 'ECO',
    precio: 25,
    tiempo_entrega: 'RUTINA',
    horas_estimadas: 24,
    activo: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...p,
  } as Servicio
}

const SERVICIOS = [
  servicio({ id: 1, codigo: 'ECO-ABD', nombre: 'Eco abdominal', area: 'ECO', precio: 25 }),
  servicio({ id: 2, codigo: 'RX-TORAX', nombre: 'Rx de tórax', area: 'RX', precio: 12.5 }),
  servicio({ id: 3, codigo: 'ECO-OLD', nombre: 'Eco retirado', area: 'ECO', activo: false }),
]

const PERFILES = [
  {
    id: 1,
    nombre: 'Prenatal',
    activo: true,
    servicios: [
      { id: 1, codigo: 'ECO-ABD', nombre: 'Eco abdominal', area: 'ECO', precio: 25, activo: true },
      { id: 2, codigo: 'RX-TORAX', nombre: 'Rx de tórax', area: 'RX', precio: 12.5, activo: true },
    ],
  },
  { id: 2, nombre: 'Hepático antiguo', activo: false, servicios: [] },
]

function perfil(rol: string): Perfil {
  return {
    id: 'u1',
    nombre: 'Usuario Ficticio',
    rol,
    area: null,
    registro_profesional: null,
    activo: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  }
}

async function montar(rol: string) {
  const auth: EstadoAuth = {
    cargando: false,
    perfil: perfil(rol),
    iniciarSesion: vi.fn(),
    cerrarSesion: vi.fn(),
  }
  render(
    <AuthContext.Provider value={auth}>
      <CatalogoPage />
    </AuthContext.Provider>,
  )
  await waitFor(() => expect(screen.queryByText('Cargando…')).not.toBeInTheDocument())
}

function escribir(etiqueta: RegExp | string, valor: string) {
  fireEvent.change(screen.getByLabelText(etiqueta), { target: { value: valor } })
}

async function abrirPerfiles() {
  // Radix cambia de pestaña al recibir el foco.
  fireEvent.focus(screen.getByRole('tab', { name: 'Perfiles de laboratorio' }))
  await screen.findByRole('table', { name: 'Perfiles de laboratorio' })
}

function abrirNuevo() {
  fireEvent.click(screen.getByRole('button', { name: 'Nuevo servicio' }))
}

beforeEach(() => {
  vi.resetAllMocks()
  api.listarServicios.mockResolvedValue(SERVICIOS)
  api.listarAreas.mockResolvedValue([
    { codigo: 'ECO', nombre: 'Ecografía' },
    { codigo: 'RX', nombre: 'Radiología' },
  ])
  api.crearServicio.mockResolvedValue(undefined)
  api.actualizarServicio.mockResolvedValue(undefined)
  api.cambiarActivoServicio.mockResolvedValue(undefined)
  api.listarPerfiles.mockResolvedValue(PERFILES)
  api.guardarPerfil.mockResolvedValue(undefined)
})

describe('CatalogoPage como Recepción', () => {
  it('muestra solo los servicios activos', async () => {
    await montar('recepcion')
    expect(screen.getByText('Eco abdominal')).toBeInTheDocument()
    expect(screen.getByText('Rx de tórax')).toBeInTheDocument()
    expect(screen.queryByText('Eco retirado')).not.toBeInTheDocument()
  })

  it('no muestra botón de nuevo servicio ni acciones de edición', async () => {
    await montar('recepcion')
    expect(screen.queryByRole('button', { name: 'Nuevo servicio' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Editar / })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Desactivar / })).not.toBeInTheDocument()
  })

  it('muestra el precio con formato de dólares', async () => {
    await montar('recepcion')
    expect(screen.getByText('$12,50')).toBeInTheDocument()
  })
})

describe('CatalogoPage como Admin', () => {
  it('muestra también los servicios inactivos con su estado', async () => {
    await montar('admin')
    expect(screen.getByText('Eco retirado')).toBeInTheDocument()
    expect(
      within(screen.getByText('Eco retirado').closest('tr')!).getByText('Inactivo'),
    ).toBeInTheDocument()
  })

  it('busca por nombre sin distinguir mayúsculas', async () => {
    await montar('admin')
    escribir('Buscar servicio', 'TÓRAX')
    expect(screen.getByText('Rx de tórax')).toBeInTheDocument()
    expect(screen.queryByText('Eco abdominal')).not.toBeInTheDocument()
  })

  it('busca por código', async () => {
    await montar('admin')
    escribir('Buscar servicio', 'eco-abd')
    expect(screen.getByText('Eco abdominal')).toBeInTheDocument()
    expect(screen.queryByText('Rx de tórax')).not.toBeInTheDocument()
  })

  it('filtra por área', async () => {
    await montar('admin')
    escribir('Filtrar por área', 'RX')
    expect(screen.getByText('Rx de tórax')).toBeInTheDocument()
    expect(screen.queryByText('Eco abdominal')).not.toBeInTheDocument()
  })

  it('avisa cuando nada coincide con la búsqueda', async () => {
    await montar('admin')
    escribir('Buscar servicio', 'zzz')
    expect(screen.getByText('No hay servicios que coincidan.')).toBeInTheDocument()
  })

  it('crea un servicio con precio como texto decimal y código en mayúsculas', async () => {
    await montar('admin')
    abrirNuevo()
    escribir('Código', 'rx-nuevo')
    escribir('Nombre', ' Rx nuevo ')
    escribir('Precio (USD)', '15.5')
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(api.crearServicio).toHaveBeenCalledTimes(1))
    expect(api.crearServicio).toHaveBeenCalledWith({
      codigo: 'RX-NUEVO',
      nombre: 'Rx nuevo',
      area: 'ECO',
      precio: '15.5',
      tiempo_entrega: 'RUTINA',
      horas_estimadas: 1,
      activo: true,
    })
  })

  it.each(['10.999', '-5', 'abc'])('rechaza el precio %s sin llamar a la API', async (precio) => {
    await montar('admin')
    abrirNuevo()
    escribir('Código', 'X1')
    escribir('Nombre', 'X')
    escribir('Precio (USD)', precio)
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    const campo = screen.getByLabelText('Precio (USD)')
    expect(campo).toHaveAccessibleDescription(/El precio debe ser un monto válido/)
    expect(campo).toBeInvalid()
    expect(campo).toHaveFocus()
    expect(api.crearServicio).not.toHaveBeenCalled()
  })

  it.each(['0', '721', '1.5'])('rechaza %s horas estimadas', async (horas) => {
    await montar('admin')
    abrirNuevo()
    escribir('Código', 'X1')
    escribir('Nombre', 'X')
    escribir('Precio (USD)', '10')
    escribir('Horas estimadas de entrega', horas)
    // submit directo: el navegador ya bloquea min/max/step; aquí se prueba la guarda de la lógica
    fireEvent.submit(screen.getByRole('form', { name: 'Nuevo servicio' }))
    const campo = screen.getByLabelText('Horas estimadas de entrega')
    expect(campo).toHaveAccessibleDescription(/Las horas estimadas/)
    expect(campo).toHaveFocus()
    expect(api.crearServicio).not.toHaveBeenCalled()
  })

  it('edita un servicio existente con el precio precargado', async () => {
    await montar('admin')
    fireEvent.click(screen.getByRole('button', { name: 'Editar Rx de tórax' }))
    const form = screen.getByRole('form', { name: 'Editar servicio' })
    expect(within(form).getByLabelText('Precio (USD)')).toHaveValue('12.50')
    escribir('Precio (USD)', '13')
    fireEvent.click(within(form).getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(api.actualizarServicio).toHaveBeenCalledTimes(1))
    expect(api.actualizarServicio).toHaveBeenCalledWith(
      2,
      expect.objectContaining({ precio: '13', codigo: 'RX-TORAX' }),
    )
  })

  it('al abrir la edición limpia un error anterior', async () => {
    api.crearServicio.mockRejectedValue(new Error('boom'))
    await montar('admin')
    abrirNuevo()
    escribir('Código', 'X1')
    escribir('Nombre', 'X')
    escribir('Precio (USD)', '10')
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByRole('alert')).toHaveFocus()
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    fireEvent.click(screen.getByRole('button', { name: 'Sí, descartar' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: 'Editar Rx de tórax' }))
    expect(screen.getByRole('form', { name: 'Editar servicio' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('cerrar el formulario pide confirmación solo si hay cambios', async () => {
    await montar('admin')
    abrirNuevo()
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    abrirNuevo()
    escribir('Código', 'X1')
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('¿Cerrar sin guardar?')
    fireEvent.click(screen.getByRole('button', { name: 'Seguir editando' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(screen.getByLabelText('Código')).toHaveValue('X1')
  })

  it('desactiva un servicio activo', async () => {
    await montar('admin')
    fireEvent.click(screen.getByRole('button', { name: 'Desactivar Eco abdominal' }))
    await waitFor(() => expect(api.cambiarActivoServicio).toHaveBeenCalledWith(1, false))
  })

  it('«Deshacer» reactiva con la misma función y recarga la tabla', async () => {
    await montar('admin')
    fireEvent.click(screen.getByRole('button', { name: 'Desactivar Eco abdominal' }))
    await waitFor(() => expect(sonner.success).toHaveBeenCalledTimes(1))
    const [mensaje, opciones] = sonner.success.mock.calls[0]!
    expect(mensaje).toBe('Eco abdominal desactivado.')
    expect(opciones).toMatchObject({ duration: 8000, action: { label: 'Deshacer' } })
    const lecturas = api.listarServicios.mock.calls.length
    act(() => opciones.action.onClick())
    await waitFor(() => expect(api.cambiarActivoServicio).toHaveBeenLastCalledWith(1, true))
    await waitFor(() => expect(api.listarServicios.mock.calls.length).toBeGreaterThan(lecturas))
  })

  it('si «Deshacer» falla, avisa y la tabla muestra el estado real', async () => {
    await montar('admin')
    fireEvent.click(screen.getByRole('button', { name: 'Desactivar Eco abdominal' }))
    await waitFor(() => expect(sonner.success).toHaveBeenCalledTimes(1))
    api.cambiarActivoServicio.mockRejectedValue(new Error('sin red'))
    api.listarServicios.mockResolvedValue(
      SERVICIOS.map((s) => (s.id === 1 ? { ...s, activo: false } : s)),
    )
    act(() => sonner.success.mock.calls[0]![1].action.onClick())
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo deshacer.')
    expect(await screen.findByRole('button', { name: 'Activar Eco abdominal' })).toBeInTheDocument()
    expect(screen.getByRole('alert')).toBeInTheDocument()
  })

  it('activa un servicio inactivo', async () => {
    await montar('admin')
    fireEvent.click(screen.getByRole('button', { name: 'Activar Eco retirado' }))
    await waitFor(() => expect(api.cambiarActivoServicio).toHaveBeenCalledWith(3, true))
  })

  it('muestra el error cuando la API rechaza el guardado', async () => {
    api.actualizarServicio.mockRejectedValue(new Error('boom'))
    await montar('admin')
    fireEvent.click(screen.getByRole('button', { name: 'Editar Rx de tórax' }))
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
  })
})

describe('CatalogoPage con fallo de carga', () => {
  it('muestra un mensaje de error', async () => {
    api.listarServicios.mockRejectedValue(new Error('sin red'))
    await montar('recepcion')
    expect(screen.getByRole('alert')).toBeInTheDocument()
  })
})

describe('Perfiles de laboratorio en el Catálogo', () => {
  it('Recepción ve solo los perfiles activos, con el total, y no puede editar', async () => {
    await montar('recepcion')
    await abrirPerfiles()
    expect(await screen.findByText('Prenatal')).toBeInTheDocument()
    expect(screen.getByText('$37,50')).toBeInTheDocument()
    expect(screen.queryByText('Hepático antiguo')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Nuevo perfil' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Editar perfil/ })).not.toBeInTheDocument()
  })

  it('el admin crea un perfil con los servicios elegidos', async () => {
    await montar('admin')
    await abrirPerfiles()
    fireEvent.click(await screen.findByRole('button', { name: 'Nuevo perfil' }))
    const form = screen.getByRole('form', { name: 'Nuevo perfil' })
    fireEvent.change(within(form).getByLabelText('Nombre del perfil'), {
      target: { value: ' Renal ' },
    })
    fireEvent.click(within(form).getByLabelText(/Rx de tórax/))
    fireEvent.click(within(form).getByRole('button', { name: 'Guardar perfil' }))
    await waitFor(() =>
      expect(api.guardarPerfil).toHaveBeenCalledWith({
        id: null,
        nombre: 'Renal',
        activo: true,
        servicios: [2],
      }),
    )
  })

  it('no guarda un perfil sin servicios', async () => {
    await montar('admin')
    await abrirPerfiles()
    fireEvent.click(await screen.findByRole('button', { name: 'Nuevo perfil' }))
    const form = screen.getByRole('form', { name: 'Nuevo perfil' })
    fireEvent.change(within(form).getByLabelText('Nombre del perfil'), {
      target: { value: 'Vacío' },
    })
    fireEvent.click(within(form).getByRole('button', { name: 'Guardar perfil' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Elija al menos un servicio')
    expect(api.guardarPerfil).not.toHaveBeenCalled()
  })

  it('el admin edita un perfil con sus servicios precargados', async () => {
    await montar('admin')
    await abrirPerfiles()
    fireEvent.click(await screen.findByRole('button', { name: 'Editar perfil Prenatal' }))
    const form = screen.getByRole('form', { name: 'Editar perfil' })
    expect(within(form).getByLabelText(/Eco abdominal/)).toBeChecked()
    fireEvent.click(within(form).getByLabelText(/Eco abdominal/))
    fireEvent.click(within(form).getByRole('button', { name: 'Guardar perfil' }))
    await waitFor(() =>
      expect(api.guardarPerfil).toHaveBeenCalledWith({
        id: 1,
        nombre: 'Prenatal',
        activo: true,
        servicios: [2],
      }),
    )
  })
})
