import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ErrorApp } from '@/lib/errores'
import type { Servicio } from '@/features/catalogo/api'
import type { Paciente } from '@/features/pacientes/api'
import { NuevaOrden } from './NuevaOrden'

const api = vi.hoisted(() => ({
  abrirCaja: vi.fn(),
  autorizarDescuento: vi.fn(),
  cajaActual: vi.fn(),
  crearOrden: vi.fn(),
  registrarPagos: vi.fn(),
  subirAdjunto: vi.fn(),
  usuarioActual: vi.fn(),
  listarServicios: vi.fn(),
}))

vi.mock('./api', () => ({
  abrirCaja: api.abrirCaja,
  autorizarDescuento: api.autorizarDescuento,
  cajaActual: api.cajaActual,
  crearOrden: api.crearOrden,
  registrarPagos: api.registrarPagos,
  subirAdjunto: api.subirAdjunto,
  usuarioActual: api.usuarioActual,
}))
vi.mock('@/features/catalogo/api', () => ({ listarServicios: api.listarServicios }))

const PACIENTE = {
  id: 7,
  nombres: 'Eva',
  apellidos: 'Ficticia Prueba',
} as unknown as Paciente

const SERVICIO = {
  id: 3,
  codigo: 'ECO-ABD',
  nombre: 'Ecografía abdominal',
  area: 'ECO',
  precio: 25,
  activo: true,
} as unknown as Servicio

const CAJA = {
  sesion_id: 1,
  jornada: '2026-12-04',
  fondo_inicial: 50,
  estado: 'ABIERTA',
  abierta_at: '2026-12-04T13:00:00Z',
  puede_cobrar: true,
}

const ORDEN = {
  orden_id: 9,
  codigo: 'ORD-000009',
  fecha: '2026-12-04',
  subtotal: 25,
  descuento: 5,
  total: 20,
  estado_pago: 'PENDIENTE',
  turnos: [{ area: 'ECO', numero: 1, codigo: 'ECO-001' }],
}

beforeEach(() => {
  vi.clearAllMocks()
  api.cajaActual.mockResolvedValue(CAJA)
  api.listarServicios.mockResolvedValue([SERVICIO])
  api.usuarioActual.mockResolvedValue('00000000-0000-4000-8000-000000000002')
})

async function armarOrdenConDescuento() {
  render(<NuevaOrden paciente={PACIENTE} onCerrar={() => undefined} />)
  const buscar = await screen.findByLabelText(/Buscar servicio/)
  fireEvent.change(buscar, { target: { value: 'ECO-ABD' } })
  fireEvent.keyDown(buscar, { key: 'Enter' })
  fireEvent.change(screen.getByLabelText('Descuento (USD)'), { target: { value: '5' } })
  fireEvent.change(screen.getByLabelText('Motivo del descuento'), {
    target: { value: 'Paciente de convenio' },
  })
  fireEvent.change(screen.getByLabelText('Usuario del Admin (correo)'), {
    target: { value: 'admin@ejemplo.test' },
  })
  fireEvent.change(screen.getByLabelText('Clave del Admin'), { target: { value: 'clave-mala' } })
  fireEvent.change(screen.getByLabelText('Efectivo recibido (USD)'), { target: { value: '20' } })
}

describe('NuevaOrden — descuento autorizado', () => {
  it('con una clave incorrecta no crea la orden y deja vacío el campo de clave', async () => {
    api.autorizarDescuento.mockRejectedValue(new ErrorApp('CREDENCIALES_INVALIDAS'))
    await armarOrdenConDescuento()

    fireEvent.click(screen.getByRole('button', { name: 'Cobrar' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Correo o contraseña incorrectos.')
    expect(screen.getByLabelText('Clave del Admin')).toHaveValue('')
    expect(api.crearOrden).not.toHaveBeenCalled()
    expect(api.registrarPagos).not.toHaveBeenCalled()
  })

  it('autoriza primero y crea la orden con el token, en un solo paso', async () => {
    api.autorizarDescuento.mockResolvedValue('token-1')
    api.crearOrden.mockResolvedValue(ORDEN)
    api.registrarPagos.mockResolvedValue({
      orden_id: 9,
      codigo: 'ORD-000009',
      estado_pago: 'PAGADO',
      total: 20,
      pagado: 20,
      saldo: 0,
      recibo: { recibo_id: 1, numero: 'REC-000001', total: 20, proveedor_fiscal: 'INTERNO' },
    })
    await armarOrdenConDescuento()

    fireEvent.click(screen.getByRole('button', { name: 'Cobrar' }))

    expect(await screen.findByText('Orden pagada')).toBeInTheDocument()
    expect(api.autorizarDescuento).toHaveBeenCalledWith({
      descuento: '5.00',
      motivo: 'Paciente de convenio',
      correoAdmin: 'admin@ejemplo.test',
      claveAdmin: 'clave-mala',
      paraUsuario: '00000000-0000-4000-8000-000000000002',
    })
    expect(api.crearOrden).toHaveBeenCalledWith(
      expect.objectContaining({ autorizacionDescuento: 'token-1', servicios: [3] }),
    )
    expect(api.autorizarDescuento.mock.invocationCallOrder[0]).toBeLessThan(
      api.crearOrden.mock.invocationCallOrder[0] ?? 0,
    )
  })

  it('si la autorización venció al crear la orden, vuelve a pedir la clave', async () => {
    api.autorizarDescuento.mockResolvedValue('token-1')
    api.crearOrden.mockRejectedValue(new ErrorApp('DESCUENTO_NO_AUTORIZADO'))
    await armarOrdenConDescuento()

    fireEvent.click(screen.getByRole('button', { name: 'Cobrar' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/autorización del descuento/)
    await waitFor(() => expect(screen.getByLabelText('Clave del Admin')).toHaveValue(''))
    expect(api.registrarPagos).not.toHaveBeenCalled()
  })
})
