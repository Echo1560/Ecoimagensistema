import { Campo } from '@/components/ui/campo'
import { Casilla } from '@/components/ui/casilla'
import { DialogoFormulario, DosColumnas } from '@/components/ui/dialogo-formulario'
import { Input } from '@/components/ui/input'
import { SelectNativo } from '@/components/ui/select-nativo'
import type { Area } from '@/features/usuarios/api'
import { CATEGORIAS_INSUMO, type ErroresInsumo, type FormularioInsumo } from './insumo'

interface Props {
  abierto: boolean
  valores: FormularioInsumo
  areas: Area[]
  errores: ErroresInsumo
  error: string
  guardando: boolean
  conCambios: boolean
  alCambiar: (cambios: Partial<FormularioInsumo>) => void
  alEnviar: () => void
  alCerrar: () => void
}

/** Alta y edición de un insumo (Administrador y Dueño). */
export function InsumoForm({
  abierto,
  valores,
  areas,
  errores,
  error,
  guardando,
  conCambios,
  alCambiar,
  alEnviar,
  alCerrar,
}: Props) {
  const nuevo = valores.id === null
  return (
    <DialogoFormulario
      abierto={abierto}
      alCerrar={alCerrar}
      titulo={nuevo ? 'Nuevo insumo' : 'Editar insumo'}
      conCambios={conCambios}
      guardando={guardando}
      error={error}
      alEnviar={alEnviar}
    >
      <Campo etiqueta="Nombre" error={errores.nombre}>
        {(c) => (
          <Input
            {...c}
            required
            maxLength={120}
            value={valores.nombre}
            onChange={(e) => alCambiar({ nombre: e.target.value })}
          />
        )}
      </Campo>
      <DosColumnas>
        <Campo
          etiqueta="Código"
          opcional={nuevo}
          error={errores.codigo}
          ayuda={nuevo ? 'Si lo deja vacío se genera (INS-0001).' : undefined}
        >
          {(c) => (
            <Input
              {...c}
              required={!nuevo}
              maxLength={30}
              className="uppercase"
              value={valores.codigo}
              onChange={(e) => alCambiar({ codigo: e.target.value })}
            />
          )}
        </Campo>
        <Campo etiqueta="Unidad" error={errores.unidad} ayuda="prueba, mL, caja…">
          {(c) => (
            <Input
              {...c}
              required
              maxLength={20}
              value={valores.unidad}
              onChange={(e) => alCambiar({ unidad: e.target.value })}
            />
          )}
        </Campo>
        <Campo etiqueta="Categoría">
          {(c) => (
            <SelectNativo
              {...c}
              required
              value={valores.categoria}
              onChange={(e) => alCambiar({ categoria: e.target.value })}
            >
              <option value="">Seleccione una categoría</option>
              {Object.entries(CATEGORIAS_INSUMO).map(([valor, etiqueta]) => (
                <option key={valor} value={valor}>
                  {etiqueta}
                </option>
              ))}
            </SelectNativo>
          )}
        </Campo>
        <Campo etiqueta="Área">
          {(c) => (
            <SelectNativo
              {...c}
              value={valores.area}
              onChange={(e) => alCambiar({ area: e.target.value })}
            >
              <option value="">General (todas)</option>
              {areas.map((a) => (
                <option key={a.codigo} value={a.codigo}>
                  {a.nombre}
                </option>
              ))}
            </SelectNativo>
          )}
        </Campo>
        <Campo
          etiqueta="Stock mínimo"
          error={errores.stockMinimo}
          ayuda="Para la alerta de reposición."
        >
          {(c) => (
            <Input
              {...c}
              inputMode="decimal"
              className="tabular-nums"
              value={valores.stockMinimo}
              onChange={(e) => alCambiar({ stockMinimo: e.target.value })}
            />
          )}
        </Campo>
      </DosColumnas>
      <Casilla
        checked={valores.controlaCaducidad}
        onChange={(e) => alCambiar({ controlaCaducidad: e.target.checked })}
      >
        Controla caducidad (cada ingreso pide lote y fecha)
      </Casilla>
    </DialogoFormulario>
  )
}
