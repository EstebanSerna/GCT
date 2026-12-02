// Clientes de la firma: quién los ve, su ficha, alta y retiro, y los soportes
// de sus obligaciones. Un cliente no se borra: se retira y se puede reactivar.
import { conTransaccion, getPool } from "./db.mjs";
import { puedeAcceder } from "./contabilidad/acceso.mjs";
import { digitoVerificacion } from "./contabilidad/comun.mjs";
import { fechaValida } from "./fechas.mjs";
import { esGerencia, veHonorarios } from "./roles.mjs";
import { subirArchivo } from "./storage.mjs";
import { esEmailValido } from "./validation.mjs";

const ESTADOS_OBLIGACION = ["pendiente", "presentado", "pagado"];
const ESTADOS_QUE_EXIGEN_SOPORTE = ["presentado", "pagado"];
const TAMANO_MAXIMO_ARCHIVO = 50 * 1024 * 1024; // 50 MB
const TIPOS_PERMITIDOS = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp"]);
const MINIMO_MOTIVO = 5;

const SELECT_CLIENTE = `
  SELECT c.*, to_char(c.contacto_fecha_nacimiento, 'YYYY-MM-DD') AS nacimiento_txt,
         to_char(c.cliente_desde, 'YYYY-MM-DD') AS desde_txt,
         er.nombre AS responsable_nombre, er.coordinador_id AS responsable_coordinador_id, er.reservada AS responsable_reservada,
         ev.nombre AS revisor_nombre, ev.coordinador_id AS revisor_coordinador_id, ev.reservada AS revisor_reservada,
         ep.nombre AS retirado_por_nombre
  FROM clientes c
  LEFT JOIN employees er ON er.id = c.responsable_id
  LEFT JOIN employees ev ON ev.id = c.revisor_id
  LEFT JOIN employees ep ON ep.id = c.retirado_por`;

function publicCliente(row, employee) {
  return {
    id: String(row.id),
    nombre: row.nombre,
    nit: row.nit ?? "",
    tipoPersona: row.tipo_persona ?? "juridica",
    regimen: row.regimen ?? "",
    ciudad: row.ciudad ?? "",
    contacto: {
      nombre: row.contacto_nombre ?? "",
      telefono: row.contacto_telefono ?? "",
      correo: row.contacto_correo ?? "",
      fechaNacimiento: row.nacimiento_txt ?? "",
    },
    clienteDesde: row.desde_txt ?? "",
    responsableId: row.responsable_id !== null ? String(row.responsable_id) : null,
    responsableNombre: row.responsable_nombre ?? null,
    revisorId: row.revisor_id !== null ? String(row.revisor_id) : null,
    revisorNombre: row.revisor_nombre ?? null,
    // Los honorarios solo salen del servidor para gerencia y líderes de equipo.
    honorariosMensuales: veHonorarios(employee) ? Number(row.honorarios_mensuales ?? 0) : null,
    estadoCartera: row.estado_cartera,
    notas: row.notas ?? "",
    retiro: row.retirado_en
      ? { en: row.retirado_en.toISOString(), motivo: row.retiro_motivo ?? "", por: row.retirado_por_nombre ?? null }
      : null,
    /** true si la cuenta lleva este cliente (o es gerencia). */
    acceso: puedeAcceder(employee, row),
  };
}

export function publicObligacion(row) {
  return {
    id: String(row.id),
    clienteId: String(row.cliente_id),
    tipo: row.tipo,
    obligacion: row.obligacion,
    vencimiento: row.vencimiento.toISOString().slice(0, 10),
    estado: row.estado,
    documentos: [],
  };
}

function publicDocumento(row) {
  return {
    id: String(row.id),
    clienteId: String(row.cliente_id),
    obligacionId: row.obligacion_id !== null ? String(row.obligacion_id) : null,
    nombreArchivo: row.nombre_archivo,
    tipoMime: row.tipo_mime,
    tamanoBytes: row.tamano_bytes,
    subidoPor: row.subido_por !== null ? String(row.subido_por) : null,
    subidoEn: row.subido_en.toISOString(),
  };
}

/** Obligaciones con sus soportes. */
export async function conDocumentos(db, obligaciones) {
  const ids = obligaciones.map((o) => o.id);
  const { rows } = ids.length ? await db.query("SELECT * FROM documentos WHERE obligacion_id = ANY($1::int[])", [ids]) : { rows: [] };
  return obligaciones.map((o) => ({ ...publicObligacion(o), documentos: rows.filter((d) => d.obligacion_id === o.id).map(publicDocumento) }));
}

/** GET /api/clientes — gerencia: todos, incluidos los retirados. Líder de
 * equipo: todos los activos (necesita visión completa de la firma).
 * Contador/auxiliar: los activos donde es responsable o revisor. */
export async function listHandler(req, res) {
  const db = getPool();
  const { rows } = await db.query(`${SELECT_CLIENTE} ORDER BY c.nombre ASC`);
  const visibles = esGerencia(req.employee)
    ? rows
    : rows.filter((r) => !r.retirado_en && (puedeAcceder(req.employee, r)));

  const clienteIds = visibles.map((r) => r.id);
  const { rows: obligaciones } = clienteIds.length
    ? await db.query("SELECT * FROM obligaciones WHERE cliente_id = ANY($1::int[]) AND anulada_en IS NULL ORDER BY vencimiento ASC, id ASC", [clienteIds])
    : { rows: [] };
  const porCliente = new Map();
  for (const o of await conDocumentos(db, obligaciones)) {
    if (!porCliente.has(o.clienteId)) porCliente.set(o.clienteId, []);
    porCliente.get(o.clienteId).push(o);
  }

  res.json({
    clientes: visibles.map((row) => ({ ...publicCliente(row, req.employee), obligaciones: porCliente.get(String(row.id)) ?? [] })),
  });
}

export async function obligacionConPermiso(db, id, employee) {
  const { rows } = await db.query(
    `SELECT o.*, c.responsable_id, c.revisor_id, c.retirado_en,
            er.coordinador_id AS responsable_coordinador_id, er.reservada AS responsable_reservada, ev.coordinador_id AS revisor_coordinador_id, ev.reservada AS revisor_reservada
     FROM obligaciones o
     JOIN clientes c ON c.id = o.cliente_id
     LEFT JOIN employees er ON er.id = c.responsable_id
     LEFT JOIN employees ev ON ev.id = c.revisor_id
     WHERE o.id = $1`,
    [id]
  );
  const obligacion = rows[0];
  if (!obligacion) return { error: 404, mensaje: "Obligación no encontrada." };
  if (!puedeAcceder(employee, obligacion)) {
    return { error: 403, mensaje: "No tienes permisos para modificar esta obligación." };
  }
  return { obligacion };
}

/** PATCH /api/obligaciones/:id — solo para volver a "pendiente" (deshacer un
 * error). Marcar como presentado/pagado exige subir el soporte — ver
 * POST /api/obligaciones/:id/soporte. */
export async function actualizarObligacionHandler(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "ID inválido." });
    return;
  }

  const { estado } = req.body ?? {};
  if (!ESTADOS_OBLIGACION.includes(estado)) {
    res.status(400).json({ error: "Estado inválido." });
    return;
  }
  if (ESTADOS_QUE_EXIGEN_SOPORTE.includes(estado)) {
    res.status(400).json({ error: "Para marcarla como presentada o pagada hay que adjuntar el soporte." });
    return;
  }

  const db = getPool();
  const { error, mensaje, obligacion } = await obligacionConPermiso(db, id, req.employee);
  if (error) {
    res.status(error).json({ error: mensaje });
    return;
  }
  if (obligacion.anulada_en) {
    res.status(409).json({ error: "La obligación está anulada." });
    return;
  }

  const { rows: actualizadas } = await db.query(
    `UPDATE obligaciones SET estado = $1, actualizado_por = $2, actualizado_en = now() WHERE id = $3 RETURNING *`,
    [estado, req.employee.id, id]
  );
  await db.query("INSERT INTO obligacion_eventos (obligacion_id, employee_id, accion, detalle) VALUES ($1,$2,'estado',$3)", [
    id, req.employee.id, "Volvió a pendiente",
  ]);

  res.json({ obligacion: (await conDocumentos(db, actualizadas))[0] });
}

/** POST /api/obligaciones/:id/soporte — multipart: campos "estado"
 * (presentado|pagado) y "archivo". Sube el soporte al bucket, lo registra en
 * `documentos` y cambia el estado de la obligación — todo junto, porque el
 * uno no tiene sentido sin el otro. */
export async function subirSoporteHandler(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "ID inválido." });
    return;
  }

  const { estado } = req.body ?? {};
  if (!ESTADOS_QUE_EXIGEN_SOPORTE.includes(estado)) {
    res.status(400).json({ error: "Estado inválido — debe ser 'presentado' o 'pagado'." });
    return;
  }
  const archivo = req.file;
  if (!archivo) {
    res.status(400).json({ error: "Falta el archivo de soporte." });
    return;
  }
  if (archivo.size > TAMANO_MAXIMO_ARCHIVO || !TIPOS_PERMITIDOS.has(archivo.mimetype)) {
    res.status(400).json({ error: "El soporte debe ser PDF o una imagen (JPG, PNG, WEBP)." });
    return;
  }

  const db = getPool();
  const { error, mensaje, obligacion } = await obligacionConPermiso(db, id, req.employee);
  if (error) {
    res.status(error).json({ error: mensaje });
    return;
  }
  if (obligacion.anulada_en) {
    res.status(409).json({ error: "La obligación está anulada." });
    return;
  }

  const key = `obligaciones/${id}/${Date.now()}-${archivo.originalname.replace(/[^\w.-]+/g, "_")}`;
  await subirArchivo(key, archivo.buffer, archivo.mimetype);

  const { rows: docRows } = await db.query(
    `INSERT INTO documentos (cliente_id, obligacion_id, nombre_archivo, storage_key, tipo_mime, tamano_bytes, subido_por)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
    [obligacion.cliente_id, id, archivo.originalname, key, archivo.mimetype, archivo.size, req.employee.id]
  );

  const { rows: actualizadas } = await db.query(
    `UPDATE obligaciones SET estado = $1, actualizado_por = $2, actualizado_en = now() WHERE id = $3 RETURNING *`,
    [estado, req.employee.id, id]
  );
  await db.query("INSERT INTO obligacion_eventos (obligacion_id, employee_id, accion, detalle) VALUES ($1,$2,'estado',$3)", [
    id, req.employee.id, `Marcada como ${estado} con soporte ${archivo.originalname}`,
  ]);

  const publica = publicObligacion(actualizadas[0]);
  publica.documentos = [publicDocumento(docRows[0])];
  res.json({ obligacion: publica });
}

/** "900.123.456 - 8" → "900123456-8", comprobando el dígito de verificación. */
function leerNit(valor) {
  const limpio = String(valor ?? "").replace(/[\s.]/g, "");
  const partes = limpio.match(/^(\d{5,15})(?:-(\d))?$/);
  if (!partes) return { error: "Escribe el NIT o documento solo con números (el dígito de verificación va después de un guion)." };
  const [, numero, dv] = partes;
  if (dv !== undefined && digitoVerificacion(numero) !== dv) {
    return { error: `El dígito de verificación no corresponde: para ${numero} es ${digitoVerificacion(numero)}.` };
  }
  return { nit: limpio };
}

// Campos de la ficha: nombre que envía la pantalla → columna.
// Los básicos los corrigen las cuentas autorizadas; el resto, solo gerencia.
const BASICOS = { nombre: "nombre", nit: "nit", regimen: "regimen", ciudad: "ciudad" };
const DE_GERENCIA = {
  tipoPersona: "tipo_persona",
  contactoNombre: "contacto_nombre",
  contactoTelefono: "contacto_telefono",
  contactoCorreo: "contacto_correo",
  contactoFechaNacimiento: "contacto_fecha_nacimiento",
  clienteDesde: "cliente_desde",
  honorarios: "honorarios_mensuales",
  estadoCartera: "estado_cartera",
  responsableId: "responsable_id",
  revisorId: "revisor_id",
};
const COLUMNAS = { ...BASICOS, ...DE_GERENCIA };
const LARGOS = { nombre: 200, nit: 20, regimen: 120, ciudad: 80, contactoNombre: 160, contactoTelefono: 60, contactoCorreo: 160 };

class ErrorFicha extends Error {
  constructor(mensaje, status = 400) {
    super(mensaje);
    this.status = status;
  }
}

/** Revisa un campo de la ficha y devuelve el valor que va a la base. */
async function leerCampo(db, campo, crudo) {
  let valor = String(crudo ?? "").trim();
  if (LARGOS[campo] && valor.length > LARGOS[campo]) throw new ErrorFicha(`El campo ${campo} es demasiado largo.`);
  if (campo === "nombre") {
    if (valor.length < 3) throw new ErrorFicha("Escribe el nombre del cliente.");
    return valor;
  }
  if (campo === "nit") {
    const { nit, error } = leerNit(valor);
    if (error) throw new ErrorFicha(error);
    return nit;
  }
  if (campo === "tipoPersona") {
    if (!["natural", "juridica"].includes(valor)) throw new ErrorFicha("Escoge si es persona natural o jurídica.");
    return valor;
  }
  if (campo === "estadoCartera") {
    if (!["al_dia", "en_mora"].includes(valor)) throw new ErrorFicha("Estado de cartera inválido.");
    return valor;
  }
  if (!valor) return null;
  if (campo === "contactoCorreo" && !esEmailValido(valor)) throw new ErrorFicha("El correo del contacto no es válido.");
  if (campo === "contactoFechaNacimiento" || campo === "clienteDesde") {
    if (!fechaValida(valor) || valor < "1900-01-01") throw new ErrorFicha("Revisa las fechas de la ficha.");
    return valor;
  }
  if (campo === "honorarios") {
    const n = Number(valor);
    if (!Number.isFinite(n) || n < 0 || n > 1e12) throw new ErrorFicha("Escribe los honorarios solo con números.");
    return Math.round(n);
  }
  if (campo === "responsableId" || campo === "revisorId") {
    const id = Number(valor);
    const { rows } = Number.isInteger(id)
      ? await db.query("SELECT 1 FROM employees WHERE id = $1 AND activo = true AND rol IS NOT NULL AND rol <> 'super_admin'", [id])
      : { rows: [] };
    if (!rows[0]) throw new ErrorFicha("Esa persona no está activa en el equipo.");
    return id;
  }
  return valor;
}

/**
 * Las empresas de un perfil reservado no se comparten: si quedan a cargo de esa
 * persona y de alguien más del equipo, el equipo (y su líder) las vería y sabría
 * que la persona está en la plataforma. Devuelve el aviso, o null si todo está bien.
 */
async function avisoDeReservada(db, responsableId, revisorId) {
  const ids = [responsableId, revisorId].filter((x) => x !== null && x !== undefined);
  if (!ids.length) return null;
  const { rows } = await db.query("SELECT id, reservada FROM employees WHERE id = ANY($1)", [ids]);
  if (rows.some((e) => e.reservada) && rows.some((e) => !e.reservada)) {
    return "Con un perfil reservado, la empresa se asigna solo a esa persona: quita al otro responsable o revisor para que el equipo no la vea.";
  }
  return null;
}

/** Dos clientes con el mismo NIT confundirían la carga de sus documentos. */
async function exigirNitLibre(db, nit, excepto = 0) {
  const numero = nit.split("-")[0];
  const { rows } = await db.query(
    "SELECT nombre, retirado_en FROM clientes WHERE id <> $1 AND split_part(regexp_replace(COALESCE(nit,''), '[^0-9-]', '', 'g'), '-', 1) = $2 LIMIT 1",
    [excepto, numero]
  );
  if (rows[0]) {
    throw new ErrorFicha(
      `Ese NIT ya está registrado en ${rows[0].nombre}${rows[0].retirado_en ? " (retirado: reactívalo en vez de crearlo de nuevo)" : ""}.`,
      409
    );
  }
}

const registrarCambio = (db, clienteId, employeeId, campo, antes, despues) =>
  db.query("INSERT INTO cliente_cambios (cliente_id, employee_id, campo, antes, despues) VALUES ($1,$2,$3,$4,$5)", [
    clienteId, employeeId, campo, antes === null ? "" : String(antes), despues === null ? "" : String(despues),
  ]);

function responderFicha(res, err) {
  if (!(err instanceof ErrorFicha)) throw err;
  res.status(err.status).json({ error: err.message });
}

async function clientePorId(db, id) {
  const { rows } = await db.query(`${SELECT_CLIENTE} WHERE c.id = $1`, [id]);
  return rows[0] ?? null;
}

/** POST /api/clientes — solo gerencia. */
export async function crearClienteHandler(req, res) {
  const db = getPool();
  try {
    const datos = { tipoPersona: "juridica", estadoCartera: "al_dia", ...req.body };
    const valores = {};
    for (const campo of Object.keys(COLUMNAS)) {
      if (datos[campo] === undefined && campo !== "nombre" && campo !== "nit") continue;
      valores[campo] = await leerCampo(db, campo, datos[campo]);
    }
    await exigirNitLibre(db, valores.nit);
    const aviso = await avisoDeReservada(db, valores.responsableId, valores.revisorId);
    if (aviso) throw new ErrorFicha(aviso);
    const campos = Object.keys(valores);
    const id = await conTransaccion(async (tx) => {
      // Las columnas salen de la lista fija de arriba, nunca de lo que envía el navegador.
      const { rows } = await tx.query(
        `INSERT INTO clientes (${campos.map((c) => COLUMNAS[c]).join(", ")}) VALUES (${campos.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING id`,
        campos.map((c) => valores[c])
      );
      await registrarCambio(tx, rows[0].id, req.employee.id, "creacion", null, valores.nombre);
      return rows[0].id;
    });
    res.status(201).json({ cliente: { ...publicCliente(await clientePorId(db, id), req.employee), obligaciones: [] } });
  } catch (err) {
    responderFicha(res, err);
  }
}

/** PATCH /api/clientes/:id/datos — las cuentas autorizadas corrigen nombre,
 * NIT, régimen o ciudad; gerencia cambia el resto de la ficha. */
export async function editarDatosClienteHandler(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "ID inválido." });
    return;
  }
  const enviados = Object.keys(COLUMNAS).filter((c) => req.body?.[c] !== undefined);
  const gerencia = esGerencia(req.employee);
  const sinPermiso =
    (!gerencia && !req.employee.editaClientes) ||
    (!req.employee.editaClientes && enviados.some((c) => c in BASICOS)) ||
    (!gerencia && enviados.some((c) => c in DE_GERENCIA));
  if (sinPermiso) {
    res.status(403).json({ error: "No tienes permiso para editar estos datos del cliente." });
    return;
  }
  const db = getPool();
  const actual = await clientePorId(db, id);
  if (!actual) {
    res.status(404).json({ error: "Cliente no encontrado." });
    return;
  }
  const textoActual = (campo) => {
    if (campo === "contactoFechaNacimiento") return actual.nacimiento_txt ?? "";
    if (campo === "clienteDesde") return actual.desde_txt ?? "";
    return String(actual[COLUMNAS[campo]] ?? "");
  };

  try {
    const cambios = [];
    for (const campo of enviados) {
      const crudo = String(req.body[campo] ?? "").trim();
      if (crudo === textoActual(campo)) continue;
      const valor = await leerCampo(db, campo, crudo);
      if (String(valor ?? "") === textoActual(campo)) continue;
      if (campo === "nit") await exigirNitLibre(db, valor, id);
      cambios.push([campo, textoActual(campo), valor]);
    }
    if (cambios.some(([campo]) => campo === "responsableId" || campo === "revisorId")) {
      const nuevo = (campo, columna) => cambios.find(([c]) => c === campo)?.[2] ?? actual[columna];
      const aviso = await avisoDeReservada(db, nuevo("responsableId", "responsable_id"), nuevo("revisorId", "revisor_id"));
      if (aviso) throw new ErrorFicha(aviso);
    }
    await conTransaccion(async (tx) => {
      for (const [campo, antes, despues] of cambios) {
        await tx.query(`UPDATE clientes SET ${COLUMNAS[campo]} = $1 WHERE id = $2`, [despues === "" ? null : despues, id]);
        await registrarCambio(tx, id, req.employee.id, COLUMNAS[campo], antes, despues);
      }
    });
  } catch (err) {
    responderFicha(res, err);
    return;
  }
  const cliente = publicCliente(await clientePorId(db, id), req.employee);
  res.json({ datos: { id: cliente.id, nombre: cliente.nombre, nit: cliente.nit, regimen: cliente.regimen, ciudad: cliente.ciudad }, cliente });
}

/** POST /api/clientes/:id/retiro y /reactivar — solo gerencia. */
function cambiarRetiro(retirar) {
  return async function (req, res) {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: "ID inválido." });
      return;
    }
    const motivo = String(req.body?.motivo ?? "").trim().slice(0, 500);
    if (retirar && motivo.length < MINIMO_MOTIVO) {
      res.status(400).json({ error: "Escribe por qué se retira el cliente." });
      return;
    }
    const db = getPool();
    const actual = await clientePorId(db, id);
    if (!actual) {
      res.status(404).json({ error: "Cliente no encontrado." });
      return;
    }
    if (Boolean(actual.retirado_en) === retirar) {
      res.status(409).json({ error: retirar ? "Ese cliente ya está retirado." : "Ese cliente está activo." });
      return;
    }
    await conTransaccion(async (tx) => {
      await tx.query(
        retirar
          ? "UPDATE clientes SET retirado_en = now(), retirado_por = $2, retiro_motivo = $3 WHERE id = $1"
          : "UPDATE clientes SET retirado_en = NULL, retirado_por = NULL, retiro_motivo = NULL WHERE id = $1",
        retirar ? [id, req.employee.id, motivo] : [id]
      );
      await registrarCambio(tx, id, req.employee.id, "estado", retirar ? "Activo" : "Retirado", retirar ? `Retirado: ${motivo}` : "Activo");
    });
    res.json({ cliente: { ...publicCliente(await clientePorId(db, id), req.employee), obligaciones: [] } });
  };
}
export const retirarClienteHandler = cambiarRetiro(true);
export const reactivarClienteHandler = cambiarRetiro(false);

/**
 * PATCH /api/clientes/:id — asigna responsable (digita) y/o revisor.
 * Gerencia: a cualquier persona del equipo. Líder de equipo: en cualquier
 * cliente activo, pero solo a sí misma o a las personas que coordina.
 */
export async function actualizarClienteHandler(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "ID inválido." });
    return;
  }

  const cambios = [];
  for (const [clave, columna] of [["responsableId", "responsable_id"], ["revisorId", "revisor_id"]]) {
    const valor = req.body?.[clave];
    if (valor === undefined) continue;
    if (valor !== null && !Number.isInteger(Number(valor))) {
      res.status(400).json({ error: `${clave} inválido.` });
      return;
    }
    cambios.push({ clave, columna, valor: valor === null ? null : Number(valor) });
  }
  if (!cambios.length) {
    res.status(400).json({ error: "Escoge a quién se asigna." });
    return;
  }

  const db = getPool();
  const cliente = await clientePorId(db, id);
  if (!cliente) {
    res.status(404).json({ error: "Cliente no encontrado." });
    return;
  }
  if (cliente.retirado_en && !esGerencia(req.employee)) {
    res.status(404).json({ error: "Cliente no encontrado." });
    return;
  }

  // Solo personas activas del equipo; una líder reparte entre ella y su gente.
  for (const { valor } of cambios) {
    if (valor === null) continue;
    const { rows } = await db.query("SELECT coordinador_id FROM employees WHERE id = $1 AND activo = true AND rol IS NOT NULL AND rol <> 'super_admin'", [valor]);
    if (!rows[0]) {
      res.status(400).json({ error: "Esa persona no está activa en el equipo." });
      return;
    }
    if (!esGerencia(req.employee) && valor !== req.employee.id && rows[0].coordinador_id !== req.employee.id) {
      res.status(403).json({ error: "Solo puedes asignar clientes a personas de tu propio equipo." });
      return;
    }
  }

  const final = (clave, columna) => (cambios.find((c) => c.clave === clave) ? cambios.find((c) => c.clave === clave).valor : cliente[columna]);
  const aviso = await avisoDeReservada(db, final("responsableId", "responsable_id"), final("revisorId", "revisor_id"));
  if (aviso) {
    res.status(400).json({ error: aviso });
    return;
  }

  await conTransaccion(async (tx) => {
    for (const { columna, valor } of cambios) {
      // "columna" sale de la lista fija de arriba, nunca de lo que envía el navegador.
      await tx.query(`UPDATE clientes SET ${columna} = $1 WHERE id = $2`, [valor, id]);
      await registrarCambio(tx, id, req.employee.id, columna, cliente[columna], valor);
    }
  });

  res.json({ cliente: { ...publicCliente(await clientePorId(db, id), req.employee), obligaciones: [] } });
}
