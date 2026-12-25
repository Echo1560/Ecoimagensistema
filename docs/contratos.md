# Contratos entre la base de datos y el frontend

Reglas obligatorias para todo código que llama a Supabase. Complementan [`convenciones-bd.md`](convenciones-bd.md) (SQL) y la sección 2.3 de [`PLAN.md`](PLAN.md). Cubre RNF-01 (español) y RNF-03 (decimal exacto).

## 1. Tipos generados

- `src/types/db.ts` se **genera** desde el esquema `public`; nunca se edita a mano.
- Tras **cada migración**, con la base local levantada (`supabase db start` + `supabase db reset`):

  ```bash
  npm run gen:types
  ```

  y se hace commit de `src/types/db.ts` en el mismo PR que la migración.

- CI (job `db`) regenera los tipos después de `supabase db reset` y **falla si difieren** del archivo versionado.
- El archivo está en `.prettierignore`: se versiona tal cual lo produce el CLI (`supabase@3.4.0`, la misma versión que CI) para que la comparación sea exacta.
- Uso: `Tables<'perfil_usuario'>`, `TablesInsert<'area'>`, `Database['public']['Functions']['<rpc>']`.

## 2. Cliente Supabase

`src/lib/supabase.ts`:

| Export                    | Uso                                                                                                                                             |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `clienteSupabase()`       | Cliente único tipado con `Database`. Se crea al primer uso; sin `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY` lanza `ErrorApp('CONFIGURACION')`. |
| `resolver(consulta)`      | Espera cualquier consulta de supabase-js y devuelve `data`, o lanza `ErrorApp` en español (también ante fallos de red).                         |
| `llamarRpc(nombre, args)` | Llama a una RPC de `public` con nombre, argumentos y retorno tipados; errores como `resolver`.                                                  |

```ts
import { clienteSupabase, llamarRpc, resolver } from '@/lib/supabase'
import { mensajeDeError } from '@/lib/errores'

try {
  const areas = await resolver(clienteSupabase().from('area').select('codigo, nombre'))
  await llamarRpc('cobrar_orden', { p_orden_id: 1 }) // ejemplo futuro
} catch (e) {
  toast.error(mensajeDeError(e)) // siempre en español
}
```

Variables de entorno (ver `.env.example`): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`. La anon key es pública por diseño; la seguridad está en RLS. **Nunca** se usa la `service_role` en el frontend.

## 3. RPC

- Esquema `public`, verbo en infinitivo, `SECURITY DEFINER`, `set search_path = ''`, primera línea `perform app.exigir_rol(...)` (ver `convenciones-bd.md` §5).
- Parámetros con prefijo `p_` (`p_orden_id`). Se llaman por nombre (PostgREST envía un objeto JSON).
- Devuelven un tipo concreto (`bigint`, `jsonb`, `setof <tabla>`), nunca `void` si el frontend necesita el resultado.
- Una operación que mueve caja o inventario = una sola RPC transaccional.

## 4. Errores

### Cómo se lanzan (SQL)

```sql
raise exception using
  errcode = 'P0001',                         -- error de negocio
  message = 'La caja ya está cerrada.',      -- texto final para el usuario, en español
  hint    = 'CAJA_CERRADA';                  -- código estable, MAYÚSCULAS_CON_GUION_BAJO
```

| `errcode` | Cuándo                                  | `hint`             |
| --------- | --------------------------------------- | ------------------ |
| `P0001`   | Regla de negocio violada                | código del módulo  |
| `42501`   | Sin permiso (lo lanza `app.exigir_rol`) | `PERMISO_DENEGADO` |
| `22023`   | Parámetro inválido                      | `DATO_INVALIDO`    |
| `P0002`   | Registro no encontrado                  | `NO_ENCONTRADO`    |

Reglas:

- `message` es lo que verá el usuario: español, claro, sin nombres de tablas ni columnas, terminado en punto.
- **Todo error que deba ver el usuario lleva `hint` con un código.** Un error sin código se muestra como genérico.
- Los detalles técnicos van en `detail` (no se muestran).

#### Qué no puede llevar el `message`

El `message` de una RPC que lanza con `hint = CODIGO` llega tal cual a la pantalla, así que solo puede contener un texto en español apto para el usuario final. **Nunca** debe incluir:

- Datos de otros pacientes: nombres, cédulas, teléfonos, resultados, número de orden u otro dato de un expediente que el usuario no esté viendo.
- Identificadores ajenos: UUIDs, IDs de otros registros o de otros usuarios.
- Detalles internos: nombres de tablas, columnas, restricciones o funciones, fragmentos de SQL, stack traces, SQLSTATE o IDs técnicos.

Si hace falta ese contexto para depurar, va en el log del servidor, no en el error. Ojo: `detail` tampoco se muestra, pero PostgREST lo devuelve al cliente, así que en `detail` también están prohibidos los datos de otros pacientes y los identificadores ajenos.

✅ Correcto:

```sql
raise exception using
  errcode = 'P0001',
  message = 'Ya existe un paciente registrado con esa cédula.',
  hint    = 'PACIENTE_DUPLICADO';
```

❌ Incorrecto (expone el nombre y el ID de otro paciente y el nombre de la tabla):

```sql
raise exception using
  errcode = 'P0001',
  message = format('La cédula ya pertenece a %s (id %s) en public.pacientes.', v_nombre, v_id),
  hint    = 'PACIENTE_DUPLICADO';
```

### Cómo se muestran (frontend)

`src/lib/errores.ts` → `aErrorApp(error)` convierte cualquier error en `ErrorApp { codigo, message, causa }`, y `mensajeDeError(error)` devuelve solo el texto:

1. Si `hint` tiene formato de código (`^[A-Z][A-Z0-9_]{2,}$`) y hay `message` → se muestra el `message` de SQL.
2. Si no, se mapea el SQLSTATE / código PostgREST a un mensaje genérico (tabla abajo).
3. Fallo de red (incluye `AuthRetryableFetchError` de Supabase Auth: sin red o gateway 502/503/504) → `SIN_CONEXION`. Cualquier otro → `DESCONOCIDO`.

El usuario **nunca** ve un mensaje técnico (en inglés, con nombres de restricciones, etc.). El error original queda en `ErrorApp.causa` para depuración.

### Catálogo de códigos

| Código                           | Origen                                                   | Mensaje por defecto                                                                                              |
| -------------------------------- | -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `PERMISO_DENEGADO`               | `42501`                                                  | No tiene permisos para realizar esta operación.                                                                  |
| `DATO_INVALIDO`                  | `22023`, `22P02`, `23502`, `23514`, ...                  | Algún dato no es válido. Revise la información ingresada.                                                        |
| `NO_ENCONTRADO`                  | `PGRST116`, `P0002` con hint                             | No se encontró el registro solicitado.                                                                           |
| `DUPLICADO`                      | `23505`                                                  | Ya existe un registro con esos datos.                                                                            |
| `EN_USO`                         | `23503`                                                  | El registro está relacionado con otros datos y no se puede modificar de esa forma.                               |
| `ESTADO_INVALIDO`                | SQL (hint)                                               | La operación no se puede realizar en el estado actual del registro.                                              |
| `CEDULA_INVALIDA`                | SQL `22023` (paciente)                                   | La cédula no es válida. Revise que tenga 10 dígitos y que el último (verificador) sea correcto.                  |
| `IDENTIFICACION_INVALIDA`        | SQL `22023` (paciente)                                   | La identificación no es válida.                                                                                  |
| `TELEFONO_INVALIDO`              | SQL `22023` (paciente)                                   | El teléfono debe ser un celular de 10 dígitos que empiece con 09, o un número internacional que empiece con +.   |
| `PACIENTE_DUPLICADO`             | SQL `P0001` (paciente)                                   | Ya existe un paciente registrado con esa identificación.                                                         |
| `SERVICIO_NO_DISPONIBLE`         | SQL `P0001` (crear_orden)                                | Uno o más servicios ya no están disponibles. Actualice la lista de servicios e intente de nuevo.                 |
| `CAJA_NO_ABIERTA`                | SQL `P0001` (cobro)                                      | Abra la caja primero.                                                                                            |
| `CAJA_YA_ABIERTA`                | SQL `P0001` (abrir_caja)                                 | Ya tiene la caja abierta hoy.                                                                                    |
| `CAJA_CERRADA`                   | SQL `P0001` (caja, cierre, anulación)                    | Su caja de hoy ya se cerró. Pida al administrador que la reabra.                                                 |
| `ANULACION_SOLO_ADMIN`           | SQL `P0001` (anular_orden)                               | Solo el administrador puede anular órdenes de días anteriores.                                                   |
| `ORDEN_PAGADA`                   | SQL `P0001` (cobro, descuento)                           | La orden ya está pagada.                                                                                         |
| `ORDEN_ANULADA`                  | SQL `P0001` (cobro, descuento)                           | La orden está anulada.                                                                                           |
| `ORDEN_CON_PAGOS`                | SQL `P0001` (aplicar_descuento)                          | No se puede cambiar el descuento de una orden que ya tiene pagos registrados.                                    |
| `DESCUENTO_NO_AUTORIZADO`        | SQL `P0001` (crear_orden)                                | La autorización del descuento no es válida o ya venció. Pida al Administrador que la autorice de nuevo.          |
| `PAGO_EXCEDE_SALDO`              | SQL `P0001` (registrar_pagos)                            | Los pagos superan el saldo pendiente de la orden.                                                                |
| `REFERENCIA_REQUERIDA`           | SQL `22023` (registrar_pagos)                            | Ingrese el número de referencia de la transferencia.                                                             |
| `PROVEEDOR_FISCAL_NO_SOPORTADO`  | SQL `P0001` (recibo)                                     | El proveedor de facturación configurado no está disponible. Avise al administrador.                              |
| `ARCHIVO_NO_DISPONIBLE`          | Edge Function `url-archivo-estudio`                      | No se pudo abrir el archivo. Intente de nuevo; si persiste, avise al administrador.                              |
| `PAGO_PENDIENTE`                 | SQL `P0001` (cambiar_estado)                             | La orden no está pagada. El paciente debe pagar en Recepción antes de iniciar el estudio.                        |
| `ESTUDIO_ANULADO`                | SQL `P0001` (estudios)                                   | El estudio está anulado y no se puede modificar.                                                                 |
| `TRANSICION_INVALIDA`            | SQL `P0001` (estudios)                                   | El estudio no puede pasar a ese estado desde su estado actual. Actualice la lista e intente de nuevo.            |
| `RESULTADOS_INCOMPLETOS`         | SQL `P0001` (cambiar_estado)                             | Faltan resultados. Ingrese todos los parámetros obligatorios antes de enviar a validar.                          |
| `ARCHIVOS_FALTANTES`             | SQL `P0001` (cambiar_estado)                             | Faltan archivos. Cargue un archivo, o redacte el informe con su conclusión, antes de enviar a validar.           |
| `INFORME_INCOMPLETO`             | SQL `P0001` (validar_estudio, firmar_correccion_informe) | Falta la conclusión del informe. Escríbala antes de firmar.                                                      |
| `RESULTADOS_NO_EDITABLES`        | SQL `P0001` (resultados)                                 | Solo se pueden ingresar o corregir resultados de un estudio en proceso.                                          |
| `RESULTADOS_NO_DISPONIBLES`      | SQL `P0001` (resultados)                                 | Los resultados de este estudio no están disponibles para Recepción.                                              |
| `SIN_RESULTADOS_LISTOS`          | SQL `P0001` (crear_enlace_resultado)                     | La orden todavía no tiene resultados listos para enviar.                                                         |
| `RESULTADOS_DESACTUALIZADOS`     | SQL `P0001` (firmar_correccion)                          | Cambió el sexo o la edad del paciente. Guarde de nuevo todos los resultados y revise los rangos antes de firmar. |
| `REGISTRO_PROFESIONAL_REQUERIDO` | SQL `P0001` (validar_estudio)                            | Su usuario no tiene registro profesional. Pida al administrador que lo agregue para poder validar.               |
| `STOCK_INSUFICIENTE`             | SQL `P0001` (kardex)                                     | No hay stock suficiente en el lote.                                                                              |
| `LOTE_VENCIDO`                   | SQL `P0001` (ingresar_lote)                              | El lote ya está vencido. No se puede ingresar.                                                                   |
| `LOTE_CADUCIDAD_DISTINTA`        | SQL `P0001` (ingresar_lote)                              | Ese número de lote ya está registrado con otra fecha de caducidad. Revise los datos.                             |
| `INSUMO_NO_DISPONIBLE`           | SQL `P0001` (ingresar_lote)                              | El insumo no existe o está desactivado.                                                                          |
| `PROVEEDOR_NO_DISPONIBLE`        | SQL `P0001` (ingresar_lote)                              | El proveedor no existe o está desactivado.                                                                       |
| `INSUMO_CON_LOTES`               | SQL `P0001` (insumo)                                     | No se puede cambiar si el insumo controla caducidad porque ya tiene lotes registrados.                           |
| `KARDEX_REQUERIDO`               | SQL `42501` (lote)                                       | La cantidad de un lote solo cambia con un movimiento de inventario.                                              |
| `LOTE_NO_ROJO`                   | SQL `P0001` (autorizar_lote_rojo)                        | Solo se autorizan lotes en rojo (vencen en menos de 15 días). Este lote ya se consume normalmente.               |
| `LOTE_YA_AUTORIZADO`             | SQL `P0001` (autorizar_lote_rojo)                        | El lote ya está autorizado.                                                                                      |
| `FALTANTE_RESUELTO`              | SQL `P0001` (resolver_faltante)                          | El faltante ya está resuelto.                                                                                    |
| `CREDENCIALES_INVALIDAS`         | Supabase Auth                                            | Correo o contraseña incorrectos.                                                                                 |
| `SESION_EXPIRADA`                | `PGRST301-303`, Auth 401                                 | Su sesión expiró. Vuelva a iniciar sesión.                                                                       |
| `SIN_CONEXION`                   | red, `AuthRetryableFetchError`                           | No se pudo conectar con el servidor. Verifique la red del centro e intente de nuevo.                             |
| `TIEMPO_AGOTADO`                 | `57014`                                                  | La operación tardó demasiado. Intente de nuevo.                                                                  |
| `CONFIGURACION`                  | cliente                                                  | El sistema no está configurado correctamente. Avise al administrador.                                            |
| `PERFIL_NO_DISPONIBLE`           | SQL `P0001` (expandir_perfil_examen)                     | El perfil no existe o está desactivado. Actualice la lista de servicios.                                         |
| `DESCONOCIDO`                    | cualquier otro                                           | Ocurrió un error inesperado. Intente de nuevo; si persiste, avise al administrador.                              |

Al crear un código de negocio nuevo (p. ej. `CAJA_CERRADA`), agréguelo a esta tabla y a `MENSAJES_POR_CODIGO` en `src/lib/errores.ts` con su mensaje por defecto.

## 5. Dinero

- BD: `NUMERIC(12,2)` (cantidades `NUMERIC(12,3)`). Los cálculos oficiales se hacen en SQL.
- TS: un monto es `string` decimal con punto (`"12.50"`). **Prohibido operar con `number`.**
- PostgREST devuelve `numeric` como número JSON (los tipos generados dicen `number`). Al recibirlo, conviértalo con `aMonto(valor)`; para `NUMERIC(12,2)` la conversión es exacta. Al enviarlo a una RPC, mande el `string`.
- `src/lib/dinero.ts` (internamente `bigint` en centavos):

| Función                       | Ejemplo                                                          |
| ----------------------------- | ---------------------------------------------------------------- |
| `aMonto(v)`                   | `aMonto(0.1)` → `"0.10"`                                         |
| `sumar(...m)`                 | `sumar('0.1', '0.2')` → `"0.30"`                                 |
| `restar(a, b)`                | `restar('10', '10.01')` → `"-0.01"`                              |
| `multiplicar(m, cantidad)`    | `multiplicar('1.99', '0.333')` → `"0.66"` (redondeo de Postgres) |
| `comparar(a, b)`              | `-1 \| 0 \| 1`                                                   |
| `esCero(m)`                   | `true` / `false`                                                 |
| `esMontoValido(txt)`          | validar inputs de formularios                                    |
| `formatearUSD(m)`             | `"1234.5"` → `"$1.234,50"`; `"-0.3"` → `"-$0,30"`                |
| `aCentavos` / `desdeCentavos` | conversión a/desde `bigint`                                      |

Un monto inválido lanza `ErrorApp('DATO_INVALIDO')` con mensaje en español.

## 6. Referencia de la API

Acceso vía PostgREST con la sesión del usuario (`authenticated`). `anon` no tiene acceso a nada.

### Tablas

| Recurso                   | Operaciones        | Quién                                                                                                                                                                       | Errores típicos                                                                                                              |
| ------------------------- | ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `area`                    | `select`           | todos los autenticados                                                                                                                                                      | —                                                                                                                            |
| `area`                    | `insert`, `update` | admin                                                                                                                                                                       | `PERMISO_DENEGADO`, `DUPLICADO`, `DATO_INVALIDO`                                                                             |
| `servicio`                | `select`           | todos los autenticados (incluye inactivos; filtrar `activo`)                                                                                                                | —                                                                                                                            |
| `servicio`                | `insert`, `update` | admin                                                                                                                                                                       | `PERMISO_DENEGADO`, `DUPLICADO`, `DATO_INVALIDO`                                                                             |
| `perfil_usuario`          | `select`           | el propio perfil; admin todos                                                                                                                                               | —                                                                                                                            |
| `perfil_usuario`          | `insert`, `update` | admin (nadie cambia su propio rol ni se desactiva)                                                                                                                          | `PERMISO_DENEGADO`, `DATO_INVALIDO`, `EN_USO`                                                                                |
| `paciente`                | `select`           | admin, recepción (ficha completa); campo calculado `edad` (`select=*,edad`). Los técnicos no ven filas: usan `paciente_basico`                                              | —                                                                                                                            |
| `paciente_basico` (vista) | `select`           | todos los usuarios activos. Columnas: `id`, `tipo_identificacion`, `identificacion`, `nombres`, `apellidos`, `sexo`, `fecha_nacimiento`, `edad` (sin contacto ni dirección) | —                                                                                                                            |
| `paciente`                | `insert`, `update` | admin, recepción. Columnas: `tipo_identificacion`, `identificacion`, `nombres`, `apellidos`, `sexo`, `fecha_nacimiento`, `telefono`, `correo`, `direccion`, `representante` | `PERMISO_DENEGADO`, `CEDULA_INVALIDA`, `IDENTIFICACION_INVALIDA`, `TELEFONO_INVALIDO`, `PACIENTE_DUPLICADO`, `DATO_INVALIDO` |

| `orden`, `estudio`, `turno` | `select` | admin y recepción, todo; técnico, solo lo de su área (órdenes con algún estudio de su área). Datos del paciente: embeber `paciente_basico` (`select=*,paciente_basico(*)`); `paciente(*)` sale `null` para técnicos | — |
| `orden`, `estudio`, `turno` | escritura | nadie directo: `crear_orden` y las RPC de cobro/anulación | `PERMISO_DENEGADO` |
| `sesion_caja` | `select` | admin todas; recepción solo las suyas. Para la sesión de hoy use `caja_actual()` | — |
| `pago`, `recibo` | `select` | admin y recepción (técnicos: nada). Saldo de una orden = total − suma de `pago.monto` sin `anulado_at` | — |
| `devolucion` | `select` | admin y recepción (técnicos: nada). Una por pago de una orden anulada, con su método y monto, en la sesión de caja de quien anuló | — |
| `cierre_caja`, `conteo_denominacion`, `reapertura_caja` | `select` | admin todos; recepción, los de sus sesiones (técnicos: nada). El cierre vigente de una sesión es el de mayor `numero`; el arqueo de un cierre son sus 13 filas de `conteo_denominacion` (ordenar por `id`) | — |
| `sesion_caja`, `pago`, `recibo`, `devolucion`, `cierre_caja`, `conteo_denominacion`, `reapertura_caja` | escritura | nadie directo: `abrir_caja`, `registrar_pagos`, `anular_orden`, `cerrar_caja`, `reabrir_caja` | `PERMISO_DENEGADO` |
| `archivo_estudio` | `select` | admin todos; técnico, los de su área; recepción, solo de estudios `COMPLETADO`/`ENTREGADO`. Escritura solo con `registrar_archivo_estudio`. URL: Edge Function `url-archivo-estudio`. Ver [almacenamiento.md](almacenamiento.md) | — |
| `parametro_lab`, `rango_referencia` | `select` | todos los usuarios activos | — |
| `parametro_lab`, `rango_referencia` | `insert`, `update` | admin. No cambian: `servicio_id`, `codigo` y `tipo` del parámetro, ni `parametro_id` del rango | `PERMISO_DENEGADO`, `DUPLICADO`, `DATO_INVALIDO` |
| `plantilla_informe` | `select` | todos los autenticados | — |
| `plantilla_informe` | `insert`, `update` | admin y dueño (el área no cambia; se desactiva, no se borra) | `PERMISO_DENEGADO`, `DATO_INVALIDO` |
| `informe_imagen` | — | nadie directo: `guardar_informe_imagen`, `informe_imagen_estudio` y las RPC de corrección de informe | `PERMISO_DENEGADO` |
| `resultado_lab`, `correccion_informe` | — | nadie directo: `guardar_resultados`, `resultados_estudio` y las RPC de corrección | `PERMISO_DENEGADO` |
| `bandeja_estudio` (vista) | `select` | estudios de trabajo, sin `ANULADO` ni `ENTREGADO`; admin y recepción todos, técnico los de su área. Trae paciente, turno, `estado_pago` y `atrasado` | — |
| `estudio_atrasado` (vista) | `select` | lo mismo, solo los atrasados (sin completar y con `fecha_compromiso` vencida) | — |
| `turno_dia` (vista) | `select` | turnos de **hoy** (`app.hoy()`) de todas las áreas, atendidos o no; admin, dueño y recepción todos, técnico los de su área. Columnas: `id`, `turno`, `numero`, `area`, `fecha`, `hora`, `orden_id`, `orden_codigo`, `estado_pago`, `paciente_id`, `paciente_nombres`, `paciente_apellidos`, `paciente_identificacion`, `servicios` (text[]), `estudios`, `estudios_anulados`, `estado`. `estado` (por prioridad): `ANULADO` (todo el área anulada) › `POR_PAGAR` (orden `PENDIENTE`) › `EN_ATENCION` (algo `EN_PROCESO`/`POR_VALIDAR`) › `EN_ESPERA` (todo `PENDIENTE`) › `ENTREGADO` (todo `ENTREGADO`) › `LISTO` (todo `COMPLETADO`/`ENTREGADO`); una mezcla de `PENDIENTE` con terminados cuenta como `EN_ATENCION`. Los `ANULADO` sueltos no cuentan. Cola: `order=area,numero` | — |

| `insumo`, `proveedor` | `select` | todos los usuarios activos (incluye inactivos; filtrar `activo`) | — |
| `insumo`, `proveedor` | `insert`, `update` | admin. `insumo.controla_caducidad` no cambia si ya tiene lotes | `PERMISO_DENEGADO`, `DUPLICADO`, `DATO_INVALIDO`, `INSUMO_CON_LOTES` |
| `lote`, `movimiento_inventario` | `select` | todos los usuarios activos. Kardex de un lote: `movimiento_inventario?lote_id=eq.X&order=id` (`saldo_lote` = saldo tras el movimiento); de un insumo: `insumo_id=eq.X` | — |
| `lote`, `movimiento_inventario` | escritura | nadie directo: `ingresar_lote`, `salida_manual`, el consumo al iniciar un estudio y `anular_orden` (M4-02). Cada movimiento revisa la lista de reposición | `PERMISO_DENEGADO` |
| `receta_servicio` | `select` | todos los usuarios activos (filtrar `activo`). Receta de un servicio: `receta_servicio?servicio_id=eq.X&activo=is.true&select=*,insumo(*)`; servicios que usan un insumo: `insumo_id=eq.X&select=*,servicio(*)` | — |
| `receta_servicio` | `insert`, `update` | admin. Insert: `servicio_id`, `insumo_id`, `cantidad` (> 0, hasta 3 decimales, como `string`), `activo`. Update: solo `cantidad` y `activo` (para quitar un insumo: `activo = false`) | `PERMISO_DENEGADO`, `DUPLICADO`, `DATO_INVALIDO`, `INSUMO_NO_DISPONIBLE` |
| `autorizacion_lote_rojo` | `select` | todos los usuarios activos. Escritura solo con `autorizar_lote_rojo` | — |
| `faltante_consumo` | `select` | todos los usuarios activos. Escritura: el consumo al iniciar, `resolver_faltante` y `anular_orden` | — |
| `v_faltante_consumo` (vista) | `select` | faltantes con `orden_codigo`, `area`, `servicio_nombre`, insumo, `cantidad_requerida`, `cantidad` (lo que faltó), `causa` (`SIN_STOCK` / `LOTE_ROJO_SIN_AUTORIZAR`) y resolución. Pendientes: `resuelto=is.false` | — |
| `v_consumo_estudio` (vista) | `select` | por estudio e insumo: `cantidad_consumida` neta (consumo − reversión) y `cantidad_merma`. Para marcar los insumos usados al anular: `v_consumo_estudio?orden_id=eq.X&cantidad_consumida=gt.0` | — |
| `v_lote_semaforo` (vista) | `select` | todos los usuarios activos. Lotes con caducidad (sin genéricos): `dias_para_vencer`, `semaforo` (`VERDE`/`AMARILLO`/`ROJO`/`VENCIDO`), `icono`. Incluye lotes en 0: filtrar `cantidad_disponible=gt.0` | — |
| `v_stock_insumo` (vista) | `select` | todos los usuarios activos. `stock_total`, `stock_utilizable` (sin vencidos), `bajo_minimo`, `lotes_con_stock`, `proxima_caducidad`, `semaforo_proximo`, `icono_proximo` | — |
| `lista_reposicion` | `select` | todos los usuarios activos. Escritura: nadie directo (triggers del kardex, `marcar_reposicion_pedida`) | `PERMISO_DENEGADO` |
| `v_lista_reposicion` (vista) | `select` | todos los usuarios activos. Por fila: `codigo`, `nombre`, `unidad`, `area`, `estado` (`PENDIENTE`/`PEDIDO`/`RECIBIDO`), `stock_detectado`, `stock_actual`, `stock_minimo_actual`, `faltante`, fechas. Abiertos: `estado=in.(PENDIENTE,PEDIDO)` | — |

| `egreso` | `select` | admin todos; recepción, solo la caja chica de sus sesiones. Vigentes: `anulado_at=is.null`. Por rango: `fecha_pago=gte.X&fecha_pago=lte.Y`; de una sesión: `sesion_id=eq.X`. Con proveedor: `select=*,proveedor(nombre)` | — |
| `ingreso_extraordinario` | `select` | solo admin. Vigentes: `anulado_at=is.null`; por rango: `fecha` | — |
| `egreso`, `ingreso_extraordinario` | escritura | nadie directo: `registrar_egreso`, `anular_egreso`, `registrar_ingreso_extraordinario`, `anular_ingreso_extraordinario` | `PERMISO_DENEGADO` |
| `costo_insumo` | `select` | solo admin. Historial por insumo: `insumo_id=eq.X&order=vigente_desde.desc,id.desc`. Escritura: nadie directo (`registrar_costo_insumo`) | — |
| `notificacion` | `select` | admin y recepción (técnicos: nada). Outbox de correos al paciente: `tipo` (`TURNO`/`RESULTADO`), `estado` (`PENDIENTE`/`ENVIANDO`/`ENVIADA`/`FALLIDA`/`CANCELADA`), `intentos`, `ultimo_error`, `enviada_at`. De una orden: `orden_id=eq.X`. Escritura: nadie directo (triggers y `app.despachar_notificaciones`). Ver [notificaciones.md](notificaciones.md) | — |
| `perfil_examen`, `perfil_examen_servicio` | `select` | todos los usuarios activos (filtrar `activo`). Servicios de un perfil: `perfil_examen_servicio?perfil_id=eq.X&activo=is.true&select=*,servicio(*)`. Escritura: nadie directo (`guardar_perfil_examen`) | — |

`DELETE` no existe en ninguna tabla.

### RPC

Cada RPC nueva se documenta aquí: nombre, parámetros, retorno, roles y códigos de error.

#### `buscar_pacientes(p_texto text, p_limite int = 20) → paciente[]`

Búsqueda de ventanilla (RF-02, RNF-02) con un solo campo. Lectura; respeta la RLS (admin y recepción; para un técnico devuelve vacío: usa `paciente_basico`).

- Si `p_texto` es **una sola palabra con algún dígito** se busca por identificación: coincidencia exacta primero y luego por prefijo (así aparece también el menor `1710034065-1`). Si no hay coincidencias, se busca por nombre.
- Si no, por **apellidos y nombres**: sin distinguir mayúsculas, tildes ni ñ; todas las palabras deben aparecer, en cualquier orden.
- Menos de 2 caracteres → lista vacía. `p_limite` entre 1 y 100.
- Ejemplo: `supabase.rpc('buscar_pacientes', { p_texto: 'zambrano maría' }).select('*, edad')`.

Datos del paciente (validados en SQL, con el mensaje en español del código correspondiente):

| Campo                 | Regla                                                                                                                                                                                                                                                     |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tipo_identificacion` | `CEDULA` \| `PASAPORTE` \| `OTRO`                                                                                                                                                                                                                         |
| `identificacion`      | Se guarda sin espacios y en mayúsculas. CEDULA: 10 dígitos, provincia 01–24 o 30, tercer dígito 0–5, módulo 10. PASAPORTE: 5–20 letras/números. OTRO: letras, números y guiones (menor sin cédula: cédula del representante + `-1`, `-2`). Única por tipo |
| `telefono`            | **Obligatorio**. Celular `09XXXXXXXX` o internacional `+<código><número>`. Espacios, guiones y paréntesis se quitan                                                                                                                                       |
| `correo`              | Opcional; se guarda en minúsculas                                                                                                                                                                                                                         |
| `sexo`                | `F` \| `M`                                                                                                                                                                                                                                                |
| `fecha_nacimiento`    | Entre 1900-01-01 y hoy (Ecuador)                                                                                                                                                                                                                          |
| `edad`                | No se guarda. Campo calculado `edad` → `"35 años 2 meses"`, `"8 meses"`, `"12 días"`. En SQL: `app.edad(fecha_nacimiento)` → `(anios, meses)`                                                                                                             |

#### `crear_orden(p_paciente_id bigint, p_servicios bigint[], p_origen text = 'VENTANILLA', p_medico_solicitante text = null, p_adjunto_orden text = null, p_autorizacion_descuento uuid = null, p_medico_id bigint = null) → jsonb`

Crea en **una transacción** la orden, sus estudios (precio vigente congelado) y un turno por área del día (RF-06, RF-07, RF-08, RNF-04). Roles: admin, recepción. La orden nace con `estado_pago = 'PENDIENTE'`; el cobro es de M1-04.

- `p_servicios`: ids de `servicio` activos, de 1 a 50, sin repetir. El orden de la lista es el orden de los estudios.
- `p_origen`: `VENTANILLA` | `EXTERNA` (sin distinguir mayúsculas). `p_medico_solicitante` y `p_adjunto_orden` (ruta en Storage) son opcionales.
- `p_medico_id` (opcional, TITA-242): médico del catálogo (`medico`). Si se fusionó con otro se usa el vigente; si está desactivado falla `ESTADO_INVALIDO`. Sin id, `p_medico_solicitante` en texto se enlaza al médico de la misma clave (sin tildes, mayúsculas ni «Dr.») o lo crea. `orden.medico_solicitante` conserva el texto. La respuesta incluye `medico_id`.
- `p_autorizacion_descuento` (opcional, TITA-194): token de `autorizar_descuento`. La orden nace con ese descuento, su motivo y el Admin como autorizador, **en la misma transacción**. El token se valida antes de consumir el número de orden y los turnos: si no sirve (no existe, está vencido o ya usado, o es de otro cajero), no se crea nada ni avanza ningún contador.
- Devuelve:

```json
{
  "orden_id": 45,
  "codigo": "ORD-000031",
  "fecha": "2026-11-28",
  "subtotal": 28.0,
  "descuento": 0,
  "total": 28.0,
  "estado_pago": "PENDIENTE",
  "turnos": [
    { "area": "ECO", "numero": 31, "codigo": "ECO-031" },
    { "area": "LAB", "numero": 31, "codigo": "LAB-031" }
  ]
}
```

Los montos llegan como número JSON: conviértalos con `aMonto()`. Ejemplo: `supabase.rpc('crear_orden', { p_paciente_id: 12, p_servicios: [3, 18] })`.

| Error                     | Cuándo                                                                       |
| ------------------------- | ---------------------------------------------------------------------------- |
| `PERMISO_DENEGADO`        | el usuario no es admin ni recepción                                          |
| `NO_ENCONTRADO`           | el paciente no existe                                                        |
| `DATO_INVALIDO`           | sin servicios, más de 50, repetidos, o un origen o texto inválido            |
| `SERVICIO_NO_DISPONIBLE`  | algún servicio no existe o está inactivo                                     |
| `DESCUENTO_NO_AUTORIZADO` | `p_autorizacion_descuento` no existe, venció, ya se usó o es de otro usuario |
| `DATO_INVALIDO`           | el descuento autorizado es mayor que el subtotal                             |

**Adjunto de la orden (`p_adjunto_orden`)**: bucket de Storage `adjuntos-orden`, **privado** (acceso solo por URL firmada, `createSignedUrl`). Solo PDF, JPG, PNG o WEBP de hasta 5 MB. La ruta debe ser `<uid del usuario>/<uuid>.<ext>` y la genera el sistema (`src/features/ordenes/adjunto.ts`), nunca el nombre del archivo. Storage rechaza otros tipos, tamaños o rutas al subir; un trigger de `orden` rechaza (`DATO_INVALIDO`) rutas con otro formato, que no existan en el bucket o cuya carpeta no sea la del usuario que crea la orden (`auth.uid()`). La extensión debe coincidir con el tipo MIME del archivo (`.pdf` ↔ `application/pdf`, `.jpg`/`.jpeg` ↔ `image/jpeg`, `.png` ↔ `image/png`, `.webp` ↔ `image/webp`): si no coincide, Storage rechaza la subida. Sin UPDATE ni DELETE para los usuarios. Solo admin y recepción suben y leen. Los adjuntos que ninguna orden usa se borran pasadas 24 h ([adjuntos-huerfanos.md](adjuntos-huerfanos.md)); un adjunto que usa una orden no se puede borrar.

#### `autorizar_descuento(p_descuento numeric, p_motivo text, p_para_usuario uuid) → jsonb`

Descuento autorizado (P-12, TITA-194). Rol: **solo admin**. El frontend inicia sesión con el usuario y la clave del Admin en un cliente aparte (`clienteTemporal`) y llama a esta RPC **antes** de crear la orden. Con una clave incorrecta no hay token y no se crea nada.

- `p_descuento`: mayor que 0, con hasta 2 decimales, como `string`. Que no supere el subtotal lo comprueba `crear_orden`.
- `p_motivo`: obligatorio, hasta 300 caracteres. Se normalizan los espacios.
- `p_para_usuario`: id del cajero (admin o recepción activo) que creará la orden. Solo él puede usar el token.
- Devuelve `{ "autorizacion": "<uuid>", "expira_at": "..." }`. El token es de **un solo uso** y vale **10 minutos**. En la BD solo se guarda su SHA-256 (`app.autorizacion_descuento`, auditada). Las vencidas o usadas se purgan cada hora (TITA-197); su historial queda en `audit_log`.

| Error              | Cuándo                                                                    |
| ------------------ | ------------------------------------------------------------------------- |
| `PERMISO_DENEGADO` | quien llama no es admin                                                   |
| `DATO_INVALIDO`    | monto 0 o inválido, sin motivo, o `p_para_usuario` no es un cajero activo |

`aplicar_descuento` (M1-04) sigue disponible para cambiar el descuento de una orden ya creada sin pagos. La pantalla de nueva orden ya no la usa.

#### `abrir_caja(p_fondo_inicial numeric) → jsonb`

Abre la sesión de caja del usuario en la jornada de hoy (RF-18, P-14). Roles: admin, recepción. Una por cajero y día. Envíe el monto como `string` (`"50.00"`).

Devuelve `{ "sesion_id": 3, "jornada": "2026-12-02", "fondo_inicial": 50.0, "estado": "ABIERTA", "abierta_at": "..." }`.

| Error              | Cuándo                                           |
| ------------------ | ------------------------------------------------ |
| `PERMISO_DENEGADO` | el usuario no es admin ni recepción              |
| `DATO_INVALIDO`    | fondo nulo, negativo o con más de 2 decimales    |
| `CAJA_YA_ABIERTA`  | ya abrió su caja hoy (incluye doble clic)        |
| `CAJA_CERRADA`     | ya cerró su caja hoy (la reabre el admin, M2-01) |

#### `caja_actual() → jsonb | null`

Sesión de caja del usuario hoy, o `null` si no la abrió: `{ sesion_id, jornada, fondo_inicial, estado, abierta_at, puede_cobrar }`. Sirve para decidir si mostrar "Abrir caja" o el cobro. Roles: admin, recepción.

#### `registrar_pagos(p_orden_id bigint, p_pagos jsonb) → jsonb`

Cobra una orden en **una transacción** con uno o varios pagos (RF-14, RF-15, RF-16, P-09). Roles: admin, recepción, **con su caja abierta hoy**. Se puede cobrar en varias llamadas (abonos); la orden sigue `PENDIENTE` hasta cubrir el total y entonces pasa a `PAGADO` y se emite el recibo.

```ts
await llamarRpc('registrar_pagos', {
  p_orden_id: 45,
  p_pagos: [
    { metodo: 'EFECTIVO', monto: '10.00' },
    { metodo: 'TRANSFERENCIA', monto: '20.00', referencia: 'BCO-123456' },
  ],
})
```

- `metodo`: `EFECTIVO` | `TRANSFERENCIA` (sin distinguir mayúsculas). `monto` > 0 con hasta 2 decimales (mejor como `string`). `referencia` obligatoria en transferencias, hasta 100 caracteres.
- Máximo 10 pagos por llamada. Lista vacía solo si el saldo ya es 0 (orden con descuento del 100 %).
- Devuelve (`recibo` es `null` mientras la orden siga `PENDIENTE`; `pagos` trae solo los de esta llamada):

```json
{
  "orden_id": 45,
  "codigo": "ORD-000031",
  "estado_pago": "PAGADO",
  "total": 30.0,
  "pagado": 30.0,
  "saldo": 0.0,
  "pagos": [
    { "id": 7, "metodo": "EFECTIVO", "monto": 10.0, "referencia": null },
    { "id": 8, "metodo": "TRANSFERENCIA", "monto": 20.0, "referencia": "BCO-123456" }
  ],
  "recibo": {
    "recibo_id": 5,
    "numero": "REC-000005",
    "total": 30.0,
    "proveedor_fiscal": "INTERNO",
    "ref_fiscal": null,
    "emitido_at": "..."
  }
}
```

| Error                  | Cuándo                                                      |
| ---------------------- | ----------------------------------------------------------- |
| `PERMISO_DENEGADO`     | el usuario no es admin ni recepción                         |
| `CAJA_NO_ABIERTA`      | no tiene su caja abierta hoy: _"Abra la caja primero."_     |
| `NO_ENCONTRADO`        | la orden no existe                                          |
| `ORDEN_PAGADA`         | la orden ya está pagada                                     |
| `ORDEN_ANULADA`        | la orden está anulada                                       |
| `REFERENCIA_REQUERIDA` | una transferencia sin referencia                            |
| `PAGO_EXCEDE_SALDO`    | los pagos superan el saldo (el mensaje incluye el saldo)    |
| `DATO_INVALIDO`        | lista vacía o no válida, método o monto inválido, más de 10 |

#### `aplicar_descuento(p_orden_id bigint, p_descuento numeric, p_motivo text = null) → jsonb`

Aplica (o quita, con `0`) el descuento de una orden (P-12). **Solo admin**, que queda como autorizador; recepción no puede (el admin lo aplica desde su sesión antes del cobro). Devuelve `{ orden_id, codigo, subtotal, descuento, descuento_motivo, total, estado_pago }`.

| Error              | Cuándo                                                                         |
| ------------------ | ------------------------------------------------------------------------------ |
| `PERMISO_DENEGADO` | el usuario no es admin                                                         |
| `NO_ENCONTRADO`    | la orden no existe                                                             |
| `ORDEN_PAGADA`     | la orden ya está pagada                                                        |
| `ORDEN_ANULADA`    | la orden está anulada                                                          |
| `ORDEN_CON_PAGOS`  | la orden ya tiene pagos sin anular                                             |
| `DATO_INVALIDO`    | descuento negativo, mayor que el subtotal o con más de 2 decimales; sin motivo |

#### `cuadre_caja(p_sesion_id bigint) → jsonb`

Cuadre en vivo de una sesión, para la pantalla de arqueo (RF-20). Roles: admin (cualquier sesión), recepción (solo las suyas; otra → `NO_ENCONTRADO`). Devuelve:

```json
{
  "sesion_id": 12,
  "cajero_id": "…",
  "cajero": "Nombre",
  "jornada": "2026-12-03",
  "estado": "ABIERTA",
  "abierta_at": "…",
  "cerrada_at": null,
  "fondo_inicial": 50.0,
  "pagos_efectivo": 120.0,
  "pagos_transferencia": 30.0,
  "devoluciones_efectivo": 20.0,
  "devoluciones_transferencia": 0.0,
  "egresos_efectivo": 0.0,
  "ingresos_efectivo": 0.0,
  "efectivo_esperado": 150.0,
  "cantidad_pagos": 3,
  "cantidad_devoluciones": 1
}
```

`efectivo_esperado = fondo_inicial + pagos_efectivo − devoluciones_efectivo − egresos_efectivo + ingresos_efectivo`. `egresos_efectivo` = caja chica sin anular; `ingresos_efectivo` = ingresos extraordinarios en efectivo sin anular (M5-01). La diferencia en vivo se calcula en el frontend con `restar(contado, efectivo_esperado)`; la oficial la guarda `cerrar_caja`.

#### `cerrar_caja(p_sesion_id bigint, p_conteo jsonb, p_observacion text = null) → jsonb`

Cierra una sesión `ABIERTA` o `REABIERTA` con el arqueo por denominación (RF-19, RF-20). Roles: recepción (la suya), admin (cualquiera). Espera a que termine cualquier cobro en curso; después nadie más registra movimientos en la sesión.

- `p_conteo`: `[{ "tipo": "BILLETE" | "MONEDA", "denominacion": "20", "cantidad": 3 }]`. Billetes 100, 50, 20, 10, 5, 2, 1; monedas 1, 0.50, 0.25, 0.10, 0.05, 0.01. Las denominaciones no enviadas cuentan 0; cada una una sola vez; `cantidad` entera de 0 a 100000.
- `p_observacion`: opcional, hasta 300 caracteres (p. ej. explicación del faltante).
- Devuelve el mismo objeto que `cuadre_caja` (con `estado: "CERRADA"`) más:

```json
{
  "cierre_id": 7,
  "numero": 1,
  "efectivo_contado": 148.0,
  "diferencia": -2.0,
  "resultado": "FALTANTE",
  "observacion": "Faltan dos dólares",
  "conteo": [
    { "tipo": "BILLETE", "denominacion": 100.0, "cantidad": 1, "subtotal": 100.0 },
    "… 13 filas"
  ]
}
```

`resultado`: `FALTANTE` (diferencia < 0), `SOBRANTE` (> 0) o `CUADRA`. Para reimprimir el reporte de un cierre: leer `cierre_caja` y su `conteo_denominacion`.

| Error              | Cuándo                                                                                                              |
| ------------------ | ------------------------------------------------------------------------------------------------------------------- |
| `PERMISO_DENEGADO` | el usuario no es admin ni recepción                                                                                 |
| `NO_ENCONTRADO`    | la sesión no existe o es de otro cajero (recepción)                                                                 |
| `CAJA_CERRADA`     | la sesión ya está cerrada                                                                                           |
| `DATO_INVALIDO`    | conteo no es una lista, denominación inexistente o repetida, cantidad no entera o fuera de rango, observación > 300 |

Después del cierre, `registrar_pagos` responde `CAJA_NO_ABIERTA`, `abrir_caja` responde `CAJA_CERRADA` y cualquier escritura de pagos o devoluciones de esa sesión se rechaza con `CAJA_CERRADA` (trigger).

#### `reabrir_caja(p_sesion_id bigint, p_motivo text) → jsonb`

Reabre una sesión `CERRADA` (RF-21). **Solo admin**, motivo obligatorio (hasta 300 caracteres). Queda en `reapertura_caja` y en `audit_log`. La sesión pasa a `REABIERTA`: si es de hoy, su cajero puede volver a cobrar y cerrarla otra vez (nuevo cierre con `numero` + 1; el anterior se conserva). Devuelve `{ sesion_id, jornada, estado, reapertura_id, cierre_id, motivo, reabierta_at }`.

| Error              | Cuándo                       |
| ------------------ | ---------------------------- |
| `PERMISO_DENEGADO` | el usuario no es admin       |
| `DATO_INVALIDO`    | motivo vacío o de más de 300 |
| `NO_ENCONTRADO`    | la sesión no existe          |
| `ESTADO_INVALIDO`  | la sesión no está cerrada    |

#### `registrar_archivo_estudio` y `acceder_archivo_estudio`

Archivos de estudios (M3-02): ver [almacenamiento.md](almacenamiento.md) (parámetros, roles y errores).

#### `cambiar_estado(p_estudio_id bigint, p_estado text) → jsonb`

Cambia el estado de un estudio (RF-11). `p_estado`: `EN_PROCESO` (iniciar, o devolver desde `POR_VALIDAR` para corregir), `POR_VALIDAR` (LAB: parámetros obligatorios completos; ECO, RX y DEN: al menos un archivo en `archivo_estudio` **o** un informe redactado con conclusión) o `ENTREGADO`. `COMPLETADO` va por `validar_estudio` y `ANULADO` por `anular_orden`. Roles: admin; técnico del área; recepción, solo `ENTREGADO`. Devuelve `{ estudio_id, estado, iniciado_at, entregado_at }`.

| Error                    | Cuándo                                                                   |
| ------------------------ | ------------------------------------------------------------------------ |
| `PERMISO_DENEGADO`       | rol no permitido, o técnico de otra área                                 |
| `NO_ENCONTRADO`          | el estudio no existe                                                     |
| `DATO_INVALIDO`          | `p_estado` no es uno de los tres                                         |
| `PAGO_PENDIENTE`         | se inicia un estudio de una orden sin el pago completo                   |
| `RESULTADOS_INCOMPLETOS` | a `POR_VALIDAR` sin todos los parámetros obligatorios o sin ningún valor |
| `ARCHIVOS_FALTANTES`     | a `POR_VALIDAR` un estudio de ECO, RX o DEN sin archivo ni informe       |
| `TRANSICION_INVALIDA`    | el estado actual no lo permite                                           |
| `ESTUDIO_ANULADO`        | el estudio está anulado                                                  |

#### `guardar_resultados(p_estudio_id bigint, p_resultados jsonb) → jsonb`

Crea o corrige resultados de un estudio `EN_PROCESO`, o de la corrección en borrador de un informe firmado, todo o nada (RF-10, RF-41). Roles: admin y técnico del área; en una corrección, solo técnico del área con registro profesional (`REGISTRO_PROFESIONAL_REQUERIDO`). **Cada llamada queda en `acceso_expediente`** (`resultado:<estudio_id>`).

- `p_resultados`: de 1 a 200 `{ "codigo": "HGB", "valor": "13.2", "origen": "MANUAL", "equipo": null }`. `origen` es opcional (`MANUAL`); con `EQUIPO`, `equipo` es obligatorio. `codigo` es `parametro_lab.codigo`. Los parámetros no enviados no cambian; un `valor` vacío borra el anterior.
- `valor` viaja como `string`. Numéricos: coma o punto decimal, sin separador de miles y con un máximo de `decimales`. Admite un límite de detección: `<0.5`, `>1000` (se guarda y se devuelve así, normalizado: `< 0,5` → `<0.5`). Solo `<` y `>`.
- En una corrección, guardar un valor (aunque sea el mismo) lo recalcula con el catálogo y los datos actuales del paciente.
- Devuelve **solo los parámetros enviados** que tienen fila (un vacío sin valor previo no devuelve nada): `[{ "codigo": "HGB", "valor": "13.2", "fuera_rango": true, "bandera": "BAJO" }]`. `bandera`: `BAJO` | `ALTO` | `ANORMAL` | `null`. `fuera_rango` es `null` si no hay un rango aplicable **o si no se puede saber** (p. ej. `<80` con rango 70–100): `null` nunca es normal.
- Errores: `PERMISO_DENEGADO`, `NO_ENCONTRADO`, `DATO_INVALIDO` (el mensaje nombra el parámetro), `RESULTADOS_NO_EDITABLES`, `ESTUDIO_ANULADO`.

#### `validar_estudio(p_estudio_id bigint) → jsonb`

Firma un estudio `POR_VALIDAR` y lo pasa a `COMPLETADO` (RF-13). Vale para todas las áreas; si el estudio de imagen tiene informe redactado (`informe_imagen`), lo firma con la misma firma. **Solo un técnico del área** con `registro_profesional`; puede ser quien ingresó los valores (P-17). Devuelve `{ estudio_id, estado, validado_at, validado_nombre, validado_registro }`. Errores: `PERMISO_DENEGADO`, `NO_ENCONTRADO`, `REGISTRO_PROFESIONAL_REQUERIDO`, `TRANSICION_INVALIDA`, `ESTUDIO_ANULADO`, `INFORME_INCOMPLETO` (el borrador del informe no tiene conclusión).

#### `resultados_estudio(p_estudio_id bigint) → jsonb`

`resultados_estudio(p_estudio_id bigint, p_version int = null) → jsonb`. Única vía para leer resultados: para el formulario, el informe PDF y la reimpresión. Sin `p_version`, la versión firmada vigente (o la única, antes de firmar); con `p_version`, esa versión, incluido el borrador de una corrección. **Cada llamada queda en `acceso_expediente`** (`resultado:<estudio_id>`, o `resultado:<estudio_id>:v<n>` con `p_version`). Roles: admin; técnico del área; recepción, solo la versión vigente de un estudio `COMPLETADO` o `ENTREGADO` (si no, `RESULTADOS_NO_DISPONIBLES`); su lista `versiones` trae solo la vigente. Otros errores: `PERMISO_DENEGADO`, `NO_ENCONTRADO` (estudio o versión).

Devuelve `{ estudio_id, estado, version, version_vigente, version_borrador, motivo_correccion, validado_at, validado_nombre, validado_registro, versiones, parametros }`. La firma (`validado_*`) y `motivo_correccion` son los de la versión devuelta. `version_borrador` es el número de la corrección abierta (o `null`): sirve para avisar a Recepción de que hay una corrección en curso. `versiones` lista las firmadas `[{ version, motivo, validado_at, validado_nombre, validado_registro }]`, de la 1 a la última; los números descartados no aparecen y puede haber saltos. Cada parámetro trae `codigo`, `nombre`, `tipo`, `decimales`, `opciones`, `obligatorio`, `unidad`, `rango_minimo`, `rango_maximo`, `rango_texto`, `valor`, `fuera_rango`, `bandera`, `origen` y `equipo`, en el orden del informe. Antes de validar, y en el borrador de una corrección, incluye los que faltan (`valor: null`); en una versión firmada, solo los que tienen valor.

#### Informes de Ecografía, Rayos X y Dental (TITA-253)

Informe redactado dentro del sistema con una plantilla editable (`plantilla_informe`: `area`, `servicio_id` opcional, `nombre`, `titulo`, `secciones` = `[{ titulo, texto }]` y `conclusion`). Es **opcional**: un estudio puede completarse solo con archivos. Lo redacta el técnico del área (o el dueño y el admin) y se firma con `validar_estudio`, con la misma firma y el mismo registro profesional del laboratorio. Una firmada no se modifica: se corrige con una versión nueva, y la anterior sigue visible. Los campos por rellenar de una plantilla se marcan con `___`. Todo lo que lee un informe **queda en `acceso_expediente`** (`informe:<estudio_id>`).

- `guardar_informe_imagen(p_estudio_id, p_plantilla_id, p_titulo, p_secciones jsonb, p_conclusion) → jsonb`: crea el borrador (versión 1, estudio `EN_PROCESO`) o edita el borrador en curso, también el de una corrección. `p_plantilla_id` puede ser `null`. Roles: admin, dueño y técnico del área. Errores: `PERMISO_DENEGADO`, `DATO_INVALIDO` (título, 1 a 30 secciones, conclusión de hasta 4000 caracteres; plantilla de otra área; estudio de laboratorio), `RESULTADOS_NO_EDITABLES`, `ESTUDIO_ANULADO`.
- `informe_imagen_estudio(p_estudio_id, p_version int = null) → jsonb`: `{ estudio_id, estado, informe, borrador, versiones }`. `informe` es la versión firmada vigente (o la pedida); `borrador` es el borrador en curso y **nunca** lo recibe Recepción; `versiones` lista las firmadas, la más nueva primero. Recepción solo lee estudios `COMPLETADO` o `ENTREGADO` (`RESULTADOS_NO_DISPONIBLES`).
- `iniciar_correccion_informe(p_estudio_id, p_motivo)`, `firmar_correccion_informe(p_estudio_id)` y `descartar_correccion_informe(p_estudio_id)`: igual que las del laboratorio. Iniciar y firmar exigen un técnico del área con `registro_profesional`; el motivo es obligatorio (hasta 300 caracteres). Errores: `PERMISO_DENEGADO`, `DATO_INVALIDO`, `ESTADO_INVALIDO` (no hay informe firmado, ya hay una corrección en curso, o no hay ninguna), `INFORME_INCOMPLETO` (falta la conclusión), `REGISTRO_PROFESIONAL_REQUERIDO`.
- El enlace de resultados del paciente (`descargar_resultado`) devuelve el informe firmado vigente con `tipo: 'IMAGEN'` (título, secciones, conclusión, firma).

#### `historial_paciente(p_paciente_id bigint, p_area text = null, p_desde date = null, p_hasta date = null) → jsonb`

Historial clínico unificado (RF-05, RF-39): órdenes del paciente, la más reciente primero (incluidas las anuladas), cada una con sus estudios `{ id, servicio, area, estado, fecha_compromiso, iniciado_at, validado_at, validado_nombre, entregado_at, tiene_resultados, tiene_informe, archivos: [{ id, nombre_original, tipo_mime, created_at }] }`. `p_area` filtra por área; `p_desde`/`p_hasta` por la fecha de la orden. **Cada llamada queda en `acceso_expediente`** (`historial`). Roles: admin y recepción; el técnico solo ve los estudios de su área. `tiene_resultados` es `true` para informes de laboratorio firmados de un estudio `COMPLETADO`/`ENTREGADO`, para todo rol que ve el estudio, Recepción incluida `tiene_informe` es `true` para estudios de ECO, RX o DEN con informe redactado y firmado (se lee con `informe_imagen_estudio`). (El detalle del laboratorio se lee con `resultados_estudio`; los archivos, con `url-archivo-estudio`). Errores: `PERMISO_DENEGADO`, `NO_ENCONTRADO` (paciente), `DATO_INVALIDO` (área inexistente o rango de fechas invertido).

#### `iniciar_correccion(p_estudio_id bigint, p_motivo text) → jsonb`

Abre un borrador de corrección de un informe de laboratorio firmado (`COMPLETADO` o `ENTREGADO`), como copia exacta de la versión vigente. El estado del estudio no cambia. **Solo un técnico del área con `registro_profesional`**; ni el admin ni Recepción. `p_motivo`: obligatorio, hasta 300 caracteres. Devuelve `{ estudio_id, version, motivo }`. Se edita con `guardar_resultados` y se lee con `resultados_estudio(estudio, version)`.

| Error                            | Cuándo                                                                        |
| -------------------------------- | ----------------------------------------------------------------------------- |
| `PERMISO_DENEGADO`               | no es técnico, o es de otra área                                              |
| `REGISTRO_PROFESIONAL_REQUERIDO` | el técnico no tiene registro profesional                                      |
| `DATO_INVALIDO`                  | motivo vacío o de más de 300 caracteres                                       |
| `ESTADO_INVALIDO`                | el informe no está firmado, ya hay una corrección abierta, o no tiene valores |
| `ESTUDIO_ANULADO`                | el estudio está anulado                                                       |
| `NO_ENCONTRADO`                  | el estudio no existe                                                          |

#### `firmar_correccion(p_estudio_id bigint) → jsonb`

Firma el borrador, que pasa a ser la versión vigente. Mismos roles que `iniciar_correccion`; puede firmar quien la editó. Devuelve `{ estudio_id, version, validado_at, validado_nombre, validado_registro }`. Errores: los de `iniciar_correccion`, más `ESTADO_INVALIDO` (no hay corrección abierta), `RESULTADOS_INCOMPLETOS` (quedó sin valor un obligatorio que la versión vigente tenía, o ningún valor) y `RESULTADOS_DESACTUALIZADOS` (cambió el sexo o la fecha de nacimiento del paciente: vuelva a guardar todos los valores).

#### `descartar_correccion(p_estudio_id bigint) → jsonb`

Descarta el borrador; queda registrado y su número no se reutiliza. Mismos roles. Devuelve `{ estudio_id, version }`. Errores: `PERMISO_DENEGADO`, `REGISTRO_PROFESIONAL_REQUERIDO`, `ESTADO_INVALIDO`, `ESTUDIO_ANULADO`, `NO_ENCONTRADO`.

#### `crear_enlace_resultado(p_orden_id bigint) → jsonb`

Admin o Recepción (M6-02). Crea un enlace seguro a los resultados de la orden, válido 7 días, y devuelve `{ token, expira_at }`. El token (64 hexadecimales) **solo se ve esta vez**: en la base queda su hash SHA-256. La URL pública es `<app>/#/r/<token>` (`urlEnlaceResultado` en `src/features/resultados-paciente/api.ts`). Errores: `PERMISO_DENEGADO`, `NO_ENCONTRADO`, `ORDEN_ANULADA`, `SIN_RESULTADOS_LISTOS` (ningún estudio `COMPLETADO` o `ENTREGADO`).

#### RPC públicas del enlace de resultados (rol `anon`)

`estado_enlace_resultado(p_token)`, `abrir_enlace_resultado(p_token, p_fecha_nacimiento)` y `descargar_resultado(p_token, p_fecha_nacimiento, p_estudio_id, p_archivo_id = null)`. Las usa la Edge Function `resultados-paciente` con la anon key (un usuario con sesión no las puede llamar). No lanzan errores de negocio: devuelven `{ estado }` (`OK`, `NO_ENCONTRADO`, `VENCIDO`, `BLOQUEADO`, `FECHA_INCORRECTA`, `NO_DISPONIBLE`) para que el contador de intentos se guarde. Contrato completo en [enlace-resultados.md](enlace-resultados.md).

#### `ingresar_lote(p_insumo_id bigint, p_proveedor_id bigint, p_cantidad numeric, p_numero_lote text = null, p_fecha_caducidad date = null, p_motivo text = null) → jsonb`

Solo admin. Ingreso de mercadería: si el insumo controla caducidad exige número de lote y caducidad futura; si ya existe ese lote con la misma caducidad, suma a él. Si no controla caducidad, no se envían lote ni fecha: va al lote genérico del insumo. Registra una `ENTRADA` en el kardex con el proveedor. Cantidad > 0 con hasta 3 decimales (enviar como `string`).

Devuelve `{ lote_id, movimiento_id, insumo_id, numero_lote, fecha_caducidad, cantidad_disponible, semaforo }`.

Errores: `PERMISO_DENEGADO`, `DATO_INVALIDO`, `INSUMO_NO_DISPONIBLE`, `PROVEEDOR_NO_DISPONIBLE`, `LOTE_VENCIDO`, `LOTE_CADUCIDAD_DISTINTA`.

#### `salida_manual(p_lote_id bigint, p_cantidad numeric, p_motivo text, p_tipo text = 'SALIDA_MANUAL') → jsonb`

Admin (cualquier insumo) o técnico (solo insumos de su área; los generales, con `area` NULL, solo el admin). `p_tipo`: `SALIDA_MANUAL` o `MERMA` (p. ej. descarte de un lote vencido). Motivo obligatorio. Nunca deja el lote en negativo.

Devuelve `{ movimiento_id, lote_id, insumo_id, tipo, cantidad, cantidad_disponible }` (`cantidad` negativa).

Errores: `PERMISO_DENEGADO`, `DATO_INVALIDO`, `NO_ENCONTRADO`, `STOCK_INSUFICIENTE`.

#### Consumo por receta al iniciar un estudio (M4-02, sin RPC propia)

`cambiar_estado(estudio, 'EN_PROCESO')` desde `PENDIENTE` descuenta la receta del servicio en la misma transacción (P-23, RNF-04). Por cada insumo activo de la receta, FEFO: lotes con stock que **vencen antes primero**; entran los 🟢, 🟡, el lote genérico y los 🔴 **autorizados**; los 🔴 sin autorizar y los vencidos nunca. Si no alcanza, se consume lo que hay y lo que falta queda en `faltante_consumo` (alerta): **la atención no se bloquea**. Volver de `POR_VALIDAR` a `EN_PROCESO` no consume otra vez. Para avisar al técnico, consulte `v_faltante_consumo?estudio_id=eq.X` después de iniciar.

#### `autorizar_lote_rojo(p_lote_id bigint, p_motivo text) → jsonb`

Solo admin. Autoriza que el consumo automático use un lote 🔴 (vence en 1–14 días), con motivo (hasta 300). No se revoca; un lote vencido no se consume aunque esté autorizado.

Devuelve `{ autorizacion_id, lote_id, insumo_id, numero_lote, fecha_caducidad, motivo, autorizado_at }`.

Errores: `PERMISO_DENEGADO`, `DATO_INVALIDO`, `NO_ENCONTRADO`, `LOTE_VENCIDO`, `LOTE_NO_ROJO` (verde, amarillo o genérico), `LOTE_YA_AUTORIZADO`.

#### `resolver_faltante(p_faltante_id bigint, p_nota text) → jsonb`

Solo admin. Marca un faltante como resuelto con una nota (hasta 300). No mueve stock (si se repuso a mano, registre la salida con `salida_manual`). Los faltantes de un estudio anulado se resuelven solos.

Devuelve `{ faltante_id, resuelto, resuelto_at, nota_resolucion }`.

Errores: `PERMISO_DENEGADO`, `DATO_INVALIDO`, `NO_ENCONTRADO`, `FALTANTE_RESUELTO`.

#### `marcar_reposicion_pedida(p_id bigint) → jsonb`

Solo admin. Pasa una fila de `lista_reposicion` de `PENDIENTE` a `PEDIDO` (guarda fecha y quién). Pasa sola a `RECIBIDO` cuando se ingresa un lote del insumo (`ingresar_lote`).

Devuelve `{ id, insumo_id, estado, pedido_at }`.

Errores: `PERMISO_DENEGADO`, `NO_ENCONTRADO`, `TRANSICION_INVALIDA` (ya no está `PENDIENTE`).

#### `revisar_lista_reposicion() → integer`

Solo admin. Agrega a la lista los insumos activos bajo su mínimo que no tengan fila abierta, p. ej. porque un lote venció sin que hubiera movimiento. Idempotente; devuelve cuántos agregó. Llamarla al abrir el panel de alertas (M4-06) antes de leer `v_lista_reposicion`.

Errores: `PERMISO_DENEGADO`.

#### `registrar_egreso(p_categoria text, p_concepto text, p_monto numeric, p_forma_pago text = 'EFECTIVO', p_fecha_pago date = null, p_proveedor_id bigint = null, p_comprobante text = null, p_ruc text = null) → jsonb`

Registra un egreso (RF-23, RF-24). Monto > 0 con hasta 2 decimales (como `string`); concepto hasta 200.

- `CAJA_CHICA`: admin o recepción. Solo `EFECTIVO`. Sale de la caja abierta de hoy de quien registra y **baja el efectivo esperado** del cuadre; `fecha_pago` = hoy (se ignora el parámetro).
- `GASTOS_FIJOS`, `INSUMOS_REACTIVOS`, `MANTENIMIENTO`: solo admin. Sin sesión: **no tocan la caja diaria** aunque sean en efectivo. `p_fecha_pago` no futura (por defecto hoy).
- `p_proveedor_id` opcional y activo; `p_comprobante` hasta 60; `p_ruc` 13 dígitos.

Devuelve `{ id, categoria, concepto, monto, forma_pago, comprobante, ruc, proveedor_id, proveedor, fecha_pago, sesion_id, anulado_at, motivo_anulacion, created_at }`.

Errores: `PERMISO_DENEGADO` (recepción con otra categoría, técnicos), `DATO_INVALIDO`, `CAJA_NO_ABIERTA` (caja chica sin caja abierta hoy), `PROVEEDOR_NO_DISPONIBLE`.

#### `anular_egreso(p_egreso_id bigint, p_motivo text) → jsonb`

Anula con motivo (hasta 300). Admin: cualquier egreso. Recepción: solo su caja chica de su sesión de hoy. Una caja chica anulada deja de restar en el cuadre. Devuelve el egreso (mismo formato).

Errores: `PERMISO_DENEGADO`, `DATO_INVALIDO`, `NO_ENCONTRADO` (no existe o, para recepción, no es su caja chica), `ANULACION_SOLO_ADMIN` (recepción, día anterior), `CAJA_CERRADA` (su sesión está cerrada: el admin la reabre primero), `ESTADO_INVALIDO` (ya anulado).

#### `registrar_ingreso_extraordinario(p_concepto text, p_monto numeric, p_forma_pago text = 'EFECTIVO', p_fecha date = null, p_referencia text = null) → jsonb`

Solo admin (RF-22). `EFECTIVO`: entra por la caja abierta de hoy del admin y sube el efectivo esperado; `fecha` = hoy; sin referencia. `TRANSFERENCIA`: `p_referencia` obligatoria (hasta 100), sin sesión, `p_fecha` no futura (por defecto hoy).

Devuelve `{ id, concepto, monto, forma_pago, referencia, fecha, sesion_id, anulado_at, motivo_anulacion, created_at }`.

Errores: `PERMISO_DENEGADO`, `DATO_INVALIDO`, `CAJA_NO_ABIERTA`, `REFERENCIA_REQUERIDA`.

#### `anular_ingreso_extraordinario(p_ingreso_id bigint, p_motivo text) → jsonb`

Solo admin, con motivo. Devuelve el ingreso (mismo formato). Errores: `PERMISO_DENEGADO`, `DATO_INVALIDO`, `NO_ENCONTRADO`, `CAJA_CERRADA`, `ESTADO_INVALIDO` (ya anulado).

#### `estado_resultados(p_desde date, p_hasta date) → jsonb`

Estado de resultados en base a caja (RF-25, P-26) de las jornadas de Ecuador `[p_desde, p_hasta]` (ambas incluidas). Solo admin. Para "mes en curso" el frontend envía el primer y el último día del mes (o hoy) en hora Ecuador. Devuelve:

```json
{
  "desde": "2026-12-01",
  "hasta": "2026-12-31",
  "ingresos": { "cobros": 500.0, "devoluciones": 20.0, "extraordinarios": 30.0, "total": 510.0 },
  "egresos": {
    "GASTOS_FIJOS": 120.0,
    "INSUMOS_REACTIVOS": 50.0,
    "MANTENIMIENTO": 25.0,
    "CAJA_CHICA": 5.0,
    "total": 200.0
  },
  "utilidad_neta": 310.0,
  "cantidad_cobros": 3,
  "cantidad_devoluciones": 1,
  "cantidad_extraordinarios": 1
}
```

`ingresos.total = cobros − devoluciones + extraordinarios`; `utilidad_neta = ingresos.total − egresos.total`. Las cuatro categorías de egreso siempre vienen (en 0 si no hubo). Sin anulados. El consumo de inventario no entra (P-27): ver `costo_consumo`. Montos con 2 decimales (tratarlos como `string`/decimal, §5).

Errores: `PERMISO_DENEGADO`, `DATO_INVALIDO` (falta una fecha o `p_desde > p_hasta`).

#### `panel_negocio(p_desde date, p_hasta date) → jsonb`

Panel del negocio (TITA-235). **Solo lectura.** Admin y dueño (recepción y técnico → `PERMISO_DENEGADO`). Jornadas de Ecuador `[p_desde, p_hasta]`, hasta dos años. Todos los montos y porcentajes vienen calculados del servidor (montos con 2 decimales como `string`/decimal, §5; porcentajes con 1 decimal): el cliente solo los muestra.

```json
{
  "desde": "2020-05-10",
  "hasta": "2020-05-10",
  "anterior": { "desde": "2020-05-09", "hasta": "2020-05-09" },
  "generado_at": "…",
  "cifras": {
    "ingresos": { "actual": 74.0, "anterior": 30.0, "diferencia": 44.0, "porcentaje": 146.7 },
    "egresos": { "actual": 20.0, "anterior": 7.0, "diferencia": 13.0, "porcentaje": 185.7 },
    "utilidad": { "…": "…" },
    "estudios": { "…": "…" },
    "ordenes": { "…": "…" },
    "ticket_promedio": { "…": "…" }
  },
  "estado_resultados": { "…": "igual a estado_resultados(p_desde, p_hasta)" },
  "ingresos_por_area": [
    { "area": "LAB", "nombre": "Laboratorio", "monto": 10.0, "porcentaje": 13.5 },
    { "area": "ECO", "…": "…" },
    { "area": "RX", "…": "…" },
    { "area": "DEN", "…": "…" },
    { "area": "OTROS", "nombre": "Otros ingresos", "monto": 5.0, "porcentaje": 6.8 }
  ],
  "tendencia": {
    "granularidad": "dia",
    "puntos": [{ "fecha": "2020-05-10", "hasta": "2020-05-10", "ingresos": 74.0, "estudios": 4 }]
  },
  "top_servicios": {
    "por_monto": [
      {
        "servicio_id": 1,
        "codigo": "ECO-ABD",
        "nombre": "…",
        "area": "ECO",
        "cantidad": 1,
        "monto": 30.0
      }
    ],
    "por_cantidad": ["…"]
  },
  "formas_pago": [
    {
      "metodo": "EFECTIVO",
      "cobros": 54.0,
      "cantidad_cobros": 3,
      "devoluciones": 10.0,
      "extraordinarios": 0.0,
      "neto": 44.0,
      "porcentaje": 59.5
    },
    { "metodo": "TRANSFERENCIA", "…": "…" }
  ],
  "egresos_por_categoria": [
    { "categoria": "GASTOS_FIJOS", "monto": 20.0, "cantidad": 1, "porcentaje": 100.0 },
    "…"
  ],
  "control": {
    "descuentos": { "monto": 6.0, "cantidad": 1 },
    "anulaciones": { "monto": 10.0, "cantidad": 1 },
    "devoluciones": { "monto": 10.0, "cantidad": 1 },
    "pagos_anulados": { "monto": 0.0, "cantidad": 0 },
    "arqueos": {
      "cierres": 1,
      "con_diferencia": 1,
      "faltante": 84.0,
      "sobrante": 0.0,
      "neto": -84.0,
      "detalle": [
        { "sesion_id": 1, "jornada": "…", "cajero": "…", "diferencia": -84.0, "cerrado_at": "…" }
      ]
    },
    "cajas_abiertas": [
      {
        "sesion_id": 2,
        "cajero": "…",
        "jornada": "…",
        "estado": "ABIERTA",
        "abierta_at": "…",
        "de_dias_anteriores": false
      }
    ]
  },
  "pacientes": { "atendidos": 2, "nuevos": 1, "recurrentes": 1 },
  "operacion": {
    "estudios_por_area": [
      {
        "area": "LAB",
        "nombre": "Laboratorio",
        "pendientes": 0,
        "en_proceso": 0,
        "por_validar": 0,
        "listos_entrega": 0,
        "atrasados": 0
      },
      "…"
    ],
    "inventario": {
      "lotes_vencidos": 1,
      "lotes_por_vencer": 4,
      "reposicion_pendiente": 2,
      "reposicion_pedida": 1,
      "bajo_minimo": 3,
      "faltantes": 0
    }
  }
}
```

Reglas:

- **Cuadre**: `cifras.ingresos/egresos/utilidad.actual` salen de `estado_resultados` del mismo rango (base caja). La suma de `ingresos_por_area[].monto` y la de `formas_pago[].neto` son exactamente `cifras.ingresos.actual`.
- **Ingresos por área**: cada pago (y cada devolución, en negativo) se reparte entre las áreas de su orden en proporción al precio de sus estudios **vigentes** (el descuento queda prorrateado); los `ANULADO` no reciben parte, salvo que lo estén todos (orden anulada): entonces se usan sus áreas originales para que el monto no se pierda; el centavo sobrante va al área con mayor resto. `OTROS` = ingresos extraordinarios. Las cuatro áreas y `OTROS` siempre vienen, en este orden.
- **Periodo anterior** (`anterior`): si `p_desde` es día 1, los mismos días N meses antes (N = meses del rango; fin de mes → fin de mes): mes → mes anterior, mes en curso → mismos días del mes anterior, año → año anterior. Si no, los mismos días justo antes (hoy → ayer, semana → semana anterior). `porcentaje` es `null` si el valor anterior es 0.
- **Estudios atendidos / órdenes / ticket / top**: estudios no anulados de órdenes `PAGADO` cuya jornada (`orden.fecha`) cae en el rango. `ticket_promedio = Σ orden.total / órdenes` (con descuento). El top usa el precio del estudio en la orden (antes de descuento; los descuentos van en `control`).
- **Tendencia**: por día hasta 92 días; por mes (`granularidad: "mes"`, cada punto con su `fecha`–`hasta`) si el rango es más largo.
- **Control**: descuentos de órdenes no anuladas del periodo; anulaciones y pagos anulados por fecha de anulación; arqueos = cierre vigente (el de mayor número) de cada sesión cerrado en el periodo (`faltante` y `sobrante` en positivo; `detalle` = hasta 10 cierres con diferencia, el más reciente primero). `cajas_abiertas` es la situación **actual** (`ABIERTA` o `REABIERTA`), no depende del periodo.
- **Pacientes**: con órdenes no anuladas en el periodo; `nuevo` si su primera orden no anulada cae en el periodo.
- **Operación**: situación actual (no depende del periodo). `atrasados` = sin completar con `fecha_compromiso` vencida. Inventario: lotes con stock 🔴/🟡 (`lotes_por_vencer`) o ⛔ (`lotes_vencidos`), lista de reposición, insumos activos bajo mínimo y faltantes sin resolver.

Errores: `PERMISO_DENEGADO`, `DATO_INVALIDO` (falta una fecha, `p_desde > p_hasta` o más de dos años).

#### `costo_consumo(p_desde date, p_hasta date) → jsonb`

Reporte **informativo** (no entra al P&G) del costo de los insumos usados en las jornadas `[p_desde, p_hasta]`. Solo admin. Devuelve:

```json
{
  "desde": "2026-12-01",
  "hasta": "2026-12-31",
  "costo_total": 6.0,
  "insumos_sin_costo": 1,
  "lineas": [
    {
      "insumo_id": 3,
      "codigo": "REA-GLU",
      "nombre": "…",
      "unidad": "prueba",
      "categoria": "REACTIVO",
      "cantidad_consumo": 8.0,
      "cantidad_merma": 1.0,
      "cantidad_salida_manual": 3.0,
      "costo_consumo": 4.0,
      "costo_merma": 0.5,
      "costo_salida_manual": 1.5,
      "costo_total": 6.0,
      "sin_costo": false
    }
  ]
}
```

`cantidad_consumo` = consumo neto por estudios (`CONSUMO − REVERSION`). `CONSUMO`, `MERMA` y `SALIDA_MANUAL` se valoran al costo vigente en su jornada (`costo_insumo`); una `REVERSION`, al costo de los `CONSUMO` que revierte (mismo estudio, insumo y lote; promedio ponderado), así un consumo revertido neta 0 aunque el costo cambie entre medio (una `REVERSION` sin `CONSUMO` enlazado usa el costo de su jornada). `sin_costo = true` si algún movimiento de la línea no tenía costo registrado (ese movimiento vale `NULL` y no suma al costo, cuenta como 0): mostrar un aviso para registrar el costo. Líneas ordenadas por `codigo`.

Errores: `PERMISO_DENEGADO`, `DATO_INVALIDO`.

#### `registrar_costo_insumo(p_insumo_id bigint, p_costo_unitario numeric, p_vigente_desde date = null, p_nota text = null) → jsonb`

Solo admin. Registra el costo unitario (USD por unidad del insumo, > 0, hasta 4 decimales, como `string`) desde `p_vigente_desde` (no futura; por defecto hoy). No sobrescribe: un cambio o una corrección es otra fila; a igual fecha manda la última. `p_nota` opcional (hasta 200; p. ej. número de factura).

Devuelve `{ id, insumo_id, costo_unitario, vigente_desde, nota, created_at }`.

Errores: `PERMISO_DENEGADO`, `NO_ENCONTRADO` (insumo), `DATO_INVALIDO`.

#### Datos del centro (TITA-241)

Una sola fila (`public.datos_centro`, `id = 1`) con el membrete de los impresos. La leen los cuatro roles (RLS: usuario activo); solo admin y dueño la cambian, y solo con la RPC. Arranca con el nombre «Ecoimagen Rocafuerte» y el resto vacío.

##### `datos_centro() → jsonb`

Pública: también `anon` (el inicio de sesión y la página del enlace de resultados la usan; es lo que va impreso en cada recibo). Devuelve `{ nombre_comercial, razon_social, ruc, direccion, telefonos, correo, logo_ruta, logo_mono_ruta, updated_at }`; los opcionales sin dato son `null`.

##### `actualizar_datos_centro(p_nombre_comercial text, p_razon_social text = null, p_ruc text = null, p_direccion text = null, p_telefonos text = null, p_correo text = null, p_logo_ruta text = null) → jsonb`

Solo admin y dueño. Reemplaza todos los datos: un opcional vacío o `null` queda sin dato (y `p_logo_ruta = null` quita el logo). Recorta espacios y guarda el correo en minúsculas. Límites: nombre 1–80, razón social 120, RUC 13 dígitos, dirección 160, teléfonos 60, correo 120. `p_logo_ruta` es `logo/<uuid>.png`, ya subido al bucket `centro` junto con `logo/<uuid>-mono.png`. Queda en auditoría. Devuelve lo mismo que `datos_centro()`.

Errores: `PERMISO_DENEGADO`, `DATO_INVALIDO` (el mensaje dice qué campo; también si falta alguno de los dos PNG del logo).

**Logo.** Bucket **público** `centro`: solo `image/png`, hasta 512 KB, rutas `logo/<uuid>.png` y `logo/<uuid>-mono.png`. Suben admin y dueño (política INSERT); sin UPDATE ni DELETE. El navegador convierte el PNG, JPG o SVG elegido (hasta 2 MB) a esos dos PNG de hasta 600 px, a color (A4) y en blanco y negro (80 mm): un SVG nunca se guarda ni se sirve tal cual. En la instalación local el logo lo sirve el Storage del centro, sin internet (`src/features/centro/api.ts`).

#### `guardar_perfil_examen(p_id bigint, p_nombre text, p_servicios bigint[], p_activo boolean = true) → jsonb`

Roles: admin y dueño. Crea (`p_id` null) o edita un perfil de exámenes y deja sus servicios exactamente como `p_servicios` (1 a 50, sin repetir; los que salen quedan con `activo = false`). Devuelve `{id, nombre, activo, servicios}`.
Errores: `PERMISO_DENEGADO`, `DATO_INVALIDO` (nombre vacío o > 80, lista vacía, repetidos), `NO_ENCONTRADO` (perfil o servicio inexistente), `DUPLICADO` (nombre ya usado), `SERVICIO_NO_DISPONIBLE` (agregar un servicio desactivado).

#### `expandir_perfil_examen(p_perfil_id bigint) → jsonb`

Roles: admin, dueño y recepción. Lo que se agrega a la orden al elegir un perfil: `{perfil_id, nombre, servicios: [{id, codigo, nombre, area, precio, tiempo_entrega}], omitidos: [{id, codigo, nombre}]}`. `servicios` son solo los activos, con el precio vigente; `omitidos` son los desactivados, para avisar ("X no se agregó porque está desactivado"). Luego la orden se crea con `crear_orden(p_servicios)` como siempre; el usuario puede quitar servicios uno a uno antes.
Errores: `PERMISO_DENEGADO`, `PERFIL_NO_DISPONIBLE` (perfil inexistente o desactivado).

### Edge Functions

#### `url-archivo-estudio` (`POST`, JWT obligatorio)

URL firmada de 60 s para un archivo de estudio, después de registrar el acceso en `acceso_expediente`. Body, respuesta y errores: ver [almacenamiento.md](almacenamiento.md). En el frontend: `urlArchivoEstudio()` de `src/lib/almacenamiento.ts`.

#### `enviar-notificaciones` (`POST`, sin JWT, solo la base de datos)

No la llama el frontend: la invoca `app.despachar_notificaciones()` (pg_cron + pg_net) con la cabecera `x-notificaciones-secreto`. Body: `{ "id", "tipo": "TURNO"|"RESULTADO", "destinatario", "datos": { "paciente", "orden", "fecha", "turnos"?, "servicio"?, "area"? } }`. Respuestas: `200 { enviada, id_proveedor }`, `422 { message }` (rechazo definitivo), `503 { message }` (reintentar), `401`/`405`/`500`. Ver [notificaciones.md](notificaciones.md).

#### `admin-usuarios` (`POST`, JWT obligatorio, admin o dueño activo)

Body JSON (un objeto). Respuesta OK: `{ "id": "<uuid>" }`. Error: `{ "message": "<español>", "hint": "<CODIGO>" }`.

| `accion`                 | Campos                                                                                    | Notas                                                                                                                                                                          |
| ------------------------ | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `crear`                  | `correo`, `clave` (≥ 8), `nombre`, `rol`, `area`, `registro_profesional`                  | Si falla el perfil, se borra el usuario de Auth y queda en el log                                                                                                              |
| `editar`                 | `id`, `nombre`, `rol`, `area`, `registro_profesional`; opcionales `correo`, `clave` (≥ 8) | Nadie cambia su propio rol. `clave` a otra persona cierra sus sesiones y vence su PIN. Cambiar `correo` o `clave` exige sesión con contraseña (no PIN) y queda en la auditoría |
| `activar` / `desactivar` | `id`                                                                                      | También bloquea o libera el login en Auth; nadie se desactiva                                                                                                                  |

La base exige lo mismo a los `PATCH`/`POST` directos sobre `perfil_usuario`: con una sesión de PIN no se cambia `rol` ni `activo` ni se crea un perfil (`42501`, `REQUIERE_CONTRASENA`). Si el cambio de `correo` o `clave` falla, la función retira su aviso (`retirar_anuncio_cambio_acceso`).

Las escrituras en `perfil_usuario` (incluidas las compensaciones) usan un cliente service role con el header `x-actor-id` = id del admin que llama, para que la auditoría registre al actor (ver `docs/convenciones-bd.md` §9). `area` y `registro_profesional` se guardan recortados; vacíos o solo espacios → `null`. `rol` ∈ `admin`, `dueno`, `recepcion`, `tecnico` (el técnico necesita `area`). El dueño no puede crear, modificar, (des)activar ni asignar cuentas `admin` (`403`); la base lo exige además en un trigger, junto con «queda al menos un admin activo».

| Estado | `hint`                | Cuándo                                                                                                                                                                                                |
| ------ | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 400    | `DATO_INVALIDO`       | Body que no es un objeto JSON, campos inválidos, acción desconocida                                                                                                                                   |
| 401    | `SESION_EXPIRADA`     | JWT ausente o vencido                                                                                                                                                                                 |
| 403    | `REQUIERE_CONTRASENA` | `crear`, `activar`, `desactivar`, o `editar` que cambie `rol`, `correo` o `clave`, desde una sesión que no se abrió con contraseña (claim `amr`, p. ej. cambio por PIN). No se escribe nada           |
| 403    | `PERMISO_DENEGADO`    | El llamante no es admin ni dueño activo, intenta cambiarse a sí mismo, el dueño toca una cuenta admin o se quedaría sin admin activo                                                                  |
| 404    | `NO_ENCONTRADO`       | El `id` no existe                                                                                                                                                                                     |
| 405    | `DATO_INVALIDO`       | Método distinto de `POST`                                                                                                                                                                             |
| 409    | `DUPLICADO`           | Ya existe un usuario con ese correo                                                                                                                                                                   |
| 500    | `DESCONOCIDO`         | Error inesperado (queda en el log de la función)                                                                                                                                                      |
| 500    | `DESCONOCIDO`         | Falló el bloqueo/desbloqueo en Auth; se revierte `activo` y queda en el log. Si la reversión también falla, el mensaje indica que el perfil y el login quedaron desalineados y pide repetir la acción |

#### `anunciar_cambio_acceso(p_id uuid, p_correo boolean, p_clave boolean) → void`

Solo `service_role` (la usa `admin-usuarios`, con `x-actor-id`, antes de cambiar en Auth). Un trigger en `auth.users` agrega a `audit_log` una fila `UPDATE` de `public.perfil_usuario` por cada campo cambiado (`despues.correo_cambiado` o `despues.contrasena_cambiada`), con el actor anunciado; un cambio de correo sin anuncio (panel de Supabase, SQL) queda sin actor. Una contraseña nueva escrita por Auth sin anuncio se rechaza: el panel de Supabase y la API de administración no la cambian por sí solos (el SQL directo sí, y no queda auditado). No guarda el correo ni la contraseña. Errores: `ACTOR_REQUERIDO`, `DATO_INVALIDO` (no se indicó ningún cambio), `NO_ENCONTRADO`.

#### Cambio directo en Auth (`PUT /auth/v1/user`)

La base rechaza cambiar el correo o la contraseña por esta vía, con cualquier sesión (Auth responde `500`). Solo cambian por `admin-usuarios`. Tampoco funciona la recuperación de contraseña por correo de Auth, que la app no usa.

#### `eliminar_usuario(p_id uuid, p_solo_revisar boolean = false) → jsonb`

Admin o dueño (el dueño no sobre cuentas admin; nadie sobre sí mismo). Devuelve `{ "eliminado": bool, "historial": ["órdenes", "inicios de sesión", …] }`. Solo borra (perfil y usuario de Auth, en una transacción, con registro en auditoría) si ninguna columna uuid de `public`/`app` apunta a la cuenta. Borrar exige una sesión abierta con contraseña (`p_solo_revisar` no). Errores: `PERMISO_DENEGADO`, `REQUIERE_CONTRASENA`, `NO_ENCONTRADO`.

#### `correos_usuarios() → (id, correo)`

Admin o dueño: correo de inicio de sesión de cada cuenta. `revocar_sesiones_usuario(p_id)` y `correo_en_uso(p_correo, p_id)` son solo para la service role (`service_role` tiene `grant` explícito sobre `perfil_usuario`).

#### `anular_orden(p_orden_id bigint, p_motivo text, p_insumos_usados jsonb) → jsonb`

También existe sin `p_insumos_usados` (equivale a `[]`).

Anula una orden con motivo en **una transacción** (RF-17, P-11, RNF-07). Nada se borra.

- **Recepción**: solo con **su caja abierta hoy**, solo órdenes **del día** (`orden.fecha` = hoy en Ecuador), sin pagos en una caja ya cerrada o de otro día, y con todos los estudios sin iniciar (`PENDIENTE`).
- **Admin**: siempre, aunque haya estudios iniciados. Solo necesita su caja abierta si la orden tiene pagos que devolver (el dinero sale de una caja).
- Técnicos: nunca (`PERMISO_DENEGADO`).
- Efectos: la orden pasa a `ANULADO` con `motivo_anulacion`, `anulado_por` y `anulado_at`; sus estudios pasan a `ANULADO`; el recibo vigente se anula **conservando su número** (P-15); por cada pago vigente se crea una `devolucion` (mismo método y monto) en la sesión de caja de quien anula. Los pagos **no** se anulan: la devolución es el movimiento que los compensa (arqueo de M2-01: efectivo esperado = … − devoluciones en efectivo).
- `p_motivo`: obligatorio, hasta 300 caracteres; se recortan y se unifican los espacios.
- **Insumos** (M4-02, P-11): lo que consumieron los estudios iniciados vuelve **a su mismo lote** (`REVERSION`). Los pares de `p_insumos_usados` (`[{ "estudio_id": 12, "insumo_id": 3 }]`, sacados de `v_consumo_estudio`) se marcan como usados: además de la reversión se registra una `MERMA` por la misma cantidad, así que no vuelven al stock. Un par que el estudio no consumió → `DATO_INVALIDO`. Los faltantes pendientes de esos estudios se resuelven.
- Devuelve:

```json
{
  "orden_id": 45,
  "codigo": "ORD-000031",
  "estado_pago": "ANULADO",
  "anulado_at": "...",
  "motivo_anulacion": "Paciente desistió",
  "recibo_anulado": "REC-000005",
  "devoluciones": [
    { "id": 1, "pago_id": 7, "metodo": "EFECTIVO", "monto": 10.0 },
    { "id": 2, "pago_id": 8, "metodo": "TRANSFERENCIA", "monto": 20.0 }
  ],
  "total_devuelto": 30.0,
  "insumos": {
    "revertidos": [{ "estudio_id": 12, "insumo_id": 3, "lote_id": 8, "cantidad": 1 }],
    "mermas": []
  }
}
```

`recibo_anulado` es `null` si la orden no tenía recibo (sin pagar o con abono parcial). En el frontend: `anularOrden()` de `src/features/ordenes/api.ts`.

| Error                  | Cuándo                                                                                               |
| ---------------------- | ---------------------------------------------------------------------------------------------------- |
| `PERMISO_DENEGADO`     | el usuario no es admin ni recepción                                                                  |
| `DATO_INVALIDO`        | motivo vacío o de más de 300 caracteres                                                              |
| `CAJA_NO_ABIERTA`      | recepción sin su caja abierta hoy; admin sin caja abierta y con pagos que devolver                   |
| `NO_ENCONTRADO`        | la orden no existe                                                                                   |
| `ORDEN_ANULADA`        | la orden ya estaba anulada                                                                           |
| `ESTUDIO_INICIADO`     | recepción intenta anular una orden con algún estudio iniciado (en proceso o más): la anula el admin  |
| `ANULACION_SOLO_ADMIN` | recepción intenta anular una orden de un día anterior: la anula el admin                             |
| `CAJA_CERRADA`         | recepción intenta anular una orden cobrada en una caja ya cerrada (o de otro día): la anula el admin |

#### `ordenes_paciente(p_paciente_id bigint, p_limite int = 20) → jsonb`

Órdenes más recientes de un paciente, **incluidas las anuladas**, para su ficha. Roles: admin, recepción. `p_limite` entre 1 y 100. Cada elemento:

```json
{
  "orden_id": 45,
  "codigo": "ORD-000031",
  "fecha": "2026-12-02",
  "created_at": "...",
  "total": 30.0,
  "estado_pago": "ANULADO",
  "pagado": 30.0,
  "devuelto": 30.0,
  "recibo": "REC-000005",
  "estudios": [{ "id": 3, "servicio": "Hematología", "area": "LAB", "estado": "ANULADO" }],
  "anulacion": {
    "anulado_at": "...",
    "motivo": "Paciente desistió",
    "anulado_por": "Nombre del usuario"
  }
}
```

`recibo` es el vigente o, si se anuló, el último anulado. `anulacion` es `null` en las órdenes vigentes. `anulado_por` es el nombre (recepción no puede leer perfiles ajenos). Errores: `PERMISO_DENEGADO`, `DATO_INVALIDO`.

### Médicos solicitantes (TITA-242)

Tabla `medico` (nombres, especialidad, teléfono, institución, activo; `clave` normalizada única entre los vigentes). Solo se escribe con RPC; admin, dueño y recepción la leen. Toda alta, edición y fusión queda en `audit_log`.

| RPC                                                                                               | Roles                         | Qué hace                                                                                                                       |
| ------------------------------------------------------------------------------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `crear_medico(p_nombres, p_especialidad, p_telefono, p_institucion) → jsonb`                      | admin, dueño, recepción       | Crea el médico o devuelve el existente de la misma clave (`creado: false`). `ESTADO_INVALIDO` si el existente está desactivado |
| `actualizar_medico(p_id, p_nombres, p_especialidad, p_telefono, p_institucion, p_activo) → jsonb` | admin, dueño                  | Edita o desactiva. `DUPLICADO` si el nombre choca con otro (hay que fusionar)                                                  |
| `fusionar_medicos(p_origen_id, p_destino_id, p_motivo) → jsonb`                                   | admin, dueño                  | Reasigna las órdenes del duplicado al destino y lo desactiva. `{origen_id, destino_id, ordenes_reasignadas}`                   |
| `buscar_medicos(p_texto, p_limite = 10, p_incluir_inactivos = false)`                             | admin, dueño, recepción (RLS) | Autocompletar: sin tildes ni «Dr.»; primero los que empiezan con el texto                                                      |
| `reporte_medicos(p_desde, p_hasta)`                                                               | admin, dueño                  | Por médico: órdenes, estudios e ingresos cobrados por área (reparto del Panel, sin anuladas). `medico_id` NULL = «Sin médico»  |
