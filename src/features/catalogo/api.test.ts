import { actualizarServicio, cambiarActivoServicio, crearServicio, listarServicios } from './api'

const m = vi.hoisted(() => {
  const cadena: Record<string, ReturnType<typeof vi.fn>> = {}
  for (const n of ['select', 'order', 'insert', 'update', 'eq']) cadena[n] = vi.fn(() => cadena)
  return { cadena, from: vi.fn(() => cadena) }
})

vi.mock('@/lib/supabase', () => ({
  clienteSupabase: () => ({ from: m.from }),
  resolver: (x: unknown) => Promise.resolve(x),
}))

const DATOS = {
  codigo: 'ECO-ABD',
  nombre: 'Eco abdominal',
  area: 'ECO',
  precio: '25.50',
  tiempo_entrega: 'RUTINA',
  horas_estimadas: 24,
  activo: true,
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('api de catálogo', () => {
  it('lista servicios de la tabla servicio ordenados por área y nombre', async () => {
    await listarServicios()
    expect(m.from).toHaveBeenCalledWith('servicio')
    expect(m.cadena.select).toHaveBeenCalledWith('*')
    expect(m.cadena.order!.mock.calls).toEqual([['area'], ['nombre']])
  })

  it('crea convirtiendo el precio de texto a número', async () => {
    await crearServicio(DATOS)
    expect(m.cadena.insert).toHaveBeenCalledWith({ ...DATOS, precio: 25.5 })
  })

  it('actualiza por id convirtiendo el precio', async () => {
    await actualizarServicio(7, DATOS)
    expect(m.cadena.update).toHaveBeenCalledWith({ ...DATOS, precio: 25.5 })
    expect(m.cadena.eq).toHaveBeenCalledWith('id', 7)
  })

  it('cambia solo el campo activo', async () => {
    await cambiarActivoServicio(7, false)
    expect(m.cadena.update).toHaveBeenCalledWith({ activo: false })
    expect(m.cadena.eq).toHaveBeenCalledWith('id', 7)
  })
})
