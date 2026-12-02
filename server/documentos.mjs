// El archivo de documentos de cada cliente. Reúne lo que se sube directamente
// (token de la DIAN, RUT, declaraciones, extractos…) con los soportes de
// obligaciones, tareas y comprobantes. Nada se borra: se archiva.
import crypto from "node:crypto";
import { getPool } from "./db.mjs";
import { puedeAcceder, puedeAprobar } from "./contabilidad/acceso.mjs";
import { nitDeEmpresa } from "./contabilidad/facturas.mjs";
import { AREAS, nombreNormalizado, nombreSeguro, TIPOS, tipoDeFactura, tipoDeObligacion } from "./archivo.mjs";
import { enviarExpediente, MAXIMO_EXPEDIENTE } from "./expediente.mjs";
import { esGerencia, veHonorarios } from "./roles.mjs";
import { subirArchivo, urlDescarga } from "./storage.mjs";

export const MAXIMO_DOCUMENTO = 50 * 1024 * 1024; // 50 MB
const reservado = (tipo) => TIPOS.get(tipo)?.area.reservada === true;
// Lo que una oficina contable intercambia. Sin programas, macros ni páginas web.
const EXTENSIONES = new Set([
  "pdf", "jpg", "jpeg", "png", "webp", "tif", "tiff", "heic", "xlsx", "xls", "ods", "csv", "txt", "xml", "doc", "docx", "odt", "ppt", "pptx",
  "zip", "rar", "7z", "eml", "msg",
]);

const SELECT_DOCUMENTO = `
  SELECT d.*, e.nombre AS subido_por_nombre, c.nit AS cliente_nit,
         c.responsable_id, c.revisor_id, c.retirado_en,
         er.coordinador_id AS responsable_coordinador_id, er.reservada AS responsable_reservada, ev.coordinador_id AS revisor_coordinador_id, ev.reservada AS revisor_reservada,
         o.tipo AS obligacion_tipo, to_char(o.vencimiento, 'YYYY-MM-DD') AS obligacion_vence,
         t.titulo AS tarea_titulo, t.asignado_a AS tarea_asignado, t.creado_por AS tarea_creador,
         ta.coordinador_id AS tarea_coordinador
  FROM documentos d
  JOIN clientes c ON c.id = d.cliente_id
  LEFT JOIN employees e ON e.id = d.subido_por
  LEFT JOIN employees er ON er.id = c.responsable_id
  LEFT JOIN employees ev ON ev.id = c.revisor_id
  LEFT JOIN obligaciones o ON o.id = d.obligacion_id
  LEFT JOIN tareas t ON t.id = d.tarea_id
  LEFT JOIN employees ta ON ta.id = t.asignado_a`;

/** El archivo se ve si se puede entrar al cliente y, según de dónde venga, a eso en particular. */
function puedeVerDocumento(employee, d) {
  if (!puedeAcceder(employee, d)) return false;
  if (reservado(d.categoria) && !veHonorarios(employee)) return false;
  // Los archivos de una tarea siguen las reglas de la tarea.
  if (d.tarea_id !== null && !esGerencia(employee)) {
    const propia = d.tarea_asignado === employee.id;
    const dirige = employee.rol === "lider_equipo" && (d.tarea_creador === employee.id || d.tarea_coordinador === employee.id);
    if (!propia && !dirige) return false;
  }
  return true;
}

/** Los que se suben aquí se pueden reclasificar y archivar; los soportes pertenecen a su origen. */
const esPropio = (d) => d.obligacion_id === null && d.tarea_id === null && d.comprobante_id === null;

const origenDe = (d) => (d.obligacion_id !== null ? "obligacion" : d.tarea_id !== null ? "tarea" : d.comprobante_id !== null ? "comprobante" : "archivo");

/** Dónde va en el cuadro de clasificación y de qué periodo es. */
function ubicacion(d) {
  const origen = origenDe(d);
  const automatico =
    origen === "obligacion" ? tipoDeObligacion(d.obligacion_tipo) : origen === "comprobante" ? "comprobantes" : origen === "tarea" ? "tarea" : "otro";
  const tipo = TIPOS.has(d.categoria) ? d.categoria : automatico;
  // Los soportes sin periodo propio toman el de su obligación o el de la carga.
  const fecha = d.obligacion_vence ?? (origen === "archivo" ? null : d.subido_en.toISOString().slice(0, 10));
  const anio = TIPOS.get(tipo).area.permanente ? null : (d.anio ?? (fecha ? Number(fecha.slice(0, 4)) : d.subido_en.getFullYear()));
  const mes = anio === null ? null : (d.mes ?? (d.anio === null && fecha ? Number(fecha.slice(5, 7)) : null));
  return { origen, tipo, anio, mes };
}

function publicDocumento(d, employee) {
  const { origen, tipo, anio, mes } = ubicacion(d);
  return {
    id: String(d.id),
    nombre: d.nombre_archivo,
    nombreNormalizado: nombreNormalizado({ nit: d.cliente_nit, anio, mes, tipo, original: d.nombre_archivo }),
    tamanoBytes: d.tamano_bytes,
    origen,
    detalleOrigen: origen === "obligacion" ? `${d.obligacion_tipo} (vence ${d.obligacion_vence})` : origen === "tarea" ? d.tarea_titulo : "",
    categoria: tipo,
    area: TIPOS.get(tipo).area.id,
    anio,
    mes,
    descripcion: d.descripcion ?? "",
    subidoPor: d.subido_por_nombre ?? null,
    subidoEn: d.subido_en.toISOString(),
    archivado: d.archivado_en !== null,
    puedeArchivar: origen === "archivo" && (d.subido_por === employee.id || puedeAprobar(employee)),
  };
}

class ErrorDocumento extends Error {
  constructor(mensaje, status = 400) {
    super(mensaje);
    this.status = status;
  }
}

/** Categoría, periodo y descripción que escoge quien sube o corrige. */
function leerClasificacion(cuerpo, employee) {
  const categoria = String(cuerpo?.categoria ?? "otro");
  if (!TIPOS.has(categoria)) throw new ErrorDocumento("Escoge el tipo de documento.");
  if (reservado(categoria) && !veHonorarios(employee)) {
    throw new ErrorDocumento("Los contratos y honorarios los guarda gerencia o quien lidera el equipo.", 403);
  }
  const numero = (v, min, max, mensaje) => {
    if (v === undefined || v === null || v === "") return null;
    const n = Number(v);
    if (!Number.isInteger(n) || n < min || n > max) throw new ErrorDocumento(mensaje);
    return n;
  };
  const permanente = TIPOS.get(categoria).area.permanente;
  const anio = permanente ? null : numero(cuerpo?.anio, 1990, 2100, "El año no es válido.");
  const mes = permanente ? null : numero(cuerpo?.mes, 1, 12, "El mes no es válido.");
  // Lo que no es permanente se archiva siempre en un año.
  if (!permanente && anio === null) throw new ErrorDocumento("Escribe el año del documento.");
  const descripcion = String(cuerpo?.descripcion ?? "").trim();
  if (descripcion.length > 300) throw new ErrorDocumento("La descripción es demasiado larga.");
  return { categoria, anio, mes, descripcion: descripcion || null };
}

function manejar(handler) {
  return async function (req, res) {
    try {
      await handler(req, res);
    } catch (err) {
      if (!(err instanceof ErrorDocumento)) throw err;
      res.status(err.status).json({ error: err.message });
    }
  };
}

async function clienteConAcceso(db, req) {
  const id = Number(req.params.id);
  const { rows } = Number.isInteger(id)
    ? await db.query(
        `SELECT c.id, c.nombre, c.nit, c.responsable_id, c.revisor_id, c.retirado_en,
                er.coordinador_id AS responsable_coordinador_id, er.reservada AS responsable_reservada, ev.coordinador_id AS revisor_coordinador_id, ev.reservada AS revisor_reservada
         FROM clientes c
         LEFT JOIN employees er ON er.id = c.responsable_id
         LEFT JOIN employees ev ON ev.id = c.revisor_id
         WHERE c.id = $1`,
        [id]
      )
    : { rows: [] };
  if (!rows[0] || !puedeAcceder(req.employee, rows[0])) throw new ErrorDocumento("Cliente no encontrado.", 404);
  return rows[0];
}

async function documentoConAcceso(db, req) {
  const id = Number(req.params.id);
  const { rows } = Number.isInteger(id) ? await db.query(`${SELECT_DOCUMENTO} WHERE d.id = $1`, [id]) : { rows: [] };
  if (!rows[0]) throw new ErrorDocumento("Documento no encontrado.", 404);
  if (!puedeVerDocumento(req.employee, rows[0])) throw new ErrorDocumento("No tienes permisos para ver este documento.", 403);
  return rows[0];
}

/** Las facturas guardadas, cada archivo en su lugar del archivo (ventas o compras, año y mes). */
async function facturasDe(db, cliente) {
  const { rows } = await db.query(
    `SELECT f.*, to_char(f.fecha, 'YYYY-MM-DD') AS fecha_txt, e.nombre AS subida_nombre
     FROM contab_facturas f LEFT JOIN employees e ON e.id = f.subida_por
     WHERE f.cliente_id = $1 AND (f.xml_key IS NOT NULL OR f.pdf_key IS NOT NULL) ORDER BY f.fecha DESC NULLS LAST, f.id DESC`,
    [cliente.id]
  );
  const nit = nitDeEmpresa(cliente);
  return rows.flatMap((f) => {
    const emitida = f.emisor !== "" && f.emisor === nit;
    const tipo = tipoDeFactura(emitida, f.tipo);
    const fecha = f.fecha_txt ?? f.subida_en.toISOString().slice(0, 10);
    const anio = Number(fecha.slice(0, 4));
    const mes = Number(fecha.slice(5, 7));
    const tercero = (emitida ? f.receptor_nombre : f.emisor_nombre) ?? "";
    return ["pdf", "xml"].filter((x) => f[`${x}_key`]).map((x) => ({
      id: `factura-${f.id}-${x}`,
      facturaId: String(f.id),
      archivo: x,
      key: f[`${x}_key`],
      nombre: f[`${x}_nombre`],
      nombreNormalizado: nombreNormalizado({
        nit: cliente.nit, anio, mes, tipo, original: nombreSeguro(`${f.numero || "sin-numero"} ${tercero.slice(0, 40)}.${x}`),
      }),
      tamanoBytes: x === "pdf" && !f.xml_key ? f.tamano_bytes : null,
      origen: "factura",
      detalleOrigen: [f.numero, tercero].filter(Boolean).join(" · "),
      categoria: tipo,
      area: TIPOS.get(tipo).area.id,
      anio,
      mes,
      descripcion: "",
      subidoPor: f.subida_nombre ?? null,
      subidoEn: f.subida_en.toISOString(),
      archivado: false,
      puedeArchivar: false,
    }));
  });
}

/** Todo lo que la cuenta puede ver del archivo de un cliente. */
async function expedienteDe(db, cliente, employee, archivados = false) {
  const { rows } = await db.query(
    `${SELECT_DOCUMENTO} WHERE d.cliente_id = $1 AND (d.archivado_en IS NOT NULL) = $2 ORDER BY d.subido_en DESC, d.id DESC`,
    [cliente.id, archivados]
  );
  const documentos = rows
    .filter((d) => puedeVerDocumento(employee, d))
    .map((d) => ({ ...publicDocumento(d, employee), key: d.storage_key }));
  return archivados ? documentos : [...documentos, ...(await facturasDe(db, cliente))];
}

/** GET /api/clientes/:id/documentos?archivados=1 */
export const listarDocumentosHandler = manejar(async (req, res) => {
  const db = getPool();
  const cliente = await clienteConAcceso(db, req);
  const documentos = await expedienteDe(db, cliente, req.employee, req.query.archivados === "1");
  res.json({
    areas: AREAS.filter((a) => !a.reservada || veHonorarios(req.employee)),
    // La ruta interna del almacenamiento no sale del servidor.
    documentos: documentos.map(({ key: _, ...d }) => d),
  });
});

const ORIGEN_TEXTO = { archivo: "Subido al archivo", obligacion: "Soporte de obligación", tarea: "Archivo de tarea", comprobante: "Soporte contable", factura: "Factura" };

/** GET /api/clientes/:id/expediente?anio=2026 — ZIP ordenado. Gerencia y líderes de equipo. */
export const descargarExpedienteHandler = manejar(async (req, res) => {
  if (!veHonorarios(req.employee)) throw new ErrorDocumento("El expediente completo lo descarga gerencia o quien lidera el equipo.", 403);
  const db = getPool();
  const cliente = await clienteConAcceso(db, req);
  const anio = req.query.anio ? Number(req.query.anio) : null;
  if (anio !== null && !Number.isInteger(anio)) throw new ErrorDocumento("El año no es válido.");
  // Al pedir un año van también los permanentes.
  const entradas = (await expedienteDe(db, cliente, req.employee))
    .filter((d) => anio === null || d.anio === null || d.anio === anio)
    .sort((a, b) => a.nombreNormalizado.localeCompare(b.nombreNormalizado))
    .map((d) => ({ ...d, origenTexto: ORIGEN_TEXTO[d.origen] }));
  if (!entradas.length) throw new ErrorDocumento("No hay documentos para descargar.", 404);
  const peso = entradas.reduce((s, d) => s + (d.tamanoBytes ?? 0), 0);
  if (peso > MAXIMO_EXPEDIENTE) throw new ErrorDocumento("Son demasiados archivos para una sola descarga. Escoge un año.", 413);
  const raiz = nombreSeguro(`${String(cliente.nit ?? "").split("-")[0]} ${cliente.nombre}`.trim(), 50);
  await enviarExpediente(res, { raiz, nombreZip: `Expediente ${raiz}${anio ? ` ${anio}` : ""}.zip`, entradas });
});

/** POST /api/clientes/:id/documentos — multipart: archivo, categoria, anio, mes, descripcion. */
export const subirDocumentoHandler = manejar(async (req, res) => {
  const db = getPool();
  const cliente = await clienteConAcceso(db, req);
  const archivo = req.file;
  if (!archivo || !archivo.size) throw new ErrorDocumento("El archivo está vacío o no llegó.");
  const nombre = archivo.originalname.slice(-180);
  const extension = nombre.includes(".") ? nombre.split(".").pop().toLowerCase() : "";
  if (!EXTENSIONES.has(extension)) throw new ErrorDocumento("Ese tipo de archivo no se admite.");
  const datos = leerClasificacion(req.body, req.employee);

  // El mismo archivo no se guarda dos veces en un cliente.
  const huella = crypto.createHash("sha256").update(archivo.buffer).digest("hex");
  const { rows: iguales } = await db.query(
    `${SELECT_DOCUMENTO} WHERE d.cliente_id = $1 AND d.huella = $2 AND d.archivado_en IS NULL LIMIT 1`,
    [cliente.id, huella]
  );
  if (iguales[0]) {
    res.json({ estado: "ya_estaba" });
    return;
  }
  const seguro = nombre.replace(/[^\w.-]+/g, "_");
  // La ruta interna repite el cuadro: cliente / año / área / tipo.
  const areaDe = TIPOS.get(datos.categoria).area;
  const key = `clientes/${cliente.id}/${datos.anio ?? "permanentes"}/${areaDe.codigo}-${areaDe.id}/${datos.categoria}/${huella.slice(0, 16)}-${seguro}`;
  await subirArchivo(key, archivo.buffer, archivo.mimetype);
  const { rows } = await db.query(
    `INSERT INTO documentos (cliente_id, nombre_archivo, storage_key, tipo_mime, tamano_bytes, subido_por, categoria, anio, mes, descripcion, huella)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
    [cliente.id, nombre, key, archivo.mimetype, archivo.size, req.employee.id, datos.categoria, datos.anio, datos.mes, datos.descripcion, huella]
  );
  const { rows: guardado } = await db.query(`${SELECT_DOCUMENTO} WHERE d.id = $1`, [rows[0].id]);
  res.status(201).json({ estado: "guardado", documento: publicDocumento(guardado[0], req.employee) });
});

/** PATCH /api/documentos/:id — corregir la clasificación de un archivo subido aquí. */
export const clasificarDocumentoHandler = manejar(async (req, res) => {
  const db = getPool();
  const actual = await documentoConAcceso(db, req);
  if (!esPropio(actual)) throw new ErrorDocumento("Este soporte se clasifica solo, según de dónde viene.", 409);
  if (actual.subido_por !== req.employee.id && !puedeAprobar(req.employee)) {
    throw new ErrorDocumento("Lo cambia quien lo subió o quien revisa.", 403);
  }
  const datos = leerClasificacion(req.body, req.employee);
  await db.query("UPDATE documentos SET categoria = $2, anio = $3, mes = $4, descripcion = $5 WHERE id = $1", [
    actual.id, datos.categoria, datos.anio, datos.mes, datos.descripcion,
  ]);
  const { rows } = await db.query(`${SELECT_DOCUMENTO} WHERE d.id = $1`, [actual.id]);
  res.json({ documento: publicDocumento(rows[0], req.employee) });
});

/** POST /api/documentos/:id/archivar y /restaurar */
function cambiarArchivo(archivar) {
  return manejar(async (req, res) => {
    const db = getPool();
    const actual = await documentoConAcceso(db, req);
    if (!esPropio(actual)) throw new ErrorDocumento("Los soportes se conservan con su obligación, tarea o comprobante.", 409);
    if (actual.subido_por !== req.employee.id && !puedeAprobar(req.employee)) {
      throw new ErrorDocumento("Lo archiva quien lo subió o quien revisa.", 403);
    }
    await db.query(
      archivar
        ? "UPDATE documentos SET archivado_en = now(), archivado_por = $2 WHERE id = $1 AND archivado_en IS NULL"
        : "UPDATE documentos SET archivado_en = NULL, archivado_por = NULL WHERE id = $1",
      archivar ? [actual.id, req.employee.id] : [actual.id]
    );
    res.json({ ok: true });
  });
}
export const archivarDocumentoHandler = cambiarArchivo(true);
export const restaurarDocumentoHandler = cambiarArchivo(false);

/** GET /api/documentos/:id/descargar — enlace temporal (5 min) al archivo, con el nombre del archivo ordenado. */
export const descargarDocumentoHandler = manejar(async (req, res) => {
  const documento = await documentoConAcceso(getPool(), req);
  res.json({ url: await urlDescarga(documento.storage_key, publicDocumento(documento, req.employee).nombreNormalizado) });
});

/** Antes de eliminar comprobantes, sus soportes pasan al archivo del cliente para no perderse. */
export const conservarSoportes = (db, comprobanteIds, motivo) =>
  db.query(
    "UPDATE documentos SET comprobante_id = NULL, categoria = 'comprobantes', anio = EXTRACT(YEAR FROM subido_en)::int, descripcion = $2 WHERE comprobante_id = ANY($1::int[])",
    [comprobanteIds, motivo]
  );
