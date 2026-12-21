import { render, screen } from '@testing-library/react'
import { AvisoRespaldo } from './AvisoRespaldo'
import type { ResumenRespaldo, RespaldoTipo } from './respaldo'

const api = vi.hoisted(() => ({ cargarEstadoRespaldo: vi.fn() }))
vi.mock('./respaldo', async (orig) => ({
  ...(await orig<typeof import('./respaldo')>()),
  cargarEstadoRespaldo: api.cargarEstadoRespaldo,
}))

const tipo = (o: Partial<RespaldoTipo> = {}): RespaldoTipo => ({
  estado: 'OK',
  ultimo_ok: '2026-12-20T07:00:00Z',
  ultima_corrida: '2026-12-20T07:00:00Z',
  ultimo_resultado: 'OK',
  tamano_bytes: 1000,
  detalle: null,
  ...o,
})
const local = (
  estado: 'OK' | 'ATRASADO' | 'FALLO',
  diario = tipo(),
  semanal = tipo(),
): ResumenRespaldo => ({ aplica: true, estado, diario, semanal })

describe('AvisoRespaldo', () => {
  beforeEach(() => vi.clearAllMocks())

  it('rojo si el último respaldo falló, con el detalle y el enlace a la guía', async () => {
    api.cargarEstadoRespaldo.mockResolvedValue(
      local('FALLO', tipo({ estado: 'FALLO', ultimo_resultado: 'FALLO', detalle: 'disco lleno' })),
    )
    render(<AvisoRespaldo />)
    const aviso = await screen.findByRole('alert')
    expect(aviso).toHaveAttribute('data-estado', 'FALLO')
    expect(aviso).toHaveTextContent('El respaldo falló')
    expect(aviso).toHaveTextContent('El último respaldo diario falló (disco lleno).')
    expect(screen.getByRole('link', { name: /guía de respaldos/i })).toHaveAttribute(
      'href',
      expect.stringMatching(/guia\/respaldos\.html$/),
    )
  })

  it('ámbar si falta un respaldo reciente (semanal sin corridas)', async () => {
    api.cargarEstadoRespaldo.mockResolvedValue(
      local(
        'ATRASADO',
        tipo(),
        tipo({ estado: 'ATRASADO', ultimo_ok: null, ultima_corrida: null }),
      ),
    )
    render(<AvisoRespaldo />)
    const aviso = await screen.findByRole('status')
    expect(aviso).toHaveAttribute('data-estado', 'ATRASADO')
    expect(aviso).toHaveTextContent('Falta un respaldo reciente')
    expect(aviso).toHaveTextContent('Todavía no hay ningún respaldo semanal correcto.')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('ámbar: menciona la ventana de 26 horas del diario', async () => {
    api.cargarEstadoRespaldo.mockResolvedValue(local('ATRASADO', tipo({ estado: 'ATRASADO' })))
    render(<AvisoRespaldo />)
    expect(await screen.findByRole('status')).toHaveTextContent('últimas 26 horas')
  })

  it('en la demo en la nube dice «No aplica»', async () => {
    api.cargarEstadoRespaldo.mockResolvedValue({ aplica: false, estado: 'NO_APLICA' })
    render(<AvisoRespaldo />)
    expect(await screen.findByTestId('respaldo-no-aplica')).toHaveTextContent('No aplica')
    expect(screen.queryByTestId('aviso-respaldo')).toBeNull()
  })

  it('si todo está al día no muestra nada', async () => {
    api.cargarEstadoRespaldo.mockResolvedValue(local('OK'))
    const { container } = render(<AvisoRespaldo />)
    await vi.waitFor(() => expect(api.cargarEstadoRespaldo).toHaveBeenCalled())
    expect(container).toBeEmptyDOMElement()
  })

  it('si no se puede consultar no muestra nada ni rompe', async () => {
    api.cargarEstadoRespaldo.mockRejectedValue(new Error('42501'))
    const { container } = render(<AvisoRespaldo />)
    await vi.waitFor(() => expect(api.cargarEstadoRespaldo).toHaveBeenCalled())
    expect(container).toBeEmptyDOMElement()
  })
})
