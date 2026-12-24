import { useEffect, useState } from 'react'
import { Route, Routes, useLocation } from 'react-router-dom'
import { AppLayout } from '@/app/AppLayout'
import { AgendaPage } from '@/features/agenda/AgendaPage'
import { AuditoriaPage } from '@/features/auditoria/AuditoriaPage'
import { BloqueoPage } from '@/features/auth/BloqueoPage'
import { LoginPage } from '@/features/auth/LoginPage'
import { CajaPage } from '@/features/caja/CajaPage'
import { RutaProtegida } from '@/features/auth/RutaProtegida'
import { ImportarPage } from '@/features/importar/ImportarPage'
import { DatosCentroPage } from '@/features/centro/DatosCentroPage'
import { CriticosHoyPage } from '@/features/criticos/CriticosHoyPage'
import { LimitesCriticosPage } from '@/features/criticos/LimitesCriticosPage'
import { CatalogoPage } from '@/features/catalogo/CatalogoPage'
import { EgresosPage } from '@/features/egresos/EgresosPage'
import { EstadoResultadosPage } from '@/features/contabilidad/EstadoResultadosPage'
import { EstudiosPage } from '@/features/estudios/EstudiosPage'
import { ResultadosLabPage } from '@/features/estudios/ResultadosLabPage'
import { InformeImagenPage } from '@/features/informes/InformeImagenPage'
import { PlantillasInformePage } from '@/features/informes/PlantillasInformePage'
import { BandejaPage } from '@/features/estudios/BandejaPage'
import { HistorialPacientePage } from '@/features/historial/HistorialPacientePage'
import { AlertasPage } from '@/features/inventario/AlertasPage'
import { InventarioPage } from '@/features/inventario/InventarioPage'
import { ProveedoresPage } from '@/features/inventario/ProveedoresPage'
import { RecetaPage } from '@/features/inventario/RecetaPage'
import type { OrdenDeCita } from '@/features/ordenes/NuevaOrden'
import { obtenerPaciente, type Paciente } from '@/features/pacientes/api'
import { RecepcionPage } from '@/features/pacientes/RecepcionPage'
import { ResultadosPacientePage } from '@/features/resultados-paciente/ResultadosPacientePage'
import { MedicosPage } from '@/features/medicos/MedicosPage'
import { ReporteMedicosPage } from '@/features/medicos/ReporteMedicosPage'
import { PanelNegocioPage } from '@/features/panel/PanelNegocioPage'
import { MiCuentaPage } from '@/features/cuenta/MiCuentaPage'
import { InicioPage } from '@/features/inicio/InicioPage'
import { UiShowcasePage } from '@/app/UiShowcasePage'
import { SalaPage } from '@/features/sala/SalaPage'
import { TurnosPage } from '@/features/turnos/TurnosPage'
import { UsuariosPage } from '@/features/usuarios/UsuariosPage'

/** Reabre Recepción con la ficha elegida en el buscador global; `key` la remonta en cada búsqueda. */
function RecepcionRuta() {
  const ubicacion = useLocation()
  const estado = ubicacion.state as {
    paciente?: Paciente
    pacienteId?: number
    ordenDeCita?: OrdenDeCita
    /** Acción «Nuevo paciente» del buscador global. */
    nuevo?: boolean
  } | null
  const [cargado, setCargado] = useState<{ clave: string; paciente: Paciente | null } | null>(null)
  const id = estado?.paciente ? undefined : estado?.pacienteId
  useEffect(() => {
    if (id === undefined) return
    let vigente = true
    obtenerPaciente(id)
      .catch(() => null)
      .then((p) => vigente && setCargado({ clave: ubicacion.key, paciente: p }))
    return () => {
      vigente = false
    }
  }, [id, ubicacion.key])
  // Viene de Turnos del día: se espera a la ficha para abrirla directo.
  if (id !== undefined && cargado?.clave !== ubicacion.key) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Abriendo la ficha del paciente…
      </p>
    )
  }
  const paciente = estado?.paciente ?? cargado?.paciente ?? undefined
  return (
    <RecepcionPage
      key={ubicacion.key}
      pacienteInicial={paciente}
      ordenDeCita={estado?.ordenDeCita}
      altaDirecta={estado?.nuevo}
    />
  )
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/bloqueo" element={<BloqueoPage />} />
      {/* Pública, sin sesión: enlace de resultados del paciente (M6-02). */}
      <Route path="/r/:token" element={<ResultadosPacientePage />} />
      <Route element={<RutaProtegida />}>
        {/* Pantalla de TV de la sala de espera: sin menú, con cuenta de Recepción. */}
        <Route element={<RutaProtegida roles={['admin', 'dueno', 'recepcion']} />}>
          <Route path="sala" element={<SalaPage />} />
        </Route>
        <Route element={<AppLayout />}>
          <Route index element={<InicioPage />} />
          <Route path="cuenta" element={<MiCuentaPage />} />
          <Route element={<RutaProtegida roles={['admin', 'dueno', 'recepcion']} />}>
            <Route path="recepcion" element={<RecepcionRuta />} />
            <Route path="turnos" element={<TurnosPage />} />
            <Route path="catalogo" element={<CatalogoPage />} />
            <Route path="caja" element={<CajaPage />} />
            <Route path="egresos" element={<EgresosPage />} />
          </Route>
          <Route element={<RutaProtegida roles={['admin', 'dueno', 'recepcion', 'tecnico']} />}>
            <Route path="agenda" element={<AgendaPage />} />
          </Route>
          <Route element={<RutaProtegida roles={['admin', 'dueno', 'tecnico']} />}>
            <Route path="estudios" element={<EstudiosPage />} />
            <Route path="bandeja" element={<BandejaPage />} />
            <Route path="inventario" element={<InventarioPage />} />
          </Route>
          <Route element={<RutaProtegida roles={['admin', 'dueno', 'recepcion', 'tecnico']} />}>
            <Route path="laboratorio/:estudioId" element={<ResultadosLabPage />} />
            <Route path="informe/:estudioId" element={<InformeImagenPage />} />
            <Route path="configuracion/centro" element={<DatosCentroPage />} />
          </Route>
          <Route element={<RutaProtegida roles={['admin', 'dueno', 'tecnico']} />}>
            <Route path="pacientes/:pacienteId/historial" element={<HistorialPacientePage />} />
          </Route>
          <Route element={<RutaProtegida roles={['admin']} />}>
            <Route path="_ui" element={<UiShowcasePage />} />
            <Route path="usuarios" element={<UsuariosPage />} />
            <Route path="configuracion/limites-criticos" element={<LimitesCriticosPage />} />
            <Route path="auditoria" element={<AuditoriaPage />} />
          </Route>
          <Route element={<RutaProtegida roles={['admin', 'dueno']} />}>
            <Route path="configuracion/importar" element={<ImportarPage />} />
            <Route path="panel" element={<PanelNegocioPage />} />
            <Route path="medicos" element={<MedicosPage />} />
            <Route path="reporte-medicos" element={<ReporteMedicosPage />} />
            <Route path="criticos" element={<CriticosHoyPage />} />
            <Route path="estado-resultados" element={<EstadoResultadosPage />} />
            <Route path="alertas" element={<AlertasPage />} />
            <Route path="proveedores" element={<ProveedoresPage />} />
            <Route path="recetas" element={<RecetaPage />} />
            <Route path="plantillas-informe" element={<PlantillasInformePage />} />
          </Route>
          <Route path="*" element={<InicioPage />} />
        </Route>
      </Route>
    </Routes>
  )
}
