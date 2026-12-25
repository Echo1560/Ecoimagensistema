import { LeyendaConfidencial } from '@/lib/LeyendaConfidencial'
import type { DatosCentro } from '@/features/centro/api'
import { Membrete } from '@/features/centro/Membrete'
import type { CabeceraEstudio } from './resultadosApi'
import {
  ETIQUETA_BANDERA,
  ETIQUETA_MEDIO,
  fechaHora,
  textoRango,
  type ResultadosEstudio,
  type ResultadosPrevios,
} from './resultados'
import { ValorPrevio } from './ValorPrevio'

/**
 * Informe de laboratorio imprimible en A4 (RF-10, RF-13). Los valores fuera de rango van
 * en negrita, con marca y bandera escrita: se leen también en impresión en blanco y negro.
 * Una versión corregida lo dice arriba, con el motivo.
 */
export function InformeLab({
  cabecera,
  datos,
  centro,
  previos,
}: {
  cabecera: CabeceraEstudio
  datos: ResultadosEstudio
  centro?: DatosCentro
  /** Valores validados anteriores por parámetro. Sin ellos (o sin coincidencias) no hay columna. */
  previos?: ResultadosPrevios
}) {
  const corregido = datos.version > 1
  const conPrevio =
    previos !== undefined &&
    datos.parametros.some((p) => p.valor !== null && (previos[p.codigo]?.length ?? 0) > 0)
  return (
    <article className="space-y-4 p-2 text-[12px] leading-snug text-black">
      <LeyendaConfidencial />
      <header className="border-b-2 border-black pb-2 text-center">
        <Membrete datos={centro} variante="a4" />
        <p className="font-semibold">Informe de laboratorio</p>
      </header>
      {corregido && (
        <p className="border-2 border-black p-2 font-bold">
          INFORME CORREGIDO — versión {datos.version}
          {datos.motivo_correccion ? `. Motivo: ${datos.motivo_correccion}` : ''}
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
      <table className="w-full border-collapse">
        <thead>
          <tr className="border-y border-black text-left">
            <th className="py-1">Parámetro</th>
            <th className="py-1">Resultado</th>
            <th className="py-1">Unidad</th>
            <th className="py-1">Valores de referencia</th>
            {conPrevio && <th className="py-1">Resultado anterior</th>}
          </tr>
        </thead>
        <tbody>
          {datos.parametros
            .filter((p) => p.valor !== null)
            .map((p) => (
              <tr
                key={p.codigo}
                className="border-b border-slate-300"
                data-fuera-rango={p.fuera_rango ? 'true' : 'false'}
                data-critico={p.critico ? 'true' : 'false'}
              >
                <td className="py-1">{p.nombre}</td>
                <td
                  className={`py-1 tabular-nums ${p.critico ? 'font-extrabold underline' : p.fuera_rango ? 'font-bold' : ''}`}
                >
                  {p.valor}
                  {p.critico
                    ? ` ** CRÍTICO ${p.critico === 'BAJO' ? 'BAJO' : 'ALTO'}`
                    : p.fuera_rango &&
                      ` * ${p.bandera ? ETIQUETA_BANDERA[p.bandera] : 'Fuera de rango'}`}
                </td>
                <td className="py-1">{p.unidad ?? ''}</td>
                <td className="py-1">{textoRango(p)}</td>
                {conPrevio && (
                  <td className="py-1">
                    <ValorPrevio actual={p.valor ?? ''} previo={previos?.[p.codigo]?.[0]} />
                  </td>
                )}
              </tr>
            ))}
        </tbody>
      </table>
      <p className="text-[11px]">* Valor fuera del rango de referencia.</p>
      {datos.parametros.some((p) => p.valor !== null && p.critico) && (
        <p className="text-[11px] font-semibold">
          ** Valor crítico
          {datos.notificacion_critico
            ? `: se avisó a ${datos.notificacion_critico.notificado_a} (${ETIQUETA_MEDIO[datos.notificacion_critico.medio] ?? datos.notificacion_critico.medio}) el ${fechaHora(datos.notificacion_critico.notificado_at)}.`
            : '.'}
        </p>
      )}
      <footer className="pt-8">
        <div className="w-64 border-t border-black pt-1">
          <p className="font-semibold">{datos.validado_nombre}</p>
          {datos.validado_registro && <p>Registro profesional: {datos.validado_registro}</p>}
          {datos.validado_at && <p>Validado: {fechaHora(datos.validado_at)}</p>}
        </div>
      </footer>
    </article>
  )
}
