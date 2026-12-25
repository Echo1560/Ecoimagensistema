# Guía para probar la demo

Esta guía es para probar el sistema sin conocimientos técnicos: recibir a un paciente, cobrarle, imprimir y cerrar la caja. El recorrido toma unos 15 minutos. Para usar **todos** los módulos (laboratorio, inventario, contabilidad…) vea la [guía de usuario](guia-usuario.md).

**Todos los datos son inventados.** No escriba datos de pacientes reales en la demo.

Hay dos formas de abrirla:

| Camino                           | ¿Funciona hoy? | Dónde se usa                |
| -------------------------------- | -------------- | --------------------------- |
| **A. En línea** (una página web) | Sí             | Cualquier PC con internet   |
| **B. En su PC**                  | Sí             | Solo la PC donde se instala |

## A. Demo en línea

Dirección: **https://echo1560.github.io/Ecoimagensistema/**

> **Está activa.** Cada vez que se fusiona un cambio en `main`, el Deploy lo publica en GitHub Pages y actualiza la base de Supabase Cloud. Basta abrir la dirección en Chrome o Edge.

En línea existen las **mismas 7 cuentas** `@ejemplo.test` de la tabla de más abajo (admin, dueño, recepción y un técnico por área), pero con **otra contraseña**: `Demo2026!` es pública y no sirve en internet. La contraseña en línea es el secret `DEMO_USUARIOS_CLAVE` (Settings → Environments → `supabase-demo`), y solo la conoce quien la cargó.

Para crearlas o cambiarles la contraseña:

1. Cargue o cambie el secret `DEMO_USUARIOS_CLAVE`: de 16 a 72 caracteres, solo letras, números, `-` y `_`.
2. En GitHub, **Actions** → **Usuarios demo en la nube** → **Run workflow** (rama `main`).
3. Al terminar en verde, las 7 cuentas entran con esa contraseña. Se puede repetir sin miedo: no duplica nada, vuelve a poner la contraseña y reactiva las cuentas.

Con la cuenta `dueno@ejemplo.test` se prueba el **Panel del negocio** (paso 9 del recorrido). Las cuentas reales del centro se crean aparte, en **Usuarios** → **Nuevo usuario**, cada una con su propia contraseña.

No escriba contraseñas reales en mensajes ni en el repositorio.

### Parámetros de laboratorio en la demo en línea

Los campos para ingresar resultados, sus rangos y los límites críticos son **de ejemplo, no oficiales**. Se cargan una vez: **Actions** → **Parámetros de laboratorio demo en la nube** → **Run workflow** (rama `main`). Repetirlo no duplica nada ni cambia lo que un administrador haya configurado. Detalles en [parámetros de laboratorio](parametros-laboratorio.md#lo-que-trae-la-demo).

### Datos de ejemplo de 3 meses

Para que todas las pantallas y reportes tengan contenido: **Actions** → **Datos demo (3 meses) en la nube** → **Run workflow** (rama `main`). Tarda pocos minutos. Antes deben existir las cuentas demo (arriba).

- Carga pacientes, médicos, órdenes, cobros, anulaciones y cierres de caja, turnos, citas, resultados de laboratorio, informes de imagen, inventario, egresos y resúmenes diarios de los últimos 90 días. **Todo es inventado**: los segundos apellidos (Demo, Ficticio, Prueba…) lo dejan claro.
- «Hoy» queda con turnos en espera, en atención y listos, y hay citas en los próximos días. Los turnos son por día: si vuelve a probar otro día, **ejecute el workflow otra vez** y completará solo los días que faltan.
- Repetirlo el mismo día no duplica nada. No borra ni cambia lo que usted haya registrado.
- La caja de hoy queda abierta a nombre del **Administrador**, para que Recepción pueda abrir la suya y hacer el recorrido.

## B. Demo en su PC

### Qué instalar (una sola vez)

1. [Docker Desktop](https://www.docker.com/products/docker-desktop/).
2. [Node.js](https://nodejs.org/), versión **LTS** (22.12 o superior).
3. [Git](https://git-scm.com/downloads).

### Preparar la carpeta (una sola vez)

Abra el programa **Símbolo del sistema** (menú Inicio, escriba `cmd`) y ejecute estas líneas una por una, pulsando Enter después de cada una:

```
cd %USERPROFILE%
git clone https://github.com/Echo1560/Ecoimagensistema.git ecoimagen-demo
cd ecoimagen-demo
npm ci
```

### Encender la demo (cada vez)

1. Abra **Docker Desktop** y espere a que termine de arrancar.
2. En el Símbolo del sistema:

```
cd %USERPROFILE%\ecoimagen-demo
npm run demo
```

3. Se abre el navegador con la pantalla de inicio de sesión. Si no se abre, copie en Chrome o Edge la dirección que aparece junto a `Local:` (normalmente **http://localhost:5173/**).

La primera vez tarda varios minutos porque descarga varios GB. **No cierre la ventana negra** mientras usa la demo.

## Usuarios demo (solo camino B)

La contraseña de todos es **`Demo2026!`**. Es inventada y solo sirve en su PC.

| Correo                     | Rol           | Área              | Qué puede ver                                                                                                                                                   |
| -------------------------- | ------------- | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `recepcion@ejemplo.test`   | Recepción     | —                 | Inicio, Recepción, Caja, Egresos y Catálogo                                                                                                                     |
| `admin@ejemplo.test`       | Administrador | —                 | Todo, más Usuarios, Auditoría, Estado de resultados, Alertas, Recetas y Proveedores; reabre cajas                                                               |
| `dueno@ejemplo.test`       | Dueño         | — (todas)         | Todo lo del negocio y los estudios de todas las áreas, con Usuarios (sin tocar cuentas Administrador) y sin Auditoría; reabre cajas; entra al Panel del negocio |
| `laboratorio@ejemplo.test` | Técnico       | Laboratorio       | Inicio, Estudios, Bandeja, Historial e Inventario, solo con los estudios de su área                                                                             |
| `ecografia@ejemplo.test`   | Técnico       | Ecografía         | Igual que el anterior, con los estudios de Ecografía                                                                                                            |
| `rx@ejemplo.test`          | Técnico       | Radiología ósea   | Igual, con los estudios de Radiología ósea                                                                                                                      |
| `dental@ejemplo.test`      | Técnico       | Radiología dental | Igual, con los estudios de Radiología dental                                                                                                                    |

## Recorrido paso a paso

El menú es la **barra de arriba**. Recepción y los técnicos ven ahí todos sus módulos. El Administrador y el Dueño ven cinco grupos que se abren con un clic: **Atención**, **Resultados**, **Inventario**, **Negocio** y **Configuración**; debajo, una segunda fila muestra los módulos del grupo en el que está. Cada rol solo ve lo que le toca. A la derecha están el buscador, la campana de avisos (Administrador y Dueño), el **candado** y sus **iniciales**, con **Mi cuenta** (definir el PIN), el tema y **Cerrar sesión**. El candado, o la tecla **F9**, bloquea la sesión y permite entrar a otro usuario ya conectado en este equipo con su PIN de 4 a 6 dígitos, sin escribir contraseña (válido 12 h).

La pantalla **Inicio** cambia según el rol: Recepción ve los turnos en espera y listos para entregar, su caja y los turnos de hoy; el Técnico, sus estudios atrasados y pendientes; el Administrador, cifras del día y alertas; el Dueño, lo mismo más el **Panel del negocio** completo. Cada tarjeta abre su pantalla ya filtrada. En la demo, Administrador y Dueño ven además «Respaldos locales: No aplica (demo en la nube)». Si cargó los [datos de 3 meses](#datos-de-ejemplo-de-3-meses), verá cifras y listas llenas; sin ellos hay pocos datos.

**Atajo útil:** pulse **Ctrl + K** (o **F2**) en cualquier pantalla para buscar un paciente por cédula o nombre y abrir su ficha, o para ir a una pantalla escribiendo su nombre. Con **?** se ve la lista de atajos.

### 1. Entrar

Camino B: correo `recepcion@ejemplo.test`, contraseña `Demo2026!`, botón **Ingresar**. En línea, el mismo correo con la contraseña en línea (sección A).

### 2. Abrir la caja

1. Menú **Caja**, en la barra de arriba.
2. En **Fondo inicial (USD)** escriba `50`. Es el dinero para dar vueltos con el que empieza el día.
3. Botón **Abrir caja**.

### 3. Registrar un paciente

1. Menú **Recepción**. (También puede usar **Ctrl + K** desde cualquier pantalla.)
2. En el buscador escriba `1300000005` y pulse Enter. No lo encontrará: es nuevo.
3. Botón **Crear paciente con 1300000005**.
4. Complete:
   - Apellidos: `Prueba Demo`
   - Nombres: `Carlos`
   - Sexo: Masculino
   - Fecha de nacimiento: cualquiera, por ejemplo 15/06/1990
   - Celular: `0991234567`
5. Botón **Guardar**. Aparece la ficha del paciente.

Si ese paciente ya existe porque hizo el recorrido antes, se abre su ficha: siga con el paso 4.

### 4. Crear la orden y cobrar con dos formas de pago

1. En la ficha, botón **Nueva orden (F5)**.
2. En **Buscar servicio** escriba `ECO-ABD` y pulse Enter.
3. Escriba `LAB-BH` y pulse Enter. El total debe ser **$31,00**.
   - _Opcional:_ en vez de uno por uno, escriba `prenatal` y elija el resultado marcado **Perfil**: se agregan todos sus servicios de una vez y se pueden quitar uno a uno. Los perfiles se ven y editan en **Catálogo → Perfiles de laboratorio** (administrador o dueño).
   - _Opcional:_ en **Médico solicitante** escriba `Dr. Demo`; como no existe, elija **+ Agregar Dr. Demo** (un clic) y queda seleccionado.
4. Deje **Descuento** plegado, sin abrirlo.
5. En **Transferencia (USD)** escriba `11`.
6. En **Referencia de la transferencia** escriba `DEMO-001`.
7. En **Efectivo recibido (USD)** escriba `25` (el paciente entrega $25; el botón **Exacto** pondría `20.00`, lo que falta). Debe verse **Saldo $0,00** y **Vuelto $5,00**.
8. Botón **Cobrar**. Aparece **Orden pagada**, con el número de recibo y los turnos.

Por ahora se cobra en efectivo y por transferencia. No hay cobro con tarjeta.

### 5. Imprimir (papel de 80 mm)

1. Botón **Imprimir recibo**. Sin impresora térmica, elija como destino **Guardar como PDF**.
2. Botón **Imprimir turnos** y repita. Sale un turno por cada área.
3. Botón **Terminar**.

Para imprimir en la impresora térmica real, siga la sección _Impresora térmica de 80 mm_ del [README](../README.md#impresora-térmica-de-80-mm). Aún no se ha probado en una impresora real: díganos cómo sale.

### Ver los turnos del día

1. Menú **Turnos del día**. En **Lista** debe verse el turno de Laboratorio y el de Ecografía recién creados, en **En espera**, y los contadores arriba.
2. Pestaña **Cola**: cada área tiene su columna y el primer turno en espera lleva la marca **Siguiente**.
3. Entre como técnico, inicie un estudio y vuelva a esta pantalla: el turno pasa a **En atención** sin recargar.
4. Abra `/sala` en otra pestaña (o en la TV), pulse **Activar sonido**, y en Turnos del día pulse **Llamar** en un turno: en menos de 5 segundos aparece en grande en la sala y suena el aviso. Pruebe **⋯ → No se presentó** y **Deshacer**.
5. Pulse el contador **Listos para entregar**, las acciones de cada turno, el atajo **F8** y la tarjeta **En espera** del Inicio de Recepción.

### Agenda de citas

1. Entre como `admin@ejemplo.test`. Menú **Agenda de citas**, área **Ecografía**. Abra **Horario y bloqueos**: con los datos de 3 meses ya hay horario de lunes a sábado; si hoy no tiene, agréguelo (por ejemplo de 06:00 a 22:00, cupos de 30 min).
2. Cierre sesión y entre como `recepcion@ejemplo.test`. En **Agenda de citas** pulse **Agendar** en un cupo, marque **Registro rápido**, escriba un nombre y un celular, elija el servicio y **Agendar cita**.
3. Pruebe **Forzar cita** en ese mismo cupo: pide un motivo y deja la cita **Forzada**. Pruebe **Confirmar** y, en **⋯**, **Cancelar cita** y **Recordar por WhatsApp** (abre WhatsApp con el texto).
4. En la cita, **Llegó → Crear orden**: complete la ficha del paciente y cobre la orden. Al volver a la agenda la cita dice **Orden creada** y ya no ofrece otra.
5. Menú **Turnos del día**: el turno de Ecografía lleva la marca **Con cita**.

### Resultados con el teclado y salida sin guardar

1. Como `laboratorio@ejemplo.test`, menú **Bandeja**: pulse **Iniciar** en una biometría pagada y luego **Ingresar resultados** en el aviso.
2. Escriba los 13 valores pasando con **Enter** (**Mayús + Enter** vuelve al anterior). En el último, Enter lleva a **Guardar** sin guardar todavía.
3. Antes de guardar, pulse otro módulo de la barra: pregunta **¿Salir sin guardar?**. Con **Seguir editando** no se pierde nada; después de guardar ya no pregunta.

### Resultado anterior y tendencia (laboratorio)

1. Cree y cobre dos órdenes del mismo examen de laboratorio para el mismo paciente. Como técnico de laboratorio, ingrese y **valide** la primera (por ejemplo, glucosa 150).
2. En la segunda, **Ingresar resultados**: la columna **Anterior** muestra 150 con su fecha y, al escribir un valor (por ejemplo 120), la flecha **↓**. En la primera no aparece nada.
3. Valide la segunda y pulse **Imprimir informe**: sale la columna **Resultado anterior**; desmarque **Incluir resultado anterior** para quitarla.
4. Abra el historial del paciente: la sección **Tendencia de laboratorio** muestra la mini-gráfica. Funciona igual en claro y en noche.

### Informe de ecografía con plantilla

1. Cierre sesión y entre como `ecografia@ejemplo.test`. Menú **Estudios**: busque el estudio de ecografía de la orden y pulse **Iniciar**.
2. Botón **Redactar informe**. En **Plantilla del informe** elija _Abdomen completo_ y pulse **Redactar informe**: aparece el texto predefinido. Cambie algún texto y escriba la **Conclusión**. **Guardar borrador**.
3. **Guardar y enviar a validar** y luego **Validar y firmar**. No hace falta subir ningún archivo.
4. **Corregir informe**: escriba un motivo, cambie la conclusión y **Guardar y firmar corrección**. En **Versiones del informe** puede ver la versión anterior.
5. Entre como `recepcion@ejemplo.test`, abra el historial del paciente y pulse **Ver informe de…** → **Imprimir informe**. Sale con el membrete, «CONFIDENCIAL», la firma y el registro profesional.
6. Como `dueno@ejemplo.test`, menú **Plantillas de informe**: cambie el texto de una plantilla o cree una nueva.

### Tema claro o noche y atajos

Pulse sus iniciales, arriba a la derecha, y elija el tema: **Claro**, **Noche** o **Sistema**. Lo impreso siempre sale en blanco y negro. Con **Ctrl + K** busca un paciente desde cualquier pantalla; en Recepción: **F2** buscar, **F3** nuevo paciente, **F4** editar ficha, **F5** nueva orden, **Esc** volver. Más detalle y capturas en la [guía de usuario](guia-usuario.md#tema-claro-y-noche-y-atajos-de-teclado).

![Inicio en tema noche](capturas/inicio-noche.png)

### 6. Contar el dinero (arqueo)

1. Menú **Caja**. En el recuadro **Cuadre** el **Efectivo esperado** debe ser **$70,00** ($50 de fondo + $20 cobrados en efectivo). Los $11 de la transferencia no se cuentan.
2. Vamos a simular que falta un dólar. En **Cantidad** escriba:

| Denominación   | Cantidad |
| -------------- | -------- |
| Billete de $50 | `1`      |
| Billete de $10 | `1`      |
| Billete de $5  | `1`      |
| Billete de $1  | `4`      |

3. El total contado es $69,00 y debe verse **Faltante de $1,00**. (Con un billete más de $1 diría _La caja cuadra_; con dos más, _Sobrante_.)

### 7. Cerrar la caja

1. Botón **Cerrar caja**.
2. Revise el mensaje y pulse **Sí, cerrar caja**.
3. Aparece el reporte **CIERRE DE CAJA** con **FALTANTE $1,00**.
4. Botón **Imprimir reporte (80 mm)** (o **Guardar como PDF**).

Con la caja cerrada ya no se puede cobrar con ese usuario durante el día.

### 8. Opcional: lo que hace el administrador

1. Pulse sus iniciales → **Cerrar sesión** y entre con `admin@ejemplo.test`.
2. Menú **Caja**, sección **Sesiones de caja**. Si la pantalla le ofrece abrir su propia caja, no hace falta (con los datos de 3 meses el Administrador ya tiene la de hoy abierta).
3. En la caja de Recepción: **Ver reporte**, o **Reabrir** (pide un motivo, que queda registrado).
4. Menú **Configuración** → **Datos del centro**: escriba un teléfono o la dirección, suba un logo y pulse **Guardar**. Vuelva a la orden del paso 4 e imprima el recibo: ya sale con esos datos (el logo, en blanco y negro). El Dueño también puede cambiarlos; Recepción y los técnicos solo los ven.

### Opcional: valores críticos de laboratorio

1. Como administrador, menú **Configuración** → **Límites críticos** → **Nuevo límite**: revise los límites de ejemplo (la glucosa ya trae **Crítico bajo** `40` y **Crítico alto** `400`). Aquí puede cambiarlos o agregar otros.
2. Como técnico, ingrese un resultado de glucosa de `450`: la fila sale con franja roja y **CRÍTICO alto**. Envíe a validar.
3. Pulse **Validar y firmar**: pide **a quién avisó** (nombre, medio y hora). Sin esos datos no deja validar.
4. Como administrador o dueño, **Inicio** muestra el aviso de críticos y **Resultados** → **Valores críticos** lista el caso con el aviso registrado. El informe impreso lo marca con `**`.

### 9. Recorrido del dueño: Panel del negocio

1. Cierre sesión y entre como **Dueño** con `dueno@ejemplo.test`.
2. Su **Inicio** trae las cifras de hoy y, debajo, el **Panel del negocio**. No ve **Auditoría** en el menú.
3. En **Configuración** → **Usuarios** cree una cuenta de prueba, cámbiele el nombre y, sin iniciar sesión con ella, pulse **⋯** → **Eliminar cuenta**. En una cuenta que ya se usó (por ejemplo `recepcion@ejemplo.test`) el sistema explica que tiene historial y ofrece desactivarla (no lo haga si va a seguir la demo). Las filas de Administrador dicen **Solo el Administrador**.
4. Cambie el **periodo** (por ejemplo de **Hoy** a **Mes**) y vea cómo cambian las cifras y la comparación con el periodo anterior.
5. Anote **Ingresos**, **Egresos** y **Utilidad**. Abra **Estado de resultados** en **Negocio**, elija el mismo periodo y compruebe que las tres cifras **coinciden**.
6. Si acaba de hacer el recorrido de arriba, el cobro de $31,00 y el faltante de $1,00 de la caja ya están incluidos en las cifras de hoy.
7. Pulse **Exportar a Excel** en el panel: se descarga un archivo con las mismas cifras. Ábralo y compruebe que los totales coinciden con la pantalla.
8. Abra **Médicos** (Configuración) y compruebe que «Dr. Demo» está en el catálogo; si lo escribe otra vez distinto («Dr Demo»), **⋯ → Fusionar con otro médico** une los duplicados. Luego abra **Reporte por médico** (Negocio), elija el mes y vea las órdenes y los ingresos de cada médico.
9. Mire la tarjeta **Resumen de ayer**, al final de Inicio: son las cifras de la jornada anterior (si ayer no hubo movimiento, sale en cero).
10. Abra **Mi cuenta** (en el menú de sus iniciales) y active **Recibir el resumen diario por correo**. Sin correo configurado queda en cola, que es lo esperado en la demo.

## Apagar la demo y volver a empezar

- **Apagar:** en la ventana negra pulse `Ctrl + C`. Para apagar también la base de datos: `npx supabase stop`. Sus datos de prueba se conservan.
- **Empezar de cero** (borra lo que registró en la demo y deja la caja sin abrir):

```
npm run demo -- --reiniciar
```

- **Con 3 meses de datos de ejemplo** (los mismos de la demo en línea):

```
npm run demo -- --datos
```

- **Traer la versión más nueva:**

```
git pull
npm ci
npm run demo
```

## Si algo falla

| Lo que ve                     | Qué hacer                                                                                                                                                                                                                       |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| «Docker no responde»          | Abra Docker Desktop, espere un minuto y repita `npm run demo`.                                                                                                                                                                  |
| «port is already allocated»   | Hay otro proyecto de Supabase encendido en la PC. Ejecute `docker ps --format "{{.Names}}"`: los nombres son como `supabase_db_NOMBRE`. Apáguelo con `npx supabase stop --project-id NOMBRE` (sus datos se conservan) y repita. |
| No deja iniciar sesión        | Revise el correo y la contraseña. Si siguen sin funcionar, ejecute `npm run demo -- --reiniciar`.                                                                                                                               |
| «Su caja de hoy está cerrada» | Reábrala con el administrador (paso 8) o empiece de cero.                                                                                                                                                                       |
| Otro error                    | Tome una captura de la pantalla y de la ventana negra y envíela al equipo.                                                                                                                                                      |

## Qué incluye esta versión (demo 1)

Usuarios y roles, catálogo de servicios con precios, pacientes, órdenes y turnos, cobro y recibo **interno** (no es factura del SRI), descuentos autorizados por el administrador, anulación con devolución, impresión de 80 mm, arqueo y cierre de caja. Las pantallas de Laboratorio, Ecografía y Radiología, el inventario, el estado de resultados y el Panel del negocio también están disponibles: vea la [guía de usuario](guia-usuario.md).

La demo del camino B se abre solo en la PC donde está instalada: todavía no se puede usar desde otras PC de la red.

## Cargar sus propios precios e insumos (Excel)

Entre como administrador o dueño → **Configuración → Importar desde Excel**. Descargue la plantilla de **Servicios y precios**, cambie un precio, súbala y revise la vista previa antes de **Aplicar importación**. Si una fila tiene error, no se aplica nada y se indica la fila. Detalles en la [guía de usuario](guia-usuario.md#importar-desde-excel-administrador-y-dueño).

## Probar en el celular

Abra la dirección de la demo en el teléfono, entre como dueño y vea el **Panel**. Para instalarla como app: Android (Chrome) → menú ⋮ → **Instalar app**; iPhone (Safari) → **Compartir** → **Agregar a inicio**. Detalles en la [guía de usuario](guia-usuario.md#usar-el-panel-desde-el-celular-app-instalable).
