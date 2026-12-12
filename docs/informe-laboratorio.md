# Informe de laboratorio (M3-04)

Pantalla: `/laboratorio/:estudioId` (admin y técnico; se abre desde la Bandeja en los estudios LAB).

- **Ingreso**: un campo por parámetro con unidad y rango de referencia. Se resaltan los valores fuera de rango mientras se escribe (vista previa local) y el servidor confirma al guardar (`guardar_resultados`). Se aceptan límites como `<0.5`.
- **Validación**: «Guardar y enviar a validar» (exige los obligatorios) y, para el técnico con registro profesional, «Validar y firmar» (`validar_estudio`) → `COMPLETADO`.
- **Corrección** de un informe firmado: «Corregir informe» pide el motivo (`iniciar_correccion`), se edita el borrador, se firma (`firmar_correccion`) o se descarta. El informe corregido se marca «Informe corregido — versión n» con su motivo, en pantalla y en el PDF; las versiones anteriores se pueden ver.
- **PDF**: decisión: **vista de impresión en el cliente** (A4, `@page informe` en `src/index.css`); el usuario elige «Guardar como PDF» o imprime. No hay Edge Function: funciona sin internet en la red local y no se mueven datos de pacientes fuera del navegador. Los fuera de rango van en negrita con marca `*` y la bandera escrita, para que se lean en blanco y negro. Solo se imprimen versiones firmadas.
- Lectura siempre vía `resultados_estudio`; el paciente se lee de `paciente_basico` (sin contacto).
