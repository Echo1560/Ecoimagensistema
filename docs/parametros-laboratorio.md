# Parámetros y rangos de referencia del laboratorio

Cada estudio de Laboratorio (`servicio` con área `LAB`) tiene una lista de parámetros (`parametro_lab`) y cada parámetro puede tener uno o más rangos de referencia (`rango_referencia`). El ingreso de resultados, la marca «fuera de rango» y el informe impreso salen de estas dos tablas.

## Lo que trae la demo

La fuente única es `supabase/demo/parametros-lab.sql`. Trae los parámetros de **todos** los servicios LAB del catálogo: biometría, grupo y Rh, coagulación, química, perfil lipídico y hepático, HbA1c, hormonas, PCR, VDRL, VIH, EMO, urocultivo, coproparasitario y sangre oculta.

> **Los rangos son de ejemplo y no son oficiales.** Son valores genéricos de libro de texto para probar la demo. Cada rango lleva el texto «Ejemplo demo, no oficial», que aparece en el informe. **No se usan con pacientes reales.**

También trae límites críticos de ejemplo (hemoglobina, leucocitos, plaquetas, INR y glucosa).

Dónde se carga:

- **Desarrollo local y CI:** `supabase db reset`, después de `seed.sql`.
- **Demo en línea:** a mano, en GitHub **Actions** → **Parámetros de laboratorio demo en la nube** → **Run workflow** (rama `main`). `supabase db push` no lo aplica.

Se puede repetir: solo carga los servicios que todavía no tienen **ningún** parámetro (activo o no). Un servicio que un admin ya configuró no se toca, tampoco sus rangos ni sus límites críticos.

No es una migración. En el sistema real no se ejecuta: el laboratorio registra sus propios parámetros y rangos.

## Quién y cómo los ajusta

Solo el **admin** puede crear o cambiar parámetros y rangos. Los rangos los decide el responsable del laboratorio, según los equipos y reactivos que use (los insertos del fabricante).

Hasta que exista la pantalla de administración, el admin lo hace en Supabase Studio (_SQL Editor_). Reglas:

1. **Nada se borra.** Para cambiar un rango, desactive el anterior (`activo = false`) y cree uno nuevo. Un informe ya firmado conserva el rango con el que se validó y no cambia. Los estudios aún sin firmar toman el rango nuevo al enviarse a validar.
2. **El código, el tipo y el servicio de un parámetro no cambian.** El código es la clave que usarán los equipos (Dirui, Mindray, i-Chroma). Si hay que cambiar el tipo, desactive el parámetro y cree otro con otro código. El nombre, la unidad, los decimales, el orden (`posicion`) y si es obligatorio sí se pueden cambiar.
3. **Tipos de parámetro:**
   - `NUMERICO`: el rango usa `minimo` y/o `maximo` (los dos incluidos). Sin mínimo = «hasta», sin máximo = «desde». Los límites no deben tener más decimales que el parámetro.
   - `OPCION`: el rango usa `valores_normales`, que deben ser algunas de las `opciones` del parámetro.
   - `TEXTO`: texto libre. Si tiene rango, `valores_normales` lista las respuestas normales (sin distinguir mayúsculas).
4. **Sexo y edad son opcionales.** `sexo` `F` o `M` (vacío = ambos). La edad va en **meses cumplidos**: `edad_min_meses` incluida y `edad_max_meses` excluida; por ejemplo, de 1 a 11 años es `12` a `144`. Cuando varios rangos aplican, gana el tramo de edad más estrecho y, a igual tramo, el del sexo del paciente. Si ningún rango aplica, el resultado sale sin marca de normal o anormal.
5. No puede haber dos rangos activos para el mismo parámetro, sexo y tramo de edad.
6. `texto` (opcional, hasta 200 caracteres) se imprime junto al rango. Úselo para aclaraciones como «En ayunas» o «Mujeres no embarazadas». **En parámetros `OPCION` y `TEXTO`, si pone `texto`, este reemplaza a la lista de valores normales en el informe**: escriba también los valores normales en él (por ejemplo «Negativo · Según inserto del reactivo»). Si lo deja vacío, el informe muestra los valores normales.

## Ejemplos

Reemplazar el rango de ejemplo de glucosa por el del laboratorio:

```sql
update public.rango_referencia r set activo = false
from public.parametro_lab p join public.servicio s on s.id = p.servicio_id
where r.parametro_id = p.id and s.codigo = 'LAB-GLU' and p.codigo = 'GLU' and r.activo;

insert into public.rango_referencia (parametro_id, minimo, maximo, texto)
select p.id, 74, 106, 'En ayunas'
from public.parametro_lab p join public.servicio s on s.id = p.servicio_id
where s.codigo = 'LAB-GLU' and p.codigo = 'GLU';
```

Agregar un parámetro a un estudio:

```sql
insert into public.parametro_lab (servicio_id, codigo, nombre, unidad, tipo, decimales, posicion)
select id, 'RDW', 'Amplitud de distribución eritrocitaria', '%', 'NUMERICO', 1, 75
from public.servicio where codigo = 'LAB-BH';
```

(Los valores de estos ejemplos son ilustrativos. Use los de su laboratorio.)

Toda escritura en estas tablas queda en la auditoría. Detalle técnico: `docs/convenciones-bd.md` §16 y `docs/contratos.md`.
