import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { AuthContext, type EstadoAuth } from '@/features/auth/auth-context'
import type { Perfil, Rol } from '@/features/auth/permisos'
import { CajaPage } from './CajaPage'
import type { CajaActual, Cierre, Cuadre, SesionCaja } from './api'

const api = vi.hoisted(() => ({
  cajaActual: vi.fn(),
  abrirCaja: vi.fn(),
  cuadreCaja: vi.fn(),
  cerrarCaja: vi.fn(),
  reabrirCaja: vi.fn(),
  cierreVigente: vi.fn(),
  listarSesiones: vi.fn(),
}))

vi.mock('./api', () => api)

const CAJA: CajaActual = {
  sesion_id: 7,
  jornada: '2026-12-04',
  fondo_inicial: '50.00',
  estado: 'ABIERTA',
  abierta_at: '2026-12-04T13:00:00Z',
  puede_cobrar: true,
}

const CUADRE: Cuadre = {
  sesion_id: 7,
  cajero: 'Cajero Ficticio',
  jornada: '2026-12-04',
  estado: 'ABIERTA',
  abierta_at: '2026-12-04T13:00:00Z',
  cerrada_at: null,
  fondo_inicial: '50.00',
  pagos_efectivo: '120.00',
  pagos_transferencia: '0.00',
  devoluciones_efectivo: '20.00',
  devoluciones_transferencia: '0.00',
  egresos_efectivo: '0.00',
  ingresos_efectivo: '0.00',
  efectivo_esperado: '150.00',
  cantidad_pagos: 2,
  cantidad_devoluciones: 1,
}

const CIERRE: Cierre = {
  cierre_id: 3,
  numero: 1,
  fondo_inicial: '50.00',
  pagos_efectivo: '120.00',
  pagos_transferencia: '0.00',
  devoluciones_efectivo: '20.00',
  devoluciones_transferencia: '0.00',
  egresos_efectivo: '0.00',
  ingresos_efectivo: '0.00',
  efectivo_esperado: '150.00',
  efectivo_contado: '148.00',
  diferencia: '-2.00',
  observacion: null,
  cerrado_at: '2026-12-04T22:00:00Z',
  conteo: [],
}

function sesion(s: Partial<SesionCaja>): SesionCaja {
  return {
    id: 1,
    jornada: '2026-12-03',
    estado: 'CERRADA',
    cajero: 'Cajero Ficticio',
    fondo_inicial: '50.00',
    abierta_at: '2026-12-03T13:00:00Z',
    cerrada_at: '2026-12-03T22:00:00Z',
    ...s,
  }
}

function montar(rol: Rol = 'recepcion', ruta = '/caja') {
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
      <MemoryRouter initialEntries={[ruta]}>
        <CajaPage />
      </MemoryRouter>
    </AuthContext.Provider>,
  )
}

function escribir(etiqueta: string, valor: string) {
  fireEvent.change(screen.getByLabelText(etiqueta), { target: { value: valor } })
}

async function montarArqueo() {
  montar()
  await screen.findByRole('form', { name: 'Arqueo de caja' })
}

beforeEach(() => {
  vi.resetAllMocks()
  api.cajaActual.mockResolvedValue(CAJA)
  api.cuadreCaja.mockResolvedValue(CUADRE)
  api.cierreVigente.mockResolvedValue(CIERRE)
  api.listarSesiones.mockResolvedValue([])
})

describe('CajaPage — arqueo', () => {
  it.each([
    {
      caso: 'faltante',
      billetes100: '1',
      billetes1: '48',
      contado: '$148,00',
      estado: 'Faltante de $2,00',
    },
    {
      caso: 'sobrante',
      billetes100: '1',
      billetes1: '53',
      contado: '$153,00',
      estado: 'Sobrante de $3,00',
    },
    {
      caso: 'cuadra',
      billetes100: '1',
      billetes1: '50',
      contado: '$150,00',
      estado: 'La caja cuadra',
    },
  ])(
    'al escribir cantidades actualiza el total contado y el estado ($caso)',
    async ({ billetes100, billetes1, contado, estado }) => {
      await montarArqueo()

      escribir('Billete de $100', billetes100)
      escribir('Billete de $1', billetes1)

      const resumen = within(screen.getByRole('region', { name: 'Resumen del cuadre' }))
      expect(resumen.getByText('Efectivo contado').nextElementSibling).toHaveTextContent(contado)
      expect(resumen.getByRole('status')).toHaveTextContent(estado)
    },
  )

  it('con una cantidad inválida deshabilita «Cerrar caja»', async () => {
    await montarArqueo()

    escribir('Billete de $20', '1.5')

    expect(screen.getByRole('button', { name: 'Cerrar caja' })).toBeDisabled()
  })

  it('Enter recorre las denominaciones, Mayús+Enter vuelve y al final no cierra la caja', async () => {
    await montarArqueo()
    const cantidades = screen.getAllByRole('textbox').slice(0, 13)
    cantidades[0]!.focus()
    for (const siguiente of cantidades.slice(1)) {
      fireEvent.keyDown(document.activeElement!, { key: 'Enter' })
      expect(siguiente).toHaveFocus()
    }
    fireEvent.keyDown(document.activeElement!, { key: 'Enter' })
    expect(screen.getByLabelText('Observación (opcional)')).toHaveFocus()
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(api.cerrarCaja).not.toHaveBeenCalled()
    cantidades[1]!.focus()
    fireEvent.keyDown(cantidades[1]!, { key: 'Enter', shiftKey: true })
    expect(cantidades[0]).toHaveFocus()
  })

  it('vuelve a pedir el cuadre antes de confirmar y muestra el nuevo', async () => {
    await montarArqueo()
    escribir('Billete de $50', '3')
    api.cuadreCaja.mockResolvedValue({ ...CUADRE, efectivo_esperado: '160.00' })
    api.cerrarCaja.mockResolvedValue(undefined)
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar caja' }))
    const dialogo = await screen.findByRole('alertdialog', {
      name: '¿Cerrar la caja de Cajero Ficticio?',
    })
    expect(api.cuadreCaja).toHaveBeenCalledTimes(2)
    expect(dialogo).toHaveTextContent('se esperaban $160,00: faltante de $10,00')
    expect(api.cerrarCaja).not.toHaveBeenCalled()
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Sí, cerrar caja' }))
    await waitFor(() => expect(api.cerrarCaja).toHaveBeenCalledTimes(1))
  })
})

describe('CajaPage — caja cerrada', () => {
  beforeEach(() => {
    api.cajaActual.mockResolvedValue({ ...CAJA, estado: 'CERRADA', puede_cobrar: false })
    api.cuadreCaja.mockResolvedValue({ ...CUADRE, estado: 'CERRADA' })
  })

  it('muestra el reporte sin inputs de cantidad ni botón «Cerrar caja»', async () => {
    montar()

    expect(
      await screen.findByRole('region', { name: 'Reporte de cierre de caja' }),
    ).toHaveTextContent('FALTANTE $2,00')
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cerrar caja' })).not.toBeInTheDocument()
  })
})

describe('CajaPage — apertura', () => {
  beforeEach(() => {
    api.cajaActual.mockResolvedValue(null)
  })

  it('sin caja de hoy muestra el formulario de apertura', async () => {
    montar()

    expect(await screen.findByRole('form', { name: 'Abrir caja' })).toBeInTheDocument()
  })

  it('rechaza un fondo inicial negativo sin llamar a la API', async () => {
    montar()
    await screen.findByRole('form', { name: 'Abrir caja' })

    escribir('Fondo inicial (USD)', '-5')
    fireEvent.click(screen.getByRole('button', { name: 'Abrir caja' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Escriba un monto de 0 o más')
    expect(api.abrirCaja).not.toHaveBeenCalled()
  })
})

describe('CajaPage — sesiones', () => {
  async function abrirReapertura() {
    api.cajaActual.mockResolvedValue(null)
    api.listarSesiones.mockResolvedValue([sesion({ id: 12 })])
    montar('admin')
    fireEvent.click(await screen.findByRole('button', { name: 'Reabrir' }))
    return within(screen.getByRole('alertdialog', { name: '¿Reabrir la caja?' }))
  }

  it.each(['', '   '])('el admin no puede reabrir con el motivo %j', async (motivo) => {
    const dialogo = await abrirReapertura()

    escribir('Motivo de la reapertura', motivo)
    const boton = dialogo.getByRole('button', { name: 'Sí, reabrir caja' })
    fireEvent.click(boton)

    expect(boton).toBeDisabled()
    expect(api.reabrirCaja).not.toHaveBeenCalled()
  })

  it('el admin con motivo llama a reabrirCaja con la sesión y el motivo', async () => {
    const dialogo = await abrirReapertura()

    escribir('Motivo de la reapertura', 'Cobro mal registrado')
    fireEvent.click(dialogo.getByRole('button', { name: 'Sí, reabrir caja' }))

    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(api.reabrirCaja).toHaveBeenCalledWith(12, 'Cobro mal registrado')
  })

  it('Recepción no ve las sesiones cerradas en la lista', async () => {
    api.cajaActual.mockResolvedValue(null)
    api.listarSesiones.mockResolvedValue([
      sesion({ id: 1, jornada: '2026-12-01', estado: 'CERRADA' }),
      sesion({ id: 2, jornada: '2026-12-02', estado: 'ABIERTA', cerrada_at: null }),
    ])
    montar('recepcion')

    const lista = within(
      await screen.findByRole('region', { name: 'Cajas de otros días sin cerrar' }),
    )
    expect(lista.getByText('02/12/2026')).toBeInTheDocument()
    expect(lista.queryByText('01/12/2026')).not.toBeInTheDocument()
  })
})

describe('CajaPage — enlace desde «Cajas abiertas» de Inicio', () => {
  it('muestra primero solo las sesiones sin cerrar; «Limpiar» vuelve a mostrar todas', async () => {
    api.cajaActual.mockResolvedValue(null)
    api.listarSesiones.mockResolvedValue([
      sesion({ id: 1 }),
      sesion({ id: 2, estado: 'ABIERTA', cajero: 'Cajero Abierto' }),
    ])
    montar('admin', '/caja?sesiones=abiertas')
    expect(await screen.findByText('1 sesión')).toBeInTheDocument()
    expect(screen.queryByText('Cajero Ficticio')).toBeNull()
    const lista = screen.getByRole('region', { name: 'Sesiones de caja' })
    const abrir = screen.getByRole('form', { name: 'Abrir caja' })
    expect(lista.compareDocumentPosition(abrir) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Limpiar filtros' }))
    expect(screen.getByText('2 sesiones')).toBeInTheDocument()
  })
})
