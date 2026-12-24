import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { LimitesCriticosPage } from './LimitesCriticosPage'

const api = vi.hoisted(() => ({
  listarParametrosNumericos: vi.fn(),
  listarLimitesCriticos: vi.fn(),
  crearLimiteCritico: vi.fn(),
  desactivarLimiteCritico: vi.fn(),
}))
const avisos = vi.hoisted(() => ({ notificarConDeshacer: vi.fn() }))
vi.mock('./api', async (importar) => ({ ...(await importar<typeof import('./api')>()), ...api }))
vi.mock('@/lib/notificaciones', async (importar) => ({
  ...(await importar<typeof import('@/lib/notificaciones')>()),
  ...avisos,
}))

const LIMITE = {
  id: 5,
  parametro_id: 1,
  sexo: null,
  edad_min_meses: null,
  edad_max_meses: null,
  critico_bajo: 40,
  critico_alto: 400,
}

beforeEach(() => {
  vi.resetAllMocks()
  api.listarParametrosNumericos.mockResolvedValue([
    { id: 1, codigo: 'GLU', nombre: 'Glucosa', unidad: 'mg/dL', servicio: 'Química' },
  ])
  api.listarLimitesCriticos.mockResolvedValue([LIMITE])
  api.crearLimiteCritico.mockResolvedValue(undefined)
  api.desactivarLimiteCritico.mockResolvedValue(undefined)
})

async function abrirNuevo() {
  render(<LimitesCriticosPage />)
  await screen.findByText('Glucosa')
  fireEvent.click(screen.getByRole('button', { name: 'Nuevo límite' }))
  fireEvent.change(screen.getByLabelText('Parámetro'), { target: { value: '1' } })
}
const poner = (campo: string, value: string) =>
  fireEvent.change(screen.getByLabelText(campo), { target: { value } })
const enviar = () => fireEvent.submit(screen.getByRole('form', { name: 'Nuevo límite crítico' }))

describe('LimitesCriticosPage', () => {
  it('guarda el límite con coma decimal', async () => {
    await abrirNuevo()
    poner('Crítico alto', '7,5')
    enviar()
    await waitFor(() =>
      expect(api.crearLimiteCritico).toHaveBeenCalledWith({
        parametro_id: 1,
        sexo: null,
        edad_min_meses: null,
        edad_max_meses: null,
        critico_bajo: null,
        critico_alto: 7.5,
      }),
    )
  })

  it.each([
    ['', '', 'Indique al menos un límite crítico, bajo o alto.'],
    ['10', '5', 'El límite bajo debe ser menor que el alto.'],
    ['abc', '5', 'Escriba un número.'],
  ])('con bajo «%s» y alto «%s» avisa junto al campo y no guarda', async (bajo, alto, mensaje) => {
    await abrirNuevo()
    poner('Crítico bajo', bajo)
    poner('Crítico alto', alto)
    enviar()
    expect(screen.getByText(mensaje)).toBeInTheDocument()
    expect(screen.getByLabelText('Crítico bajo')).toHaveFocus()
    expect(api.crearLimiteCritico).not.toHaveBeenCalled()
  })

  it('desactivar ofrece «Deshacer», que recupera un límite igual', async () => {
    render(<LimitesCriticosPage />)
    fireEvent.click(await screen.findByRole('button', { name: 'Desactivar límite de Glucosa' }))
    await waitFor(() => expect(avisos.notificarConDeshacer).toHaveBeenCalled())
    expect(api.desactivarLimiteCritico).toHaveBeenCalledExactlyOnceWith(5)
    const deshacer = avisos.notificarConDeshacer.mock.calls[0]![1] as () => void
    deshacer()
    await waitFor(() => expect(api.crearLimiteCritico).toHaveBeenCalledTimes(1))
    expect({ id: 5, ...api.crearLimiteCritico.mock.calls[0]![0] }).toEqual(LIMITE)
    expect(api.crearLimiteCritico.mock.calls[0]![0]).not.toHaveProperty('id')
  })
})
