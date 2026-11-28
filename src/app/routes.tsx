import { Route, Routes } from 'react-router-dom'

function Inicio() {
  return (
    <main className="flex min-h-screen items-center justify-center">
      <h1 className="text-2xl font-semibold">Ecoimagen Rocafuerte</h1>
    </main>
  )
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="*" element={<Inicio />} />
    </Routes>
  )
}
