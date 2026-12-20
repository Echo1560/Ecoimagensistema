# Guía para probar la demo

Esta guía es para probar el sistema sin conocimientos técnicos: recibir a un paciente, cobrarle, imprimir y cerrar la caja. El recorrido toma unos 15 minutos. Para usar **todos** los módulos (laboratorio, inventario, contabilidad…) vea la [guía de usuario](guia-usuario.md).

**Todos los datos son inventados.** No escriba datos de pacientes reales en la demo.

Hay dos formas de abrirla:

| Camino                           | ¿Funciona hoy? | Dónde se usa                |
| -------------------------------- | -------------- | --------------------------- |
| **A. En línea** (una página web) | Todavía no     | Cualquier PC con internet   |
| **B. En su PC**                  | Sí             | Solo la PC donde se instala |

## A. Demo en línea

Dirección: **https://echo1560.github.io/Ecoimagensistema/**

> **Todavía no está activa.** Se activa cuando el dueño del repositorio cargue las claves de Supabase y habilite GitHub Pages (pasos en [despliegue.md](despliegue.md)). Mientras tanto, use el camino B.

Los usuarios y la contraseña de más abajo **no existen en la demo en línea**: esa contraseña es pública y no debe usarse en internet. Al activarla habrá que crear las cuentas con otras contraseñas.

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

El repositorio es privado: si Git pide iniciar sesión, use la cuenta de GitHub dueña del repositorio.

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

| Correo                     | Rol           | Área              | Qué puede ver                                                                                                              |
| -------------------------- | ------------- | ----------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `recepcion@ejemplo.test`   | Recepción     | —                 | Inicio, Recepción, Caja, Egresos y Catálogo                                                                                |
| `admin@ejemplo.test`       | Administrador | —                 | Todo, más Usuarios, Auditoría, Estado de resultados, Alertas, Recetas y Proveedores; reabre cajas                          |
| `dueno@ejemplo.test`       | Dueño         | — (todas)         | Todo lo del negocio y los estudios de todas las áreas, sin Usuarios ni Auditoría; reabre cajas; entra al Panel del negocio |
| `laboratorio@ejemplo.test` | Técnico       | Laboratorio       | Inicio, Estudios, Bandeja, Historial e Inventario, solo con los estudios de su área                                        |
| `ecografia@ejemplo.test`   | Técnico       | Ecografía         | Igual que el anterior, con los estudios de Ecografía                                                                       |
| `rx@ejemplo.test`          | Técnico       | Radiología ósea   | Igual, con los estudios de Radiología ósea                                                                                 |
| `dental@ejemplo.test`      | Técnico       | Radiología dental | Igual, con los estudios de Radiología dental                                                                               |

## Recorrido paso a paso

La pantalla **Inicio** está casi vacía: es normal. Use el menú de arriba.

### 1. Entrar

Correo `recepcion@ejemplo.test`, contraseña `Demo2026!`, botón **Ingresar**.

### 2. Abrir la caja

1. Menú **Caja**.
2. En **Fondo inicial (USD)** escriba `50`. Es el dinero para dar vueltos con el que empieza el día.
3. Botón **Abrir caja**.

### 3. Registrar un paciente

1. Menú **Recepción**.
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
4. Deje **Descuento** vacío.
5. En **Transferencia (USD)** escriba `11`.
6. En **Referencia de la transferencia** escriba `DEMO-001`.
7. En **Efectivo recibido (USD)** escriba `25` (el paciente entrega $25). Debe verse **Saldo $0,00** y **Vuelto $5,00**.
8. Botón **Cobrar**. Aparece **Orden pagada**, con el número de recibo y los turnos.

Por ahora se cobra en efectivo y por transferencia. No hay cobro con tarjeta.

### 5. Imprimir (papel de 80 mm)

1. Botón **Imprimir recibo**. Sin impresora térmica, elija como destino **Guardar como PDF**.
2. Botón **Imprimir turnos** y repita. Sale un turno por cada área.
3. Botón **Terminar**.

Para imprimir en la impresora térmica real, siga la sección _Impresora térmica de 80 mm_ del [README](../README.md#impresora-térmica-de-80-mm). Aún no se ha probado en una impresora real: díganos cómo sale.

### Tema claro o noche y atajos

Arriba a la derecha hay un botón con sol, luna o pantalla: cambia el tema entre **Claro**, **Noche** y **Sistema**. Lo impreso siempre sale en blanco y negro. Con **Ctrl + K** busca un paciente desde cualquier pantalla; en Recepción: **F2** buscar, **F3** nuevo paciente, **F4** editar ficha, **F5** nueva orden, **Esc** volver. Más detalle y capturas en la [guía de usuario](guia-usuario.md#tema-claro-y-noche-y-atajos-de-teclado).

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

1. Botón **Cerrar sesión** y entre con `admin@ejemplo.test`.
2. Menú **Caja**, sección **Sesiones de caja**. La pantalla también le ofrece abrir su propia caja: no hace falta.
3. En la caja de Recepción: **Ver reporte**, o **Reabrir** (pide un motivo, que queda registrado).

## Apagar la demo y volver a empezar

- **Apagar:** en la ventana negra pulse `Ctrl + C`. Para apagar también la base de datos: `npx supabase stop`. Sus datos de prueba se conservan.
- **Empezar de cero** (borra lo que registró en la demo y deja la caja sin abrir):

```
npm run demo -- --reiniciar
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

Usuarios y roles, catálogo de servicios con precios, pacientes, órdenes y turnos, cobro y recibo **interno** (no es factura del SRI), descuentos autorizados por el administrador, anulación con devolución, impresión de 80 mm, arqueo y cierre de caja. Los módulos de Laboratorio, Ecografía y Radiología llegan en las siguientes versiones.

La demo del camino B se abre solo en la PC donde está instalada: todavía no se puede usar desde otras PC de la red.
