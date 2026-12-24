# Informes de Ecografía, Rayos X y Dental (TITA-253)

Hasta ahora las áreas de imagen subían un archivo hecho en otro programa. Ahora el técnico puede **redactar el informe dentro del sistema** con una plantilla editable. El informe es **opcional**: un estudio también puede completarse solo con archivos.

## Datos

```mermaid
erDiagram
  area ||--o{ plantilla_informe : "ECO, RX, DEN"
  servicio ||--o{ plantilla_informe : "opcional"
  estudio ||--o{ informe_imagen : "versiones 1, 2, 3..."
  plantilla_informe ||--o{ informe_imagen : "origen (nombre congelado)"
```

- `plantilla_informe`: `area`, `servicio_id` (NULL = todo el área), `nombre`, `titulo`, `secciones` (`[{titulo, texto}]`), `conclusion`, `activo`. Escritura: admin y dueño (RLS + `app.tg_exigir_rol`). No se borran: se desactivan.
- `informe_imagen`: una fila por versión. `version = 1` es el informe original; 2, 3... son correcciones con `motivo`. `estado`: `BORRADOR` (editable), `FIRMADO` (inmutable, también para `service_role`) o `DESCARTADO` (el número no se reutiliza). Un solo borrador por estudio. Sin permisos de tabla: solo se escribe y se lee con RPC.

## Flujo

`EN_PROCESO` → el técnico guarda el borrador (`guardar_informe_imagen`) → `cambiar_estado('POR_VALIDAR')` (acepta un archivo **o** un borrador con conclusión) → `validar_estudio` firma el estudio **y** el informe con la misma firma → corrección con `iniciar_correccion_informe` / `firmar_correccion_informe`.

## Seguridad (RLS)

| Quién                          | Puede                                                                                      |
| ------------------------------ | ------------------------------------------------------------------------------------------ |
| Técnico del área, dueño, admin | Redactar y guardar borradores; leer borrador y versiones                                   |
| Técnico del área con registro  | Firmar (`validar_estudio`) y corregir                                                      |
| Recepción                      | Solo leer el informe firmado de un estudio `COMPLETADO` o `ENTREGADO`. Nunca ve borradores |
| Técnico de otra área           | Nada                                                                                       |
| Paciente (enlace seguro)       | Ve el informe firmado vigente con su fecha de nacimiento (`descargar_resultado`)           |

Las pruebas pgTAP están en `supabase/tests/38_informes_imagen_test.sql` y el recorrido e2e en `e2e/informes-imagen.spec.ts`.

## Sin internet

Todo es PostgreSQL y la app: no hay ningún servicio externo. Funciona igual en `deploy/local`.

## Decisiones

- Las plantillas parten de textos genéricos (el dueño no envió informes de muestra) y se ajustan desde **Configuración → Plantillas de informe**.
- Un «campo rellenable» es un texto con `___` dentro de la sección; el técnico lo reemplaza al escribir.
