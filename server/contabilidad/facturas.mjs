// Archivo de facturas de cada cliente: el XML y el PDF quedan en el
// almacenamiento privado de la nube; la base guarda sus datos y su IVA por tarifa.
import { createHash } from "node:crypto";
import { getPool } from "../db.mjs";
import { subirArchivo, urlDescarga } from "../storage.mjs";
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
  const parte = (v) => texto(v).replace(/[^0-9A-Za-z]/g, "").slice(0, 20);
  const nombre = (v) => texto(v).replace(/\s+/g, " ").slice(0, 200);
  return {
    cufe,
    numero,
    tipo: d.tipo,
    fecha: leerFecha(texto(d.fecha)),
    emisor: parte(d.emisor),
    emisorNombre: nombre(d.emisorNombre) || parte(d.emisor),
    receptor: parte(d.receptor),
    receptorNombre: nombre(d.receptorNombre) || parte(d.receptor),
    moneda: texto(d.moneda).slice(0, 5) || "COP",
    total: d.total,
    desglose,
  };
}

/** Nombre con el que se descarga: "FV100 Proveedor SAS.xml". */
const nombreArchivo = (f, extension) => `${f.numero} ${f.emisorNombre}`.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").trim().slice(0, 120) + extension;

/** POST …/facturas (multipart: datos, xml y, si se tiene, pdf). */
export async function guardarFactura(req, res) {
  const f = leerDatos(req.body);
  const xml = req.files?.xml?.[0];
  const pdf = req.files?.pdf?.[0] ?? null;
  if (!xml) throw new ErrorContable(400, "Falta el XML de la factura.");
  if (!xml.buffer.toString("latin1").toLowerCase().includes(f.cufe)) throw new ErrorContable(400, "El XML no corresponde a esa factura.");
  if (pdf && pdf.buffer.subarray(0, 5).toString("latin1") !== "%PDF-") throw new ErrorContable(400, "El PDF de la factura no es un PDF válido.");
  const nit = nitDeEmpresa(req.empresa);
  if (nit && f.emisor !== nit && f.receptor !== nit) throw new ErrorContable(400, `La factura ${f.numero} no es de este cliente.`);

  const db = getPool();
  const clave = `facturas/${req.empresa.id}/${f.fecha?.slice(0, 7) ?? "sin-fecha"}/${createHash("sha256").update(f.cufe).digest("hex").slice(0, 40)}`;
  const { rows: antes } = await db.query("SELECT id, pdf_key FROM contab_facturas WHERE cliente_id = $1 AND cufe = $2", [req.empresa.id, f.cufe]);
  if (antes[0]) {
    // Lo guardado no se reemplaza; solo se completa con el PDF si faltaba.
    if (!pdf || antes[0].pdf_key) return res.json({ estado: "ya_estaba" });
    await subirArchivo(`${clave}.pdf`, pdf.buffer, "application/pdf");
    await db.query("UPDATE contab_facturas SET pdf_key = $2, pdf_nombre = $3, tamano_bytes = tamano_bytes + $4 WHERE id = $1", [
      antes[0].id, `${clave}.pdf`, nombreArchivo(f, ".pdf"), pdf.size,
    ]);
    return res.json({ estado: "completada" });
  }

  await subirArchivo(`${clave}.xml`, xml.buffer, "application/xml");
  if (pdf) await subirArchivo(`${clave}.pdf`, pdf.buffer, "application/pdf");
  const { rows } = await db.query(
    `INSERT INTO contab_facturas
       (cliente_id, cufe, numero, fecha, tipo, emisor, emisor_nombre, receptor, receptor_nombre, moneda, total, desglose,
        xml_nombre, xml_key, pdf_nombre, pdf_key, tamano_bytes, subida_por)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
     ON CONFLICT (cliente_id, cufe) DO NOTHING RETURNING id`,
    [
      req.empresa.id, f.cufe, f.numero, f.fecha, f.tipo, f.emisor, f.emisorNombre, f.receptor, f.receptorNombre, f.moneda,
      aDecimal(f.total), JSON.stringify(f.desglose), nombreArchivo(f, ".xml"), `${clave}.xml`,
      pdf ? nombreArchivo(f, ".pdf") : null, pdf ? `${clave}.pdf` : null, xml.size + (pdf?.size ?? 0), req.employee.id,
    ]
  );
  res.status(rows[0] ? 201 : 200).json({ estado: rows[0] ? "nueva" : "ya_estaba" });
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
      const emitida = r.emisor === nit;
      return {
        id: String(r.id),
        numero: r.numero,
        fecha: r.fecha_txt,
        tipo: r.tipo,
        emitida,
        tercero: emitida ? r.receptor : r.emisor,
        nombre: emitida ? r.receptor_nombre : r.emisor_nombre,
        total: aCentavos(r.total) / 100,
        iva: r.desglose.iva.map((t) => ({ tarifa: t.tarifa, base: t.base / 100, valor: t.valor / 100 })),
        sinIva: r.desglose.sinIva / 100,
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
    `SELECT cufe, numero, to_char(fecha, 'YYYY-MM-DD') AS fecha_txt, tipo, emisor, emisor_nombre, receptor, receptor_nombre, moneda, total, desglose
     FROM contab_facturas WHERE cliente_id = $1 AND cufe = ANY($2::text[])`,
    [req.empresa.id, cufes.map((c) => texto(c).toLowerCase())]
  );
  res.json({
    facturas: rows.map((r) => ({
      cufe: r.cufe, numero: r.numero, fecha: r.fecha_txt ?? "", tipo: r.tipo, emisor: r.emisor, emisorNombre: r.emisor_nombre,
      receptor: r.receptor, receptorNombre: r.receptor_nombre, moneda: r.moneda, total: aCentavos(r.total),
      iva: r.desglose.iva, sinIva: r.desglose.sinIva,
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
