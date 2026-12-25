import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { AuthContext, type EstadoAuth } from '@/features/auth/auth-context'
import type { Perfil, Rol } from '@/features/auth/permisos'
import { EgresosPage } from './EgresosPage'
import { hoyEcuador, type Egreso, type IngresoExtraordinario } from './api'

const api = vi.hoisted(() => ({
  listarEgresos: vi.fn(),
  listarIngresos: vi.fn(),
  listarProveedoresActivos: vi.fn(),
  registrarEgreso: vi.fn(),
  registrarIngreso: vi.fn(),
  anularEgreso: vi.fn(),
  anularIngreso: vi.fn(),
}))

vi.mock('./api', async (importar) => ({
  ...(await importar<typeof import('./api')>()),
  ...api,
}))

function egreso(e: Partial<Egreso>): Egreso {
  return {
    id: 1,
    categoria: 'CAJA_CHICA',
    concepto: 'Agua de oficina',
    monto: '5.00',
    forma_pago: 'EFECTIVO',
    fecha_pago: hoyEcuador(),
    comprobante: null,
    ruc: null,
    anulado_at: null,
    motivo_anulacion: null,
    proveedor: null,
    ...e,
  } as Egreso
}

function ingreso(i: Partial<IngresoExtraordinario>): IngresoExtraordinario {
  return {
    id: 2,
    concepto: 'Venta de chatarra',
    monto: '20.00',
    forma_pago: 'EFECTIVO',
    fecha: hoyEcuador(),
    referencia: null,
    anulado_at: null,
    motivo_anulacion: null,
    ...i,
  } as IngresoExtraordinario
}

function montar(rol: Rol) {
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
  const auth: EstadoAuth = {
    cargando: false,
    perfil,
    iniciarSesion: vi.fn(),
    cerrarSesion: vi.fn(),
  }
  render(
    <AuthContext.Provider value={auth}>
      <EgresosPage />
    </AuthContext.Provider>,
  )
}

function escribir(etiqueta: string, valor: string) {
  fireEvent.change(screen.getByLabelText(etiqueta), { target: { value: valor } })
}

beforeEach(() => {
  vi.resetAllMocks()
  api.listarEgresos.mockResolvedValue([])
  api.listarIngresos.mockResolvedValue([])
  api.listarProveedoresActivos.mockResolvedValue([])
  api.registrarEgreso.mockResolvedValue(undefined)
  api.registrarIngreso.mockResolvedValue(undefined)
  api.anularEgreso.mockResolvedValue(undefined)
  api.anularIngreso.mockResolvedValue(undefined)
})

describe('EgresosPage — recepción', () => {
  it('solo ofrece Caja chica, con la categoría bloqueada', async () => {
    montar('recepcion')
    await screen.findByText('No hay egresos vigentes.')
    fireEvent.click(screen.getByRole('button', { name: 'Nuevo gasto de caja chica' }))
    const form = screen.getByRole('form', { name: 'Nuevo egreso' })
    const categoria = within(form).getByLabelText('Categoría')
    expect(categoria).toBeDisabled()
    expect(
      within(categoria)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Caja chica'])
  })

  it('no muestra el ingreso extraordinario ni consulta los ingresos', async () => {
    montar('recepcion')
    await screen.findByText('No hay egresos vigentes.')
    expect(screen.queryByRole('button', { name: 'Nuevo ingreso extraordinario' })).toBeNull()
    expect(screen.queryByText('Ingresos extraordinarios')).toBeNull()
    expect(api.listarIngresos).not.toHaveBeenCalled()
    expect(api.listarProveedoresActivos).not.toHaveBeenCalled()
  })

  it('registra caja chica con la categoría CAJA_CHICA', async () => {
    montar('recepcion')
    await screen.findByText('No hay egresos vigentes.')
    fireEvent.click(screen.getByRole('button', { name: 'Nuevo gasto de caja chica' }))
    escribir('Concepto', 'Café')
    escribir('Monto (USD)', '3.50')
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(api.registrarEgreso).toHaveBeenCalledTimes(1))
    expect(api.registrarEgreso).toHaveBeenCalledWith(
      expect.objectContaining({ categoria: 'CAJA_CHICA', concepto: 'Café', monto: '3.50' }),
    )
  })

  it('no ve Anular en caja chica de días anteriores, pero sí en la de hoy', async () => {
    api.listarEgresos.mockResolvedValue([
      egreso({ id: 1, concepto: 'Gasto de hoy' }),
      egreso({ id: 2, concepto: 'Gasto viejo', fecha_pago: '2000-01-01' }),
    ])
    montar('recepcion')
    await screen.findByText('Gasto viejo')
    expect(screen.getByRole('button', { name: 'Anular egreso Gasto de hoy' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Anular egreso Gasto viejo' })).toBeNull()
  })
})

describe('EgresosPage — admin', () => {
  it('ofrece todas las categorías y el ingreso extraordinario', async () => {
    montar('admin')
    await screen.findByText('No hay egresos vigentes.')
    expect(api.listarIngresos).toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Nuevo ingreso extraordinario' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Nuevo egreso' }))
    const form = screen.getByRole('form', { name: 'Nuevo egreso' })
    const categoria = within(form).getByLabelText('Categoría')
    expect(categoria).toBeEnabled()
    expect(within(categoria).getAllByRole('option')).toHaveLength(4)
  })

  it.each(['0', '0.00', '12.345', 'abc'])(
    'rechaza el monto "%s" sin llamar al RPC',
    async (monto) => {
      montar('admin')
      await screen.findByText('No hay egresos vigentes.')
      fireEvent.click(screen.getByRole('button', { name: 'Nuevo egreso' }))
      escribir('Concepto', 'Alquiler')
      escribir('Monto (USD)', monto)
      fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
      expect(await screen.findByText(/monto mayor a cero/i)).toBeInTheDocument()
      const campo = screen.getByLabelText('Monto (USD)')
      expect(campo).toHaveFocus()
      expect(campo).toHaveAccessibleDescription(/monto mayor a cero/i)
      expect(api.registrarEgreso).not.toHaveBeenCalled()
    },
  )

  it('rechaza un ingreso con monto 0 sin llamar al RPC', async () => {
    montar('admin')
    await screen.findByText('No hay egresos vigentes.')
    fireEvent.click(screen.getByRole('button', { name: 'Nuevo ingreso extraordinario' }))
    escribir('Concepto', 'Venta')
    escribir('Monto (USD)', '0')
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByText(/monto mayor a cero/i)).toBeInTheDocument()
    const campo = screen.getByLabelText('Monto (USD)')
    expect(campo).toHaveFocus()
    expect(campo).toHaveAccessibleDescription(/monto mayor a cero/i)
    expect(api.registrarIngreso).not.toHaveBeenCalled()
  })

  it('registra un egreso válido, avisa y recarga la lista', async () => {
    montar('admin')
    await screen.findByText('No hay egresos vigentes.')
    fireEvent.click(screen.getByRole('button', { name: 'Nuevo egreso' }))
    escribir('Concepto', 'Alquiler')
    escribir('Monto (USD)', '350.00')
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByText('Egreso registrado.')).toBeInTheDocument()
    expect(api.registrarEgreso).toHaveBeenCalledWith(
      expect.objectContaining({ categoria: 'GASTOS_FIJOS', concepto: 'Alquiler', monto: '350.00' }),
    )
    await waitFor(() => expect(api.listarEgresos).toHaveBeenCalledTimes(2))
  })

  it('anula un egreso con el motivo y recarga la lista', async () => {
    api.listarEgresos.mockResolvedValue([
      egreso({ id: 8, concepto: 'Alquiler', categoria: 'GASTOS_FIJOS', fecha_pago: '2000-01-01' }),
    ])
    montar('admin')
    fireEvent.click(await screen.findByRole('button', { name: 'Anular egreso Alquiler' }))
    escribir('Motivo de la anulación', '  Duplicado ')
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar anulación' }))
    await waitFor(() => expect(api.anularEgreso).toHaveBeenCalledWith(8, '  Duplicado '))
    expect(await screen.findByText('Registro anulado.')).toBeInTheDocument()
    await waitFor(() => expect(api.listarEgresos).toHaveBeenCalledTimes(2))
  })

  it('anula un ingreso extraordinario y recarga la lista', async () => {
    api.listarIngresos.mockResolvedValue([ingreso({ id: 6, concepto: 'Venta de chatarra' })])
    montar('admin')
    fireEvent.click(await screen.findByRole('button', { name: 'Anular ingreso Venta de chatarra' }))
    escribir('Motivo de la anulación', 'Error')
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar anulación' }))
    await waitFor(() => expect(api.anularIngreso).toHaveBeenCalledWith(6, 'Error'))
    await waitFor(() => expect(api.listarIngresos).toHaveBeenCalledTimes(2))
  })

  it('no permite confirmar la anulación sin motivo', async () => {
    api.listarEgresos.mockResolvedValue([egreso({ id: 8, concepto: 'Alquiler' })])
    montar('admin')
    fireEvent.click(await screen.findByRole('button', { name: 'Anular egreso Alquiler' }))
    expect(screen.getByRole('button', { name: 'Confirmar anulación' })).toBeDisabled()
  })

  it('consulta por defecto solo vigentes y vuelve a consultar al cambiar el filtro', async () => {
    montar('admin')
    await screen.findByText('No hay egresos vigentes.')
    expect(api.listarEgresos).toHaveBeenLastCalledWith(
      { desde: '', hasta: '', estado: 'VIGENTES' },
      '',
    )
    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'ANULADOS' } })
    await waitFor(() =>
      expect(api.listarEgresos).toHaveBeenLastCalledWith(
        { desde: '', hasta: '', estado: 'ANULADOS' },
        '',
      ),
    )
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-12-01' } })
    await waitFor(() =>
      expect(api.listarEgresos).toHaveBeenLastCalledWith(
        { desde: '2026-12-01', hasta: '', estado: 'ANULADOS' },
        '',
      ),
    )
  })

  it('distingue «sin datos» de «sin resultados» y permite limpiar', async () => {
    montar('admin')
    await screen.findByText('No hay egresos vigentes.')
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-12-01' } })
    expect(await screen.findByText('No hay egresos con estos filtros.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Limpiar filtros' }))
    expect(await screen.findByText('No hay egresos vigentes.')).toBeInTheDocument()
  })

  it('si el registro falla, el error queda en el diálogo y no se pierde lo escrito', async () => {
    api.registrarEgreso.mockRejectedValue(new Error('x'))
    montar('admin')
    await screen.findByText('No hay egresos vigentes.')
    fireEvent.click(screen.getByRole('button', { name: 'Nuevo egreso' }))
    escribir('Concepto', 'Alquiler')
    escribir('Monto (USD)', '10')
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(await within(screen.getByRole('dialog')).findByRole('alert')).toBeInTheDocument()
    expect(screen.getByLabelText('Concepto')).toHaveValue('Alquiler')
  })

  it('muestra el error cuando falla la carga', async () => {
    api.listarEgresos.mockRejectedValue(new Error('sin conexión'))
    montar('admin')
    expect(await screen.findByRole('alert')).toBeInTheDocument()
  })
})
