import { DATOS_CENTRO_INICIALES, urlLogo, type DatosCentro } from './api'

/**
 * Encabezado de los impresos con los datos del centro (TITA-241).
 *  - `ticket`: papel térmico de 80 mm. Logo en blanco y negro, pequeño.
 *  - `a4`: informes y historial. Logo a color.
 * Solo muestra los datos que tienen valor: con los datos iniciales sale el
 * nombre del centro, igual que antes.
 */
export function Membrete({
  datos = DATOS_CENTRO_INICIALES,
  variante,
}: {
  datos?: DatosCentro
  variante: 'ticket' | 'a4'
}) {
  const ticket = variante === 'ticket'
  const logo = urlLogo(ticket ? datos.logo_mono_ruta : datos.logo_ruta)
  const lineas = [
    datos.razon_social,
    datos.ruc ? `RUC ${datos.ruc}` : null,
    datos.direccion,
    [datos.telefonos, datos.correo].filter(Boolean).join(' · ') || null,
  ].filter((l): l is string => Boolean(l))

  return (
    <div className="text-center break-words" data-membrete={variante}>
      {logo && (
        <img
          src={logo}
          alt=""
          className={
            ticket
              ? 'mx-auto mb-1 max-h-[18mm] max-w-[50mm]'
              : 'mx-auto mb-1 max-h-[22mm] max-w-[70mm]'
          }
        />
      )}
      <p className={ticket ? 'text-[15px] font-bold' : 'text-lg font-bold'}>
        {datos.nombre_comercial}
      </p>
      {lineas.map((l) => (
        <p key={l} className="text-[11px]">
          {l}
        </p>
      ))}
    </div>
  )
}
