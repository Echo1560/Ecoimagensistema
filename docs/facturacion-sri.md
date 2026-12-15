# Facturación electrónica: contrato del adaptador fiscal (SRI)

M7-01 (RF-40, RNF-12). Este documento explica qué tiene que implementar un desarrollador para conectar la facturación electrónica del SRI, o de un proveedor que la intermedie, **sin cambiar el flujo de caja**. Hoy solo existe el adaptador `INTERNO`, que emite el recibo interno sin IVA (P-13) y no envía nada a nadie.

No incluye la integración real con el SRI: no hay firma electrónica, ni XML, ni llamadas a los servicios web.

## 1. Dónde está el punto de extensión

Todo está en `supabase/migrations/20261202180000_caja_pagos_recibo.sql` (M1-04). Las pruebas están en `supabase/tests/31_adaptador_fiscal_test.sql` (este issue) y en `08_caja_pagos_recibo_test.sql`.

| Función                                          | Qué hace                                                                                                                                                       |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `app.proveedor_fiscal() → text`                  | Proveedor vigente. Hoy devuelve `'INTERNO'`. Es la única "configuración" del adaptador.                                                                        |
| `app.emitir_comprobante(orden, sesion) → recibo` | Valida la orden, numera e inserta el recibo y llama al adaptador del proveedor vigente. Guarda la referencia que devuelva el adaptador en `recibo.ref_fiscal`. |
| `app.comprobante_interno(recibo) → text`         | Adaptador `INTERNO`: devuelve `NULL` (no hay referencia externa).                                                                                              |

```mermaid title="Cobro y emisión del comprobante"
sequenceDiagram
  participant UI as Recepción (frontend)
  participant RP as public.registrar_pagos
  participant EC as app.emitir_comprobante
  participant AD as Adaptador (INTERNO / SRI_*)
  UI->>RP: pagos de la orden
  RP->>RP: inserta pagos; si cubren el total, orden = PAGADO
  RP->>EC: (orden, sesión de caja)
  EC->>EC: valida; inserta recibo REC-000123
  EC->>AD: recibo ya numerado
  AD-->>EC: ref_fiscal o NULL
  EC-->>RP: recibo (con ref_fiscal)
  RP-->>UI: { ..., recibo: { numero, proveedor_fiscal, ref_fiscal } }
```

Todo ocurre en **una sola transacción**: si el adaptador lanza un error, se deshace el cobro entero (no quedan pagos, la orden sigue `PENDIENTE` y no se gasta el número `REC-`). Las pruebas lo comprueban.

## 2. Interfaz

### `app.emitir_comprobante(p_orden_id bigint, p_sesion_id bigint) → public.recibo`

- `SECURITY DEFINER`, `search_path = ''`. **No** la ejecutan `authenticated` ni `anon`: solo la llama `public.registrar_pagos`, dentro de su transacción. Si otra RPC necesita emitir (por ejemplo, una reemisión), debe llamarla igual, desde el servidor.
- Precondiciones (errores con `raise ... using hint`; ver `docs/contratos.md` §4):

| Situación                               | SQLSTATE | `hint`                          | Mensaje                                                                             |
| --------------------------------------- | -------- | ------------------------------- | ----------------------------------------------------------------------------------- |
| La orden no existe                      | `P0002`  | `NO_ENCONTRADO`                 | No se encontró la orden.                                                            |
| La orden no está `PAGADO`               | `P0001`  | `ESTADO_INVALIDO`               | Solo se emite el recibo de una orden pagada.                                        |
| Ya tiene un recibo vigente              | `P0001`  | `ESTADO_INVALIDO`               | La orden ya tiene un recibo emitido.                                                |
| El proveedor vigente no tiene adaptador | `P0001`  | `PROVEEDOR_FISCAL_NO_SOPORTADO` | El proveedor de facturación configurado no está disponible. Avise al administrador. |

- Bloqueos: la orden queda `FOR UPDATE` y el contador `recibo` se toma con `app.siguiente_contador('recibo')`, así que dos cobros de la misma orden se serializan y la numeración no tiene saltos.
- Devuelve la fila completa de `recibo`, con `ref_fiscal` ya actualizada.

### Firma de un adaptador

```sql
create function app.comprobante_<proveedor>(p_recibo public.recibo)
returns text   -- ref_fiscal: no vacía, hasta 100 caracteres; o NULL
```

Reglas:

1. Recibe el recibo **ya insertado y numerado** (`id`, `numero`, `orden_id`, `sesion_id`, `total`, `emitido_at`, `emitido_por`). Con `orden_id` lee la orden, sus estudios, el paciente y los pagos.
2. Devuelve la referencia fiscal (en el SRI, la **clave de acceso** de 49 dígitos) o `NULL`. Una cadena vacía o de más de 100 caracteres viola el `CHECK recibo_ref_fiscal_valida` y deshace el cobro.
3. **No llama a internet.** El sistema funciona sin internet en la red local (RNF-17), así que el cobro no puede esperar al SRI. El adaptador solo genera lo que se puede generar en local (clave de acceso, datos del comprobante) y deja el envío en una cola. Un proceso aparte lo envía cuando haya conexión (ver §5).
4. Si lanza un error, usa `P0001` con un `hint` nuevo del catálogo (`docs/contratos.md` §4 y `src/lib/errores.ts`) y un mensaje para Recepción, sin detalles técnicos.
5. Sin permisos para `public`, `anon` ni `authenticated` (`revoke execute ...`). Con `search_path = ''` y nombres calificados.
6. No hace `COMMIT`, no usa `dblink` y no escribe fuera de la transacción.

### Lo que no cambia

- El número **`REC-000001`** sigue siendo el interno, correlativo y sin saltos (P-15). El número del SRI (establecimiento, punto de emisión y secuencial) va dentro de la clave de acceso, en `ref_fiscal`, o en la tabla nueva de §4.
- `recibo.proveedor_fiscal` guarda qué adaptador emitió cada recibo. El `CHECK recibo_proveedor_fiscal_valido` acepta `'INTERNO'` o `'SRI_'` seguido de mayúsculas, dígitos o `_` (hasta 30), por ejemplo `SRI_OFFLINE` o `SRI_<INTERMEDIARIO>`.
- El frontend ya muestra `recibo.numero` y recibe `proveedor_fiscal` y `ref_fiscal` en la respuesta de `registrar_pagos` (`docs/contratos.md`). El error `PROVEEDOR_FISCAL_NO_SOPORTADO` ya tiene mensaje en `src/lib/errores.ts`.

## 3. Datos que necesita una factura del SRI

Comprobante tipo **01 (factura)**, esquema offline. Esta tabla dice de dónde sale cada dato. Las columnas "Falta" requieren cambios de esquema (Database Architect). Hay que confirmar los códigos y las tarifas vigentes con la ficha técnica del SRI y con el contador del centro antes de producción.

| Dato del comprobante                                                        | Origen en el sistema                                                                                                                         | Falta                                                                                                                                              |
| --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| RUC, razón social, nombre comercial, dirección matriz y del establecimiento | —                                                                                                                                            | Configuración fiscal del centro (tabla `app.config_fiscal` o similar, solo admin)                                                                  |
| Código de establecimiento y de punto de emisión (`001-001`)                 | —                                                                                                                                            | Igual que arriba; un punto de emisión por caja si se emite desde varias                                                                            |
| Secuencial de 9 dígitos                                                     | —                                                                                                                                            | Contador propio por establecimiento y punto (`app.siguiente_contador('factura:001-001')`)                                                          |
| Ambiente (1 pruebas, 2 producción) y tipo de emisión (1 normal)             | —                                                                                                                                            | Configuración fiscal                                                                                                                               |
| Obligado a llevar contabilidad, contribuyente especial, régimen             | —                                                                                                                                            | Configuración fiscal                                                                                                                               |
| Fecha de emisión                                                            | `recibo.emitido_at`, en la zona `America/Guayaquil` (`app.hoy()`)                                                                            | —                                                                                                                                                  |
| Tipo e identificación del comprador                                         | `paciente.tipo_identificacion` (`CEDULA` → 05, `PASAPORTE` → 06) e `identificacion`                                                          | No hay RUC (04) ni consumidor final (07): `OTRO` no tiene equivalente. Falta facturar a un tercero (empresa o representante) distinto del paciente |
| Razón social, dirección, correo y teléfono del comprador                    | `paciente.apellidos`, `nombres`, `direccion`, `correo`, `telefono`                                                                           | —                                                                                                                                                  |
| Detalle: código, descripción, cantidad, precio unitario                     | `estudio` de la orden → `servicio.codigo`, `servicio.nombre`, cantidad 1, precio de la orden                                                 | —                                                                                                                                                  |
| Descuento                                                                   | `orden.descuento` (prorratearlo entre los detalles)                                                                                          | —                                                                                                                                                  |
| Impuestos                                                                   | Sin IVA (P-13): tarifa 0 % para servicios de salud                                                                                           | Confirmar con el contador el código de porcentaje                                                                                                  |
| Subtotal y total                                                            | `orden.subtotal`, `orden.total` = `recibo.total`, en `NUMERIC(12,2)`, USD                                                                    | —                                                                                                                                                  |
| Formas de pago                                                              | `pago.metodo`: `EFECTIVO` → 01 (sin utilización del sistema financiero), `TRANSFERENCIA` → 20 (otros con utilización del sistema financiero) | —                                                                                                                                                  |
| Firma electrónica (`.p12` y su clave)                                       | —                                                                                                                                            | Secreto: en Supabase Vault o en el entorno de una Edge Function, **nunca** en una tabla ni en el repo                                              |

La **clave de acceso** (49 dígitos) se arma en local con: fecha de emisión (`ddmmaaaa`), tipo de comprobante (`01`), RUC (13), ambiente (1), serie (establecimiento + punto, 6), secuencial (9), código numérico (8), tipo de emisión (1) y dígito verificador módulo 11 (1). Por eso el adaptador puede devolverla sin conexión.

## 4. Estados

Hoy el recibo tiene dos estados: **vigente** (`anulado_at` nulo) y **anulado** (`anular_orden`, con motivo; conserva su número). Con `INTERNO` no hay más.

Con el SRI, cada comprobante pasa por estos estados. Hay que guardarlos en una tabla nueva (por ejemplo `comprobante_fiscal`: `recibo_id`, `tipo` 01/04, `clave_acceso`, `estado`, `intentos`, `ultimo_error`, `autorizado_at`, ruta del XML firmado en Storage). Es un cambio de esquema: lo diseña Database Architect, con RLS (lectura admin y recepción, nadie escribe directo) y auditoría.

```mermaid title="Estados de un comprobante del SRI"
stateDiagram-v2
  [*] --> PENDIENTE_ENVIO: el adaptador genera la clave en el cobro
  PENDIENTE_ENVIO --> RECIBIDA: el SRI recibe el XML firmado
  PENDIENTE_ENVIO --> PENDIENTE_ENVIO: sin internet, se reintenta
  PENDIENTE_ENVIO --> DEVUELTA: el SRI rechaza el XML
  RECIBIDA --> AUTORIZADO: autorización
  RECIBIDA --> NO_AUTORIZADO
  DEVUELTA --> PENDIENTE_ENVIO: el admin corrige los datos
  NO_AUTORIZADO --> PENDIENTE_ENVIO: el admin corrige los datos
  AUTORIZADO --> [*]
```

- `PENDIENTE_ENVIO`, `RECIBIDA` y `AUTORIZADO` no afectan la caja: el cobro ya está hecho y cuadra igual.
- `DEVUELTA` y `NO_AUTORIZADO` van a una bandeja del admin con el motivo del SRI. Corregir datos del comprador o del emisor no cambia el monto ni el número `REC-`.
- El RIDE (representación impresa) se puede imprimir con la clave de acceso aunque el comprobante siga pendiente. Hay que revisar con el SRI los plazos vigentes para enviarlo.

## 5. Cómo conectar un proveedor (paso a paso)

1. **Esquema** (Database Architect): configuración fiscal del centro, la tabla `comprobante_fiscal` de §4, un contador de secuencial por establecimiento y punto, y el soporte de comprador con RUC o consumidor final (§3).
2. **Adaptador** (migración nueva, sin editar las anteriores):

   ```sql
   create function app.comprobante_sri_offline(p_recibo public.recibo)
   returns text language plpgsql volatile set search_path = '' as $$
   declare v_clave text;
   begin
     -- 1. Leer configuración fiscal, orden, estudios, paciente y pagos.
     -- 2. Tomar el secuencial: app.siguiente_contador('factura:001-001').
     -- 3. Armar la clave de acceso (49 dígitos, módulo 11).
     -- 4. Insertar en comprobante_fiscal con estado PENDIENTE_ENVIO.
     return v_clave;
   end $$;
   revoke execute on function app.comprobante_sri_offline(public.recibo) from public, anon, authenticated;
   ```

3. **Despacho**: `CREATE OR REPLACE` de `app.emitir_comprobante` con el proveedor en la lista de soportados y su rama en el `CASE` (es lo único que cambia de esa función; la firma, las validaciones y el retorno quedan iguales):

   ```sql
   if v_proveedor not in ('INTERNO', 'SRI_OFFLINE') then ... PROVEEDOR_FISCAL_NO_SOPORTADO
   ...
   case v_proveedor
     when 'INTERNO'     then v_recibo.ref_fiscal := app.comprobante_interno(v_recibo);
     when 'SRI_OFFLINE' then v_recibo.ref_fiscal := app.comprobante_sri_offline(v_recibo);
   end case;
   ```

4. **Activación**: `CREATE OR REPLACE` de `app.proveedor_fiscal()` para que devuelva `'SRI_OFFLINE'`, o que lo lea de la configuración fiscal. Activarlo es una decisión del dueño, después de probar en el ambiente de pruebas del SRI. Volver a `'INTERNO'` es el plan de reversión.
5. **Envío**: fuera de la transacción del cobro. Una Edge Function (firma el XML, lo envía a recepción y consulta la autorización) que lee `comprobante_fiscal` en estado `PENDIENTE_ENVIO` o `RECIBIDA`, con reintentos. Se dispara con `pg_cron` + `pg_net`, igual que la cola de notificaciones (`docs/notificaciones.md`). Sin internet, la cola espera. El certificado `.p12` y su clave van en Vault o en los secretos de la función (`.env.example`), nunca en el repo.
6. **Anulación**: hoy `public.anular_orden` solo marca el recibo como anulado. Una factura **autorizada** no se borra: se compensa con una **nota de crédito** (tipo 04). Hay que agregar un segundo punto de extensión, `app.anular_comprobante(recibo)`, que `anular_orden` llame al anular el recibo. Con `INTERNO` no hace nada; con el SRI encola la nota de crédito. Es el único cambio que toca otra RPC de caja, y conviene hacerlo en el mismo PR que el adaptador.
7. **Frontend**: mostrar `ref_fiscal` en el recibo impreso (RIDE) y una bandeja de comprobantes con error para el admin. Agregar los `hint` nuevos a `src/lib/errores.ts`.
8. **Pruebas**: copiar los casos de `31_adaptador_fiscal_test.sql` para el proveedor nuevo: con el proveedor activo, el cobro guarda `proveedor_fiscal = 'SRI_...'` y una `ref_fiscal` de 49 dígitos con dígito verificador correcto; un error del adaptador deshace el cobro sin gastar el número; la cola queda en `PENDIENTE_ENVIO`; y volver a `INTERNO` sigue funcionando.

## 6. Qué prueban los tests del adaptador INTERNO

`supabase/tests/31_adaptador_fiscal_test.sql`:

- Firma y permisos: `emitir_comprobante` devuelve `recibo`, es `SECURITY DEFINER` con `search_path` vacío, y ni `anon` ni `authenticated` ejecutan las tres funciones.
- `INTERNO` devuelve `NULL` para cualquier recibo. Un cobro completo deja `proveedor_fiscal = 'INTERNO'` y `ref_fiscal` nulo, y `registrar_pagos` los devuelve. El número `REC-` sale del contador interno.
- Guardas: orden inexistente, orden pendiente y orden con recibo vigente.
- Proveedor sin adaptador (`SRI_PRUEBA`): `PROVEEDOR_FISCAL_NO_SOPORTADO`, con el mensaje para el usuario, y el cobro se deshace entero (sin pagos, orden `PENDIENTE`, sin recibo, sin gastar número).
- Un adaptador que devuelve referencia (sustituido dentro de la prueba): se guarda en `recibo.ref_fiscal` y `registrar_pagos` la devuelve.
- `CHECK` del recibo: acepta `SRI_*` con una clave de 49 dígitos; rechaza `SRI` sin sufijo, minúsculas, `ref_fiscal` en blanco y de más de 100 caracteres.
