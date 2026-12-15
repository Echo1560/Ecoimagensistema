// Servicio principal del Edge Runtime autoalojado: reparte cada petición a la
// función cuyo nombre es el primer tramo de la ruta (/<función>/...).
// Caddy quita el prefijo /functions/v1 antes de llegar aquí.
//
// No verifica el JWT: pg_cron llama sin JWT. Cada función valida a quien la
// llama (secreto compartido o sesión), como exige docs/instalacion-local.md.
// deno-lint-ignore-file no-explicit-any
declare const EdgeRuntime: any

Deno.serve(async (req: Request) => {
  const { pathname } = new URL(req.url)
  const nombre = pathname.split('/')[1] ?? ''
  // Solo nombres de función válidos: nada de rutas relativas ni de "main".
  if (!/^[a-z0-9-]+$/.test(nombre) || nombre === 'main') {
    return new Response(JSON.stringify({ message: 'Función no encontrada' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    })
  }
  try {
    const worker = await EdgeRuntime.userWorkers.create({
      servicePath: `/home/deno/functions/${nombre}`,
      memoryLimitMb: 256,
      workerTimeoutMs: 60_000,
      noModuleCache: false,
      importMapPath: null,
      envVars: Object.entries(Deno.env.toObject()),
      forceCreate: false,
      netAccessDisabled: false,
      cpuTimeSoftLimitMs: 10_000,
      cpuTimeHardLimitMs: 20_000,
    })
    return await worker.fetch(req)
  } catch (e) {
    console.error(e)
    return new Response(JSON.stringify({ message: 'Error al ejecutar la función' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    })
  }
})
