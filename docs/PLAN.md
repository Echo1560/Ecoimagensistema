# Plan de ejecución: Ecoimagen Rocafuerte

> Sistema de Gestión Médico-Operativo, Inventario y Contabilidad.
> Proyecto Multica: **Ecoimagen Rocafuerte** (`f4f23e28-925d-47a4-ae86-26613c25440e`).
> Estado: **borrador v1 para aprobación** · 2026-11-28 · Autor: Project Planner (Director).
> Este archivo se guardará en el repo como `docs/PLAN.md` cuando el repositorio exista (issue M0-01).

## 1. Decisiones confirmadas (respuestas de Marcos a la Fase 1)

| # | Decisión |
|---|---|
| P-01 | Hay internet, **pero el sistema debe seguir funcionando sin internet** (trabajo local) |
| P-02 | El proyecto Multica ya está creado. **Marcos crea el repo y lo agrega como recurso** |
| P-03 | Supabase **plan gratuito** por ahora |
| P-04 | Sin cláusulas de transferencia de datos ni de consentimiento |
| P-05 | Tipo de identificación (cédula, pasaporte, otro) + validación módulo 10. La edad se calcula. **El teléfono es obligatorio** (celular, para WhatsApp). El correo es opcional |
| P-06 | Los menores usan la identificación del representante + sufijo, y un campo `representante` |
| P-07 | Los turnos se reinician cada día y por área: `LAB`, `ECO`, `RX`, `DEN` |
| P-08 | Médico solicitante y adjunto de la orden externa, ambos opcionales |
| P-09 | Pago mixto: una orden se paga en efectivo, por transferencia o con ambos (varios pagos) |
| P-10 | `estado_pago` empieza en `Pendiente`. No se atiende sin el pago completo. No hay crédito |
| P-11 | Anulación con motivo (Recepción con caja abierta y estudio sin iniciar; si no, Admin) y devolución vinculada. **Insumos: solo se pierden (merma) si se marcan explícitamente como usados. Si no, vuelven al stock en su mismo lote** |
| P-12 | Descuentos con motivo, aplicados o autorizados por el Admin. Sin convenios |
| P-13 | Recibo interno sin IVA. El precio del catálogo es el precio final |
| P-14 | Una sesión de caja por cajero y jornada. La caja chica sale de esa sesión. El Admin reabre con motivo |
| P-15 | Recibo secuencial sin saltos `REC-000001`. Un recibo anulado conserva su número |
| P-16 | Estado `Pendiente → En_Proceso → Por_Validar → Completado → Entregado` (+ `Anulado`), separado del tiempo de entrega (`Rutina`/`Especial`) y de la fecha compromiso |
| P-17 | Valida un Técnico (usuario, fecha, registro profesional). Puede ser el mismo que ingresó los valores |
| P-18 | Rangos de referencia por parámetro, con sexo y edad opcionales. Valores fuera de rango resaltados |
| P-19 | Retiro impreso + enlace con token que expira a los 7 días y pide la fecha de nacimiento. Cada descarga queda registrada |
| P-20 | `sexo` obligatorio |
| P-21 | Stock por lote + kardex, sin stock negativo |
| P-22 | Lote 🔴 fuera del consumo automático, salvo autorización del Admin con motivo. Lote vencido bloqueado siempre. Sin stock no se bloquea la atención: se registra un faltante y se alerta |
| P-23 | El consumo BOM ocurre al pasar el estudio a `En_Proceso` |
| P-24 | Insumos sin caducidad en un lote genérico, fuera del semáforo |
| P-25 | Salidas manuales con motivo |
| P-26 | Estado de resultados en base a caja |
| P-27 | La factura del proveedor es el gasto. El consumo de inventario **no** entra en el P&G; va en un reporte aparte |
| P-28 | La caja chica sale de la sesión. Los demás egresos no tocan la caja diaria |
| P-29 | **Recepción puede ver y reimprimir resultados (solo lectura, con registro de acceso)** como respaldo para los pacientes que no usan WhatsApp ni correo |
| P-30 | Respaldo diario + **copia semanal local** en el mismo equipo o servidor del sistema |
| P-31 | Sin texto de consentimiento por ahora |
| P-32 | Sin cierre de sesión por inactividad ni 2FA |
| Extra | **Imágenes y PDF clínicos se guardan localmente** (no en la nube) para ahorrar costos |
| Extra | **Primero una demo** para que el dueño pruebe (GitHub Pages + Supabase gratis, o en el PC de Marcos). El despliegue definitivo (nube o local en el centro) se decide después |

## 2. Arquitectura

### 2.1 Idea central: un solo código, tres entornos
Toda la lógica vive en **Postgres + Supabase** (migraciones, RLS, funciones SQL, Edge Functions). Supabase es open source y se puede **autoalojar con Docker**, así que el mismo código corre:

| Entorno | Para qué | Frontend | Backend | Archivos clínicos | ¿Sin internet? |
|---|---|---|---|---|---|
| **Desarrollo** | Agentes y CI | `vite dev` | `supabase start` (Docker local) | Storage local | Sí |
| **Demo** (ahora) | Que el dueño pruebe con datos ficticios | GitHub Pages | Supabase Cloud **gratis** | Supabase Storage (solo archivos de prueba, cuota gratuita) | No |
| **Demo alternativa** | Probar en el PC de Marcos | `vite preview` o servidor estático | `supabase start` (Docker) | Disco local | Sí |
| **Producción** (a decidir) | Operación real | Servidor del PC del centro (LAN) | **Supabase autoalojado** en un PC o servidor del centro | **Disco local** del servidor (+ copia semanal) | **Sí**: la red local funciona aunque se caiga internet |

**Cómo se trabaja sin internet:** las computadoras de Recepción y de las áreas se conectan por la red local al servidor del centro. Si se cae internet, solo se detienen el envío de correos o WhatsApp y el acceso desde fuera. Esos envíos esperan en una **cola (outbox)** y salen solos cuando vuelve la conexión.

> Descartado: un modo offline en cada navegador, con base local y sincronización. Duplica la lógica de caja e inventario y abre conflictos de cuadre y de FEFO. Un único servidor en la LAN mantiene una sola fuente de verdad.

```mermaid
flowchart LR
  subgraph Centro["Ecoimagen (red local)"]
    R[PC Recepción/Caja<br/>navegador + impresora 80 mm]
    L[PC Laboratorio]
    I[PC Eco / RX]
    S[(Servidor local<br/>Supabase autoalojado<br/>Postgres + Auth + Storage)]
    D[[Disco local<br/>imágenes/PDF + backups semanales]]
    R & L & I -->|LAN| S
    S --- D
  end
  S -.->|cuando hay internet| N[Correo / WhatsApp<br/>outbox]
  subgraph Demo["Demo (ahora)"]
    GP[GitHub Pages] --> SC[(Supabase Cloud gratis)]
  end
```

### 2.2 Stack
| Capa | Tecnología |
|---|---|
| Frontend | React + TypeScript + Vite, Tailwind + shadcn/ui, React Router con `HashRouter` (compatible con GitHub Pages), TanStack Query, formularios con Zod |
| Datos y API | Postgres 15 (Supabase). Lectura por PostgREST con RLS. **Escrituras críticas solo por funciones RPC** (`SECURITY DEFINER`, validan el rol dentro de la función) |
| Auth | Supabase Auth (email y clave). Rol en `perfil_usuario`, leído en las políticas RLS |
| Archivos | Abstracción `almacenamiento` con un bucket privado de Supabase Storage. En producción el backend de Storage usa el disco local. Descarga solo con URL firmada de corta duración |
| Asíncrono | Edge Functions: `enviar-notificaciones` (vacía la outbox), `enlace-resultado` (valida token + fecha de nacimiento) |
| Impresión | Vistas HTML/CSS de 80 mm + `window.print()`. Plan B: agente local ESC/POS |
| Tests | Vitest (unidad), pgTAP (BD: cuadre, bloqueo, BOM, FEFO, semáforo, P&G), Playwright (E2E del flujo de ventanilla) |
| CI/CD | GitHub Actions: lint, typecheck, tests, `supabase db reset` + pgTAP. Deploy de la demo a GitHub Pages y migraciones a Supabase Cloud |

### 2.3 Reglas técnicas (obligatorias para todo el equipo)
1. Dinero en `NUMERIC(12,2)` en BD y `string`/decimal en TS (nunca `number` para operar montos). Los cálculos de dinero se hacen en SQL.
2. Toda operación que mueve caja o inventario es **una sola función RPC transaccional** y escribe en `audit_log`.
3. Sin `DELETE` en tablas de negocio: está revocado por permisos y bloqueado por trigger. Se anula con `motivo` + `anulado_por` + `anulado_at`.
4. Los permisos se validan en RLS y en las RPC, no solo en la UI.
5. Zona horaria `America/Guayaquil`. La "jornada" se calcula en esa zona.
6. Contadores (turnos, recibos, códigos de orden) en tablas con `SELECT … FOR UPDATE`. FEFO con bloqueo de fila del lote.
7. Nunca se suben secretos ni datos reales al repo. Los seeds son solo ficticios.
8. Tests obligatorios: cuadre de caja, bloqueo post-cierre, BOM, FEFO, semáforo (fechas fijas) y estado de resultados.

### 2.4 Roles y permisos
| Recurso | Admin | Recepción/Caja | Técnico (Lab/Tecnólogo/Radiólogo) |
|---|---|---|---|
| Pacientes (datos) | CRUD (sin borrar) | Crear/editar | Ver |
| Órdenes, cobros, turnos | Todo + anular siempre | Crear, cobrar, anular (caja abierta, estudio sin iniciar) | Ver |
| Descuentos | Aplicar/autorizar | Solicitar (con autorización del Admin) | — |
| Caja (sesión, arqueo, cierre) | Todo + reabrir | Su propia sesión | — |
| Resultados y archivos | Todo | **Ver/reimprimir (registrado)** | Ingresar, subir, validar (su área) |
| Catálogo y precios, BOM | Editar | Ver | Ver |
| Inventario | Todo | Ver | Ver + salidas manuales de su área |
| Egresos/ingresos, P&G | Todo | Egresos de caja chica en su sesión | — |
| Usuarios, auditoría | Todo | — | — |

## 3. Requerimientos (trazables)

Los IDs de RF-01 a RF-41 y de RNF-01 a RNF-16 son los de la Fase 1, con estos ajustes:
- **RF-01:** el teléfono es obligatorio y el correo opcional; se agrega `sexo`.
- **RF-37 / RF-38:** el MVP usa correo + botón de WhatsApp manual (`wa.me` prellenado, sin costo de API). La API de WhatsApp queda para después.
- **RNF-08:** control de acceso por rol + registro de accesos a expedientes, sin consentimiento formal (P-04, P-31).

Nuevos:

| ID | Requerimiento |
|---|---|
| RF-42 | Reversión de insumos al anular: devolver al lote o registrar merma según lo que se marque (P-11) |
| RF-43 | Recepción ve y reimprime resultados, solo lectura y con registro de acceso (P-29) |
| RNF-17 | Operación sin internet en la red local; notificaciones en cola persistente |
| RNF-18 | Imágenes y PDF clínicos guardados localmente en producción |
| RNF-19 | Demo publicada (GitHub Pages + Supabase gratis) y alternativa ejecutable en un PC |
| RNF-20 | Paquete de instalación local reproducible (Docker) y documentado |

## 4. Modelo de datos

```mermaid
erDiagram
  perfil_usuario ||--o{ sesion_caja : abre
  perfil_usuario { uuid id PK "auth.users" text nombre text rol "admin|recepcion|tecnico" text area "LAB|ECO|RX|DEN|null" text registro_profesional bool activo }

  paciente ||--o{ orden : tiene
  paciente { bigint id PK text tipo_identificacion "CEDULA|PASAPORTE|OTRO" text identificacion "UK(tipo,identificacion)" text nombres text apellidos text sexo date fecha_nacimiento text telefono "obligatorio" text correo text direccion text representante timestamptz created_at uuid created_by }

  area ||--o{ servicio : agrupa
  area { text codigo PK "LAB|ECO|RX|DEN" text nombre text prefijo_turno }
  servicio ||--o{ estudio : se_presta_como
  servicio ||--o{ receta_servicio : consume
  servicio ||--o{ parametro_lab : mide
  servicio { bigint id PK text codigo UK text nombre text area FK numeric precio text tiempo_entrega "RUTINA|ESPECIAL" int horas_estimadas bool activo }

  orden ||--|{ estudio : contiene
  orden ||--o{ pago : recibe
  orden ||--o{ devolucion : genera
  orden ||--o| recibo : emite
  orden ||--o{ turno : asigna
  orden { bigint id PK text codigo UK bigint paciente_id FK text origen "EXTERNA|VENTANILLA" text medico_solicitante text adjunto_orden numeric subtotal numeric descuento text descuento_motivo uuid descuento_autorizado_por numeric total text estado_pago "PENDIENTE|PAGADO|ANULADO" timestamptz anulado_at uuid anulado_por text motivo_anulacion uuid created_by timestamptz created_at }

  estudio ||--o{ resultado_lab : registra
  estudio ||--o{ archivo_estudio : adjunta
  estudio ||--o{ movimiento_inventario : provoca
  estudio { bigint id PK bigint orden_id FK bigint servicio_id FK numeric precio_unitario text estado "PENDIENTE|EN_PROCESO|POR_VALIDAR|COMPLETADO|ENTREGADO|ANULADO" text tiempo_entrega timestamptz fecha_compromiso uuid validado_por timestamptz validado_at text observaciones }

  turno { bigint id PK bigint orden_id FK text area FK date fecha int numero text codigo "LAB-012" }
  contador { text clave PK "turno:LAB:2026-11-28 | recibo | orden" bigint ultimo }

  sesion_caja ||--o{ pago : registra
  sesion_caja ||--o{ conteo_denominacion : arquea
  sesion_caja ||--o{ egreso : "caja chica"
  sesion_caja { bigint id PK uuid cajero_id FK date jornada numeric fondo_inicial timestamptz abierta_at timestamptz cerrada_at numeric efectivo_esperado numeric efectivo_contado numeric diferencia text estado "ABIERTA|CERRADA|REABIERTA" text motivo_reapertura }
  conteo_denominacion { bigint sesion_id FK numeric denominacion int cantidad }
  pago { bigint id PK bigint orden_id FK bigint sesion_id FK text metodo "EFECTIVO|TRANSFERENCIA" numeric monto text referencia "obligatoria si transferencia" timestamptz anulado_at }
  devolucion { bigint id PK bigint orden_id FK bigint sesion_id FK text metodo numeric monto text motivo }
  recibo { bigint id PK text numero UK "REC-000001" bigint orden_id FK timestamptz emitido_at text proveedor_fiscal "INTERNO|SRI_*" text ref_fiscal }

  parametro_lab ||--o{ rango_referencia : define
  parametro_lab ||--o{ resultado_lab : valor
  parametro_lab { bigint id PK bigint servicio_id FK text codigo "estable, LOINC opc." text nombre text unidad int orden text tipo "NUMERICO|TEXTO|OPCION" }
  rango_referencia { bigint id PK bigint parametro_id FK text sexo int edad_min_meses int edad_max_meses numeric minimo numeric maximo text texto }
  resultado_lab { bigint id PK bigint estudio_id FK bigint parametro_id FK bigint correccion_id FK text valor text operador bool fuera_rango text origen "MANUAL|EQUIPO" text equipo uuid ingresado_por }
  archivo_estudio { bigint id PK bigint estudio_id FK text ruta_storage text mime bigint bytes uuid subido_por }

  proveedor ||--o{ lote : provee
  proveedor { bigint id PK text ruc text nombre text telefono }
  insumo ||--|{ lote : stock
  insumo ||--o{ receta_servicio : en
  insumo { bigint id PK text codigo UK text nombre text categoria "REACTIVO|RADIOLOGIA|ASEO_GENERAL" text unidad numeric stock_minimo bool controla_caducidad }
  lote ||--o{ movimiento_inventario : kardex
  lote { bigint id PK bigint insumo_id FK text numero_lote date fecha_caducidad numeric cantidad_disponible bigint proveedor_id FK uuid autorizado_rojo_por text motivo_autorizacion }
  movimiento_inventario { bigint id PK bigint lote_id FK text tipo "ENTRADA|CONSUMO|REVERSION|MERMA|AJUSTE|SALIDA_MANUAL" numeric cantidad bigint estudio_id FK text motivo uuid usuario timestamptz at }
  receta_servicio { bigint servicio_id FK bigint insumo_id FK numeric cantidad }
  faltante_consumo { bigint id PK bigint estudio_id FK bigint insumo_id FK numeric cantidad bool resuelto }
  lista_reposicion { bigint id PK bigint insumo_id FK timestamptz creado_at text estado "PENDIENTE|PEDIDO|RECIBIDO" }

  egreso { bigint id PK text categoria "GASTOS_FIJOS|INSUMOS_REACTIVOS|MANTENIMIENTO|CAJA_CHICA" text concepto numeric monto text forma_pago text comprobante_ruc bigint proveedor_id FK bigint sesion_id FK "solo caja chica" date fecha_pago uuid usuario timestamptz anulado_at }
  ingreso_extraordinario { bigint id PK text concepto numeric monto text forma_pago bigint sesion_id FK date fecha uuid usuario timestamptz anulado_at }

  notificacion { bigint id PK bigint paciente_id FK text canal "EMAIL|WHATSAPP" text tipo "TURNO|RESULTADO" jsonb payload text estado "PENDIENTE|ENVIADA|FALLIDA" int intentos timestamptz enviada_at }
  enlace_resultado { bigint id PK bigint orden_id FK text token_hash timestamptz expira_at int descargas }
  audit_log { bigint id PK text tabla text registro_id text accion jsonb antes jsonb despues uuid usuario timestamptz at }
  acceso_expediente { bigint id PK bigint paciente_id FK uuid usuario text recurso timestamptz at }
```

Notas del modelo:
- **Stock** de un insumo = `SUM(lote.cantidad_disponible)`. `cantidad_disponible` solo cambia dentro de las RPC que escriben `movimiento_inventario`.
- **Semáforo:** vista `v_lote_semaforo`. `dias = fecha_caducidad − hoy(America/Guayaquil)`: 🟢 >45, 🟡 15–45, 🔴 <15, ⛔ ≤0 (vencido).
- **Efectivo esperado** = fondo inicial + pagos en efectivo − devoluciones en efectivo − egresos de caja chica + ingresos extraordinarios en efectivo de la sesión.
- **P&G (base caja)** = (pagos − devoluciones + ingresos extraordinarios) − egresos, por fecha de cobro o pago y en el rango pedido.
- **Bloqueo post-cierre:** trigger que rechaza INSERT/UPDATE en `pago`, `devolucion`, `egreso` e `ingreso_extraordinario` cuando la sesión está `CERRADA`, salvo una RPC de Admin que registra el motivo.
- **Facturación:** el `recibo` lleva `proveedor_fiscal`. La RPC `emitir_comprobante` llama a un adaptador (`INTERNO` en el MVP) para enchufar SRI después.
- **Equipos de laboratorio:** `resultado_lab.origen/equipo` y `parametro_lab.codigo` estable permiten importar desde Dirui, Mindray o i-Chroma más adelante.

## 5. Milestones e issues

Ajustes a los milestones sugeridos, con su justificación:
- La **apertura de sesión de caja** pasa de M2 a **M1**, porque el cobro necesita una sesión abierta.
- Hay un **checkpoint de demo** al final de M2: el dueño ya puede probar admisión y caja completas.
- M7 incluye el **paquete de instalación local sin internet**, listo para cuando se decida el despliegue.

Leyenda de agentes:
- **DB:** Database Architect
- **BE:** Backend Dev
- **FE:** Frontend Dev
- **QA:** Test Engineer
- **OPS:** DevOps Engineer
- **SEC:** Security Reviewer

Todo PR pasa por PR Reviewer. Los que tocan auth, RLS, storage o secretos pasan también por Security Reviewer.

### M0 — Fundaciones
| ID | Título | Agente | Talla | Depende de |
|---|---|---|---|---|
| M0-01 | Crear el esqueleto del repo (Vite + React + TS, lint, Vitest, estructura, `docs/PLAN.md`) | FE | S | Repo creado |
| M0-02 | Configurar CI (lint, typecheck, tests, `supabase db reset` + pgTAP) | OPS | M | M0-01 |
| M0-03 | Publicar la demo (GitHub Pages + Supabase Cloud gratis + migraciones automáticas) | OPS | M | M0-02, credenciales |
| M0-04 | Crear el esquema base: `perfil_usuario`, roles, helpers RLS, zona horaria, convenciones de dinero | DB | M | M0-01 |
| M0-05 | Implementar `audit_log`, `acceso_expediente` y bloqueo de DELETE | DB | M | M0-04 |
| M0-06 | Definir contratos: tipos generados, convenciones RPC y errores en español | BE | S | M0-04 |
| M0-07 | Implementar login, layout en español, navegación por rol y gestión de usuarios (Admin) | FE | M | M0-06 |
| M0-08 | Cargar seeds ficticios: usuarios demo por rol y catálogo del documento | DB | S | M0-04 |

### M1 — Admisión y cobro
| ID | Título | Agente | Talla | Depende de |
|---|---|---|---|---|
| M1-01 | Crear tabla `paciente` con validación de cédula, edad calculada e índice de búsqueda | DB | M | M0-05 |
| M1-02 | Crear `area` y `servicio` con el catálogo del documento | DB | S | M0-05 |
| M1-03 | Crear órdenes, estudios, turnos y contadores (RPC `crear_orden`) | DB | L | M1-01, M1-02 |
| M1-04 | Crear sesión de caja (apertura), pagos mixtos y recibo con adaptador fiscal `INTERNO` (RPC `registrar_pago`) | DB | M | M1-03 |
| M1-05 | Construir la UI de búsqueda por cédula y la ficha de paciente | FE | M | M0-07, M1-01 |
| M1-06 | Construir la UI de catálogo de servicios y precios (Admin) | FE | S | M1-02 |
| M1-07 | Construir la UI de nueva orden + cobro mixto + descuento autorizado | FE | M | M1-04, M1-05 |
| M1-08 | Imprimir recibo y turno en 80 mm (prueba con la impresora real) | FE | M | M1-07 |
| M1-09 | Implementar anulación de orden y cobro con devolución (RPC + UI) | DB+FE | M | M1-04 |
| M1-10 | Escribir tests: cédula, contadores concurrentes, pago mixto, anulación | QA | S | M1-04 |

### M2 — Caja
| ID | Título | Agente | Talla | Depende de |
|---|---|---|---|---|
| M2-01 | Implementar arqueo por denominación, cuadre, cierre, bloqueo post-cierre y reapertura Admin | DB | M | M1-04 |
| M2-02 | Construir la UI de apertura, arqueo y cierre + reporte imprimible de faltante/sobrante | FE | M | M2-01 |
| M2-03 | Escribir tests obligatorios: cuadre de caja y bloqueo post-cierre | QA | S | M2-01 |
| M2-04 | **Checkpoint demo 1**: publicar y escribir la guía de prueba para el dueño | OPS | XS | M2-02 |

### M3 — Resultados
| ID | Título | Agente | Talla | Depende de |
|---|---|---|---|---|
| M3-01 | Implementar estados de estudio, fecha compromiso, parámetros, rangos, resultados y validación | DB | L | M1-03 |
| M3-02 | Crear la abstracción de almacenamiento: bucket privado, URL firmada, registro de accesos (local en producción) | BE | M | M0-05 |
| M3-03 | Construir la bandeja de trabajo por área (pendientes y atrasados) y el cambio de estado | FE | M | M3-01 |
| M3-04 | Construir el ingreso de resultados de laboratorio + validación + PDF de resultados | FE+BE | L | M3-01 |
| M3-05 | Construir la carga de PDF e imágenes para Eco y RX | FE | S | M3-02 |
| M3-06 | Construir el historial clínico unificado | FE | M | M3-04, M3-05 |
| M3-07 | Construir la vista de resultados para Recepción (solo lectura, registrada) + reimpresión | FE | S | M3-06 |
| M3-08 | Cargar seeds de parámetros y rangos de ejemplo | DB | S | M3-01 |

### M4 — Inventario
| ID | Título | Agente | Talla | Depende de |
|---|---|---|---|---|
| M4-01 | Crear insumos, lotes, proveedores, kardex y vista de semáforo | DB | M | M0-05 |
| M4-02 | Implementar BOM + consumo FEFO al pasar a `En_Proceso`, faltantes, autorización 🔴 y reversión o merma | DB | L | M4-01, M3-01 |
| M4-03 | Implementar stock mínimo y lista de reposición automática | DB | S | M4-01 |
| M4-04 | Construir la UI de insumos, ingreso de lotes, salidas manuales y kardex | FE | M | M4-01 |
| M4-05 | Construir la UI de receta por servicio (BOM) | FE | S | M4-02 |
| M4-06 | Construir la UI de alertas: semáforo, stock mínimo y lista de reposición | FE | S | M4-03 |
| M4-07 | Escribir tests obligatorios: BOM, FEFO, semáforo con fechas fijas y reversión | QA | M | M4-02 |

### M5 — Contabilidad
| ID | Título | Agente | Talla | Depende de |
|---|---|---|---|---|
| M5-01 | Crear egresos categorizados, ingresos extraordinarios y caja chica ligada a la sesión | DB | M | M2-01 |
| M5-02 | Implementar la RPC de estado de resultados en base a caja + reporte de costo de consumo | DB | M | M5-01, M4-02 |
| M5-03 | Construir la UI de registro de egresos e ingresos | FE | S | M5-01 |
| M5-04 | Construir la UI de estado de resultados (día, semana, mes, rango) | FE | M | M5-02 |
| M5-05 | Escribir el test obligatorio del estado de resultados | QA | S | M5-02 |

### M6 — Notificaciones
| ID | Título | Agente | Talla | Depende de |
|---|---|---|---|---|
| M6-01 | Implementar la outbox de notificaciones con reintentos + Edge Function de correo | BE | M | M1-03 |
| M6-02 | Implementar el enlace seguro de resultados (token, 7 días, fecha de nacimiento) + página de descarga | BE+FE | M | M3-04, M6-01 |
| M6-03 | Agregar el botón "Enviar por WhatsApp" (`wa.me` prellenado) en turno y resultados | FE | S | M6-02 |

### M7 — Preparación normativa y despliegue local
| ID | Título | Agente | Talla | Depende de |
|---|---|---|---|---|
| M7-01 | Documentar el contrato del adaptador fiscal SRI + test del adaptador `INTERNO` | BE | S | M1-04 |
| M7-02 | Crear el paquete de instalación local sin internet (Supabase autoalojado, storage en disco, script y guía) | OPS | L | M3-02 |
| M7-03 | Configurar respaldo diario + copia semanal local + prueba de restauración | OPS | M | M7-02 |
| M7-04 | Construir el visor de auditoría y de accesos a expedientes (Admin) | FE | S | M0-05 |
| M7-05 | Revisar la seguridad: RLS por rol, RPC, storage y secretos | SEC | M | M6-02 |
| M7-06 | Elaborar el checklist de estructura de expediente ACESS | QA | S | M3-06 |
| M7-07 | Correr el E2E del flujo completo + guía de usuario en español + **checkpoint demo final** | QA | M | todo |

**Total: 52 issues.** Paralelización: dentro de cada milestone, DB va primero (contratos). FE y QA arrancan en paralelo sobre los tipos generados. M3 y M4-01 pueden correr en paralelo una vez cerrado M1-03, porque tocan archivos distintos.

### 5.1 Hoja de ruta (propuesta, confianza **baja**)
```mermaid
flowchart LR
  M0[M0 Fundaciones] --> M1[M1 Admisión y cobro] --> M2[M2 Caja] --> D1{{Demo 1 al dueño}}
  M1 --> M3[M3 Resultados]
  M0 --> M4a[M4-01 Inventario base]
  M3 --> M4[M4 BOM/FEFO]
  M4a --> M4
  M2 --> M5[M5 Contabilidad]
  M4 --> M5
  M3 --> M6[M6 Notificaciones]
  M6 --> M7[M7 Normativa y paquete local]
  M5 --> M7
  M7 --> D2{{Demo final al dueño}}
```
Supuestos: los agentes trabajan sin supervisión y cada issue es un PR. Las tallas son relativas (XS < S < M < L) y no equivalen a horas. Riesgos principales para el cronograma:
- que la impresora térmica no funcione con `window.print()` (M1-08);
- que el plan gratuito de Supabase **pause el proyecto tras 7 días sin uso** (la demo se reactiva desde el panel);
- que lleguen tarde las credenciales para M0-03.

## 6. Matriz de trazabilidad

| Requerimiento | Issues |
|---|---|
| RF-01 Ficha paciente | M1-01, M1-05 |
| RF-02 Búsqueda por cédula | M1-01, M1-05 |
| RF-03 Edad calculada | M1-01, M1-05 |
| RF-04 Cédula/pasaporte + dígito verificador | M1-01, M1-10 |
| RF-05 Historial unificado | M3-06 |
| RF-06 Turnos por área | M1-03, M1-08, M1-10 |
| RF-07 Orden externa/ventanilla | M1-03, M1-07 |
| RF-08 Orden con varios servicios | M1-03, M1-07 |
| RF-09 Catálogo y precios | M1-02, M1-06, M0-08 |
| RF-10 Valores de laboratorio por parámetro | M3-01, M3-04, M3-08 |
| RF-11 Estado vs tiempo de entrega | M3-01, M3-03 |
| RF-12 Adjuntar PDF/imagen | M3-02, M3-05 |
| RF-13 Validación de resultados | M3-01, M3-04 |
| RF-14 Cobro previo | M1-04, M1-07 |
| RF-15 Efectivo/transferencia/mixto | M1-04, M1-07, M1-10 |
| RF-16 Recibo impreso | M1-04, M1-08 |
| RF-17 Anulación y devolución | M1-09, M1-10 |
| RF-18 Fondo inicial | M1-04, M2-02 |
| RF-19 Arqueo por denominación | M2-01, M2-02 |
| RF-20 Cuadre faltante/sobrante | M2-01, M2-02, M2-03 |
| RF-21 Cierre y bloqueo | M2-01, M2-03 |
| RF-22 Ingresos operativos/extraordinarios | M5-01, M5-03 |
| RF-23 Egresos categorizados | M5-01, M5-03 |
| RF-24 Caja chica | M5-01, M2-01 |
| RF-25 Estado de resultados | M5-02, M5-04, M5-05 |
| RF-26 Maestro de insumos | M4-01, M4-04 |
| RF-27 Stock por lote | M4-01, M4-04 |
| RF-28 Kardex | M4-01, M4-04 |
| RF-29 Receta BOM | M4-02, M4-05 |
| RF-30 Descuento automático | M4-02, M4-07 |
| RF-31 FEFO | M4-02, M4-07 |
| RF-32 Semáforo | M4-01, M4-06, M4-07 |
| RF-33 Stock mínimo y reposición | M4-03, M4-06 |
| RF-34 Proveedores | M4-01, M4-04 |
| RF-35 Usuarios y roles | M0-04, M0-07 |
| RF-36 Log de auditoría | M0-05, M7-04 |
| RF-37 Confirmación de turno | M6-01, M6-03 |
| RF-38 Aviso de resultados + enlace | M6-01, M6-02, M6-03 |
| RF-39 Expediente ACESS | M3-06, M7-06 |
| RF-40 Interfaz SRI | M1-04, M7-01 |
| RF-41 Preparado para equipos de laboratorio | M3-01 |
| RF-42 Reversión o merma de insumos | M4-02, M4-07, M1-09 |
| RF-43 Recepción ve resultados | M3-07 |
| RNF-01 Español, simple | M0-07 (+ todos los FE), M7-07 |
| RNF-02 Rapidez en ventanilla | M1-01, M1-05, M7-07 |
| RNF-03 Decimal exacto | M0-04, M0-06, M2-03, M5-05 |
| RNF-04 Transaccionalidad | M1-03, M1-04, M2-01, M4-02 |
| RNF-05 Auditoría antes/después | M0-05 |
| RNF-06 Permisos en backend | M0-04, M7-05 |
| RNF-07 Nada se borra | M0-05, M1-09 |
| RNF-08 Acceso por rol + registro de consultas | M0-05, M3-02, M3-07, M7-05 |
| RNF-09 Archivos privados con URL firmada | M3-02, M7-05 |
| RNF-10 Respaldos | M7-03 |
| RNF-11 Impresión 80 mm | M1-08, M2-02 |
| RNF-12 Extensibilidad (SRI, equipos, WhatsApp) | M1-04, M3-01, M6-01, M7-01 |
| RNF-13 Tests obligatorios | M2-03, M4-07, M5-05 |
| RNF-14 Sin secretos ni datos reales | M0-01, M0-08, M7-05 |
| RNF-15 Zona horaria | M0-04, M2-03, M4-07 |
| RNF-16 CI | M0-02 |
| RNF-17 Funciona sin internet (LAN) | M6-01, M7-02 |
| RNF-18 Imágenes locales | M3-02, M7-02 |
| RNF-19 Demo publicada / en PC | M0-03, M2-04, M7-07 |
| RNF-20 Paquete de instalación local | M7-02 |

Todos los RF y RNF del MVP tienen al menos un issue.

## 7. Riesgos (actualizados)
| # | Riesgo | Mitigación |
|---|---|---|
| R1 | Producción local: si el PC servidor se apaga o se daña, se detiene todo | UPS, servidor dedicado, copia semanal local + diaria (M7-03), guía de restauración |
| R2 | Concurrencia en turnos, recibos y FEFO | RPC con bloqueo de fila, tests concurrentes (M1-10, M4-07) |
| R3 | Errores de cuadre | `NUMERIC`, cálculo en SQL, tests obligatorios |
| R4 | Datos de salud expuestos (la demo es pública en GitHub Pages) | La demo usa **solo datos ficticios**. RLS + auth obligatorio. Revisión SEC |
| R5 | Impresión térmica desde el navegador | Prueba temprana en M1-08, plan B con ESC/POS |
| R6 | Supabase gratis pausa por inactividad y tiene cuotas | Solo para la demo. Producción autoalojada |
| R7 | Enlace de resultados desde casa cuando el servidor está solo en la LAN | Se decide junto con el despliegue (exponer el servidor o subir solo el PDF a la nube). Mientras tanto: retiro impreso + WhatsApp manual |
| R8 | Sin cierre de sesión por inactividad en el PC compartido de Recepción (P-32) | Cada usuario con su cuenta y botón visible de "Cerrar sesión". Se puede reactivar después |
| R9 | Crecimiento del alcance | Todo trabajo nuevo va en un issue nuevo aprobado por el Director |

## 8. Qué necesito de Marcos para arrancar M0
1. **Crear el repo** (sugerido `Echo1560/EcoimagenRocafuerte`) y agregarlo como recurso del proyecto en Multica.
2. Para M0-03 (demo): **crear un proyecto Supabase gratuito** y cargar como *GitHub Secrets* del repo `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD` y `SUPABASE_PROJECT_REF`, y como variables públicas `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY`. Nunca se escriben en issues ni en el repo.
3. Activar GitHub Pages (desde Actions) en el repo.
