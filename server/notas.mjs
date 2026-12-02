// Notas de cada cliente ("lo que hay que tener presente") y sus alertas.
// Las ve y las trabaja quien tiene acceso a la contabilidad del cliente:
// gerencia, su responsable, su revisor y la líder de ese equipo.
// Nada se borra: una nota se archiva y queda el rastro de quién hizo qué.
import express from "express";
import { requireAuth } from "./auth.mjs";
import { conTransaccion, getPool } from "./db.mjs";
import { puedeAcceder, puedeAprobar } from "./contabilidad/acceso.mjs";
import { correoConfigurado } from "./correo.mjs";
import { enviarNota } from "./avisos.mjs";
import { estadoAlerta, fechaValida, hoyBogota, MESES_REPETICION, sumarMeses } from "./fechas.mjs";

const TEMAS = ["general", "renta", "iva", "retencion", "ica", "exogena", "nomina", "otro"];
const REPETICIONES = ["no", ...Object.keys(MESES_REPETICION)];
const MAX_DIAS_ANTES = 60;
// Quien atiende una alerta debe contar qué se hizo.
const MINIMO_COMENTARIO = 5;
// Evita enviar el mismo aviso varias veces seguidas por equivocación.
const MINUTOS_ENTRE_ENVIOS = 10;

const SELECT_NOTA = `
  SELECT n.*, c.retirado_en, to_char(n.alerta_fecha, 'YYYY-MM-DD') AS alerta_fecha_txt,
         to_char(n.alerta_base, 'YYYY-MM-DD') AS alerta_base_txt,
         c.nombre AS cliente_nombre, c.responsable_id, c.revisor_id,
         er.coordinador_id AS responsable_coordinador_id, er.reservada AS responsable_reservada,
         ev.coordinador_id AS revisor_coordinador_id, ev.reservada AS revisor_reservada,
         ec.nombre AS creada_por_nombre,
         u.detalle AS ultima_detalle, u.creado_en AS ultima_en, ua.nombre AS ultima_por,
         to_char(u.fecha_alerta, 'YYYY-MM-DD') AS ultima_fecha
  FROM cliente_notas n
  JOIN clientes c ON c.id = n.cliente_id
  LEFT JOIN employees er ON er.id = c.responsable_id
  LEFT JOIN employees ev ON ev.id = c.revisor_id
  LEFT JOIN employees ec ON ec.id = n.creada_por
  LEFT JOIN LATERAL (
    SELECT * FROM cliente_nota_eventos x WHERE x.nota_id = n.id AND x.accion = 'atendida' ORDER BY x.id DESC LIMIT 1
  ) u ON true
  LEFT JOIN employees ua ON ua.id = u.employee_id`;

class ErrorNota extends Error {
  constructor(status, mensaje) {
    super(mensaje);
    this.status = status;
  }
}

function idDe(valor, mensaje = "Dato inválido.") {
  const id = Number(valor);
  if (!Number.isInteger(id) || id <= 0) throw new ErrorNota(400, mensaje);
  return id;
}

async function equipoActivo(db) {
  const { rows } = await db.query(
    "SELECT id, nombre, email, rol, coordinador_id FROM employees WHERE activo = true AND rol IS NOT NULL ORDER BY nombre"
  );
  return rows;
}

/** A quién se le puede avisar de un cliente: su gente. La cuenta de administración solo a sí misma. */
function personasDe(equipo, cliente, yo) {
  const coordinadorDe = (id) => equipo.find((e) => e.id === id)?.coordinador_id ?? null;
  const fila = {
    ...cliente,
    responsable_coordinador_id: coordinadorDe(cliente.responsable_id),
    revisor_coordinador_id: coordinadorDe(cliente.revisor_id),
  };
  return equipo.filter((e) => puedeAcceder(e, fila) && (e.rol !== "super_admin" || e.id === yo.id));
}

function publicNota(row, employee, equipo, hoy) {
  const avisarA = (row.avisar_a ?? [])
    .map((id) => equipo.find((e) => e.id === id))
    .filter(Boolean)
    .map((e) => ({ id: String(e.id), nombre: e.nombre, correo: e.email }));
  return {
    id: String(row.id),
    clienteId: String(row.cliente_id),
    clienteNombre: row.cliente_nombre,
    titulo: row.titulo,
    detalle: row.detalle ?? "",
    tema: row.tema,
    destacada: row.destacada,
    archivada: row.archivada,
    alerta: row.alerta_fecha_txt
      ? {
          fecha: row.alerta_fecha_txt,
          diasAntes: row.alerta_dias_antes,
          repite: row.alerta_repite,
          estado: estadoAlerta({ fecha: row.alerta_fecha_txt, diasAntes: row.alerta_dias_antes, atendida: Boolean(row.alerta_atendida_en) }, hoy),
          avisarA,
          ultimoAviso: row.alerta_ultimo_envio ? row.alerta_ultimo_envio.toISOString() : null,
        }
      : null,
    ultimaAtencion: row.ultima_en
      ? { en: row.ultima_en.toISOString(), por: row.ultima_por ?? null, detalle: row.ultima_detalle ?? "", fecha: row.ultima_fecha ?? "" }
      : null,
    creadaPor: row.creada_por_nombre ?? null,
    creadaEn: row.creada_en.toISOString(),
    actualizadaEn: row.actualizada_en.toISOString(),
    puedeArchivar: row.creada_por === employee.id || puedeAprobar(employee),
  };
}

async function notaConAcceso(db, req) {
  const id = idDe(req.params.id);
  const { rows } = await db.query(`${SELECT_NOTA} WHERE n.id = $1`, [id]);
  if (!rows[0] || !puedeAcceder(req.employee, rows[0])) throw new ErrorNota(404, "Nota no encontrada.");
  return rows[0];
}

async function clienteConAcceso(db, req) {
  const id = idDe(req.params.clienteId, "Cliente inválido.");
  const { rows } = await db.query(
    `SELECT c.id, c.responsable_id, c.revisor_id, c.retirado_en, er.coordinador_id AS responsable_coordinador_id, er.reservada AS responsable_reservada,
            ev.coordinador_id AS revisor_coordinador_id, ev.reservada AS revisor_reservada
     FROM clientes c
     LEFT JOIN employees er ON er.id = c.responsable_id
     LEFT JOIN employees ev ON ev.id = c.revisor_id
     WHERE c.id = $1`,
    [id]
  );
  if (!rows[0] || !puedeAcceder(req.employee, rows[0])) throw new ErrorNota(404, "Cliente no encontrado.");
  return rows[0];
}

async function notaCompleta(db, id, employee) {
  const { rows } = await db.query(`${SELECT_NOTA} WHERE n.id = $1`, [id]);
  return publicNota(rows[0], employee, await equipoActivo(db), hoyBogota());
}

const registrar = (db, notaId, employeeId, accion, detalle = null, fechaAlerta = null) =>
  db.query("INSERT INTO cliente_nota_eventos (nota_id, employee_id, accion, detalle, fecha_alerta) VALUES ($1,$2,$3,$4,$5)", [
    notaId,
    employeeId,
    accion,
    detalle,
    fechaAlerta,
  ]);

/** Revisa lo que llega del formulario. `actual` es la nota que se está editando. */
function leerNota(cuerpo, personas, actual, hoy) {
  const titulo = String(cuerpo?.titulo ?? "").trim();
  if (titulo.length < 3) throw new ErrorNota(400, "Escribe un título para la nota.");
  if (titulo.length > 160) throw new ErrorNota(400, "El título es demasiado largo.");
  const detalle = String(cuerpo?.detalle ?? "").trim();
  if (detalle.length > 4000) throw new ErrorNota(400, "La nota es demasiado larga (máximo 4.000 caracteres).");
  const tema = cuerpo?.tema ?? "general";
  if (!TEMAS.includes(tema)) throw new ErrorNota(400, "Tema inválido.");
  const nota = { titulo, detalle: detalle || null, tema, destacada: cuerpo?.destacada === true, alerta: null };

  const alerta = cuerpo?.alerta;
  if (!alerta) return nota;
  const fecha = String(alerta.fecha ?? "");
  if (!fechaValida(fecha)) throw new ErrorNota(400, "Escoge la fecha de la alerta.");
  const repite = alerta.repite ?? "no";
  if (!REPETICIONES.includes(repite)) throw new ErrorNota(400, "Repetición inválida.");
  const cambiaFecha = !actual || actual.alerta_fecha_txt !== fecha || actual.alerta_repite !== repite;
  if (fecha < hoy && (!actual || actual.alerta_fecha_txt !== fecha)) {
    throw new ErrorNota(400, "La fecha de la alerta no puede ser anterior a hoy.");
  }
  const diasAntes = Number(alerta.diasAntes ?? 0);
  if (!Number.isInteger(diasAntes) || diasAntes < 0 || diasAntes > MAX_DIAS_ANTES) {
    throw new ErrorNota(400, `Los días de anticipación van de 0 a ${MAX_DIAS_ANTES}.`);
  }
  const pedidas = Array.isArray(alerta.avisarA) ? [...new Set(alerta.avisarA.map(Number))] : [];
  const avisarA = pedidas.filter((id) => personas.some((p) => p.id === id));
  if (!avisarA.length) throw new ErrorNota(400, "Escoge al menos una persona a quien avisar.");
  nota.alerta = { fecha, diasAntes, repite, avisarA, cambiaFecha };
  return nota;
}

/** GET /api/notas — las notas de todos los clientes a los que la cuenta tiene acceso. */
async function listar(req, res) {
  const db = getPool();
  const archivadas = req.query.archivadas === "1";
  const { rows } = await db.query(`${SELECT_NOTA} WHERE n.archivada = $1 ORDER BY n.alerta_fecha NULLS LAST, n.id DESC`, [archivadas]);
  const equipo = await equipoActivo(db);
  const hoy = hoyBogota();
  res.json({
    // Las de un cliente retirado dejan de salir en el seguimiento.
    notas: rows.filter((r) => !r.retirado_en && puedeAcceder(req.employee, r)).map((r) => publicNota(r, req.employee, equipo, hoy)),
    correoAutomatico: correoConfigurado(),
  });
}

/** GET /api/notas/clientes/:clienteId/personas */
async function personas(req, res) {
  const db = getPool();
  const cliente = await clienteConAcceso(db, req);
  const lista = personasDe(await equipoActivo(db), cliente, req.employee);
  res.json({
    personas: lista.map((p) => ({
      id: String(p.id),
      nombre: p.nombre,
      porDefecto: p.id === cliente.responsable_id || p.id === cliente.revisor_id || p.id === req.employee.id,
    })),
  });
}

/** POST /api/notas/clientes/:clienteId */
async function crear(req, res) {
  const db = getPool();
  const cliente = await clienteConAcceso(db, req);
  if (cliente.retirado_en) throw new ErrorNota(409, "El cliente está retirado.");
  const nota = leerNota(req.body, personasDe(await equipoActivo(db), cliente, req.employee), null, hoyBogota());
  const a = nota.alerta;
  const id = await conTransaccion(async (tx) => {
    const { rows } = await tx.query(
      `INSERT INTO cliente_notas (cliente_id, titulo, detalle, tema, destacada, alerta_fecha, alerta_base, alerta_dias_antes, alerta_repite, avisar_a, creada_por)
       VALUES ($1,$2,$3,$4,$5,$6,$6,$7,$8,$9,$10) RETURNING id`,
      [cliente.id, nota.titulo, nota.detalle, nota.tema, nota.destacada, a?.fecha ?? null, a?.diasAntes ?? 0, a?.repite ?? "no", a?.avisarA ?? [], req.employee.id]
    );
    await registrar(tx, rows[0].id, req.employee.id, "creada", nota.titulo, a?.fecha ?? null);
    return rows[0].id;
  });
  res.status(201).json({ nota: await notaCompleta(db, id, req.employee) });
}

/** PATCH /api/notas/:id */
async function editar(req, res) {
  const db = getPool();
  const actual = await notaConAcceso(db, req);
  if (actual.archivada) throw new ErrorNota(409, "La nota está archivada. Restáurala para cambiarla.");
  const lista = personasDe(await equipoActivo(db), { ...actual, id: actual.cliente_id }, req.employee);
  // Quien ya estaba en la lista se conserva aunque sea la cuenta de administración.
  const yaEstaban = (actual.avisar_a ?? []).map((id) => ({ id }));
  const nota = leerNota(req.body, [...lista, ...yaEstaban.filter((x) => !lista.some((p) => p.id === x.id))], actual, hoyBogota());
  const a = nota.alerta;
  // Si cambia la fecha o la repetición, la alerta vuelve a empezar.
  const reinicia = !a || a.cambiaFecha;
  await conTransaccion(async (tx) => {
    await tx.query(
      `UPDATE cliente_notas SET titulo = $2, detalle = $3, tema = $4, destacada = $5, alerta_fecha = $6, alerta_dias_antes = $7,
         alerta_repite = $8, avisar_a = $9, actualizada_en = now() WHERE id = $1`,
      [actual.id, nota.titulo, nota.detalle, nota.tema, nota.destacada, a?.fecha ?? null, a?.diasAntes ?? 0, a?.repite ?? "no", a?.avisarA ?? []]
    );
    if (reinicia) {
      await tx.query(
        "UPDATE cliente_notas SET alerta_base = $2, alerta_ciclo = 0, alerta_atendida_en = NULL, alerta_ultimo_envio = NULL WHERE id = $1",
        [actual.id, a?.fecha ?? null]
      );
    }
    const cambios = [
      actual.titulo !== nota.titulo && "título",
      (actual.detalle ?? null) !== nota.detalle && "texto",
      (actual.alerta_fecha_txt ?? null) !== (a?.fecha ?? null) &&
        `fecha de alerta (${actual.alerta_fecha_txt ?? "sin alerta"} → ${a?.fecha ?? "sin alerta"})`,
    ].filter(Boolean);
    // El texto anterior queda guardado en el historial.
    const antes = (actual.detalle ?? null) !== nota.detalle && actual.detalle ? ` · Texto anterior: ${actual.detalle}` : "";
    await registrar(tx, actual.id, req.employee.id, "editada", `${cambios.join(", ") || "ajustes"}${antes}`, a?.fecha ?? null);
  });
  res.json({ nota: await notaCompleta(db, actual.id, req.employee) });
}

/** POST /api/notas/:id/accion — atender, reabrir, archivar, restaurar o enviar por correo. */
async function accion(req, res) {
  const db = getPool();
  const actual = await notaConAcceso(db, req);
  const que = req.body?.accion;
  const comentario = String(req.body?.comentario ?? "").trim().slice(0, 1000);

  if (que === "archivar" || que === "restaurar") {
    if (actual.creada_por !== req.employee.id && !puedeAprobar(req.employee)) {
      throw new ErrorNota(403, "La archiva quien la escribió o quien revisa.");
    }
    await db.query("UPDATE cliente_notas SET archivada = $2, actualizada_en = now() WHERE id = $1", [actual.id, que === "archivar"]);
    await registrar(db, actual.id, req.employee.id, que === "archivar" ? "archivada" : "restaurada");
  } else if (actual.archivada) {
    throw new ErrorNota(409, "La nota está archivada.");
  } else if (!actual.alerta_fecha_txt) {
    throw new ErrorNota(409, "Esta nota no tiene alerta.");
  } else if (que === "atender") {
    if (comentario.length < MINIMO_COMENTARIO) throw new ErrorNota(400, "Cuenta en pocas palabras qué se hizo.");
    const fecha = String(req.body?.fecha ?? "");
    const meses = MESES_REPETICION[actual.alerta_repite];
    const ciclo = actual.alerta_ciclo + 1;
    await conTransaccion(async (tx) => {
      // Se exige la fecha que la persona vio: dos clics no saltan un periodo.
      const condicion = "WHERE id = $1 AND alerta_fecha = $2 AND alerta_atendida_en IS NULL AND alerta_ciclo = $3 RETURNING id";
      const { rows } = meses
        ? await tx.query(
            `UPDATE cliente_notas SET alerta_fecha = $4, alerta_ciclo = $5, alerta_ultimo_envio = NULL, actualizada_en = now() ${condicion}`,
            [actual.id, fechaValida(fecha) ? fecha : null, actual.alerta_ciclo, sumarMeses(actual.alerta_base_txt, ciclo * meses), ciclo]
          )
        : await tx.query(`UPDATE cliente_notas SET alerta_atendida_en = now(), actualizada_en = now() ${condicion}`, [
            actual.id,
            fechaValida(fecha) ? fecha : null,
            actual.alerta_ciclo,
          ]);
      if (!rows[0]) throw new ErrorNota(409, "Esa alerta ya fue atendida o cambió. Revisa la nota.");
      await registrar(tx, actual.id, req.employee.id, "atendida", comentario, fecha);
    });
  } else if (que === "reabrir") {
    if (!actual.alerta_atendida_en) throw new ErrorNota(409, "La alerta no está atendida.");
    await db.query("UPDATE cliente_notas SET alerta_atendida_en = NULL, actualizada_en = now() WHERE id = $1", [actual.id]);
    await registrar(db, actual.id, req.employee.id, "reabierta", comentario || null, actual.alerta_fecha_txt);
  } else if (que === "enviar") {
    if (!correoConfigurado()) throw new ErrorNota(409, "El envío automático de correo todavía no está configurado.");
    if (actual.alerta_atendida_en) throw new ErrorNota(409, "La alerta ya fue atendida.");
    const ultimo = actual.alerta_ultimo_envio?.getTime() ?? 0;
    if (Date.now() - ultimo < MINUTOS_ENTRE_ENVIOS * 60_000) {
      throw new ErrorNota(429, `Ya se envió hace poco. Espera ${MINUTOS_ENTRE_ENVIOS} minutos.`);
    }
    const { enviados, fallidos } = await enviarNota(actual);
    if (!enviados.length) throw new ErrorNota(502, "No se pudo enviar el correo. Intenta de nuevo más tarde.");
    await registrar(
      db,
      actual.id,
      req.employee.id,
      "correo",
      `Enviado a ${enviados.join(", ")}${fallidos.length ? ` · No se pudo con ${fallidos.join(", ")}` : ""}`,
      actual.alerta_fecha_txt
    );
  } else {
    throw new ErrorNota(400, "Acción inválida.");
  }
  res.json({ nota: await notaCompleta(db, actual.id, req.employee) });
}

/** GET /api/notas/:id/historial */
async function historial(req, res) {
  const db = getPool();
  const actual = await notaConAcceso(db, req);
  const { rows } = await db.query(
    `SELECT x.id, x.accion, x.detalle, x.creado_en, to_char(x.fecha_alerta, 'YYYY-MM-DD') AS fecha, e.nombre AS persona
     FROM cliente_nota_eventos x LEFT JOIN employees e ON e.id = x.employee_id
     WHERE x.nota_id = $1 ORDER BY x.id DESC LIMIT 200`,
    [actual.id]
  );
  res.json({
    eventos: rows.map((r) => ({
      id: String(r.id),
      accion: r.accion,
      detalle: r.detalle ?? "",
      persona: r.persona ?? null,
      fechaAlerta: r.fecha ?? "",
      creadoEn: r.creado_en.toISOString(),
    })),
  });
}

export const notas = express.Router();
notas.use(requireAuth);
notas.get("/", listar);
notas.get("/clientes/:clienteId/personas", personas);
notas.post("/clientes/:clienteId", crear);
notas.patch("/:id", editar);
notas.post("/:id/accion", accion);
notas.get("/:id/historial", historial);
notas.use((err, _req, res, next) => {
  if (res.headersSent) return next(err);
  if (err instanceof ErrorNota) return res.status(err.status).json({ error: err.message });
  console.error("[notas]", err);
  res.status(500).json({ error: "No se pudo completar la operación. Intenta de nuevo." });
});
