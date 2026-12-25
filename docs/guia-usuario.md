# Guía de usuario — Ecoimagen Rocafuerte

Esta guía explica cómo usar cada módulo del sistema, **por rol**. Está escrita para quien nunca lo ha usado. Para encender la demo en una PC, vea [guia-demo.md](guia-demo.md). Para instalar el sistema en el servidor del centro, vea [instalacion-local.md](instalacion-local.md).

**Los datos de la demo son inventados.** No escriba datos de pacientes reales en una demo.

## Cómo entrar y qué ve cada rol

1. Abra la dirección del sistema en Chrome o Edge.
2. Escriba su **Correo** y su **Contraseña** y pulse **Ingresar**.
3. Para salir, pulse el círculo con sus iniciales (arriba a la derecha) → **Cerrar sesión**. Hágalo siempre al dejar el puesto.
4. **Cambio rápido de usuario (PC compartido):** en sus iniciales → **Mi cuenta** defina un PIN de 4 a 6 dígitos. Después, el **candado** de la barra (o la tecla **F9**) bloquea la sesión y muestra una tarjeta por cada persona que entró con contraseña en este equipo en las últimas 12 h; elija su tarjeta y escriba el PIN. 5 PIN incorrectos seguidos bloquean el PIN y hay que entrar con correo y contraseña. **Cerrar sesión** olvida este equipo para usted.

El menú es la **barra de arriba**, siempre a la vista. Solo muestra lo que su rol puede usar:

- **Recepción y Técnico:** todos sus módulos están en la barra, a un clic. **Datos del centro** está en el menú de sus iniciales.
- **Dueño y Administrador:** **Inicio** y cinco grupos que se abren con un clic: **Atención**, **Resultados**, **Inventario**, **Negocio** y **Configuración**. Debajo sale una segunda fila con los módulos del grupo en el que está, para pasar de uno a otro con un solo clic.
- **Tableta:** Negocio y Configuración se juntan en **Más**. **Celular:** todo está en el botón de tres rayas (**Menú**).

A la derecha están el **buscador**, la **campana de avisos** (Dueño y Administrador), el **candado** para cambiar de usuario y sus **iniciales**, con Mi cuenta, el tema, los atajos y Cerrar sesión.

![Barra del administrador con un grupo abierto](capturas/barra-administrador.png)
![Menú en el celular](capturas/barra-celular.png)

**Campana de avisos (Dueño y Administrador).** El número rojo suma los estudios con valores críticos sin avisar, un respaldo fallido o atrasado y las alertas de inventario **nuevas**. Las de inventario dejan de contar cuando abre la campana; los críticos y el respaldo cuentan hasta que se resuelven. Se actualiza sola cada 5 minutos.

Desde cualquier pantalla, **Ctrl + K** (o **F2**) abre el buscador: pacientes por cédula o nombre, pantallas (por ejemplo, «caja») y acciones como **Nuevo paciente**. En Recepción, **F2** va a su propia búsqueda. **?** muestra todos los atajos.

| Rol               | Menú                                                                                                                                                                                                                                        | Para qué                                                      |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| **Recepción**     | Recepción, Turnos del día, Caja, Egresos, Catálogo                                                                                                                                                                                          | Recibir al paciente, cobrar, entregar resultados, cerrar caja |
| **Técnico**       | Estudios, Bandeja, Inventario                                                                                                                                                                                                               | Hacer los estudios, subir resultados y validarlos             |
| **Dueño**         | Todo lo anterior (Estudios y Bandeja de todas las áreas), más el Panel del negocio (también en su Inicio), Estado de resultados, Alertas, Recetas, Proveedores, Usuarios (sin tocar cuentas Administrador) y reabrir cajas. No ve Auditoría | Trabajar sus estudios y vigilar el negocio                    |
| **Administrador** | Todo lo anterior, más Estado de resultados, Alertas, Recetas, Proveedores, Usuarios, Auditoría y reabrir cajas                                                                                                                              | Supervisar, controlar el dinero y los insumos                 |

Los técnicos solo ven los datos del paciente que necesitan para hacer su estudio (no su teléfono ni su correo).

Todos los roles ven **Datos del centro** (nombre, RUC, dirección, teléfonos, correo y logo que encabezan los impresos). Solo el Administrador y el Dueño pueden cambiarlos.

---

## Tema claro y noche, y atajos de teclado

El sistema se ve en **tema claro** (fondo blanco, para el día) o en **tema noche** (fondo oscuro, para ambientes con poca luz).

Los avisos breves, como «Guardado», salen **abajo a la izquierda** y se cierran solos. Los errores se quedan en la pantalla.

**Formularios y listas (Inventario, Catálogo, Médicos, Proveedores, Recetas y Plantillas).** Crear y editar se abre en una ventana encima de la lista. Si ya escribió algo y la cierra (**Esc**, **Cancelar** o un clic fuera), el sistema pregunta antes de descartarlo. **Desactivar** se hace al momento y el aviso ofrece **Deshacer** durante 8 segundos; después puede usar **Activar**.

**Inicio.** Muestra primero lo que toca hacer, y arriba a la derecha la acción principal de cada rol. **Cada tarjeta abre su pantalla ya filtrada**, con los mismos registros que cuenta; **Limpiar** quita el filtro.

- **Recepción:** turnos en espera, listos para entregar, su caja y todos los turnos de hoy.
- **Técnico:** estudios atrasados, pendientes, en proceso, por validar y completados de su área.
- **Administrador y Dueño:** los avisos, las cifras de hoy (ingresos, cajas abiertas y alertas de inventario) y, al final, el resumen de ayer. El Dueño ve además el **Panel del negocio**.

**Aviso de respaldos (Administrador y Dueño, instalación local).** Si el último respaldo falló, Inicio muestra un aviso rojo; si falta un respaldo correcto reciente (26 horas el diario, 8 días el semanal), uno ámbar. Ambos llevan un enlace a la [guía de respaldos](respaldos.md). En la demo en la nube dice «No aplica».

![Inicio en tema claro](capturas/inicio-claro.png)
![Inicio en tema noche](capturas/inicio-noche.png)

- **Tema:** en el menú de sus iniciales elija **Claro**, **Noche** o **Sistema** (sigue el modo de Windows). Se recuerda por usuario en cada PC.
- **Impresión:** recibos, informes y el reporte de cierre salen siempre **en blanco y negro sobre papel blanco**, aunque la pantalla esté en tema noche.
- **Animaciones:** si Windows tiene activado _Mostrar animaciones_ en apagado (Accesibilidad → Efectos visuales), el sistema no anima nada.
- **Buscador global:** **Ctrl + K** desde cualquier pantalla busca un paciente por cédula o nombre, o abre una pantalla.
- **Bloquear / Cambiar usuario:** **F9**.
- **Ventanilla (Recepción):** **F2** buscar · **F3** nuevo paciente · **F4** editar ficha · **F5** nueva orden · **Esc** volver.

![Pantalla de ingreso en tema claro](capturas/login-claro.png)
![Pantalla de ingreso en tema noche](capturas/login-noche.png)

---

## Recepción

### 1. Abrir la caja (cada mañana)

Sin caja abierta **no se puede cobrar**.

1. Menú **Caja**.
2. **Fondo inicial (USD)**: el dinero para dar vueltos con el que empieza el día (por ejemplo `50`).
3. Botón **Abrir caja**.

### 2. Buscar o registrar al paciente

1. Menú **Recepción**.
2. Escriba la **cédula** (o los apellidos) y pulse Enter.
3. Si existe, se abre su **ficha**. Si no, botón **Crear paciente con …**: complete apellidos, nombres, sexo, fecha de nacimiento y **celular**. El **correo** es opcional pero recomendado: con él el paciente recibe el aviso del turno y de sus resultados. Botón **Guardar**.

### 3. Crear la orden y cobrar

1. En la ficha, botón **Nueva orden (F5)**.
2. En **Buscar servicio**, escriba el código o el nombre (por ejemplo `LAB-BH`) y pulse Enter. Repita por cada estudio. Con las **flechas** elige otra sugerencia. El total se calcula solo y queda siempre a la vista, con **Cobrar**: a la derecha en el PC, abajo en el celular. Para quitar uno, botón **Quitar**.
   - **Perfiles:** el buscador también muestra los perfiles (por ejemplo «Prenatal», marcados como **Perfil**). Al elegir uno se agregan todos sus servicios con el precio de hoy; luego puede quitar los que no necesite. Si algún servicio del perfil está desactivado, no se agrega y se le avisa.
   - **Médico solicitante (opcional):** escriba el nombre y elija de la lista («Dr. Pérez» y «Dr Perez» son el mismo médico). Si no está, pulse **+ Agregar …** al final de la lista: se crea en el momento y queda elegido (un clic).
3. **Descuento** está plegado. Si hay que dar uno, ábralo con un clic: necesita la autorización del administrador.
4. Escriba cómo paga el paciente (se pueden **combinar** las dos formas):
   - **Efectivo recibido (USD)**: lo que entrega el paciente. El sistema muestra el **Vuelto**. El botón **Exacto** lo llena con lo que falta por pagar.
   - **Transferencia (USD)**: el monto, y la **Referencia de la transferencia** (número del comprobante).
5. Cuando **Saldo** sea $0,00, botón **Cobrar**.
6. Aparece **Orden pagada** con el **número de recibo** y los **turnos** (uno por área: laboratorio, ecografía, rayos X…).

**Sin ratón:** en la búsqueda, con el campo vacío, **Enter** pasa al efectivo; **Tab** y **Enter** para **Exacto**; **Ctrl + Enter** cobra; **Enter** en **Terminar**. **Esc** borra la búsqueda y, si está vacía, cancela la orden.

![Nueva orden con el cobro a la derecha](capturas/nueva-orden.png)

Si el paciente paga solo una parte, queda un **abono** y la orden sigue pendiente de pago. Los técnicos **no pueden iniciar** un estudio hasta que se pague.

El recibo es **interno**: no es una factura del SRI.

### 4. Imprimir recibo y turnos

Botones **Imprimir recibo** e **Imprimir turnos** (papel térmico de 80 mm; vea la sección _Impresora térmica de 80 mm_ del [README](../README.md#impresora-térmica-de-80-mm)). Sin impresora, elija **Guardar como PDF**. Al terminar, botón **Terminar**.

También puede enviar los turnos o el aviso por **WhatsApp** al celular del paciente desde la misma pantalla.

### Ver los turnos del día y la cola

El menú **Turnos del día** (grupo Atención) muestra los turnos de hoy de todas las áreas, atendidos o no. Lo ven Recepción, Dueño y Administrador.

- **Lista:** cada fila muestra el código, la hora y la espera en una línea, y después el paciente, el área con sus servicios y el estado. Puede buscar por paciente o turno y filtrar por área y estado; **Limpiar** quita los filtros. Los turnos anulados salen marcados como **Anulado**.
- **Contadores:** arriba están el total, en espera, en atención, listos para entregar y entregados (y, si hay, por pagar y no se presentaron). Al pulsar uno, la lista muestra solo esos turnos; al repetir, vuelven todos.
- **Cola:** una columna por área. Arriba, **En atención**. Debajo, **En espera** por número: el primero lleva la marca **Siguiente**. Los turnos con el pago pendiente salen aparte, en **Por pagar**, y no se atienden hasta cobrar la orden completa. Los ya atendidos están plegados en **Ya atendidos**.

Además:

- **Tiempo de espera:** cada turno muestra los minutos desde que se entregó. A los 20 min se pone ámbar («Demorado») y a los 40 min rojo («Muy demorado»).
- **Acciones en cada turno:** a la vista, **Llamar** y lo que toca: **Cobrar** si está por pagar o **Entregar resultado** si está listo. En **⋯** están **No se presentó** y **Reimprimir ticket**. Cobrar, entregar y reimprimir abren la ficha del paciente en Recepción.
- **Listos para entregar:** pulse ese contador y la lista deja solo los turnos listos.
- **Colores por área:** el código del turno (`LAB-003`) lleva el color de su área, también en el ticket. El nombre del área siempre está escrito.
- **Llamar y «No se presentó»:** **Llamar** avisa en la pantalla de la sala (se puede repetir con **Volver a llamar**) y el turno muestra «Llamado hace X min». **No se presentó** (en **⋯**) saca el turno de la cola y lo deja aparte, en «No se presentaron»; **Deshacer** lo devuelve a la cola. Todo queda auditado. El técnico también tiene **Llamar** en su Bandeja.
- **Pantalla de sala (`/sala`):** abra esa dirección en la TV con una cuenta de Recepción. Muestra en grande el último turno llamado, con su área y color, más los 5 últimos. **Nunca muestra nombres**, solo códigos. Se actualiza sola cada 4 segundos. Pulse **Activar sonido** una vez (el navegador lo exige) y sonará un aviso en cada llamado nuevo. Funciona sin internet.
- **Atajo F8:** abre Turnos del día desde cualquier pantalla (**?** muestra todos los atajos). En el **Inicio** de Recepción, la tarjeta **En espera** muestra cuántos esperan en cada área y abre esta pantalla con solo esos turnos.

La pantalla se actualiza sola cada pocos segundos; no hace falta recargar. Al actualizarse no cierra el menú que tenga abierto ni borra los filtros.

### Agenda de citas (Ecografía y Rayos X)

El menú **Agenda de citas** (grupo Atención) organiza las citas de **Ecografía** y **Radiología Ósea**. La ven Recepción, Dueño, Administrador y el técnico (este solo mira las citas de su área).

- **Día y Semana:** elija el área y la fecha. En **Día** cada fila es un cupo (hora) y muestra la cita o **Libre**. En **Semana** se ven los siete días; **Ver día** abre ese día. Las flechas **‹** y **›** pasan al día (o a la semana) anterior y siguiente, y **Hoy** vuelve a la fecha actual.
- **Agendar:** en un cupo libre, **Agendar**. Busque al paciente por cédula o apellidos, o marque **Registro rápido** (nombre y teléfono, obligatorios). Elija el servicio y, si quiere, escriba una nota.
- **Cupo ocupado, bloqueado o fuera de horario:** el botón pasa a **Forzar cita** y pide un **motivo**. La cita queda marcada **Forzada**.
- **Estados:** Agendada → **Confirmar** → **Llegó**. En **⋯** están **No asistió** y **Cancelar cita** (pide confirmación, con motivo opcional). Una cita cancelada o que no asistió libera el cupo.
- **Llegó → Crear orden:** crea la orden con el servicio de la cita y abre el cobro de esa orden (efectivo o transferencia). Si la cita fue de registro rápido, primero se completa la ficha del paciente. La cita queda vinculada a la orden y **no se puede crear una segunda orden** ni cobrar dos veces. Al cobrar sale el turno, que en **Turnos del día** y en la cola lleva la marca **Con cita**.
- **Recordar por WhatsApp** (en **⋯**): abre WhatsApp con el texto de la cita listo; usted confirma el envío. No hay envío automático.
- **Horario y bloqueos (Administrador y Dueño):** al pie de la pantalla, **Horario y bloqueos**. Agregue los días y horas de atención con los minutos de cada cupo, y los feriados o cierres (día completo u horas; de un área o de todas).

### 5. Entregar los resultados

- **Laboratorio**: cuando el técnico valida, el estudio queda **Completado**. En la ficha del paciente, abra el estudio y use **Imprimir informe**. Después, botón **Marcar entregado**.
- **Imágenes** (ecografía, rayos X, dental): se entregan con el **informe** que redactó el técnico en el sistema o con el archivo que subió. En el **Historial del paciente**, enlace **Ver informe de…** y botón **Imprimir informe** (A4, con el membrete del centro y la leyenda CONFIDENCIAL). Después, **Marcar entregado**.
- **Enlace seguro**: si el paciente tiene correo, recibe un enlace para ver sus resultados; debe confirmar su **fecha de nacimiento**. El enlace dura 7 días. Por WhatsApp se puede reenviar desde la ficha.

### 6. Anular o devolver

En la ficha del paciente, en la orden, use **Anular** y escriba el motivo. Si ya se cobró, el sistema registra la **devolución** y deja constancia. No se borra nada: todo queda en la auditoría.

### 7. Caja chica (gastos pequeños)

Menú **Egresos** → **Nuevo gasto de caja chica** (Administrador y Dueño: **Nuevo egreso**, categoría Caja chica): concepto y monto. Sale del efectivo de la caja y se descuenta en el cuadre.

### 8. Cerrar la caja (cada noche)

1. Menú **Caja**. En **Cuadre** vea el **Efectivo esperado**: fondo + cobros en efectivo − devoluciones − caja chica. La transferencia no cuenta.
2. En **Contar el efectivo** escriba **cuántos billetes y monedas** hay de cada valor. **Enter** pasa al valor siguiente y **Mayús + Enter** al anterior; Enter nunca cierra la caja. Junto al conteo (arriba, en el celular) se ve siempre **La caja cuadra**, **Faltante de $…** o **Sobrante de $…**.
3. Botón **Cerrar caja** y confirme con **Sí, cerrar caja**.
4. Aparece el reporte **CIERRE DE CAJA**. Botón **Imprimir reporte (80 mm)**.

Cerrada la caja, ya no se cobra con ese usuario. Si hubo un error, solo el administrador puede **Reabrir** (pide un motivo).

---

## Técnico (laboratorio, ecografía, radiología)

### 1. Bandeja de trabajo

Menú **Bandeja**: los estudios de su área, ordenados por turno. Los **atrasados** salen en rojo. Cada tarjeta muestra el turno, el estudio, el paciente y la hora de entrega. Abajo está la acción que toca (**Iniciar** o **Ingresar resultados**) y **Llamar**; el **Historial del paciente** y lo demás están en el botón **⋯**.

Si dice **Pago pendiente en Recepción**, no puede iniciarlo todavía.

### 2. Laboratorio

1. En la tarjeta, botón **Iniciar**. El aviso que aparece trae **Ingresar resultados** para seguir de una vez; también queda en la tarjeta.
2. Escriba cada valor; los obligatorios llevan `*`. **Enter** pasa al campo siguiente y **Mayús + Enter** al anterior; en el último, Enter lleva a **Guardar**. Pasar de campo nunca guarda ni envía. Puede escribir límites como `<0.5`. La barra de abajo dice cuántos obligatorios lleva.
3. Los valores **fuera de rango** se marcan en rojo con una alerta. Revíselos antes de seguir.
4. Botón **Guardar y enviar a validar**.
5. Revise y pulse **Validar y firmar**. Queda **Completado**; si hace falta, **Devolver a en proceso**.
6. Botón **Imprimir informe** (A4).

**Cambios sin guardar.** Si escribió algo y no lo guardó, al ir a otro módulo, volver, bloquear o cerrar sesión el sistema pregunta **¿Salir sin guardar?**: **Seguir editando** lo deja donde estaba. Al cerrar o recargar la pestaña pregunta el navegador. Funciona igual en los informes de imagen.

**Resultado anterior.** Si el paciente ya tuvo ese examen validado antes (por ejemplo, controles repetidos de glucosa), la columna **Anterior** muestra su último valor con la fecha y una flecha: **↑** subió, **↓** bajó, **=** igual. Solo cuentan informes firmados y no anulados; si no hay resultado anterior, no aparece nada. En el informe impreso sale la columna **Resultado anterior**; para quitarla, desmarque **Incluir resultado anterior** antes de imprimir (viene marcada). En el **historial del paciente**, la sección **Tendencia de laboratorio** muestra una mini-gráfica con los últimos valores de cada parámetro numérico que tenga dos o más resultados.

**Valores críticos.** Si el administrador definió límites críticos para un parámetro, un valor que los pasa se marca con una franja roja y la etiqueta **CRÍTICO bajo/alto**, distinta de «fuera de rango». Al pulsar **Validar y firmar** (o **Guardar y firmar corrección**) el sistema pide **a quién avisó**: nombre, medio (teléfono, presencial o WhatsApp) y hora. Sin ese aviso no se puede validar. El aviso queda en la auditoría y el informe impreso marca el valor con `**` y dice a quién se avisó. Los parámetros sin límites críticos funcionan igual que siempre.

Si debe **corregir** un informe ya firmado: **Corregir informe**, escriba el **Motivo de la corrección**, edite y firme. La versión anterior no se pierde: se ve en **Versiones del informe**.

### 3. Ecografía, rayos X y dental

1. Menú **Estudios**. Botón **Iniciar** en el estudio.
2. Botón **Redactar informe**. Elija la **Plantilla del informe** (por ejemplo _Abdomen completo_) o déjela en blanco, y pulse **Redactar informe**. Cada sección trae un texto predefinido: reemplace los `___` por los datos del estudio y escriba la **Conclusión**. **Guardar borrador** cuantas veces quiera.
3. Las imágenes se siguen subiendo con el botón **Archivos**.
4. **Guardar y enviar a validar** (necesita la conclusión, o al menos un archivo) y luego **Validar y firmar**. El informe lleva su nombre y su registro profesional.
5. **Imprimir informe** (A4). Recepción también puede verlo e imprimirlo cuando el estudio está completado.

El informe es **opcional**: un estudio también puede completarse solo con archivos, como antes.

Si debe **corregir** un informe ya firmado: **Corregir informe**, escriba el **Motivo de la corrección**, edite y firme. La versión anterior no se pierde: se ve en **Versiones del informe**, y el informe corregido sale impreso con el aviso «INFORME CORREGIDO».

### 4. Historial del paciente

En cualquier estudio, botón **Historial del paciente**: sus estudios anteriores. **Cada consulta queda registrada** en la auditoría: abra solo el historial de los pacientes que atiende.

### 5. Inventario (insumos y reactivos)

Menú **Inventario**: cada insumo tiene un **semáforo** (verde: bien; amarillo: por vencer o poco stock; rojo: vencido o agotado).

- **Nuevo insumo** (Administrador y Dueño): nombre, unidad, categoría, área (o General), stock mínimo y si controla caducidad. El código es opcional: si lo deja vacío se genera (INS-0001). No se admiten dos insumos con el mismo nombre en la misma área. Al guardar, el sistema ofrece registrar su primer ingreso.
- **Editar** y **Desactivar** (Administrador y Dueño): **⋯** en la fila. Un insumo no se borra; el desactivado deja de ofrecer ingresos y salidas. Para verlo o volver a **Activar**, marque **Ver desactivados**. «Controla caducidad» no se puede cambiar cuando el insumo ya tiene lotes.
- **Ingresar**: cuando llega mercadería (lote, vencimiento, cantidad, costo).
- **Salida**: para mermas o usos fuera de receta, con motivo.
- **Kardex**: todos los movimientos del insumo, por lote, y **Exportar a Excel**. El Administrador y el Dueño lo abren con **⋯** → **Ver kardex**.
- El consumo normal se descuenta **solo** al iniciar cada estudio, según su receta; se usa primero el lote que vence antes.

---

## Administrador

### Médicos solicitantes y reporte por médico

Menú **Médicos** (grupo Configuración; Administrador y Dueño): lista del catálogo con buscador, **Nuevo médico**, **Editar** y **Desactivar** (no se borra: sus órdenes se conservan). Si dos médicos son la misma persona, pulse **⋯** → **Fusionar con otro médico** en el duplicado, elija el médico que se conserva y escriba el motivo: las órdenes pasan al elegido y queda en la auditoría.

Menú **Reporte por médico**: elija el período (Hoy, Semana, Mes, Año o las fechas que quiera) y verá, por médico, las órdenes, los estudios por área y los ingresos cobrados (misma regla de reparto del Panel; las órdenes anuladas no cuentan). Las órdenes sin médico salen en **Sin médico**. Pulse el título de una columna para ordenar.

### Usuarios (Administrador y Dueño)

Menú **Usuarios** → **Nuevo usuario**: correo, **contraseña inicial** (propia, mínimo 8 caracteres), nombre, rol (Recepción, Técnico, **Dueño** o Administrador) y, para técnicos, el área y el registro profesional. **Buscar usuario** filtra por nombre o rol.

- **Editar:** cambie el nombre, el rol, el **correo** o escriba una **contraseña nueva** (vacía = no cambia). Al cambiar la contraseña de otra persona se cierran sus sesiones y deja de valer su PIN en los equipos donde había entrado. El nombre de la cuenta del Dueño se cambia igual que cualquier otro.
- **Desactivar:** quita el acceso (contraseña y PIN) sin borrar nada; se puede volver a **Activar**.
- **Eliminar cuenta** (botón **⋯**): solo si la cuenta no tiene historial, por ejemplo una creada por error. Pide confirmación y queda en la auditoría. Si ya inició sesión, cobró, registró órdenes o resultados, etc., el sistema dice dónde tiene registros y ofrece **Desactivar**.
- **Protecciones:** nadie puede eliminarse, desactivarse ni cambiar su propio rol; siempre queda al menos un Administrador activo. El **Dueño** no puede crear, modificar ni eliminar cuentas Administrador.

### Datos del centro (membrete)

Menú **Configuración** → **Datos del centro** (Administrador y Dueño). Escriba el nombre comercial, la razón social, el RUC (13 dígitos), la dirección, los teléfonos y el correo; los que deje vacíos no se imprimen. Para el logo, en **Subir logo** pulse **Elegir archivo** y tome una imagen PNG, JPG o SVG de hasta 2 MB; **Quitar logo** lo retira. La vista previa muestra cómo queda en el ticket de 80 mm, donde el logo sale en blanco y negro. Pulse **Guardar**: el siguiente recibo, turno, informe de laboratorio o historial impreso ya sale con los datos nuevos, sin reiniciar nada.

### Importar desde Excel (Administrador y Dueño)

Menú **Configuración → Importar desde Excel**. Sirve para cargar de una vez los servicios y precios, los insumos o el stock inicial por lote.

1. Elija qué importar y pulse **Descargar plantilla (.xlsx)**.
2. Llénela (borre la fila de ejemplo) y súbala con **Elegir archivo**.
3. Revise la **vista previa**: cada fila sale como nueva, actualizada, sin cambios o con error (con el motivo). Todavía no se guardó nada.
4. Si no hay errores, pulse **Aplicar importación**. Es todo o nada: si una fila falla, no se aplica ninguna.

Volver a subir el mismo archivo no duplica nada: lo que ya existe se actualiza o queda «sin cambios». El stock inicial entra al kardex como «Inventario inicial».

### Plantillas de informe (ecografía, rayos X y dental)

Menú **Configuración → Plantillas de informe** (Administrador y Dueño). Cada plantilla tiene un **título**, **secciones** con texto predefinido y una **conclusión** opcional; los datos que el técnico debe rellenar se marcan con `___`. Ya vienen plantillas para abdomen, pélvica, obstétrica, tiroides, mamas, renal, partes blandas, tórax PA, columnas, extremidades, periapical y panorámica.

- **Nueva plantilla**: elija el área y, si quiere, un servicio concreto (si lo deja en «Todos los servicios del área», se ofrece en todos). Agregue, ordene o quite secciones y **Guardar plantilla**.
- **Editar**: cambie los textos cuando quiera, sin ayuda técnica. Los informes ya firmados **no cambian**.
- **Desactivar**: la plantilla deja de ofrecerse (no se borra).

### Catálogo de servicios

Menú **Catálogo** → **Nuevo servicio**: código, nombre, área y precio. Un cambio de precio **no** altera las órdenes ya cobradas.

**Perfiles de laboratorio** (segunda pestaña de la misma pantalla): agrupan servicios para elegirlos de un clic en Recepción. Administrador y Dueño usan **Nuevo perfil** o **Editar**: nombre, activo y los servicios que incluye (de cualquier área). El perfil no tiene precio propio ni descuento: cada servicio conserva su precio y el total es la suma. Recepción solo los consulta.

### Valores críticos de laboratorio

- **Límites críticos** (solo Administrador): menú **Configuración** → **Límites críticos**. Pulse **Nuevo límite**, elija el parámetro numérico, el límite **bajo** y/o **alto** y, si quiere, sexo y edad en meses (12 meses = 1 año). **Desactivar** retira un límite sin afectar los informes ya firmados; **Deshacer**, durante 8 segundos, lo recupera.
- **Valores críticos** (Administrador y Dueño): menú **Resultados** → **Valores críticos** lista los de hoy; los que **no tienen aviso** salen primero en rojo. En **Inicio** aparece un aviso mientras haya estudios críticos sin avisar.

### Alertas, proveedores y recetas

- **Alertas**: lotes por vencer, insumos bajo el mínimo y la **lista de reposición**. **Imprimir lista** saca siempre la lista completa, aunque haya una búsqueda en la pantalla.
- **Proveedores**: **Nuevo proveedor**, **Editar** y **Desactivar**.
- **Recetas**: qué insumos gasta cada servicio. Elija el servicio y pulse **Agregar insumo**; para corregir una cantidad, **Editar**.

### Egresos e ingresos

Menú **Egresos**: **Nuevo egreso** (gastos fijos, insumos, etc.) y **Nuevo ingreso extraordinario**. Se abren en un recuadro sobre la lista. Se pueden **anular** con motivo. Arriba se filtra por fechas, categoría y estado.

### Exportar a Excel

Los botones **Exportar a Excel** están en **Caja** (sesiones de caja, con rango de fechas), **Egresos**, **Estado de resultados**, **Inventario** y su **Kardex**, y **Panel del negocio**. El archivo trae exactamente lo que usted ve en pantalla (mismos filtros y mismos permisos), con encabezados en español, montos en dólares, fechas dd/mm/aaaa y una fila de totales. Se genera en su computadora, así que funciona sin internet. Cada exportación queda registrada en la auditoría (quién, qué reporte y qué rango). Quien no tiene acceso a un reporte no ve el botón.

### Panel del negocio

Está en el **Inicio** del **Dueño** y en el menú **Negocio** para el Dueño y el Administrador. Elija el periodo (Hoy, Semana, Mes, Año o cambie las fechas) y verá, comparado con el periodo anterior:

- **Cifras clave:** ingresos cobrados, egresos, utilidad, estudios atendidos y ticket promedio. La flecha y el porcentaje muestran la diferencia.
- **Ingresos por área**, **tendencia** de ingresos y estudios, **servicios más vendidos**, **formas de pago** y **egresos por categoría**.
- **Control:** descuentos, anulaciones, devoluciones, diferencias de arqueo y cajas abiertas ahora.
- **Pacientes** nuevos y recurrentes, y **operación**: estudios pendientes, por validar y listos por área, y alertas de inventario.

Los ingresos, egresos y utilidad coinciden con el Estado de resultados del mismo periodo. Cada bloque tiene un enlace a su pantalla; el del Estado de resultados lo abre con el mismo periodo. Con la demo recién reiniciada no hay órdenes ni cobros, así que las secciones de ventas salen en cero hasta que cobre algo.

### Resumen diario (Administrador y Dueño)

- **En Inicio:** la tarjeta **Resumen de ayer** muestra ingresos, egresos, utilidad, órdenes y estudios de la jornada anterior, los ingresos por forma de pago y por área, y lo que hay que revisar (estudios atrasados, lotes vencidos o por vencer, insumos bajo el mínimo, faltantes de consumo y cajas abiertas). Las cifras coinciden con el Panel del negocio.
- **Por correo:** en **Mi cuenta** (en el menú de sus iniciales) active **Recibir el resumen diario por correo**. Llega al cerrar la última caja del día o, como respaldo, a la hora configurada (por defecto 21:00). Si se reabre una caja y las cifras cambian, llega una versión actualizada; si no cambian, no se repite.
- **Sin internet o sin correo configurado:** el aviso queda en cola y sale cuando vuelva la conexión (ver `docs/notificaciones.md`). La tarjeta de Inicio funciona igual.

### Estado de resultados (pérdidas y ganancias)

Menú **Estado de resultados**: elija el **Período** (Hoy, Semana, Mes, Año o cambie las fechas). Muestra **Ingresos** (cobros − devoluciones + extraordinarios), **Egresos por categoría** y **Utilidad neta**, y debajo el **costo de consumo de insumos**. Es **base caja**: cuenta el dinero cuando entra o sale. Se puede imprimir.

### Cajas de todos

En **Caja → Sesiones de caja**: **Ver reporte** de cualquier caja, o **Reabrir** (con motivo).

### Auditoría

Menú **Auditoría**: quién hizo qué y cuándo (cobros, anulaciones, cambios de precio, cierres), y **quién abrió el expediente de cada paciente**. Son dos pestañas: **Cambios en datos** y **Accesos a expedientes**. Se puede filtrar por usuario, fecha, tabla o paciente. Salen los 200 registros más recientes, de 25 en 25; para ver más atrás, use las fechas. Nadie puede borrar ni editar estos registros.

---

## Si algo falla

| Lo que ve                                | Qué hacer                                                                                     |
| ---------------------------------------- | --------------------------------------------------------------------------------------------- |
| «Su caja de hoy está cerrada»            | Recepción: abra la caja (Caja → Abrir caja). Si ya la cerró, el administrador debe reabrirla. |
| No deja iniciar sesión                   | Revise el correo y la contraseña. Si sigue, pida al administrador que restablezca su acceso.  |
| El navegador avisa «conexión no privada» | Falta instalar el certificado del centro en esa PC (vea el checklist de abajo).               |
| No aparece un módulo                     | Su rol no lo usa. Pregunte al administrador.                                                  |
| El aviso por correo no llega             | Es normal sin internet: queda en cola y sale solo cuando vuelve. Use WhatsApp si es urgente.  |
| Otro error                               | Tome una captura de pantalla y envíela al equipo.                                             |

---

## Checklist manual en el servidor real del centro

Estas pruebas **no se pueden hacer desde la fábrica del software**: solo en el servidor y la red reales. Hágalas una vez, al instalar, y anote fecha y resultado. (La instalación en sí, el flujo de ventanilla por HTTPS y la red interna sin salida a internet **ya se probaron** automáticamente; ver [instalacion-local.md](instalacion-local.md).)

**A. Certificado y otro PC de la red**

- [ ] En el servidor, `instalar` terminó sin errores y mostró la **huella SHA-256**. Si la huella salió **vacía**, repita el comando abajo cuando el sistema ya esté abierto una vez en el navegador: `docker compose exec proxy sha256sum /data/caddy/pki/authorities/local/root.crt` (en Git Bash anteponga `MSYS_NO_PATHCONV=1`).
- [ ] Desde **otro PC de la LAN**, abrir `http://<ip-del-servidor>/ca.crt` y descargar el certificado.
- [ ] Calcular su huella (`certutil -hashfile ca.crt SHA256`) y comprobar que **coincide carácter por carácter** con la del servidor. Si no, **no instalarlo**.
- [ ] Instalarlo en «Entidades de certificación raíz de confianza» (`certutil -addstore -f Root ca.crt` como administrador).
- [ ] Abrir `https://<ip-del-servidor>`: se ve el **candado sin avisos**.
- [ ] Repetir en cada PC del centro (Recepción, Laboratorio, Ecografía, Rayos X, Dental).

**B. Sin internet**

- [ ] Desconectar el cable de internet del router (la LAN sigue). Desde otro PC: iniciar sesión, crear paciente, crear orden, cobrar e imprimir el recibo.
- [ ] Reconectar internet. Si el paciente tenía correo, el aviso pasa de pendiente a enviado (solo si el correo está configurado).

**C. Impresora térmica de 80 mm real**

- [ ] Imprimir el **recibo**, los **turnos** y el **reporte de cierre de caja**.
- [ ] Revisar el **ancho** (nada cortado), el **corte** del papel, las **tildes y la ñ**, y la legibilidad. Si es posible, guarde una foto y anótelo en el informe de la prueba.
- [ ] Imprimir un **informe de laboratorio** en A4.

**D. Operación**

- [ ] Programar los respaldos ([respaldos.md](respaldos.md)) y hacer **una prueba de restauración**.
- [ ] Guardar `ECO_RESPALDO_CLAVE` y el `.env` **fuera** del servidor.
- [ ] Crear los usuarios reales desde **Usuarios** y **retirar** cualquier usuario demo (`@ejemplo.test`).
- [ ] Comprobar en **Auditoría** que aparecen los accesos de la prueba.

## Usar el panel desde el celular (app instalable)

El **Panel del negocio** y **Inicio** se adaptan a pantallas de 360 a 430 px. El trabajo clínico (órdenes, resultados, inventario) sigue pensado para el PC.

**Instalarla como app** (se abre a pantalla completa y con su icono):

- **Android (Chrome):** abra la dirección del sistema, toque el menú ⋮ → **Instalar app** (o **Agregar a la pantalla principal**).
- **iPhone (Safari):** abra la dirección, toque **Compartir** → **Agregar a inicio**. Debe ser Safari.
- En la instalación local, el celular debe confiar primero en el certificado de la red (ver [instalación local](instalacion-local.md), paso «Certificado de la red»); sin él, el navegador no ofrece instalar.

**Sin conexión:** la app solo guarda en el teléfono los archivos de la interfaz (diseño, iconos, letras). **Nunca** guarda datos de pacientes, ventas ni respuestas del sistema. Si se pierde la conexión verá un aviso «Sin conexión» y las cifras no se actualizan; al volver la conexión, recargue.
