// Aplica (y deshace) las importaciones preparadas por importadores.mjs.
import { getPool, conTransaccion } from "../db.mjs";
import { conservarSoportes } from "../documentos.mjs";
import { exigirAprobador, registrarEvento } from "./acceso.mjs";
import { cargarCuentas } from "./catalogos.mjs";
import { siguienteNumero } from "./comprobantes.mjs";
import { ErrorContable, aDecimal, texto } from "./comun.mjs";
import { MAX_FILAS, TIPOS_IMPORTACION, preparar } from "./importadores.mjs";

// Una sola importación a la vez por cliente (evita cargar saldos dos veces).
const CANDADO = 7701;
const LOTE = 5000;

async function cargarContexto(db, clienteId) {
  const cuentas = await cargarCuentas(db, clienteId);
  const { rows: terceros } = await db.query("SELECT id, documento, nombre FROM contab_terceros WHERE cliente_id = $1", [clienteId]);
  const { rows: fechas } = await db.query(
    `SELECT to_char(MIN(fecha) FILTER (WHERE tipo = 'SI'), 'YYYY-MM-DD') AS saldos,
            to_char(MIN(fecha) FILTER (WHERE tipo <> 'SI'), 'YYYY-MM-DD') AS primero
     FROM contab_comprobantes WHERE cliente_id = $1 AND estado = 'contabilizado'`,
    [clienteId]
  );
  const { rows: importados } = await db.query(
    `SELECT to_char(fecha, 'YYYY-MM-DD') AS fecha, referencia FROM contab_comprobantes
     WHERE cliente_id = $1 AND tipo = 'IM' AND referencia IS NOT NULL`,
    [clienteId]
  );
  return {
    cuentas: new Map(cuentas.map((c) => [c.codigo, c])),
    terceros: new Map(terceros.map((t) => [t.documento, t])),
    fechaSaldos: fechas[0].saldos,
    primerMovimiento: fechas[0].primero,
    referencias: new Set(importados.map((r) => `${r.fecha}|${r.referencia}`)),
  };
}

async function insertarTerceros(tx, req, importacionId, terceros) {
  const ids = new Map();
  for (let i = 0; i < terceros.length; i += LOTE) {
    const lote = terceros.slice(i, i + LOTE);
    const columna = (campo) => lote.map((t) => t[campo] ?? null);
    const { rows } = await tx.query(
      `INSERT INTO contab_terceros
         (cliente_id, importacion_id, creado_por, tipo_documento, documento, dv, nombre, direccion, ciudad, correo, telefono)
       SELECT $1, $2, $3, u.* FROM unnest($4::text[], $5::text[], $6::text[], $7::text[], $8::text[], $9::text[], $10::text[], $11::text[]) AS u
       RETURNING id, documento`,
      [
        req.empresa.id,
        importacionId,
        req.employee.id,
        columna("tipoDocumento"),
        columna("documento"),
        columna("dv"),
        columna("nombre"),
        columna("direccion"),
        columna("ciudad"),
        columna("correo"),
        columna("telefono"),
      ]
    );
    for (const r of rows) ids.set(r.documento, r.id);
  }
  return ids;
}

async function insertarCuentas(tx, req, importacionId, cuentas) {
  for (let i = 0; i < cuentas.length; i += LOTE) {
    const lote = cuentas.slice(i, i + LOTE);
    await tx.query(
      `INSERT INTO contab_cuentas (cliente_id, importacion_id, creada_por, codigo, nombre, naturaleza, exige_tercero)
       SELECT $1, $2, $3, u.* FROM unnest($4::text[], $5::text[], $6::text[], $7::boolean[]) AS u`,
      [
        req.empresa.id,
        importacionId,
        req.employee.id,
        lote.map((c) => c.codigo),
        lote.map((c) => c.nombre),
        lote.map((c) => c.naturaleza),
        lote.map((c) => c.exigeTercero),
      ]
    );
  }
}

async function insertarComprobantes(tx, req, importacionId, comprobantes, idsTerceros) {
  const idsCuentas = new Map(
    (await tx.query("SELECT id, codigo FROM contab_cuentas WHERE cliente_id = $1", [req.empresa.id])).rows.map((c) => [c.codigo, c.id])
  );
  const lineas = [];
  const porTipo = new Map();
  for (const k of [...comprobantes].sort((a, b) => a.fecha.localeCompare(b.fecha))) {
    if (!porTipo.has(k.tipo)) porTipo.set(k.tipo, []);
    porTipo.get(k.tipo).push(k);
  }
  for (const [tipo, lista] of porTipo) {
    let numero = await siguienteNumero(tx, req.empresa.id, tipo, lista.length);
    for (const k of lista) {
      const { rows } = await tx.query(
        `INSERT INTO contab_comprobantes
           (cliente_id, tipo, numero, fecha, descripcion, referencia, estado, importacion_id, creado_por, contabilizado_por, contabilizado_en,
            fuente_codigo, fuente_nombre, documento)
         VALUES ($1,$2,$3,$4,$5,$6,'contabilizado',$7,$8,$8,now(),$9,$10,$11) RETURNING id`,
        [
          req.empresa.id, tipo, numero++, k.fecha, k.descripcion, k.referencia, importacionId, req.employee.id,
          k.fuenteCodigo ?? null, k.fuenteNombre ?? null, k.documento ?? null,
        ]
      );
      k.lineas.forEach((l, i) => lineas.push({ ...l, comprobanteId: rows[0].id, linea: i + 1 }));
    }
  }
  for (let i = 0; i < lineas.length; i += LOTE) {
    const lote = lineas.slice(i, i + LOTE);
    await tx.query(
      `INSERT INTO contab_movimientos (comprobante_id, linea, cuenta_id, tercero_id, descripcion, documento_ref, debito, credito, valor_base)
       SELECT * FROM unnest($1::int[], $2::int[], $3::int[], $4::int[], $5::text[], $6::text[], $7::numeric[], $8::numeric[], $9::numeric[])`,
      [
        lote.map((l) => l.comprobanteId),
        lote.map((l) => l.linea),
        lote.map((l) => idsCuentas.get(l.codigo)),
        lote.map((l) => (l.terceroDocumento ? idsTerceros.get(l.terceroDocumento) : null)),
        lote.map((l) => l.descripcion),
        lote.map((l) => l.documentoRef),
        lote.map((l) => aDecimal(l.debito)),
        lote.map((l) => aDecimal(l.credito)),
        lote.map((l) => (l.valorBase ? aDecimal(l.valorBase) : null)),
      ]
    );
  }
}

function leerPeticion(body) {
  const { tipo, filas } = body ?? {};
  if (!TIPOS_IMPORTACION.includes(tipo)) throw new ErrorContable(400, "Elige qué vas a importar.");
  if (!Array.isArray(filas) || !filas.length) throw new ErrorContable(400, "El archivo no tiene filas.");
  if (filas.length > MAX_FILAS) {
    throw new ErrorContable(400, `Son demasiadas filas (máximo ${MAX_FILAS.toLocaleString("es-CO")}). Divide el archivo por periodos.`);
  }
  if (!filas.every((f) => f && typeof f === "object" && Number.isInteger(f.fila))) {
    throw new ErrorContable(400, "El formato de las filas no es válido.");
  }
  return { tipo, filas, opciones: body.opciones ?? {} };
}

/** Lo que ve la persona antes de confirmar. */
function vistaPrevia(resultado) {
  const muestra = (resultado.comprobantes ?? [])
    .flatMap((k) => k.lineas.map((l) => ({ ...l, fecha: k.fecha, referencia: k.referencia })))
    .slice(0, 20)
    .map((l) => ({
      fila: l.fila,
      fecha: l.fecha,
      referencia: l.referencia ?? "",
      cuenta: l.codigo,
      tercero: l.terceroDocumento ?? "",
      debito: l.debito / 100,
      credito: l.credito / 100,
    }));
  const resumen = { ...resultado.resumen };
  if (!resumen.cuentasNuevas) delete resumen.cuentasNuevas;
  for (const campo of ["debitos", "creditos"]) if (campo in resumen) resumen[campo] /= 100;
  return {
    errores: resultado.errores,
    avisos: resultado.avisos,
    mensajesOmitidos: resultado.mensajesOmitidos,
    resumen,
    muestra,
    muestraCuentas: (resultado.cuentas ?? []).slice(0, 20),
    muestraTerceros: (resultado.terceros ?? []).slice(0, 20),
  };
}

/** POST .../importar — con aplicar=false solo revisa; con true, carga todo o nada. */
export async function importar(req, res) {
  const { tipo, filas, opciones } = leerPeticion(req.body);
  if (req.body.aplicar !== true) {
    const contexto = await cargarContexto(getPool(), req.empresa.id);
    res.json({ aplicada: false, ...vistaPrevia(preparar(tipo, filas, contexto, opciones)) });
    return;
  }
  if (tipo !== "terceros") exigirAprobador(req);

  const resultado = await conTransaccion(async (tx) => {
    await tx.query("SELECT pg_advisory_xact_lock($1, $2)", [CANDADO, req.empresa.id]);
    const preparado = preparar(tipo, filas, await cargarContexto(tx, req.empresa.id), opciones);
    if (preparado.errores.length) {
      throw new ErrorContable(400, "La importación tiene errores. Vuelve a revisar el archivo.", preparado.errores);
    }
    const vista = vistaPrevia(preparado);
    const { rows } = await tx.query(
      `INSERT INTO contab_importaciones (cliente_id, tipo, origen, archivo_nombre, resumen, creada_por)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [
        req.empresa.id,
        tipo,
        texto(req.body.origen).slice(0, 60) || null,
        texto(req.body.archivoNombre).slice(0, 200) || null,
        JSON.stringify(vista.resumen),
        req.employee.id,
      ]
    );
    const importacionId = rows[0].id;
    if (preparado.cuentas?.length) await insertarCuentas(tx, req, importacionId, preparado.cuentas);
    const idsTerceros = new Map(
      (await tx.query("SELECT id, documento FROM contab_terceros WHERE cliente_id = $1", [req.empresa.id])).rows.map((t) => [t.documento, t.id])
    );
    if (preparado.terceros) {
      for (const [doc, id] of await insertarTerceros(tx, req, importacionId, preparado.terceros)) idsTerceros.set(doc, id);
    }
    if (preparado.comprobantes) await insertarComprobantes(tx, req, importacionId, preparado.comprobantes, idsTerceros);
    await registrarEvento(tx, req.empresa.id, null, req.employee.id, "importacion", `${tipo}: ${texto(req.body.archivoNombre).slice(0, 120)}`);
    return { ...vista, importacionId: String(importacionId) };
  });
  res.status(201).json({ aplicada: true, ...resultado });
}

export async function listarImportaciones(req, res) {
  const { rows } = await getPool().query(
    `SELECT i.*, ec.nombre AS creada_por_nombre, ed.nombre AS deshecha_por_nombre
     FROM contab_importaciones i
     LEFT JOIN employees ec ON ec.id = i.creada_por
     LEFT JOIN employees ed ON ed.id = i.deshecha_por
     WHERE i.cliente_id = $1 ORDER BY i.creada_en DESC, i.id DESC LIMIT 100`,
    [req.empresa.id]
  );
  res.json({
    importaciones: rows.map((r) => ({
      id: String(r.id),
      tipo: r.tipo,
      origen: r.origen ?? "",
      archivoNombre: r.archivo_nombre ?? "",
      resumen: r.resumen ?? {},
      estado: r.estado,
      creadaPorNombre: r.creada_por_nombre ?? null,
      creadaEn: r.creada_en.toISOString(),
      deshechaPorNombre: r.deshecha_por_nombre ?? null,
      deshechaEn: r.deshecha_en ? r.deshecha_en.toISOString() : null,
    })),
  });
}

export async function deshacerImportacion(req, res) {
  exigirAprobador(req);
  const id = Number(req.params.id) || 0;
  await conTransaccion(async (tx) => {
    await tx.query("SELECT pg_advisory_xact_lock($1, $2)", [CANDADO, req.empresa.id]);
    const { rows } = await tx.query("SELECT * FROM contab_importaciones WHERE id = $1 AND cliente_id = $2 FOR UPDATE", [id, req.empresa.id]);
    const importacion = rows[0];
    if (!importacion) throw new ErrorContable(404, "Importación no encontrada.");
    if (importacion.estado !== "aplicada") throw new ErrorContable(409, "Esta importación ya se había deshecho.");

    const hay = async (sql) => (await tx.query(sql, [id])).rows[0] !== undefined;
    if (await hay("SELECT 1 FROM contab_comprobantes WHERE importacion_id = $1 AND reversado_por IS NOT NULL LIMIT 1")) {
      throw new ErrorContable(409, "Algún comprobante de esta importación ya fue reversado: no se puede deshacer completa.");
    }
    if (
      importacion.tipo === "cuentas" &&
      (await hay(
        "SELECT 1 FROM contab_movimientos m JOIN contab_cuentas c ON c.id = m.cuenta_id WHERE c.importacion_id = $1 LIMIT 1"
      ))
    ) {
      throw new ErrorContable(409, "Ya hay movimientos en cuentas de esta importación. Deshaz primero los comprobantes.");
    }
    if (
      importacion.tipo === "terceros" &&
      (await hay(
        "SELECT 1 FROM contab_movimientos m JOIN contab_terceros t ON t.id = m.tercero_id WHERE t.importacion_id = $1 LIMIT 1"
      ))
    ) {
      throw new ErrorContable(409, "Ya hay movimientos con terceros de esta importación. Deshaz primero los comprobantes.");
    }

    const { rows: porBorrar } = await tx.query("SELECT id FROM contab_comprobantes WHERE importacion_id = $1", [id]);
    await conservarSoportes(tx, porBorrar.map((r) => r.id), "Soporte de un comprobante de una importación deshecha");
    await tx.query("DELETE FROM contab_comprobantes WHERE importacion_id = $1", [id]);
    await tx.query("DELETE FROM contab_cuentas WHERE importacion_id = $1", [id]);
    // Los terceros que ya se usan en otros comprobantes se conservan.
    await tx.query(
      `DELETE FROM contab_terceros t WHERE t.importacion_id = $1
         AND NOT EXISTS (SELECT 1 FROM contab_movimientos m WHERE m.tercero_id = t.id)`,
      [id]
    );
    await tx.query(
      "UPDATE contab_importaciones SET estado = 'deshecha', deshecha_por = $2, deshecha_en = now() WHERE id = $1",
      [id, req.employee.id]
    );
    await registrarEvento(tx, req.empresa.id, null, req.employee.id, "importacion_deshecha", `${importacion.tipo}: ${importacion.archivo_nombre ?? ""}`);
  });
  res.json({ ok: true });
}

export async function listarPlantillas(_req, res) {
  const { rows } = await getPool().query("SELECT id, tipo, nombre, config FROM contab_plantillas ORDER BY nombre ASC");
  res.json({ plantillas: rows.map((r) => ({ id: String(r.id), tipo: r.tipo, nombre: r.nombre, config: r.config })) });
}

/** Guarda (o reemplaza) cómo se leen los archivos de un software. */
export async function guardarPlantilla(req, res) {
  const { tipo, config } = req.body ?? {};
  const nombre = texto(req.body?.nombre).slice(0, 80);
  if (!TIPOS_IMPORTACION.includes(tipo)) throw new ErrorContable(400, "Tipo de plantilla inválido.");
  if (nombre.length < 2) throw new ErrorContable(400, "Ponle un nombre a la plantilla.");
  const serializada = JSON.stringify(config ?? null);
  if (!config || typeof config !== "object" || serializada.length > 5000) throw new ErrorContable(400, "Configuración inválida.");
  await getPool().query(
    `INSERT INTO contab_plantillas (tipo, nombre, config, actualizada_por) VALUES ($1,$2,$3,$4)
     ON CONFLICT (tipo, nombre) DO UPDATE SET config = EXCLUDED.config, actualizada_por = EXCLUDED.actualizada_por, actualizada_en = now()`,
    [tipo, nombre, serializada, req.employee.id]
  );
  await listarPlantillas(req, res);
}
