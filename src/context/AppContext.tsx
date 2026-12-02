import { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { usuarios } from "../data/seed";
import type { Usuario, Cliente } from "../data/seed";
import {
  api,
  getToken,
  setToken,
  type ApiEmpleado,
  type ApiCliente,
  type ApiObligacion,
  type ApiTarea,
  type NuevaTarea,
  type CambiosTarea,
  type CamposFicha,
  type Rol,
} from "../lib/api";
import { formatoNombre } from "../lib/texto";
import { apiNotas, type AccionNota, type DatosNota, type Nota } from "../lib/notas";

// Mientras el super admin está "viendo como" otra persona, el token real de
// su propia cuenta se guarda acá aparte — así volver es instantáneo y no
// depende de que recuerde su contraseña.
const ADMIN_TOKEN_KEY = "gct_admin_token";

// Convierte el empleado que devuelve el backend real al formato "Usuario"
// que usa el resto de la app. El "id" es el mismo correo con el que inició
// sesión — así las tareas/clientes de la demo (asignados por ese mismo
// valor en src/data/seed.ts) siguen encontrándose sin cambios. Un empleado
// nuevo, sin tareas de demo asociadas, simplemente no verá nada en esas
// pantallas — no rompe nada. `emp.rol` solo llega null para cuentas
// pendientes de aprobar, que el backend nunca deja iniciar sesión — por
// eso el cast es seguro acá.
//
// El nombre se formatea acá una sola vez (mayúscula inicial, resto
// minúscula) para que toda la app se vea consistente sin importar cómo
// haya quedado escrito en el registro original.
function aUsuario(emp: ApiEmpleado): Usuario {
  return {
    id: emp.email,
    dbId: emp.id,
    nombre: formatoNombre(emp.nombre),
    rol: emp.rol as NonNullable<ApiEmpleado["rol"]>,
    iniciales: emp.iniciales,
    usuario: emp.email,
    fotoBase64: emp.fotoBase64,
    editaClientes: emp.editaClientes,
  };
}

function aCliente(c: ApiCliente): Cliente {
  const persona = (n: string | null) => (n ? formatoNombre(n) : n);
  return {
    ...c,
    nombre: formatoNombre(c.nombre),
    contacto: { ...c.contacto, nombre: formatoNombre(c.contacto.nombre) },
    responsableNombre: persona(c.responsableNombre),
    revisorNombre: persona(c.revisorNombre),
  };
}

interface AppState {
  usuarioActual: Usuario | null;
  cargandoSesion: boolean;
  iniciarSesion: (email: string, password: string) => Promise<{ ok: boolean; error?: string; rol?: Rol }>;
  /** Para cuando el registro deja la sesión ya iniciada (solo el correo del super admin). */
  iniciarSesionDesdeRegistro: (employee: ApiEmpleado) => void;
  cerrarSesion: () => void;
  /** Clientes activos. */
  clientes: Cliente[];
  /** Solo llegan a gerencia. */
  clientesRetirados: Cliente[];
  cargandoClientes: boolean;
  /** Vuelve a traer los clientes y sus obligaciones. */
  recargarClientes: () => Promise<void>;
  /** Solo para volver a "pendiente" (deshacer un error) — marcar como
   * presentado/pagado exige el soporte, ver subirSoporteObligacion. */
  actualizarEstadoObligacion: (obligacionId: string, estado: "pendiente") => Promise<{ ok: boolean; error?: string }>;
  reasignarResponsable: (clienteId: string, responsableId: number | null) => Promise<{ ok: boolean; error?: string }>;
  /** Asigna responsable y/o revisor de un cliente. */
  asignarCliente: (clienteId: string, asignacion: { responsableId?: number | null; revisorId?: number | null }) => Promise<{ ok: boolean; error?: string }>;
  editarDatosCliente: (clienteId: string, datos: CamposFicha) => Promise<{ ok: boolean; error?: string }>;
  subirSoporteObligacion: (
    obligacionId: string,
    estado: "presentado" | "pagado",
    archivo: File
  ) => Promise<{ ok: boolean; error?: string }>;
  tareas: ApiTarea[];
  crearTarea: (input: NuevaTarea) => Promise<{ ok: boolean; error?: string; tareaId?: string }>;
  adjuntarATarea: (tareaId: string, archivo: File) => Promise<{ ok: boolean; error?: string }>;
  quitarArchivoTarea: (tareaId: string, archivoId: string) => Promise<{ ok: boolean; error?: string }>;
  marcarTareasVistas: (ids: string[]) => Promise<void>;
  comentarTarea: (tareaId: string, texto: string) => Promise<{ ok: boolean; error?: string }>;
  actualizarTarea: (tareaId: string, cambios: CambiosTarea) => Promise<{ ok: boolean; error?: string }>;
  /** Notas sin archivar de los clientes a los que la cuenta tiene acceso. */
  notas: Nota[];
  notasListas: boolean;
  /** true cuando el servidor ya puede enviar los correos de las alertas. */
  correoAutomatico: boolean;
  recargarNotas: () => void;
  /** Con notaId corrige esa nota; sin él crea una nueva en el cliente. */
  guardarNota: (clienteId: string, datos: DatosNota, notaId?: string) => Promise<{ ok: boolean; error?: string }>;
  accionNota: (id: string, accion: AccionNota, extra?: { comentario?: string; fecha?: string }) => Promise<{ ok: boolean; error?: string }>;
  usuarios: Usuario[];
  impersonando: boolean;
  iniciarImpersonacion: (id: number) => Promise<{ ok: boolean; error?: string; rol?: Rol }>;
  salirDeImpersonacion: () => Promise<void>;
}

const AppContext = createContext<AppState | undefined>(undefined);

export function AppProvider({ children }: { children: ReactNode }) {
  const [usuarioActual, setUsuarioActual] = useState<Usuario | null>(null);
  const [cargandoSesion, setCargandoSesion] = useState(true);
  const [todos, setClientes] = useState<Cliente[]>([]);
  const [cargandoClientes, setCargandoClientes] = useState(false);
  const [tareas, setTareas] = useState<ApiTarea[]>([]);
  const [impersonando, setImpersonando] = useState(false);
  const [notas, setNotas] = useState<Nota[]>([]);
  const [notasListas, setNotasListas] = useState(false);
  const [correoAutomatico, setCorreoAutomatico] = useState(false);

  const recargarNotas = useCallback(() => {
    apiNotas
      .listar()
      .then((r) => {
        setNotas(r.notas);
        setCorreoAutomatico(r.correoAutomatico);
        setNotasListas(true);
      })
      .catch(() => {
        /* sin conexión un momento: se intenta en la siguiente vuelta */
      });
  }, []);

  // Clientes y tareas se cargan juntos: son lo que cada pantalla necesita
  // apenas hay sesión (o cuando el super admin cambia de perfil).
  const recargarClientes = useCallback(
    () =>
      api
        .clientes()
        .then(({ clientes: recibidos }) => setClientes(recibidos.map(aCliente)))
        .catch(() => {
          /* sin sesión válida o sin backend (dev local) — se queda como estaba */
        }),
    []
  );

  const cargarClientes = useCallback(() => {
    setCargandoClientes(true);
    void recargarClientes().finally(() => setCargandoClientes(false));
    api
      .tareas()
      .then(({ tareas: recibidas }) => setTareas(recibidas))
      .catch(() => {
        /* igual que arriba */
      });
    recargarNotas();
  }, [recargarNotas, recargarClientes]);

  // Al cargar la app, si hay un token guardado, valida la sesión contra el
  // servidor en vez de pedir usuario/contraseña de nuevo cada vez.
  useEffect(() => {
    setImpersonando(!!localStorage.getItem(ADMIN_TOKEN_KEY));
    const token = getToken();
    if (!token) {
      setCargandoSesion(false);
      return;
    }
    api
      .me()
      .then(({ employee }) => {
        setUsuarioActual(aUsuario(employee));
        cargarClientes();
      })
      .catch(() => {
        /* token vencido o inválido — se queda sin sesión */
      })
      .finally(() => setCargandoSesion(false));
  }, [cargarClientes]);

  // Las tareas nuevas aparecen sin recargar: se consultan cada minuto y al
  // volver a la pestaña.
  const haySesion = usuarioActual !== null;
  useEffect(() => {
    if (!haySesion) return;
    const refrescar = () => {
      api
        .tareas()
        .then(({ tareas: recibidas }) => setTareas(recibidas))
        .catch(() => {
          /* sin conexión un momento: se intenta en la siguiente vuelta */
        });
      recargarNotas();
    };
    const alVolver = () => {
      if (document.visibilityState === "visible") refrescar();
    };
    const reloj = window.setInterval(refrescar, 60_000);
    document.addEventListener("visibilitychange", alVolver);
    return () => {
      window.clearInterval(reloj);
      document.removeEventListener("visibilitychange", alVolver);
    };
  }, [haySesion, usuarioActual?.dbId, recargarNotas]);

  async function marcarTareasVistas(ids: string[]) {
    if (!ids.length) return;
    try {
      const { vistas } = await api.marcarTareasVistas(ids);
      const cuando = new Map(vistas.map((v) => [v.id, v.vistaEn]));
      setTareas((prev) => prev.map((t) => (cuando.has(t.id) ? { ...t, vistaEn: cuando.get(t.id)! } : t)));
    } catch {
      /* si falla, el aviso volverá a salir la próxima vez */
    }
  }

  async function iniciarSesion(email: string, password: string) {
    try {
      const employee = await api.login(email, password);
      setUsuarioActual(aUsuario(employee));
      cargarClientes();
      return { ok: true, rol: employee.rol as Rol };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : "No se pudo iniciar sesión." };
    }
  }

  function iniciarSesionDesdeRegistro(employee: ApiEmpleado) {
    setUsuarioActual(aUsuario(employee));
    cargarClientes();
  }

  function cerrarSesion() {
    setUsuarioActual(null);
    setClientes([]);
    setTareas([]);
    setNotas([]);
    setNotasListas(false);
    setImpersonando(false);
    localStorage.removeItem(ADMIN_TOKEN_KEY);
    void api.logout();
  }

  async function iniciarImpersonacion(id: number) {
    try {
      const { token, employee } = await api.impersonar(id);
      const tokenPropio = getToken();
      if (tokenPropio) localStorage.setItem(ADMIN_TOKEN_KEY, tokenPropio);
      setToken(token);
      setUsuarioActual(aUsuario(employee));
      setImpersonando(true);
      setNotas([]);
      setNotasListas(false);
      cargarClientes();
      return { ok: true, rol: employee.rol as Rol };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : "No se pudo cambiar de perfil." };
    }
  }

  async function salirDeImpersonacion() {
    const tokenPropio = localStorage.getItem(ADMIN_TOKEN_KEY);
    if (!tokenPropio) return;
    localStorage.removeItem(ADMIN_TOKEN_KEY);
    setToken(tokenPropio);
    setImpersonando(false);
    setNotas([]);
    setNotasListas(false);
    try {
      const { employee } = await api.me();
      setUsuarioActual(aUsuario(employee));
      cargarClientes();
    } catch {
      setUsuarioActual(null);
    }
  }

  async function actualizarEstadoObligacion(obligacionId: string, estado: "pendiente") {
    const anterior = todos;
    // Optimista: se ve el cambio de inmediato, y se revierte si el
    // servidor lo rechaza (por ejemplo, si ya no tiene ese cliente asignado).
    setClientes((prev) =>
      prev.map((c) => ({
        ...c,
        obligaciones: c.obligaciones.map((o) => (o.id === obligacionId ? { ...o, estado } : o)),
      }))
    );
    try {
      await api.actualizarObligacion(obligacionId, estado);
      return { ok: true };
    } catch (err) {
      setClientes(anterior);
      return { ok: false, error: err instanceof Error ? err.message : "No se pudo actualizar." };
    }
  }

  async function subirSoporteObligacion(obligacionId: string, estado: "presentado" | "pagado", archivo: File) {
    try {
      const { obligacion } = await api.subirSoporte(obligacionId, estado, archivo);
      setClientes((prev) =>
        prev.map((c) => ({
          ...c,
          obligaciones: c.obligaciones.map((o) => (o.id === obligacionId ? (obligacion as ApiObligacion) : o)),
        }))
      );
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : "No se pudo subir el soporte." };
    }
  }

  async function editarDatosCliente(clienteId: string, datos: CamposFicha) {
    try {
      const { cliente } = await api.editarDatosCliente(clienteId, datos);
      setClientes((prev) => prev.map((c) => (c.id === clienteId ? { ...aCliente({ ...cliente, obligaciones: [] }), obligaciones: c.obligaciones } : c)));
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : "No se pudieron guardar los datos." };
    }
  }

  async function asignarCliente(clienteId: string, asignacion: { responsableId?: number | null; revisorId?: number | null }) {
    try {
      const { cliente } = await api.asignarCliente(clienteId, asignacion);
      const nuevo = aCliente({ ...cliente, obligaciones: [] });
      // Solo cambian las asignaciones: sus obligaciones y el resto siguen como estaban.
      setClientes((prev) =>
        prev.map((c) =>
          c.id === clienteId
            ? { ...c, responsableId: nuevo.responsableId, responsableNombre: nuevo.responsableNombre, revisorId: nuevo.revisorId, revisorNombre: nuevo.revisorNombre }
            : c
        )
      );
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : "No se pudo asignar." };
    }
  }

  function conNota(nota: Nota) {
    // Las archivadas salen de la lista principal; las demás se reemplazan o se agregan.
    setNotas((prev) => [...(nota.archivada ? [] : [nota]), ...prev.filter((n) => n.id !== nota.id)]);
  }

  async function guardarNota(clienteId: string, datos: DatosNota, notaId?: string) {
    try {
      const { nota } = notaId ? await apiNotas.editar(notaId, datos) : await apiNotas.crear(clienteId, datos);
      conNota(nota);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : "No se pudo guardar la nota." };
    }
  }

  async function accionNota(id: string, accion: AccionNota, extra?: { comentario?: string; fecha?: string }) {
    try {
      const { nota } = await apiNotas.accion(id, accion, extra);
      conNota(nota);
      return { ok: true };
    } catch (err) {
      // Si alguien más la cambió, se trae lo último.
      recargarNotas();
      return { ok: false, error: err instanceof Error ? err.message : "No se pudo completar." };
    }
  }

  async function reasignarResponsable(clienteId: string, responsableId: number | null) {
    const anterior = todos;
    setClientes((prev) => prev.map((c) => (c.id === clienteId ? { ...c, responsableId: responsableId === null ? null : String(responsableId) } : c)));
    try {
      await api.reasignarCliente(clienteId, responsableId);
      void recargarClientes();
      return { ok: true };
    } catch (err) {
      setClientes(anterior);
      return { ok: false, error: err instanceof Error ? err.message : "No se pudo reasignar." };
    }
  }

  async function crearTarea(input: NuevaTarea) {
    try {
      const { tarea } = await api.crearTarea(input);
      setTareas((prev) => [tarea, ...prev]);
      return { ok: true, tareaId: tarea.id };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : "No se pudo crear la tarea." };
    }
  }

  async function actualizarTarea(tareaId: string, cambios: CambiosTarea) {
    try {
      const { tarea } = await api.actualizarTarea(tareaId, cambios);
      setTareas((prev) => prev.map((t) => (t.id === tareaId ? tarea : t)));
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : "No se pudo actualizar la tarea." };
    }
  }

  async function cambiarArchivos(tareaId: string, accion: () => Promise<{ tarea: ApiTarea }>, fallo: string) {
    try {
      const { tarea } = await accion();
      setTareas((prev) => prev.map((t) => (t.id === tareaId ? tarea : t)));
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : fallo };
    }
  }
  const adjuntarATarea = (tareaId: string, archivo: File) =>
    cambiarArchivos(tareaId, () => api.adjuntarATarea(tareaId, archivo), "No se pudo adjuntar el archivo.");
  const quitarArchivoTarea = (tareaId: string, archivoId: string) =>
    cambiarArchivos(tareaId, () => api.quitarArchivoTarea(tareaId, archivoId), "No se pudo quitar el archivo.");

  const comentarTarea = (tareaId: string, texto: string) =>
    cambiarArchivos(tareaId, () => api.comentarTarea(tareaId, texto), "No se pudo enviar el comentario.");

  return (
    <AppContext.Provider
      value={{
        usuarioActual,
        cargandoSesion,
        iniciarSesion,
        iniciarSesionDesdeRegistro,
        cerrarSesion,
        clientes: todos.filter((c) => !c.retiro),
        clientesRetirados: todos.filter((c) => c.retiro),
        cargandoClientes,
        recargarClientes,
        actualizarEstadoObligacion,
        subirSoporteObligacion,
        reasignarResponsable,
        asignarCliente,
        editarDatosCliente,
        tareas,
        crearTarea,
        actualizarTarea,
        adjuntarATarea,
        quitarArchivoTarea,
        marcarTareasVistas,
        comentarTarea,
        notas,
        notasListas,
        correoAutomatico,
        recargarNotas,
        guardarNota,
        accionNota,
        usuarios,
        impersonando,
        iniciarImpersonacion,
        salirDeImpersonacion,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp debe usarse dentro de AppProvider");
  return ctx;
}
