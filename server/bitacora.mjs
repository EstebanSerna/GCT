// Bitácora diaria del equipo: qué hizo cada persona, cuánto tiempo y en qué
// empresa. Reemplaza el cuadro de Excel del cronograma de trabajo diario.
//
// Quién ve qué (decisión de la gerencia):
//  - Cada persona del equipo ve y edita SOLO su propia bitácora.
//  - La bitácora completa y el análisis por cliente (rentabilidad) los ve
//    únicamente la gerencia. La líder de equipo NO ve la bitácora de nadie;
//    ella hace el seguimiento desde las tareas y los pendientes.
import { getPool } from "./db.mjs";
import { fechaValida, hoyBogota, sumarDias } from "./fechas.mjs";
import { esGerencia } from "./roles.mjs";
import { actualizarTarjetasDeTarea } from "./chatBase.mjs";

/** Quienes llevan bitácora: el equipo operativo (los mismos que marcan asistencia). */
export const ROLES_BITACORA = ["contador", "auxiliar", "lider_equipo"];

/** Trabajo que no es de un cliente en particular. */
export const CATEGORIAS = {
  gct: "GCT (trabajo interno)",
  atencion: "Atención a clientes en general",
  capacitacion: "Capacitación",
  otro: "Otro",
};

export const TIPOS = {
  nomina: "Nómina",
  seguridad_social: "Seguridad social (planillas)",
  retencion: "Retención en la fuente",
  iva: "IVA",
  renta: "Renta",
  municipal: "Impuestos municipales (ICA)",
  exogena: "Información exógena",
  contabilizacion: "Contabilización y digitación",
  conciliacion: "Conciliación bancaria",
  facturacion: "Facturación",
  informes: "Informes y estados financieros",
  documentos: "Gestión de documentos",
  requerimientos: "Requerimientos y DIAN",
  atencion: "Atención a clientes (chat, llamadas)",
  capacitacion: "Capacitación",
  interno: "Trabajo interno de GCT",
  otro: "Otro",
};

/** Tiempo sin registrar a partir del cual se marca como hueco. */
export const MINUTOS_HUECO = 30;
const MAXIMO_BLOQUE_MIN = 14 * 60;
const MAX_RANGO_DIAS = 62;
const LIMITE_FILAS = 5000;

// ── Fechas y horas de Colombia (UTC-5, sin horario de verano) ──────────────

const instante = (fecha, hora) => new Date(`${fecha}T${hora}:00-05:00`);
const horaValida = (t) => typeof t === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(t);

function horaDe(fecha) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: "America/Bogota", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(fecha)
      .map((x) => [x.type, x.value])
  );
  return `${p.hour}:${p.minute}`;
}

const minutosEntre = (a, b) => Math.max(0, Math.round((b - a) / 60_000));
// Un bloque terminado cuenta al menos un minuto; el que sigue corriendo, lo transcurrido.
const minutosDeBloque = (inicio, fin, ahora) => (fin ? Math.max(1, minutosEntre(inicio, fin)) : minutosEntre(inicio, ahora));

// ── Presentación ────────────────────────────────────────────────────────────

const SELECT_BLOQUE = `
  SELECT b.*, to_char(b.fecha, 'YYYY-MM-DD') AS fecha_txt,
         e.nombre AS empleado_nombre, c.nombre AS cliente_nombre, t.titulo AS tarea_titulo
  FROM bitacora b
  JOIN employees e ON e.id = b.employee_id
  LEFT JOIN clientes c ON c.id = b.cliente_id
  LEFT JOIN tareas t ON t.id = b.tarea_id`;

function publicBloque(r, ahora = new Date()) {
  const fin = r.fin_en ?? null;
  return {
    id: String(r.id),
    empleadoId: r.employee_id,
    empleadoNombre: r.empleado_nombre,
    fecha: r.fecha_txt,
    inicio: r.inicio_en.toISOString(),
    fin: fin ? fin.toISOString() : null,
    horaInicio: horaDe(r.inicio_en),
    horaFin: fin ? horaDe(fin) : null,
    enCurso: !fin && !r.anulada_en,
    minutos: minutosDeBloque(r.inicio_en, fin, ahora),
    clienteId: r.cliente_id !== null ? String(r.cliente_id) : null,
    clienteNombre: r.cliente_nombre ?? null,
    categoria: r.categoria ?? null,
    destino: r.cliente_nombre ?? CATEGORIAS[r.categoria] ?? "Sin empresa",
    tipo: r.tipo,
    tipoNombre: TIPOS[r.tipo] ?? r.tipo,
    tareaId: r.tarea_id !== null ? String(r.tarea_id) : null,
    tareaTitulo: r.tarea_titulo ?? null,
    descripcion: r.descripcion ?? "",
    resultado: r.resultado,
    pendienteDetalle: r.pendiente_detalle ?? "",
    pendienteTareaId: r.pendiente_tarea_id !== null ? String(r.pendiente_tarea_id) : null,
    anulada: !!r.anulada_en,
    anuladaMotivo: r.anulada_motivo ?? null,
    editada: !!r.editada_en,
  };
}

async function bloquePorId(db, id) {
  const { rows } = await db.query(`${SELECT_BLOQUE} WHERE b.id = $1`, [id]);
  return rows[0] ?? null;
}

async function registrarCambio(db, bitacoraId, employeeId, accion, detalle) {
  await db.query("INSERT INTO bitacora_cambios (bitacora_id, employee_id, accion, detalle) VALUES ($1,$2,$3,$4)", [
    bitacoraId,
    employeeId,
    accion,
    detalle ?? null,
  ]);
}

// ── Cuánto trabajó, cuánto registró y dónde quedaron huecos ────────────────

/**
 * entrada/salida: primeras y últimas marcas del día (o null).
 * bloques: [{ inicio: Date, fin: Date|null }] sin anuladas.
 * Si es hoy y no ha marcado salida, la jornada corre hasta ahora.
 */
export function calcularDia({ entrada, salida, bloques, esHoy, ahora = new Date() }) {
  const intervalos = bloques.map((b) => [b.inicio, b.fin ?? ahora]).sort((a, b) => a[0] - b[0]);
  const registrado = bloques.reduce((n, b) => n + minutosDeBloque(b.inicio, b.fin, ahora), 0);
  const finJornada = salida ?? (esHoy ? ahora : null);
  const huecos = [];
  if (entrada) {
    let cursor = entrada;
    for (const [i, f] of intervalos) {
      if (i - cursor >= MINUTOS_HUECO * 60_000) huecos.push({ desde: cursor, hasta: i });
      if (f > cursor) cursor = f;
    }
    if (finJornada && finJornada - cursor >= MINUTOS_HUECO * 60_000) huecos.push({ desde: cursor, hasta: finJornada });
  }
  return {
    entrada: entrada ? horaDe(entrada) : null,
    salida: salida ? horaDe(salida) : null,
    jornadaMin: entrada && finJornada ? minutosEntre(entrada, finJornada) : null,
    registradoMin: registrado,
    huecos: huecos.map((h) => ({ desde: horaDe(h.desde), hasta: horaDe(h.hasta), minutos: minutosEntre(h.desde, h.hasta) })),
    sinRegistrarMin: huecos.reduce((n, h) => n + minutosEntre(h.desde, h.hasta), 0),
  };
}

function marcasPorDia(filas) {
  const mapa = new Map(); // `${empleado}|${fecha}` → { entrada, salida }
  for (const m of filas) {
    const clave = `${m.employee_id}|${m.fecha}`;
    const dia = mapa.get(clave) ?? { entrada: null, salida: null };
    if (m.tipo === "entrada" && (!dia.entrada || m.registrado_en < dia.entrada)) dia.entrada = m.registrado_en;
    if (m.tipo === "salida" && (!dia.salida || m.registrado_en > dia.salida)) dia.salida = m.registrado_en;
    mapa.set(clave, dia);
  }
  return mapa;
}

const SQL_MARCAS = `
  SELECT employee_id, tipo, registrado_en, ((registrado_en AT TIME ZONE 'America/Bogota')::date)::text AS fecha
  FROM attendance_records`;

// ── Lo que escribe la persona ───────────────────────────────────────────────

const ABIERTA = ["pendiente", "recibida", "en_progreso"];
const ESTADO_LABEL = { pendiente: "Pendiente", recibida: "Recibida", en_progreso: "En proceso", completada: "Finalizada" };

/** Revisa destino, tipo y tarea. Devuelve los valores listos o un error. */
async function validarDestino(db, empleado, cuerpo, tareaActual = null) {
  const { clienteId, categoria, tipo, tareaId } = cuerpo;
  if (!Object.hasOwn(TIPOS, tipo)) return { error: "Elige qué tipo de trabajo hiciste." };

  let tarea = null;
  if (tareaId !== undefined && tareaId !== null && tareaId !== "") {
    const { rows } = await db.query("SELECT id, cliente_id, asignado_a, estado FROM tareas WHERE id = $1", [Number(tareaId) || 0]);
    tarea = rows[0] ?? null;
    if (!tarea || tarea.asignado_a !== empleado.id) return { error: "Esa tarea no es una de tus tareas asignadas." };
    // La tarea que ya estaba vinculada se conserva aunque se haya finalizado después.
    if (!ABIERTA.includes(tarea.estado) && tarea.id !== tareaActual) return { error: "Esa tarea ya está cerrada." };
  }
  if (tarea) return { datos: { cliente_id: tarea.cliente_id, categoria: null, tipo, tarea } };

  const hayCliente = clienteId !== undefined && clienteId !== null && clienteId !== "";
  if (hayCliente) {
    const { rows } = await db.query("SELECT id FROM clientes WHERE id = $1 AND retirado_en IS NULL", [Number(clienteId) || 0]);
    if (!rows[0]) return { error: "Ese cliente no existe o ya fue retirado." };
    return { datos: { cliente_id: rows[0].id, categoria: null, tipo, tarea: null } };
  }
  if (!Object.hasOwn(CATEGORIAS, categoria)) return { error: "Elige la empresa para la que trabajaste (o una opción interna)." };
  return { datos: { cliente_id: null, categoria, tipo, tarea: null } };
}

/** Descripción y resultado: lo que se pide al terminar un bloque. */
function validarCierre(cuerpo) {
  const descripcion = typeof cuerpo.descripcion === "string" ? cuerpo.descripcion.trim() : "";
  if (descripcion.length < 3 || descripcion.length > 1000) return { error: "Cuenta qué hiciste (entre 3 y 1000 caracteres)." };
  const resultado = cuerpo.resultado ?? "terminado";
  if (resultado !== "terminado" && resultado !== "pendiente") return { error: "Indica si quedó terminado o pendiente." };
  let pendienteDetalle = null;
  let pendienteFecha = null;
  if (resultado === "pendiente") {
    pendienteDetalle = typeof cuerpo.pendienteDetalle === "string" ? cuerpo.pendienteDetalle.trim() : "";
    if (pendienteDetalle.length < 3 || pendienteDetalle.length > 500) return { error: "Escribe qué queda pendiente (entre 3 y 500 caracteres)." };
    if (cuerpo.pendienteFecha) {
      if (!fechaValida(cuerpo.pendienteFecha) || cuerpo.pendienteFecha < hoyBogota()) return { error: "La fecha del pendiente no es válida." };
      pendienteFecha = cuerpo.pendienteFecha;
    }
  }
  return { datos: { descripcion, resultado, pendienteDetalle, pendienteFecha } };
}

/**
 * ¿Se cruza con otro bloque de la misma persona? Un bloque abierto ocupa
 * hasta ahora, pero si quedó abierto desde otro día solo ocupa hasta la
 * medianoche de ese día: una actividad olvidada no bloquea los días siguientes.
 */
async function hayCruce(db, empleadoId, inicio, fin, exceptoId = 0) {
  const { rows } = await db.query(
    `SELECT id FROM bitacora
     WHERE employee_id = $1 AND anulada_en IS NULL AND id <> $2
       AND inicio_en < $4
       AND COALESCE(fin_en, LEAST(now(), ((fecha + 1)::timestamp AT TIME ZONE 'America/Bogota'))) > $3 LIMIT 1`,
    [empleadoId, exceptoId, inicio, fin]
  );
  return rows.length > 0;
}

async function registrarEventoTarea(db, tareaId, employeeId, accion, detalle) {
  await db.query("INSERT INTO tarea_eventos (tarea_id, employee_id, accion, detalle) VALUES ($1,$2,$3,$4)", [tareaId, employeeId, accion, detalle ?? null]);
}

/** La tarea vinculada avanza: empieza al iniciar y se finaliza si así se pide. */
async function avanzarTarea(db, empleado, tareaId, { finalizar = false, nota = "" } = {}) {
  const { rows } = await db.query("SELECT id, estado FROM tareas WHERE id = $1 AND asignado_a = $2", [tareaId, empleado.id]);
  const t = rows[0];
  if (!t || !ABIERTA.includes(t.estado)) return;
  if (finalizar) {
    await db.query(
      `UPDATE tareas SET estado = 'completada', completada_en = now(), nota_cierre = $2,
         recibida_en = COALESCE(recibida_en, now()), vista_en = COALESCE(vista_en, now()), iniciada_en = COALESCE(iniciada_en, now()),
         updated_at = now() WHERE id = $1`,
      [t.id, nota.slice(0, 1000)]
    );
    await registrarEventoTarea(db, t.id, empleado.id, "estado", `${ESTADO_LABEL[t.estado]} → ${ESTADO_LABEL.completada}`);
    await registrarEventoTarea(db, t.id, empleado.id, "nota", nota.slice(0, 1000));
  } else if (t.estado !== "en_progreso") {
    await db.query(
      `UPDATE tareas SET estado = 'en_progreso', recibida_en = COALESCE(recibida_en, now()), vista_en = COALESCE(vista_en, now()),
         iniciada_en = COALESCE(iniciada_en, now()), updated_at = now() WHERE id = $1`,
      [t.id]
    );
    await registrarEventoTarea(db, t.id, empleado.id, "estado", `${ESTADO_LABEL[t.estado]} → ${ESTADO_LABEL.en_progreso}`);
  }
  await actualizarTarjetasDeTarea(db, t.id);
}

/** Lo que queda pendiente se vuelve una tarea de la misma persona (si es de un cliente). */
async function crearTareaPendiente(db, empleado, bloqueId, clienteId, detalle, fechaLimite, fecha) {
  if (!clienteId) return null;
  const { rows } = await db.query(
    `INSERT INTO tareas (cliente_id, titulo, descripcion, asignado_a, creado_por, prioridad, fecha_limite, estado, vista_en, recibida_en)
     VALUES ($1,$2,$3,$4,$4,'normal',$5,'recibida', now(), now()) RETURNING id`,
    [clienteId, detalle.slice(0, 200), `Pendiente de la bitácora del ${fecha}.`, empleado.id, fechaLimite]
  );
  await registrarEventoTarea(db, rows[0].id, empleado.id, "creada", "Pendiente que quedó al registrar la bitácora");
  await db.query("UPDATE bitacora SET pendiente_tarea_id = $2 WHERE id = $1", [bloqueId, rows[0].id]);
  return rows[0].id;
}

/** Cierra un bloque: guarda lo hecho, avanza la tarea y crea el pendiente. */
async function aplicarCierre(db, empleado, bloqueId, destino, cierre, cuerpo) {
  if (destino.tarea) {
    await avanzarTarea(db, empleado, destino.tarea.id, {
      finalizar: cuerpo.finalizarTarea === true && cierre.resultado === "terminado",
      nota: cierre.descripcion,
    });
  }
  const { rows } = await db.query("SELECT to_char(fecha, 'YYYY-MM-DD') AS f FROM bitacora WHERE id = $1", [bloqueId]);
  if (cierre.resultado === "pendiente") {
    await crearTareaPendiente(db, empleado, bloqueId, destino.cliente_id, cierre.pendienteDetalle, cierre.pendienteFecha, rows[0].f);
  }
}

const quienEscribe = (req, res) => {
  if (!ROLES_BITACORA.includes(req.employee.rol)) {
    res.status(403).json({ error: "Tu rol no lleva bitácora." });
    return false;
  }
  return true;
};

/** GET /api/bitacora/opciones — empresas, tipos y mis tareas abiertas para los formularios. */
export async function opcionesHandler(req, res) {
  if (!ROLES_BITACORA.includes(req.employee.rol) && !esGerencia(req.employee)) {
    res.status(403).json({ error: "No tienes acceso." });
    return;
  }
  const db = getPool();
  const { rows: clientes } = await db.query("SELECT id, nombre FROM clientes WHERE retirado_en IS NULL ORDER BY nombre");
  const { rows: tareas } = await db.query(
    `SELECT t.id, t.titulo, t.cliente_id, c.nombre AS cliente_nombre, t.estado
     FROM tareas t JOIN clientes c ON c.id = t.cliente_id
     WHERE t.asignado_a = $1 AND t.estado IN ('pendiente','recibida','en_progreso')
     ORDER BY t.fecha_limite ASC NULLS LAST, t.id`,
    [req.employee.id]
  );
  res.json({
    clientes: clientes.map((c) => ({ id: String(c.id), nombre: c.nombre })),
    categorias: Object.entries(CATEGORIAS).map(([id, nombre]) => ({ id, nombre })),
    tipos: Object.entries(TIPOS).map(([id, nombre]) => ({ id, nombre })),
    tareas: tareas.map((t) => ({ id: String(t.id), titulo: t.titulo, clienteId: String(t.cliente_id), clienteNombre: t.cliente_nombre, estado: t.estado })),
    minutosHueco: MINUTOS_HUECO,
  });
}

/** GET /api/bitacora/mia?fecha= — mi día: mis bloques, mi jornada y lo que falta por registrar. */
export async function miDiaHandler(req, res) {
  if (!quienEscribe(req, res)) return;
  const hoy = hoyBogota();
  const fecha = req.query.fecha ?? hoy;
  if (!fechaValida(fecha) || fecha > hoy) {
    res.status(400).json({ error: "Fecha inválida." });
    return;
  }
  const db = getPool();
  const ahora = new Date();
  const { rows } = await db.query(`${SELECT_BLOQUE} WHERE b.employee_id = $1 AND b.fecha = $2 AND b.anulada_en IS NULL ORDER BY b.inicio_en`, [req.employee.id, fecha]);
  const { rows: abiertos } = await db.query(`${SELECT_BLOQUE} WHERE b.employee_id = $1 AND b.fin_en IS NULL AND b.anulada_en IS NULL ORDER BY b.inicio_en LIMIT 1`, [
    req.employee.id,
  ]);
  const { rows: marcas } = await db.query(`${SQL_MARCAS} WHERE employee_id = $1 AND (registrado_en AT TIME ZONE 'America/Bogota')::date = $2::date`, [req.employee.id, fecha]);
  const m = marcasPorDia(marcas).get(`${req.employee.id}|${fecha}`) ?? { entrada: null, salida: null };
  const dia = calcularDia({ ...m, bloques: rows.map((b) => ({ inicio: b.inicio_en, fin: b.fin_en })), esHoy: fecha === hoy, ahora });
  res.json({
    fecha,
    esHoy: fecha === hoy,
    bloques: rows.map((b) => publicBloque(b, ahora)),
    enCurso: abiertos[0] ? publicBloque(abiertos[0], ahora) : null,
    dia,
    ahora: horaDe(ahora),
  });
}

/** POST /api/bitacora/iniciar — empieza una actividad con el reloj. */
export async function iniciarHandler(req, res) {
  if (!quienEscribe(req, res)) return;
  const db = getPool();
  const { rows: abiertos } = await db.query("SELECT id FROM bitacora WHERE employee_id = $1 AND fin_en IS NULL AND anulada_en IS NULL", [req.employee.id]);
  if (abiertos[0]) {
    res.status(409).json({ error: "Ya tienes una actividad en curso. Termínala antes de empezar otra." });
    return;
  }
  const v = await validarDestino(db, req.employee, req.body ?? {});
  if (v.error) {
    res.status(400).json({ error: v.error });
    return;
  }
  const ahora = new Date();
  if (await hayCruce(db, req.employee.id, ahora, new Date(ahora.getTime() + 1000))) {
    res.status(409).json({ error: "Esa hora se cruza con otra actividad que ya registraste." });
    return;
  }
  const { rows } = await db.query(
    `INSERT INTO bitacora (employee_id, fecha, inicio_en, cliente_id, categoria, tipo, tarea_id, descripcion)
     VALUES ($1,$2,$3,$4,$5,$6,$7,'') RETURNING id`,
    [req.employee.id, hoyBogota(ahora), ahora, v.datos.cliente_id, v.datos.categoria, v.datos.tipo, v.datos.tarea?.id ?? null]
  );
  if (v.datos.tarea) await avanzarTarea(db, req.employee, v.datos.tarea.id);
  await registrarCambio(db, rows[0].id, req.employee.id, "inicio", null);
  res.status(201).json({ bloque: publicBloque(await bloquePorId(db, rows[0].id)) });
}

/** POST /api/bitacora/:id/terminar — cierra la actividad en curso. */
export async function terminarHandler(req, res) {
  if (!quienEscribe(req, res)) return;
  const db = getPool();
  const b = await bloquePorId(db, Number(req.params.id) || 0);
  if (!b || b.employee_id !== req.employee.id || b.anulada_en) {
    res.status(404).json({ error: "Actividad no encontrada." });
    return;
  }
  if (b.fin_en) {
    res.status(409).json({ error: "Esa actividad ya estaba terminada." });
    return;
  }
  const cuerpo = req.body ?? {};
  const cierre = validarCierre(cuerpo);
  if (cierre.error) {
    res.status(400).json({ error: cierre.error });
    return;
  }
  // Se puede ajustar el destino al terminar (a veces se descubre qué era al acabar).
  const v = await validarDestino(
    db,
    req.employee,
    {
      clienteId: cuerpo.clienteId !== undefined ? cuerpo.clienteId : cuerpo.categoria !== undefined ? null : b.cliente_id,
      categoria: cuerpo.categoria !== undefined ? cuerpo.categoria : b.categoria,
      tipo: cuerpo.tipo ?? b.tipo,
      tareaId: cuerpo.tareaId !== undefined ? cuerpo.tareaId : b.tarea_id,
    },
    b.tarea_id
  );
  if (v.error) {
    res.status(400).json({ error: v.error });
    return;
  }
  const ahora = new Date();
  let fin = ahora;
  const hoy = hoyBogota(ahora);
  const fechaBloque = b.fecha_txt;
  if (cuerpo.horaFin !== undefined && cuerpo.horaFin !== null && cuerpo.horaFin !== "") {
    if (!horaValida(cuerpo.horaFin)) {
      res.status(400).json({ error: "La hora de fin no es válida." });
      return;
    }
    fin = instante(fechaBloque, cuerpo.horaFin);
  } else if (fechaBloque !== hoy) {
    res.status(400).json({ error: "Esta actividad quedó abierta desde otro día. Escribe la hora a la que terminaste." });
    return;
  }
  if (!(fin > b.inicio_en) || fin > new Date(ahora.getTime() + 60_000)) {
    res.status(400).json({ error: "La hora de fin debe ser después del inicio y no puede ser futura." });
    return;
  }
  if (minutosEntre(b.inicio_en, fin) > MAXIMO_BLOQUE_MIN) {
    res.status(400).json({ error: "Una actividad no puede durar más de 14 horas. Corrige la hora de fin." });
    return;
  }
  if (await hayCruce(db, req.employee.id, b.inicio_en, fin, b.id)) {
    res.status(409).json({ error: "Esa hora se cruza con otra actividad que ya registraste." });
    return;
  }
  await db.query(
    `UPDATE bitacora SET fin_en = $2, cliente_id = $3, categoria = $4, tipo = $5, tarea_id = $6,
       descripcion = $7, resultado = $8, pendiente_detalle = $9, updated_at = now() WHERE id = $1`,
    [b.id, fin, v.datos.cliente_id, v.datos.categoria, v.datos.tipo, v.datos.tarea?.id ?? null, cierre.datos.descripcion, cierre.datos.resultado, cierre.datos.pendienteDetalle]
  );
  await aplicarCierre(db, req.employee, b.id, v.datos, cierre.datos, cuerpo);
  await registrarCambio(db, b.id, req.employee.id, "fin", null);
  res.json({ bloque: publicBloque(await bloquePorId(db, b.id)) });
}

/** POST /api/bitacora — registra un rato que ya pasó (con hora de inicio y fin). */
export async function crearHandler(req, res) {
  if (!quienEscribe(req, res)) return;
  const cuerpo = req.body ?? {};
  const { horaInicio, horaFin } = cuerpo;
  if (!horaValida(horaInicio) || !horaValida(horaFin)) {
    res.status(400).json({ error: "Escribe la hora de inicio y la de fin." });
    return;
  }
  const db = getPool();
  const ahora = new Date();
  const hoy = hoyBogota(ahora);
  // Se registra el mismo día; las correcciones posteriores las hace la gerencia.
  const inicio = instante(hoy, horaInicio);
  const fin = instante(hoy, horaFin);
  if (!(fin > inicio)) {
    res.status(400).json({ error: "La hora de fin debe ser después de la de inicio." });
    return;
  }
  if (fin > new Date(ahora.getTime() + 60_000)) {
    res.status(400).json({ error: "La hora de fin no puede ser futura." });
    return;
  }
  if (minutosEntre(inicio, fin) > MAXIMO_BLOQUE_MIN) {
    res.status(400).json({ error: "Una actividad no puede durar más de 14 horas." });
    return;
  }
  const cierre = validarCierre(cuerpo);
  if (cierre.error) {
    res.status(400).json({ error: cierre.error });
    return;
  }
  const v = await validarDestino(db, req.employee, cuerpo);
  if (v.error) {
    res.status(400).json({ error: v.error });
    return;
  }
  if (await hayCruce(db, req.employee.id, inicio, fin)) {
    res.status(409).json({ error: "Esa hora se cruza con otra actividad que ya registraste." });
    return;
  }
  const { rows } = await db.query(
    `INSERT INTO bitacora (employee_id, fecha, inicio_en, fin_en, cliente_id, categoria, tipo, tarea_id, descripcion, resultado, pendiente_detalle)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
    [req.employee.id, hoy, inicio, fin, v.datos.cliente_id, v.datos.categoria, v.datos.tipo, v.datos.tarea?.id ?? null, cierre.datos.descripcion, cierre.datos.resultado, cierre.datos.pendienteDetalle]
  );
  await aplicarCierre(db, req.employee, rows[0].id, v.datos, cierre.datos, cuerpo);
  await registrarCambio(db, rows[0].id, req.employee.id, "creada", null);
  res.status(201).json({ bloque: publicBloque(await bloquePorId(db, rows[0].id)) });
}

/** Quien lo escribió, el mismo día; la gerencia, cuando haga falta. */
function puedeCorregir(employee, b) {
  if (esGerencia(employee)) return true;
  return b.employee_id === employee.id && b.fecha_txt === hoyBogota();
}

/** PATCH /api/bitacora/:id — corrige un bloque ya terminado. */
export async function editarHandler(req, res) {
  const db = getPool();
  const b = await bloquePorId(db, Number(req.params.id) || 0);
  if (!b || (!esGerencia(req.employee) && b.employee_id !== req.employee.id)) {
    res.status(404).json({ error: "Actividad no encontrada." });
    return;
  }
  if (!puedeCorregir(req.employee, b)) {
    res.status(403).json({ error: "Solo puedes corregir lo de hoy. Para lo anterior pídele a la gerencia." });
    return;
  }
  if (b.anulada_en) {
    res.status(409).json({ error: "Esa actividad está anulada." });
    return;
  }
  if (!b.fin_en) {
    res.status(409).json({ error: "Termina la actividad en curso antes de corregirla." });
    return;
  }
  const cuerpo = req.body ?? {};
  const dueno = { id: b.employee_id, rol: null };
  const cierre = validarCierre({
    descripcion: cuerpo.descripcion ?? b.descripcion,
    resultado: cuerpo.resultado ?? b.resultado,
    pendienteDetalle: cuerpo.pendienteDetalle ?? b.pendiente_detalle,
    pendienteFecha: cuerpo.pendienteFecha,
  });
  if (cierre.error) {
    res.status(400).json({ error: cierre.error });
    return;
  }
  const v = await validarDestino(
    db,
    dueno,
    {
      clienteId: cuerpo.clienteId !== undefined ? cuerpo.clienteId : cuerpo.categoria !== undefined ? null : b.cliente_id,
      categoria: cuerpo.categoria !== undefined ? cuerpo.categoria : b.categoria,
      tipo: cuerpo.tipo ?? b.tipo,
      tareaId: cuerpo.tareaId !== undefined ? cuerpo.tareaId : b.tarea_id,
    },
    b.tarea_id
  );
  if (v.error) {
    res.status(400).json({ error: v.error });
    return;
  }
  const horaInicio = cuerpo.horaInicio ?? horaDe(b.inicio_en);
  const horaFin = cuerpo.horaFin ?? horaDe(b.fin_en);
  if (!horaValida(horaInicio) || !horaValida(horaFin)) {
    res.status(400).json({ error: "Las horas no son válidas." });
    return;
  }
  const inicio = cuerpo.horaInicio ? instante(b.fecha_txt, horaInicio) : b.inicio_en;
  const fin = cuerpo.horaFin ? instante(b.fecha_txt, horaFin) : b.fin_en;
  if (!(fin > inicio) || minutosEntre(inicio, fin) > MAXIMO_BLOQUE_MIN || fin > new Date(Date.now() + 60_000)) {
    res.status(400).json({ error: "Revisa las horas: el fin va después del inicio y no puede ser futuro." });
    return;
  }
  if (await hayCruce(db, b.employee_id, inicio, fin, b.id)) {
    res.status(409).json({ error: "Esa hora se cruza con otra actividad registrada." });
    return;
  }
  const antes = publicBloque(b);
  await db.query(
    `UPDATE bitacora SET inicio_en = $2, fin_en = $3, cliente_id = $4, categoria = $5, tipo = $6, tarea_id = $7,
       descripcion = $8, resultado = $9, pendiente_detalle = $10, editada_en = now(), updated_at = now() WHERE id = $1`,
    [b.id, inicio, fin, v.datos.cliente_id, v.datos.categoria, v.datos.tipo, v.datos.tarea?.id ?? null, cierre.datos.descripcion, cierre.datos.resultado, cierre.datos.pendienteDetalle]
  );
  if (cierre.datos.resultado === "pendiente" && !b.pendiente_tarea_id) {
    await crearTareaPendiente(db, dueno, b.id, v.datos.cliente_id, cierre.datos.pendienteDetalle, cierre.datos.pendienteFecha, b.fecha_txt);
  }
  const despues = publicBloque(await bloquePorId(db, b.id));
  const cambios = ["horaInicio", "horaFin", "destino", "tipoNombre", "descripcion", "resultado"].filter((k) => antes[k] !== despues[k]);
  await registrarCambio(db, b.id, req.employee.id, "editada", `${cambios.join(", ") || "sin cambios"} · antes: ${antes.horaInicio}-${antes.horaFin} ${antes.destino}`);
  res.json({ bloque: despues });
}

/** POST /api/bitacora/:id/anular — nada se borra: se anula con motivo. */
export async function anularHandler(req, res) {
  const db = getPool();
  const b = await bloquePorId(db, Number(req.params.id) || 0);
  if (!b || (!esGerencia(req.employee) && b.employee_id !== req.employee.id)) {
    res.status(404).json({ error: "Actividad no encontrada." });
    return;
  }
  if (!puedeCorregir(req.employee, b)) {
    res.status(403).json({ error: "Solo puedes anular lo de hoy. Para lo anterior pídele a la gerencia." });
    return;
  }
  if (b.anulada_en) {
    res.status(409).json({ error: "Esa actividad ya estaba anulada." });
    return;
  }
  const motivo = typeof req.body?.motivo === "string" ? req.body.motivo.trim() : "";
  if (motivo.length < 3 || motivo.length > 300) {
    res.status(400).json({ error: "Escribe el motivo (entre 3 y 300 caracteres)." });
    return;
  }
  await db.query("UPDATE bitacora SET anulada_en = now(), anulada_por = $2, anulada_motivo = $3, updated_at = now() WHERE id = $1", [b.id, req.employee.id, motivo]);
  await registrarCambio(db, b.id, req.employee.id, "anulada", motivo);
  res.json({ bloque: publicBloque(await bloquePorId(db, b.id)) });
}

// ── Solo gerencia ───────────────────────────────────────────────────────────

function rango(req, res) {
  const hoy = hoyBogota();
  const desde = req.query.desde ?? hoy;
  const hasta = req.query.hasta ?? desde;
  if (!fechaValida(desde) || !fechaValida(hasta) || hasta < desde) {
    res.status(400).json({ error: "Las fechas no son válidas." });
    return null;
  }
  if (sumarDias(desde, MAX_RANGO_DIAS) < hasta) {
    res.status(400).json({ error: "Pide un rango de máximo dos meses." });
    return null;
  }
  return { desde, hasta, hoy };
}

function soloGerencia(req, res) {
  if (!esGerencia(req.employee)) {
    res.status(403).json({ error: "La bitácora del equipo es solo para la gerencia." });
    return false;
  }
  return true;
}

/** GET /api/bitacora/equipo?desde&hasta&persona&cliente — toda la bitácora. Solo gerencia. */
export async function equipoHandler(req, res) {
  if (!soloGerencia(req, res)) return;
  const r = rango(req, res);
  if (!r) return;
  const db = getPool();
  const ahora = new Date();
  const params = [r.desde, r.hasta];
  let filtros = "";
  if (req.query.persona) {
    params.push(Number(req.query.persona) || 0);
    filtros += ` AND b.employee_id = $${params.length}`;
  }
  if (req.query.cliente) {
    params.push(Number(req.query.cliente) || 0);
    filtros += ` AND b.cliente_id = $${params.length}`;
  }
  const { rows } = await db.query(`${SELECT_BLOQUE} WHERE b.fecha BETWEEN $1::date AND $2::date ${filtros} ORDER BY b.fecha, e.nombre, b.inicio_en LIMIT ${LIMITE_FILAS}`, params);
  // El equipo que lleva bitácora y quien tenga registros en el rango (por ejemplo, historial importado).
  const { rows: gente } = await db.query(
    `SELECT id, nombre, rol FROM employees
     WHERE activo = true AND (rol = ANY($1::text[]) OR id IN (SELECT employee_id FROM bitacora WHERE fecha BETWEEN $2::date AND $3::date))
     ORDER BY nombre`,
    [ROLES_BITACORA, r.desde, r.hasta]
  );
  const { rows: marcas } = await db.query(`${SQL_MARCAS} WHERE (registrado_en AT TIME ZONE 'America/Bogota')::date BETWEEN $1::date AND $2::date`, [r.desde, r.hasta]);
  const porMarca = marcasPorDia(marcas);

  const vigentes = rows.filter((b) => !b.anulada_en);
  const quienes = req.query.persona ? gente.filter((g) => g.id === Number(req.query.persona)) : gente;
  const dias = [];
  const unDia = r.desde === r.hasta;
  // Cada fila: una persona en un día. Si se mira un solo día salen todas, para ver quién no registró.
  const fechas = new Set([...vigentes.map((b) => b.fecha_txt), ...[...porMarca.keys()].map((k) => k.split("|")[1])]);
  if (unDia) fechas.add(r.desde);
  for (const fecha of [...fechas].sort()) {
    for (const p of quienes) {
      const suyos = vigentes.filter((b) => b.employee_id === p.id && b.fecha_txt === fecha);
      const m = porMarca.get(`${p.id}|${fecha}`);
      if (!suyos.length && !m && !(unDia && fecha <= r.hoy)) continue;
      dias.push({
        empleadoId: p.id,
        empleadoNombre: p.nombre,
        fecha,
        ...calcularDia({ entrada: m?.entrada ?? null, salida: m?.salida ?? null, bloques: suyos.map((b) => ({ inicio: b.inicio_en, fin: b.fin_en })), esHoy: fecha === r.hoy, ahora }),
        bloques: suyos.length,
        pendientes: suyos.filter((b) => b.resultado === "pendiente").length,
      });
    }
  }
  res.json({
    desde: r.desde,
    hasta: r.hasta,
    bloques: rows.map((b) => publicBloque(b, ahora)),
    dias,
    personas: gente.map((g) => ({ id: g.id, nombre: g.nombre })),
    minutosHueco: MINUTOS_HUECO,
  });
}

/** GET /api/bitacora/analisis?mes=yyyy-mm — horas y rendimiento por cliente. Solo gerencia. */
export async function analisisHandler(req, res) {
  if (!soloGerencia(req, res)) return;
  const mes = req.query.mes ?? hoyBogota().slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) {
    res.status(400).json({ error: "Mes inválido." });
    return;
  }
  const db = getPool();
  const ahora = new Date();
  const { rows } = await db.query(
    `${SELECT_BLOQUE} WHERE to_char(b.fecha, 'YYYY-MM') = $1 AND b.anulada_en IS NULL`,
    [mes]
  );
  const { rows: clientes } = await db.query("SELECT id, nombre, honorarios_mensuales FROM clientes WHERE retirado_en IS NULL");
  const minutos = (b) => minutosDeBloque(b.inicio_en, b.fin_en, ahora);

  const porCliente = new Map();
  const porTipo = new Map();
  const porPersona = new Map();
  let internos = 0;
  for (const b of rows) {
    const m = minutos(b);
    porTipo.set(b.tipo, (porTipo.get(b.tipo) ?? 0) + m);
    const p = porPersona.get(b.employee_id) ?? { nombre: b.empleado_nombre, minutos: 0, dias: new Set() };
    p.minutos += m;
    p.dias.add(b.fecha_txt);
    porPersona.set(b.employee_id, p);
    if (b.cliente_id === null) {
      internos += m;
      continue;
    }
    const c = porCliente.get(b.cliente_id) ?? { minutos: 0, personas: new Map() };
    c.minutos += m;
    c.personas.set(b.empleado_nombre, (c.personas.get(b.empleado_nombre) ?? 0) + m);
    porCliente.set(b.cliente_id, c);
  }
  const filasCliente = clientes
    .map((c) => {
      const t = porCliente.get(c.id);
      const honorarios = c.honorarios_mensuales !== null && c.honorarios_mensuales !== undefined ? Number(c.honorarios_mensuales) : null;
      const min = t?.minutos ?? 0;
      return {
        clienteId: String(c.id),
        nombre: c.nombre,
        minutos: min,
        honorarios,
        // Lo que la firma recibe por cada hora que le dedica a este cliente.
        valorHora: honorarios && min > 0 ? Math.round(honorarios / (min / 60)) : null,
        personas: t ? [...t.personas].map(([nombre, m]) => ({ nombre, minutos: m })).sort((a, b) => b.minutos - a.minutos) : [],
      };
    })
    .filter((c) => c.minutos > 0)
    .sort((a, b) => b.minutos - a.minutos);
  res.json({
    mes,
    totalMin: rows.reduce((n, b) => n + minutos(b), 0),
    internosMin: internos,
    porCliente: filasCliente,
    porTipo: [...porTipo].map(([id, m]) => ({ id, nombre: TIPOS[id] ?? id, minutos: m })).sort((a, b) => b.minutos - a.minutos),
    porPersona: [...porPersona.values()]
      .map((p) => ({ nombre: p.nombre, minutos: p.minutos, dias: p.dias.size }))
      .sort((a, b) => b.minutos - a.minutos),
    sinHonorarios: filasCliente.filter((c) => !c.honorarios).length,
  });
}

/** Para el resumen diario de gerencia: horas registradas y pendientes por persona. */
export async function resumenBitacora(db, fecha, ahora = new Date()) {
  const { rows } = await db.query(
    `SELECT b.employee_id, b.inicio_en, b.fin_en, b.resultado FROM bitacora b WHERE b.fecha = $1::date AND b.anulada_en IS NULL`,
    [fecha]
  );
  const mapa = new Map();
  for (const b of rows) {
    const p = mapa.get(b.employee_id) ?? { minutos: 0, pendientes: 0, bloques: 0, sinTerminar: 0 };
    p.minutos += minutosDeBloque(b.inicio_en, b.fin_en, ahora);
    p.bloques += 1;
    if (!b.fin_en) p.sinTerminar += 1;
    if (b.resultado === "pendiente") p.pendientes += 1;
    mapa.set(b.employee_id, p);
  }
  return mapa;
}
