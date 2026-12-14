// Cliente para el backend real (auth, asistencia, empleados). En local
// (Vite dev) no hay backend con base de datos, así que estas llamadas
// fallarán ahí — funcionan contra el backend desplegado en Railway.
// Ver server/prod.mjs para las rutas.

const API_BASE = import.meta.env.VITE_API_BASE_URL || "";
const TOKEN_KEY = "gct_token";

export type Rol = "super_admin" | "gerente" | "lider_equipo" | "contador" | "auxiliar";

export interface ApiEmpleado {
  id: number;
  nombre: string;
  email: string;
  rol: Rol | null;
  iniciales: string;
  documento: string | null;
  telefono: string | null;
  fotoBase64: string | null;
  activo: boolean;
  coordinadorId: number | null;
  /** Autorizado para editar datos de clientes (el super admin siempre). */
  editaClientes?: boolean;
  /** Perfil reservado: solo la gerencia lo ve y lo supervisa. */
  reservada?: boolean;
}

// El propio empleado nunca ve distancia/rango de la oficina — eso es solo
// para el informe de gerencia (ver RegistroAsistenciaAdmin), para no dar la
// sensación de estar vigilándolo.
export interface RegistroAsistencia {
  id: number;
  tipo: "entrada" | "salida";
  registrado_en: string;
}

export interface RegistroAsistenciaAdmin extends RegistroAsistencia {
  employee_id: number;
  nombre: string;
  iniciales: string;
  rol: Rol;
  dentro_de_rango: boolean;
  /** La ubicación no era fiable (precisión de más de 100 km): no se pudo verificar. */
  ubicacion_imprecisa?: boolean;
  distancia_oficina_metros: number;
}

export type EstadoObligacion = "pendiente" | "presentado" | "pagado";

export interface ApiDocumento {
  id: string;
  clienteId: string;
  obligacionId: string | null;
  nombreArchivo: string;
  tipoMime: string | null;
  tamanoBytes: number | null;
  subidoPor: string | null;
  subidoEn: string;
}

export interface ApiObligacion {
  id: string;
  clienteId: string;
  tipo: string;
  obligacion: string;
  vencimiento: string;
  estado: EstadoObligacion;
  documentos: ApiDocumento[];
}

export type EstadoTarea = "pendiente" | "recibida" | "en_progreso" | "completada" | "cancelada";
export type PrioridadTarea = "baja" | "normal" | "alta" | "urgente";

export interface ApiArchivoTarea {
  id: string;
  nombreArchivo: string;
  tamanoBytes: number | null;
  subidoPorNombre: string | null;
  subidoEn: string;
  /** Quien lo subió o quien gestiona la tarea puede quitarlo. */
  puedeQuitar: boolean;
}

export interface ApiTarea {
  archivos: ApiArchivoTarea[];
  id: string;
  clienteId: string;
  clienteNombre: string;
  titulo: string;
  descripcion: string;
  asignadoA: string | null;
  asignadoNombre: string | null;
  creadoPor: string | null;
  creadoPorNombre: string | null;
  prioridad: PrioridadTarea;
  fechaLimite: string; // ISO yyyy-mm-dd, "" si no tiene
  estado: EstadoTarea;
  notaCierre: string;
  /** Cuándo la persona asignada la vio; null = aún es nueva para ella. */
  vistaEn: string | null;
  recibidaEn: string | null;
  iniciadaEn: string | null;
  comentarios: { id: string; texto: string; autor: string | null; creadoEn: string }[];
  completadaEn: string | null;
  creadaEn: string;
  actualizadaEn: string;
  /** El servidor ya calculó si esta cuenta puede editar/reasignar/cancelar esta tarea. */
  puedeGestionar: boolean;
}

export interface ApiTareaEvento {
  id: string;
  accion: string;
  detalle: string;
  empleadoNombre: string | null;
  creadoEn: string;
}

export interface NuevaTarea {
  clienteId: string;
  titulo: string;
  descripcion?: string;
  asignadoA: number;
  prioridad: PrioridadTarea;
  fechaLimite?: string;
}

export type CambiosTarea = Partial<{
  titulo: string;
  descripcion: string;
  asignadoA: number;
  prioridad: PrioridadTarea;
  fechaLimite: string | null;
  estado: EstadoTarea;
  notaCierre: string;
}>;

export interface DatosCliente {
  nombre: string;
  nit: string;
  regimen: string;
  ciudad: string;
}

/** Campos de la ficha tal como los recibe el servidor. */
export type CamposFicha = Partial<
  Record<
    | "nombre" | "nit" | "regimen" | "ciudad" | "tipoPersona" | "contactoNombre" | "contactoTelefono" | "contactoCorreo"
    | "contactoFechaNacimiento" | "clienteDesde" | "honorarios" | "estadoCartera" | "responsableId" | "revisorId",
    string
  >
>;

export interface FilaObligacion {
  fila: number;
  cliente: string;
  nit: string;
  tipo: string;
  obligacion: string;
  vencimiento: string;
}

export interface ResultadoImportarObligaciones {
  aplicado: boolean;
  nuevas: number;
  clientes: number;
  repetidas: number;
  anteriores: number;
  invalidas: { total: number; filas: number[] };
  sinCliente: { nombre: string; filas: number }[];
  sinClienteTotal: number;
}

export interface ResumenDiario {
  fecha: string;
  totales: { finalizadas: number; enProceso: number; porEmpezar: number; paraHoy: number; vencidas: number; nuevas: number };
  personas: { nombre: string; finalizadas: number; abiertas: number; vencidas: number }[];
  horarios: { nombre: string; entrada: string | null; salida: string | null; tiempo: string | null; fueraDeRango: boolean; ubicacionImprecisa?: boolean }[];
  bitacora: { nombre: string; registrado: string | null; pendientes: number }[];
  texto: string;
}

// ── Bitácora diaria ─────────────────────────────────────────────────────────
export interface ApiBloque {
  id: string;
  empleadoId: number;
  empleadoNombre: string;
  fecha: string;
  inicio: string;
  fin: string | null;
  horaInicio: string;
  horaFin: string | null;
  enCurso: boolean;
  minutos: number;
  clienteId: string | null;
  clienteNombre: string | null;
  categoria: string | null;
  destino: string;
  tipo: string;
  tipoNombre: string;
  tareaId: string | null;
  tareaTitulo: string | null;
  descripcion: string;
  resultado: "terminado" | "pendiente";
  pendienteDetalle: string;
  pendienteTareaId: string | null;
  anulada: boolean;
  anuladaMotivo: string | null;
  editada: boolean;
}

export interface ResumenJornada {
  entrada: string | null;
  salida: string | null;
  jornadaMin: number | null;
  registradoMin: number;
  huecos: { desde: string; hasta: string; minutos: number }[];
  sinRegistrarMin: number;
}

export interface OpcionesBitacora {
  clientes: { id: string; nombre: string }[];
  categorias: { id: string; nombre: string }[];
  tipos: { id: string; nombre: string }[];
  tareas: { id: string; titulo: string; clienteId: string; clienteNombre: string; estado: string }[];
  minutosHueco: number;
}

/** Lo que se escribe al registrar o terminar una actividad. */
export interface DatosBloque {
  clienteId?: string | null;
  categoria?: string | null;
  tipo?: string;
  tareaId?: string | null;
  descripcion?: string;
  resultado?: "terminado" | "pendiente";
  pendienteDetalle?: string;
  pendienteFecha?: string;
  finalizarTarea?: boolean;
  horaInicio?: string;
  horaFin?: string;
}

export interface DiaBitacora extends ResumenJornada {
  empleadoId: number;
  empleadoNombre: string;
  fecha: string;
  bloques: number;
  pendientes: number;
}

/** Una actividad del Excel del cronograma, ya con horas en minutos del día. */
export interface FilaHistorial {
  hoja: string;
  fila: number;
  fecha: string;
  ini: number;
  fin: number;
  empresa: string;
  tarea: string;
  pend: string[];
}

export interface SugerenciaEmpresa {
  texto: string;
  clienteId?: string;
  nombre?: string;
  categoria?: string;
  confianza: number;
  mejorOpcion?: { clienteId: string; nombre: string } | null;
}

export interface ResultadoImportacion {
  simulado: boolean;
  persona: string;
  recibidas: number;
  importables: number;
  importadas: number;
  invalidas: number;
  yaEstaban: number;
  cruzanConLoRegistrado: number;
  aOtraEmpresa: number;
  porTipo: { id: string; nombre: string; n: number }[];
}

export interface AnalisisBitacora {
  mes: string;
  totalMin: number;
  internosMin: number;
  porCliente: { clienteId: string; nombre: string; minutos: number; honorarios: number | null; valorHora: number | null; personas: { nombre: string; minutos: number }[] }[];
  porTipo: { id: string; nombre: string; minutos: number }[];
  porPersona: { nombre: string; minutos: number; dias: number }[];
  sinHonorarios: number;
}

export interface ApiCliente {
  id: string;
  nombre: string;
  nit: string;
  tipoPersona: "natural" | "juridica";
  regimen: string;
  ciudad: string;
  contacto: { nombre: string; telefono: string; correo: string; fechaNacimiento: string };
  clienteDesde: string;
  responsableId: string | null;
  revisorId: string | null;
  responsableNombre: string | null;
  revisorNombre: string | null;
  retiro: { en: string; motivo: string; por: string | null } | null;
  acceso: boolean;
  honorariosMensuales: number | null;
  estadoCartera: "al_dia" | "en_mora";
  notas: string;
  obligaciones: ApiObligacion[];
}

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

class ApiError extends Error {}

export async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers = new Headers(options.headers);
  headers.set("Content-Type", "application/json");
  if (token) headers.set("Authorization", `Bearer ${token}`);

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  const data = await res.json().catch(() => null);

  if (!res.ok) {
    throw new ApiError((data && data.error) || "No se pudo conectar con el servidor.");
  }
  return data as T;
}

// Para subir archivos: sin Content-Type manual, el navegador arma el
// boundary del multipart solo (por eso no reutiliza request()).
export async function requestFormData<T>(path: string, formData: FormData): Promise<T> {
  const token = getToken();
  const headers = new Headers();
  if (token) headers.set("Authorization", `Bearer ${token}`);

  const res = await fetch(`${API_BASE}${path}`, { method: "POST", headers, body: formData });
  const data = await res.json().catch(() => null);

  if (!res.ok) {
    throw new ApiError((data && data.error) || "No se pudo conectar con el servidor.");
  }
  return data as T;
}

/** Descarga un archivo que arma el servidor (requiere la sesión, por eso no es un enlace). */
export async function requestBlob(path: string): Promise<Blob> {
  const token = getToken();
  const res = await fetch(`${API_BASE}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new ApiError((data && data.error) || "No se pudo descargar.");
  }
  return res.blob();
}

export interface DatosRegistro {
  nombre: string;
  documento: string;
  telefono: string;
  email: string;
  password: string;
  fotoBase64?: string | null;
  aceptaPrivacidad: boolean;
}

export const api = {
  async registro(datos: DatosRegistro) {
    const data = await request<
      { pendiente: true; mensaje: string } | { pendiente: false; token: string; employee: ApiEmpleado }
    >("/api/auth/registro", { method: "POST", body: JSON.stringify(datos) });
    if (!data.pendiente) setToken(data.token);
    return data;
  },

  async login(email: string, password: string) {
    const data = await request<{ token: string; employee: ApiEmpleado }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    setToken(data.token);
    return data.employee;
  },

  async logout() {
    try {
      await request("/api/auth/logout", { method: "POST" });
    } finally {
      setToken(null);
    }
  },

  me() {
    return request<{ employee: ApiEmpleado }>("/api/auth/me");
  },

  marcar(tipo: "entrada" | "salida", lat: number, lng: number, precision?: number) {
    return request<{ record: RegistroAsistencia; actividadAbierta?: { horaInicio: string; fecha: string } | null }>(`/api/attendance/${tipo}`, {
      method: "POST",
      body: JSON.stringify({ lat, lng, precision }),
    });
  },

  asistenciaHoy() {
    return request<{ records: RegistroAsistencia[] }>("/api/attendance/today");
  },

  asistenciaTodos(limit = 200) {
    return request<{ records: RegistroAsistenciaAdmin[] }>(`/api/attendance?limit=${limit}`);
  },

  /** Super admin: todos, incluidos pendientes de aprobar. */
  empleados() {
    return request<{ employees: ApiEmpleado[] }>("/api/employees");
  },

  /** Gerente/super admin: todo el equipo activo. Líder de equipo: solo quienes coordina. */
  equipo() {
    return request<{ employees: ApiEmpleado[] }>("/api/employees/equipo");
  },

  crearEmpleado(input: { nombre: string; email: string; password: string; rol: Exclude<Rol, "super_admin">; documento?: string; telefono?: string }) {
    return request<{ employee: ApiEmpleado }>("/api/employees", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  actualizarEmpleado(
    id: number,
    input: { activo?: boolean; rol?: Exclude<Rol, "super_admin">; password?: string; coordinadorId?: number | null; editaClientes?: boolean; reservada?: boolean }
  ) {
    return request<{ employee: ApiEmpleado }>(`/api/employees/${id}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    });
  },

  /** Super admin: abre una sesión real como otro empleado, para auditar el sistema. */
  impersonar(id: number) {
    return request<{ token: string; employee: ApiEmpleado }>(`/api/employees/${id}/impersonate`, { method: "POST" });
  },

  eliminarEmpleado(id: number) {
    return request<{ ok: true }>(`/api/employees/${id}`, { method: "DELETE" });
  },

  /** Gerente/super admin: todos los clientes. Contador/auxiliar: solo los que tiene asignados. */
  clientes() {
    return request<{ clientes: ApiCliente[] }>("/api/clientes");
  },

  actualizarObligacion(id: string, estado: EstadoObligacion) {
    return request<{ obligacion: ApiObligacion }>(`/api/obligaciones/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ estado }),
    });
  },

  /** Reasigna el responsable de un cliente (repartir carga de trabajo). */
  /** Corrige la ficha de un cliente; el servidor decide qué campos puede cambiar cada cuenta. */
  editarDatosCliente(id: string, datos: CamposFicha) {
    return request<{ cliente: ApiCliente }>(`/api/clientes/${id}/datos`, { method: "PATCH", body: JSON.stringify(datos) });
  },

  /** Solo gerencia. */
  crearCliente(datos: CamposFicha) {
    return request<{ cliente: ApiCliente }>("/api/clientes", { method: "POST", body: JSON.stringify(datos) });
  },

  retirarCliente(id: string, motivo: string) {
    return request<{ cliente: ApiCliente }>(`/api/clientes/${id}/retiro`, { method: "POST", body: JSON.stringify({ motivo }) });
  },

  reactivarCliente(id: string) {
    return request<{ cliente: ApiCliente }>(`/api/clientes/${id}/reactivar`, { method: "POST" });
  },

  crearObligaciones(clienteId: string, datos: { tipo: string; obligacion: string; fechas: string[] }) {
    return request<{ obligaciones: ApiObligacion[] }>(`/api/clientes/${clienteId}/obligaciones`, { method: "POST", body: JSON.stringify(datos) });
  },

  editarObligacion(id: string, datos: { tipo: string; obligacion: string; vencimiento: string; motivo: string }) {
    return request<{ obligacion: ApiObligacion }>(`/api/obligaciones/${id}/datos`, { method: "PATCH", body: JSON.stringify(datos) });
  },

  anularObligacion(id: string, motivo: string) {
    return request<{ obligacion: ApiObligacion }>(`/api/obligaciones/${id}/anular`, { method: "POST", body: JSON.stringify({ motivo }) });
  },

  restaurarObligacion(id: string) {
    return request<{ obligacion: ApiObligacion }>(`/api/obligaciones/${id}/restaurar`, { method: "POST" });
  },

  obligacionesAnuladas(clienteId: string) {
    return request<{ obligaciones: (ApiObligacion & { anulada: { en: string; por: string | null; motivo: string } })[] }>(
      `/api/clientes/${clienteId}/obligaciones-anuladas`
    );
  },

  historialObligacion(id: string) {
    return request<{ eventos: { id: string; accion: string; detalle: string; persona: string | null; creadoEn: string }[] }>(
      `/api/obligaciones/${id}/historial`
    );
  },

  importarObligaciones(datos: { filas: FilaObligacion[]; desde: string; aplicar: boolean }) {
    return request<ResultadoImportarObligaciones>("/api/obligaciones-importar", { method: "POST", body: JSON.stringify(datos) });
  },

  resumenDiario(fecha: string) {
    return request<ResumenDiario>(`/api/resumen-diario?fecha=${fecha}`);
  },

  // Bitácora: cada quien la suya; el equipo completo y el análisis, solo gerencia.
  opcionesBitacora() {
    return request<OpcionesBitacora>("/api/bitacora/opciones");
  },
  miBitacora(fecha?: string) {
    return request<{ fecha: string; esHoy: boolean; bloques: ApiBloque[]; enCurso: ApiBloque | null; dia: ResumenJornada; ahora: string }>(
      `/api/bitacora/mia${fecha ? `?fecha=${fecha}` : ""}`
    );
  },
  iniciarActividad(datos: DatosBloque) {
    return request<{ bloque: ApiBloque }>("/api/bitacora/iniciar", { method: "POST", body: JSON.stringify(datos) });
  },
  terminarActividad(id: string, datos: DatosBloque) {
    return request<{ bloque: ApiBloque }>(`/api/bitacora/${id}/terminar`, { method: "POST", body: JSON.stringify(datos) });
  },
  registrarActividad(datos: DatosBloque) {
    return request<{ bloque: ApiBloque }>("/api/bitacora", { method: "POST", body: JSON.stringify(datos) });
  },
  corregirActividad(id: string, datos: DatosBloque) {
    return request<{ bloque: ApiBloque }>(`/api/bitacora/${id}`, { method: "PATCH", body: JSON.stringify(datos) });
  },
  anularActividad(id: string, motivo: string) {
    return request<{ bloque: ApiBloque }>(`/api/bitacora/${id}/anular`, { method: "POST", body: JSON.stringify({ motivo }) });
  },
  bitacoraEquipo(desde: string, hasta: string, persona = "", cliente = "") {
    const q = new URLSearchParams({ desde, hasta, ...(persona ? { persona } : {}), ...(cliente ? { cliente } : {}) });
    return request<{ desde: string; hasta: string; bloques: ApiBloque[]; dias: DiaBitacora[]; personas: { id: number; nombre: string }[]; minutosHueco: number }>(
      `/api/bitacora/equipo?${q}`
    );
  },
  sugerirImportacion(empresas: string[]) {
    return request<{
      cuentas: { id: number; nombre: string; rol: string }[];
      clientes: { id: string; nombre: string }[];
      categorias: { id: string; nombre: string }[];
      sugerencias: SugerenciaEmpresa[];
    }>("/api/bitacora/importar", { method: "POST", body: JSON.stringify({ accion: "sugerir", empresas }) });
  },
  importarHistorial(personaId: number, filas: FilaHistorial[], empresas: Record<string, { clienteId?: string; categoria?: string }>, simular: boolean) {
    return request<ResultadoImportacion>("/api/bitacora/importar", {
      method: "POST",
      body: JSON.stringify({ accion: "importar", personaId, filas, empresas, simular }),
    });
  },
  analisisBitacora(mes: string) {
    return request<AnalisisBitacora>(`/api/bitacora/analisis?mes=${mes}`);
  },

  reasignarCliente(id: string, responsableId: number | null) {
    return request<{ cliente: ApiCliente }>(`/api/clientes/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ responsableId }),
    });
  },

  /** Asigna responsable y/o revisor (gerencia: a cualquiera; líder: a su equipo). */
  asignarCliente(id: string, asignacion: { responsableId?: number | null; revisorId?: number | null }) {
    return request<{ cliente: ApiCliente }>(`/api/clientes/${id}`, { method: "PATCH", body: JSON.stringify(asignacion) });
  },

  /** Marca una obligación como presentada/pagada Y sube el soporte que lo respalda, en un solo paso. */
  subirSoporte(obligacionId: string, estado: "presentado" | "pagado", archivo: File) {
    const formData = new FormData();
    formData.append("estado", estado);
    formData.append("archivo", archivo);
    return requestFormData<{ obligacion: ApiObligacion }>(`/api/obligaciones/${obligacionId}/soporte`, formData);
  },

  /** Gerencia/super admin: todas. Líder de equipo: las suyas y las de su equipo. Resto: las asignadas a esa persona. */
  tareas() {
    return request<{ tareas: ApiTarea[] }>("/api/tareas");
  },

  crearTarea(input: NuevaTarea) {
    return request<{ tarea: ApiTarea }>("/api/tareas", { method: "POST", body: JSON.stringify(input) });
  },

  actualizarTarea(id: string, cambios: CambiosTarea) {
    return request<{ tarea: ApiTarea }>(`/api/tareas/${id}`, { method: "PATCH", body: JSON.stringify(cambios) });
  },

  historialTarea(id: string) {
    return request<{ eventos: ApiTareaEvento[] }>(`/api/tareas/${id}/historial`);
  },

  comentarTarea(tareaId: string, texto: string) {
    return request<{ tarea: ApiTarea }>(`/api/tareas/${tareaId}/comentarios`, { method: "POST", body: JSON.stringify({ texto }) });
  },

  marcarTareasVistas(ids: string[]) {
    return request<{ vistas: { id: string; vistaEn: string }[] }>("/api/tareas/vistas", {
      method: "POST",
      body: JSON.stringify({ ids: ids.map(Number) }),
    });
  },

  adjuntarATarea(tareaId: string, archivo: File) {
    const formData = new FormData();
    formData.append("archivo", archivo);
    return requestFormData<{ tarea: ApiTarea }>(`/api/tareas/${tareaId}/archivos`, formData);
  },

  urlArchivoTarea(tareaId: string, archivoId: string) {
    return request<{ url: string }>(`/api/tareas/${tareaId}/archivos/${archivoId}`);
  },

  quitarArchivoTarea(tareaId: string, archivoId: string) {
    return request<{ tarea: ApiTarea }>(`/api/tareas/${tareaId}/archivos/${archivoId}/quitar`, { method: "POST" });
  },

  /** URL firmada temporal (5 min) para descargar un documento ya subido. */
  urlDescargaDocumento(documentoId: string) {
    return request<{ url: string }>(`/api/documentos/${documentoId}/descargar`);
  },

  // Mi libreta: pendientes personales de la gerente.
  libreta() {
    return request<{ listas: ApiListaLibreta[]; hoy: string }>("/api/libreta");
  },
  crearListaLibreta(datos: { titulo?: string; fecha?: string; texto?: string; clienteId?: string }) {
    return request<{ lista: ApiListaLibreta }>("/api/libreta/listas", { method: "POST", body: JSON.stringify(datos) });
  },
  editarListaLibreta(id: number, datos: { titulo?: string; fecha?: string; archivada?: boolean }) {
    return request<{ lista: ApiListaLibreta }>(`/api/libreta/listas/${id}`, { method: "PATCH", body: JSON.stringify(datos) });
  },
  borrarListaLibreta(id: number) {
    return request<{ ok: true }>(`/api/libreta/listas/${id}`, { method: "DELETE" });
  },
  agregarItemsLibreta(listaId: number, datos: { texto: string; parentId?: number; clienteId?: string; fechaLimite?: string }) {
    return request<{ lista: ApiListaLibreta }>(`/api/libreta/listas/${listaId}/items`, { method: "POST", body: JSON.stringify(datos) });
  },
  editarItemLibreta(id: number, datos: { texto?: string; hecho?: boolean; fechaLimite?: string | null; clienteId?: string | number | null; tareaId?: string | number | null }) {
    return request<{ lista: ApiListaLibreta }>(`/api/libreta/items/${id}`, { method: "PATCH", body: JSON.stringify(datos) });
  },
  borrarItemLibreta(id: number) {
    return request<{ lista: ApiListaLibreta }>(`/api/libreta/items/${id}`, { method: "DELETE" });
  },
  moverItemLibreta(id: number, direccion: "arriba" | "abajo") {
    return request<{ lista: ApiListaLibreta }>(`/api/libreta/items/${id}/mover`, { method: "POST", body: JSON.stringify({ direccion }) });
  },
};

export interface ApiItemLibreta {
  id: number;
  parentId: number | null;
  texto: string;
  hecho: boolean;
  hechoEn: string | null;
  fechaLimite: string | null;
  clienteId: string | null;
  clienteNombre: string | null;
  tareaId: string | null;
}

export interface ApiListaLibreta {
  id: number;
  titulo: string;
  fecha: string;
  archivada: boolean;
  items: ApiItemLibreta[];
}

export { ApiError };
