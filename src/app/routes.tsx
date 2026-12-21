import { Route, Routes, useLocation } from 'react-router-dom'
import { AppLayout } from '@/app/AppLayout'
import { AuditoriaPage } from '@/features/auditoria/AuditoriaPage'
import { LoginPage } from '@/features/auth/LoginPage'
import { CajaPage } from '@/features/caja/CajaPage'
import { RutaProtegida } from '@/features/auth/RutaProtegida'
import { DatosCentroPage } from '@/features/centro/DatosCentroPage'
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
import type { Paciente } from '@/features/pacientes/api'
import { RecepcionPage } from '@/features/pacientes/RecepcionPage'
import { ResultadosPacientePage } from '@/features/resultados-paciente/ResultadosPacientePage'
import { PanelNegocioPage } from '@/features/panel/PanelNegocioPage'
import { InicioPage } from '@/features/inicio/InicioPage'
import { UiShowcasePage } from '@/app/UiShowcasePage'
import { UsuariosPage } from '@/features/usuarios/UsuariosPage'

/** Reabre Recepción con la ficha elegida en el buscador global; `key` la remonta en cada búsqueda. */
function RecepcionRuta() {
  const ubicacion = useLocation()
  const paciente = (ubicacion.state as { paciente?: Paciente } | null)?.paciente
  return <RecepcionPage key={ubicacion.key} pacienteInicial={paciente} />
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      {/* Pública, sin sesión: enlace de resultados del paciente (M6-02). */}
      <Route path="/r/:token" element={<ResultadosPacientePage />} />
      <Route element={<RutaProtegida />}>
        <Route element={<AppLayout />}>
          <Route index element={<InicioPage />} />
          <Route element={<RutaProtegida roles={['admin', 'dueno', 'recepcion']} />}>
            <Route path="recepcion" element={<RecepcionRuta />} />
            <Route path="catalogo" element={<CatalogoPage />} />
            <Route path="caja" element={<CajaPage />} />
            <Route path="egresos" element={<EgresosPage />} />
          </Route>
          <Route element={<RutaProtegida roles={['admin', 'dueno', 'tecnico']} />}>
            <Route path="estudios" element={<EstudiosPage />} />
            <Route path="bandeja" element={<BandejaPage />} />
            <Route path="inventario" element={<InventarioPage />} />
          </Route>
          <Route element={<RutaProtegida roles={['admin', 'dueno', 'recepcion', 'tecnico']} />}>
            <Route path="laboratorio/:estudioId" element={<ResultadosLabPage />} />
            <Route path="configuracion/centro" element={<DatosCentroPage />} />
          </Route>
          <Route element={<RutaProtegida roles={['admin', 'dueno', 'tecnico']} />}>
            <Route path="pacientes/:pacienteId/historial" element={<HistorialPacientePage />} />
          </Route>
          <Route element={<RutaProtegida roles={['admin']} />}>
            <Route path="_ui" element={<UiShowcasePage />} />
            <Route path="usuarios" element={<UsuariosPage />} />
            <Route path="auditoria" element={<AuditoriaPage />} />
          </Route>
          <Route element={<RutaProtegida roles={['admin', 'dueno']} />}>
            <Route path="panel" element={<PanelNegocioPage />} />
            <Route path="estado-resultados" element={<EstadoResultadosPage />} />
            <Route path="alertas" element={<AlertasPage />} />
            <Route path="proveedores" element={<ProveedoresPage />} />
            <Route path="recetas" element={<RecetaPage />} />
          </Route>
          <Route path="*" element={<InicioPage />} />
        </Route>
      </Route>
    </Routes>
  )
}
