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

| Código                    | Origen                                  | Mensaje por defecto                                                                                            |
| ------------------------- | --------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `PERMISO_DENEGADO`        | `42501`                                 | No tiene permisos para realizar esta operación.                                                                |
| `DATO_INVALIDO`           | `22023`, `22P02`, `23502`, `23514`, ... | Algún dato no es válido. Revise la información ingresada.                                                      |
| `NO_ENCONTRADO`           | `PGRST116`, `P0002` con hint            | No se encontró el registro solicitado.                                                                         |
| `DUPLICADO`               | `23505`                                 | Ya existe un registro con esos datos.                                                                          |
| `EN_USO`                  | `23503`                                 | El registro está relacionado con otros datos y no se puede modificar de esa forma.                             |
| `ESTADO_INVALIDO`         | SQL (hint)                              | La operación no se puede realizar en el estado actual del registro.                                            |
| `CEDULA_INVALIDA`         | SQL `22023` (paciente)                  | La cédula no es válida. Revise que tenga 10 dígitos y que el último (verificador) sea correcto.                |
| `IDENTIFICACION_INVALIDA` | SQL `22023` (paciente)                  | La identificación no es válida.                                                                                |
| `TELEFONO_INVALIDO`       | SQL `22023` (paciente)                  | El teléfono debe ser un celular de 10 dígitos que empiece con 09, o un número internacional que empiece con +. |
| `PACIENTE_DUPLICADO`      | SQL `P0001` (paciente)                  | Ya existe un paciente registrado con esa identificación.                                                       |
| `SERVICIO_NO_DISPONIBLE`  | SQL `P0001` (crear_orden)               | Uno o más servicios ya no están disponibles. Actualice la lista de servicios e intente de nuevo.               |
| `CREDENCIALES_INVALIDAS`  | Supabase Auth                           | Correo o contraseña incorrectos.                                                                               |
| `SESION_EXPIRADA`         | `PGRST301-303`, Auth 401                | Su sesión expiró. Vuelva a iniciar sesión.                                                                     |
| `SIN_CONEXION`            | red, `AuthRetryableFetchError`          | No se pudo conectar con el servidor. Verifique la red del centro e intente de nuevo.                           |
| `TIEMPO_AGOTADO`          | `57014`                                 | La operación tardó demasiado. Intente de nuevo.                                                                |
| `CONFIGURACION`           | cliente                                 | El sistema no está configurado correctamente. Avise al administrador.                                          |
| `DESCONOCIDO`             | cualquier otro                          | Ocurrió un error inesperado. Intente de nuevo; si persiste, avise al administrador.                            |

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

#### `crear_orden(p_paciente_id bigint, p_servicios bigint[], p_origen text = 'VENTANILLA', p_medico_solicitante text = null, p_adjunto_orden text = null) → jsonb`

Crea en **una transacción** la orden, sus estudios (precio vigente congelado) y un turno por área del día (RF-06, RF-07, RF-08, RNF-04). Roles: admin, recepción. La orden nace con `estado_pago = 'PENDIENTE'`; el cobro es de M1-04.

- `p_servicios`: ids de `servicio` activos, de 1 a 50, sin repetir. El orden de la lista es el orden de los estudios.
- `p_origen`: `VENTANILLA` | `EXTERNA` (sin distinguir mayúsculas). `p_medico_solicitante` y `p_adjunto_orden` (ruta en Storage) son opcionales.
- Devuelve:

```json
{
  "orden_id": 45,
  "codigo": "ORD-000031",
  "fecha": "2026-11-28",
  "subtotal": 28.0,
  "total": 28.0,
  "estado_pago": "PENDIENTE",
  "turnos": [
    { "area": "ECO", "numero": 31, "codigo": "ECO-031" },
    { "area": "LAB", "numero": 31, "codigo": "LAB-031" }
  ]
}
```

Los montos llegan como número JSON: conviértalos con `aMonto()`. Ejemplo: `supabase.rpc('crear_orden', { p_paciente_id: 12, p_servicios: [3, 18] })`.

| Error                    | Cuándo                                                            |
| ------------------------ | ----------------------------------------------------------------- |
| `PERMISO_DENEGADO`       | el usuario no es admin ni recepción                               |
| `NO_ENCONTRADO`          | el paciente no existe                                             |
| `DATO_INVALIDO`          | sin servicios, más de 50, repetidos, o un origen o texto inválido |
| `SERVICIO_NO_DISPONIBLE` | algún servicio no existe o está inactivo                          |

### Edge Functions

#### `admin-usuarios` (`POST`, JWT obligatorio, solo admin activo)

Body JSON (un objeto). Respuesta OK: `{ "id": "<uuid>" }`. Error: `{ "message": "<español>", "hint": "<CODIGO>" }`.

| `accion`                 | Campos                                                                   | Notas                                                             |
| ------------------------ | ------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| `crear`                  | `correo`, `clave` (≥ 8), `nombre`, `rol`, `area`, `registro_profesional` | Si falla el perfil, se borra el usuario de Auth y queda en el log |
| `editar`                 | `id`, `nombre`, `rol`, `area`, `registro_profesional`                    | Nadie cambia su propio rol                                        |
| `activar` / `desactivar` | `id`                                                                     | También bloquea o libera el login en Auth; nadie se desactiva     |

Las escrituras en `perfil_usuario` (incluidas las compensaciones) usan un cliente service role con el header `x-actor-id` = id del admin que llama, para que la auditoría registre al actor (ver `docs/convenciones-bd.md` §9). `area` y `registro_profesional` se guardan recortados; vacíos o solo espacios → `null`. `rol` ∈ `admin`, `recepcion`, `tecnico` (el técnico necesita `area`).

| Estado | `hint`             | Cuándo                                                                                                                                                                                                |
| ------ | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 400    | `DATO_INVALIDO`    | Body que no es un objeto JSON, campos inválidos, acción desconocida                                                                                                                                   |
| 401    | `SESION_EXPIRADA`  | JWT ausente o vencido                                                                                                                                                                                 |
| 403    | `PERMISO_DENEGADO` | El llamante no es admin activo, o intenta cambiarse a sí mismo                                                                                                                                        |
| 404    | `NO_ENCONTRADO`    | El `id` no existe                                                                                                                                                                                     |
| 405    | `DATO_INVALIDO`    | Método distinto de `POST`                                                                                                                                                                             |
| 409    | `DUPLICADO`        | Ya existe un usuario con ese correo                                                                                                                                                                   |
| 500    | `DESCONOCIDO`      | Error inesperado (queda en el log de la función)                                                                                                                                                      |
| 500    | `DESCONOCIDO`      | Falló el bloqueo/desbloqueo en Auth; se revierte `activo` y queda en el log. Si la reversión también falla, el mensaje indica que el perfil y el login quedaron desalineados y pide repetir la acción |
