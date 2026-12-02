// Chat interno del equipo: conversación de todos, grupos y mensajes directos,
// con archivos, reacciones, respuestas, menciones y tarjetas de tareas y clientes.
//
// Privacidad: solo quien es parte de una conversación la puede leer. La gerencia
// no lee los mensajes directos de otras personas. La única excepción es la
// administración de la plataforma (super admin): al entrar «como» otra persona
// desde su perfil ve el chat de esa persona, en modo solo lectura (no escribe,
// no reacciona, no marca nada como leído y no aparece «en línea»).
//
// «Tiempo real» por consulta frecuente: cada cambio de un mensaje toma un número
// de versión creciente y el navegador pide solo lo posterior al último que vio.
import { randomBytes } from "node:crypto";
import { getPool } from "./db.mjs";
import { esGerencia, puedeVerPerfil } from "./roles.mjs";
import { leerArchivo, subirArchivo, urlDescarga } from "./storage.mjs";
import { SELECT_TAREA, puedeVer as puedeVerTarea } from "./tareas.mjs";
import { puedeAcceder as puedeAccederCliente } from "./contabilidad/acceso.mjs";
import { asegurarGeneral, conversacionDirecta, publicarMensaje, puedeContactar } from "./chatBase.mjs";

export const MAX_TEXTO = 4000;
const PAGINA = 40;
const MAX_CAMBIOS = 300;
const EN_LINEA_MS = 45_000;
const ESCRIBIENDO_MS = 6_000;
const EDITABLE_MS = 24 * 60 * 60 * 1000;
const MAX_ENVIOS_POR_MINUTO = 40;
const MAX_IMAGEN_EN_PANTALLA = 15 * 1024 * 1024;
const EXTENSIONES = new Set(["pdf", "jpg", "jpeg", "png", "webp", "gif", "xlsx", "xls", "csv", "txt", "xml", "doc", "docx", "ppt", "pptx", "zip"]);
const IMAGENES = new Set(["jpg", "jpeg", "png", "webp", "gif"]);
const TIPOS_MIME_IMAGEN = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif" };
const EMOJI_VALIDO = /^[\p{Extended_Pictographic}‍️⃣\u{1F3FB}-\u{1F3FF}\u{1F1E6}-\u{1F1FF}#*0-9]{1,16}$/u;

// Quién está conectado y quién está escribiendo: en memoria (un solo servidor).
const presencia = new Map();
const escribiendo = new Map();
const envios = new Map();
const yaEnGeneral = new Set();

const extensionDe = (nombre) => (nombre.includes(".") ? nombre.split(".").pop().toLowerCase() : "");
const enLinea = () => [...presencia].filter(([, t]) => Date.now() - t < EN_LINEA_MS).map(([id]) => id);
const puedeCrearGrupos = (e) => esGerencia(e) || e.rol === "lider_equipo";

/** Sesiones y presencia: va después de requireAuth. */
export async function prepararChat(req, res, next) {
  try {
    const db = getPool();
    const { rows } = await db.query("SELECT impersonada FROM sessions WHERE token = $1", [req.authToken]);
    if (rows[0]?.impersonada) {
      if (req.method !== "GET") {
        res.status(403).json({ error: "Estás viendo el chat de otra persona: es solo de lectura." });
        return;
      }
      req.chatSoloLectura = true;
      next();
      return;
    }
    presencia.set(req.employee.id, Date.now());
    if (!req.employee.reservada && !yaEnGeneral.has(req.employee.id)) {
      await asegurarGeneral(db, req.employee.id);
      yaEnGeneral.add(req.employee.id);
    }
    next();
  } catch (err) {
    next(err);
  }
}

async function miembroDe(db, conversacionId, empleadoId) {
  const { rows } = await db.query("SELECT * FROM chat_miembros WHERE conversacion_id = $1 AND employee_id = $2", [conversacionId, empleadoId]);
  return rows[0] ?? null;
}

async function conversacionDeLaRuta(req, res, db) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Conversación inválida." });
    return null;
  }
  const { rows } = await db.query("SELECT * FROM chat_conversaciones WHERE id = $1", [id]);
  const conversacion = rows[0];
  if (!conversacion || !(await miembroDe(db, id, req.employee.id))) {
    res.status(404).json({ error: "Conversación no encontrada." });
    return null;
  }
  return conversacion;
}

/** El equipo del chat general: los perfiles reservados no son parte de él. */
async function personasActivas(db, { conReservadas = false } = {}) {
  const { rows } = await db.query(
    `SELECT id, nombre, iniciales, rol, foto_base64, reservada FROM employees WHERE activo = true AND rol IS NOT NULL ${conReservadas ? "" : "AND reservada = false"} ORDER BY nombre ASC`
  );
  return rows;
}

/** Quién está en línea, sin delatar a los perfiles reservados ante quien no es gerencia. */
async function enLineaPara(db, yo) {
  const ids = enLinea();
  if (esGerencia(yo) || !ids.length) return ids;
  const { rows } = await db.query("SELECT id FROM employees WHERE reservada = true AND id = ANY($1)", [ids]);
  const ocultos = new Set(rows.map((r) => r.id));
  return ids.filter((id) => !ocultos.has(id) || id === yo.id);
}

function resumenTexto(m) {
  if (m.eliminado_en) return "Se eliminó este mensaje";
  if (m.tipo === "archivo") return m.texto ? `📎 ${m.texto}` : `📎 ${m.archivo_nombre ?? "Archivo"}`;
  if (m.tipo === "tarea") return `📋 ${m.texto || "Tarea compartida"}`;
  if (m.tipo === "cliente") return `🏢 ${m.texto || "Cliente compartido"}`;
  return m.texto;
}

/** Los mensajes tal como los ve el navegador, con respuestas, reacciones y tarjetas. */
async function armarMensajes(db, filas, yo) {
  if (!filas.length) return [];
  const ids = filas.map((f) => f.id);
  const { rows: reacciones } = await db.query("SELECT mensaje_id, emoji, employee_id FROM chat_reacciones WHERE mensaje_id = ANY($1) ORDER BY employee_id", [ids]);
  const porMensaje = new Map();
  for (const r of reacciones) {
    const lista = porMensaje.get(r.mensaje_id) ?? new Map();
    lista.set(r.emoji, [...(lista.get(r.emoji) ?? []), r.employee_id]);
    porMensaje.set(r.mensaje_id, lista);
  }

  const idsRespuesta = [...new Set(filas.map((f) => f.respuesta_a).filter(Boolean))];
  const respuestas = new Map();
  if (idsRespuesta.length) {
    const { rows } = await db.query(
      `SELECT m.id, m.autor_id, m.tipo, m.texto, m.archivo_nombre, m.eliminado_en, a.nombre AS autor_nombre
       FROM chat_mensajes m LEFT JOIN employees a ON a.id = m.autor_id WHERE m.id = ANY($1)`,
      [idsRespuesta]
    );
    for (const r of rows) respuestas.set(r.id, r);
  }

  const idsTarea = [...new Set(filas.filter((f) => f.tarea_id && !f.eliminado_en).map((f) => f.tarea_id))];
  const tareas = new Map();
  if (idsTarea.length) {
    const { rows } = await db.query(`${SELECT_TAREA} WHERE t.id = ANY($1)`, [idsTarea]);
    for (const t of rows) tareas.set(t.id, t);
  }
  const idsCliente = [...new Set(filas.filter((f) => f.cliente_id && !f.eliminado_en).map((f) => f.cliente_id))];
  const clientes = new Map();
  if (idsCliente.length) {
    const { rows } = await db.query("SELECT id, nombre, nit, responsable_id, revisor_id, retirado_en FROM clientes WHERE id = ANY($1)", [idsCliente]);
    for (const c of rows) clientes.set(c.id, c);
  }

  return filas.map((m) => {
    const borrado = Boolean(m.eliminado_en);
    const original = m.respuesta_a ? respuestas.get(m.respuesta_a) : null;
    const t = m.tarea_id ? tareas.get(m.tarea_id) : null;
    const c = m.cliente_id ? clientes.get(m.cliente_id) : null;
    return {
      id: m.id,
      conversacionId: m.conversacion_id,
      autorId: m.autor_id,
      autorNombre: m.autor_nombre ?? null,
      tipo: m.tipo,
      texto: borrado ? "" : m.texto,
      eliminado: borrado,
      editado: Boolean(m.editado_en) && !borrado,
      menciones: borrado ? [] : m.menciones ?? [],
      respuestaA: original
        ? { id: original.id, autorId: original.autor_id, autorNombre: original.autor_nombre ?? null, texto: resumenTexto(original).slice(0, 160) }
        : null,
      archivo:
        !borrado && m.archivo_key
          ? { nombre: m.archivo_nombre, mime: m.archivo_mime, bytes: m.archivo_bytes, esImagen: IMAGENES.has(extensionDe(m.archivo_nombre ?? "")) }
          : null,
      tarea:
        !borrado && m.tipo === "tarea"
          ? t
            ? {
                id: t.id,
                titulo: t.titulo,
                clienteNombre: t.cliente_nombre,
                estado: t.estado,
                prioridad: t.prioridad,
                fechaLimite: t.fecha_limite_txt ?? "",
                asignadoId: t.asignado_a,
                asignadoNombre: t.asignado_nombre ?? null,
                puedeAbrir: puedeVerTarea(yo, t),
              }
            : { id: null, titulo: "Esta tarea ya no está disponible", clienteNombre: "", estado: "cancelada", prioridad: "normal", fechaLimite: "", asignadoId: null, asignadoNombre: null, puedeAbrir: false }
          : null,
      cliente:
        !borrado && m.tipo === "cliente"
          ? c
            ? { id: c.id, nombre: c.nombre, nit: c.nit ?? "", puedeAbrir: puedeAccederCliente(yo, c) }
            : { id: null, nombre: "Este cliente ya no está disponible", nit: "", puedeAbrir: false }
          : null,
      reacciones: borrado ? [] : [...(porMensaje.get(m.id) ?? [])].map(([emoji, personas]) => ({ emoji, personas })),
      creadoEn: m.created_at.toISOString(),
      version: m.version,
    };
  });
}

const SELECT_MENSAJE = "SELECT m.*, a.nombre AS autor_nombre FROM chat_mensajes m LEFT JOIN employees a ON a.id = m.autor_id";

/** GET /api/chat/personas — quién hay en el equipo (con foto, para los avatares). */
export async function personasHandler(req, res) {
  const yo = req.employee;
  // Quien es reservada solo conoce a la gerencia; al resto no se le muestra una persona reservada.
  const filas = (await personasActivas(getPool(), { conReservadas: true })).filter((p) => puedeVerPerfil(yo, p) && (!yo.reservada || p.id === yo.id || esGerencia(p)));
  res.json({
    personas: filas.map((p) => ({ id: p.id, nombre: p.nombre, iniciales: p.iniciales, rol: p.rol, fotoBase64: p.foto_base64 ?? null, reservada: !puedeContactar(yo, p) })),
  });
}

/** GET /api/chat/resumen — mis conversaciones, lo no leído y quién está en línea. */
export async function resumenHandler(req, res) {
  const db = getPool();
  const yo = req.employee.id;
  const { rows: conversaciones } = await db.query(
    `SELECT c.id, c.tipo, c.nombre, c.clave_directa, c.creada_por, c.ultima_actividad, m.ultimo_leido, m.silenciada,
            (SELECT COUNT(*)::int FROM chat_mensajes x WHERE x.conversacion_id = c.id AND x.id > m.ultimo_leido AND x.autor_id IS DISTINCT FROM $1 AND x.eliminado_en IS NULL AND x.tipo <> 'sistema') AS no_leidos,
            (SELECT COUNT(*)::int FROM chat_mensajes x WHERE x.conversacion_id = c.id AND x.id > m.ultimo_leido AND x.autor_id IS DISTINCT FROM $1 AND x.eliminado_en IS NULL AND $1 = ANY(x.menciones)) AS menciones
     FROM chat_conversaciones c JOIN chat_miembros m ON m.conversacion_id = c.id AND m.employee_id = $1
     WHERE NOT (c.tipo = 'general' AND $2::boolean)
     ORDER BY c.ultima_actividad DESC`,
    [yo, req.employee.reservada === true]
  );
  const ids = conversaciones.map((c) => c.id);
  const ultimos = new Map();
  const miembros = new Map();
  if (ids.length) {
    const { rows } = await db.query(
      `SELECT DISTINCT ON (m.conversacion_id) m.id, m.conversacion_id, m.autor_id, m.tipo, m.texto, m.archivo_nombre, m.eliminado_en, m.created_at, a.nombre AS autor_nombre
       FROM chat_mensajes m LEFT JOIN employees a ON a.id = m.autor_id
       WHERE m.conversacion_id = ANY($1) ORDER BY m.conversacion_id, m.id DESC`,
      [ids]
    );
    for (const m of rows) ultimos.set(m.conversacion_id, m);
    const { rows: filas } = await db.query("SELECT conversacion_id, employee_id FROM chat_miembros WHERE conversacion_id = ANY($1)", [ids]);
    for (const f of filas) miembros.set(f.conversacion_id, [...(miembros.get(f.conversacion_id) ?? []), f.employee_id]);
  }
  const activas = (await personasActivas(db)).map((p) => p.id);
  const ahoraEscribiendo = (conversacionId) =>
    [...escribiendo].filter(([clave, t]) => clave.startsWith(`${conversacionId}:`) && Date.now() - t < ESCRIBIENDO_MS && Number(clave.split(":")[1]) !== yo).map(([clave]) => Number(clave.split(":")[1]));

  const lista = conversaciones.map((c) => {
    const u = ultimos.get(c.id);
    const integrantes = c.tipo === "general" ? activas : (miembros.get(c.id) ?? []);
    return {
      id: c.id,
      tipo: c.tipo,
      nombre: c.nombre,
      otraPersonaId: c.tipo === "directa" ? integrantes.find((x) => x !== yo) ?? yo : null,
      miembros: integrantes,
      creadaPor: c.creada_por,
      noLeidos: c.no_leidos,
      menciones: c.menciones,
      silenciada: c.silenciada,
      escribiendo: ahoraEscribiendo(c.id),
      ultimoLeido: c.ultimo_leido,
      ultimoMensaje: u
        ? { id: u.id, autorId: u.autor_id, autorNombre: u.autor_nombre ?? null, tipo: u.tipo, texto: resumenTexto(u).slice(0, 140), eliminado: Boolean(u.eliminado_en), creadoEn: u.created_at.toISOString() }
        : null,
      actividad: c.ultima_actividad.toISOString(),
    };
  });
  res.json({
    conversaciones: lista,
    noLeidos: lista.filter((c) => !c.silenciada).reduce((s, c) => s + c.noLeidos, 0),
    enLinea: await enLineaPara(db, req.employee),
    ahora: new Date().toISOString(),
  });
}

/** POST /api/chat/directa — { personaId }: abre (o crea) el chat privado con esa persona. */
export async function abrirDirectaHandler(req, res) {
  const personaId = Number(req.body?.personaId);
  if (!Number.isInteger(personaId)) {
    res.status(400).json({ error: "Elige con quién quieres hablar." });
    return;
  }
  const db = getPool();
  const { rows } = await db.query("SELECT id, rol, reservada FROM employees WHERE id = $1 AND activo = true AND rol IS NOT NULL", [personaId]);
  if (!rows[0]) {
    res.status(404).json({ error: "Esa persona no está activa en la plataforma." });
    return;
  }
  if (!puedeContactar(req.employee, rows[0])) {
    res.status(403).json({ error: "Con esta persona no se abren chats directos." });
    return;
  }
  res.json({ id: await conversacionDirecta(db, req.employee.id, personaId) });
}

/** POST /api/chat/grupos — { nombre, miembros }: gerencia y líderes de equipo. */
export async function crearGrupoHandler(req, res) {
  if (!puedeCrearGrupos(req.employee)) {
    res.status(403).json({ error: "Los grupos los crean la gerencia y las líderes de equipo." });
    return;
  }
  const nombre = typeof req.body?.nombre === "string" ? req.body.nombre.trim() : "";
  if (nombre.length < 2 || nombre.length > 60) {
    res.status(400).json({ error: "Ponle un nombre al grupo (entre 2 y 60 letras)." });
    return;
  }
  const pedidos = Array.isArray(req.body?.miembros) ? [...new Set(req.body.miembros.map(Number).filter(Number.isInteger))] : [];
  const db = getPool();
  const { rows: validos } = await db.query("SELECT id, nombre, rol, reservada FROM employees WHERE id = ANY($1) AND activo = true AND rol IS NOT NULL", [pedidos]);
  if (validos.some((p) => !puedeContactar(req.employee, p))) {
    res.status(403).json({ error: "Esa persona no se puede sumar a un grupo." });
    return;
  }
  const otros = validos.filter((p) => p.id !== req.employee.id);
  if (!otros.length) {
    res.status(400).json({ error: "Elige al menos a una persona para el grupo." });
    return;
  }
  const { rows } = await db.query("INSERT INTO chat_conversaciones (tipo, nombre, creada_por) VALUES ('grupo', $1, $2) RETURNING id", [nombre, req.employee.id]);
  const id = rows[0].id;
  for (const persona of [req.employee.id, ...otros.map((p) => p.id)]) {
    await db.query("INSERT INTO chat_miembros (conversacion_id, employee_id) VALUES ($1,$2) ON CONFLICT DO NOTHING", [id, persona]);
  }
  await publicarMensaje(db, { conversacionId: id, autorId: req.employee.id, tipo: "sistema", texto: `${req.employee.nombre} creó el grupo «${nombre}»` });
  res.status(201).json({ id });
}

/** POST /api/chat/conversaciones/:id/miembros — { ids }: suma personas a un grupo. */
export async function agregarMiembrosHandler(req, res) {
  const db = getPool();
  const conversacion = await conversacionDeLaRuta(req, res, db);
  if (!conversacion) return;
  if (conversacion.tipo !== "grupo") {
    res.status(400).json({ error: "Solo se pueden sumar personas a un grupo." });
    return;
  }
  if (!esGerencia(req.employee) && conversacion.creada_por !== req.employee.id) {
    res.status(403).json({ error: "Solo quien creó el grupo, o la gerencia, puede sumar personas." });
    return;
  }
  const pedidos = Array.isArray(req.body?.ids) ? [...new Set(req.body.ids.map(Number).filter(Number.isInteger))] : [];
  const { rows: validos } = await db.query("SELECT id, nombre, rol, reservada FROM employees WHERE id = ANY($1) AND activo = true AND rol IS NOT NULL", [pedidos]);
  if (validos.some((p) => !puedeContactar(req.employee, p))) {
    res.status(403).json({ error: "Esa persona no se puede sumar a un grupo." });
    return;
  }
  const { rows: actuales } = await db.query("SELECT employee_id FROM chat_miembros WHERE conversacion_id = $1", [conversacion.id]);
  const ya = new Set(actuales.map((a) => a.employee_id));
  const nuevos = validos.filter((p) => !ya.has(p.id));
  if (!nuevos.length) {
    res.status(400).json({ error: "Esas personas ya están en el grupo." });
    return;
  }
  const { rows: tope } = await db.query("SELECT COALESCE(MAX(id), 0)::int AS m FROM chat_mensajes WHERE conversacion_id = $1", [conversacion.id]);
  for (const p of nuevos) {
    // Quien llega no ve lo anterior como «sin leer»; sí puede leer la historia.
    await db.query("INSERT INTO chat_miembros (conversacion_id, employee_id, ultimo_leido) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [conversacion.id, p.id, tope[0].m]);
  }
  await publicarMensaje(db, {
    conversacionId: conversacion.id,
    autorId: req.employee.id,
    tipo: "sistema",
    texto: `${req.employee.nombre} sumó a ${nuevos.map((p) => p.nombre).join(", ")}`,
  });
  res.json({ ok: true });
}

/** GET /api/chat/conversaciones/:id/mensajes — ?antes=ID · ?alrededor=ID · ?desde=VERSIÓN. */
export async function mensajesHandler(req, res) {
  const db = getPool();
  const conversacion = await conversacionDeLaRuta(req, res, db);
  if (!conversacion) return;
  const num = (v) => (v !== undefined && Number.isInteger(Number(v)) ? Number(v) : null);
  const antes = num(req.query.antes);
  const alrededor = num(req.query.alrededor);
  const desde = num(req.query.desde);

  const { rows: tope } = await db.query("SELECT COALESCE(MAX(version), 0)::int AS v FROM chat_mensajes WHERE conversacion_id = $1", [conversacion.id]);
  let filas;
  let hayMas = false;
  let alFinal = true;
  if (desde !== null) {
    ({ rows: filas } = await db.query(`${SELECT_MENSAJE} WHERE m.conversacion_id = $1 AND m.version > $2 ORDER BY m.id ASC LIMIT ${MAX_CAMBIOS}`, [conversacion.id, desde]));
  } else if (alrededor !== null) {
    const { rows: previos } = await db.query(`${SELECT_MENSAJE} WHERE m.conversacion_id = $1 AND m.id <= $2 ORDER BY m.id DESC LIMIT ${PAGINA / 2 + 1}`, [conversacion.id, alrededor]);
    const { rows: siguientes } = await db.query(`${SELECT_MENSAJE} WHERE m.conversacion_id = $1 AND m.id > $2 ORDER BY m.id ASC LIMIT ${PAGINA / 2}`, [conversacion.id, alrededor]);
    filas = [...previos.reverse(), ...siguientes];
    const { rows: hay } = await db.query("SELECT 1 FROM chat_mensajes WHERE conversacion_id = $1 AND id < $2 LIMIT 1", [conversacion.id, filas[0]?.id ?? 0]);
    hayMas = hay.length > 0;
    const { rows: masNuevos } = await db.query("SELECT 1 FROM chat_mensajes WHERE conversacion_id = $1 AND id > $2 LIMIT 1", [conversacion.id, filas[filas.length - 1]?.id ?? 0]);
    alFinal = masNuevos.length === 0;
  } else {
    const params = [conversacion.id, PAGINA + 1];
    const filtro = antes !== null ? "AND m.id < $3" : "";
    if (antes !== null) params.push(antes);
    const { rows } = await db.query(`${SELECT_MENSAJE} WHERE m.conversacion_id = $1 ${filtro} ORDER BY m.id DESC LIMIT $2`, params);
    hayMas = rows.length > PAGINA;
    filas = rows.slice(0, PAGINA).reverse();
  }

  const { rows: lecturas } = await db.query("SELECT employee_id, ultimo_leido FROM chat_miembros WHERE conversacion_id = $1", [conversacion.id]);
  res.json({
    mensajes: await armarMensajes(db, filas, req.employee),
    version: tope[0].v,
    hayMas,
    alFinal,
    lecturas: lecturas.map((l) => ({ personaId: l.employee_id, hasta: l.ultimo_leido })),
    escribiendo: [...escribiendo]
      .filter(([clave, t]) => clave.startsWith(`${conversacion.id}:`) && Date.now() - t < ESCRIBIENDO_MS)
      .map(([clave]) => Number(clave.split(":")[1]))
      .filter((id) => id !== req.employee.id),
    enLinea: await enLineaPara(db, req.employee),
  });
}

function limiteDeEnvios(empleadoId) {
  const ahora = Date.now();
  const recientes = (envios.get(empleadoId) ?? []).filter((t) => ahora - t < 60_000);
  recientes.push(ahora);
  envios.set(empleadoId, recientes);
  return recientes.length > MAX_ENVIOS_POR_MINUTO;
}

/** Quiénes quedan mencionados: solo gente que está en la conversación. */
async function mencionesValidas(db, conversacion, pedidas, yo) {
  const ids = Array.isArray(pedidas) ? [...new Set(pedidas.map(Number).filter((n) => Number.isInteger(n) && n !== yo))].slice(0, 100) : [];
  if (!ids.length) return [];
  const { rows } =
    conversacion.tipo === "general"
      ? await db.query("SELECT id FROM employees WHERE id = ANY($1) AND activo = true AND rol IS NOT NULL", [ids])
      : await db.query("SELECT employee_id AS id FROM chat_miembros WHERE conversacion_id = $1 AND employee_id = ANY($2)", [conversacion.id, ids]);
  return rows.map((r) => r.id);
}

async function respuestaValida(db, conversacionId, valor) {
  const id = Number(valor);
  if (!Number.isInteger(id)) return null;
  const { rows } = await db.query("SELECT id FROM chat_mensajes WHERE id = $1 AND conversacion_id = $2", [id, conversacionId]);
  return rows[0]?.id ?? null;
}

/** POST /api/chat/conversaciones/:id/mensajes — texto, o una tarea / cliente compartidos. */
export async function enviarHandler(req, res) {
  const db = getPool();
  const conversacion = await conversacionDeLaRuta(req, res, db);
  if (!conversacion) return;
  if (limiteDeEnvios(req.employee.id)) {
    res.status(429).json({ error: "Estás escribiendo muy rápido. Espera un momento." });
    return;
  }
  const { texto: crudo, tareaId, clienteId, respuestaA, menciones } = req.body ?? {};
  const texto = typeof crudo === "string" ? crudo.trim() : "";
  if (texto.length > MAX_TEXTO) {
    res.status(400).json({ error: `El mensaje es demasiado largo (máximo ${MAX_TEXTO} caracteres).` });
    return;
  }

  let tipo = "texto";
  let tarea = null;
  let cliente = null;
  if (tareaId !== undefined && tareaId !== null) {
    const id = Number(tareaId);
    const { rows } = Number.isInteger(id) ? await db.query(`${SELECT_TAREA} WHERE t.id = $1`, [id]) : { rows: [] };
    if (!rows[0] || !puedeVerTarea(req.employee, rows[0])) {
      res.status(404).json({ error: "No encontré esa tarea entre las que puedes ver." });
      return;
    }
    tipo = "tarea";
    tarea = rows[0].id;
  } else if (clienteId !== undefined && clienteId !== null) {
    const id = Number(clienteId);
    const { rows } = Number.isInteger(id) ? await db.query("SELECT id, nombre, nit, responsable_id, revisor_id, retirado_en FROM clientes WHERE id = $1", [id]) : { rows: [] };
    if (!rows[0] || !puedeAccederCliente(req.employee, rows[0])) {
      res.status(404).json({ error: "No encontré ese cliente entre los que puedes ver." });
      return;
    }
    tipo = "cliente";
    cliente = rows[0].id;
  } else if (!texto) {
    res.status(400).json({ error: "Escribe un mensaje." });
    return;
  }

  const id = await publicarMensaje(db, {
    conversacionId: conversacion.id,
    autorId: req.employee.id,
    tipo,
    texto,
    respuestaA: respuestaA ? await respuestaValida(db, conversacion.id, respuestaA) : null,
    menciones: await mencionesValidas(db, conversacion, menciones, req.employee.id),
    tareaId: tarea,
    clienteId: cliente,
  });
  escribiendo.delete(`${conversacion.id}:${req.employee.id}`);
  const { rows } = await db.query(`${SELECT_MENSAJE} WHERE m.id = $1`, [id]);
  res.status(201).json({ mensaje: (await armarMensajes(db, rows, req.employee))[0] });
}

/** POST /api/chat/conversaciones/:id/archivo — multipart: archivo, texto, respuestaA. */
export async function enviarArchivoHandler(req, res) {
  const db = getPool();
  const conversacion = await conversacionDeLaRuta(req, res, db);
  if (!conversacion) return;
  const archivo = req.file;
  if (!archivo) {
    res.status(400).json({ error: "Falta el archivo." });
    return;
  }
  if (limiteDeEnvios(req.employee.id)) {
    res.status(429).json({ error: "Estás enviando muy rápido. Espera un momento." });
    return;
  }
  const nombre = archivo.originalname.slice(-180);
  if (!EXTENSIONES.has(extensionDe(nombre))) {
    res.status(400).json({ error: "Ese tipo de archivo no se admite. Usa PDF, imagen, Excel, Word, PowerPoint, CSV, XML, texto o ZIP." });
    return;
  }
  const texto = typeof req.body?.texto === "string" ? req.body.texto.trim().slice(0, MAX_TEXTO) : "";
  const key = `chat/${conversacion.id}/${Date.now()}-${randomBytes(4).toString("hex")}-${nombre.replace(/[^\w.-]+/g, "_")}`;
  await subirArchivo(key, archivo.buffer, archivo.mimetype);
  const id = await publicarMensaje(db, {
    conversacionId: conversacion.id,
    autorId: req.employee.id,
    tipo: "archivo",
    texto,
    respuestaA: req.body?.respuestaA ? await respuestaValida(db, conversacion.id, req.body.respuestaA) : null,
    archivo: { key, nombre, mime: archivo.mimetype, bytes: archivo.size },
  });
  const { rows } = await db.query(`${SELECT_MENSAJE} WHERE m.id = $1`, [id]);
  res.status(201).json({ mensaje: (await armarMensajes(db, rows, req.employee))[0] });
}

async function mensajeDeLaRuta(req, res, db) {
  const id = Number(req.params.id);
  const { rows } = Number.isInteger(id) ? await db.query("SELECT * FROM chat_mensajes WHERE id = $1", [id]) : { rows: [] };
  const mensaje = rows[0];
  if (!mensaje || !(await miembroDe(db, mensaje.conversacion_id, req.employee.id))) {
    res.status(404).json({ error: "Mensaje no encontrado." });
    return null;
  }
  return mensaje;
}

const devolver = async (db, id, yo) => {
  const { rows } = await db.query(`${SELECT_MENSAJE} WHERE m.id = $1`, [id]);
  return { mensaje: (await armarMensajes(db, rows, yo))[0] };
};

/** PATCH /api/chat/mensajes/:id — { texto }: solo quien lo escribió, hasta 24 horas después. */
export async function editarHandler(req, res) {
  const db = getPool();
  const m = await mensajeDeLaRuta(req, res, db);
  if (!m) return;
  if (m.autor_id !== req.employee.id || (m.tipo !== "texto" && m.tipo !== "archivo")) {
    res.status(403).json({ error: "Solo puedes editar tus propios mensajes." });
    return;
  }
  if (m.eliminado_en) {
    res.status(409).json({ error: "Ese mensaje ya se eliminó." });
    return;
  }
  if (Date.now() - m.created_at.getTime() > EDITABLE_MS) {
    res.status(409).json({ error: "Un mensaje se puede editar durante las primeras 24 horas." });
    return;
  }
  const texto = typeof req.body?.texto === "string" ? req.body.texto.trim() : "";
  if ((!texto && m.tipo === "texto") || texto.length > MAX_TEXTO) {
    res.status(400).json({ error: texto ? `El mensaje es demasiado largo (máximo ${MAX_TEXTO} caracteres).` : "El mensaje no puede quedar vacío." });
    return;
  }
  await db.query("UPDATE chat_mensajes SET texto = $2, editado_en = now(), version = nextval('chat_version_seq') WHERE id = $1", [m.id, texto]);
  res.json(await devolver(db, m.id, req.employee));
}

/** POST /api/chat/mensajes/:id/eliminar — quien lo escribió; la gerencia, en los chats de grupo. */
export async function eliminarHandler(req, res) {
  const db = getPool();
  const m = await mensajeDeLaRuta(req, res, db);
  if (!m) return;
  const { rows } = await db.query("SELECT tipo FROM chat_conversaciones WHERE id = $1", [m.conversacion_id]);
  const moderaGerencia = esGerencia(req.employee) && rows[0]?.tipo !== "directa";
  if (m.autor_id !== req.employee.id && !moderaGerencia) {
    res.status(403).json({ error: "Solo puedes eliminar tus propios mensajes." });
    return;
  }
  if (m.tipo === "sistema") {
    res.status(400).json({ error: "Los avisos del chat no se eliminan." });
    return;
  }
  if (!m.eliminado_en) {
    await db.query("UPDATE chat_mensajes SET eliminado_en = now(), eliminado_por = $2, version = nextval('chat_version_seq') WHERE id = $1", [m.id, req.employee.id]);
  }
  res.json(await devolver(db, m.id, req.employee));
}

/** POST /api/chat/mensajes/:id/reaccion — { emoji }: la pone o la quita. */
export async function reaccionarHandler(req, res) {
  const db = getPool();
  const m = await mensajeDeLaRuta(req, res, db);
  if (!m) return;
  const emoji = typeof req.body?.emoji === "string" ? req.body.emoji : "";
  if (!EMOJI_VALIDO.test(emoji)) {
    res.status(400).json({ error: "Ese emoji no es válido." });
    return;
  }
  if (m.eliminado_en || m.tipo === "sistema") {
    res.status(409).json({ error: "No se puede reaccionar a este mensaje." });
    return;
  }
  const borrada = await db.query("DELETE FROM chat_reacciones WHERE mensaje_id = $1 AND employee_id = $2 AND emoji = $3", [m.id, req.employee.id, emoji]);
  if (!borrada.rowCount) {
    await db.query("INSERT INTO chat_reacciones (mensaje_id, employee_id, emoji) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [m.id, req.employee.id, emoji]);
  }
  await db.query("UPDATE chat_mensajes SET version = nextval('chat_version_seq') WHERE id = $1", [m.id]);
  res.json(await devolver(db, m.id, req.employee));
}

/** POST /api/chat/conversaciones/:id/leido — { hasta }: marca como leído hasta ese mensaje. */
export async function leidoHandler(req, res) {
  const db = getPool();
  const conversacion = await conversacionDeLaRuta(req, res, db);
  if (!conversacion) return;
  const hasta = Number(req.body?.hasta);
  if (!Number.isInteger(hasta)) {
    res.status(400).json({ error: "Falta hasta qué mensaje." });
    return;
  }
  await db.query(
    `UPDATE chat_miembros SET ultimo_leido = GREATEST(ultimo_leido, LEAST($3::int, COALESCE((SELECT MAX(id) FROM chat_mensajes WHERE conversacion_id = $1), 0)))
     WHERE conversacion_id = $1 AND employee_id = $2`,
    [conversacion.id, req.employee.id, hasta]
  );
  res.json({ ok: true });
}

/** POST /api/chat/conversaciones/:id/escribiendo */
export async function escribiendoHandler(req, res) {
  const db = getPool();
  const conversacion = await conversacionDeLaRuta(req, res, db);
  if (!conversacion) return;
  escribiendo.set(`${conversacion.id}:${req.employee.id}`, Date.now());
  res.json({ ok: true });
}

/** POST /api/chat/conversaciones/:id/silenciar — { silenciada } */
export async function silenciarHandler(req, res) {
  const db = getPool();
  const conversacion = await conversacionDeLaRuta(req, res, db);
  if (!conversacion) return;
  const silenciada = req.body?.silenciada === true;
  await db.query("UPDATE chat_miembros SET silenciada = $3 WHERE conversacion_id = $1 AND employee_id = $2", [conversacion.id, req.employee.id, silenciada]);
  res.json({ silenciada });
}

/** GET /api/chat/mensajes/:id/archivo — ?modo=url (descarga) o ?modo=imagen (los bytes, para mostrarla). */
export async function archivoHandler(req, res) {
  const db = getPool();
  const m = await mensajeDeLaRuta(req, res, db);
  if (!m) return;
  if (!m.archivo_key || m.eliminado_en) {
    res.status(404).json({ error: "Ese archivo ya no está disponible." });
    return;
  }
  if (req.query.modo === "imagen") {
    const tipo = TIPOS_MIME_IMAGEN[extensionDe(m.archivo_nombre ?? "")];
    if (!tipo || (m.archivo_bytes ?? 0) > MAX_IMAGEN_EN_PANTALLA) {
      res.status(400).json({ error: "Esta imagen no se puede mostrar aquí; descárgala." });
      return;
    }
    const bytes = await leerArchivo(m.archivo_key);
    res.set({ "Content-Type": tipo, "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" });
    res.send(Buffer.from(bytes));
    return;
  }
  res.json({ url: await urlDescarga(m.archivo_key, m.archivo_nombre ?? "archivo") });
}

/** GET /api/chat/buscar?q= — mensajes de mis conversaciones que contienen el texto. */
export async function buscarHandler(req, res) {
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  if (q.length < 2) {
    res.json({ resultados: [] });
    return;
  }
  const patron = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const { rows } = await getPool().query(
    `SELECT m.id, m.conversacion_id, m.texto, m.archivo_nombre, m.created_at, a.nombre AS autor_nombre
     FROM chat_mensajes m
     JOIN chat_miembros mi ON mi.conversacion_id = m.conversacion_id AND mi.employee_id = $1
     LEFT JOIN employees a ON a.id = m.autor_id
     WHERE m.eliminado_en IS NULL AND m.tipo IN ('texto','archivo') AND (m.texto ILIKE $2 OR m.archivo_nombre ILIKE $2)
     ORDER BY m.id DESC LIMIT 30`,
    [req.employee.id, patron]
  );
  res.json({
    resultados: rows.map((r) => ({
      mensajeId: r.id,
      conversacionId: r.conversacion_id,
      autorNombre: r.autor_nombre ?? null,
      texto: (r.texto || r.archivo_nombre || "").slice(0, 200),
      creadoEn: r.created_at.toISOString(),
    })),
  });
}
