# Convenciones de base de datos

Reglas obligatorias para toda migración del proyecto. Complementan la sección 2.3 de [`PLAN.md`](PLAN.md).

## 1. Migraciones

- Una migración por cambio, en `supabase/migrations/AAAAMMDDHHMMSS_descripcion.sql` (descripción en español, `snake_case`).
- **Nunca se edita una migración ya mergeada**: se agrega una nueva.
- Cada migración tiene su reversión manual en `supabase/rollbacks/<misma_version>.down.sql` (solo desarrollo; en la nube se corrige hacia adelante con una migración nueva).
- Deben ser reproducibles desde cero: `supabase db reset` y luego `supabase test db` (pgTAP en `supabase/tests/`).
- Los datos de referencia que el sistema necesita para funcionar (p. ej. `area`) van en la migración; los datos de prueba van en `supabase/seed.sql` y son **siempre ficticios**.
- Tras cambiar el esquema, regenerar los tipos (`npm run gen:types`, ver `docs/contratos.md`).

## 2. Nombres

| Elemento           | Convención                                                                                                        | Ejemplo                         |
| ------------------ | ----------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| Tablas             | singular, `snake_case`, en español                                                                                | `perfil_usuario`, `sesion_caja` |
| Columnas           | `snake_case`; FK = `<entidad>_id` (o el nombre del código si la PK es texto)                                      | `paciente_id`, `area`           |
| PK                 | `id bigint generated always as identity` (o `uuid` si viene de `auth.users`); catálogos pueden usar `codigo text` |                                 |
| Auditoría de fila  | `created_at`, `created_by`, `updated_at` (trigger `app.tg_set_updated_at`)                                        |                                 |
| Anulación          | `anulado_at timestamptz`, `anulado_por uuid`, `motivo_anulacion text`                                             |                                 |
| Restricciones      | `<tabla>_<regla>`                                                                                                 | `perfil_usuario_rol_valido`     |
| Índices            | `<tabla>_<columnas>_idx`                                                                                          | `perfil_usuario_area_idx`       |
| Políticas RLS      | `<tabla>_<acción>[_<rol>]`                                                                                        | `perfil_usuario_update_admin`   |
| Funciones internas | esquema `app` (no expuesto en la API)                                                                             | `app.hoy()`                     |
| RPC públicas       | esquema `public`, verbo en infinitivo                                                                             | `public.cobrar_orden(...)`      |

Valores enumerados como `text` + `CHECK` (más fácil de migrar que `enum`). Códigos en minúsculas para roles (`admin`) y en mayúsculas para códigos de catálogo (`LAB`).

## 3. Dinero

- Montos en `NUMERIC(12,2)`, nunca `real`/`double precision`/`money`. Cantidades de inventario en `NUMERIC(12,3)`.
- La moneda es USD (Ecuador). Si algún día hay otra moneda, se agrega una columna `moneda char(3)` explícita.
- Los cálculos (totales, descuentos, IVA, cuadre) se hacen en SQL. En TS los montos viajan como `string`.
- `CHECK (monto >= 0)` salvo que el negativo tenga sentido de negocio y esté documentado.

## 4. Fechas y zona horaria

- Instantes en `timestamptz`. Fechas de jornada en `date`.
- La zona oficial es `America/Guayaquil` (`app.zona_horaria()`).
- **Nunca usar `current_date` ni `now()::date`**: dependen de la zona de la sesión (UTC en la nube). Usar:
  - `app.hoy()` → fecha de la jornada en Ecuador (acepta un `timestamptz` opcional: `app.hoy(created_at)`).
  - `app.ahora_local()` → `timestamp` local de Ecuador.

## 5. Roles y seguridad

Roles de aplicación (columna `perfil_usuario.rol`): `admin`, `dueno`, `recepcion`, `tecnico` (con `area` obligatoria: `LAB`, `ECO`, `RX`, `DEN`).

- **`dueno`** («Dueño», TITA-234): trabaja en **todas** las áreas y en todo el negocio, sin la administración técnica. Para no repetir el rol en cada RPC, los helpers lo resuelven: `app.tiene_rol`/`app.exigir_rol`/`app.tg_exigir_rol` lo aceptan en toda lista que incluya `'admin'` o `'tecnico'`, y `app.es_admin()` es true para admin **y** dueño. Las reglas de área solo restringen a `rol_actual() = 'tecnico'`, así que el dueño no queda atado a un área.
- **Solo admin** (`app.es_admin_sistema()`): crear y editar usuarios (`perfil_usuario` insert/update), leer la auditoría (`audit_log`, `acceso_expediente`, `descarga_resultado`) y editar `area`. La Edge Function `admin-usuarios` exige `rol = 'admin'`. Al escribir una RPC o política de administración técnica, use `app.es_admin_sistema()`, **no** `app.es_admin()`.
- Al comparar `rol` a mano (`rol_actual() = 'admin'`, `u.rol in (...)`), incluya `'dueno'` donde corresponda al negocio o a la clínica.

Helpers (`SECURITY DEFINER`; un usuario inactivo o sin perfil obtiene `NULL`/`false`). Los que solo consultan son `STABLE`; `app.exigir_rol` es `VOLATILE` porque su efecto es lanzar una excepción y el planificador podría omitir una función `STABLE` dentro de un `WHERE` o un `CASE`. **Toda función que valida y lanza errores debe ser `VOLATILE`.**

| Función                           | Devuelve                                                                   |
| --------------------------------- | -------------------------------------------------------------------------- |
| `app.rol_actual()`                | `text` — rol del usuario activo                                            |
| `app.es_admin()`                  | `boolean` — admin o dueño (gestión del negocio)                            |
| `app.es_admin_sistema()`          | `boolean` — solo admin (usuarios, auditoría, áreas)                        |
| `app.area_actual()`               | `text` — área del usuario activo                                           |
| `app.tiene_rol(variadic text[])`  | `boolean` — p. ej. `app.tiene_rol('admin','recepcion')`                    |
| `app.exigir_rol(variadic text[])` | `void` — lanza `42501` _"No tiene permisos para realizar esta operación."_ |

### RLS

- **Toda tabla nueva en `public` activa RLS** en la misma migración (deny-all) y declara políticas explícitas `TO authenticated`. Un test pgTAP falla si alguna tabla de `public` no tiene RLS.
- Permisos de tabla mínimos: `revoke all ... from anon, authenticated` y luego `grant` solo lo necesario. **Nunca `grant delete`**.
- En las políticas, envolver los helpers en `(select ...)` para que se evalúen una vez por consulta: `using ((select app.es_admin()))`.
- `anon` no tiene acceso a nada salvo lo que una RPC pública concreta exponga.

### RPC

- Toda operación que mueve caja o inventario es **una sola RPC transaccional** en `public`, `SECURITY DEFINER`, con `set search_path = ''` y nombres totalmente calificados.
- Su primera línea valida el rol: `perform app.exigir_rol('admin', 'recepcion');` y, si aplica, el área (`app.area_actual()`).
- `revoke execute ... from public, anon; grant execute ... to authenticated;`
- Errores de negocio con `raise exception using errcode = ..., message = '<texto en español para el usuario>', hint = '<CODIGO>'`. El catálogo de códigos y su mapeo en el frontend se define en `docs/contratos.md` (M0-06).

### Cuentas de usuario y primer admin

- **El registro público está desactivado**: `enable_signup = false` en `[auth]` de `supabase/config.toml`. Las cuentas las crea el admin. Ojo: en `[auth.email]` el mismo nombre (`enable_signup`) enciende el proveedor de correo y debe quedar en `true`; con `false` nadie puede iniciar sesión.
- `config.toml` solo aplica al Supabase local. **En el proyecto de Supabase en la nube hay que desactivarlo a mano**: Dashboard → Authentication → Sign In / Providers → desactivar _Allow new users to sign up_ (y dejar desactivados los inicios anónimos).
- El **primer admin** se crea fuera del frontend, con privilegios de servidor. Nunca desde la app ni abriendo políticas RLS para ello:
  1. Crear el usuario en Auth: Dashboard → Authentication → Users → _Add user_ (con _Auto Confirm User_), o con la Admin API usando la `service_role` key desde una terminal de confianza (nunca en el navegador ni en el repo):
     ```bash
     curl -X POST "$SUPABASE_URL/auth/v1/admin/users"        -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY"        -H "Content-Type: application/json"        -d '{"email":"admin@ejemplo.test","password":"<contraseña segura>","email_confirm":true}'
     ```
  2. Crear su perfil con SQL directo (SQL Editor del Dashboard o `psql` como `postgres`; no pasa por RLS):
     ```sql
     insert into public.perfil_usuario (id, nombre, rol)
     select id, 'Nombre del administrador', 'admin'
     from auth.users where email = 'admin@ejemplo.test';
     ```
- A partir de ahí, el admin da de alta al resto de usuarios desde la gestión de usuarios (M0-07); la creación de cuentas corre en el servidor con `service_role`, nunca en el navegador.
- En desarrollo local, `supabase db reset` carga `supabase/seed.sql` con usuarios demo por rol (M0-08), **siempre ficticios** (`@ejemplo.test`).

## 6. Sin borrado: anulación

- `DELETE` está revocado en todas las tablas de negocio **y** bloqueado por trigger (`<tabla>_sin_delete`, `<tabla>_sin_truncate`) para cualquier rol, incluidos `service_role` y `postgres`. Error `42501`, hint `BORRADO_NO_PERMITIDO`.
- Se anula con `anulado_at`, `anulado_por`, `motivo_anulacion` (motivo obligatorio). Los usuarios se desactivan con `activo = false`; **nunca se borran de `auth.users`** (ni desde el dashboard de Supabase): las FK `on delete restrict` de `perfil_usuario`, `audit_log` y `acceso_expediente` lo impiden.
- Toda tabla de negocio lleva el trigger de auditoría (`<tabla>_auditar` → `audit_log`). Ver §9.

## 7. Integridad e índices

- `NOT NULL` por defecto; `NULL` solo cuando la ausencia tiene significado.
- FK siempre declaradas, `on delete restrict`.
- Índice en toda FK y en toda columna usada para filtrar o unir (Postgres no indexa las FK automáticamente).
- Unicidad de negocio con `UNIQUE` (p. ej. `(tipo_identificacion, identificacion)`).

## 8. Esquema actual

```mermaid
erDiagram
  auth_users ||--o| perfil_usuario : "id"
  area |o--o{ perfil_usuario : "area"
  auth_users |o--o{ audit_log : "usuario_id"
  auth_users ||--o{ acceso_expediente : "usuario_id"
  area ||--o{ servicio : "area"
  paciente ||--o{ acceso_expediente : "paciente_id"
  auth_users |o--o{ paciente : "created_by"
  paciente ||--o{ orden : "paciente_id"
  orden ||--|{ estudio : "orden_id"
  servicio ||--o{ estudio : "servicio_id"
  area ||--o{ estudio : "area"
  orden ||--|{ turno : "orden_id"
  area ||--o{ turno : "area"
  perfil_usuario ||--o{ sesion_caja : "cajero_id"
  sesion_caja ||--o{ pago : "sesion_id"
  orden ||--o{ pago : "orden_id"
  orden ||--o{ recibo : "orden_id (uno vigente)"
  auth_users ||--o{ autorizacion_descuento : "autorizado_por / para_usuario"
  orden |o--o| autorizacion_descuento : "orden_id (al usarse)"
  sesion_caja ||--o{ recibo : "sesion_id"
  orden ||--o{ devolucion : "orden_id"
  pago ||--o| devolucion : "pago_id"
  sesion_caja ||--o{ devolucion : "sesion_id"
  sesion_caja ||--o{ cierre_caja : "sesion_id"
  cierre_caja ||--|{ conteo_denominacion : "cierre_id (13 filas)"
  sesion_caja ||--o{ reapertura_caja : "sesion_id"
  cierre_caja ||--o| reapertura_caja : "cierre_id"
  estudio ||--o{ archivo_estudio : "estudio_id"
  auth_users ||--o{ archivo_estudio : "created_by"
  servicio ||--o{ parametro_lab : "servicio_id (solo LAB)"
  parametro_lab ||--o{ rango_referencia : "parametro_id"
  estudio ||--o{ resultado_lab : "estudio_id"
  parametro_lab ||--o{ resultado_lab : "parametro_id"
  estudio ||--o{ correccion_informe : "estudio_id"
  correccion_informe ||--o{ resultado_lab : "correccion_id"
  area {
    text codigo PK "LAB|ECO|RX|DEN"
    text nombre UK
    text prefijo_turno UK "= codigo (LAB-001)"
  }
  perfil_usuario {
    uuid id PK "FK auth.users"
    text nombre
    text rol "admin|dueno|recepcion|tecnico"
    text area FK "obligatoria si tecnico"
    text registro_profesional
    bool activo
    timestamptz created_at
    timestamptz updated_at
  }
  audit_log {
    bigint id PK
    text tabla "public.<tabla>"
    text registro_id
    text accion "INSERT|UPDATE|DELETE"
    jsonb antes
    jsonb despues
    uuid usuario_id FK "NULL = sistema"
    timestamptz fecha
  }
  servicio {
    bigint id PK
    text codigo UK "ECO-ABD, LAB-BH..."
    text nombre "UK con area"
    text area FK
    numeric precio "NUMERIC(12,2) >= 0"
    text tiempo_entrega "RUTINA|ESPECIAL"
    int horas_estimadas "1..720"
    bool activo
    timestamptz created_at
    timestamptz updated_at
  }
  acceso_expediente {
    bigint id PK
    bigint paciente_id FK
    text recurso
    uuid usuario_id FK
    timestamptz fecha
  }
  paciente {
    bigint id PK
    text tipo_identificacion "CEDULA|PASAPORTE|OTRO"
    text identificacion "UK(tipo, identificacion)"
    text nombres
    text apellidos
    text sexo "F|M"
    date fecha_nacimiento "edad = app.edad()"
    text telefono "obligatorio"
    text correo "opcional"
    text direccion
    text representante
    text busqueda "generada, índice trigramas"
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
  }
  orden {
    bigint id PK
    text codigo UK "ORD-000001"
    bigint paciente_id FK
    date fecha "jornada app.hoy()"
    text origen "VENTANILLA|EXTERNA"
    text medico_solicitante "texto original, opcional"
    bigint medico_id FK "opcional, TITA-242"
    text adjunto_orden "ruta en Storage, opcional"
    numeric subtotal "NUMERIC(12,2)"
    numeric descuento "0; si > 0 exige motivo y autorizador"
    text descuento_motivo
    uuid descuento_autorizado_por FK
    numeric total "generada: subtotal - descuento"
    text estado_pago "PENDIENTE|PAGADO|ANULADO"
    timestamptz anulado_at
    uuid anulado_por FK
    text motivo_anulacion
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
  }
  estudio {
    bigint id PK
    bigint orden_id FK "UK con servicio_id"
    bigint servicio_id FK
    text area FK "copia de servicio.area"
    numeric precio_unitario "congelado"
    text estado "PENDIENTE|EN_PROCESO|POR_VALIDAR|COMPLETADO|ENTREGADO|ANULADO"
    text tiempo_entrega "RUTINA|ESPECIAL"
    timestamptz fecha_compromiso
    timestamptz iniciado_at
    uuid iniciado_por FK
    timestamptz validado_at
    uuid validado_por FK
    text validado_nombre "congelado"
    text validado_registro "congelado"
    timestamptz entregado_at
    uuid entregado_por FK
    text observaciones
    timestamptz created_at
    timestamptz updated_at
  }
  parametro_lab {
    bigint id PK
    bigint servicio_id FK "UK con codigo"
    text codigo "estable: HGB, GLU..."
    text loinc "opcional"
    text nombre
    text unidad
    text tipo "NUMERICO|TEXTO|OPCION"
    smallint decimales "0..4"
    text[] opciones
    int posicion
    bool obligatorio
    bool activo
  }
  rango_referencia {
    bigint id PK
    bigint parametro_id FK
    text sexo "F|M|NULL = ambos"
    int edad_min_meses "incluida"
    int edad_max_meses "excluida"
    numeric minimo
    numeric maximo
    text[] valores_normales
    text texto
    bool activo
  }
  resultado_lab {
    bigint id PK
    bigint estudio_id FK "UK con parametro_id y correccion_id"
    bigint parametro_id FK
    bigint correccion_id FK "NULL = versión 1"
    text valor "con operador: <0.5"
    text operador "<|>|NULL"
    numeric valor_numerico "sin operador"
    text nombre "congelado"
    text unidad "congelada"
    numeric rango_minimo "congelado"
    numeric rango_maximo "congelado"
    text rango_texto "congelado"
    bool fuera_rango "calculado"
    text bandera "BAJO|ALTO|ANORMAL"
    text origen "MANUAL|EQUIPO"
    text equipo
    text paciente_sexo "usado para el rango"
    int paciente_edad_meses "usada para el rango"
    uuid ingresado_por FK
    timestamptz ingresado_at
  }
  correccion_informe {
    bigint id PK
    bigint estudio_id FK "UK con version"
    int version ">= 2"
    text motivo "obligatorio"
    uuid creado_por FK
    timestamptz firmado_at "firma congelada"
    uuid firmado_por FK
    text firmado_nombre
    text firmado_registro
    timestamptz descartado_at
    uuid descartado_por FK
  }
  archivo_estudio {
    bigint id PK
    bigint estudio_id FK
    text ruta UK "<estudio_id>/<uuid>.<ext> en el bucket estudios"
    text nombre_original
    text tipo_mime "application/pdf|image/jpeg|image/png"
    bigint tamano_bytes "<= 20 MB"
    timestamptz created_at
    uuid created_by FK
  }
  turno {
    bigint id PK
    bigint orden_id FK "UK con area"
    text area FK
    date fecha
    int numero "UK(area, fecha, numero)"
    text codigo "LAB-012"
    timestamptz created_at
  }
  sesion_caja {
    bigint id PK
    uuid cajero_id FK "UK(cajero_id, jornada)"
    date jornada "app.hoy()"
    numeric fondo_inicial "NUMERIC(12,2) >= 0"
    text estado "ABIERTA|CERRADA|REABIERTA"
    timestamptz abierta_at
    timestamptz cerrada_at
    uuid cerrada_por FK
  }
  pago {
    bigint id PK
    bigint orden_id FK
    bigint sesion_id FK
    text metodo "EFECTIVO|TRANSFERENCIA"
    numeric monto "NUMERIC(12,2) > 0"
    text referencia "obligatoria si TRANSFERENCIA"
    timestamptz anulado_at
    uuid created_by FK
  }
  recibo {
    bigint id PK
    text numero UK "REC-000001"
    bigint orden_id FK
    bigint sesion_id FK
    numeric total
    text proveedor_fiscal "INTERNO|SRI_*"
    text ref_fiscal
    timestamptz emitido_at
    uuid emitido_por FK
    timestamptz anulado_at
  }
  devolucion {
    bigint id PK
    bigint orden_id FK
    bigint pago_id FK,UK
    bigint sesion_id FK
    text metodo "EFECTIVO|TRANSFERENCIA"
    numeric monto "NUMERIC(12,2) > 0"
    text motivo
    uuid created_by FK
  }
  cierre_caja {
    bigint id PK
    bigint sesion_id FK "UK(sesion_id, numero)"
    smallint numero "1, 2... (tras reabrir)"
    numeric fondo_inicial
    numeric pagos_efectivo
    numeric pagos_transferencia
    numeric devoluciones_efectivo
    numeric devoluciones_transferencia
    numeric egresos_efectivo "M5-01"
    numeric ingresos_efectivo "M5-01"
    numeric efectivo_esperado "CHECK fórmula"
    numeric efectivo_contado
    numeric diferencia "contado - esperado"
    text observacion
    uuid created_by FK
  }
  conteo_denominacion {
    bigint id PK
    bigint cierre_id FK "UK(cierre_id, tipo, denominacion)"
    text tipo "BILLETE|MONEDA"
    numeric denominacion "100..1 | 1..0.01"
    int cantidad ">= 0"
    numeric subtotal "generada"
  }
  reapertura_caja {
    bigint id PK
    bigint sesion_id FK
    bigint cierre_id FK,UK
    text motivo
    uuid created_by FK "admin"
  }
  autorizacion_descuento {
    bigint id PK
    bytea token_hash UK "SHA-256 del token"
    numeric descuento "> 0"
    text motivo
    uuid autorizado_por FK "admin"
    uuid para_usuario FK "cajero"
    timestamptz expira_at "10 min"
    timestamptz usada_at
    bigint orden_id FK,UK "NULL hasta usarse"
  }
```

| Tabla                 | Lectura                                                             | Escritura                                                                                    |
| --------------------- | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `area`                | todos los autenticados                                              | admin (insert/update)                                                                        |
| `perfil_usuario`      | el propio perfil; admin y dueño todos                               | admin (insert/update). Nadie puede cambiar su propio rol ni desactivarse (trigger)           |
| `servicio`            | todos los autenticados                                              | admin (insert/update). Otro rol se **rechaza** con `42501` (trigger `servicio_solo_admin`)   |
| `audit_log`           | solo admin (no el dueño)                                            | nadie directo (trigger `app.tg_auditar`). Inmutable                                          |
| `acceso_expediente`   | solo admin (no el dueño)                                            | nadie directo (`app.registrar_acceso`). Inmutable                                            |
| `paciente`            | admin, recepción (técnicos: vista `paciente_basico`, §10)           | admin, recepción (insert/update; trigger `app.tg_exigir_rol`). Sin DELETE                    |
| `orden`               | admin, recepción; técnico: las órdenes con algún estudio de su área | nadie directo: `public.crear_orden` (y las RPC de M1-04, M1-09)                              |
| `estudio`             | admin, recepción; técnico: los de su área                           | nadie directo: RPC                                                                           |
| `turno`               | admin, recepción; técnico: los de su área                           | nadie directo: RPC                                                                           |
| `app.contador`        | nadie (fuera de la API)                                             | solo `app.siguiente_contador()`, dentro de las RPC                                           |
| `sesion_caja`         | admin todas; recepción, solo las suyas                              | nadie directo: `public.abrir_caja`, `public.cerrar_caja`, `public.reabrir_caja` (§14)        |
| `pago`                | admin, recepción                                                    | nadie directo: `public.registrar_pagos`                                                      |
| `recibo`              | admin, recepción                                                    | nadie directo: `app.emitir_comprobante`, llamada por `registrar_pagos`; anula `anular_orden` |
| `devolucion`          | admin, recepción                                                    | nadie directo: `public.anular_orden` (§13)                                                   |
| `cierre_caja`         | admin todos; recepción, los de sus sesiones                         | nadie directo: `public.cerrar_caja` (§14). Histórico: tampoco se edita                       |
| `conteo_denominacion` | admin todos; recepción, los de sus sesiones                         | nadie directo: `public.cerrar_caja` (§14). Histórico: tampoco se edita                       |
| `reapertura_caja`     | admin todas; recepción, las de sus sesiones                         | nadie directo: `public.reabrir_caja` (§14). Histórico: tampoco se edita                      |
| `parametro_lab`       | usuarios activos                                                    | admin (insert/update)                                                                        |
| `rango_referencia`    | usuarios activos                                                    | admin (insert/update)                                                                        |
| `resultado_lab`       | nadie directo: `public.resultados_estudio` (§16)                    | nadie directo: `public.guardar_resultados` (§16)                                             |
| `correccion_informe`  | nadie directo: `public.resultados_estudio` (§17)                    | nadie directo: `iniciar_correccion`, `firmar_correccion`, `descartar_correccion` (§17)       |

### Catálogo de servicios (M1-02)

- `public.servicio` trae el catálogo inicial en su migración (datos de referencia), así la demo en la nube también lo tiene. **Los precios iniciales son de ejemplo (ficticios)**: el admin pone los reales desde la pantalla de catálogo (M1-06).
- Un servicio no se borra: se desactiva (`activo = false`). La orden copia el precio vigente en `estudio.precio_unitario` (M1-03), así un cambio de precio no altera órdenes antiguas.
- Cada cambio de precio queda en `audit_log` (`antes ->> 'precio'`, `despues ->> 'precio'`, usuario y fecha).
- `app.tg_exigir_admin()` es un trigger reutilizable `BEFORE INSERT OR UPDATE FOR EACH STATEMENT` para catálogos que solo edita el admin: por ser de sentencia se dispara aunque la RLS filtre todas las filas, así el `UPDATE` de otro rol falla con `PERMISO_DENEGADO` en lugar de afectar 0 filas en silencio. Sin JWT de usuario (migraciones, seeds, `service_role`) no aplica.

## 9. Auditoría y accesos (M0-05)

**Toda tabla nueva de `public`**, en la misma migración que la crea, termina con una línea:

```sql
select app.habilitar_auditoria('public.mi_tabla');            -- clave = id
select app.habilitar_auditoria('public.mi_catalogo', 'codigo'); -- otra columna clave
```

Esto crea el trigger de auditoría y el bloqueo de `DELETE`/`TRUNCATE`. Dos tests pgTAP (`01_auditoria_test.sql`) fallan si alguna tabla de `public` no los tiene. Las tablas de registro de solo-agregar usan solo `app.bloquear_borrado(tabla)` más un trigger `app.tg_bloquear_modificacion()` para `UPDATE`.

- **Actor (`app.actor_actual()`)**: con el JWT del usuario es `auth.uid()`. Las Edge Functions que escriben con la **service role** deben enviar el id del usuario que las llamó en el header `x-actor-id` (cliente supabase-js con `global: { headers: { 'x-actor-id': idDelLlamante } }`). Ese header solo cuenta con la service role y debe ser un usuario activo; si falta o no es válido, la escritura en una tabla auditada se rechaza (`42501`, hint `ACTOR_REQUERIDO`). Sin JWT (migraciones, seeds, `psql`) el actor queda `NULL` = sistema.
- `public.audit_log`: una fila por `INSERT`/`UPDATE` con `antes`/`despues` (`jsonb` de la fila completa, tras los triggers `BEFORE`), `usuario_id` (`auth.uid()`, `NULL` si lo hizo el sistema) y `fecha`. Un `UPDATE` que no cambia nada (ignorando `updated_at`) no se registra. Inmutable; solo el admin lo lee.
- `public.acceso_expediente` + `app.registrar_acceso(paciente_id, recurso) returns bigint`: toda RPC o Edge Function que entregue información clínica (resultados, informes, URLs firmadas de imágenes) la llama antes de devolver los datos. Exige usuario activo (`42501`) y recurso no vacío (`22023`). Solo la ejecuta `authenticated` (con `service_role` no hay `auth.uid()`); si una Edge Function con `service_role` necesita registrar accesos, se agrega una variante con `p_usuario_id` (TITA-154). `recurso` sigue el formato `tipo:identificador` (`resultado:123`, `informe_pdf:45`, `imagen:<ruta>`). Inmutable; solo el admin lo lee.
- `acceso_expediente.paciente_id` tiene FK a `public.paciente` (agregada en M1-01).

## 10. Pacientes (M1-01)

- **Validación en dos capas**: un trigger `BEFORE` (`app.tg_paciente_validar`) normaliza y lanza el error en español con su código (`CEDULA_INVALIDA`, `IDENTIFICACION_INVALIDA`, `TELEFONO_INVALIDO`, `PACIENTE_DUPLICADO`, `DATO_INVALIDO`); los `CHECK` (p. ej. `paciente_identificacion_valida` con `app.cedula_valida`) son la red de seguridad.
- `app.cedula_valida(text)`: 10 dígitos, provincia 01–24 o 30, tercer dígito 0–5 (persona natural), dígito verificador módulo 10. `IMMUTABLE`.
- **Edad**: nunca se guarda. `app.edad(fecha_nacimiento, al default app.hoy())` → `(anios, meses)`; para la API, el campo calculado `public.edad(paciente)` en texto.
- **Búsqueda**: columna generada `busqueda` = `app.normalizar_busqueda(apellidos || ' ' || nombres)` (minúsculas, sin tildes, ñ→n) con índice de trigramas (`pg_trgm`) y btree de prefijo; `identificacion` con índice de prefijo. RPC `public.buscar_pacientes(texto, limite)`. Medido: ~1 ms por cédula y ~11 ms por nombre con 30 000 pacientes.
- `created_at`/`created_by` los fija el trigger (`app.actor_actual()`) y no se pueden cambiar; los permisos de columna solo dejan escribir los datos del paciente.
- `app.tg_exigir_rol()` es reutilizable: `create trigger <tabla>_exigir_rol before insert or update on <tabla> for each statement execute function app.tg_exigir_rol('admin', 'recepcion');` rechaza con `42501 PERMISO_DENEGADO` en lugar de "0 filas".
- No guardar en tablas auditadas columnas con secretos (tokens, hashes): quedarían copiadas en `audit_log`.
- **Triggers de rol**: hay uno solo, `app.tg_exigir_rol(<roles>)` (p. ej. `servicio` usa `app.tg_exigir_rol('admin')`). `app.tg_exigir_admin()` se eliminó en TITA-191.
- **`app.tg_paciente_validar` no es `SECURITY DEFINER`** (TITA-191): solo escriben admin y recepción, que ya ven todas las filas, así que la comprobación de duplicados funciona con sus permisos. Para fijar `created_by` usa `app.actor_actual()`, que `authenticated` y `service_role` pueden ejecutar (con un JWT de usuario solo devuelve su propio `auth.uid()`). Regla general: un trigger de validación es `SECURITY INVOKER` salvo que necesite leer algo que el usuario no ve; si es así, se justifica en un comentario SQL y con un test.

### Columnas visibles por rol (TITA-191, mínimo privilegio)

Todos los roles de aplicación comparten el rol de PostgreSQL `authenticated`, así que los permisos por columna no distinguen a un técnico de Recepción. Por eso la separación va por **tabla y vista**:

| Rol                                          | `public.paciente` (ficha completa)    | `public.paciente_basico` (vista)                                                                              |
| -------------------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| admin, recepción                             | lee y escribe todas las columnas      | lee                                                                                                           |
| técnico (Laboratorio, Ecografía, RX, Dental) | no ve filas (`select` devuelve vacío) | lee `id`, `tipo_identificacion`, `identificacion`, `nombres`, `apellidos`, `sexo`, `fecha_nacimiento`, `edad` |
| usuario inactivo, `anon`                     | nada                                  | nada                                                                                                          |

- Los técnicos solo necesitan identificar al paciente y hacer el estudio (la edad y el sexo cuentan para los valores de referencia y la técnica). **No ven** `telefono`, `correo`, `direccion` ni `representante`: el contacto lo maneja Recepción. Tampoco `busqueda`, `created_by` ni fechas de registro.
- `paciente_basico` es una vista con los permisos de su dueño (no `security_invoker`) y `security_barrier`: lee la tabla sin su RLS y filtra ella misma con `app.rol_actual() is not null`. Es de solo lectura (solo hay `grant select`).
- `public.buscar_pacientes` devuelve la tabla completa, así que para un técnico devuelve vacío. Las pantallas de técnicos buscan en `paciente_basico` con filtros de PostgREST (p. ej. `identificacion=like.1710034065*`) o llegan al paciente desde sus órdenes/estudios.
- Una tabla nueva con datos del paciente que lean los técnicos (órdenes, estudios) debe embeber `paciente_basico`, no `paciente`.

## 11. Órdenes, estudios, turnos y contadores (M1-03)

- **Contadores** (`app.contador`, fuera de la API): `app.siguiente_contador(clave)` hace `INSERT ... ON CONFLICT (clave) DO UPDATE SET ultimo = ultimo + 1 RETURNING ultimo`. Toma el mismo bloqueo de fila que `SELECT ... FOR UPDATE` y además crea sin carrera la clave del primer turno del día. El bloqueo dura hasta el fin de la transacción: con llamadas concurrentes no hay duplicados, y si la transacción se revierte el número no se consume (sin huecos). Claves: `orden`, `turno:<AREA>:<AAAA-MM-DD>` y, en M1-04, `recibo`.
- **Orden de bloqueo**: una RPC que usa varios contadores los toma siempre en el mismo orden (`orden` y luego las áreas por código), así dos transacciones no se bloquean mutuamente (deadlock).
- **Turno**: uno por área y orden, `area.prefijo_turno || '-' || número con 3 dígitos` (`LAB-012`; desde 1000 no se recorta). Se reinicia cada jornada (`app.hoy()`, Ecuador) y por área. El prefijo de turno es el código del área (`LAB`, `ECO`, `RX`, `DEN`).
- **Precio congelado**: `estudio.precio_unitario` copia `servicio.precio` al crear la orden y `orden.subtotal` es su suma. Un cambio en el catálogo no altera órdenes antiguas. `crear_orden` toma un bloqueo compartido sobre los servicios de la orden: el admin no puede desactivarlos ni cambiarles el precio a mitad de la transacción.
- **Fecha compromiso**: creación + `servicio.horas_estimadas` (sin horario laboral; M3-01 puede refinarla).
- `estado_pago` nace `PENDIENTE` (P-10); `total` es una columna generada (`subtotal - descuento`). El descuento (M1-04/M1-07) exige motivo y autorizador; la anulación (M1-09) exige `anulado_at` y motivo junto con `estado_pago = 'ANULADO'`.
- Un servicio no se repite en una orden (`estudio_orden_servicio_unico`): un estudio bilateral es otro servicio del catálogo.
- **Concurrencia probada**: 3 rondas de 10 sesiones simultáneas llamando a `crear_orden` (LAB+ECO en distinto orden de entrada) → turnos 1–30 en cada área, sin duplicados, sin huecos y sin deadlocks. pgTAP corre en una sola transacción, así que `07_ordenes_turnos_test.sql` cubre la secuencia; el test concurrente automatizado es de M1-10.

## 12. Caja, pagos, descuento y recibo (M1-04)

- **Sesión de caja** (`sesion_caja`): una por cajero y jornada (`UNIQUE (cajero_id, jornada)`, P-14). `public.abrir_caja(fondo_inicial)` la crea `ABIERTA` con `app.hoy()`. Si ya la abrió → `CAJA_YA_ABIERTA`; si ya la cerró → `CAJA_CERRADA` (la reabre el admin, M2-01). El admin también necesita su propia caja para cobrar.
- **Cobro** (`public.registrar_pagos(orden, pagos jsonb)`): todo en una transacción. Exige la sesión `ABIERTA`/`REABIERTA` del usuario **en la jornada de hoy** (`app.sesion_caja_abierta()`; si no, `CAJA_NO_ABIERTA` _"Abra la caja primero."_). Valida todos los pagos antes de escribir; la suma (con lo ya pagado) no puede superar el total (`PAGO_EXCEDE_SALDO`; el vuelto no se registra). Si cubre el total, la orden pasa a `PAGADO` y se emite el recibo; si no, sigue `PENDIENTE` (P-10). Una orden con total 0 (descuento del 100 %) se cierra con lista vacía.
- **Orden de bloqueo**: sesión de caja (`FOR SHARE`: el cierre de M2-01 espera al cobro en curso) → orden (`FOR UPDATE`: dos cajeros no cobran la misma orden a la vez) → contador `recibo`.
- **Transferencia**: `referencia` obligatoria (`REFERENCIA_REQUERIDA`); en efectivo es `NULL`. También lo garantiza el `CHECK pago_referencia_segun_metodo`.
- **Descuento** (`public.aplicar_descuento(orden, descuento, motivo)`): solo **admin** (P-12; recepción lo solicita y el admin lo aplica desde su sesión). Queda como `descuento_autorizado_por`. Motivo obligatorio si es mayor que 0; entre 0 y el subtotal; solo en una orden `PENDIENTE` **sin pagos** (`ORDEN_CON_PAGOS`). Con 0 se quita el descuento.
- **Descuento al crear la orden** (TITA-194): la pantalla de nueva orden ya no crea la orden y después aplica el descuento. El Admin (en una sesión aparte, con su usuario y clave) llama a `public.autorizar_descuento(descuento, motivo, para_usuario)` y recibe un token de un solo uso que vale 10 minutos (`app.autorizacion_descuento`; solo se guarda su SHA-256). `crear_orden(..., p_autorizacion_descuento)` lo valida y lo consume **antes** de los contadores, y crea la orden con el descuento en la misma transacción. Una clave incorrecta o un token inválido (`DESCUENTO_NO_AUTORIZADO`) no deja órdenes impagas ni turnos gastados.
- **Purga de autorizaciones** (TITA-197): `app.purgar_autorizaciones_descuento()` borra las autorizaciones vencidas o ya usadas; `pg_cron` la ejecuta cada hora (tarea `purgar-autorizaciones-descuento`, minuto 47). Es la única excepción a §6: el trigger por fila `autorizacion_descuento_solo_purga` sustituye a `autorizacion_descuento_sin_delete` y rechaza (`BORRADO_NO_PERMITIDO`) el borrado de un token vigente, venga de donde venga. `TRUNCATE` sigue bloqueado. La orden conserva descuento, motivo y autorizador, y `audit_log` guarda el INSERT, el UPDATE de uso y el DELETE con la fila completa.
- **Adjuntos** (TITA-194): la carpeta del adjunto debe ser la del usuario que crea la orden. La extensión debe coincidir con `metadata->>'mimetype'`: lo exige el trigger `adjunto_orden_validar_objeto` de `storage.objects`, porque la API de Storage inserta la fila final como `service_role`, y también la política INSERT. Los huérfanos se limpian cada hora: ver [adjuntos-huerfanos.md](adjuntos-huerfanos.md).
- **Recibo** (`recibo`): `REC-000001` con `app.siguiente_contador('recibo')`, sin saltos (si la transacción falla, el número no se consume). Un recibo vigente por orden (índice único parcial `recibo_orden_vigente_idx`); uno anulado conserva su número (P-15) y no impide emitir otro (M1-09). Sin IVA (P-13): `total` = total de la orden.
- **Adaptador fiscal** (RF-40, punto de extensión de M7-01): `app.emitir_comprobante(orden, sesion)` toma el proveedor de `app.proveedor_fiscal()` (hoy `'INTERNO'`), numera e inserta el recibo y despacha al adaptador (`app.comprobante_interno(recibo)` → `ref_fiscal` NULL). Para el SRI: `CREATE OR REPLACE` de `app.proveedor_fiscal()`, un adaptador `app.comprobante_sri_*` y su rama en el `CASE`. El número `REC-` sigue siendo el interno; la referencia del SRI va en `ref_fiscal`. El frontend no puede ejecutar `emitir_comprobante`. Contrato completo, datos del SRI y pasos para conectar un proveedor: [facturacion-sri.md](facturacion-sri.md).

## 13. Anulación de orden y devolución (M1-09)

- **`public.anular_orden(orden, motivo)`** es la única vía para anular una orden: orden y estudios a `ANULADO`, recibo vigente anulado (conserva su número, P-15) y una `devolucion` por cada pago vigente. Todo en una transacción y auditado (triggers de `audit_log` en `orden`, `estudio`, `recibo` y `devolucion`).
- **Permisos (P-11)**: `exigir_rol('admin', 'recepcion')`. Recepción necesita su caja abierta (`app.sesion_caja_abierta()`) y todos los estudios en `PENDIENTE` (si no, `ESTUDIO_INICIADO`). El admin anula siempre; solo necesita su caja abierta si hay pagos que devolver (`CAJA_NO_ABIERTA`).
- **Orden de bloqueo**: el mismo que el cobro: sesión de caja (`FOR SHARE`) → orden (`FOR UPDATE`) → estudios (`FOR UPDATE`, para que un técnico no inicie uno a mitad de la anulación). Dos anulaciones simultáneas se serializan en la orden; la segunda recibe `ORDEN_ANULADA`.
- **Devolución** (`devolucion`): uno a uno con el pago (`UNIQUE (pago_id)`), mismo método y monto, en la sesión de quien anula. **Los pagos no se anulan** al anular la orden: siguen siendo lo cobrado y la devolución los compensa. Así el arqueo (M2-01) calcula `fondo + pagos en efectivo − devoluciones en efectivo` sin restar dos veces. `pago.anulado_at` queda para corregir un pago mal registrado (no es una devolución).
- Fuera de alcance: reversión de insumos (M4-02). El bloqueo post-cierre y la regla de anulación del día están en §14.

## 14. Arqueo, cierre, bloqueo post-cierre y reapertura (M2-01)

- **Fórmula** (`app.cuadre_caja(sesion)`, RF-20): efectivo esperado = `fondo_inicial + pagos en EFECTIVO (sin anular) − devoluciones en EFECTIVO − egresos de caja chica + ingresos extraordinarios en efectivo`. Las transferencias (pagos y devoluciones) se informan aparte y no entran en el efectivo.
- **Egresos e ingresos (M5-01)**: la fórmula los toma de `app.egresos_efectivo_sesion(sesion)` (caja chica sin anular) y `app.ingresos_efectivo_sesion(sesion)` (extraordinarios en efectivo sin anular). Ver §21.
- **Cierre** (`public.cerrar_caja(sesion, conteo, observacion)`): bloquea la sesión `FOR UPDATE` (espera a los cobros y anulaciones en curso, que la toman `FOR SHARE`), valida todo el conteo antes de escribir, inserta un `cierre_caja` con el cuadre congelado, `efectivo_contado` y `diferencia = contado − esperado` (negativa = faltante, positiva = sobrante) y las **13** filas de `conteo_denominacion` (las no informadas en 0). La sesión pasa a `CERRADA` con `cerrada_at` y `cerrada_por`. Recepción cierra la suya; el admin, cualquiera. Los `CHECK` de `cierre_caja` garantizan que esperado y diferencia cuadran con sus componentes.
- **Denominaciones** (USD): billetes 100, 50, 20, 10, 5, 2, 1; monedas 1, 0.50, 0.25, 0.10, 0.05, 0.01. El dólar existe en billete y en moneda, por eso la clave es `(tipo, denominacion)`.
- **Bloqueo post-cierre**: el trigger `app.tg_bloquear_sesion_cerrada()` (`BEFORE INSERT OR UPDATE` en `pago` y `devolucion`; `BEFORE INSERT OR UPDATE OR DELETE` en `egreso` e `ingreso_extraordinario`, M5-01) rechaza con `P0001 CAJA_CERRADA` cualquier movimiento cuya sesión (nueva o anterior) esté `CERRADA`, también con `service_role`/`postgres`. Es `SECURITY DEFINER` porque debe ver la sesión aunque la RLS de quien escribe no se la muestre.
- **Reapertura** (`public.reabrir_caja(sesion, motivo)`, RF-21): solo admin, motivo obligatorio. Inserta `reapertura_caja` (ligada al cierre que se deja sin efecto) y la sesión pasa a `REABIERTA` (`cerrada_at`/`cerrada_por` a `NULL`). Si es de hoy, su cajero vuelve a cobrar; al cerrarla otra vez se crea un nuevo `cierre_caja` con `numero` + 1. El cierre vigente es el de mayor `numero`.
- **Historial inmutable**: `cierre_caja`, `conteo_denominacion` y `reapertura_caja` llevan auditoría, sin DELETE y sin UPDATE (`app.tg_bloquear_modificacion`).
- **Anulación por Recepción** (revisión de M1-09; `anular_orden`): solo órdenes **del día** (`orden.fecha = app.hoy()`; si no, `ANULACION_SOLO_ADMIN`) y sin pagos en una sesión `CERRADA` o de otra jornada (`CAJA_CERRADA`). El admin anula siempre; la devolución sale de su caja abierta, así que una sesión cerrada nunca cambia.

## 15. Archivos de estudios (M3-02)

- Bucket privado `estudios` (PDF, JPG, PNG; 20 MB). Ruta `<estudio_id>/<uuid>.<ext>`. Solo hay política **INSERT** (admin; técnico de su área; nunca en estudios `ANULADO`/`ENTREGADO`). Sin SELECT, UPDATE ni DELETE: nadie lee el bucket con su sesión.
- `archivo_estudio` se escribe solo con `public.registrar_archivo_estudio` (el objeto debe existir y ser del mismo usuario; tipo y tamaño salen de Storage). Auditada, sin UPDATE ni DELETE.
- La lectura pasa por la Edge Function `url-archivo-estudio`: llama a `public.acceder_archivo_estudio` **con el JWT del usuario** (valida y registra en `acceso_expediente` con `recurso = 'archivo_estudio:<id>'`) y luego firma 60 s con la service role. Así no hace falta una variante de `app.registrar_acceso` para la service role.
- Desde esta migración la service role no puede `INSERT`/`UPDATE`/`DELETE`/`TRUNCATE` en `audit_log` ni `acceso_expediente` (seguimiento de M0-05): solo escriben los triggers y funciones `SECURITY DEFINER`.
- Detalle, API y almacenamiento en disco en producción: [almacenamiento.md](almacenamiento.md).

## 16. Estados, resultados y validación (M3-01)

```mermaid
stateDiagram-v2
  [*] --> PENDIENTE
  PENDIENTE --> EN_PROCESO : cambiar_estado (orden PAGADA)
  EN_PROCESO --> POR_VALIDAR : cambiar_estado (resultados completos)
  POR_VALIDAR --> EN_PROCESO : cambiar_estado (corregir)
  POR_VALIDAR --> COMPLETADO : validar_estudio (firma)
  COMPLETADO --> ENTREGADO : cambiar_estado
  ENTREGADO --> [*]
```

- **`ANULADO` es final** y solo lo pone `anular_orden`, desde cualquier estado. El trigger `estudio_transicion` aplica el diagrama a todos, también a `service_role` y `postgres`. El pago se comprueba en `cambiar_estado`. En los tests, para llegar a `COMPLETADO` hay que pasar por cada estado y llenar `validado_*`.
- **Rol y área**: toda RPC sobre un estudio llama a `app.exigir_rol(...)` y a `app.exigir_area_estudio(estudio)`: un técnico de otra área recibe `42501`.
- **Orden de bloqueo** (`app.bloquear_estudio`): orden (`FOR SHARE`) → estudio (`FOR UPDATE`), compatible con `anular_orden` y `registrar_pagos`. M4-02 agrega el consumo de insumos dentro de `cambiar_estado`, después de ese bloqueo.
- **Firma** (P-17): `validado_por`, `validado_nombre`, `validado_registro` y `validado_at`, congelados: el trigger `estudio_transicion` solo deja escribirlos al pasar de `POR_VALIDAR` a `COMPLETADO`, para cualquier rol (también `service_role`). El admin no firma. Un estudio firmado no se reabre; su informe se corrige con una versión nueva (§17).
- **Fecha compromiso**: creación + `servicio.horas_estimadas`, sin horario laboral. Está atrasado si venció y no llegó a `COMPLETADO`.
- **Rango aplicable** (`app.rango_aplicable`): primero el tramo de edad más estrecho; a igual tramo, el del sexo del paciente. Así un rango de niños para ambos sexos gana a uno de hombres o mujeres sin edad. Edad en meses cumplidos en la fecha de la orden; mínimo incluido, máximo excluido. Los límites `minimo` y `maximo` son normales.
- **`fuera_rango`** lo calcula un trigger al guardar y otra vez al enviar a validar (por si se corrigieron los datos del paciente). El nombre del parámetro, la unidad y el rango usados quedan en el resultado.
- **Números**: `parametro_lab.decimales` limita los decimales; así `150.000` plaquetas se rechaza en lugar de guardarse como 150.
- **Equipos** (RF-41): `parametro_lab.codigo` no cambia y es la clave para mapear Dirui, Mindray e i-Chroma; `resultado_lab.origen = 'EQUIPO'` guarda de cuál vino.
- **Listas de trabajo**: use `bandeja_estudio` o `estudio_atrasado` (`security_invoker`, sin anulados).
- **Parámetros y rangos de ejemplo** (M3-08): el seed carga parámetros para todos los servicios LAB y rangos marcados «Ejemplo demo, no oficial». Cómo los ajusta el laboratorio: `docs/parametros-laboratorio.md`.

## 17. Límites de detección y corrección de informes (TITA-200)

- **`<0.5` y `>1000`**: en parámetros `NUMERICO`, `valor` guarda el texto normalizado con su operador (`<0.5`), `operador` guarda `<` o `>` y `valor_numerico` el número. **Nunca use `valor_numerico` sin mirar `operador`.** Solo `<` y `>`; los `TEXTO` no interpretan operadores.
- **Rango con operador**: si no se puede saber si el valor real está dentro del rango, `fuera_rango` y `bandera` quedan `NULL` (no es normal). `<v` es `BAJO` si `v <= minimo`, y normal si `v <= maximo` y el mínimo es 0 o no existe (un límite de detección es de una magnitud no negativa). `>v` es `ALTO` si `v >= maximo`, y normal solo si no hay máximo y `v >= minimo`.
- **Versiones**: la versión 1 es el informe firmado con `validar_estudio` (`resultado_lab.correccion_id` NULL, firma en `estudio.validado_*`). Cada corrección es una fila de `correccion_informe` (versión 2, 3...) con sus propias filas en `resultado_lab` y su firma. Ninguna versión firmada se modifica ni se borra. Vigente = la última firmada.
- **Flujo**: `iniciar_correccion(estudio, motivo)` copia la versión vigente en un borrador (nombre, unidad y rango tal como se firmaron) → `guardar_resultados` edita el borrador (cada valor guardado se recalcula con el catálogo y el paciente actuales) → `firmar_correccion` o `descartar_correccion`. Un solo borrador por estudio; un número descartado no se reutiliza. El estado del estudio no cambia (`COMPLETADO` o `ENTREGADO`).
- **Quién**: iniciar, editar, firmar y descartar exige un técnico del área con registro profesional (`app.exigir_firmante`), la misma regla que para validar. Ni el admin ni Recepción. Un estudio `ANULADO` no se corrige.
- **Datos del paciente**: cada resultado guarda el sexo y la edad con que se eligió su rango. Si cambiaron, `firmar_correccion` falla con `RESULTADOS_DESACTUALIZADOS` hasta que se vuelvan a guardar todos los valores.
- **Obligatorios**: para firmar, cada parámetro obligatorio que tenía valor en la versión vigente debe seguir teniéndolo. Un obligatorio agregado al catálogo después no bloquea la corrección.
- **Lectura**: `resultados_estudio(estudio)` devuelve la vigente; `resultados_estudio(estudio, n)` una versión concreta (`resultado:<id>:v<n>` en `acceso_expediente`). Recepción solo lee la vigente.
- **Entregado**: si se corrige un estudio `ENTREGADO`, el paciente tiene un informe reemplazado. El frontend lo detecta comparando `estudio.entregado_at` con el `validado_at` de la versión vigente.

## 18. Inventario: insumos, lotes, kardex y semáforo (M4-01)

- **Tablas**: `proveedor`, `insumo` (categoría `REACTIVO`/`RADIOLOGIA`/`ASEO_GENERAL`, `unidad`, `area`, `stock_minimo`, `controla_caducidad`), `lote` y `movimiento_inventario` (kardex). Cantidades en `NUMERIC(12,3)`. Todas auditadas y sin DELETE.
- **Área del insumo**: `insumo.area` (FK a `area`) dice qué técnicos pueden registrar salidas manuales; `NULL` = insumo general, solo el admin.
- **El kardex es la única vía**: insertar en `movimiento_inventario` es lo que cambia `lote.cantidad_disponible`. El trigger `app.tg_movimiento_inventario_aplicar` bloquea el lote (`FOR UPDATE`), aplica la cantidad, rechaza el negativo (`STOCK_INSUFICIENTE`) y fija `saldo_lote`, `usuario_id` y `created_at`. `app.tg_lote_proteger` rechaza (`KARDEX_REQUERIDO`) cualquier otro cambio de la cantidad, para todos los roles, y no deja cambiar el resto de columnas del lote. Un lote nace con cantidad 0. El kardex es solo-agregar (`REGISTRO_INMUTABLE`).
- **Signo**: `ENTRADA` y `REVERSION` positivas; `CONSUMO`, `MERMA` y `SALIDA_MANUAL` negativas; `AJUSTE` cualquiera ≠ 0. `ENTRADA` lleva `proveedor_id` (y solo ella); `MERMA`, `AJUSTE` y `SALIDA_MANUAL` llevan motivo. M4-02 inserta `CONSUMO`/`REVERSION`/`MERMA` con `estudio_id` directamente en la tabla, dentro de su RPC.
- **Lote genérico** (P-24): un insumo con `controla_caducidad = false` tiene un solo lote `GENERICO` sin fecha, fuera del semáforo. `controla_caducidad` no cambia si el insumo ya tiene lotes (`INSUMO_CON_LOTES`).
- **Semáforo** (RF-32): `app.semaforo_lote(caducidad, hoy)` con `dias = caducidad − hoy`: `VERDE` > 45, `AMARILLO` 15–45, `ROJO` 1–14, `VENCIDO` ≤ 0. El "hoy" es parámetro para probar con fechas fijas; las vistas pasan `app.hoy()`. `app.icono_semaforo` da 🟢 🟡 🔴 ⛔.
- **Vistas** (`security_invoker`): `v_lote_semaforo` (lotes con caducidad) y `v_stock_insumo` (stock total, utilizable sin vencidos, `bajo_minimo` = utilizable < mínimo, y semáforo del lote con stock que vence primero).
- **Ingreso**: un lote vencido (vence hoy o antes) no se ingresa (`LOTE_VENCIDO`); el mismo número con otra caducidad, tampoco (`LOTE_CADUCIDAD_DISTINTA`). Un lote vencido con stock se saca con `salida_manual(..., 'MERMA')`.

```mermaid
erDiagram
  area ||--o{ insumo : "salidas del técnico"
  proveedor ||--o{ lote : "primer ingreso"
  proveedor ||--o{ movimiento_inventario : "ENTRADA"
  insumo ||--|{ lote : stock
  lote ||--o{ movimiento_inventario : kardex
  estudio ||--o{ movimiento_inventario : "CONSUMO (M4-02)"
  insumo { bigint id PK text codigo UK text categoria text unidad text area FK numeric stock_minimo bool controla_caducidad bool activo }
  proveedor { bigint id PK text nombre UK text ruc UK text telefono text correo text contacto bool activo }
  lote { bigint id PK bigint insumo_id FK text numero_lote date fecha_caducidad bool generico bigint proveedor_id FK numeric cantidad_disponible }
  movimiento_inventario { bigint id PK bigint lote_id FK bigint insumo_id FK text tipo numeric cantidad numeric saldo_lote bigint estudio_id FK bigint proveedor_id FK text motivo uuid usuario_id timestamptz created_at }
```

## 19. Receta (BOM), consumo FEFO, faltantes y reversión (M4-02)

- **Receta**: `receta_servicio` (`servicio_id`, `insumo_id`, `cantidad` > 0 por estudio, `activo`). La escribe el admin directo; `servicio_id` e `insumo_id` no cambian (se desactiva la línea y se crea otra). Una línea activa exige un insumo activo (`INSUMO_NO_DISPONIBLE`).
- **Cuándo se consume** (P-23): el trigger `AFTER UPDATE` `estudio_consumir_bom` llama a `app.consumir_bom` cuando un estudio pasa de `PENDIENTE` a `EN_PROCESO`, en la misma transacción que el cambio de estado (RNF-04). Esa transición ocurre una sola vez: devolver de `POR_VALIDAR` a `EN_PROCESO` no consume de nuevo. Las líneas inactivas y los insumos desactivados no se consumen.
- **FEFO** (RF-31, P-22): por insumo (en orden de `insumo_id`), lotes con stock ordenados por `fecha_caducidad` (el genérico, sin fecha, al final) y `id`, bloqueados `FOR UPDATE`. Consumibles (`app.lote_consumible(lote, caducidad, generico, hoy)`): genérico, 🟢 y 🟡 siempre; 🔴 solo con una fila en `autorizacion_lote_rojo`; vencido nunca. Un 🔴 autorizado entra en el orden FEFO normal (como vence antes, se usa primero). El "hoy" es parámetro de `app.consumir_bom` para los tests con fechas fijas (M4-07).
- **Faltante**: si no alcanza, se consume lo que hay y el resto va a `faltante_consumo` (`cantidad_requerida`, `cantidad` = lo que faltó, `causa` `SIN_STOCK` o `LOTE_ROJO_SIN_AUTORIZAR`). **No se bloquea la atención.** Un faltante se resuelve una sola vez: `resolver_faltante` (admin, con nota) o al anular el estudio (`resuelto_por` NULL = sistema). No mueve stock.
- **Autorización 🔴**: `autorizar_lote_rojo` (admin, con motivo) solo para lotes en rojo; una por lote, sin revocar (solo-agregar).
- **Anulación** (P-11, RF-42): `anular_orden(orden, motivo, insumos_usados)` llama a `app.revertir_consumo_orden` antes de pasar los estudios a `ANULADO`. Por cada (estudio, insumo, lote) con consumo neto > 0: `REVERSION` al mismo lote; si el par (estudio, insumo) está marcado como usado, además `MERMA` por la misma cantidad. Así el consumo neto del estudio anulado queda en 0 y la pérdida queda como merma (para el costo de M5-02). `anular_orden(orden, motivo)` se conserva y equivale a no marcar nada.
- **Orden de bloqueo**: orden → estudio → lotes (insumo, caducidad, lote), igual en consumo y en reversión: no hay deadlocks entre ellos.
- **Vistas** (`security_invoker`): `v_consumo_estudio` (consumo neto y merma por estudio e insumo) y `v_faltante_consumo` (faltantes con orden, servicio e insumo).
- **Seed**: recetas de ejemplo para varios servicios de LAB, ECO, RX y DEN. `LAB-HCG` consume `REA-HCG`, que tiene un lote 🔴 sin autorizar: FEFO lo salta.

```mermaid
erDiagram
  servicio ||--o{ receta_servicio : consume
  insumo ||--o{ receta_servicio : "en"
  lote ||--o| autorizacion_lote_rojo : "🔴 autorizado"
  estudio ||--o{ faltante_consumo : "no alcanzó"
  insumo ||--o{ faltante_consumo : ""
  estudio ||--o{ movimiento_inventario : "CONSUMO / REVERSION / MERMA"
  receta_servicio { bigint id PK bigint servicio_id FK bigint insumo_id FK numeric cantidad bool activo }
  autorizacion_lote_rojo { bigint id PK bigint lote_id FK "UK" text motivo uuid autorizado_por timestamptz created_at }
  faltante_consumo { bigint id PK bigint estudio_id FK bigint insumo_id FK numeric cantidad_requerida numeric cantidad text causa bool resuelto timestamptz resuelto_at uuid resuelto_por text nota_resolucion }
```

## 20. Stock mínimo y lista de reposición (M4-03)

- **Tabla** `lista_reposicion`: una fila cada vez que un insumo queda con stock utilizable (sin lotes vencidos, igual que `v_stock_insumo`) **por debajo** de `insumo.stock_minimo`. Guarda `stock_detectado`, `stock_minimo` y el `movimiento_id` que lo provocó. Auditada, sin DELETE, sin escritura directa para `authenticated`.
- **Sin duplicados**: índice único parcial `(insumo_id) WHERE estado IN ('PENDIENTE','PEDIDO')`; la inserción usa `ON CONFLICT DO NOTHING`, así que dos consumos simultáneos tampoco duplican.
- **Estados**: nace `PENDIENTE`; `PENDIENTE → PEDIDO` (admin, `marcar_reposicion_pedida`); `PENDIENTE | PEDIDO → RECIBIDO` al ingresar un lote del insumo. `RECIBIDO` es final. `app.tg_lista_reposicion_proteger` lo exige para cualquier rol (`TRANSICION_INVALIDA`, `REGISTRO_INMUTABLE`).
- **Detección** (`app.revisar_reposicion_insumo`): trigger `AFTER INSERT` en `movimiento_inventario` (cubre `salida_manual`, mermas y el consumo de M4-02 sin tocar sus RPC) y `AFTER UPDATE OF stock_minimo, activo` en `insumo`. Solo insumos activos con mínimo > 0. Como son triggers AFTER, en un `INSERT` de varias filas se evalúan con el stock final de la sentencia.
- **Entrada**: una `ENTRADA` marca `RECIBIDO` la fila abierta del insumo y luego vuelve a revisar: si el ingreso no alcanza el mínimo, entra una `PENDIENTE` nueva (decisión M4-03: "recibido" = llegó mercadería; la nueva fila refleja que aún falta).
- **Vencimientos**: que un lote venza no genera movimiento; `revisar_lista_reposicion()` (admin, idempotente) recorre los insumos y agrega los que quedaron bajo el mínimo. M4-06 la llama al abrir el panel de alertas.
- **Vista** `v_lista_reposicion` (`security_invoker`): fila + insumo + `stock_actual`, `stock_minimo_actual` y `faltante` para el panel y la impresión.

```mermaid
erDiagram
  insumo ||--o{ lista_reposicion : "bajo mínimo"
  movimiento_inventario |o--o{ lista_reposicion : "lo detectó"
  movimiento_inventario |o--o{ lista_reposicion : "ENTRADA que lo recibió"
  lista_reposicion { bigint id PK bigint insumo_id FK text estado numeric stock_detectado numeric stock_minimo bigint movimiento_id FK timestamptz pedido_at uuid pedido_por FK timestamptz recibido_at bigint recibido_movimiento_id FK }
```

## 21. Egresos, ingresos extraordinarios y caja chica (M5-01)

- **`egreso`** (RF-23): `categoria` `GASTOS_FIJOS` (alquiler, servicios, nómina) | `INSUMOS_REACTIVOS` (facturas de proveedores de insumos) | `MANTENIMIENTO` | `CAJA_CHICA`; `concepto`, `monto` (> 0), `forma_pago` (`EFECTIVO` | `TRANSFERENCIA`), `comprobante` y `ruc` (13 dígitos) opcionales, `proveedor_id` opcional, `fecha_pago` (jornada de Ecuador, no futura).
- **Caja chica** (RF-24, P-14, P-28): solo `CAJA_CHICA` lleva `sesion_id` y siempre en efectivo (`CHECK egreso_caja_chica_en_sesion`, `egreso_caja_chica_efectivo`). Sale de la sesión `ABIERTA`/`REABIERTA` de hoy de quien la registra (`app.sesion_caja_abierta()`, `FOR SHARE`: el cierre espera) y su `fecha_pago` es la jornada. Las demás categorías **no tocan la caja diaria** aunque se paguen en efectivo.
- **`ingreso_extraordinario`** (RF-22): ingresos que no son cobros de órdenes. En `EFECTIVO` entra por la sesión abierta de hoy de quien lo registra (`sesion_id` obligatorio); por `TRANSFERENCIA` lleva `referencia` y no tiene sesión (`CHECK ingreso_extraordinario_efectivo_en_sesion`, `_referencia_segun_forma`).
- **Cuadre**: `efectivo esperado = fondo + pagos ef. − devoluciones ef. − caja chica + extraordinarios ef.` (sin anulados). `cerrar_caja` congela ambos totales en `cierre_caja`.
- **Roles**: Recepción registra y anula solo **caja chica** en su sesión de hoy (otro día → `ANULACION_SOLO_ADMIN`; ajena → `NO_ENCONTRADO`). Todo lo demás (otras categorías, ingresos extraordinarios, anulaciones de días anteriores) es del admin. Un ingreso extraordinario en efectivo sale de la caja abierta del admin.
- **Anulación** con motivo (`anulado_at`, `anulado_por`, `motivo_anulacion`, todos o ninguno). Una caja chica o ingreso de una sesión `CERRADA` no se anula sin que el admin la reabra (`CAJA_CERRADA`); al volver a cerrar, el nuevo `cierre_caja` refleja la anulación.
- **Seguridad** (revisión de M2-01): RLS de solo `SELECT` (admin todo; recepción, la caja chica de sus sesiones; ingresos solo admin). Escrituras solo por RPC `SECURITY DEFINER`. `app.egresos_efectivo_sesion` / `app.ingresos_efectivo_sesion` con `revoke execute ... from public, anon, authenticated` tras el `CREATE OR REPLACE`. El bloqueo post-cierre también rechaza `DELETE` por fila (además de `<tabla>_sin_delete`).
- **P&G (M5-02)**: usa `egreso.fecha_pago` y `ingreso_extraordinario.fecha` (índices parciales sin anulados). Ver §22.

```mermaid
erDiagram
  sesion_caja ||--o{ egreso : "caja chica"
  sesion_caja ||--o{ ingreso_extraordinario : "en efectivo"
  proveedor |o--o{ egreso : "factura"
  egreso { bigint id PK text categoria text concepto numeric monto text forma_pago text comprobante text ruc bigint proveedor_id FK date fecha_pago bigint sesion_id FK "solo CAJA_CHICA" timestamptz anulado_at uuid anulado_por FK text motivo_anulacion }
  ingreso_extraordinario { bigint id PK text concepto numeric monto text forma_pago text referencia date fecha bigint sesion_id FK "solo EFECTIVO" timestamptz anulado_at uuid anulado_por FK text motivo_anulacion }
```

## 22. Estado de resultados y costo de consumo (M5-02)

- **Base caja** (RF-25, P-26): `public.estado_resultados(desde, hasta)` (solo admin) suma por jornadas de Ecuador `[desde, hasta]`. Un instante cae en la jornada `app.hoy(instante)`; el rango se filtra como `[app.inicio_jornada(desde), app.inicio_jornada(hasta + 1))` para usar los índices por `created_at`.
  - **Ingresos** = cobros (`pago` sin anular, por `created_at`) − devoluciones (`devolucion`, por `created_at`) + extraordinarios (`ingreso_extraordinario` sin anular, por `fecha`). Un pago anulado es una corrección de registro, no dinero recibido; la devolución de una orden anulada resta en la jornada en que se devolvió (puede ser otro período que el cobro).
  - **Egresos** por categoría (`GASTOS_FIJOS`, `INSUMOS_REACTIVOS`, `MANTENIMIENTO`, `CAJA_CHICA`; siempre las cuatro, en 0 si no hubo) = `egreso` sin anular, por `fecha_pago`.
  - **Utilidad neta** = ingresos − egresos. Todo en `NUMERIC`, al centavo.
- **Sin doble conteo** (P-27): la factura del proveedor (`egreso` `INSUMOS_REACTIVOS`) es el gasto. El consumo de inventario **no** entra al P&G; va en el reporte aparte.
- **Costo de consumo** (`public.costo_consumo(desde, hasta)`, solo admin, informativo): por insumo, movimientos del kardex en el rango: consumo neto (`CONSUMO` − `REVERSION`), `MERMA` y `SALIDA_MANUAL` (`ENTRADA` y `AJUSTE` no son consumo). `CONSUMO`, `MERMA` y `SALIDA_MANUAL` se valoran al costo vigente en su jornada; una `REVERSION`, al costo de los `CONSUMO` previos del mismo (estudio, insumo, lote), promedio ponderado (TITA-210), así un consumo revertido neta 0. Sin `CONSUMO` enlazado: costo de su jornada. Sin costo registrado: el movimiento vale `NULL`, no suma (cuenta como 0) y la línea sale con `sin_costo = true`.
- **`costo_insumo`**: historial de costo unitario (`NUMERIC(12,4)`, USD por unidad del insumo) con `vigente_desde`. Solo-agregar (auditada, sin UPDATE ni DELETE): un precio nuevo o una corrección es otra fila; el vigente en una fecha es el de mayor `vigente_desde <= fecha` y, a igual fecha, el de mayor `id` (`app.costo_insumo_vigente`). Se escribe con `public.registrar_costo_insumo` (admin; vigencia no futura). RLS: solo el admin la ve.
- **Índices** nuevos: `pago (created_at) WHERE anulado_at IS NULL`, `devolucion (created_at)`, `movimiento_inventario (created_at) WHERE tipo IN (CONSUMO, REVERSION, MERMA, SALIDA_MANUAL)`, `costo_insumo (insumo_id, vigente_desde DESC, id DESC)`.
- **Seed**: costos ficticios para casi todos los insumos (REA-GLU con dos vigencias); ASE-ALCOH queda sin costo para mostrar `sin_costo`.

```mermaid
erDiagram
  insumo ||--o{ costo_insumo : "costo vigente desde"
  insumo ||--o{ movimiento_inventario : "consumo valorado"
  costo_insumo { bigint id PK bigint insumo_id FK numeric costo_unitario date vigente_desde text nota timestamptz created_at uuid created_by FK }
```

- **Panel del negocio** (TITA-235): `public.panel_negocio(desde, hasta)` (admin y dueño, solo lectura) usa el mismo cálculo que `estado_resultados` (`app.estado_resultados_calculo`, interno y sin comprobación de rol, para que el resumen diario funcione aunque cierre la caja Recepción o corra pg_cron; TITA-284) para ingresos, egresos y utilidad, así cuadra siempre. Los ingresos por área y por forma de pago reparten los mismos movimientos (`app.panel_movimientos`): cada pago o devolución se prorratea por precio de estudio con el método del mayor resto, sin perder centavos. Contrato en `docs/contratos.md`.

## 23. Notificaciones (outbox) (M6-01)

- **`public.notificacion`** es una cola persistente: canal `EMAIL|WHATSAPP`, tipo `TURNO|RESULTADO`, estado `PENDIENTE|ENVIANDO|ENVIADA|FALLIDA|CANCELADA`, `intentos`, `proximo_intento_at`, `vence_at`, `ultimo_error`. Auditada y sin `DELETE`. Solo la leen admin y Recepción; nadie la escribe con su sesión.
- **Se encola por trigger**, en la transacción que la origina: `orden_notificar_turno` (AFTER INSERT en `orden`) y `estudio_notificar_resultado` (al pasar a `COMPLETADO`), solo si el paciente tiene correo. Únicas por orden (TURNO) y por estudio (RESULTADO) y canal. Los triggers son `SECURITY DEFINER` porque quien firma el estudio (técnico) no ve el correo del paciente.
- **Despacho**: `app.despachar_notificaciones()` (pg_cron cada 2 min, como sistema) envía por pg_net a la Edge Function `enviar-notificaciones` y, en la pasada siguiente, lee `net._http_response`: `200` → `ENVIADA`, `422` → `FALLIDA`, otro código o sin respuesta → `PENDIENTE` con espera 1, 2, 4… hasta 60 min, hasta `vence_at` (TURNO 2 días, RESULTADO 7). La función no escribe en la BD, así que no necesita `x-actor-id` (§9).
- El mensaje no lleva valores clínicos: solo paciente, orden, turnos y servicio. Detalle y operación: [notificaciones.md](notificaciones.md).

## 24. Perfiles de exámenes (TITA-245)

- **`public.perfil_examen`** (nombre único sin distinguir mayúsculas, `activo`) y **`public.perfil_examen_servicio`** (`perfil_id`, `servicio_id`, `activo`; único por par). Un perfil **solo agrupa** servicios: no tiene precio propio ni descuento; cada servicio cobra su precio vigente (P-13) y el total es la suma.
- Sin borrado: quitar un servicio de un perfil deja su línea con `activo = false`. Auditadas.
- Lectura: todo usuario activo. Escritura: nadie directo; solo `guardar_perfil_examen` (admin y dueño), que deja los servicios del perfil exactamente como la lista recibida. No se puede **agregar** un servicio desactivado (sí se conserva si ya estaba).
- Recepción usa `expandir_perfil_examen`: devuelve los servicios activos con su precio vigente y, aparte, los desactivados (`omitidos`) para avisar. La orden se crea con `crear_orden(p_servicios)` como siempre, así que es idéntica a agregar los servicios uno a uno (pgTAP `37_perfil_examen_test.sql`).
- Perfiles iniciales en la migración (datos de referencia): Perfil lipídico, Prenatal, Control diabético, Hepático y Renal. Se ajustan desde el Catálogo.

```mermaid
erDiagram
  perfil_examen ||--o{ perfil_examen_servicio : "perfil_id"
  servicio ||--o{ perfil_examen_servicio : "servicio_id"
  perfil_examen { bigint id PK text nombre UK bool activo }
  perfil_examen_servicio { bigint id PK bigint perfil_id FK bigint servicio_id FK bool activo }
```
