import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { AuthContext, type EstadoAuth } from '@/features/auth/auth-context'
import type { Perfil } from '@/features/auth/permisos'
import { InformeImagenPage } from './InformeImagenPage'
import type { InformeDeEstudio, InformeImagen, PlantillaInforme } from './api'

const api = vi.hoisted(() => ({
  obtenerInforme: vi.fn(),
  guardarInforme: vi.fn(),
  iniciarCorreccionInforme: vi.fn(),
  firmarCorreccionInforme: vi.fn(),
  descartarCorreccionInforme: vi.fn(),
  listarPlantillas: vi.fn(),
}))
vi.mock('./api', () => api)
const cab = vi.hoisted(() => ({ cabeceraEstudio: vi.fn() }))
vi.mock('@/features/estudios/resultadosApi', () => cab)
const estados = vi.hoisted(() => ({ cambiarEstado: vi.fn(), validarEstudio: vi.fn() }))
vi.mock('@/features/estudios/api', () => estados)

const plantilla: PlantillaInforme = {
  id: 7,
  area: 'ECO',
  servicio_id: null,
  nombre: 'Abdomen completo',
  titulo: 'Ecografía abdominal completa',
  secciones: [{ titulo: 'Hígado', texto: 'Normal, de ___ mm.' }],
  conclusion: 'Sin alteraciones.',
  activo: true,
}

function informe(o: Partial<InformeImagen> = {}): InformeImagen {
  return {
    id: 1,
    version: 1,
    estado: 'BORRADOR',
    plantilla_id: 7,
    plantilla_nombre: 'Abdomen completo',
    titulo: 'Ecografía abdominal completa',
    secciones: [{ titulo: 'Hígado', texto: 'Esteatosis.' }],
    conclusion: 'Hígado graso.',
    motivo_correccion: null,
    validado_at: null,
    validado_nombre: null,
    validado_registro: null,
    ...o,
  }
}

function datos(o: Partial<InformeDeEstudio>): InformeDeEstudio {
  return { estudio_id: 1, estado: 'EN_PROCESO', informe: null, borrador: null, versiones: [], ...o }
}

const firmado = informe({
  estado: 'FIRMADO',
  validado_at: '2026-12-21T15:00:00Z',
  validado_nombre: 'Esteban Demo',
  validado_registro: 'REG-1',
})

function montar(rol: Perfil['rol'] = 'tecnico') {
  const auth: EstadoAuth = {
    cargando: false,
    perfil: {
      id: 'u',
      nombre: 'T',
      rol,
      area: 'ECO',
      registro_profesional: 'R',
      activo: true,
    } as Perfil,
    iniciarSesion: vi.fn(),
    cerrarSesion: vi.fn(),
  }
  render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter initialEntries={['/informe/1']}>
        <Routes>
          <Route path="informe/:estudioId" element={<InformeImagenPage />} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  )
}

const boton = (n: string | RegExp) => screen.queryByRole('button', { name: n })

beforeEach(() => {
  vi.clearAllMocks()
  cab.cabeceraEstudio.mockResolvedValue({
    id: 1,
    estado: 'EN_PROCESO',
    area: 'ECO',
    servicio: 'Eco abdominal',
    ordenCodigo: 'OR-1',
    paciente: {
      nombre: 'Ficticia Ana',
      identificacion: '0900000000',
      sexo: 'Femenino',
      edad: '40 años',
    },
  })
  api.listarPlantillas.mockResolvedValue([plantilla])
  api.guardarInforme.mockResolvedValue(undefined)
})

describe('InformeImagenPage', () => {
  it('sin informe: elige la plantilla, rellena y guarda el borrador', async () => {
    api.obtenerInforme.mockResolvedValue(datos({}))
    montar()
    fireEvent.change(await screen.findByLabelText('Plantilla del informe'), {
      target: { value: '7' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Redactar informe' }))
    const seccion = await screen.findByLabelText('Hígado')
    expect(seccion).toHaveValue('Normal, de ___ mm.')
    fireEvent.change(seccion, { target: { value: 'Normal, de 120 mm.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar borrador' }))
    await waitFor(() =>
      expect(api.guardarInforme).toHaveBeenCalledWith(1, {
        plantillaId: 7,
        titulo: 'Ecografía abdominal completa',
        secciones: [{ titulo: 'Hígado', texto: 'Normal, de 120 mm.' }],
        conclusion: 'Sin alteraciones.',
      }),
    )
  })

  it('sin plantilla: abre un informe en blanco', async () => {
    api.obtenerInforme.mockResolvedValue(datos({}))
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Redactar informe' }))
    expect(await screen.findByLabelText('Hallazgos')).toHaveValue('')
  })

  it('enviar a validar exige la conclusión y guarda antes de cambiar el estado', async () => {
    api.obtenerInforme.mockResolvedValue(datos({ borrador: informe({ conclusion: '' }) }))
    montar()
    const enviar = await screen.findByRole('button', { name: 'Guardar y enviar a validar' })
    expect(enviar).toBeDisabled()
    fireEvent.change(screen.getByLabelText(/Conclusión/), { target: { value: 'Normal.' } })
    expect(enviar).toBeEnabled()
    fireEvent.click(enviar)
    await waitFor(() => expect(estados.cambiarEstado).toHaveBeenCalledWith(1, 'POR_VALIDAR'))
    expect(api.guardarInforme).toHaveBeenCalled()
  })

  it('por validar: el técnico valida y firma, y no puede editar', async () => {
    api.obtenerInforme.mockResolvedValue(datos({ estado: 'POR_VALIDAR', borrador: informe() }))
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Validar y firmar' }))
    await waitFor(() => expect(estados.validarEstudio).toHaveBeenCalledWith(1))
    expect(screen.queryByLabelText('Hígado')).toBeNull()
    expect(boton('Guardar borrador')).toBeNull()
  })

  it('firmado: el técnico imprime y puede corregir con motivo', async () => {
    api.obtenerInforme.mockResolvedValue(
      datos({ estado: 'COMPLETADO', informe: firmado, versiones: [] }),
    )
    montar()
    expect(await screen.findByText(/Firmado por Esteban Demo/)).toBeTruthy()
    expect(boton('Imprimir informe')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Corregir informe' }))
    const abrir = screen.getByRole('button', { name: 'Abrir corrección' })
    expect(abrir).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Motivo de la corrección'), {
      target: { value: 'Error de lateralidad' },
    })
    fireEvent.click(abrir)
    await waitFor(() =>
      expect(api.iniciarCorreccionInforme).toHaveBeenCalledWith(1, 'Error de lateralidad'),
    )
  })

  it('corrección en borrador: guarda y firma, o descarta', async () => {
    api.obtenerInforme.mockResolvedValue(
      datos({
        estado: 'COMPLETADO',
        informe: firmado,
        borrador: informe({ version: 2, motivo_correccion: 'Error de lateralidad' }),
      }),
    )
    montar()
    expect(await screen.findByText(/Corrección en borrador \(versión 2\)/)).toBeTruthy()
    expect(screen.getByText(/Error de lateralidad/)).toBeTruthy()
    expect(boton('Imprimir informe')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Guardar y firmar corrección' }))
    await waitFor(() => expect(api.firmarCorreccionInforme).toHaveBeenCalledWith(1))
    fireEvent.click(screen.getByRole('button', { name: 'Descartar corrección' }))
    fireEvent.click(screen.getByRole('button', { name: 'Sí, descartar corrección' }))
    await waitFor(() => expect(api.descartarCorreccionInforme).toHaveBeenCalledWith(1))
  })

  it('con versiones: la anterior sigue visible y no se imprime', async () => {
    const v1 = informe({ ...firmado, conclusion: 'Versión vieja.' })
    const v2 = {
      ...firmado,
      version: 2,
      motivo_correccion: 'Corrección',
      conclusion: 'Versión nueva.',
    }
    api.obtenerInforme.mockImplementation((_id: number, version?: number) =>
      Promise.resolve(
        datos({
          estado: 'COMPLETADO',
          informe: version === 1 ? v1 : v2,
          versiones: [
            {
              version: 2,
              motivo_correccion: 'Corrección',
              validado_at: '2026-12-21T16:00:00Z',
              validado_nombre: 'Esteban Demo',
              validado_registro: 'REG-1',
            },
            {
              version: 1,
              motivo_correccion: null,
              validado_at: '2026-12-21T15:00:00Z',
              validado_nombre: 'Esteban Demo',
              validado_registro: 'REG-1',
            },
          ],
        }),
      ),
    )
    montar()
    expect((await screen.findAllByText('Versión nueva.')).length).toBeGreaterThan(0)
    const lista = within(screen.getByRole('region', { name: 'Versiones del informe' }))
    fireEvent.click(lista.getByRole('button', { name: 'Ver esta versión' }))
    expect(await screen.findByText('Versión vieja.')).toBeTruthy()
    expect(screen.getByText(/versión 1, que fue reemplazada/)).toBeTruthy()
    expect(boton('Imprimir informe')).toBeNull()
  })

  it('Recepción lee el informe firmado y lo imprime, sin botones de edición', async () => {
    api.obtenerInforme.mockResolvedValue(datos({ estado: 'COMPLETADO', informe: firmado }))
    montar('recepcion')
    expect((await screen.findAllByText('Hígado graso.')).length).toBeGreaterThan(0)
    expect(api.listarPlantillas).not.toHaveBeenCalled()
    expect(boton('Imprimir informe')).toBeTruthy()
    expect(boton('Corregir informe')).toBeNull()
    expect(boton('Marcar entregado')).toBeTruthy()
  })

  it('un estudio completado solo con archivos lo dice', async () => {
    api.obtenerInforme.mockResolvedValue(datos({ estado: 'COMPLETADO' }))
    montar('recepcion')
    expect(await screen.findByText(/se completó con archivos/)).toBeTruthy()
    expect(boton('Imprimir informe')).toBeNull()
  })

  it('muestra el error del servidor y conserva lo escrito', async () => {
    api.obtenerInforme.mockResolvedValue(datos({ borrador: informe() }))
    api.guardarInforme.mockRejectedValue(new Error('Fallo de prueba'))
    montar()
    const campo = await screen.findByLabelText('Hígado')
    fireEvent.change(campo, { target: { value: 'Texto nuevo' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar borrador' }))
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.getByLabelText('Hígado')).toHaveValue('Texto nuevo')
  })
})
