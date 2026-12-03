// Mi libreta: los pendientes personales de la gerente. Listas con título y fecha,
// y casillas para ir chuleando lo cumplido. No tiene que ver con un cliente (puede
// enlazar uno si aplica). Solo la dueña las ve: ni el equipo ni la líder.
import express from "express";
import { requireGerente } from "./auth.mjs";
import { getPool } from "./db.mjs";
import { fechaValida, hoyBogota } from "./fechas.mjs";

const MAX_LISTAS = 500;
const MAX_ITEMS_POR_LISTA = 300;
const MAX_TEXTO = 500;
const MAX_TITULO = 120;
const MAX_LINEAS_A_LA_VEZ = 100;

class ErrorLibreta extends Error {
  constructor(status, mensaje) {
    super(mensaje);
    this.status = status;
  }
}

const idDe = (valor) => {
  const n = Number(valor);
  if (!Number.isInteger(n) || n <= 0) throw new ErrorLibreta(400, "ID inválido.");
  return n;
};

/** Una lista con sus líneas, tal como la ve el navegador. */
async function listaCompleta(db, listaId) {
  const { rows: listas } = await db.query(
    "SELECT id, titulo, to_char(fecha, 'YYYY-MM-DD') AS fecha, archivada FROM libreta_listas WHERE id = $1",
    [listaId]
  );
  if (!listas[0]) return null;
  const { rows: items } = await db.query(
    `SELECT i.id, i.parent_id, i.texto, i.hecho, i.hecho_en, to_char(i.fecha_limite, 'YYYY-MM-DD') AS fecha_limite,
            i.cliente_id, c.nombre AS cliente_nombre, i.tarea_id
     FROM libreta_items i LEFT JOIN clientes c ON c.id = i.cliente_id
     WHERE i.lista_id = $1
     ORDER BY (i.parent_id IS NOT NULL), i.orden, i.id`,
    [listaId]
  );
  const l = listas[0];
  return {
    id: l.id,
    titulo: l.titulo,
    fecha: l.fecha,
    archivada: l.archivada,
    items: items.map((i) => ({
      id: i.id,
      parentId: i.parent_id,
      texto: i.texto,
      hecho: i.hecho,
      hechoEn: i.hecho_en ? i.hecho_en.toISOString() : null,
      fechaLimite: i.fecha_limite,
      clienteId: i.cliente_id !== null ? String(i.cliente_id) : null,
      clienteNombre: i.cliente_nombre ?? null,
      tareaId: i.tarea_id !== null ? String(i.tarea_id) : null,
    })),
  };
}

/** La lista tiene que ser de quien pregunta: si no, para ella no existe. */
async function listaPropia(db, listaId, empleadoId) {
  const { rows } = await db.query("SELECT id FROM libreta_listas WHERE id = $1 AND employee_id = $2", [listaId, empleadoId]);
  if (!rows[0]) throw new ErrorLibreta(404, "Lista no encontrada.");
}

async function itemPropio(db, itemId, empleadoId) {
  const { rows } = await db.query(
    `SELECT i.*, l.employee_id FROM libreta_items i JOIN libreta_listas l ON l.id = i.lista_id WHERE i.id = $1 AND l.employee_id = $2`,
    [itemId, empleadoId]
  );
  if (!rows[0]) throw new ErrorLibreta(404, "Pendiente no encontrado.");
  return rows[0];
}

const limpiarTexto = (valor) => String(valor ?? "").replace(/\s+/g, " ").trim();

/** Cada línea pegada es un pendiente; se quitan viñetas y casillas de lo copiado. */
function lineasDe(cuerpo) {
  const crudas = Array.isArray(cuerpo?.textos) ? cuerpo.textos : String(cuerpo?.texto ?? "").split(/\r?\n/);
  return crudas
    .map((t) => limpiarTexto(String(t).replace(/^\s*(?:[-*•·]|\[[ xX]?\]|☐|☑|□)\s*/, "")))
    .filter(Boolean)
    .slice(0, MAX_LINEAS_A_LA_VEZ);
}

function leerFecha(valor, nombre = "La fecha") {
  if (valor === null || valor === undefined || valor === "") return null;
  if (typeof valor !== "string" || !fechaValida(valor) || valor < "1900-01-01") throw new ErrorLibreta(400, `${nombre} no es válida.`);
  return valor;
}

async function leerCliente(db, valor) {
  if (valor === null || valor === "" || valor === undefined) return null;
  const id = idDe(valor);
  const { rows } = await db.query("SELECT id FROM clientes WHERE id = $1", [id]);
  if (!rows[0]) throw new ErrorLibreta(400, "Ese cliente no existe.");
  return id;
}

async function siguienteOrden(db, listaId, parentId) {
  const { rows } = await db.query(
    "SELECT COALESCE(MAX(orden), 0)::int + 1 AS n FROM libreta_items WHERE lista_id = $1 AND parent_id IS NOT DISTINCT FROM $2",
    [listaId, parentId]
  );
  return rows[0].n;
}

const tocar = (db, listaId) => db.query("UPDATE libreta_listas SET actualizada_en = now() WHERE id = $1", [listaId]);

export const libreta = express.Router();
libreta.use(requireGerente);

const conManejo = (fn) => async (req, res) => {
  try {
    await fn(req, res, getPool(), req.employee.id);
  } catch (err) {
    if (err instanceof ErrorLibreta) res.status(err.status).json({ error: err.message });
    else {
      console.error("[libreta]", err);
      res.status(500).json({ error: "No se pudo completar. Intenta de nuevo." });
    }
  }
};

/** GET /api/libreta — todas mis listas, las más recientes primero. */
libreta.get("/", conManejo(async (req, res, db, yo) => {
  const { rows } = await db.query("SELECT id FROM libreta_listas WHERE employee_id = $1 ORDER BY fecha DESC, id DESC", [yo]);
  const listas = [];
  for (const { id } of rows) listas.push(await listaCompleta(db, id));
  res.json({ listas, hoy: hoyBogota() });
}));

/** POST /api/libreta/listas — { titulo?, fecha?, texto|textos?, clienteId? } (el cliente se aplica a las líneas pegadas) */
libreta.post("/listas", conManejo(async (req, res, db, yo) => {
  const titulo = limpiarTexto(req.body?.titulo).slice(0, MAX_TITULO) || "Pendientes";
  const fecha = leerFecha(req.body?.fecha) ?? hoyBogota();
  const clienteId = await leerCliente(db, req.body?.clienteId);
  const { rows: cuenta } = await db.query("SELECT COUNT(*)::int AS n FROM libreta_listas WHERE employee_id = $1", [yo]);
  if (cuenta[0].n >= MAX_LISTAS) throw new ErrorLibreta(400, "Tienes demasiadas listas: archiva o elimina algunas.");
  const { rows } = await db.query("INSERT INTO libreta_listas (employee_id, titulo, fecha) VALUES ($1,$2,$3) RETURNING id", [yo, titulo, fecha]);
  const id = rows[0].id;
  let orden = 1;
  for (const texto of lineasDe(req.body)) await db.query("INSERT INTO libreta_items (lista_id, texto, orden, cliente_id) VALUES ($1,$2,$3,$4)", [id, texto.slice(0, MAX_TEXTO), orden++, clienteId]);
  res.status(201).json({ lista: await listaCompleta(db, id) });
}));

/** PATCH /api/libreta/listas/:id — { titulo?, fecha?, archivada? } */
libreta.patch("/listas/:id", conManejo(async (req, res, db, yo) => {
  const id = idDe(req.params.id);
  await listaPropia(db, id, yo);
  const { titulo, fecha, archivada } = req.body ?? {};
  if (titulo !== undefined) {
    const t = limpiarTexto(titulo).slice(0, MAX_TITULO);
    if (!t) throw new ErrorLibreta(400, "Ponle un título a la lista.");
    await db.query("UPDATE libreta_listas SET titulo = $1 WHERE id = $2", [t, id]);
  }
  if (fecha !== undefined) {
    const f = leerFecha(fecha);
    if (!f) throw new ErrorLibreta(400, "La lista lleva una fecha.");
    await db.query("UPDATE libreta_listas SET fecha = $1 WHERE id = $2", [f, id]);
  }
  if (typeof archivada === "boolean") await db.query("UPDATE libreta_listas SET archivada = $1 WHERE id = $2", [archivada, id]);
  await tocar(db, id);
  res.json({ lista: await listaCompleta(db, id) });
}));

/** DELETE /api/libreta/listas/:id */
libreta.delete("/listas/:id", conManejo(async (req, res, db, yo) => {
  const id = idDe(req.params.id);
  await listaPropia(db, id, yo);
  await db.query("DELETE FROM libreta_listas WHERE id = $1", [id]);
  res.json({ ok: true });
}));

/** POST /api/libreta/listas/:id/items — { texto | textos, parentId?, fechaLimite?, clienteId? } */
libreta.post("/listas/:id/items", conManejo(async (req, res, db, yo) => {
  const id = idDe(req.params.id);
  await listaPropia(db, id, yo);
  const textos = lineasDe(req.body);
  if (!textos.length) throw new ErrorLibreta(400, "Escribe el pendiente.");
  const { rows: cuenta } = await db.query("SELECT COUNT(*)::int AS n FROM libreta_items WHERE lista_id = $1", [id]);
  if (cuenta[0].n + textos.length > MAX_ITEMS_POR_LISTA) throw new ErrorLibreta(400, "Esa lista ya es muy larga: empieza otra.");
  let parentId = null;
  if (req.body?.parentId !== undefined && req.body.parentId !== null) {
    parentId = idDe(req.body.parentId);
    const { rows } = await db.query("SELECT parent_id FROM libreta_items WHERE id = $1 AND lista_id = $2", [parentId, id]);
    if (!rows[0]) throw new ErrorLibreta(404, "Pendiente no encontrado.");
    if (rows[0].parent_id !== null) throw new ErrorLibreta(400, "Una sublínea no lleva otra dentro.");
  }
  const fechaLimite = leerFecha(req.body?.fechaLimite, "La fecha límite");
  const clienteId = await leerCliente(db, req.body?.clienteId);
  let orden = await siguienteOrden(db, id, parentId);
  for (const texto of textos) {
    await db.query("INSERT INTO libreta_items (lista_id, parent_id, texto, orden, fecha_limite, cliente_id) VALUES ($1,$2,$3,$4,$5,$6)", [id, parentId, texto.slice(0, MAX_TEXTO), orden++, fechaLimite, clienteId]);
  }
  if (parentId !== null) await db.query("UPDATE libreta_items SET hecho = false, hecho_en = NULL WHERE id = $1", [parentId]);
  await tocar(db, id);
  res.status(201).json({ lista: await listaCompleta(db, id) });
}));

/** PATCH /api/libreta/items/:id — { texto?, hecho?, fechaLimite?, clienteId?, tareaId? } */
libreta.patch("/items/:id", conManejo(async (req, res, db, yo) => {
  const id = idDe(req.params.id);
  const item = await itemPropio(db, id, yo);
  const { texto, hecho, fechaLimite, clienteId, tareaId } = req.body ?? {};
  if (texto !== undefined) {
    const t = limpiarTexto(texto).slice(0, MAX_TEXTO);
    if (!t) throw new ErrorLibreta(400, "Escribe el pendiente.");
    await db.query("UPDATE libreta_items SET texto = $1 WHERE id = $2", [t, id]);
  }
  if (fechaLimite !== undefined) await db.query("UPDATE libreta_items SET fecha_limite = $1 WHERE id = $2", [leerFecha(fechaLimite, "La fecha límite"), id]);
  if (clienteId !== undefined) await db.query("UPDATE libreta_items SET cliente_id = $1 WHERE id = $2", [await leerCliente(db, clienteId), id]);
  if (tareaId !== undefined) {
    let t = null;
    if (tareaId !== null) {
      t = idDe(tareaId);
      const { rows } = await db.query("SELECT id FROM tareas WHERE id = $1", [t]);
      if (!rows[0]) throw new ErrorLibreta(400, "Esa tarea no existe.");
    }
    await db.query("UPDATE libreta_items SET tarea_id = $1 WHERE id = $2", [t, id]);
  }
  if (typeof hecho === "boolean") {
    await db.query("UPDATE libreta_items SET hecho = $1, hecho_en = CASE WHEN $1 THEN now() ELSE NULL END WHERE id = $2", [hecho, id]);
    if (item.parent_id === null && hecho) {
      // Chulear un pendiente cumple también sus sublíneas.
      await db.query("UPDATE libreta_items SET hecho = true, hecho_en = COALESCE(hecho_en, now()) WHERE parent_id = $1", [id]);
    }
    if (item.parent_id !== null) {
      // Si se cumple la última sublínea, se cumple el pendiente; si se reabre una, se reabre.
      const { rows } = await db.query("SELECT bool_and(hecho) AS todas FROM libreta_items WHERE parent_id = $1", [item.parent_id]);
      await db.query("UPDATE libreta_items SET hecho = $1, hecho_en = CASE WHEN $1 THEN now() ELSE NULL END WHERE id = $2", [rows[0].todas === true, item.parent_id]);
    }
  }
  await tocar(db, item.lista_id);
  res.json({ lista: await listaCompleta(db, item.lista_id) });
}));

/** DELETE /api/libreta/items/:id (sus sublíneas se van con él) */
libreta.delete("/items/:id", conManejo(async (req, res, db, yo) => {
  const id = idDe(req.params.id);
  const item = await itemPropio(db, id, yo);
  await db.query("DELETE FROM libreta_items WHERE id = $1", [id]);
  if (item.parent_id !== null) {
    const { rows } = await db.query("SELECT COUNT(*)::int AS n, bool_and(hecho) AS todas FROM libreta_items WHERE parent_id = $1", [item.parent_id]);
    if (rows[0].n > 0 && rows[0].todas === true) await db.query("UPDATE libreta_items SET hecho = true, hecho_en = COALESCE(hecho_en, now()) WHERE id = $1", [item.parent_id]);
  }
  await tocar(db, item.lista_id);
  res.json({ lista: await listaCompleta(db, item.lista_id) });
}));

/** POST /api/libreta/items/:id/mover — { direccion: "arriba" | "abajo" } entre sus hermanos. */
libreta.post("/items/:id/mover", conManejo(async (req, res, db, yo) => {
  const id = idDe(req.params.id);
  const item = await itemPropio(db, id, yo);
  const direccion = req.body?.direccion;
  if (direccion !== "arriba" && direccion !== "abajo") throw new ErrorLibreta(400, "Dirección inválida.");
  const { rows } = await db.query(
    "SELECT id FROM libreta_items WHERE lista_id = $1 AND parent_id IS NOT DISTINCT FROM $2 ORDER BY orden, id",
    [item.lista_id, item.parent_id]
  );
  const ids = rows.map((r) => r.id);
  const i = ids.indexOf(id);
  const j = direccion === "arriba" ? i - 1 : i + 1;
  if (j >= 0 && j < ids.length) {
    [ids[i], ids[j]] = [ids[j], ids[i]];
    for (let k = 0; k < ids.length; k++) await db.query("UPDATE libreta_items SET orden = $1 WHERE id = $2", [k + 1, ids[k]]);
  }
  res.json({ lista: await listaCompleta(db, item.lista_id) });
}));
