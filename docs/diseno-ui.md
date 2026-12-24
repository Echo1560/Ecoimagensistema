# Diseño de la interfaz (ronda de diciembre de 2026)

Especificación de TITA-269. Es la referencia para los sub-issues U1 a U9 y para cualquier pantalla nueva. Si algo de aquí choca con una regla de negocio, un permiso o la RLS, gana la regla de negocio.

No cambia: el stack (React, Tailwind, componentes propios con Radix), la paleta «Marino clínico», `menuParaRol`, `RutaProtegida`, las RPC, la RLS ni el contenido de los impresos.

## 1. Qué encontró la auditoría

Se hizo sobre `main` en `bc2f70a`, con los datos demo y órdenes creadas desde la propia app, a 1366×768, 820×1180 y 390×844.

**Lo que ya está bien y no se rehace** (TITA-222): paleta con modo claro y noche, Inter empaquetada, botones con estado de carga, foco visible, `Ctrl+K`, atajos de Recepción e impresión en blanco y negro. Axe (WCAG A y AA) dio **0 violaciones en 25 pantallas, en los dos temas**. Esa es la línea base: ningún PR puede empeorarla.

| #   | Problema                                                                                                                  | Dónde                                                                                |
| --- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| H1  | El menú lateral ocupa 240 px de 1366 y a Admin le muestra 10 de 24 enlaces sin desplazar                                  | Todas                                                                                |
| H2  | El aviso flotante de inventario tapa botones y cifras hasta que se cierra                                                 | Todas (Admin y Dueño)                                                                |
| H3  | «Cobrar» queda fuera de la vista con solo 2 servicios (la página mide 968 px)                                             | Nueva orden                                                                          |
| H4  | La ficha usa 672 px de 1126 y tiene dos botones llenos que compiten: «Nueva orden», en verde, y «Nueva búsqueda», en azul | Recepción                                                                            |
| H5  | En resultados, Enter no pasa al campo siguiente; son 13 campos en una biometría                                           | Laboratorio                                                                          |
| H6  | Turnos, horas y botones se parten en 2 o 3 líneas                                                                         | Turnos, Bandeja                                                                      |
| H7  | `bg-card` se usa en 22 sitios, pero el token no existe: esas tarjetas salen transparentes                                 | Turnos, Agenda, Estudios, Informes, Historial y otras                                |
| H8  | La página desborda a lo ancho                                                                                             | 390 px: Egresos, Inventario, Catálogo, Proveedores, Usuarios. 820 px: Egresos, Panel |
| H9  | Los diálogos de Caja están hechos a mano con `z-10` y no cubren la barra superior (`z-30`)                                | Caja, Sesiones de caja                                                               |
| H10 | «Desactivar» actúa sin confirmar ni ofrecer deshacer                                                                      | Catálogo y otros mantenimientos                                                      |
| H11 | Al cambiar de página se conserva el desplazamiento anterior y el título de la pestaña es siempre el mismo                 | Todas                                                                                |
| H12 | Tres estilos de campo, carga con «Cargando…» suelto en unas pantallas y esqueleto en otras, y cabeceras distintas         | Mantenimientos, Inventario, Auditoría                                                |
| H13 | Fechas en formato ISO (`2026-12-24`) y «24 De Diciembre De 2026»                                                          | Caja, Ficha, Estado de resultados, Panel, Estudios, Agenda                           |
| H14 | La Agenda vacía dice «Configure el horario abajo» a quien no puede configurarlo                                           | Agenda (Recepción)                                                                   |
| H15 | Al entrar hay dos navegaciones a Inicio; la segunda puede pisar la primera ruta que se abre                               | Login                                                                                |
| H16 | Auditoría pinta 200 filas seguidas (11 745 px de alto)                                                                    | Auditoría                                                                            |

## 2. Referencias y qué se toma de cada una

| Referencia                                                                                                              | Patrón que se adopta                                                                                                                                       |
| ----------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [OpenMRS 3](https://openmrs.atlassian.net/wiki/spaces/docs/pages/150962486/Key+O3+Repositories) (clínica y laboratorio) | Barra superior con búsqueda de pacientes y menú de usuario; franja del paciente con nombre, edad, sexo e identificación; resumen de laboratorio por estado |
| [Cabecera del NHS](https://service-manual.nhs.uk/design-system/components/header)                                       | Navegación horizontal en la cabecera y «Más» para lo que no cabe                                                                                           |
| [W3C APG, navegación desplegable](https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/examples/disclosure-navigation/)  | Botón con `aria-expanded` y lista de enlaces, sin `role="menu"`; Esc cierra y devuelve el foco                                                             |
| [Shopify POS](https://www.shopify.com/blog/shopify-pos-design-update) (caja)                                            | Total y botón de cobro siempre visibles; más líneas de la venta sin desplazar; bloquear a un toque                                                         |
| [Carbon, movimiento](https://carbondesignsystem.com/elements/motion/overview/)                                          | Movimiento «productivo»: 70 a 240 ms, con una curva para entrar y otra para salir                                                                          |
| [Carbon, tablas](https://carbondesignsystem.com/components/data-table/usage/)                                           | Filas de 40 px, barra de herramientas sobre la tabla y acciones secundarias en un menú «⋯»                                                                 |
| [GOV.UK, resumen de errores](https://design-system.service.gov.uk/components/error-summary/)                            | Si un formulario falla, el foco va al error; el mismo texto aparece junto al campo                                                                         |

## 3. Barra superior

Sustituye al menú lateral en todos los tamaños. Es fija (`sticky`), mide **56 px** y conserva la franja coral de 2 px arriba.

De izquierda a derecha: marca (punto coral y «Ecoimagen»), módulos, buscador, campana, «Cambiar usuario» y menú de usuario.

### 3.1 Módulos por rol

El orden y los grupos son solo presentación (`menuPresentacion.ts`). Qué ve cada rol lo sigue decidiendo `menuParaRol`; no se duplica la lista de roles.

- **Recepción y Técnico: enlaces directos, sin desplegables.**
  - Recepción: Inicio, Recepción, Turnos, Agenda, Caja, Egresos, Catálogo.
  - Técnico: Inicio, Bandeja, Estudios, Agenda, Inventario.
  - «Datos del centro» pasa al menú de usuario en estos dos roles, porque solo lo consultan.
- **Dueño y Administrador: Inicio y cinco grupos desplegables.**

| Grupo         | Módulos                                                                                                                 |
| ------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Atención      | Recepción, Turnos del día, Agenda de citas, Caja, Egresos                                                               |
| Resultados    | Bandeja, Estudios, Valores críticos                                                                                     |
| Inventario    | Inventario, Alertas, Recetas, Proveedores                                                                               |
| Negocio       | Panel del negocio, Estado de resultados, Reporte por médico                                                             |
| Configuración | Catálogo, Médicos, Plantillas de informe, Límites críticos, Datos del centro, Importar desde Excel, Usuarios, Auditoría |

- **Segunda fila para Dueño y Administrador, desde 1024 px:** 40 px con los módulos del grupo activo. Así, pasar de Caja a Egresos sigue siendo un clic. No aparece en Inicio ni en `/cuenta`.
- Las rutas de detalle marcan su módulo: `/laboratorio/:id` marca Bandeja; `/informe/:id`, Estudios; `/pacientes/:id/historial`, el módulo de origen o Bandeja.
- Prueba obligatoria: para cada rol, los enlaces de la barra más los del menú de usuario son exactamente los de `menuParaRol(rol)`, sin faltar ni repetir.

### 3.2 Anchos

Los cortes son en píxeles CSS, así que también cubren la escala de Windows (1366 px al 125 % equivale a 1093 px).

| Ancho     | Comportamiento                                                                                                                                                           |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| ≥ 1280    | Todo visible; buscador de 230 px con `Ctrl K`                                                                                                                            |
| 1024–1279 | Marca solo con el punto; buscador de 150 px sin la etiqueta `Ctrl K`                                                                                                     |
| 768–1023  | Buscador como icono; sin segunda fila. En Dueño y Admin, Negocio y Configuración se juntan en «Más»                                                                      |
| < 768     | Botón «Menú», marca, buscador, campana, «Cambiar usuario» y usuario. El menú se abre como panel desde arriba, con los grupos ya desplegados y filas de 44 px como mínimo |

Medido con un prototipo en Inter de 14 px: los módulos ocupan 617 px (Admin), 501 px (Recepción) y 374 px (Técnico), y 452 px en Admin con «Más». Caben en todos los cortes. **Con las seis entradas completas, Admin desborda en 768 y 820 px; por eso existe «Más».**

### 3.3 Desplegables

- Se abren con clic, Enter o Espacio, **no al pasar el ratón**: evita aperturas accidentales y funciona igual en pantalla táctil.
- Patrón APG: `button` con `aria-expanded` y `aria-controls`, lista de enlaces, `aria-current="page"` en el actual. Las flechas mueven el foco, Esc cierra y lo devuelve al botón. Se cierran al hacer clic fuera, al salir el foco y al navegar.
- Solo uno abierto a la vez.
- Activo: texto `primary` y raya coral de 3 px abajo. El coral no se usa para texto, porque sobre blanco no alcanza AA.

### 3.4 Buscador (`Ctrl+K` y F2)

Mantiene la búsqueda de pacientes y suma dos secciones: **Ir a** (los módulos de `menuParaRol`) y **Acciones** («Nuevo paciente» y «Abrir caja», para quien puede). Ignora tildes y mayúsculas. Los pacientes van primero. El destino por rol no cambia: Recepción abre la ficha y el Técnico el historial.

### 3.5 Campana de avisos

Reemplaza al aviso flotante de inventario (H2). Reúne datos que ya se consultan, con los mismos permisos y sin RPC nuevas:

- Valores críticos sin avisar (`resumenCriticosHoy`): en rojo, no se pueden descartar.
- Respaldo fallido o atrasado (`cargarEstadoRespaldo`).
- Alertas de inventario (`cargarAlertas`): cuentan en el globo solo si son nuevas para ese perfil, como hoy.

Solo sale para Dueño y Administrador. Se actualiza al entrar, al abrirla y cada 5 minutos con la pestaña visible. Si una fuente falla, las otras se muestran igual. Los avisos de críticos y respaldo de Inicio **se quedan**.

### 3.6 Usuario

- **«Cambiar usuario»** (candado) siempre a la vista, porque el PC es compartido. Nombre accesible sin cambios: «Bloquear / Cambiar usuario». Atajo nuevo: **F9**.
- **Menú con las iniciales:** nombre y rol, Mi cuenta, Datos del centro (Recepción y Técnico), Tema (Claro, Noche, Sistema), Atajos de teclado y Cerrar sesión.

### 3.7 Al cambiar de página

Sube al inicio, cierra lo que esté abierto, pone el título «Caja · Ecoimagen» y lleva el foco a `main`, salvo que la pantalla enfoque su propio campo (Recepción). Hay un enlace «Saltar al contenido».

## 4. Color

Manda `src/index.css`. No se agregan tonos: solo se completan los nombres que faltan.

| Uso                               | Token                             | Claro                 | Noche                 |
| --------------------------------- | --------------------------------- | --------------------- | --------------------- |
| Fondo de página                   | `background`                      | `#f7f8fa`             | `#0b1220`             |
| Tarjetas, barra, diálogos         | `surface`                         | `#ffffff`             | `#141c2e`             |
| Texto / texto secundario          | `foreground` / `muted-foreground` | `#0f1b2d` / `#4f5b70` | `#e6eaf2` / `#9aa6bd` |
| Acción principal, enlace, activo  | `primary`                         | `#1e3a8a`             | `#7fa2f5`             |
| Marca: franja, punto, raya activa | `marca`                           | `#d9544d`             | `#f08a84`             |
| Peligro                           | `destructive`                     | `#b42318`             | `#f87171`             |
| Borde / borde de campo            | `border` / `input`                | `#d5dbe6` / `#8a94a6` | `#26324a` / `#5b6b8c` |
| Estados y áreas                   | `estado-*`, `area-*`              | Sin cambios           | Sin cambios           |

- `card` se define como alias de `surface` (arregla H7). Se agrega `velo` para el fondo de los diálogos, en lugar de `bg-black/50`.
- **Prohibido** en pantallas: hexadecimales, `slate-*`, `red-*`, `bg-white`, `text-black` y similares. Excepción, con lista cerrada: impresos (`Tickets`, `InformeLab`, `InformeImagenImpreso`, `ReporteCierre`, `ImprimirOrden`, `LeyendaConfidencial`, `Membrete` y sus vistas previas) y `excel.ts`.
- Una prueba de Vitest recorre `src/` y falla si aparece un color suelto o una clase de color sin token.
- El botón lleno verde de la ficha desaparece. Verde, ámbar y rojo quedan solo para estados.

## 5. Tipografía, espacio y densidad

- **Inter**, ya empaquetada. Escala: título de página 24/600, sección 18/600, tarjeta 16/600, texto y campos 14/400, ayuda y etiquetas de tabla 12/500. En móvil, los campos van a 16 px para que iOS no haga zoom. Nada por debajo de 12 px, salvo impresos.
- Montos, cantidades, horas y códigos con `tabular-nums` y sin partirse.
- Espacio en múltiplos de 4: 16 px entre tarjetas, 24 px entre secciones, 16 px dentro de la tarjeta.
- Ancho: páginas de trabajo, todo el ancho hasta 1536 px centrado. Formularios de una columna, hasta 640 px. Todas alineadas a la izquierda con la misma cabecera.
- Controles de 40 px. Filas de tabla de 44 px, porque llevan botones de 40; de 40 px si no los llevan.
- Capas: contenido pegajoso 10, barra 30, desplegables 40, diálogos 50, notificaciones 60. Nada pegajoso usa `top` fijo: se usa `--alto-barra`.

## 6. Componentes

Todos en `src/components/ui`, con ejemplo en `/_ui` en los dos temas. Los paquetes nuevos de Radix (popover, dropdown-menu, tabs, alert-dialog) se instalan con npm y quedan en el paquete, sin CDN.

| Componente                   | Regla                                                                                                                                                                         |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CabeceraPagina`             | Título, ayuda corta opcional, volver opcional y acciones a la derecha. **Un solo botón principal por vista**                                                                  |
| `BarraFiltros`               | Búsqueda primero, filtros después, «Limpiar» si hay alguno activo y número de resultados                                                                                      |
| `Tabla`                      | Cabecera fija bajo la barra desde 1024 px; por debajo, se desplaza dentro de su caja sin desbordar la página. Hasta 2 acciones por fila; el resto en «⋯». Montos a la derecha |
| `Tabla` en móvil             | Con la opción `tarjetas`, cada fila pasa a tarjeta por debajo de 640 px                                                                                                       |
| `Campo`                      | Etiqueta, control, ayuda y error unidos con `aria-describedby` y `aria-invalid`. Un solo estilo de control                                                                    |
| `SelectorArchivo`            | Texto en español y nombre del archivo elegido, en lugar del control nativo                                                                                                    |
| `Aviso`                      | Información, éxito, atención y error, con icono y `role` correcto                                                                                                             |
| `Pestanas`                   | Turnos, Agenda, Auditoría, Catálogo; con flechas del teclado                                                                                                                  |
| `DialogoConfirmar`           | Para lo irreversible: dice qué pasará, el foco empieza en Cancelar y el botón repite el verbo («Sí, cerrar caja»). Reemplaza los diálogos hechos a mano                       |
| `MenuAcciones` («⋯»)         | Acciones secundarias de una fila o tarjeta, con nombre accesible que incluye el registro                                                                                      |
| `FranjaPaciente`             | Nombre, identificación, edad y sexo, y orden si aplica. Pegajosa bajo la barra en resultados e informes. Respeta los datos que cada rol ya puede ver                          |
| `EstadoCarga` / `EmptyState` | Ver sección 7                                                                                                                                                                 |

**Confirmar o deshacer:** lo irreversible o que mueve dinero (cerrar caja, anular, descartar corrección) pide confirmación. Lo reversible (desactivar un servicio, un médico, una plantilla) se hace al momento y muestra una notificación con «Deshacer» durante 8 s. Desactivar un **usuario** sí pide confirmación, porque le corta el acceso.

**Notificaciones:** abajo a la izquierda, para no tapar el botón de cobro. Los errores no van en notificación: se quedan en la pantalla.

**Fechas:** un solo módulo `src/lib/fechas.ts`: `24/12/2026`, `24/12/2026 14:05` y «jueves, 24 de diciembre de 2026». No se tocan las fechas que viajan a la base ni las de los impresos.

## 7. Vacío, carga y error

- **Carga:** esqueleto con la forma del contenido, solo si tarda más de 200 ms. Al refrescar, los datos anteriores se quedan a la vista.
- **Vacío:** qué falta y qué hacer, con botón si el usuario **puede** hacerlo. Si depende de otro rol, lo dice («Pida al administrador que configure el horario»). «Sin datos» y «sin resultados con estos filtros» son textos distintos; el segundo ofrece «Limpiar filtros».
- **Error de carga:** qué pasó y «Reintentar». No se borra lo que ya estaba en pantalla.
- **Error de formulario:** el foco va al primer campo con error, el mensaje queda junto al campo y no se pierde lo escrito.

## 8. Movimiento

| Token              | Valor                             | Uso                                      |
| ------------------ | --------------------------------- | ---------------------------------------- |
| `--mov-instante`   | 70 ms                             | Pulsar un botón, casillas                |
| `--mov-rapido`     | 110 ms                            | Hover, cambio de página, cierres         |
| `--mov-base`       | 150 ms                            | Desplegables, raya activa, pestañas      |
| `--mov-panel`      | 200 ms                            | Diálogos, panel móvil, notificaciones    |
| `--curva-estandar` | `cubic-bezier(0.2, 0, 0.38, 0.9)` | Lo que se mueve sin salir de la pantalla |
| `--curva-entrada`  | `cubic-bezier(0, 0, 0.38, 0.9)`   | Lo que aparece                           |
| `--curva-salida`   | `cubic-bezier(0.2, 0, 1, 0.9)`    | Lo que desaparece                        |

| Elemento                      | Animación                                 |
| ----------------------------- | ----------------------------------------- |
| Botón                         | Tono al pasar; escala 0,98 al pulsar      |
| Raya del módulo activo        | Crece desde el centro (`scaleX`)          |
| Desplegable, campana, usuario | Opacidad y 4 px hacia abajo               |
| Diálogo                       | Opacidad y escala de 0,97 a 1             |
| Panel móvil                   | Baja desde la barra                       |
| Cambio de página              | **Solo opacidad**                         |
| Servicio agregado a la orden  | Fondo `primary` al 10 % que se apaga      |
| Turno recién llamado          | Un solo destello de fondo; nunca en bucle |
| Notificación                  | Entra deslizándose desde su borde         |

Reglas:

1. **Nada espera a una animación.** El control responde y acepta teclado desde el primer cuadro; no hay `setTimeout` para «dejar terminar».
2. Los montos de caja, cobro, turnos y resultados **no se animan**. La cuenta de cifras queda solo en Inicio y Panel, y baja de 500 a 400 ms.
3. Solo se animan opacidad, `transform` y color. No se anima alto, ancho ni posición.
4. **El contenedor de la página no lleva `transform` ni `filter`**: rompería los elementos fijos y los bloques de impresión, que se ubican fuera de pantalla.
5. Con `prefers-reduced-motion` no hay movimiento. Ya hay una regla global y una prueba: se mantienen.
6. Al imprimir no hay animación, barra ni notificaciones.

## 9. Pantallas

### Recepción

- **Ficha:** datos a la izquierda; órdenes e historial a la derecha desde 1280 px. Un solo botón principal, «Nueva orden (F5)». «Editar (F4)» es de contorno y «Nueva búsqueda (F2)», fantasma.
- **Nueva orden:** servicios a la izquierda; a la derecha, resumen de cobro pegajoso con total, pagos, saldo, vuelto y **Cobrar siempre visible a 1366×768**, con 8 servicios.
- Flechas para elegir entre las sugerencias; Enter agrega y el foco vuelve al buscador.
- Botón «Exacto», que llena el efectivo con lo que falta por pagar. No cambia ningún cálculo.
- «Descuento» empieza plegado y se abre solo si ya hay un valor o un error.

### Laboratorio, Bandeja, Estudios e Informes

- **Resultados:** Enter pasa al campo siguiente y Mayús+Enter al anterior; en el último, Enter lleva a «Guardar». Nunca envía ni valida. `Ctrl+Enter` sigue igual.
- Barra de acciones pegajosa abajo, con «8 de 13 obligatorios» y los botones. Franja del paciente arriba.
- Si hay cambios sin guardar, salir pide confirmación, también desde la barra superior y al cerrar la pestaña. La app usa `HashRouter`, así que `useBlocker` de React Router no está disponible.
- Los valores críticos conservan color, icono y texto.
- **Bandeja:** una fila de acciones por tarjeta, con «Iniciar» o «Ingresar resultados» como principal, «Llamar» de contorno, y el historial y el resto en «⋯». Las columnas vacías se estrechan. Tras «Iniciar», la notificación ofrece «Ingresar resultados».
- **Informe:** editor a la izquierda y vista previa a la derecha desde 1280 px, si ya existe la vista previa.

### Turnos, Agenda, Caja y Egresos

- **Turnos:** código, hora y espera en una línea; «Llamar» visible; «No se presentó» y «Reimprimir ticket» en «⋯». Contadores que filtran al pulsarlos.
- **Agenda:** fecha sin mayúsculas de más, flechas para anterior y siguiente, y texto vacío según el permiso.
- **Caja:** Enter pasa a la siguiente denominación; el cuadre queda pegajoso bajo la barra; diálogos con `DialogoConfirmar`.
- **Egresos:** filtros en `BarraFiltros` y sin desborde a 820 ni 390 px.

### Mantenimientos e inventario

Cabecera, filtros y tabla comunes. El alta y la edición se abren en un diálogo, sin empujar la tabla. Cabecera fija en el Catálogo. Tarjetas en móvil.

### Inicio, Panel y reportes

- Inicio muestra primero **lo que toca hacer** y cada tarjeta es un enlace a su pantalla ya filtrada. Recepción: «Nueva orden» arriba. Técnico: pendientes y atrasados primero. Admin y Dueño: avisos, después cifras de hoy y al final el resumen de ayer.
- Los reportes usan la misma `BarraFiltros` para el período, con fechas en formato local.

### Resto

- **Auditoría:** 25 filas por página, sin cambiar la consulta ni el tope de 200.
- **Login:** una sola navegación al entrar, que respeta la ruta pedida.
- **Bloqueo, Sala y resultados del paciente:** solo tokens y componentes; no cambia su flujo ni su seguridad.

## 10. Lista de control de cada PR

1. `lint`, `format:check`, `typecheck`, `test`, `build` y e2e en verde; al fusionar, CI de `main` en verde.
2. Capturas **antes y después** en el PR a 1366×768 y 390×844, en claro y noche, de cada pantalla tocada.
3. Axe A y AA con 0 violaciones y desborde horizontal de 0 px a 1366, 1093, 820 y 390 px en esas pantallas.
4. Todo se puede hacer con teclado y el foco nunca se pierde ni queda debajo de la barra.
5. Las impresiones de las pantallas tocadas salen igual que antes: recibo, tickets, cierre de caja, informes, estado de resultados y lista de reposición.
6. Sin solicitudes a otros dominios que no sean el servidor de la app y Supabase.
7. Sin cambios en `supabase/`, en `permisos.ts` ni en funciones que escriben datos. Si parece necesario, se para y se comenta en el issue.
8. Los textos y nombres accesibles que usan los e2e se conservan. Si uno debe cambiar, se cambia la prueba en el mismo PR **sin quitar comprobaciones**.
9. Las líneas base visuales de Linux que cambien se regeneran con el artefacto `lineas-base-visuales` de CI y se revisan a ojo antes de subirlas.
10. `docs/guia-usuario.md` y `docs/guia-demo.md` al día en lo que cambió.
