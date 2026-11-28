import { HashRouter } from 'react-router-dom'
import { AppRoutes } from '@/app/routes'

// HashRouter: compatible con GitHub Pages y con servidor estático local.
export function App() {
  return (
    <HashRouter>
      <AppRoutes />
    </HashRouter>
  )
}
