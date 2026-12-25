import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { AuthContext, type EstadoAuth } from '@/features/auth/auth-context'
import type { Perfil } from '@/features/auth/permisos'
import { ResultadosLabPage } from './ResultadosLabPage'
import type { ResultadosEstudio } from './resultados'

const api = vi.hoisted(() => ({
  obtenerResultados: vi.fn(),
  obtenerPrevios: vi.fn(),
  cabeceraEstudio: vi.fn(),
  guardarResultados: vi.fn(),
  iniciarCorreccion: vi.fn(),
  firmarCorreccion: vi.fn(),
  descartarCorreccion: vi.fn(),
}))
vi.mock('./resultadosApi', () => api)
const estados = vi.hoisted(() => ({ cambiarEstado: vi.fn(), validarEstudio: vi.fn() }))
vi.mock('./api', () => estados)

const param = (codigo: string, valor: string | null) => ({
  codigo,
  nombre: codigo,
  tipo: 'NUMERICO',
  decimales: 1,
  opciones: null,
  obligatorio: true,
  unidad: 'u',
  rango_minimo: 1,
  rango_maximo: 10,
  rango_texto: null,
  valor,
  fuera_rango: null,
  bandera: null,
  origen: null,
  equipo: null,
})

function datos(o: Partial<ResultadosEstudio>): ResultadosEstudio {
  return {
    estudio_id: 1,
    estado: 'EN_PROCESO',
    version: 1,
    version_vigente: null,
    version_borrador: null,
    motivo_correccion: null,
    validado_at: null,
    validado_nombre: null,
    validado_registro: null,
    versiones: [],
    parametros: [param('HGB', null)] as never,
    ...o,
  }
}

function montar(rol: Perfil['rol'] = 'tecnico') {
  const auth: EstadoAuth = {
    cargando: false,
    perfil: {
      id: 'u',
      nombre: 'T',
      rol,
      area: 'LAB',
      registro_profesional: 'R',
      activo: true,
    } as Perfil,
    iniciarSesion: vi.fn(),
    cerrarSesion: vi.fn(),
  }
  render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter initialEntries={['/laboratorio/1']}>
        <Routes>
          <Route path="recepcion" element={<p>Pantalla de Recepción</p>} />
          <Route path="laboratorio/:estudioId" element={<ResultadosLabPage />} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  api.obtenerPrevios.mockResolvedValue({})
  api.cabeceraEstudio.mockResolvedValue({
    id: 1,
    estado: 'EN_PROCESO',
    area: 'LAB',
    servicio: 'Hematología',
    ordenCodigo: 'ORD-1',
    paciente: { nombre: 'Ficticio', identificacion: '0', sexo: 'Femenino', edad: '30 años' },
  })
})

describe('ResultadosLabPage', () => {
  it('muestra el resultado anterior con fecha y flecha, y nada si no hay', async () => {
    api.obtenerResultados.mockResolvedValue(
      datos({ parametros: [param('HGB', '5'), param('GLU', '7')] as never }),
    )
    api.obtenerPrevios.mockResolvedValue({
      HGB: [
        {
          estudio_id: 9,
          validado_at: '2026-12-01T15:00:00Z',
          valor: '8',
          valor_numerico: 8,
          fuera_rango: null,
          bandera: null,
        },
      ],
    })
    montar()
    const previo = await screen.findByText(/8/, { selector: '[data-previo]' })
    expect(previo).toHaveTextContent('1/12/26')
    expect(previo).toHaveTextContent('bajó respecto al anterior')
    expect(document.querySelectorAll('[data-previo]')).toHaveLength(1)
  })

  it('sigue funcionando si los anteriores fallan', async () => {
    api.obtenerResultados.mockResolvedValue(datos({}))
    api.obtenerPrevios.mockRejectedValue(new Error('sin permiso'))
    montar()
    expect(await screen.findByRole('button', { name: 'Guardar y enviar a validar' })).toBeDisabled()
  })

  it('deshabilita enviar a validar mientras falte un obligatorio', async () => {
    api.obtenerResultados.mockResolvedValue(datos({}))
    montar()
    const boton = await screen.findByRole('button', { name: 'Guardar y enviar a validar' })
    expect(boton).toBeDisabled()
    fireEvent.change(screen.getByLabelText(/HGB/), { target: { value: '5' } })
    expect(boton).toBeEnabled()
  })

  it('resalta un valor fuera de rango al escribir', async () => {
    api.obtenerResultados.mockResolvedValue(datos({}))
    montar()
    fireEvent.change(await screen.findByLabelText(/HGB/), { target: { value: '20' } })
    expect(screen.getByText(/Alto/)).toBeInTheDocument()
  })

  it('pide el motivo al corregir un informe firmado', async () => {
    api.obtenerResultados.mockResolvedValue(
      datos({ estado: 'COMPLETADO', version_vigente: 1, parametros: [param('HGB', '5')] as never }),
    )
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Corregir informe' }))
    expect(screen.getByLabelText('Motivo de la corrección')).toBeInTheDocument()
  })

  it('no ofrece imprimir al ver una versión reemplazada', async () => {
    const v = (version: number) => ({
      version,
      motivo: null,
      validado_at: '2026-12-10T15:00:00Z',
      validado_nombre: 'T',
      validado_registro: 'R',
    })
    api.obtenerResultados.mockImplementation((_id: number, version?: number) =>
      Promise.resolve(
        datos({
          estado: 'COMPLETADO',
          version: version ?? 2,
          version_vigente: 2,
          versiones: [v(1), v(2)],
          parametros: [param('HGB', '5')] as never,
        }),
      ),
    )
    montar()
    expect(await screen.findByRole('button', { name: 'Imprimir informe' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Ver esta versión' }))
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Imprimir informe' })).toBeNull(),
    )
    expect(screen.getByText(/fue reemplazada/)).toBeInTheDocument()
  })

  describe('como Recepción', () => {
    const completado = () =>
      datos({
        estado: 'COMPLETADO',
        version_vigente: 1,
        parametros: [param('HGB', '5')] as never,
      })

    it('ve el informe en solo lectura, sin guardar, validar ni corregir', async () => {
      api.obtenerResultados.mockResolvedValue(completado())
      montar('recepcion')
      expect(await screen.findByRole('button', { name: 'Imprimir informe' })).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Corregir informe' })).toBeNull()
      expect(screen.queryByRole('button', { name: /Guardar/ })).toBeNull()
      expect(screen.queryByLabelText(/HGB/)).toBeNull()
    })

    it('vuelve a Recepción, no a la bandeja', async () => {
      api.obtenerResultados.mockResolvedValue(completado())
      montar('recepcion')
      expect(await screen.findByRole('link', { name: 'Volver a Recepción' })).toHaveAttribute(
        'href',
        '/recepcion',
      )
    })

    it('marca el estudio como entregado', async () => {
      api.obtenerResultados.mockResolvedValue(completado())
      estados.cambiarEstado.mockResolvedValue(undefined)
      montar('recepcion')
      fireEvent.click(await screen.findByRole('button', { name: 'Marcar entregado' }))
      await waitFor(() => expect(estados.cambiarEstado).toHaveBeenCalledWith(1, 'ENTREGADO'))
      expect(await screen.findByText('Estudio marcado como entregado.')).toBeInTheDocument()
    })

    it('no ofrece marcar entregado si el estudio ya está ENTREGADO', async () => {
      api.obtenerResultados.mockResolvedValue({ ...completado(), estado: 'ENTREGADO' })
      montar('recepcion')
      await screen.findByRole('button', { name: 'Imprimir informe' })
      expect(screen.queryByRole('button', { name: 'Marcar entregado' })).toBeNull()
    })
  })

  it('no ofrece marcar entregado al técnico', async () => {
    api.obtenerResultados.mockResolvedValue(
      datos({ estado: 'COMPLETADO', version_vigente: 1, parametros: [param('HGB', '5')] as never }),
    )
    montar('tecnico')
    await screen.findByRole('button', { name: 'Corregir informe' })
    expect(screen.queryByRole('button', { name: 'Marcar entregado' })).toBeNull()
  })

  describe('"Versiones del informe"', () => {
    const conVersiones = () =>
      datos({
        estado: 'COMPLETADO',
        version: 2,
        version_vigente: 2,
        parametros: [param('HGB', '5')] as never,
        versiones: [
          { version: 1, validado_at: '2026-01-01T10:00:00Z', validado_nombre: 'Ana', motivo: null },
          {
            version: 2,
            validado_at: '2026-01-02T10:00:00Z',
            validado_nombre: 'Ana',
            motivo: 'Error',
          },
        ] as never,
      })

    it.each(['tecnico', 'admin'] as const)('aparece para %s', async (rol) => {
      api.obtenerResultados.mockResolvedValue(conVersiones())
      montar(rol)
      expect(
        await screen.findByRole('region', { name: 'Versiones del informe' }),
      ).toBeInTheDocument()
    })

    it('no aparece para Recepción aunque lleguen varias versiones', async () => {
      api.obtenerResultados.mockResolvedValue(conVersiones())
      montar('recepcion')
      await screen.findByRole('button', { name: 'Imprimir informe' })
      expect(screen.queryByRole('region', { name: 'Versiones del informe' })).toBeNull()
      expect(screen.queryByText('Versiones del informe')).toBeNull()
    })
  })

  describe('teclado', () => {
    const enter = (el: Element, o = {}) => fireEvent.keyDown(el, { key: 'Enter', ...o })
    const tres = () =>
      datos({ parametros: [param('P1', null), param('P2', '4'), param('P3', null)] as never })

    it('Enter avanza, Mayús+Enter retrocede y en el último va a Guardar, sin guardar', async () => {
      api.obtenerResultados.mockResolvedValue(tres())
      montar()
      const a = await screen.findByLabelText(/^P1/)
      const b = screen.getByLabelText(/^P2/)
      const c = screen.getByLabelText(/^P3/)
      a.focus()
      fireEvent.change(a, { target: { value: '5' } })
      enter(a)
      expect(b).toHaveFocus()
      enter(b)
      expect(c).toHaveFocus()
      enter(c, { shiftKey: true })
      expect(b).toHaveFocus()
      enter(b)
      enter(c)
      const guardar = screen.getByRole('button', { name: 'Guardar' })
      expect(guardar).toHaveFocus()
      // Tecla mantenida: el Enter repetido no debe pulsar el botón.
      expect(enter(guardar, { repeat: true })).toBe(false)
      expect(api.guardarResultados).not.toHaveBeenCalled()
      expect(estados.cambiarEstado).not.toHaveBeenCalled()
      expect(estados.validarEstudio).not.toHaveBeenCalled()
    })

    it('sin cambios, Enter en el último se queda en el campo', async () => {
      api.obtenerResultados.mockResolvedValue(tres())
      montar()
      const c = await screen.findByLabelText(/^P3/)
      c.focus()
      enter(c)
      expect(c).toHaveFocus()
    })

    it('cuenta los obligatorios llenos', async () => {
      api.obtenerResultados.mockResolvedValue(tres())
      montar()
      fireEvent.change(await screen.findByLabelText(/^P1/), { target: { value: '5' } })
      expect(screen.getByText('2 de 3 obligatorios')).toBeInTheDocument()
    })
  })

  it('descartar la corrección pide confirmación', async () => {
    api.obtenerResultados.mockResolvedValue(
      datos({ estado: 'COMPLETADO', version: 2, version_vigente: 1, version_borrador: 2 }),
    )
    api.descartarCorreccion.mockResolvedValue(undefined)
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Descartar corrección' }))
    expect(api.descartarCorreccion).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Sí, descartar corrección' }))
    await waitFor(() => expect(api.descartarCorreccion).toHaveBeenCalledWith(1))
  })
})
