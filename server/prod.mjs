// Production server: serves the built SPA (dist/), the AI chat API, and
// the employee auth/attendance API on a single Node process — this is
// what Railway runs.
import express from "express";
import helmet from "helmet";
import multer from "multer";
import { rateLimit } from "express-rate-limit";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createChatHandler } from "./chatHandler.mjs";
import { corsMiddleware } from "./cors.mjs";
import { migrate } from "./db.mjs";
import {
  registroHandler,
  loginHandler,
  logoutHandler,
  meHandler,
  requireAuth,
  requireGerenteOAbove,
  requireLiderEquipoOAbove,
  requireSuperAdmin,
} from "./auth.mjs";
import { createMarkHandler, getTodayHandler, getAllHandler } from "./attendance.mjs";
import { listHandler, listEquipoHandler, createHandler, updateHandler, deleteHandler, impersonarHandler } from "./employees.mjs";
import {
  listHandler as listClientesHandler,
  actualizarObligacionHandler,
  actualizarClienteHandler,
  editarDatosClienteHandler,
  crearClienteHandler,
  retirarClienteHandler,
  reactivarClienteHandler,
  subirSoporteHandler,
} from "./clientes.mjs";
import {
  MAXIMO_DOCUMENTO,
  archivarDocumentoHandler,
  clasificarDocumentoHandler,
  descargarDocumentoHandler,
  descargarExpedienteHandler,
  listarDocumentosHandler,
  restaurarDocumentoHandler,
  subirDocumentoHandler,
} from "./documentos.mjs";
import {
  listarHandler as listarTareasHandler,
  crearHandler as crearTareaHandler,
  actualizarHandler as actualizarTareaHandler,
  historialHandler as historialTareaHandler,
  subirArchivoHandler as subirArchivoTareaHandler,
  descargarArchivoHandler as descargarArchivoTareaHandler,
  quitarArchivoHandler as quitarArchivoTareaHandler,
  marcarVistasHandler as marcarTareasVistasHandler,
  comentarHandler as comentarTareaHandler,
} from "./tareas.mjs";
import { contabilidad, cuerpoImportacion, errorContabilidad, RUTA_IMPORTAR } from "./contabilidad/rutas.mjs";
import { notas } from "./notas.mjs";
import { libreta } from "./libreta.mjs";
import {
  anuladasHandler,
  anularObligacionHandler,
  crearObligacionesHandler,
  editarObligacionHandler,
  historialObligacionHandler,
  importarObligacionesHandler,
  restaurarObligacionHandler,
} from "./obligaciones.mjs";
import { resumenDiarioHandler } from "./resumen.mjs";
import {
  analisisHandler as analisisBitacoraHandler,
  anularHandler as anularBitacoraHandler,
  crearHandler as crearBitacoraHandler,
  editarHandler as editarBitacoraHandler,
  equipoHandler as equipoBitacoraHandler,
  iniciarHandler as iniciarBitacoraHandler,
  miDiaHandler as miDiaBitacoraHandler,
  opcionesHandler as opcionesBitacoraHandler,
  terminarHandler as terminarBitacoraHandler,
} from "./bitacora.mjs";
import { importarHandler as importarBitacoraHandler } from "./bitacoraImportar.mjs";
import * as chat from "./chat.mjs";
import { iniciarAvisos } from "./avisos.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.join(__dirname, "..", "dist");

const app = express();

// Railway está detrás de un proxy — sin esto, el rate limiter ve la IP
// del proxy en vez de la del cliente real y limita a todo el tráfico junto.
app.set("trust proxy", 1);

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "https://fonts.googleapis.com", "'unsafe-inline'"],
        fontSrc: ["'self'", "https://fonts.gstatic.com"],
        imgSrc: ["'self'", "data:", "blob:"],
        connectSrc: ["'self'", "https://api.gct.com.co"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        frameAncestors: ["'self'"],
      },
    },
  })
);

app.use(corsMiddleware);

// Frena intentos de fuerza bruta contra login/registro: generoso para no
// estorbar a un usuario real que se equivoca de contraseña, suficiente
// para descartar un ataque automatizado.
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Demasiados intentos. Espera unos minutos y vuelve a intentar." },
});
const registroLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 6,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Demasiados registros desde esta conexión. Intenta más tarde." },
});

// Registered for POST and OPTIONS — the handler itself answers CORS
// preflight requests too (kept self-contained: it also runs, unmodified,
// as a plain Vite dev-server middleware — see devPlugin.mjs).
app.all("/api/chat", createChatHandler({ logger: console }));

// Employee auth, attendance (clock in/out with GPS) and employee
// management. These need a real database, so — unlike /api/chat — they
// only run in production, not in the local Vite dev server.
const api = express.Router();
// Las importaciones contables aceptan cuerpos grandes (va antes del límite
// general y solo con sesión válida).
api.use([...RUTA_IMPORTAR, "/obligaciones-importar"], cuerpoImportacion);
// Límite generoso (1mb) porque el registro incluye una foto de perfil en
// base64 dentro del JSON.
api.use(express.json({ limit: "1mb" }));

api.post("/auth/registro", registroLimiter, registroHandler);
api.post("/auth/login", loginLimiter, loginHandler);
api.post("/auth/logout", requireAuth, logoutHandler);
api.get("/auth/me", requireAuth, meHandler);

api.post("/attendance/entrada", requireAuth, createMarkHandler("entrada"));
api.post("/attendance/salida", requireAuth, createMarkHandler("salida"));
api.get("/attendance/today", requireAuth, getTodayHandler);
api.get("/attendance", requireGerenteOAbove, getAllHandler);

// Gestión de cuentas: exclusiva del super admin, tal como se definió.
api.get("/employees", requireSuperAdmin, listHandler);
api.post("/employees", requireSuperAdmin, createHandler);
api.patch("/employees/:id", requireSuperAdmin, updateHandler);
api.delete("/employees/:id", requireSuperAdmin, deleteHandler);
api.post("/employees/:id/impersonate", requireSuperAdmin, impersonarHandler);

// Vista liviana del equipo, para gerencia y líderes de equipo (reportes,
// sin datos sensibles de más).
api.get("/employees/equipo", requireLiderEquipoOAbove, listEquipoHandler);

// Clientes: cada quien ve los suyos (o de su equipo, o todos, según el rol)
// — el filtro vive dentro del handler porque depende de datos (el
// responsable_id de cada cliente), no solo del rol en sí.
api.get("/clientes", requireAuth, listClientesHandler);
// Crear y retirar clientes es solo de gerencia; el resto de permisos finos
// viven en cada handler.
api.post("/clientes", requireGerenteOAbove, crearClienteHandler);
api.post("/clientes/:id/retiro", requireGerenteOAbove, retirarClienteHandler);
api.post("/clientes/:id/reactivar", requireGerenteOAbove, reactivarClienteHandler);
api.patch("/clientes/:id", requireLiderEquipoOAbove, actualizarClienteHandler);
api.patch("/clientes/:id/datos", requireAuth, editarDatosClienteHandler);
api.patch("/obligaciones/:id", requireAuth, actualizarObligacionHandler);

// Obligaciones tributarias de cada cliente.
api.post("/clientes/:id/obligaciones", requireAuth, crearObligacionesHandler);
api.get("/clientes/:id/obligaciones-anuladas", requireAuth, anuladasHandler);
api.patch("/obligaciones/:id/datos", requireAuth, editarObligacionHandler);
api.post("/obligaciones/:id/anular", requireAuth, anularObligacionHandler);
api.post("/obligaciones/:id/restaurar", requireAuth, restaurarObligacionHandler);
api.get("/obligaciones/:id/historial", requireAuth, historialObligacionHandler);
api.post("/obligaciones-importar", requireGerenteOAbove, importarObligacionesHandler);

api.get("/resumen-diario", requireGerenteOAbove, resumenDiarioHandler);

// Soportes: multer procesa el multipart ANTES de llegar al handler —
// convive bien con el express.json() de arriba porque ese solo actúa
// cuando el Content-Type es application/json.
const subidaSoporte = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAXIMO_DOCUMENTO },
  // Para que los nombres con tildes y eñes lleguen bien escritos.
  defParamCharset: "utf8",
});
api.post("/obligaciones/:id/soporte", requireAuth, subidaSoporte.single("archivo"), subirSoporteHandler);
api.get("/documentos/:id/descargar", requireAuth, descargarDocumentoHandler);

// Archivo de documentos de cada cliente.
const subidaDocumento = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAXIMO_DOCUMENTO }, defParamCharset: "utf8" });
api.get("/clientes/:id/documentos", requireAuth, listarDocumentosHandler);
api.get("/clientes/:id/expediente", requireAuth, descargarExpedienteHandler);
api.post("/clientes/:id/documentos", requireAuth, subidaDocumento.single("archivo"), subirDocumentoHandler);
api.patch("/documentos/:id", requireAuth, clasificarDocumentoHandler);
api.post("/documentos/:id/archivar", requireAuth, archivarDocumentoHandler);
api.post("/documentos/:id/restaurar", requireAuth, restaurarDocumentoHandler);

// Tareas por cliente: gerencia ve y asigna todo; la líder de equipo asigna y
// ve lo de su equipo; cada quien ve las suyas. Los permisos finos viven en
// el handler (dependen de la tarea concreta, no solo del rol).
api.get("/tareas", requireAuth, listarTareasHandler);
api.post("/tareas", requireLiderEquipoOAbove, crearTareaHandler);
api.patch("/tareas/:id", requireAuth, actualizarTareaHandler);
api.get("/tareas/:id/historial", requireAuth, historialTareaHandler);
api.post("/tareas/vistas", requireAuth, marcarTareasVistasHandler);
api.post("/tareas/:id/comentarios", requireAuth, comentarTareaHandler);
api.post("/tareas/:id/archivos", requireAuth, subidaSoporte.single("archivo"), subirArchivoTareaHandler);
api.get("/tareas/:id/archivos/:archivoId", requireAuth, descargarArchivoTareaHandler);
api.post("/tareas/:id/archivos/:archivoId/quitar", requireAuth, quitarArchivoTareaHandler);

// Bitácora diaria: cada persona ve la suya; el equipo completo y el análisis
// por cliente solo los ve la gerencia (se valida dentro de cada handler).
api.get("/bitacora/opciones", requireAuth, opcionesBitacoraHandler);
api.get("/bitacora/mia", requireAuth, miDiaBitacoraHandler);
api.get("/bitacora/equipo", requireGerenteOAbove, equipoBitacoraHandler);
api.get("/bitacora/analisis", requireGerenteOAbove, analisisBitacoraHandler);
api.post("/bitacora/importar", requireGerenteOAbove, importarBitacoraHandler);
api.post("/bitacora/iniciar", requireAuth, iniciarBitacoraHandler);
api.post("/bitacora", requireAuth, crearBitacoraHandler);
api.post("/bitacora/:id/terminar", requireAuth, terminarBitacoraHandler);
api.patch("/bitacora/:id", requireAuth, editarBitacoraHandler);
api.post("/bitacora/:id/anular", requireAuth, anularBitacoraHandler);

// Chat interno: solo quien es parte de una conversación la lee (se valida en
// cada handler); una sesión abierta «como» otra persona no entra.
const enChat = [requireAuth, chat.prepararChat];
const subidaChat = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAXIMO_DOCUMENTO }, defParamCharset: "utf8" });
api.get("/chat/personas", enChat, chat.personasHandler);
api.get("/chat/resumen", enChat, chat.resumenHandler);
api.get("/chat/buscar", enChat, chat.buscarHandler);
api.post("/chat/directa", enChat, chat.abrirDirectaHandler);
api.post("/chat/grupos", enChat, chat.crearGrupoHandler);
api.post("/chat/conversaciones/:id/miembros", enChat, chat.agregarMiembrosHandler);
api.get("/chat/conversaciones/:id/mensajes", enChat, chat.mensajesHandler);
api.post("/chat/conversaciones/:id/mensajes", enChat, chat.enviarHandler);
api.post("/chat/conversaciones/:id/archivo", enChat, subidaChat.single("archivo"), chat.enviarArchivoHandler);
api.post("/chat/conversaciones/:id/leido", enChat, chat.leidoHandler);
api.post("/chat/conversaciones/:id/escribiendo", enChat, chat.escribiendoHandler);
api.post("/chat/conversaciones/:id/silenciar", enChat, chat.silenciarHandler);
api.patch("/chat/mensajes/:id", enChat, chat.editarHandler);
api.post("/chat/mensajes/:id/eliminar", enChat, chat.eliminarHandler);
api.post("/chat/mensajes/:id/reaccion", enChat, chat.reaccionarHandler);
api.get("/chat/mensajes/:id/archivo", enChat, chat.archivoHandler);

// Notas y alertas de cada cliente.
api.use("/notas", notas);

// Mi libreta: pendientes personales de la gerente.
api.use("/libreta", libreta);

// Contabilidad por cliente (plan de cuentas, comprobantes, libros, importación).
api.use("/contabilidad", contabilidad);
api.use(errorContabilidad);

app.use("/api", api);

app.use(express.static(distDir, { index: false }));

// SPA fallback: any other route (e.g. /portal, /admin) is handled client-side
// by react-router, so always serve index.html for non-API, non-file requests.
app.get(/.*/, (req, res) => {
  res.sendFile(path.join(distDir, "index.html"));
});

const port = process.env.PORT || 3000;

try {
  await migrate({ logger: console });
  console.log("[gct] base de datos lista.");
} catch (err) {
  console.error("[gct] no se pudo preparar la base de datos:", err);
}

app.listen(port, () => {
  console.log(`[gct] servidor de producción escuchando en el puerto ${port}`);
  iniciarAvisos({ logger: console });
});
