import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ImpresionOrden } from './api'
import { EnviarWhatsApp } from './EnviarWhatsApp'

const api = vi.hoisted(() => ({
  datosImpresion: vi.fn(),
  crearEnlaceResultado: vi.fn(),
}))

vi.mock('./api', () => ({ datosImpresion: api.datosImpresion }))
vi.mock('@/features/resultados-paciente/api', () => ({
  crearEnlaceResultado: api.crearEnlaceResultado,
  urlEnlaceResultado: (token: string) => `https://app.test/#/r/${token}`,
}))

const ORDEN = {
  codigo: 'ORD-000001',
  paciente: { nombre: 'Ana Pérez', identificacion: '1710034065' },
  turnos: [{ codigo: 'LAB-003', area: 'LAB', nombreArea: 'Laboratorio' }],
} as unknown as ImpresionOrden

const boton = (nombre: string) => screen.getByRole('button', { name: nombre })
const TURNO = 'Enviar turno por WhatsApp'
const RESULTADOS = 'Enviar resultados por WhatsApp'

let ventana: { opener: unknown; location: { href: string }; close: ReturnType<typeof vi.fn> }

beforeEach(() => {
  vi.clearAllMocks()
  api.datosImpresion.mockResolvedValue(ORDEN)
  api.crearEnlaceResultado.mockResolvedValue({ token: 'tok123' })
  ventana = { opener: 'x', location: { href: '' }, close: vi.fn() }
  vi.stubGlobal(
    'open',
    vi.fn(() => ventana),
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('EnviarWhatsApp', () => {
  it('deshabilita los botones y avisa si el celular no es válido', () => {
    render(<EnviarWhatsApp ordenId={7} telefono="022345678" conResultados />)
    expect(boton(TURNO)).toBeDisabled()
    expect(boton(RESULTADOS)).toBeDisabled()
    expect(screen.getByText(/no es válido para WhatsApp/)).toBeInTheDocument()
  })

  it('oculta el botón de resultados si la orden no tiene resultados', () => {
    render(<EnviarWhatsApp ordenId={7} telefono="0991234567" conResultados={false} />)
    expect(boton(TURNO)).toBeEnabled()
    expect(screen.queryByRole('button', { name: RESULTADOS })).not.toBeInTheDocument()
  })

  it('abre wa.me/593… con el mensaje del turno', async () => {
    render(<EnviarWhatsApp ordenId={7} telefono="0991234567" conResultados={false} />)
    fireEvent.click(boton(TURNO))
    await waitFor(() => expect(ventana.location.href).toContain('https://wa.me/593991234567?text='))
    expect(decodeURIComponent(ventana.location.href)).toContain('Laboratorio: turno LAB-003')
    expect(ventana.opener).toBeNull()
    expect(api.crearEnlaceResultado).not.toHaveBeenCalled()
  })

  it('crea el enlace y lo incluye en el mensaje de resultados', async () => {
    render(<EnviarWhatsApp ordenId={7} telefono="0991234567" conResultados />)
    fireEvent.click(boton(RESULTADOS))
    await waitFor(() => expect(ventana.location.href).toContain('https://wa.me/593991234567'))
    expect(api.crearEnlaceResultado).toHaveBeenCalledWith(7)
    expect(decodeURIComponent(ventana.location.href)).toContain('https://app.test/#/r/tok123')
  })

  it('cierra la ventana y muestra la alerta si falla el enlace', async () => {
    api.crearEnlaceResultado.mockRejectedValue(new Error('boom'))
    render(<EnviarWhatsApp ordenId={7} telefono="0991234567" conResultados />)
    fireEvent.click(boton(RESULTADOS))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(ventana.close).toHaveBeenCalled()
    expect(ventana.location.href).toBe('')
  })
})
