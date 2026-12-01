// El archivo de documentos de cada cliente. El cuadro de clasificación (áreas y
// tipos) lo define el servidor.
import { request, requestBlob, requestFormData } from "./api";

export const MESES_DOCUMENTO = [
  "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre",
];

export const MAXIMO_DOCUMENTO = 50 * 1024 * 1024;
export const EXTENSIONES_DOCUMENTO = [
  "pdf", "jpg", "jpeg", "png", "webp", "tif", "tiff", "heic", "xlsx", "xls", "ods", "csv", "txt", "xml", "doc", "docx", "odt", "ppt", "pptx",
  "zip", "rar", "7z", "eml", "msg",
];

export interface Area {
  codigo: string;
  id: string;
  nombre: string;
  permanente: boolean;
  reservada: boolean;
  tipos: Record<string, string>;
}

export interface DocumentoCliente {
  id: string;
  nombre: string;
  /** NIT_periodo_tipo_nombre: así se descarga y así queda en el expediente. */
  nombreNormalizado: string;
  tamanoBytes: number | null;
  origen: "archivo" | "obligacion" | "tarea" | "comprobante" | "factura";
  detalleOrigen: string;
  /** Tipo documental. */
  categoria: string;
  area: string;
  anio: number | null;
  mes: number | null;
  descripcion: string;
  subidoPor: string | null;
  subidoEn: string;
  archivado: boolean;
  puedeArchivar: boolean;
  /** Solo en las facturas. */
  facturaId?: string;
  archivo?: "pdf" | "xml";
}

export interface Clasificacion {
  categoria: string;
  anio: number | null;
  mes: number | null;
  descripcion: string;
}

export const apiDocumentos = {
  listar: (clienteId: string, archivados = false) =>
    request<{ areas: Area[]; documentos: DocumentoCliente[] }>(`/api/clientes/${clienteId}/documentos${archivados ? "?archivados=1" : ""}`),
  subir(clienteId: string, archivo: File, c: Clasificacion) {
    const cuerpo = new FormData();
    // Los campos van antes del archivo para que el servidor los tenga al recibirlo.
    cuerpo.append("categoria", c.categoria);
    if (c.anio !== null) cuerpo.append("anio", String(c.anio));
    if (c.mes !== null) cuerpo.append("mes", String(c.mes));
    cuerpo.append("descripcion", c.descripcion.slice(0, 300));
    cuerpo.append("archivo", archivo);
    return requestFormData<{ estado: "guardado" | "ya_estaba" }>(`/api/clientes/${clienteId}/documentos`, cuerpo);
  },
  clasificar: (id: string, c: Clasificacion) => request<{ documento: DocumentoCliente }>(`/api/documentos/${id}`, { method: "PATCH", body: JSON.stringify(c) }),
  archivar: (id: string) => request<{ ok: true }>(`/api/documentos/${id}/archivar`, { method: "POST" }),
  restaurar: (id: string) => request<{ ok: true }>(`/api/documentos/${id}/restaurar`, { method: "POST" }),
  descargar: (id: string) => request<{ url: string }>(`/api/documentos/${id}/descargar`),
  expediente: (clienteId: string, anio: string) => requestBlob(`/api/clientes/${clienteId}/expediente${anio ? `?anio=${anio}` : ""}`),
};

/**
 * Guarda el archivo que se acaba de procesar o generar (token de la DIAN,
 * importación o informe). Nunca interrumpe el trabajo: devuelve qué pasó para
 * avisarlo. El periodo sale de las fechas del archivo, o del día en que se sube.
 */
export async function guardarOriginal(clienteId: string, archivo: File, categoria: string, fechas: string[], detalle = "") {
  const orden = [...fechas].sort();
  const ultima = orden.at(-1);
  const hoy = new Date();
  const anio = ultima ? Number(ultima.slice(0, 4)) : hoy.getFullYear();
  const mes = ultima ? Number(ultima.slice(5, 7)) : hoy.getMonth() + 1;
  const rango = orden.length ? `Documentos del ${orden[0]} al ${ultima}` : "";
  try {
    const { estado } = await apiDocumentos.subir(clienteId, archivo, {
      categoria,
      anio,
      mes,
      descripcion: [detalle, rango].filter(Boolean).join(" · "),
    });
    return {
      texto: estado === "ya_estaba" ? "El archivo ya estaba guardado en los documentos del cliente." : "El archivo quedó guardado en los documentos del cliente.",
      error: false,
    };
  } catch (x) {
    return { texto: `Ojo: el archivo no se guardó en los documentos. ${x instanceof Error ? x.message : "Intenta subirlo de nuevo."}`, error: true };
  }
}

const llano = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[_\-.]+/g, " ");

// El orden importa: lo más específico va primero. Los contratos con la firma no
// se adivinan porque son reservados.
const PISTAS: [RegExp, string][] = [
  [/exogena/, "exogena"],
  [/rete ?ica/, "reteica"],
  [/certificad.*bancari|certificacion bancari/, "cert_bancaria"],
  [/camara|existencia y representacion|matricula mercantil/, "camara"],
  [/certificado|certificacion/, "certificados"],
  [/retencion|\brete ?fuente\b|\brte ?fte\b/, "retencion"],
  [/\biva\b/, "iva"],
  [/\brenta\b/, "renta"],
  [/\bica\b|industria y comercio/, "ica"],
  [/impoconsumo|impuesto al consumo/, "consumo"],
  [/patrimonio/, "patrimonio"],
  [/regimen simple/, "simple"],
  [/\brut\b/, "rut"],
  [/\brub\b|beneficiarios? finales?/, "rub"],
  [/cedula|representante legal/, "representante"],
  [/resolucion.*factura/, "resoluciones"],
  [/estatutos?|\bactas?\b|constitucion/, "estatutos"],
  [/conciliacion/, "conciliacion"],
  [/extractos?/, "extracto"],
  [/leasing|credito bancario|obligacion financiera/, "creditos"],
  [/planillas?|\bpila\b|seguridad social/, "pila"],
  [/liquidacion|cesantias?|vacaciones|\bprima\b/, "prestaciones"],
  [/contratos? laboral|hojas? de vida|incapacidad/, "laboral"],
  [/nomina/, "nomina"],
  [/estados? financieros?|situacion financiera|estado de resultados/, "estados"],
  [/documentos? soporte|cuentas? de cobro/, "documento_soporte"],
  [/recibos? de caja/, "recibo_caja"],
  [/egresos?|comprobantes? de pago/, "egreso"],
  [/facturas?.*(venta|emitida)|\bventas\b/, "factura_venta"],
  [/facturas?.*(compra|recibida)|\bcompras\b|\bgastos\b/, "factura_compra"],
  [/\btoken\b/, "token_dian"],
  [/requerimiento|emplazamiento|pliego de cargos|sancion/, "requerimiento"],
  [/libros? (diario|mayor|oficiales)/, "libros"],
  [/depreciacion|activos? fijos?/, "activos"],
  [/comprobantes?|soportes? contables?/, "comprobantes"],
];

const MESES_LLANOS = MESES_DOCUMENTO.map((m) => m.toLowerCase());

/**
 * Tipo, año y mes según el nombre del archivo y de sus carpetas (manda lo más
 * cercano al archivo). Lo que no se reconoce queda sin definir.
 */
export function reconocerPorNombre(ruta: string): { categoria?: string; anio?: number; mes?: number } {
  const partes = ruta.split("/").reverse().map(llano);
  const buscar = <T,>(f: (parte: string) => T | undefined) => {
    for (const parte of partes) {
      const x = f(parte);
      if (x !== undefined) return x;
    }
    return undefined;
  };
  return {
    categoria: buscar((p) => PISTAS.find(([re]) => re.test(p))?.[1]),
    anio: buscar((p) => {
      const m = p.match(/(?<!\d)(20[0-4]\d)(?!\d)/g)?.at(-1);
      return m ? Number(m) : undefined;
    }),
    mes: buscar((p) => {
      const porNombre = MESES_LLANOS.findIndex((m) => new RegExp(`\\b${m}\\b`).test(p));
      if (porNombre >= 0) return porNombre + 1;
      // "2026 03" o "03 2026" (los guiones ya son espacios).
      const m = p.match(/(?<!\d)20[0-4]\d (0[1-9]|1[0-2])(?!\d)/) ?? p.match(/(?<!\d)(0[1-9]|1[0-2]) 20[0-4]\d(?!\d)/);
      return m ? Number(m[1]) : undefined;
    }),
  };
}
