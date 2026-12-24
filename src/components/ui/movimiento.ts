/**
 * Clases de movimiento compartidas por lo que se abre y se cierra (Radix pone `data-state`).
 * Entra con `ease-entrada` y sale más rápido con `ease-salida`; nada espera a la animación.
 */
const SALIDA =
  'data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:duration-rapido data-[state=closed]:ease-salida'

/** Fondo de un diálogo: cubre toda la pantalla, barra superior incluida. */
export const VELO = `fixed inset-0 z-dialogo bg-velo ${SALIDA} data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:duration-panel data-[state=open]:ease-entrada`

/** Caja de un diálogo: opacidad y escala de 0,97 a 1. */
export const MOV_DIALOGO = `${SALIDA} data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-97 data-[state=open]:duration-panel data-[state=open]:ease-entrada`

/** Desplegable: opacidad y 4 px hacia abajo. */
export const MOV_DESPLEGABLE = `${SALIDA} data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:slide-in-from-top-1 data-[state=open]:duration-base data-[state=open]:ease-entrada`
