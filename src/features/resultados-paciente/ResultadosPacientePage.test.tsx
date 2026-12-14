import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { ResultadosPacientePage } from './ResultadosPacientePage'

const api = vi.hoisted(() => ({
  consultarEnlace: vi.fn(),
  abrirEnlace: vi.fn(),
  descargarResultado: vi.fn(),
}))
vi.mock('./api', async (original) => ({ ...(await original<typeof import('./api')>()), ...api }))

const TOKEN = 'f'.repeat(64)

const ORDEN = {
  estado: 'OK',
  paciente: 'Ana Ficticia',
  orden: 'ORD-000123',
  fecha: '2026-12-10',
  expira_at: '2026-12-17T15:00:00Z',
  estudios: [
    { id: 1, servicio: 'Glucosa', area: 'Laboratorio', listo: true, informe: true, archivos: [] },
    {
      id: 2,
      servicio: 'Ecografía abdominal',
      area: 'Ecografía',
      listo: true,
      informe: false,
      archivos: [{ id: 9, nombre: 'eco.pdf', tipo_mime: 'application/pdf', tamano_bytes: 1000 }],
    },
    { id: 3, servicio: 'Rx tórax', area: 'Rayos X', listo: false, informe: false, archivos: [] },
  ],
}

function montar(token = TOKEN) {
  render(
    <MemoryRouter initialEntries={[`/r/${token}`]}>
      <Routes>
        <Route path="/r/:token" element={<ResultadosPacientePage />} />
      </Routes>
    </MemoryRouter>,
  )
}

async function ingresarFecha(fecha = '1990-01-01') {
  fireEvent.change(await screen.findByLabelText('Fecha de nacimiento'), {
    target: { value: fecha },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Ver mis resultados' }))
}

beforeEach(() => {
  vi.clearAllMocks()
  api.consultarEnlace.mockResolvedValue({ estado: 'OK' })
})

describe('ResultadosPacientePage', () => {
  it('un enlace vencido muestra «Enlace vencido, acérquese al centro» sin pedir la fecha', async () => {
    api.consultarEnlace.mockResolvedValue({ estado: 'VENCIDO' })
    montar()
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Enlace vencido, acérquese al centro.',
    )
    expect(screen.queryByLabelText('Fecha de nacimiento')).toBeNull()
    expect(api.consultarEnlace).toHaveBeenCalledWith(TOKEN)
  })

  it('un token mal formado no llama al servidor', async () => {
    montar('no-es-un-token')
    expect(await screen.findByRole('alert')).toHaveTextContent('El enlace no es válido')
    expect(api.consultarEnlace).not.toHaveBeenCalled()
  })

  it('con la fecha correcta lista los estudios: informe, archivos y los que siguen en proceso', async () => {
    api.abrirEnlace.mockResolvedValue(ORDEN)
    montar()
    await ingresarFecha()
    expect(await screen.findByText('Ana Ficticia')).toBeInTheDocument()
    expect(api.abrirEnlace).toHaveBeenCalledWith(TOKEN, '1990-01-01')
    expect(screen.getByRole('button', { name: 'Ver informe' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Descargar eco.pdf' })).toBeInTheDocument()
    expect(screen.getByText('Todavía en proceso.')).toBeInTheDocument()
  })

  it('una fecha incorrecta avisa cuántos intentos quedan y deja reintentar', async () => {
    api.abrirEnlace.mockResolvedValue({ estado: 'FECHA_INCORRECTA', intentos_restantes: 4 })
    montar()
    await ingresarFecha('1991-01-01')
    expect(await screen.findByRole('alert')).toHaveTextContent('Le quedan 4 intentos')
    expect(screen.getByLabelText('Fecha de nacimiento')).toBeInTheDocument()
  })

  it('al quinto intento el enlace queda bloqueado temporalmente', async () => {
    api.abrirEnlace.mockResolvedValue({
      estado: 'BLOQUEADO',
      bloqueado_hasta: '2026-12-14T15:15:00Z',
    })
    montar()
    await ingresarFecha('1991-01-01')
    expect(await screen.findByRole('alert')).toHaveTextContent('bloqueado temporalmente')
    expect(screen.queryByLabelText('Fecha de nacimiento')).toBeNull()
  })

  it('«Ver informe» muestra el informe de laboratorio para imprimir', async () => {
    api.abrirEnlace.mockResolvedValue(ORDEN)
    api.descargarResultado.mockResolvedValue({
      estado: 'OK',
      tipo: 'INFORME',
      informe: {
        estudio_id: 1,
        version: 1,
        motivo_correccion: null,
        validado_at: '2026-12-10T15:00:00Z',
        validado_nombre: 'Técnica Ficticia',
        validado_registro: 'REG-1',
        servicio: 'Glucosa',
        orden: 'ORD-000123',
        paciente: {
          nombre: 'Ficticia Ana',
          identificacion: '0000000000',
          sexo: 'Femenino',
          edad: '36 años',
        },
        parametros: [
          {
            codigo: 'GLU',
            nombre: 'Glucosa',
            tipo: 'NUMERICO',
            unidad: 'mg/dL',
            rango_minimo: 70,
            rango_maximo: 100,
            rango_texto: null,
            valor: '130',
            fuera_rango: true,
            bandera: 'ALTO',
          },
        ],
      },
    })
    montar()
    await ingresarFecha()
    fireEvent.click(await screen.findByRole('button', { name: 'Ver informe' }))
    expect(await screen.findByText('Informe de laboratorio')).toBeInTheDocument()
    expect(screen.getByText(/130/)).toHaveTextContent('130 * Alto')
    expect(api.descargarResultado).toHaveBeenCalledWith(TOKEN, '1990-01-01', 1)
    expect(screen.getByRole('button', { name: 'Imprimir o guardar PDF' })).toBeInTheDocument()
  })

  it('descargar un archivo navega a la URL firmada', async () => {
    api.abrirEnlace.mockResolvedValue(ORDEN)
    api.descargarResultado.mockResolvedValue({
      estado: 'OK',
      tipo: 'ARCHIVO',
      url: 'http://localhost:54321/storage/v1/object/sign/estudios/2/x.pdf?token=t&download=eco.pdf',
      nombre: 'eco.pdf',
      tipo_mime: 'application/pdf',
    })
    const assign = vi.fn()
    const original = window.location
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...original, assign },
    })
    try {
      montar()
      await ingresarFecha()
      fireEvent.click(await screen.findByRole('button', { name: 'Descargar eco.pdf' }))
      await waitFor(() => expect(assign).toHaveBeenCalled())
      expect(api.descargarResultado).toHaveBeenCalledWith(TOKEN, '1990-01-01', 2, 9)
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: original })
    }
  })
})
