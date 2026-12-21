// Service worker de Ecoimagen: solo guarda archivos estáticos de la app (JS, CSS, fuentes e iconos).
// NUNCA guarda respuestas de la API ni datos clínicos: /rest/, /auth/, /storage/ y /functions/
// no pasan por la caché, y tampoco ninguna petición que no sea GET del mismo origen.
const VERSION = 'v1'
const CACHE = `ecoimagen-estaticos-${VERSION}`
const OFFLINE = 'offline.html'
const PREFIJOS_API = ['/rest/', '/auth/', '/storage/', '/functions/', '/realtime/']
const DESTINOS_ESTATICOS = ['script', 'style', 'font']

/** true solo para archivos estáticos propios que se pueden guardar. Una prueba puede cargar este archivo y probar la función. */
function esCacheable(peticion, origenPropio) {
  if (peticion.method !== 'GET') return false
  const url = new URL(peticion.url)
  if (url.origin !== origenPropio) return false
  if (PREFIJOS_API.some((p) => url.pathname.includes(p))) return false
  if (peticion.headers.has('authorization') || peticion.headers.has('apikey')) return false
  if (DESTINOS_ESTATICOS.includes(peticion.destination)) return true
  return /\/(assets|iconos)\/|\/favicon\.svg$/.test(url.pathname)
}

if (typeof self !== 'undefined' && 'ServiceWorkerGlobalScope' in self) {
  self.addEventListener('install', (e) => {
    e.waitUntil(
      caches
        .open(CACHE)
        .then((c) => c.add(OFFLINE))
        .then(() => self.skipWaiting()),
    )
  })

  self.addEventListener('activate', (e) => {
    e.waitUntil(
      caches
        .keys()
        .then((claves) =>
          Promise.all(claves.filter((k) => k !== CACHE).map((k) => caches.delete(k))),
        )
        .then(() => self.clients.claim()),
    )
  })

  self.addEventListener('fetch', (e) => {
    const p = e.request
    if (p.mode === 'navigate') {
      // La página siempre va a la red; sin conexión, aviso (nunca una copia vieja de la app con datos).
      e.respondWith(fetch(p).catch(() => caches.match(OFFLINE)))
      return
    }
    if (!esCacheable(p, self.location.origin)) return
    e.respondWith(
      caches.match(p).then(
        (hit) =>
          hit ||
          fetch(p).then((r) => {
            if (r.ok && r.type === 'basic') {
              const copia = r.clone()
              caches.open(CACHE).then((c) => c.put(p, copia))
            }
            return r
          }),
      ),
    )
  })
}
