import { Route, Routes } from 'react-router-dom'
import { AppLayout } from '@/app/AppLayout'
import { AuditoriaPage } from '@/features/auditoria/AuditoriaPage'
import { LoginPage } from '@/features/auth/LoginPage'
import { CajaPage } from '@/features/caja/CajaPage'
import { RutaProtegida } from '@/features/auth/RutaProtegida'
import { CatalogoPage } from '@/features/catalogo/CatalogoPage'
import { EgresosPage } from '@/features/egresos/EgresosPage'
import { EstadoResultadosPage } from '@/features/contabilidad/EstadoResultadosPage'
import { EstudiosPage } from '@/features/estudios/EstudiosPage'
import { ResultadosLabPage } from '@/features/estudios/ResultadosLabPage'
import { BandejaPage } from '@/features/estudios/BandejaPage'
import { HistorialPacientePage } from '@/features/historial/HistorialPacientePage'
import { AlertasPage } from '@/features/inventario/AlertasPage'
import { InventarioPage } from '@/features/inventario/InventarioPage'
import { ProveedoresPage } from '@/features/inventario/ProveedoresPage'
import { RecetaPage } from '@/features/inventario/RecetaPage'
import { RecepcionPage } from '@/features/pacientes/RecepcionPage'
import { ResultadosPacientePage } from '@/features/resultados-paciente/ResultadosPacientePage'
import { UiShowcasePage } from '@/app/UiShowcasePage'
import { UsuariosPage } from '@/features/usuarios/UsuariosPage'

function Inicio() {
  return <h1 className="text-2xl font-semibold">Inicio</h1>
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      {/* Pública, sin sesión: enlace de resultados del paciente (M6-02). */}
      <Route path="/r/:token" element={<ResultadosPacientePage />} />
      <Route element={<RutaProtegida />}>
        <Route element={<AppLayout />}>
          <Route index element={<Inicio />} />
          <Route element={<RutaProtegida roles={['admin', 'recepcion']} />}>
            <Route path="recepcion" element={<RecepcionPage />} />
            <Route path="catalogo" element={<CatalogoPage />} />
            <Route path="caja" element={<CajaPage />} />
            <Route path="egresos" element={<EgresosPage />} />
          </Route>
          <Route element={<RutaProtegida roles={['admin', 'tecnico']} />}>
            <Route path="estudios" element={<EstudiosPage />} />
            <Route path="bandeja" element={<BandejaPage />} />
            <Route path="inventario" element={<InventarioPage />} />
          </Route>
          <Route element={<RutaProtegida roles={['admin', 'recepcion', 'tecnico']} />}>
            <Route path="laboratorio/:estudioId" element={<ResultadosLabPage />} />
          </Route>
          <Route element={<RutaProtegida roles={['admin', 'tecnico']} />}>
            <Route path="pacientes/:pacienteId/historial" element={<HistorialPacientePage />} />
          </Route>
          <Route element={<RutaProtegida roles={['admin']} />}>
            <Route path="_ui" element={<UiShowcasePage />} />
            <Route path="usuarios" element={<UsuariosPage />} />
            <Route path="auditoria" element={<AuditoriaPage />} />
            <Route path="estado-resultados" element={<EstadoResultadosPage />} />
            <Route path="alertas" element={<AlertasPage />} />
            <Route path="proveedores" element={<ProveedoresPage />} />
            <Route path="recetas" element={<RecetaPage />} />
          </Route>
          <Route path="*" element={<Inicio />} />
        </Route>
      </Route>
    </Routes>
  )
}
