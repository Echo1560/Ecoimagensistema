import { LeyendaConfidencial } from '@/lib/LeyendaConfidencial'
import type { DatosCentro } from '@/features/centro/api'
import { Membrete } from '@/features/centro/Membrete'
import type { CabeceraEstudio } from '@/features/estudios/resultadosApi'
import { fechaHora } from '@/features/estudios/resultados'
import type { InformeImagen } from './api'

/**
 * Informe de Ecografía, Rayos X o Dental imprimible en A4 (TITA-253): membrete del centro,
 * «CONFIDENCIAL», datos del paciente, secciones, conclusión, firma y registro profesional.
 * Una versión corregida lo dice arriba, con el motivo.
 */
export function InformeImagenImpreso({
  cabecera,
  informe,
  centro,
}: {
  cabecera: CabeceraEstudio
  informe: InformeImagen
  centro?: DatosCentro
}) {
  const corregido = informe.version > 1
  return (
    <article className="space-y-4 p-2 text-[12px] leading-snug text-black">
      <LeyendaConfidencial />
      <header className="border-b-2 border-black pb-2 text-center">
        <Membrete datos={centro} variante="a4" />
        <p className="font-semibold">{informe.titulo}</p>
      </header>
      {corregido && (
        <p className="border-2 border-black p-2 font-bold">
          INFORME CORREGIDO — versión {informe.version}
          {informe.motivo_correccion ? `. Motivo: ${informe.motivo_correccion}` : ''}
        </p>
      )}
      <section className="grid grid-cols-2 gap-x-6 gap-y-1">
        <p>
          <strong>Paciente:</strong> {cabecera.paciente.nombre}
        </p>
        <p>
          <strong>Identificación:</strong> {cabecera.paciente.identificacion}
        </p>
        <p>
          <strong>Sexo:</strong> {cabecera.paciente.sexo}
        </p>
        <p>
          <strong>Edad:</strong> {cabecera.paciente.edad}
        </p>
        <p>
          <strong>Orden:</strong> {cabecera.ordenCodigo}
        </p>
        <p>
          <strong>Estudio:</strong> {cabecera.servicio}
        </p>
      </section>
      {informe.secciones.map((s, i) => (
        <section key={`${i}-${s.titulo}`}>
          <h2 className="font-bold">{s.titulo}</h2>
          <p className="whitespace-pre-wrap">{s.texto}</p>
        </section>
      ))}
      {informe.conclusion.trim() !== '' && (
        <section className="border-t border-black pt-2">
          <h2 className="font-bold">Conclusión</h2>
          <p className="whitespace-pre-wrap">{informe.conclusion}</p>
        </section>
      )}
      <footer className="pt-8">
        <div className="w-64 border-t border-black pt-1">
          <p className="font-semibold">{informe.validado_nombre}</p>
          {informe.validado_registro && <p>Registro profesional: {informe.validado_registro}</p>}
          {informe.validado_at && <p>Validado: {fechaHora(informe.validado_at)}</p>}
        </div>
      </footer>
    </article>
  )
}
