/**
 * Registra el service worker (solo en producción y con HTTPS o localhost). El archivo `sw.js` solo
 * guarda estáticos; la ruta es relativa para funcionar en GitHub Pages (con base path) y en local.
 */
export function registrarServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(new URL('sw.js', document.baseURI)).catch(() => {
      // Sin service worker la app funciona igual, solo que no es instalable.
    })
  })
}
