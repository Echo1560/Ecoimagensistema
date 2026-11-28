import { HashRouter } from 'react-router-dom'
import { AppRoutes } from '@/app/routes'
import { AuthProvider } from '@/features/auth/AuthProvider'

// HashRouter: compatible con GitHub Pages y con servidor estático local.
export function App() {
  return (
    <HashRouter>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </HashRouter>
  )
}
