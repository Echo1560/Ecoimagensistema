import { HashRouter } from 'react-router-dom'
import { GuardiaSalida } from '@/app/GuardiaSalida'
import { AppRoutes } from '@/app/routes'
import { AuthProvider } from '@/features/auth/AuthProvider'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ThemeProvider } from '@/theme/ThemeProvider'

// HashRouter: compatible con GitHub Pages y con servidor estático local.
export function App() {
  return (
    <HashRouter>
      <AuthProvider>
        <ThemeProvider>
          <TooltipProvider delayDuration={300}>
            <GuardiaSalida>
              <AppRoutes />
            </GuardiaSalida>
            <Toaster />
          </TooltipProvider>
        </ThemeProvider>
      </AuthProvider>
    </HashRouter>
  )
}
