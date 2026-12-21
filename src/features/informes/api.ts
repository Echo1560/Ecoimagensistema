import { clienteSupabase, llamarRpc, resolver } from '@/lib/supabase'

/** Una sección del informe: título fijo y texto editable. Los campos por rellenar se marcan con ___. */
export interface SeccionInforme {
  titulo: string
  texto: string
}

export interface PlantillaInforme {
  id: number
  area: string
  servicio_id: number | null
  nombre: string
  titulo: string
  secciones: SeccionInforme[]
  conclusion: string
  activo: boolean
}

export interface InformeImagen {
  id: number
  version: number
  estado: 'BORRADOR' | 'FIRMADO' | 'DESCARTADO'
  plantilla_id: number | null
  plantilla_nombre: string | null
  titulo: string
  secciones: SeccionInforme[]
  conclusion: string
  motivo_correccion: string | null
  validado_at: string | null
  validado_nombre: string | null
  validado_registro: string | null
}

export interface VersionInforme {
  version: number
  motivo_correccion: string | null
  validado_at: string
  validado_nombre: string
  validado_registro: string
}

export interface InformeDeEstudio {
  estudio_id: number
  estado: string
  /** Versión firmada (la vigente, o la pedida). */
  informe: InformeImagen | null
  /** Borrador en curso (no lo recibe Recepción). */
  borrador: InformeImagen | null
  versiones: VersionInforme[]
}

export async function obtenerInforme(
  estudioId: number,
  version?: number,
): Promise<InformeDeEstudio> {
  const r = await llamarRpc('informe_imagen_estudio', {
    p_estudio_id: estudioId,
    ...(version !== undefined ? { p_version: version } : {}),
  })
  return r as unknown as InformeDeEstudio
}

export interface ContenidoInforme {
  plantillaId: number | null
  titulo: string
  secciones: SeccionInforme[]
  conclusion: string
}

export async function guardarInforme(estudioId: number, c: ContenidoInforme): Promise<void> {
  await llamarRpc('guardar_informe_imagen', {
    p_estudio_id: estudioId,
    // La BD admite NULL (informe sin plantilla); los tipos generados no lo marcan opcional.
    p_plantilla_id: c.plantillaId as number,
    p_titulo: c.titulo,
    p_secciones: c.secciones as unknown as never,
    p_conclusion: c.conclusion,
  })
}

export async function iniciarCorreccionInforme(estudioId: number, motivo: string): Promise<void> {
  await llamarRpc('iniciar_correccion_informe', { p_estudio_id: estudioId, p_motivo: motivo })
}

export async function firmarCorreccionInforme(estudioId: number): Promise<void> {
  await llamarRpc('firmar_correccion_informe', { p_estudio_id: estudioId })
}

export async function descartarCorreccionInforme(estudioId: number): Promise<void> {
  await llamarRpc('descartar_correccion_informe', { p_estudio_id: estudioId })
}

// ---- Plantillas ----

export function listarPlantillas(): Promise<PlantillaInforme[]> {
  return resolver(
    clienteSupabase()
      .from('plantilla_informe')
      .select('id, area, servicio_id, nombre, titulo, secciones, conclusion, activo')
      .order('area')
      .order('nombre'),
  ) as unknown as Promise<PlantillaInforme[]>
}

export interface DatosPlantilla {
  area: string
  servicio_id: number | null
  nombre: string
  titulo: string
  secciones: SeccionInforme[]
  conclusion: string
  activo: boolean
}

export async function crearPlantilla(d: DatosPlantilla): Promise<void> {
  await resolver(
    clienteSupabase()
      .from('plantilla_informe')
      .insert({ ...d, secciones: d.secciones as unknown as never }),
  )
}

export async function actualizarPlantilla(
  id: number,
  d: Omit<DatosPlantilla, 'area'>,
): Promise<void> {
  await resolver(
    clienteSupabase()
      .from('plantilla_informe')
      .update({ ...d, secciones: d.secciones as unknown as never })
      .eq('id', id),
  )
}

export async function cambiarActivaPlantilla(id: number, activo: boolean): Promise<void> {
  await resolver(clienteSupabase().from('plantilla_informe').update({ activo }).eq('id', id))
}

/** Plantillas activas que se ofrecen en un estudio: las del área sin servicio y las de ese servicio. */
export function plantillasDelEstudio(
  plantillas: PlantillaInforme[],
  area: string,
  servicioId: number | null,
): PlantillaInforme[] {
  return plantillas.filter(
    (p) => p.activo && p.area === area && (p.servicio_id === null || p.servicio_id === servicioId),
  )
}
