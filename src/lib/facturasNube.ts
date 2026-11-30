// Sube las facturas de un cliente: se leen en el navegador y el XML y el PDF
// quedan guardados en la nube. Un PDF sin XML también se guarda; si se puede
// leer, se relaciona con su documento de la DIAN.
import { contabilidad, mensajeDe } from "./contabilidad";
import { leerFacturas, type Adjunto, type Factura, type LecturaFacturas } from "./facturas";
import { cufesDelTexto, importesDelTexto, ivaDesdeImportes, leerPdf, relacionarPdf, type DocumentoConocido, type LecturaPdf } from "./pdf";

export interface Subida {
  /** Lo que sirve para separar el IVA del informe. */
  facturas: Factura[];
  /** CUFE de los documentos que quedaron con su PDF. */
  conPdf: string[];
  problemas: LecturaFacturas["problemas"];
  nuevas: number;
  completadas: number;
  yaEstaban: number;
  sinGuardar: number;
  pdfConIva: number;
  pdfSinRelacionar: number;
  pdfConClave: number;
}

export interface Pedido {
  empresaId: string;
  archivos: File[];
  nit: string;
  nombreEmpresa: string;
  /** Documentos de la DIAN a los que puede corresponder un PDF. */
  conocidos: DocumentoConocido[];
  /** Clave de los PDF, si la tienen. */
  clave?: string;
  /** El PDF se adjunta a este documento, elegido a mano. */
  destino?: DocumentoConocido;
  alAvanzar: (texto: string) => void;
}

/** Cuántas se envían a la vez. */
const SIMULTANEAS = 3;
const MAXIMO_PDF = 15 * 1024 * 1024;

const archivo = (a: Adjunto, tipo: string, extension: string) =>
  [new Blob([a.bytes as BlobPart], { type: tipo }), `factura.${extension}`] as const;
const nombreCorto = (ruta: string) => ruta.split("›").pop()!.trim();

interface Envio {
  archivo: string;
  datos: object;
  xml?: Adjunto;
  pdf?: Adjunto;
  /** Solo PDF: qué se logró sacar de él. */
  soloPdf?: { relacionado: boolean; conClave: boolean; conIva: boolean };
  util?: Factura;
  cufe?: string;
}

export async function subirFacturasACliente(p: Pedido): Promise<Subida> {
  p.alAvanzar("Leyendo…");
  const lectura = await leerFacturas(p.archivos);
  const esDelCliente = (f: Factura) => !p.nit || f.emisor === p.nit || f.receptor === p.nit;
  const facturas = lectura.facturas.filter(esDelCliente);
  const problemas = [
    ...lectura.facturas.filter((f) => !esDelCliente(f)).map((f) => ({ archivo: f.archivo, motivo: `La factura ${f.numero} no es de ${p.nombreEmpresa}.` })),
    ...lectura.problemas,
  ];

  const envios: Envio[] = [];
  let hechos = 0;
  for (const pdf of lectura.pdfs) {
    p.alAvanzar(`Leyendo PDF ${++hechos} de ${lectura.pdfs.length}…`);
    const nombre = nombreCorto(pdf.nombre);
    if (pdf.bytes.length > MAXIMO_PDF) {
      problemas.push({ archivo: pdf.nombre, motivo: "El PDF pesa más de 15 MB." });
      continue;
    }
    let leido: LecturaPdf;
    try {
      leido = await leerPdf(pdf.bytes, p.clave);
    } catch {
      leido = { estado: "ilegible" };
    }
    const texto = leido.estado === "leido" ? leido.texto : "";
    // ¿Es el PDF de uno de los XML que se están subiendo?
    const junto = texto.toLowerCase().replace(/\s+/g, "");
    const pareja = !p.destino && facturas.find((f) => !f.pdf && f.cufe.length >= 20 && junto.includes(f.cufe.toLowerCase()));
    if (pareja) {
      pareja.pdf = pdf;
      continue;
    }
    const reconocido = relacionarPdf(texto, nombre, p.conocidos);
    if (p.destino && reconocido && reconocido.cufe !== p.destino.cufe) {
      problemas.push({ archivo: pdf.nombre, motivo: `Ese PDF parece ser de la factura ${reconocido.referencia}, no de ${p.destino.referencia}.` });
      continue;
    }
    const doc = p.destino ?? reconocido;
    if (!doc && texto && p.nit && !texto.replace(/(\d)[.,](?=\d{3})/g, "$1").includes(p.nit)) {
      problemas.push({ archivo: pdf.nombre, motivo: `No aparece el NIT de ${p.nombreEmpresa}: no se guardó.` });
      continue;
    }
    const desglose = doc && texto ? ivaDesdeImportes(doc, importesDelTexto(texto)) : null;
    const cufe = doc?.cufe ?? (cufesDelTexto(texto).length === 1 ? cufesDelTexto(texto)[0] : "");
    const partes = doc && {
      emisor: doc.emitida ? p.nit : doc.tercero,
      emisorNombre: doc.emitida ? p.nombreEmpresa : doc.nombre,
      receptor: doc.emitida ? doc.tercero : p.nit,
      receptorNombre: doc.emitida ? doc.nombre : p.nombreEmpresa,
    };
    const datos = {
      cufe,
      numero: doc?.referencia || nombre.replace(/\.pdf$/i, "").slice(0, 60) || "PDF",
      fecha: doc?.fecha ?? null,
      tipo: doc?.nota ? "nota_credito" : "factura",
      total: doc?.total ?? 0,
      desglose,
      ...partes,
    };
    envios.push({
      archivo: pdf.nombre,
      datos,
      pdf,
      cufe: doc?.cufe,
      soloPdf: { relacionado: Boolean(doc), conClave: leido.estado === "con_clave", conIva: Boolean(desglose) },
      util:
        doc && desglose
          ? {
              archivo: nombre, cufe: doc.cufe, numero: doc.referencia, fecha: doc.fecha, tipo: doc.nota ? "nota_credito" : "factura",
              ...partes!, moneda: "COP", ...desglose, total: doc.total, origen: "pdf",
            }
          : undefined,
    });
  }
  // Las facturas con XML van primero: lo que traen manda sobre lo leído de un PDF.
  const conXml: Envio[] = facturas.map((f) => {
    const { xml, pdf, archivo: nombre, ...datos } = f;
    return { archivo: nombre, datos, xml, pdf, util: f, cufe: pdf ? f.cufe : undefined };
  });

  const resultado: Subida = {
    facturas: [], conPdf: [], problemas, nuevas: 0, completadas: 0, yaEstaban: 0, sinGuardar: 0, pdfConIva: 0, pdfSinRelacionar: 0, pdfConClave: 0,
  };
  const total = conXml.length + envios.length;
  let terminados = 0;
  const enviar = async (cola: Envio[]) => {
    for (let e = cola.shift(); e; e = cola.shift()) {
      // Se usa en el informe aunque no se pueda guardar.
      if (e.util && e.xml) resultado.facturas.push(e.util);
      try {
        const cuerpo = new FormData();
        cuerpo.set("datos", JSON.stringify(e.datos));
        if (e.xml) cuerpo.set("xml", ...archivo(e.xml, "application/xml", "xml"));
        if (e.pdf) cuerpo.set("pdf", ...archivo(e.pdf, "application/pdf", "pdf"));
        const { estado } = await contabilidad.guardarFactura(p.empresaId, cuerpo);
        if (estado === "nueva") resultado.nuevas++;
        else if (estado === "ya_estaba") resultado.yaEstaban++;
        else resultado.completadas++;
        if (e.cufe) resultado.conPdf.push(e.cufe.toLowerCase());
        if (e.soloPdf) {
          if (e.util) resultado.facturas.push(e.util);
          if (e.soloPdf.conIva) resultado.pdfConIva++;
          if (e.soloPdf.conClave) resultado.pdfConClave++;
          if (!e.soloPdf.relacionado) resultado.pdfSinRelacionar++;
        }
      } catch (error) {
        resultado.sinGuardar++;
        problemas.push({ archivo: e.archivo, motivo: `No se guardó: ${mensajeDe(error)}` });
      }
      p.alAvanzar(`Guardando ${++terminados} de ${total}…`);
    }
  };
  for (const cola of [conXml, envios]) await Promise.all(Array.from({ length: SIMULTANEAS }, () => enviar(cola)));
  return resultado;
}

/** ¿Se guardó o reconoció algo? */
export const huboFacturas = (r: Subida) => r.nuevas + r.completadas + r.yaEstaban + r.sinGuardar + r.facturas.length > 0;

export function resumenDeSubida(r: Subida) {
  const cuantos = (n: number, uno: string, varios: string) => n > 0 && `${n} ${n === 1 ? uno : varios}`;
  const partes = [
    cuantos(r.nuevas, "factura guardada en la nube", "facturas guardadas en la nube"),
    cuantos(r.completadas, "completada", "completadas"),
    cuantos(r.yaEstaban, "ya estaba", "ya estaban"),
    cuantos(r.sinGuardar, "sin guardar (mira el detalle)", "sin guardar (mira el detalle)"),
    cuantos(r.pdfConIva, "PDF con el IVA leído (revísalo)", "PDF con el IVA leído (revísalos)"),
    cuantos(r.pdfSinRelacionar, "PDF sin relacionar con la DIAN", "PDF sin relacionar con la DIAN"),
    cuantos(r.pdfConClave, "PDF con clave sin leer: escribe la clave y súbelo otra vez", "PDF con clave sin leer: escribe la clave y súbelos otra vez"),
  ].filter(Boolean);
  return `${partes.join(" · ")}.`;
}
