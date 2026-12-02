import { getPool } from "./db.mjs";
import { subirArchivo, urlDescarga } from "./storage.mjs";
import { actualizarTarjetasDeTarea, avisarTareaEnChat } from "./chatBase.mjs";

const ESTADOS = ["pendiente", "recibida", "en_progreso", "completada", "cancelada"];
// Quien solo es la persona asignada puede avanzar su tarea, pero no cancelarla.
const ESTADOS_ASIGNADO = ["pendiente", "recibida", "en_progreso", "completada"];
// Quien ejecuta la tarea debe contar qué hizo para darla por finalizada.
const MINIMO_RETROALIMENTACION = 5;
const PRIORIDADES = ["baja", "normal", "alta", "urgente"];
const MAX_ARCHIVOS = 20;
// Lo que la oficina intercambia. Sin programas ni páginas web.
const EXTENSIONES = new Set(["pdf", "jpg", "jpeg", "png", "webp", "xlsx", "xls", "csv", "txt", "xml", "doc", "docx", "ppt", "pptx", "zip"]);
const ESTADO_LABEL = { pendiente: "Pendiente", recibida: "Recibida", en_progreso: "En proceso", completada: "Finalizada", cancelada: "Cancelada" };
const PRIORIDAD_LABEL = { baja: "Baja", normal: "Normal", alta: "Alta", urgente: "Urgente" };

export const SELECT_TAREA = `
  SELECT t.*, to_char(t.fecha_limite, 'YYYY-MM-DD') AS fecha_limite_txt,
         c.nombre AS cliente_nombre,
         ea.nombre AS asignado_nombre, ea.coordinador_id AS asignado_coordinador_id,
         ec.nombre AS creado_por_nombre
  FROM tareas t
  JOIN clientes c ON c.id = t.cliente_id
  LEFT JOIN employees ea ON ea.id = t.asignado_a
  LEFT JOIN employees ec ON ec.id = t.creado_por`;

const esGerenteOMas = (employee) => employee.rol === "gerente" || employee.rol === "super_admin";

// Gerente/super admin: gestiona todo. Líder de equipo: lo que ella creó, lo
// que tiene asignado ella, o lo asignado a alguien que ella coordina.
function puedeGestionar(employee, row) {
  if (esGerenteOMas(employee)) return true;
  if (employee.rol === "lider_equipo") {
    return row.creado_por === employee.id || row.asignado_a === employee.id || row.asignado_coordinador_id === employee.id;
  }
  return false;
}

export function puedeVer(employee, row) {
  return puedeGestionar(employee, row) || row.asignado_a === employee.id;
}

function publicTarea(row, employee, archivos = [], comentarios = []) {
  const gestiona = puedeGestionar(employee, row);
  return {
    archivos: archivos.map((a) => ({
      id: String(a.id),
      nombreArchivo: a.nombre_archivo,
      tamanoBytes: a.tamano_bytes,
      subidoPorNombre: a.subido_por_nombre ?? null,
      subidoEn: a.subido_en.toISOString(),
      puedeQuitar: gestiona || a.subido_por === employee.id,
    })),
    id: String(row.id),
    clienteId: String(row.cliente_id),
    clienteNombre: row.cliente_nombre,
    titulo: row.titulo,
    descripcion: row.descripcion ?? "",
    asignadoA: row.asignado_a !== null ? String(row.asignado_a) : null,
    asignadoNombre: row.asignado_nombre ?? null,
    creadoPor: row.creado_por !== null ? String(row.creado_por) : null,
    creadoPorNombre: row.creado_por_nombre ?? null,
    prioridad: row.prioridad,
    fechaLimite: row.fecha_limite_txt ?? "",
    estado: row.estado,
    notaCierre: row.nota_cierre ?? "",
    vistaEn: row.vista_en ? row.vista_en.toISOString() : null,
    recibidaEn: row.recibida_en ? row.recibida_en.toISOString() : null,
    iniciadaEn: row.iniciada_en ? row.iniciada_en.toISOString() : null,
    comentarios: comentarios.map((c) => ({
      id: String(c.id),
      texto: c.detalle ?? "",
      autor: c.autor ?? null,
      creadoEn: c.creado_en.toISOString(),
    })),
    completadaEn: row.completada_en ? row.completada_en.toISOString() : null,
    creadaEn: row.created_at.toISOString(),
    actualizadaEn: row.updated_at.toISOString(),
    puedeGestionar: gestiona,
  };
}

/** Archivos de varias tareas, agrupados por tarea. */
async function archivosDe(db, ids) {
  const grupos = new Map();
  if (!ids.length) return grupos;
  const { rows } = await db.query(
    `SELECT d.id, d.tarea_id, d.nombre_archivo, d.tamano_bytes, d.subido_por, d.subido_en, e.nombre AS subido_por_nombre
     FROM documentos d LEFT JOIN employees e ON e.id = d.subido_por
     WHERE d.tarea_id = ANY($1::int[]) AND d.archivado_en IS NULL ORDER BY d.subido_en, d.id`,
    [ids]
  );
  for (const r of rows) {
    if (!grupos.has(r.tarea_id)) grupos.set(r.tarea_id, []);
    grupos.get(r.tarea_id).push(r);
  }
  return grupos;
}

async function comentariosDe(db, ids) {
  const grupos = new Map();
  if (!ids.length) return grupos;
  const { rows } = await db.query(
    `SELECT ev.id, ev.tarea_id, ev.detalle, ev.creado_en, e.nombre AS autor
     FROM tarea_eventos ev LEFT JOIN employees e ON e.id = ev.employee_id
     WHERE ev.accion = 'comentario' AND ev.tarea_id = ANY($1::int[]) ORDER BY ev.creado_en, ev.id`,
    [ids]
  );
  for (const r of rows) {
    if (!grupos.has(r.tarea_id)) grupos.set(r.tarea_id, []);
    grupos.get(r.tarea_id).push(r);
  }
  return grupos;
}

async function tareaCompleta(db, id, employee) {
  const archivos = await archivosDe(db, [id]);
  const comentarios = await comentariosDe(db, [id]);
  return publicTarea(await tareaPorId(db, id), employee, archivos.get(id), comentarios.get(id));
}

function fechaValida(texto) {
  if (typeof texto !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(texto)) return false;
  const d = new Date(`${texto}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === texto;
}

async function tareaPorId(db, id) {
  const { rows } = await db.query(`${SELECT_TAREA} WHERE t.id = $1`, [id]);
  return rows[0] ?? null;
}

async function registrarEvento(db, tareaId, employeeId, accion, detalle) {
  await db.query("INSERT INTO tarea_eventos (tarea_id, employee_id, accion, detalle) VALUES ($1,$2,$3,$4)", [
    tareaId,
    employeeId,
    accion,
    detalle ?? null,
  ]);
}

// Una persona a la que se le puede asignar trabajo: cuenta activa y con rol.
// Una líder de equipo solo puede asignarse a sí misma o a quien coordina.
async function validarAsignado(db, employee, asignadoId) {
  const { rows } = await db.query("SELECT id, nombre, rol, activo, coordinador_id FROM employees WHERE id = $1", [asignadoId]);
  const destino = rows[0];
  if (!destino || !destino.activo || !destino.rol) return { error: 400, mensaje: "Esa persona no está activa en la plataforma." };
  if (destino.rol === "super_admin") return { error: 400, mensaje: "La cuenta de administración de la plataforma no recibe tareas." };
  if (employee.rol === "lider_equipo" && destino.id !== employee.id && destino.coordinador_id !== employee.id) {
    return { error: 403, mensaje: "Solo puedes asignar tareas a personas de tu propio equipo." };
  }
  return { destino };
}

/** GET /api/tareas — gerente/super admin: todas. Líder de equipo: las suyas,
 * las que creó y las de su equipo. Contador/auxiliar: solo las asignadas a ellos. */
export async function listarHandler(req, res) {
  const db = getPool();
  const { rol, id } = req.employee;
  let where = "";
  const params = [];
  if (rol === "lider_equipo") {
    where = "WHERE (t.asignado_a = $1 OR t.creado_por = $1 OR ea.coordinador_id = $1)";
    params.push(id);
  } else if (!esGerenteOMas(req.employee)) {
    where = "WHERE t.asignado_a = $1";
    params.push(id);
  }

  const { rows } = await db.query(
    `${SELECT_TAREA} ${where}
     ORDER BY (t.estado IN ('completada','cancelada')) ASC, t.fecha_limite ASC NULLS LAST, t.id DESC
     LIMIT 2000`,
    params
  );
  const ids = rows.map((r) => r.id);
  const archivos = await archivosDe(db, ids);
  const comentarios = await comentariosDe(db, ids);
  res.json({ tareas: rows.map((r) => publicTarea(r, req.employee, archivos.get(r.id), comentarios.get(r.id))) });
}

/** POST /api/tareas — gerente/super admin/líder de equipo. */
export async function crearHandler(req, res) {
  const { clienteId, titulo, descripcion, asignadoA, prioridad, fechaLimite } = req.body ?? {};

  if (!Number.isInteger(Number(clienteId))) {
    res.status(400).json({ error: "Elige el cliente para el que es la tarea." });
    return;
  }
  if (typeof titulo !== "string" || titulo.trim().length < 3 || titulo.trim().length > 200) {
    res.status(400).json({ error: "Escribe un título para la tarea (entre 3 y 200 caracteres)." });
    return;
  }
  if (descripcion !== undefined && descripcion !== null && (typeof descripcion !== "string" || descripcion.length > 2000)) {
    res.status(400).json({ error: "La descripción es demasiado larga (máximo 2000 caracteres)." });
    return;
  }
  if (!Number.isInteger(Number(asignadoA))) {
    res.status(400).json({ error: "Elige a quién se le asigna la tarea." });
    return;
  }
  const prioridadFinal = prioridad ?? "normal";
  if (!PRIORIDADES.includes(prioridadFinal)) {
    res.status(400).json({ error: "Prioridad inválida." });
    return;
  }
  if (fechaLimite && !fechaValida(fechaLimite)) {
    res.status(400).json({ error: "La fecha límite no es válida." });
    return;
  }

  const db = getPool();
  const { rows: clientes } = await db.query("SELECT id FROM clientes WHERE id = $1 AND retirado_en IS NULL", [Number(clienteId)]);
  if (!clientes[0]) {
    res.status(404).json({ error: "Cliente no encontrado." });
    return;
  }
  const { error, mensaje, destino } = await validarAsignado(db, req.employee, Number(asignadoA));
  if (error) {
    res.status(error).json({ error: mensaje });
    return;
  }

  const { rows } = await db.query(
    `INSERT INTO tareas (cliente_id, titulo, descripcion, asignado_a, creado_por, prioridad, fecha_limite, vista_en)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
    [
      Number(clienteId), titulo.trim(), descripcion?.trim() || null, destino.id, req.employee.id, prioridadFinal, fechaLimite || null,
      destino.id === req.employee.id ? new Date() : null,
    ]
  );
  await registrarEvento(db, rows[0].id, req.employee.id, "creada", `Asignada a ${destino.nombre} · prioridad ${PRIORIDAD_LABEL[prioridadFinal].toLowerCase()}`);
  await avisarTareaEnChat(db, { tareaId: rows[0].id, deId: req.employee.id, paraId: destino.id, texto: "Te asigné esta tarea." });

  res.status(201).json({ tarea: await tareaCompleta(db, rows[0].id, req.employee) });
}

/** PATCH /api/tareas/:id — quien gestiona la tarea puede cambiar todo; la
 * persona asignada solo puede avanzar el estado y dejar una nota de cierre. */
export async function actualizarHandler(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "ID inválido." });
    return;
  }

  const db = getPool();
  const tarea = await tareaPorId(db, id);
  if (!tarea || !puedeVer(req.employee, tarea)) {
    res.status(404).json({ error: "Tarea no encontrada." });
    return;
  }

  const gestiona = puedeGestionar(req.employee, tarea);
  const { titulo, descripcion, asignadoA, prioridad, fechaLimite, estado, notaCierre } = req.body ?? {};

  const soloGestion = [titulo, descripcion, asignadoA, prioridad, fechaLimite].some((v) => v !== undefined);
  if (soloGestion && !gestiona) {
    res.status(403).json({ error: "Solo quien asigna la tarea puede cambiar eso." });
    return;
  }

  const sets = [];
  const params = [];
  const set = (columna, valor) => {
    params.push(valor);
    sets.push(`${columna} = $${params.length}`);
  };
  const eventos = [];

  if (estado !== undefined) {
    if (!ESTADOS.includes(estado) || (!gestiona && !ESTADOS_ASIGNADO.includes(estado))) {
      res.status(400).json({ error: "Estado inválido." });
      return;
    }
    if (estado !== tarea.estado) {
      const esAsignada = req.employee.id === tarea.asignado_a;
      if (estado === "completada" && esAsignada && String(notaCierre ?? "").trim().length < MINIMO_RETROALIMENTACION) {
        res.status(400).json({ error: "Para finalizar la tarea escribe la retroalimentación: qué hiciste y cómo quedó." });
        return;
      }
      set("estado", estado);
      set("completada_en", estado === "completada" ? new Date() : null);
      const ahora = new Date();
      if (estado === "pendiente") {
        set("recibida_en", null);
        set("iniciada_en", null);
      } else if (estado !== "cancelada") {
        // Solo la propia persona confirma que la recibió.
        if (esAsignada && !tarea.recibida_en) set("recibida_en", ahora);
        if (esAsignada && !tarea.vista_en) set("vista_en", ahora);
        if (estado === "en_progreso" && !tarea.iniciada_en) set("iniciada_en", ahora);
      }
      eventos.push(["estado", `${ESTADO_LABEL[tarea.estado]} → ${ESTADO_LABEL[estado]}`]);
    }
  }
  if (notaCierre !== undefined) {
    if (typeof notaCierre !== "string" || notaCierre.length > 1000) {
      res.status(400).json({ error: "La nota es demasiado larga (máximo 1000 caracteres)." });
      return;
    }
    if (notaCierre.trim() !== (tarea.nota_cierre ?? "")) {
      set("nota_cierre", notaCierre.trim() || null);
      if (notaCierre.trim()) eventos.push(["nota", notaCierre.trim()]);
    }
  }

  if (titulo !== undefined) {
    if (typeof titulo !== "string" || titulo.trim().length < 3 || titulo.trim().length > 200) {
      res.status(400).json({ error: "Escribe un título para la tarea (entre 3 y 200 caracteres)." });
      return;
    }
    if (titulo.trim() !== tarea.titulo) {
      set("titulo", titulo.trim());
      eventos.push(["editada", "Cambió el título"]);
    }
  }
  if (descripcion !== undefined) {
    if (descripcion !== null && (typeof descripcion !== "string" || descripcion.length > 2000)) {
      res.status(400).json({ error: "La descripción es demasiado larga (máximo 2000 caracteres)." });
      return;
    }
    if ((descripcion?.trim() || "") !== (tarea.descripcion ?? "")) {
      set("descripcion", descripcion?.trim() || null);
      eventos.push(["editada", "Cambió la descripción"]);
    }
  }
  if (prioridad !== undefined) {
    if (!PRIORIDADES.includes(prioridad)) {
      res.status(400).json({ error: "Prioridad inválida." });
      return;
    }
    if (prioridad !== tarea.prioridad) {
      set("prioridad", prioridad);
      eventos.push(["prioridad", `${PRIORIDAD_LABEL[tarea.prioridad]} → ${PRIORIDAD_LABEL[prioridad]}`]);
    }
  }
  if (fechaLimite !== undefined) {
    if (fechaLimite !== null && fechaLimite !== "" && !fechaValida(fechaLimite)) {
      res.status(400).json({ error: "La fecha límite no es válida." });
      return;
    }
    const nueva = fechaLimite || null;
    if (nueva !== (tarea.fecha_limite_txt ?? null)) {
      set("fecha_limite", nueva);
      eventos.push(["fecha", `${tarea.fecha_limite_txt ?? "sin fecha"} → ${nueva ?? "sin fecha"}`]);
    }
  }
  if (asignadoA !== undefined) {
    if (!Number.isInteger(Number(asignadoA))) {
      res.status(400).json({ error: "Elige a quién se le asigna la tarea." });
      return;
    }
    if (Number(asignadoA) !== tarea.asignado_a) {
      const { error, mensaje, destino } = await validarAsignado(db, req.employee, Number(asignadoA));
      if (error) {
        res.status(error).json({ error: mensaje });
        return;
      }
      set("asignado_a", destino.id);
      // Para quien la recibe ahora es una tarea nueva: empieza el recorrido otra vez.
      if (!sets.some((s) => s.startsWith("vista_en"))) set("vista_en", destino.id === req.employee.id ? new Date() : null);
      if (estado === undefined) {
        set("recibida_en", null);
        set("iniciada_en", null);
        if (tarea.estado === "recibida" || tarea.estado === "en_progreso") set("estado", "pendiente");
      }
      eventos.push(["reasignada", `${tarea.asignado_nombre ?? "Sin asignar"} → ${destino.nombre}`]);
    }
  }

  if (sets.length > 0) {
    params.push(id);
    await db.query(`UPDATE tareas SET ${sets.join(", ")}, updated_at = now() WHERE id = $${params.length}`, params);
    for (const [accion, detalle] of eventos) await registrarEvento(db, id, req.employee.id, accion, detalle);
    await actualizarTarjetasDeTarea(db, id);
    // En el chat de las dos personas queda a la vista lo que cambió de dueña o terminó.
    if (eventos.some(([accion]) => accion === "reasignada")) {
      const { rows: nueva } = await db.query("SELECT asignado_a FROM tareas WHERE id = $1", [id]);
      await avisarTareaEnChat(db, { tareaId: id, deId: req.employee.id, paraId: nueva[0]?.asignado_a, texto: "Te asigné esta tarea." });
    }
    if (estado === "completada" && estado !== tarea.estado && tarea.asignado_a === req.employee.id && tarea.creado_por) {
      await avisarTareaEnChat(db, { tareaId: id, deId: req.employee.id, paraId: tarea.creado_por, texto: "Finalicé esta tarea." });
    }
  }

  res.json({ tarea: await tareaCompleta(db, id, req.employee) });
}

/** POST /api/tareas/:id/comentarios — avances, preguntas y respuestas sobre la tarea. */
export async function comentarHandler(req, res) {
  const db = getPool();
  const tarea = await tareaVisible(req, res, db);
  if (!tarea) return;
  const texto = typeof req.body?.texto === "string" ? req.body.texto.trim() : "";
  if (texto.length < 2 || texto.length > 1000) {
    res.status(400).json({ error: "Escribe un comentario (entre 2 y 1000 caracteres)." });
    return;
  }
  await registrarEvento(db, tarea.id, req.employee.id, "comentario", texto);
  await db.query("UPDATE tareas SET updated_at = now() WHERE id = $1", [tarea.id]);
  res.status(201).json({ tarea: await tareaCompleta(db, tarea.id, req.employee) });
}

/** POST /api/tareas/vistas — la persona asignada confirma que vio sus tareas nuevas. */
export async function marcarVistasHandler(req, res) {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number).filter(Number.isInteger).slice(0, 200) : [];
  if (!ids.length) {
    res.status(400).json({ error: "No se indicó ninguna tarea." });
    return;
  }
  const db = getPool();
  const { rows } = await db.query(
    `UPDATE tareas SET vista_en = now() WHERE id = ANY($1::int[]) AND asignado_a = $2 AND vista_en IS NULL
     RETURNING id, vista_en`,
    [ids, req.employee.id]
  );
  for (const r of rows) await registrarEvento(db, r.id, req.employee.id, "vista", null);
  res.json({ vistas: rows.map((r) => ({ id: String(r.id), vistaEn: r.vista_en.toISOString() })) });
}

/** La tarea pedida, solo si esta cuenta puede verla. */
async function tareaVisible(req, res, db) {
  const id = Number(req.params.id);
  const tarea = Number.isInteger(id) ? await tareaPorId(db, id) : null;
  if (!tarea || !puedeVer(req.employee, tarea)) {
    res.status(404).json({ error: "Tarea no encontrada." });
    return null;
  }
  return tarea;
}

async function archivoDeTarea(db, tareaId, archivoId) {
  const { rows } = await db.query("SELECT * FROM documentos WHERE id = $1 AND tarea_id = $2 AND archivado_en IS NULL", [Number(archivoId) || 0, tareaId]);
  return rows[0] ?? null;
}

/** POST /api/tareas/:id/archivos — adjunta quien asigna o quien ejecuta la tarea. */
export async function subirArchivoHandler(req, res) {
  const db = getPool();
  const tarea = await tareaVisible(req, res, db);
  if (!tarea) return;
  if (tarea.estado === "cancelada") {
    res.status(409).json({ error: "La tarea está cancelada: no se le pueden adjuntar archivos." });
    return;
  }
  const archivo = req.file;
  if (!archivo) {
    res.status(400).json({ error: "Falta el archivo." });
    return;
  }
  const nombre = archivo.originalname.slice(-180);
  const extension = nombre.includes(".") ? nombre.split(".").pop().toLowerCase() : "";
  if (!EXTENSIONES.has(extension)) {
    res.status(400).json({ error: "Ese tipo de archivo no se admite. Usa PDF, imagen, Excel, Word, PowerPoint, CSV, XML, texto o ZIP." });
    return;
  }
  const { rows: cuantos } = await db.query("SELECT COUNT(*)::int AS n FROM documentos WHERE tarea_id = $1 AND archivado_en IS NULL", [tarea.id]);
  if (cuantos[0].n >= MAX_ARCHIVOS) {
    res.status(409).json({ error: `Una tarea admite hasta ${MAX_ARCHIVOS} archivos.` });
    return;
  }
  const key = `tareas/${tarea.id}/${Date.now()}-${nombre.replace(/[^\w.-]+/g, "_")}`;
  await subirArchivo(key, archivo.buffer, archivo.mimetype);
  await db.query(
    `INSERT INTO documentos (cliente_id, tarea_id, nombre_archivo, storage_key, tipo_mime, tamano_bytes, subido_por)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [tarea.cliente_id, tarea.id, nombre, key, archivo.mimetype, archivo.size, req.employee.id]
  );
  await registrarEvento(db, tarea.id, req.employee.id, "archivo", nombre);
  await db.query("UPDATE tareas SET updated_at = now() WHERE id = $1", [tarea.id]);
  res.status(201).json({ tarea: await tareaCompleta(db, tarea.id, req.employee) });
}

/** GET /api/tareas/:id/archivos/:archivoId — URL temporal de descarga. */
export async function descargarArchivoHandler(req, res) {
  const db = getPool();
  const tarea = await tareaVisible(req, res, db);
  if (!tarea) return;
  const doc = await archivoDeTarea(db, tarea.id, req.params.archivoId);
  if (!doc) {
    res.status(404).json({ error: "Archivo no encontrado." });
    return;
  }
  res.json({ url: await urlDescarga(doc.storage_key, doc.nombre_archivo) });
}

/** POST /api/tareas/:id/archivos/:archivoId/quitar — quien lo subió o quien gestiona la tarea. */
export async function quitarArchivoHandler(req, res) {
  const db = getPool();
  const tarea = await tareaVisible(req, res, db);
  if (!tarea) return;
  const doc = await archivoDeTarea(db, tarea.id, req.params.archivoId);
  if (!doc) {
    res.status(404).json({ error: "Archivo no encontrado." });
    return;
  }
  if (!puedeGestionar(req.employee, tarea) && doc.subido_por !== req.employee.id) {
    res.status(403).json({ error: "Solo puede quitarlo quien lo subió o quien asignó la tarea." });
    return;
  }
  // Sale de la tarea, pero se conserva entre los documentos archivados del cliente.
  await db.query("UPDATE documentos SET archivado_en = now(), archivado_por = $2 WHERE id = $1", [doc.id, req.employee.id]);
  await registrarEvento(db, tarea.id, req.employee.id, "archivo_quitado", doc.nombre_archivo);
  await db.query("UPDATE tareas SET updated_at = now() WHERE id = $1", [tarea.id]);
  res.json({ tarea: await tareaCompleta(db, tarea.id, req.employee) });
}

/** GET /api/tareas/:id/historial — la línea de tiempo de la tarea. */
export async function historialHandler(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "ID inválido." });
    return;
  }

  const db = getPool();
  const tarea = await tareaPorId(db, id);
  if (!tarea || !puedeVer(req.employee, tarea)) {
    res.status(404).json({ error: "Tarea no encontrada." });
    return;
  }

  const { rows } = await db.query(
    `SELECT ev.id, ev.accion, ev.detalle, ev.creado_en, e.nombre AS empleado_nombre
     FROM tarea_eventos ev LEFT JOIN employees e ON e.id = ev.employee_id
     WHERE ev.tarea_id = $1 ORDER BY ev.creado_en ASC, ev.id ASC`,
    [id]
  );
  res.json({
    eventos: rows.map((r) => ({
      id: String(r.id),
      accion: r.accion,
      detalle: r.detalle ?? "",
      empleadoNombre: r.empleado_nombre ?? null,
      creadoEn: r.creado_en.toISOString(),
    })),
  });
}
