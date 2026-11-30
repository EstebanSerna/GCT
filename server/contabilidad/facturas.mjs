// Archivo de facturas de cada cliente: el XML y el PDF quedan en el
// almacenamiento privado de la nube; la base guarda sus datos y su IVA por tarifa.
import { createHash } from "node:crypto";
import { getPool } from "../db.mjs";
import { subirArchivo, urlDescarga } from "../storage.mjs";
import { registrarEvento } from "./acceso.mjs";
import { ErrorContable, aCentavos, aDecimal, digitoVerificacion, leerDocumento, leerFecha, texto } from "./comun.mjs";

const TIPOS = new Set(["factura", "nota_credito", "nota_debito"]);
const MAX_CONSULTA = 10_000;

/** NIT del cliente tal como aparece en los documentos de la DIAN. */
export function nitDeEmpresa(empresa) {
  const nit = leerDocumento(empresa.nit)?.documento?.slice(0, 15);
  // A veces se registra con el dígito de verificación pegado (10 cifras).
  if (/^[89]\d{9}$/.test(nit ?? "") && digitoVerificacion(nit.slice(0, 9)) === nit[9]) return nit.slice(0, 9);
  return nit ?? null;
}

const esValor = (v) => Number.isSafeInteger(v) && v >= 0;

/** Revisa el IVA por tarifa que llega del navegador (valores en centavos). */
function leerDesglose(f) {
  const iva = Array.isArray(f?.iva) && f.iva.length <= 10 ? f.iva : null;
  if (!iva || !esValor(f.sinIva)) return null;
  if (!iva.every((t) => t && typeof t.tarifa === "number" && t.tarifa >= 0 && t.tarifa <= 100 && esValor(t.base) && esValor(t.valor))) return null;
  return { iva: iva.map((t) => ({ tarifa: t.tarifa, base: t.base, valor: t.valor })), sinIva: f.sinIva };
}

function leerDatos(cuerpo) {
  let d;
  try {
    d = JSON.parse(cuerpo?.datos);
  } catch {
    d = null;
  }
  const desglose = d && leerDesglose(d);
  const cufe = texto(d?.cufe).toLowerCase();
  const numero = texto(d?.numero).slice(0, 60);
  if (!desglose || !/^[0-9a-z-]{3,200}$/.test(cufe) || !numero || !TIPOS.has(d.tipo) || !esValor(d.total)) {
    throw new ErrorContable(400, "Los datos de la factura no son válidos.");
  }
  return { ...camposComunes(d), cufe, numero, desglose };
}

function camposComunes(d) {
  const parte = (v) => texto(v).replace(/[^0-9A-Za-z]/g, "").slice(0, 20);
  const nombre = (v) => texto(v).replace(/\s+/g, " ").slice(0, 200);
  return {
    tipo: d.tipo,
    fecha: leerFecha(texto(d.fecha)),
    emisor: parte(d.emisor),
    emisorNombre: nombre(d.emisorNombre) || parte(d.emisor),
    receptor: parte(d.receptor),
    receptorNombre: nombre(d.receptorNombre) || parte(d.receptor),
    moneda: texto(d.moneda).slice(0, 5) || "COP",
    total: d.total,
  };
}

const huella = (buffer) => createHash("sha256").update(buffer).digest("hex").slice(0, 40);

/** Datos de un PDF sin XML: puede no saberse de qué documento es. */
function leerDatosPdf(cuerpo, huellaPdf) {
  let d;
  try {
    d = JSON.parse(cuerpo?.datos);
  } catch {
    d = null;
  }
  const numero = texto(d?.numero).slice(0, 60);
  const desglose = d?.desglose == null ? null : leerDesglose(d.desglose);
  const cufe = texto(d?.cufe).toLowerCase();
  const cufeMalo = cufe !== "" && (!/^[0-9a-z-]{3,200}$/.test(cufe) || cufe.startsWith("pdf-"));
  if (!d || !numero || !TIPOS.has(d.tipo) || !esValor(d.total) || (d.desglose != null && !desglose) || cufeMalo) {
    throw new ErrorContable(400, "Los datos de la factura no son válidos.");
  }
  // Sin CUFE, el PDF se identifica por su contenido y no lleva IVA.
  return { ...camposComunes(d), cufe: cufe || `pdf-${huellaPdf}`, numero, desglose: cufe ? desglose : null };
}

/** Nombre con el que se descarga: "FV100 Proveedor SAS.xml". */
const nombreArchivo = (f, extension) => `${f.numero} ${f.emisorNombre}`.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").trim().slice(0, 120) + extension;

/**
 * POST …/facturas (multipart: datos y xml, pdf o ambos). Lo ya guardado no se
 * reemplaza: solo se completa (el XML o el PDF que faltaba, o el documento al
 * que pertenece un PDF suelto).
 */
export async function guardarFactura(req, res) {
  const xml = req.files?.xml?.[0] ?? null;
  const pdf = req.files?.pdf?.[0] ?? null;
  if (!xml && !pdf) throw new ErrorContable(400, "Falta el archivo de la factura.");
  if (pdf && pdf.buffer.subarray(0, 5).toString("latin1") !== "%PDF-") throw new ErrorContable(400, "El PDF de la factura no es un PDF válido.");
  const huellaPdf = pdf ? huella(pdf.buffer) : null;
  const f = xml ? leerDatos(req.body) : leerDatosPdf(req.body, huellaPdf);
  if (xml && !xml.buffer.toString("latin1").toLowerCase().includes(f.cufe)) throw new ErrorContable(400, "El XML no corresponde a esa factura.");
  const nit = nitDeEmpresa(req.empresa);
  if (nit && (xml || f.emisor || f.receptor) && f.emisor !== nit && f.receptor !== nit) {
    throw new ErrorContable(400, `La factura ${f.numero} no es de este cliente.`);
  }

  const db = getPool();
  const buscar = async (cufe) =>
    (await db.query("SELECT id, cufe, xml_key, pdf_key, desglose FROM contab_facturas WHERE cliente_id = $1 AND cufe = $2", [req.empresa.id, cufe])).rows[0];
  const sinRelacionar = f.cufe.startsWith("pdf-");
  let antes = await buscar(f.cufe);
  // Un PDF que estaba suelto pasa a ser el de esta factura.
  if (!antes && huellaPdf && !sinRelacionar) antes = await buscar(`pdf-${huellaPdf}`);
  if (!antes && sinRelacionar) {
    const { rows } = await db.query("SELECT 1 FROM contab_facturas WHERE cliente_id = $1 AND pdf_huella = $2 LIMIT 1", [req.empresa.id, huellaPdf]);
    if (rows[0]) return res.json({ estado: "ya_estaba" });
  }

  const clave = `facturas/${req.empresa.id}/${f.fecha?.slice(0, 7) ?? "sin-fecha"}/${huella(f.cufe)}`;
  const datos = {
    cufe: f.cufe, numero: f.numero, fecha: f.fecha, tipo: f.tipo, emisor: f.emisor, emisor_nombre: f.emisorNombre,
    receptor: f.receptor, receptor_nombre: f.receptorNombre, moneda: f.moneda, total: aDecimal(f.total),
  };
  const guardarXml = async () => {
    await subirArchivo(`${clave}.xml`, xml.buffer, "application/xml");
    return { xml_key: `${clave}.xml`, xml_nombre: nombreArchivo(f, ".xml") };
  };
  const guardarPdf = async () => {
    await subirArchivo(`${clave}.pdf`, pdf.buffer, "application/pdf");
    return { pdf_key: `${clave}.pdf`, pdf_nombre: nombreArchivo(f, ".pdf"), pdf_huella: huellaPdf };
  };
  const desglose = f.desglose ? JSON.stringify(f.desglose) : null;

  if (antes) {
    const relaciona = antes.cufe !== f.cufe;
    let cambios = relaciona ? { ...datos } : {};
    let bytes = 0;
    if (xml && !antes.xml_key) {
      // El XML es la factura: sus datos mandan sobre lo que se leyó de un PDF.
      cambios = { ...cambios, ...datos, desglose, ...(await guardarXml()), iva_manual_por: null, iva_manual_en: null };
      bytes += xml.size;
    } else if (!antes.xml_key && desglose && !antes.desglose) cambios.desglose = desglose;
    if (pdf && !antes.pdf_key) {
      cambios = { ...cambios, ...(await guardarPdf()) };
      bytes += pdf.size;
    }
    const columnas = Object.keys(cambios); // nombres fijos de este archivo, nunca del navegador
    if (!columnas.length) return res.json({ estado: "ya_estaba" });
    await db.query(
      `UPDATE contab_facturas SET ${columnas.map((c, i) => `${c} = $${i + 3}`).join(", ")}, tamano_bytes = tamano_bytes + $2 WHERE id = $1`,
      [antes.id, bytes, ...columnas.map((c) => cambios[c])]
    );
    return res.json({ estado: relaciona ? "relacionada" : "completada" });
  }

  const fila = {
    cliente_id: req.empresa.id, ...datos, desglose, ...(xml ? await guardarXml() : {}), ...(pdf ? await guardarPdf() : {}),
    tamano_bytes: (xml?.size ?? 0) + (pdf?.size ?? 0), subida_por: req.employee.id,
  };
  const columnas = Object.keys(fila);
  const { rows } = await db.query(
    `INSERT INTO contab_facturas (${columnas.join(", ")}) VALUES (${columnas.map((_, i) => `$${i + 1}`).join(", ")})
     ON CONFLICT (cliente_id, cufe) DO NOTHING RETURNING id`,
    columnas.map((c) => fila[c])
  );
  res.status(rows[0] ? 201 : 200).json({ estado: rows[0] ? "nueva" : "ya_estaba" });
}

/** Redondeo aceptado entre una base y su impuesto (se redondea por renglón): $10. */
const MARGEN_BASE = 1000;
const enPesos = (c) => (c / 100).toLocaleString("es-CO", { minimumFractionDigits: 2 });

/** POST …/facturas/iva: IVA por tarifa escrito o confirmado a mano, cuadrado con la DIAN. */
export async function escribirIva(req, res) {
  const d = req.body ?? {};
  const cufe = texto(d.cufe).toLowerCase();
  const numero = texto(d.numero).slice(0, 60);
  const lineas = Array.isArray(d.iva) && d.iva.length >= 1 && d.iva.length <= 2 ? d.iva : null;
  const bienEscritas = lineas?.every((t) => t && (t.tarifa === 19 || t.tarifa === 5) && esValor(t.base) && esValor(t.valor) && t.base > 0 && t.valor > 0);
  if (!/^[0-9a-z-]{3,200}$/.test(cufe) || cufe.startsWith("pdf-") || !numero || !TIPOS.has(d.tipo) || !bienEscritas || new Set(lineas.map((t) => t.tarifa)).size !== lineas.length) {
    throw new ErrorContable(400, "Los datos del IVA no son válidos.");
  }
  const db = getPool();
  // Si el documento ya está guardado, manda lo que reportó la DIAN.
  const { rows: dian } = await db.query(
    "SELECT iva, consumo, total FROM contab_dian_documentos WHERE cliente_id = $1 AND lower(cufe) = $2",
    [req.empresa.id, cufe]
  );
  const doc = dian[0]
    ? { iva: aCentavos(dian[0].iva), consumo: aCentavos(dian[0].consumo), total: aCentavos(dian[0].total) }
    : { iva: d.ivaDocumento, consumo: d.consumo, total: d.total };
  if (![doc.iva, doc.consumo, doc.total].every(esValor) || doc.iva <= 0) throw new ErrorContable(400, "Este documento no tiene IVA para repartir.");
  for (const t of lineas) {
    if (Math.abs(t.valor - Math.round((t.base * t.tarifa) / 100)) > MARGEN_BASE) {
      throw new ErrorContable(400, `La base y el IVA del ${t.tarifa} % no corresponden entre sí.`);
    }
  }
  const suma = lineas.reduce((s, t) => s + t.valor, 0);
  if (Math.abs(suma - doc.iva) > 200) {
    throw new ErrorContable(400, `El IVA escrito (${enPesos(suma)}) no coincide con el de la DIAN (${enPesos(doc.iva)}).`);
  }
  const base = doc.total - doc.iva - doc.consumo;
  const bases = lineas.reduce((s, t) => s + t.base, 0);
  if (bases > base + MARGEN_BASE) throw new ErrorContable(400, "Las bases suman más que el valor de la factura sin impuestos.");
  const desglose = {
    iva: [...lineas].sort((a, b) => b.tarifa - a.tarifa).map((t) => ({ tarifa: t.tarifa, base: t.base, valor: t.valor })),
    sinIva: base - bases > MARGEN_BASE ? base - bases : 0,
  };

  const f = camposComunes({ ...d, total: doc.total });
  const nit = nitDeEmpresa(req.empresa);
  if (nit && f.emisor !== nit && f.receptor !== nit) throw new ErrorContable(400, `La factura ${numero} no es de este cliente.`);
  const { rows: antes } = await db.query("SELECT id, xml_key FROM contab_facturas WHERE cliente_id = $1 AND cufe = $2", [req.empresa.id, cufe]);
  if (antes[0]?.xml_key) throw new ErrorContable(409, "Esta factura ya tiene su XML: el IVA sale de ahí.");
  if (antes[0]) {
    await db.query("UPDATE contab_facturas SET desglose = $2, iva_manual_por = $3, iva_manual_en = now() WHERE id = $1", [
      antes[0].id, JSON.stringify(desglose), req.employee.id,
    ]);
  } else {
    await db.query(
      `INSERT INTO contab_facturas
         (cliente_id, cufe, numero, fecha, tipo, emisor, emisor_nombre, receptor, receptor_nombre, moneda, total, desglose, subida_por, iva_manual_por, iva_manual_en)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$13,now())
       ON CONFLICT (cliente_id, cufe) DO NOTHING`,
      [req.empresa.id, cufe, numero, f.fecha, f.tipo, f.emisor, f.emisorNombre, f.receptor, f.receptorNombre, f.moneda, aDecimal(doc.total),
        JSON.stringify(desglose), req.employee.id]
    );
  }
  await registrarEvento(db, req.empresa.id, null, req.employee.id, "iva_manual",
    `${numero}: ${desglose.iva.map((t) => `${t.tarifa} % ${enPesos(t.valor)}`).join(", ")}`.slice(0, 300));
  res.json({ desglose });
}

/** GET …/facturas/ver?cufe= — abre en pantalla el PDF de un documento. */
export async function verPdfFactura(req, res) {
  const { rows } = await getPool().query("SELECT pdf_key, pdf_nombre FROM contab_facturas WHERE cliente_id = $1 AND cufe = $2", [
    req.empresa.id, texto(req.query.cufe).toLowerCase(),
  ]);
  if (!rows[0]?.pdf_key) throw new ErrorContable(404, "Esta factura no tiene PDF guardado.");
  res.json({ url: await urlDescarga(rows[0].pdf_key, rows[0].pdf_nombre, { enPantalla: true }) });
}

/** GET …/facturas?mes=2026-11&q=texto */
export async function listarFacturas(req, res) {
  const db = getPool();
  const { rows: meses } = await db.query(
    "SELECT DISTINCT COALESCE(to_char(fecha, 'YYYY-MM'), '') AS mes FROM contab_facturas WHERE cliente_id = $1 ORDER BY mes DESC",
    [req.empresa.id]
  );
  const lista = meses.map((m) => m.mes);
  const mes = lista.includes(req.query.mes) ? req.query.mes : (lista[0] ?? null);
  // Con texto se busca en todos los meses.
  const buscado = texto(req.query.q).slice(0, 80);
  const filtro = buscado
    ? { sql: "(numero ILIKE $2 OR emisor_nombre ILIKE $2 OR receptor_nombre ILIKE $2 OR emisor ILIKE $2 OR receptor ILIKE $2)", valor: `%${buscado.replace(/[\\%_]/g, "\\$&")}%` }
    : { sql: "COALESCE(to_char(fecha, 'YYYY-MM'), '') = $2", valor: mes ?? "" };
  const { rows } = await db.query(
    `SELECT f.*, to_char(f.fecha, 'YYYY-MM-DD') AS fecha_txt, e.nombre AS subida_nombre
     FROM contab_facturas f LEFT JOIN employees e ON e.id = f.subida_por
     WHERE f.cliente_id = $1 AND ${filtro.sql} ORDER BY f.fecha DESC NULLS LAST, f.id DESC LIMIT 501`,
    [req.empresa.id, filtro.valor]
  );
  const { rows: total } = await db.query("SELECT COUNT(*)::int AS n FROM contab_facturas WHERE cliente_id = $1", [req.empresa.id]);
  const nit = nitDeEmpresa(req.empresa);
  res.json({
    meses: lista,
    mes,
    total: total[0].n,
    hayMas: rows.length > 500,
    facturas: rows.slice(0, 500).map((r) => {
      const emitida = r.emisor !== "" && r.emisor === nit;
      return {
        id: String(r.id),
        numero: r.numero,
        fecha: r.fecha_txt,
        tipo: r.tipo,
        emitida,
        tercero: emitida ? r.receptor : r.emisor,
        nombre: emitida ? r.receptor_nombre : r.emisor_nombre,
        total: aCentavos(r.total) / 100,
        iva: (r.desglose?.iva ?? []).map((t) => ({ tarifa: t.tarifa, base: t.base / 100, valor: t.valor / 100 })),
        sinIva: (r.desglose?.sinIva ?? 0) / 100,
        conDesglose: r.desglose !== null,
        relacionada: !r.cufe.startsWith("pdf-"),
        tieneXml: r.xml_key !== null,
        ivaManual: r.iva_manual_en !== null,
        tienePdf: r.pdf_key !== null,
        subidaPor: r.subida_nombre,
        subidaEn: r.subida_en,
      };
    }),
  });
}

/** POST …/facturas/consultar {cufes}: lo guardado de esos documentos, para el informe. */
export async function consultarFacturas(req, res) {
  const cufes = req.body?.cufes;
  if (!Array.isArray(cufes) || cufes.length > MAX_CONSULTA) throw new ErrorContable(400, "La consulta no es válida.");
  const { rows } = await getPool().query(
    `SELECT cufe, numero, to_char(fecha, 'YYYY-MM-DD') AS fecha_txt, tipo, emisor, emisor_nombre, receptor, receptor_nombre, moneda, total, desglose,
            xml_key IS NULL AS sin_xml, pdf_key IS NOT NULL AS tiene_pdf, iva_manual_en IS NOT NULL AS a_mano
     FROM contab_facturas WHERE cliente_id = $1 AND cufe = ANY($2::text[])`,
    [req.empresa.id, cufes.map((c) => texto(c).toLowerCase())]
  );
  res.json({
    facturas: rows.map((r) => ({
      cufe: r.cufe, numero: r.numero, fecha: r.fecha_txt ?? "", tipo: r.tipo, emisor: r.emisor, emisorNombre: r.emisor_nombre,
      receptor: r.receptor, receptorNombre: r.receptor_nombre, moneda: r.moneda, total: aCentavos(r.total),
      iva: r.desglose?.iva ?? null, sinIva: r.desglose?.sinIva ?? 0, origen: r.a_mano ? "manual" : r.sin_xml ? "pdf" : "xml", tienePdf: r.tiene_pdf,
    })),
  });
}

/** GET …/facturas/:id/descargar?archivo=xml|pdf */
export async function descargarFactura(req, res) {
  const { rows } = await getPool().query("SELECT * FROM contab_facturas WHERE id = $1 AND cliente_id = $2", [Number(req.params.id) || 0, req.empresa.id]);
  const pdf = req.query.archivo === "pdf";
  const key = rows[0]?.[pdf ? "pdf_key" : "xml_key"];
  if (!key) throw new ErrorContable(404, "Archivo no encontrado.");
  res.json({ url: await urlDescarga(key, rows[0][pdf ? "pdf_nombre" : "xml_nombre"]) });
}
