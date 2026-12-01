// Comprobantes contables. Ciclo: borrador → por revisar → contabilizado.
// Lo contabilizado no se edita ni se borra: se reversa con un comprobante nuevo.
import { getPool, conTransaccion } from "../db.mjs";
import { subirArchivo, urlDescarga } from "../storage.mjs";
import { conservarSoportes } from "../documentos.mjs";
import { exigirAprobador, registrarEvento } from "./acceso.mjs";
import { cargarCuentas } from "./catalogos.mjs";
import { ErrorContable, MAX_CENTAVOS, aCentavos, aDecimal, fechaValida, revisarLineas, texto } from "./comun.mjs";

// SI (saldos iniciales) e IM (importado) solo los crea el importador.
const TIPOS_MANUALES = ["NC", "CC", "CE", "RC", "FV"];
const ESTADOS = ["borrador", "por_revisar", "contabilizado"];
const TIPOS_SOPORTE = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp", "text/xml", "application/xml"]);
const LIMITE_LISTA = 500;

export async function siguienteNumero(db, clienteId, tipo, cuantos = 1) {
  const { rows } = await db.query(
    `INSERT INTO contab_consecutivos (cliente_id, tipo, ultimo) VALUES ($1,$2,$3)
     ON CONFLICT (cliente_id, tipo) DO UPDATE SET ultimo = contab_consecutivos.ultimo + $3
     RETURNING ultimo`,
    [clienteId, tipo, cuantos]
  );
  return rows[0].ultimo - cuantos + 1;
}

const SELECT_COMPROBANTE = `
  SELECT k.*, to_char(k.fecha, 'YYYY-MM-DD') AS fecha_txt,
         ec.nombre AS creado_por_nombre, ek.nombre AS contabilizado_por_nombre,
         COALESCE(t.debitos, 0) AS debitos, COALESCE(t.creditos, 0) AS creditos, COALESCE(t.lineas, 0)::int AS lineas_total
  FROM contab_comprobantes k
  LEFT JOIN employees ec ON ec.id = k.creado_por
  LEFT JOIN employees ek ON ek.id = k.contabilizado_por
  LEFT JOIN LATERAL (
    SELECT SUM(debito) AS debitos, SUM(credito) AS creditos, COUNT(*) AS lineas
    FROM contab_movimientos m WHERE m.comprobante_id = k.id
  ) t ON true`;

function publicComprobante(r) {
  return {
    id: String(r.id),
    tipo: r.tipo,
    numero: r.numero,
    fecha: r.fecha_txt,
    descripcion: r.descripcion,
    referencia: r.referencia ?? "",
    fuenteCodigo: r.fuente_codigo ?? "",
    fuenteNombre: r.fuente_nombre ?? "",
    documento: r.documento ?? "",
    estado: r.estado,
    reversaDe: r.reversa_de !== null ? String(r.reversa_de) : null,
    reversadoPor: r.reversado_por !== null ? String(r.reversado_por) : null,
    importado: r.importacion_id !== null,
    creadoPorNombre: r.creado_por_nombre ?? null,
    contabilizadoPorNombre: r.contabilizado_por_nombre ?? null,
    debitos: aCentavos(r.debitos) / 100,
    creditos: aCentavos(r.creditos) / 100,
    lineasTotal: r.lineas_total,
  };
}

export async function listarComprobantes(req, res) {
  const { estado, desde, hasta, tipo } = req.query;
  const params = [req.empresa.id];
  const donde = ["k.cliente_id = $1"];
  const filtro = (sql, valor) => {
    params.push(valor);
    donde.push(sql.replace("?", `$${params.length}`));
  };
  if (ESTADOS.includes(estado)) filtro("k.estado = ?", estado);
  if (fechaValida(desde)) filtro("k.fecha >= ?", desde);
  if (fechaValida(hasta)) filtro("k.fecha <= ?", hasta);
  if (typeof tipo === "string" && /^[A-Z]{2}$/.test(tipo)) filtro("k.tipo = ?", tipo);
  const { rows } = await getPool().query(
    `${SELECT_COMPROBANTE} WHERE ${donde.join(" AND ")}
     ORDER BY k.fecha DESC, k.id DESC LIMIT ${LIMITE_LISTA + 1}`,
    params
  );
  res.json({ comprobantes: rows.slice(0, LIMITE_LISTA).map(publicComprobante), hayMas: rows.length > LIMITE_LISTA });
}

async function detalle(db, clienteId, id) {
  const { rows } = await db.query(`${SELECT_COMPROBANTE} WHERE k.id = $1 AND k.cliente_id = $2`, [id, clienteId]);
  if (!rows[0]) throw new ErrorContable(404, "Comprobante no encontrado.");
  const lineas = await db.query(
    `SELECT m.*, c.codigo, c.nombre AS cuenta_nombre, t.documento AS tercero_documento, t.nombre AS tercero_nombre
     FROM contab_movimientos m
     JOIN contab_cuentas c ON c.id = m.cuenta_id
     LEFT JOIN contab_terceros t ON t.id = m.tercero_id
     WHERE m.comprobante_id = $1 ORDER BY m.linea, m.id`,
    [id]
  );
  const eventos = await db.query(
    `SELECT ev.accion, ev.detalle, ev.creado_en, e.nombre AS empleado_nombre
     FROM contab_eventos ev LEFT JOIN employees e ON e.id = ev.employee_id
     WHERE ev.comprobante_id = $1 ORDER BY ev.creado_en, ev.id`,
    [id]
  );
  const soportes = await db.query(
    "SELECT id, nombre_archivo, tamano_bytes FROM documentos WHERE comprobante_id = $1 ORDER BY id",
    [id]
  );
  return {
    ...publicComprobante(rows[0]),
    lineas: lineas.rows.map((m) => ({
      cuentaId: String(m.cuenta_id),
      codigo: m.codigo,
      cuentaNombre: m.cuenta_nombre,
      terceroId: m.tercero_id !== null ? String(m.tercero_id) : null,
      terceroDocumento: m.tercero_documento ?? "",
      terceroNombre: m.tercero_nombre ?? "",
      descripcion: m.descripcion ?? "",
      documentoRef: m.documento_ref ?? "",
      centroCosto: m.centro_costo ?? "",
      valorBase: aCentavos(m.valor_base) / 100,
      debito: aCentavos(m.debito) / 100,
      credito: aCentavos(m.credito) / 100,
    })),
    eventos: eventos.rows.map((e) => ({
      accion: e.accion,
      detalle: e.detalle ?? "",
      empleadoNombre: e.empleado_nombre ?? null,
      creadoEn: e.creado_en.toISOString(),
    })),
    soportes: soportes.rows.map((d) => ({ id: String(d.id), nombreArchivo: d.nombre_archivo, tamanoBytes: d.tamano_bytes })),
  };
}

export async function verComprobante(req, res) {
  res.json({ comprobante: await detalle(getPool(), req.empresa.id, Number(req.params.id) || 0) });
}

/** Valida la forma de lo que llega del navegador. Un borrador puede estar descuadrado. */
async function leerEntrada(db, clienteId, body) {
  const { tipo, fecha, lineas } = body ?? {};
  const descripcion = texto(body?.descripcion);
  if (!TIPOS_MANUALES.includes(tipo)) throw new ErrorContable(400, "Elige el tipo de comprobante.");
  if (!fechaValida(fecha)) throw new ErrorContable(400, "La fecha no es válida.");
  if (descripcion.length < 3 || descripcion.length > 300) {
    throw new ErrorContable(400, "Escribe una descripción (entre 3 y 300 caracteres).");
  }
  if (!Array.isArray(lineas) || lineas.length > 1000) throw new ErrorContable(400, "Revisa las líneas del comprobante.");

  const cuentas = new Map((await cargarCuentas(db, clienteId)).map((c) => [c.id, c]));
  const { rows: terceros } = await db.query("SELECT id FROM contab_terceros WHERE cliente_id = $1", [clienteId]);
  const idsTerceros = new Set(terceros.map((t) => t.id));

  const limpias = lineas.map((l, i) => {
    const cuentaId = Number(l?.cuentaId);
    const terceroId = l?.terceroId ? Number(l.terceroId) : null;
    const debito = aCentavos(l?.debito || 0);
    const credito = aCentavos(l?.credito || 0);
    if (!cuentas.has(cuentaId)) throw new ErrorContable(400, `Línea ${i + 1}: elige una cuenta del plan.`);
    if (terceroId !== null && !idsTerceros.has(terceroId)) throw new ErrorContable(400, `Línea ${i + 1}: el tercero no existe.`);
    for (const v of [debito, credito]) {
      if (!Number.isFinite(v) || v < 0 || v > MAX_CENTAVOS) throw new ErrorContable(400, `Línea ${i + 1}: valor inválido.`);
    }
    if (debito > 0 && credito > 0) throw new ErrorContable(400, `Línea ${i + 1}: usa débito o crédito, no ambos.`);
    const valorBase = aCentavos(l.valorBase || 0);
    if (!Number.isFinite(valorBase) || valorBase < 0 || valorBase > MAX_CENTAVOS) throw new ErrorContable(400, `Línea ${i + 1}: base inválida.`);
    return {
      cuentaId,
      terceroId,
      debito,
      credito,
      descripcion: texto(l.descripcion).slice(0, 300) || null,
      documentoRef: texto(l.documentoRef).slice(0, 60) || null,
      centroCosto: texto(l.centroCosto).slice(0, 60) || null,
      valorBase,
    };
  });
  return { tipo, fecha, descripcion, lineas: limpias, cuentas };
}

export async function guardarLineas(db, comprobanteId, lineas) {
  await db.query("DELETE FROM contab_movimientos WHERE comprobante_id = $1", [comprobanteId]);
  for (const [i, l] of lineas.entries()) {
    await db.query(
      `INSERT INTO contab_movimientos (comprobante_id, linea, cuenta_id, tercero_id, descripcion, documento_ref, centro_costo, debito, credito, valor_base)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        comprobanteId, i + 1, l.cuentaId, l.terceroId, l.descripcion, l.documentoRef, l.centroCosto,
        aDecimal(l.debito), aDecimal(l.credito), l.valorBase ? aDecimal(l.valorBase) : null,
      ]
    );
  }
}

export async function crearComprobante(req, res) {
  const id = await conTransaccion(async (tx) => {
    const entrada = await leerEntrada(tx, req.empresa.id, req.body);
    const { rows } = await tx.query(
      `INSERT INTO contab_comprobantes (cliente_id, tipo, fecha, descripcion, creado_por) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [req.empresa.id, entrada.tipo, entrada.fecha, entrada.descripcion, req.employee.id]
    );
    await guardarLineas(tx, rows[0].id, entrada.lineas);
    await registrarEvento(tx, req.empresa.id, rows[0].id, req.employee.id, "creado", null);
    return rows[0].id;
  });
  res.status(201).json({ comprobante: await detalle(getPool(), req.empresa.id, id) });
}

/** Bloquea la fila para que dos personas no cambien el mismo comprobante a la vez. */
async function bloquear(tx, clienteId, id) {
  const { rows } = await tx.query(
    `SELECT *, to_char(fecha, 'YYYY-MM-DD') AS fecha_txt FROM contab_comprobantes
     WHERE id = $1 AND cliente_id = $2 FOR UPDATE`,
    [id, clienteId]
  );
  if (!rows[0]) throw new ErrorContable(404, "Comprobante no encontrado.");
  return rows[0];
}

export async function actualizarComprobante(req, res) {
  const id = Number(req.params.id) || 0;
  await conTransaccion(async (tx) => {
    const actual = await bloquear(tx, req.empresa.id, id);
    if (actual.estado === "contabilizado") {
      throw new ErrorContable(409, "Un comprobante contabilizado no se edita: reversalo y crea uno nuevo.");
    }
    if (actual.estado === "por_revisar") exigirAprobador(req);
    const entrada = await leerEntrada(tx, req.empresa.id, req.body);
    await tx.query(
      "UPDATE contab_comprobantes SET tipo = $2, fecha = $3, descripcion = $4, actualizado_en = now() WHERE id = $1",
      [id, entrada.tipo, entrada.fecha, entrada.descripcion]
    );
    await guardarLineas(tx, id, entrada.lineas);
    await registrarEvento(tx, req.empresa.id, id, req.employee.id, "editado", null);
  });
  res.json({ comprobante: await detalle(getPool(), req.empresa.id, id) });
}

async function lineasGuardadas(tx, id) {
  const { rows } = await tx.query("SELECT * FROM contab_movimientos WHERE comprobante_id = $1 ORDER BY linea, id", [id]);
  return rows.map((m) => ({
    cuentaId: m.cuenta_id,
    terceroId: m.tercero_id,
    descripcion: m.descripcion,
    documentoRef: m.documento_ref,
    centroCosto: m.centro_costo,
    valorBase: aCentavos(m.valor_base),
    debito: aCentavos(m.debito),
    credito: aCentavos(m.credito),
  }));
}

async function exigirCuadrado(tx, clienteId, id) {
  const cuentas = new Map((await cargarCuentas(tx, clienteId)).map((c) => [c.id, c]));
  const errores = revisarLineas(await lineasGuardadas(tx, id), cuentas);
  if (errores.length) throw new ErrorContable(400, errores[0], errores);
}

async function reversar(tx, req, original) {
  const fecha = req.body?.fecha ?? original.fecha_txt;
  const motivo = texto(req.body?.motivo).slice(0, 200);
  if (!fechaValida(fecha)) throw new ErrorContable(400, "La fecha de la reversión no es válida.");
  if (fecha < original.fecha_txt) throw new ErrorContable(400, "La reversión no puede tener fecha anterior al comprobante original.");
  if (motivo.length < 3) throw new ErrorContable(400, "Explica por qué se reversa.");
  if (original.reversado_por !== null) throw new ErrorContable(409, "Este comprobante ya fue reversado.");
  if (original.reversa_de !== null) throw new ErrorContable(409, "Una reversión no se reversa: registra un comprobante nuevo.");
  if (original.tipo === "SI") throw new ErrorContable(409, "Los saldos iniciales se corrigen deshaciendo su importación.");

  const nombre = `${original.tipo}-${original.numero}`;
  const numero = await siguienteNumero(tx, req.empresa.id, original.tipo);
  const { rows } = await tx.query(
    `INSERT INTO contab_comprobantes
       (cliente_id, tipo, numero, fecha, descripcion, estado, reversa_de, creado_por, contabilizado_por, contabilizado_en,
        fuente_codigo, fuente_nombre, documento)
     VALUES ($1,$2,$3,$4,$5,'contabilizado',$6,$7,$7,now(),$8,$9,$10) RETURNING id`,
    [
      req.empresa.id, original.tipo, numero, fecha, `Reversión de ${nombre}: ${motivo}`.slice(0, 300), original.id, req.employee.id,
      original.fuente_codigo, original.fuente_nombre, original.documento,
    ]
  );
  const nuevoId = rows[0].id;
  await guardarLineas(
    tx,
    nuevoId,
    (await lineasGuardadas(tx, original.id)).map((l) => ({ ...l, debito: l.credito, credito: l.debito }))
  );
  await tx.query("UPDATE contab_comprobantes SET reversado_por = $2, actualizado_en = now() WHERE id = $1", [original.id, nuevoId]);
  await registrarEvento(tx, req.empresa.id, original.id, req.employee.id, "reversado", `Con ${original.tipo}-${numero}: ${motivo}`);
  await registrarEvento(tx, req.empresa.id, nuevoId, req.employee.id, "creado", `Reversión de ${nombre}`);
  return nuevoId;
}

async function contabilizar(tx, req, actual) {
  await exigirCuadrado(tx, req.empresa.id, actual.id);
  const { rows: saldos } = await tx.query(
    `SELECT to_char(fecha, 'YYYY-MM-DD') AS fecha FROM contab_comprobantes
     WHERE cliente_id = $1 AND tipo = 'SI' AND estado = 'contabilizado' LIMIT 1`,
    [req.empresa.id]
  );
  if (saldos[0] && actual.fecha_txt <= saldos[0].fecha) {
    throw new ErrorContable(409, `Hay saldos iniciales al ${saldos[0].fecha}: un comprobante con esa fecha o anterior quedaría contado dos veces.`);
  }
  const numero = await siguienteNumero(tx, req.empresa.id, actual.tipo);
  await tx.query(
    `UPDATE contab_comprobantes SET estado = 'contabilizado', numero = $2, contabilizado_por = $3,
       contabilizado_en = now(), actualizado_en = now() WHERE id = $1`,
    [actual.id, numero, req.employee.id]
  );
  await registrarEvento(tx, req.empresa.id, actual.id, req.employee.id, "contabilizado", `${actual.tipo}-${numero}`);
}

/** POST .../comprobantes/contabilizar — varios a la vez; cada uno se valida por separado. */
export async function contabilizarVarios(req, res) {
  exigirAprobador(req);
  const ids = req.body?.ids;
  if (!Array.isArray(ids) || !ids.length || ids.length > 500) throw new ErrorContable(400, "Elige los comprobantes.");
  let contabilizados = 0;
  const rechazados = [];
  for (const id of ids.map(Number)) {
    try {
      await conTransaccion(async (tx) => {
        const actual = await bloquear(tx, req.empresa.id, id || 0);
        if (actual.estado !== "por_revisar") throw new ErrorContable(409, "Ya no está por revisar.");
        await contabilizar(tx, req, actual);
      });
      contabilizados++;
    } catch (err) {
      if (!(err instanceof ErrorContable)) throw err;
      rechazados.push({ id: String(id), motivo: err.message });
    }
  }
  res.json({ contabilizados, rechazados });
}

/** POST .../comprobantes/:id/accion — enviar | devolver | contabilizar | descartar | reversar */
export async function accionComprobante(req, res) {
  const id = Number(req.params.id) || 0;
  const { accion } = req.body ?? {};
  const resultado = await conTransaccion(async (tx) => {
    const actual = await bloquear(tx, req.empresa.id, id);
    const exigirEstado = (...estados) => {
      if (!estados.includes(actual.estado)) throw new ErrorContable(409, "El comprobante ya cambió de estado. Actualiza la pantalla.");
    };
    const pasarA = async (estado) => {
      await tx.query("UPDATE contab_comprobantes SET estado = $2, actualizado_en = now() WHERE id = $1", [id, estado]);
    };

    if (accion === "enviar") {
      exigirEstado("borrador");
      await exigirCuadrado(tx, req.empresa.id, id);
      await pasarA("por_revisar");
      await registrarEvento(tx, req.empresa.id, id, req.employee.id, "enviado_a_revision", null);
      return id;
    }
    if (accion === "devolver") {
      exigirAprobador(req);
      exigirEstado("por_revisar");
      const motivo = texto(req.body?.motivo).slice(0, 300);
      if (motivo.length < 3) throw new ErrorContable(400, "Explica qué hay que corregir.");
      await pasarA("borrador");
      await registrarEvento(tx, req.empresa.id, id, req.employee.id, "devuelto", motivo);
      return id;
    }
    if (accion === "contabilizar") {
      exigirAprobador(req);
      exigirEstado("borrador", "por_revisar");
      await contabilizar(tx, req, actual);
      return id;
    }
    if (accion === "descartar") {
      exigirEstado("borrador", "por_revisar");
      if (actual.estado === "por_revisar") exigirAprobador(req);
      const { rows } = await tx.query("SELECT 1 FROM documentos WHERE comprobante_id = $1 LIMIT 1", [id]);
      if (rows[0]) exigirAprobador(req);
      await registrarEvento(tx, req.empresa.id, null, req.employee.id, "borrador_descartado", `${actual.tipo} ${actual.fecha_txt}: ${actual.descripcion}`);
      await conservarSoportes(tx, [id], `Soporte de un borrador descartado: ${actual.descripcion}`.slice(0, 300));
      await tx.query("DELETE FROM contab_comprobantes WHERE id = $1", [id]);
      return null;
    }
    if (accion === "reversar") {
      exigirAprobador(req);
      exigirEstado("contabilizado");
      return reversar(tx, req, actual);
    }
    throw new ErrorContable(400, "Acción inválida.");
  });
  res.json({ comprobante: resultado === null ? null : await detalle(getPool(), req.empresa.id, resultado) });
}

export async function subirSoporteComprobante(req, res) {
  const id = Number(req.params.id) || 0;
  const archivo = req.file;
  if (!archivo) throw new ErrorContable(400, "Falta el archivo de soporte.");
  if (!TIPOS_SOPORTE.has(archivo.mimetype)) throw new ErrorContable(400, "El soporte debe ser PDF, XML o imagen (JPG, PNG, WEBP).");
  const db = getPool();
  const { rows } = await db.query("SELECT id FROM contab_comprobantes WHERE id = $1 AND cliente_id = $2", [id, req.empresa.id]);
  if (!rows[0]) throw new ErrorContable(404, "Comprobante no encontrado.");
  const key = `contabilidad/${req.empresa.id}/${id}/${Date.now()}-${archivo.originalname.replace(/[^\w.-]+/g, "_")}`;
  await subirArchivo(key, archivo.buffer, archivo.mimetype);
  await db.query(
    `INSERT INTO documentos (cliente_id, comprobante_id, nombre_archivo, storage_key, tipo_mime, tamano_bytes, subido_por)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [req.empresa.id, id, archivo.originalname, key, archivo.mimetype, archivo.size, req.employee.id]
  );
  await registrarEvento(db, req.empresa.id, id, req.employee.id, "soporte_adjunto", archivo.originalname);
  res.status(201).json({ comprobante: await detalle(db, req.empresa.id, id) });
}

export async function descargarSoporteComprobante(req, res) {
  const { rows } = await getPool().query(
    "SELECT * FROM documentos WHERE id = $1 AND cliente_id = $2 AND comprobante_id IS NOT NULL",
    [Number(req.params.id) || 0, req.empresa.id]
  );
  if (!rows[0]) throw new ErrorContable(404, "Documento no encontrado.");
  res.json({ url: await urlDescarga(rows[0].storage_key, rows[0].nombre_archivo) });
}
