import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

import { beforeEach, describe, expect, it, vi } from 'vitest'

const sesion = vi.hoisted(() => ({ rol: 'dueno', area: null as string | null }))
vi.mock('@/features/auth/auth-context', () => ({ useAuth: () => ({ perfil: sesion }) }))
vi.mock('@/features/usuarios/api', () => ({
  listarAreas: vi.fn().mockResolvedValue([{ codigo: 'ECO', nombre: 'Ecografía' }]),
}))
vi.mock('@/components/BotonExportarExcel', () => ({ BotonExportarExcel: () => null }))
vi.mock('./api', async (original) => ({
  ...(await original<typeof import('./api')>()),
  listarStock: vi.fn(),
  listarProveedores: vi.fn(),
  crearInsumo: vi.fn(),
  actualizarInsumo: vi.fn(),
  cambiarActivoInsumo: vi.fn(),
  ingresarLote: vi.fn(),
}))

import {
  actualizarInsumo,
  cambiarActivoInsumo,
  crearInsumo,
  ingresarLote,
  listarProveedores,
  listarStock,
  type StockInsumo,
} from './api'
import { InventarioPage } from './InventarioPage'

const insumo = (cambios: Partial<StockInsumo>) =>
  ({
    insumo_id: 1,
    codigo: 'INS-0001',
    nombre: 'Gel conductor',
    categoria: 'ASEO_GENERAL',
    unidad: 'mL',
    area: 'ECO',
    stock_minimo: 0,
    controla_caducidad: false,
    activo: true,
    stock_actual: 0,
    stock_utilizable: 0,
    bajo_minimo: false,
    ...cambios,
  }) as StockInsumo

/** Hace de base: lo que se guarda aparece en la siguiente lectura. */
let base: StockInsumo[]
const cambiar = (id: number, cambios: Partial<StockInsumo>) => {
  base = base.map((i) => (i.insumo_id === id ? { ...i, ...cambios } : i))
}

beforeEach(() => {
  vi.clearAllMocks()
  Object.assign(sesion, { rol: 'dueno', area: null })
  base = [insumo({})]
  vi.mocked(listarStock).mockImplementation(async () => base)
  vi.mocked(listarProveedores).mockResolvedValue([
    { id: 5, nombre: 'Proveedor Uno', activo: true } as never,
  ])
  vi.mocked(crearInsumo).mockImplementation(async (d) => {
    base = [...base, insumo({ ...d, insumo_id: 2 })]
    return 2
  })
  vi.mocked(actualizarInsumo).mockImplementation(async (id, d) => cambiar(id, d))
  vi.mocked(cambiarActivoInsumo).mockImplementation(async (id, activo) => cambiar(id, { activo }))
  vi.mocked(ingresarLote).mockResolvedValue(undefined as never)
})

async function abrirPagina() {
  render(<InventarioPage />, { wrapper: MemoryRouter })
  await screen.findAllByText('Gel conductor')
}

const escribir = (etiqueta: RegExp, valor: string) =>
  fireEvent.change(screen.getByLabelText(etiqueta), { target: { value: valor } })

const pulsar = (nombre: string | RegExp) =>
  fireEvent.click(screen.getAllByRole('button', { name: nombre })[0]!)

async function elegirDelMenu(registro: string, accion: string) {
  const boton = screen.getAllByRole('button', { name: `Más acciones de ${registro}` })[0]!
  fireEvent.keyDown(boton, { key: 'Enter' })
  fireEvent.click(await screen.findByRole('menuitem', { name: accion }))
}

const sinDialogo = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

function llenarNuevo(nombre: string) {
  pulsar('Nuevo insumo')
  escribir(/^Nombre/, nombre)
  escribir(/^Unidad/, 'caja')
  escribir(/^Categoría/, 'REACTIVO')
  escribir(/^Área/, 'ECO')
}

describe('InventarioPage como Dueño', () => {
  it('crea, registra el primer ingreso, edita, desactiva y vuelve a activar', async () => {
    await abrirPagina()

    llenarNuevo('Papel térmico')
    escribir(/^Stock mínimo/, '2,5')
    fireEvent.click(screen.getByLabelText(/Controla caducidad/))
    pulsar('Guardar')

    // Primer ingreso ofrecido en cuanto se guarda.
    const ingreso = await screen.findByRole('dialog', {
      name: 'Ingreso de mercadería: Papel térmico',
    })
    expect(ingreso).toHaveTextContent('El insumo ya quedó guardado.')
    expect(crearInsumo).toHaveBeenCalledWith({
      codigo: 'INS-0002',
      nombre: 'Papel térmico',
      categoria: 'REACTIVO',
      unidad: 'caja',
      area: 'ECO',
      stock_minimo: 2.5,
      controla_caducidad: false,
    })
    await within(ingreso).findByRole('option', { name: 'Proveedor Uno' })
    escribir(/^Proveedor/, '5')
    escribir(/^Cantidad/, '10')
    pulsar('Ingresar')
    await sinDialogo()
    expect(ingresarLote).toHaveBeenCalledWith({
      insumoId: 2,
      proveedorId: 5,
      cantidad: '10',
      numeroLote: null,
      fechaCaducidad: null,
      motivo: null,
    })

    await screen.findAllByText('Papel térmico')
    await elegirDelMenu('Papel térmico', 'Editar')
    expect(screen.getByLabelText(/^Código/)).toHaveValue('INS-0002')
    escribir(/^Nombre/, 'Papel térmico 80 mm')
    pulsar('Guardar')
    await sinDialogo()
    expect(actualizarInsumo).toHaveBeenCalledWith(
      2,
      expect.objectContaining({ codigo: 'INS-0002', nombre: 'Papel térmico 80 mm' }),
    )
    await screen.findAllByText('Papel térmico 80 mm')

    await elegirDelMenu('Papel térmico 80 mm', 'Desactivar')
    await waitFor(() => expect(screen.queryByText('Papel térmico 80 mm')).toBeNull())
    expect(cambiarActivoInsumo).toHaveBeenLastCalledWith(2, false)

    fireEvent.click(screen.getByLabelText('Ver desactivados'))
    expect(screen.getAllByText('(desactivado)').length).toBeGreaterThan(0)
    // Un desactivado no admite ingresos ni salidas.
    expect(screen.queryByRole('button', { name: /mercadería de Papel térmico/ })).toBeNull()

    await elegirDelMenu('Papel térmico 80 mm', 'Activar')
    await waitFor(() => expect(screen.queryByText('(desactivado)')).toBeNull())
    expect(cambiarActivoInsumo).toHaveBeenLastCalledWith(2, true)
    expect(screen.getAllByText('Papel térmico 80 mm').length).toBeGreaterThan(0)
  })

  it('cancelar el primer ingreso deja el insumo creado y sin mercadería', async () => {
    await abrirPagina()
    llenarNuevo('Papel térmico')
    pulsar('Guardar')
    await screen.findByRole('dialog', { name: 'Ingreso de mercadería: Papel térmico' })
    pulsar('Cancelar')
    await sinDialogo()
    expect(await screen.findAllByText('Papel térmico')).not.toHaveLength(0)
    expect(ingresarLote).not.toHaveBeenCalled()
  })

  it('no guarda un insumo repetido y muestra el error en el formulario', async () => {
    await abrirPagina()
    llenarNuevo('gel conductor')
    pulsar('Guardar')
    expect(
      await screen.findByText('Ya existe un insumo con ese nombre y área (INS-0001).'),
    ).toBeInTheDocument()
    expect(crearInsumo).not.toHaveBeenCalled()
  })

  it('si la base rechaza el alta, el diálogo queda abierto con el mensaje', async () => {
    vi.mocked(crearInsumo).mockRejectedValue(new Error('rechazado'))
    await abrirPagina()
    llenarNuevo('Papel térmico')
    pulsar('Guardar')
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: 'Nuevo insumo' })).toBeInTheDocument()
  })
})

describe('InventarioPage como Técnico', () => {
  it('no ofrece crear, editar, desactivar, ver desactivados ni ingresar', async () => {
    Object.assign(sesion, { rol: 'tecnico', area: 'ECO' })
    base = [insumo({}), insumo({ insumo_id: 9, nombre: 'Viejo', activo: false })]
    await abrirPagina()
    expect(screen.queryByRole('button', { name: 'Nuevo insumo' })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Más acciones de/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Ingresar mercadería/ })).toBeNull()
    expect(screen.queryByLabelText('Ver desactivados')).toBeNull()
    expect(screen.queryByText('Viejo')).toBeNull()
  })
})
