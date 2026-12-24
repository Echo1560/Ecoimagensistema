import { useState } from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { enfocarPrimerError } from '@/lib/formulario'
import { Aviso } from './aviso'
import { BarraFiltros } from './barra-filtros'
import { Button } from './button'
import { CabeceraPagina } from './cabecera-pagina'
import { Campo } from './campo'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './dialog'
import { DialogoConfirmar, type DialogoConfirmarProps } from './dialogo-confirmar'
import { EstadoCarga } from './estado-carga'
import { FranjaPaciente } from './franja-paciente'
import { Input } from './input'
import { MenuAcciones } from './menu-acciones'
import { ListaPestanas, PanelPestana, Pestana, Pestanas } from './pestanas'
import { SelectorArchivo } from './selector-archivo'
import { Tabla } from './tabla'

describe('CabeceraPagina', () => {
  it('pone el título como h1, el enlace para volver y las acciones', () => {
    render(
      <MemoryRouter>
        <CabeceraPagina
          titulo="Egresos"
          ayuda="Gastos del día"
          volver={{ a: '/caja', etiqueta: 'Volver a Caja' }}
          acciones={<Button>Nuevo egreso</Button>}
        />
      </MemoryRouter>,
    )
    expect(screen.getByRole('heading', { level: 1, name: 'Egresos' })).toBeInTheDocument()
    const volver = screen.getByRole('link', { name: 'Volver a Caja' })
    expect(volver).toHaveAttribute('href', '/caja')
    volver.focus()
    expect(volver).toHaveFocus()
    expect(screen.getByRole('button', { name: 'Nuevo egreso' })).toBeInTheDocument()
  })
})

describe('BarraFiltros', () => {
  function Prueba() {
    const [q, setQ] = useState('')
    return (
      <BarraFiltros
        etiqueta="Filtrar servicios"
        busqueda={{ etiqueta: 'Buscar servicio', valor: q, alCambiar: setQ }}
        activos={q !== ''}
        alLimpiar={() => setQ('')}
        resultados={q ? '1 servicio' : '9 servicios'}
      />
    )
  }

  it('anuncia los resultados y, al limpiar, devuelve el foco a la búsqueda', () => {
    render(<Prueba />)
    expect(screen.getByRole('search', { name: 'Filtrar servicios' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Limpiar filtros' })).not.toBeInTheDocument()
    const campo = screen.getByRole('searchbox', { name: 'Buscar servicio' })
    fireEvent.change(campo, { target: { value: 'eco' } })
    expect(screen.getByRole('status')).toHaveTextContent('1 servicio')
    fireEvent.click(screen.getByRole('button', { name: 'Limpiar filtros' }))
    expect(campo).toHaveValue('')
    expect(campo).toHaveFocus()
    expect(screen.getByRole('status')).toHaveTextContent('9 servicios')
  })
})

describe('Tabla', () => {
  const filas = [
    { id: 1, nombre: 'Hemograma', precio: '$ 8,00' },
    { id: 2, nombre: 'Glucosa', precio: '$ 3,50' },
  ]
  const columnas = [
    { clave: 'nombre', titulo: 'Servicio', celda: (f: (typeof filas)[number]) => f.nombre },
    {
      clave: 'precio',
      titulo: 'Precio',
      numerica: true,
      celda: (f: (typeof filas)[number]) => f.precio,
    },
  ]

  it.each([false, true])('conserva nombre, cabeceras y celdas (tarjetas: %s)', (tarjetas) => {
    render(
      <Tabla
        titulo="Servicios"
        columnas={columnas}
        filas={filas}
        claveFila={(f) => f.id}
        tarjetas={tarjetas}
        acciones={(f) => <Button aria-label={`Editar ${f.nombre}`}>Editar</Button>}
      />,
    )
    const tabla = screen.getByRole('table', { name: 'Servicios' })
    expect(
      within(tabla)
        .getAllByRole('columnheader')
        .map((c) => c.textContent),
    ).toEqual(['Servicio', 'Precio', 'Acciones'])
    expect(within(tabla).getAllByRole('row')).toHaveLength(3)
    expect(within(tabla).getByRole('cell', { name: 'Glucosa' })).toBeInTheDocument()
    const editar = screen.getByRole('button', { name: 'Editar Glucosa' })
    editar.focus()
    expect(editar).toHaveFocus()
  })

  it('sin filas muestra el estado vacío', () => {
    render(
      <Tabla
        titulo="Servicios"
        columnas={columnas}
        filas={[]}
        claveFila={(f) => f.id}
        vacio={<p>Sin servicios</p>}
      />,
    )
    expect(screen.getByText('Sin servicios')).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })

  it('si monta vacía y luego llegan filas que desbordan, se puede desplazar con teclado', () => {
    // jsdom no mide: se simula una caja más angosta que su contenido.
    vi.stubGlobal(
      'ResizeObserver',
      class {
        medir: () => void
        constructor(medir: () => void) {
          this.medir = medir
        }
        observe() {
          this.medir()
        }
        disconnect() {}
      },
    )
    const ancho = vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(900)
    const estilo = vi
      .spyOn(window, 'getComputedStyle')
      .mockReturnValue({ overflowX: 'auto' } as CSSStyleDeclaration)
    const tabla = (f: typeof filas) => (
      <Tabla
        titulo="Servicios"
        columnas={columnas}
        filas={f}
        claveFila={(x) => x.id}
        vacio={<p>Sin servicios</p>}
      />
    )
    try {
      const { container, rerender } = render(tabla([]))
      expect(screen.getByText('Sin servicios')).toBeInTheDocument()
      rerender(tabla(filas))
      const caja = container.firstElementChild
      expect(caja).toHaveAttribute('role', 'region')
      expect(caja).toHaveAttribute('tabindex', '0')
      expect(caja).toHaveAttribute('aria-label', 'Servicios')
    } finally {
      ancho.mockRestore()
      estilo.mockRestore()
      vi.unstubAllGlobals()
    }
  })
})

describe('Campo', () => {
  it('une etiqueta, ayuda y error con el control', () => {
    render(
      <Campo etiqueta="Celular" ayuda="10 dígitos" error="Faltan dígitos">
        {(c) => <Input {...c} />}
      </Campo>,
    )
    const control = screen.getByRole('textbox', { name: 'Celular' })
    expect(control).toBeInvalid()
    expect(control).toHaveAccessibleDescription('Faltan dígitos 10 dígitos')
  })

  it('sin error no marca el control', () => {
    render(
      <Campo etiqueta="Correo" opcional>
        {(c) => <Input {...c} />}
      </Campo>,
    )
    const control = screen.getByRole('textbox', { name: 'Correo (opcional)' })
    expect(control).toBeValid()
    expect(control).not.toHaveAttribute('aria-describedby')
  })

  it('enfocarPrimerError lleva el foco al primer campo con error', () => {
    const { container } = render(
      <form>
        <Campo etiqueta="Nombre">{(c) => <Input {...c} />}</Campo>
        <Campo etiqueta="Cédula" error="No es válida">
          {(c) => <Input {...c} />}
        </Campo>
        <Campo etiqueta="Celular" error="Falta">
          {(c) => <Input {...c} />}
        </Campo>
      </form>,
    )
    expect(enfocarPrimerError(container)).toBe(true)
    expect(screen.getByLabelText('Cédula')).toHaveFocus()
  })
})

describe('SelectorArchivo', () => {
  function Prueba() {
    const [archivos, setArchivos] = useState<File[]>([])
    return <SelectorArchivo etiqueta="Logo" archivos={archivos} alElegir={setArchivos} />
  }

  it('se alcanza con el teclado, muestra el nombre y permite quitarlo sin perder el foco', () => {
    render(<Prueba />)
    const control = screen.getByLabelText(/^Logo/)
    expect(control).toHaveAccessibleName('Logo Elegir archivo')
    expect(control).toHaveAccessibleDescription('Ningún archivo elegido')
    control.focus()
    expect(control).toHaveFocus()
    fireEvent.change(control, { target: { files: [new File(['x'], 'logo.png')] } })
    expect(control).toHaveAccessibleDescription('logo.png')
    fireEvent.click(screen.getByRole('button', { name: 'Quitar logo.png' }))
    expect(control).toHaveAccessibleDescription('Ningún archivo elegido')
    expect(control).toHaveFocus()
  })
})

describe('Aviso', () => {
  it('el error usa role alert; los demás, status, y todos dicen su tipo', () => {
    render(
      <>
        <Aviso tipo="error" accion={<Button>Reintentar</Button>}>
          No se pudo cargar.
        </Aviso>
        <Aviso tipo="exito">Guardado.</Aviso>
      </>,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('Error: No se pudo cargar.')
    expect(screen.getByRole('status')).toHaveTextContent('Listo: Guardado.')
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument()
  })
})

describe('Pestanas', () => {
  it('las flechas cambian de pestaña', async () => {
    render(
      <Pestanas defaultValue="dia">
        <ListaPestanas aria-label="Vista de la agenda">
          <Pestana value="dia">Día</Pestana>
          <Pestana value="semana">Semana</Pestana>
        </ListaPestanas>
        <PanelPestana value="dia">Citas del día</PanelPestana>
        <PanelPestana value="semana">Citas de la semana</PanelPestana>
      </Pestanas>,
    )
    expect(screen.getByRole('tablist', { name: 'Vista de la agenda' })).toBeInTheDocument()
    const dia = screen.getByRole('tab', { name: 'Día' })
    act(() => dia.focus())
    fireEvent.keyDown(dia, { key: 'ArrowRight' })
    const semana = screen.getByRole('tab', { name: 'Semana' })
    await waitFor(() => expect(semana).toHaveFocus())
    expect(semana).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tabpanel', { name: 'Semana' })).toHaveTextContent('Citas de la semana')
  })
})

describe('DialogoConfirmar', () => {
  function Prueba(props: Partial<DialogoConfirmarProps>) {
    const [abierto, setAbierto] = useState(false)
    return (
      <>
        <Button onClick={() => setAbierto(true)}>Cerrar caja</Button>
        <DialogoConfirmar
          abierto={abierto}
          alCambiar={setAbierto}
          titulo="¿Cerrar la caja?"
          descripcion="Después no se podrán registrar cobros."
          confirmar="Sí, cerrar caja"
          alConfirmar={() => {}}
          {...props}
        />
      </>
    )
  }

  function abrir(props: Partial<DialogoConfirmarProps> = {}) {
    render(<Prueba {...props} />)
    const origen = screen.getByRole('button', { name: 'Cerrar caja' })
    origen.focus()
    fireEvent.click(origen)
    return { origen, dialogo: screen.getByRole('alertdialog', { name: '¿Cerrar la caja?' }) }
  }

  it('dice qué pasará, cubre toda la pantalla y enfoca Cancelar', async () => {
    const { dialogo } = abrir()
    expect(dialogo).toHaveAccessibleDescription('Después no se podrán registrar cobros.')
    expect(dialogo).toHaveClass('z-dialogo')
    expect(dialogo.previousElementSibling).toHaveClass('fixed', 'inset-0', 'z-dialogo', 'bg-velo')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Cancelar' })).toHaveFocus())
  })

  it('Esc cierra sin confirmar y devuelve el foco', async () => {
    const alConfirmar = vi.fn()
    const { origen, dialogo } = abrir({ alConfirmar })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Cancelar' })).toHaveFocus())
    fireEvent.keyDown(dialogo, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    await waitFor(() => expect(origen).toHaveFocus())
    expect(alConfirmar).not.toHaveBeenCalled()
  })

  it('confirma una sola vez, espera la respuesta y se cierra', async () => {
    let terminar = () => {}
    const alConfirmar = vi.fn(() => new Promise<void>((r) => (terminar = r)))
    const { origen, dialogo } = abrir({ alConfirmar })
    const si = screen.getByRole('button', { name: 'Sí, cerrar caja' })
    fireEvent.click(si)
    fireEvent.click(si)
    expect(alConfirmar).toHaveBeenCalledTimes(1)
    expect(si).toBeDisabled()
    fireEvent.keyDown(dialogo, { key: 'Escape' })
    expect(dialogo).toBeInTheDocument()
    await act(async () => terminar())
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    await waitFor(() => expect(origen).toHaveFocus())
  })

  it('si falla, muestra el error en el diálogo y no se cierra', async () => {
    const { dialogo } = abrir({ alConfirmar: () => Promise.reject(new Error('boom')) })
    fireEvent.click(screen.getByRole('button', { name: 'Sí, cerrar caja' }))
    expect(await within(dialogo).findByRole('alert')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Cancelar' })).toHaveFocus())
  })
})

describe('MenuAcciones', () => {
  it('se abre y se usa con el teclado, con el registro en el nombre', async () => {
    const reimprimir = vi.fn()
    render(
      <MenuAcciones
        registro="turno L-004"
        acciones={[
          { etiqueta: 'Reimprimir ticket', alElegir: reimprimir },
          { etiqueta: 'No se presentó', alElegir: () => {}, peligro: true },
        ]}
      />,
    )
    const boton = screen.getByRole('button', { name: 'Más acciones de turno L-004' })
    act(() => boton.focus())
    fireEvent.keyDown(boton, { key: 'Enter' })
    const opcion = await screen.findByRole('menuitem', { name: 'Reimprimir ticket' })
    await waitFor(() => expect(opcion).toHaveFocus())
    fireEvent.keyDown(opcion, { key: 'ArrowDown' })
    await waitFor(() =>
      expect(screen.getByRole('menuitem', { name: 'No se presentó' })).toHaveFocus(),
    )
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument())
    await waitFor(() => expect(boton).toHaveFocus())
    fireEvent.keyDown(boton, { key: 'Enter' })
    fireEvent.keyDown(await screen.findByRole('menuitem', { name: 'Reimprimir ticket' }), {
      key: 'Enter',
    })
    expect(reimprimir).toHaveBeenCalledTimes(1)
  })

  it('al cerrar un diálogo abierto desde el menú, el foco vuelve al botón «⋯»', async () => {
    function Prueba() {
      const [abierto, setAbierto] = useState(false)
      return (
        <>
          <MenuAcciones
            registro="Ana"
            acciones={[{ etiqueta: 'Desactivar', alElegir: () => setAbierto(true) }]}
          />
          <DialogoConfirmar
            abierto={abierto}
            alCambiar={setAbierto}
            titulo="¿Desactivar?"
            descripcion="Ana no podrá entrar."
            confirmar="Sí, desactivar"
            alConfirmar={() => {}}
          />
        </>
      )
    }
    render(<Prueba />)
    const boton = screen.getByRole('button', { name: 'Más acciones de Ana' })
    act(() => boton.focus())
    fireEvent.keyDown(boton, { key: 'Enter' })
    const opcion = await screen.findByRole('menuitem', { name: 'Desactivar' })
    await waitFor(() => expect(opcion).toHaveFocus())
    fireEvent.keyDown(opcion, { key: 'Enter' })
    const cancelar = await screen.findByRole('button', { name: 'Cancelar' })
    await waitFor(() => expect(cancelar).toHaveFocus())
    fireEvent.click(cancelar)
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    await waitFor(() => expect(boton).toHaveFocus())
  })

  it('sin acciones no pinta nada', () => {
    const { container } = render(<MenuAcciones registro="Ana" acciones={[]} />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe('Dialog', () => {
  it('sin Trigger también devuelve el foco, y los desplegables de dentro suben de capa', async () => {
    function Prueba() {
      const [abierto, setAbierto] = useState(false)
      return (
        <>
          <Button onClick={() => setAbierto(true)}>Editar</Button>
          <Dialog open={abierto} onOpenChange={setAbierto}>
            <DialogContent>
              <DialogTitle>Editar servicio</DialogTitle>
              <DialogDescription>Cambie los datos.</DialogDescription>
              <MenuAcciones
                registro="precio"
                acciones={[{ etiqueta: 'Copiar', alElegir: () => {} }]}
              />
            </DialogContent>
          </Dialog>
        </>
      )
    }
    render(<Prueba />)
    const editar = screen.getByRole('button', { name: 'Editar' })
    editar.focus()
    fireEvent.click(editar)
    const dialogo = screen.getByRole('dialog', { name: 'Editar servicio' })
    fireEvent.keyDown(screen.getByRole('button', { name: 'Más acciones de precio' }), {
      key: 'Enter',
    })
    const menu = await screen.findByRole('menu')
    expect(menu).toHaveClass('z-dialogo')
    fireEvent.keyDown(menu, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument())
    fireEvent.keyDown(dialogo, { key: 'Escape' })
    await waitFor(() => expect(editar).toHaveFocus())
  })
})

describe('FranjaPaciente', () => {
  it('muestra solo los datos que recibe', () => {
    render(<FranjaPaciente nombre="Ana Pérez" edad="34 años" sexo={null} orden="0012" />)
    const franja = screen.getByRole('region', { name: 'Paciente' })
    expect(franja).toHaveTextContent('Ana Pérez')
    expect(
      within(franja)
        .getAllByRole('term')
        .map((t) => t.textContent),
    ).toEqual(['Edad:', 'Orden:'])
  })
})

describe('EstadoCarga', () => {
  it.each(['tabla', 'tarjetas', 'ficha'] as const)('avisa que está cargando (%s)', (forma) => {
    render(<EstadoCarga forma={forma} etiqueta="Cargando egresos…" />)
    expect(screen.getByRole('status')).toHaveTextContent('Cargando egresos…')
  })
})
