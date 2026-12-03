import { Suspense, lazy } from "react";
import type { ReactNode } from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AppProvider, useApp } from "./context/AppContext";
import { PortalClienteProvider } from "./context/PortalClienteContext";
import type { Rol } from "./lib/api";
import { rutaInicioPara } from "./lib/rutas";
import { Shell } from "./components/Shell";
import Home from "./pages/Home";
import Login from "./pages/Login";
import Registro from "./pages/Registro";
import Asistencia from "./pages/Asistencia";
import ContadorDashboard from "./pages/ContadorDashboard";
import Clientes from "./pages/Clientes";
import AdminDashboard from "./pages/AdminDashboard";
import Empleados from "./pages/Empleados";
import Calendario from "./pages/Calendario";
import EquipoDashboard from "./pages/EquipoDashboard";
import Tareas from "./pages/Tareas";
import Alertas from "./pages/Alertas";
import Asignaciones from "./pages/Asignaciones";
import Bitacora from "./pages/Bitacora";
import Libreta from "./pages/Libreta";
import BitacoraEquipo from "./pages/BitacoraEquipo";
import ImportarHistorial from "./pages/ImportarHistorial";
import Seguimiento from "./pages/Seguimiento";
import PortalClienteLogin from "./pages/PortalClienteLogin";
import PortalClienteInicio from "./pages/PortalClienteInicio";
import Privacidad from "./pages/Privacidad";
import CookiesPolicy from "./pages/Cookies";
import Terminos from "./pages/Terminos";
import NoEncontrada from "./pages/NoEncontrada";

// La contabilidad se descarga solo cuando alguien entra a ella.
const ContabilidadEmpresas = lazy(() => import("./pages/contabilidad/Empresas"));
const ContabilidadEmpresa = lazy(() => import("./pages/contabilidad/Empresa"));

function Protegida({ children, roles }: { children: ReactNode; roles?: Rol[] }) {
  const { usuarioActual, cargandoSesion } = useApp();

  if (cargandoSesion) {
    return <div className="flex min-h-screen items-center justify-center bg-ink" />;
  }
  if (!usuarioActual) return <Navigate to="/portal" replace />;
  if (roles && !roles.includes(usuarioActual.rol)) return <Navigate to={rutaInicioPara(usuarioActual.rol)} replace />;

  return (
    <Shell>
      <Suspense fallback={<p className="p-10 text-center text-sm text-ash">Cargando…</p>}>{children}</Suspense>
    </Shell>
  );
}

function Rutas() {
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/portal" element={<Login />} />
      <Route path="/registro" element={<Registro />} />
      <Route path="/asistencia" element={<Protegida roles={["contador", "auxiliar", "lider_equipo"]}><Asistencia /></Protegida>} />
      <Route path="/contador" element={<Protegida roles={["contador", "auxiliar"]}><ContadorDashboard /></Protegida>} />
      <Route path="/admin" element={<Protegida roles={["gerente", "super_admin"]}><AdminDashboard /></Protegida>} />
      <Route path="/equipo" element={<Protegida roles={["lider_equipo"]}><EquipoDashboard /></Protegida>} />
      <Route path="/tareas" element={<Protegida roles={["gerente", "super_admin", "lider_equipo"]}><Tareas /></Protegida>} />
      <Route path="/empleados" element={<Protegida roles={["super_admin"]}><Empleados /></Protegida>} />
      <Route path="/clientes" element={<Protegida><Clientes /></Protegida>} />
      <Route path="/clientes/:id" element={<Protegida><Clientes /></Protegida>} />
      <Route path="/calendario" element={<Protegida><Calendario /></Protegida>} />
      <Route path="/alertas" element={<Protegida><Alertas /></Protegida>} />
      <Route path="/asignaciones" element={<Protegida roles={["gerente", "super_admin", "lider_equipo"]}><Asignaciones /></Protegida>} />
      <Route path="/bitacora" element={<Protegida roles={["contador", "auxiliar", "lider_equipo"]}><Bitacora /></Protegida>} />
      <Route path="/libreta" element={<Protegida roles={["gerente"]}><Libreta /></Protegida>} />
      <Route path="/bitacora-equipo" element={<Protegida roles={["gerente", "super_admin"]}><BitacoraEquipo /></Protegida>} />
      <Route path="/bitacora-equipo/importar" element={<Protegida roles={["gerente", "super_admin"]}><ImportarHistorial /></Protegida>} />
      {/* El chat ahora es una burbuja flotante; los enlaces viejos vuelven al inicio. */}
      <Route path="/chat/*" element={<Navigate to="/" replace />} />
      <Route path="/seguimiento" element={<Protegida roles={["gerente", "super_admin", "lider_equipo"]}><Seguimiento /></Protegida>} />
      <Route path="/contabilidad" element={<Protegida><ContabilidadEmpresas /></Protegida>} />
      {/* El token se sube dentro de cada cliente. */}
      <Route path="/contabilidad/preliminar" element={<Navigate to="/contabilidad" replace />} />
      <Route path="/contabilidad/:clienteId" element={<Protegida><ContabilidadEmpresa /></Protegida>} />
      <Route path="/contabilidad/:clienteId/:seccion" element={<Protegida><ContabilidadEmpresa /></Protegida>} />
      <Route path="/portal-clientes" element={<PortalClienteLogin />} />
      <Route path="/portal-clientes/inicio" element={<PortalClienteInicio />} />
      <Route path="/privacidad" element={<Privacidad />} />
      <Route path="/cookies" element={<CookiesPolicy />} />
      <Route path="/terminos" element={<Terminos />} />
      <Route path="*" element={<NoEncontrada />} />
    </Routes>
  );
}

export default function App() {
  return (
    <AppProvider>
      <PortalClienteProvider>
        <BrowserRouter>
          <Rutas />
        </BrowserRouter>
      </PortalClienteProvider>
    </AppProvider>
  );
}
