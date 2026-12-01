// Tipos y llamadas del módulo contable, más el formato de cifras.
import { request, requestFormData } from "./api";
import type { Factura } from "./facturas";
import type { DocumentoConocido } from "./pdf";

export interface Empresa {
  retirado: boolean;
  id: string;
  nombre: string;
  nit: string;
  cuentas: number;
  borradores: number;
  porRevisar: number;
  contabilizados: number;
  ultimaFecha: string | null;
}

export type Naturaleza = "debito" | "credito";

export interface Cuenta {
  id: string;
  codigo: string;
  nombre: string;
  naturaleza: Naturaleza;
  exigeTercero: boolean;
  activa: boolean;
  esMovimiento: boolean;
  tieneMovimientos: boolean;
}

export interface Tercero {
  id: string;
  tipoDocumento: string;
  documento: string;
  dv: string;
  nombre: string;
  direccion: string;
  ciudad: string;
  correo: string;
  telefono: string;
}

export type EstadoComprobante = "borrador" | "por_revisar" | "contabilizado";
export type TipoComprobante = "SI" | "NC" | "CC" | "CE" | "RC" | "FV" | "IM";

export const TIPO_COMPROBANTE: Record<TipoComprobante, string> = {
  CC: "Compra / causación",
  CE: "Comprobante de egreso",
  RC: "Recibo de caja",
  FV: "Venta",
  NC: "Nota contable",
  SI: "Saldos iniciales",
  IM: "Importado",
};

export const TIPOS_MANUALES: TipoComprobante[] = ["CC", "CE", "RC", "FV", "NC"];

export const ESTADO_COMPROBANTE: Record<EstadoComprobante, { label: string; chip: string }> = {
  borrador: { label: "Borrador", chip: "bg-ink/10 text-ink/70" },
  por_revisar: { label: "Por revisar", chip: "bg-folio-amber/15 text-folio-amber" },
  contabilizado: { label: "Contabilizado", chip: "bg-folio-green/15 text-folio-green" },
};

export interface Comprobante {
  id: string;
  tipo: TipoComprobante;
  numero: number | null;
  fecha: string;
  descripcion: string;
  referencia: string;
  fuenteCodigo: string;
  fuenteNombre: string;
  documento: string;
  estado: EstadoComprobante;
  reversaDe: string | null;
  reversadoPor: string | null;
  importado: boolean;
  creadoPorNombre: string | null;
  contabilizadoPorNombre: string | null;
  debitos: number;
  creditos: number;
  lineasTotal: number;
}

export interface Linea {
  cuentaId: string;
  codigo: string;
  cuentaNombre: string;
  terceroId: string | null;
  terceroDocumento: string;
  terceroNombre: string;
  descripcion: string;
  documentoRef: string;
  centroCosto: string;
  valorBase: number;
  debito: number;
  credito: number;
}

export interface ComprobanteDetalle extends Comprobante {
  lineas: Linea[];
  eventos: { accion: string; detalle: string; empleadoNombre: string | null; creadoEn: string }[];
  soportes: { id: string; nombreArchivo: string; tamanoBytes: number | null }[];
}

export interface EntradaComprobante {
  tipo: TipoComprobante;
  fecha: string;
  descripcion: string;
  lineas: {
    cuentaId: string;
    terceroId: string | null;
    descripcion: string;
    documentoRef: string;
    centroCosto: string;
    valorBase: number;
    debito: number;
    credito: number;
  }[];
}

export type AccionComprobante = "enviar" | "devolver" | "contabilizar" | "descartar" | "reversar";

export interface Importes {
  saldoAnterior: number;
  debitos: number;
  creditos: number;
  saldoFinal: number;
}

export interface Balance {
  desde: string;
  hasta: string;
  filas: (Importes & { codigo: string; nombre: string; nivel: number; terceros: (Importes & { documento: string; dv?: string; nombre: string })[] })[];
  totales: { anteriorDebito: number; anteriorCredito: number; debitos: number; creditos: number; finalDebito: number; finalCredito: number };
}

export interface Movimiento {
  comprobanteId: string;
  comprobante: string;
  referencia: string;
  fecha: string;
  codigo: string;
  cuentaNombre: string;
  terceroDocumento: string;
  terceroNombre: string;
  descripcion: string;
  documentoRef: string;
  debito: number;
  credito: number;
  saldo?: number;
}

export interface Diario {
  desde: string;
  hasta: string;
  movimientos: Movimiento[];
  hayMas: boolean;
  debitos: number;
  creditos: number;
}

export interface Auxiliar extends Diario {
  saldoAnterior: number;
  saldoFinal: number;
}

export interface LineaMovimiento {
  comprobante: string;
  nombre: string;
  cuenta: string;
  fecha: string;
  documento: string;
  documentoRef: string;
  detalle: string;
  naturaleza: "Db" | "Cr";
  nit: string;
  dv: string;
  valor: number;
  valorBase: number;
}

export type EstadoDian = "pendiente" | "en_revision" | "causado" | "omitido";

export interface DocumentoDian {
  /** Si ya se subió su factura. */
  conFactura: boolean;
  /** El IVA por tarifa se leyó de un PDF. */
  delPdf: boolean;
  aMano: boolean;
  /** IVA por tarifa; null = hace falta la factura para separarlo. */
  tarifas: { tarifa: number; base: number; valor: number }[] | null;
  id: string;
  clase: string;
  fecha: string;
  documento: string;
  tercero: string;
  nombre: string;
  iva: number;
  consumo: number;
  total: number;
  estado: EstadoDian;
  comprobante: { id: string; referencia: string } | null;
  avisos: string[];
  motivo: string | null;
  propuesta: { origen: string; lineas: { codigo: string; nombre: string; debito: number; credito: number }[] } | null;
}

/** Una factura guardada, como la usa el informe; sin IVA por tarifa si solo está el PDF. */
export type FacturaConsultada = Omit<Factura, "iva" | "origen"> & { iva: Factura["iva"] | null; origen: "xml" | "pdf" | "manual"; tienePdf: boolean };

export interface FacturaGuardada {
  conDesglose: boolean;
  /** false = un PDF que no se pudo relacionar con ningún documento. */
  relacionada: boolean;
  tieneXml: boolean;
  /** El IVA lo escribió o confirmó una persona. */
  ivaManual: boolean;
  id: string;
  numero: string;
  fecha: string | null;
  tipo: "factura" | "nota_credito" | "nota_debito";
  /** true = la emitió el cliente (venta). */
  emitida: boolean;
  tercero: string;
  nombre: string;
  total: number;
  iva: { tarifa: number; base: number; valor: number }[];
  sinIva: number;
  tienePdf: boolean;
  subidaPor: string | null;
  subidaEn: string;
}

export interface ListadoFacturas {
  meses: string[];
  mes: string | null;
  total: number;
  hayMas: boolean;
  facturas: FacturaGuardada[];
}

export interface ListadoDian {
  meses: string[];
  mes: string | null;
  documentos: DocumentoDian[];
  eventos: number;
}

export type TipoImportacion = "cuentas" | "terceros" | "saldos" | "movimientos";

export interface OpcionesImportacion {
  fechaCorte?: string;
  signo?: "columnas" | "signo" | "naturaleza";
  decimal?: "auto" | "coma" | "punto";
  heredarCuenta?: boolean;
  crearTerceros?: boolean;
  crearCuentas?: boolean;
  unaColumna?: boolean;
}

export interface Mensaje {
  fila: number | null;
  mensaje: string;
}

export interface ResultadoImportacion {
  aplicada: boolean;
  errores: Mensaje[];
  avisos: Mensaje[];
  mensajesOmitidos: number;
  resumen: Record<string, number | string>;
  muestra: { fila: number; fecha: string; referencia: string; cuenta: string; tercero: string; debito: number; credito: number }[];
  muestraCuentas: { codigo: string; nombre: string; naturaleza: Naturaleza }[];
  muestraTerceros: { documento: string; nombre: string; tipoDocumento: string }[];
}

export interface Importacion {
  id: string;
  tipo: TipoImportacion;
  origen: string;
  archivoNombre: string;
  resumen: Record<string, number | string>;
  estado: "aplicada" | "deshecha";
  creadaPorNombre: string | null;
  creadaEn: string;
  deshechaPorNombre: string | null;
  deshechaEn: string | null;
}

export interface Plantilla {
  id: string;
  tipo: TipoImportacion;
  nombre: string;
  config: { columnas?: Record<string, string>; opciones?: OpcionesImportacion };
}

const raiz = (empresaId: string) => `/api/contabilidad/empresas/${empresaId}`;
const post = <T>(ruta: string, cuerpo?: unknown) =>
  request<T>(ruta, { method: "POST", body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) });
const patch = <T>(ruta: string, cuerpo: unknown) => request<T>(ruta, { method: "PATCH", body: JSON.stringify(cuerpo) });
const consulta = (parametros: Record<string, string | undefined>) => {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(parametros)) if (v) q.set(k, v);
  const texto = q.toString();
  return texto ? `?${texto}` : "";
};

export const contabilidad = {
  empresas: () => request<{ empresas: Empresa[] }>("/api/contabilidad/empresas"),

  cuentas: (e: string) => request<{ cuentas: Cuenta[] }>(`${raiz(e)}/cuentas`),
  crearCuenta: (e: string, datos: { codigo: string; nombre: string; naturaleza?: Naturaleza; exigeTercero: boolean }) =>
    post<{ cuentas: Cuenta[] }>(`${raiz(e)}/cuentas`, datos),
  actualizarCuenta: (e: string, id: string, datos: Partial<Pick<Cuenta, "nombre" | "naturaleza" | "exigeTercero" | "activa">>) =>
    patch<{ cuentas: Cuenta[] }>(`${raiz(e)}/cuentas/${id}`, datos),

  terceros: (e: string) => request<{ terceros: Tercero[] }>(`${raiz(e)}/terceros`),
  crearTercero: (e: string, datos: Omit<Tercero, "id" | "dv"> & { dv?: string }) => post<{ tercero: Tercero }>(`${raiz(e)}/terceros`, datos),
  actualizarTercero: (e: string, id: string, datos: Omit<Tercero, "id" | "dv">) => patch<{ tercero: Tercero }>(`${raiz(e)}/terceros/${id}`, datos),

  comprobantes: (e: string, filtros: { estado?: string; desde?: string; hasta?: string } = {}) =>
    request<{ comprobantes: Comprobante[]; hayMas: boolean }>(`${raiz(e)}/comprobantes${consulta(filtros)}`),
  comprobante: (e: string, id: string) => request<{ comprobante: ComprobanteDetalle }>(`${raiz(e)}/comprobantes/${id}`),
  crearComprobante: (e: string, datos: EntradaComprobante) => post<{ comprobante: ComprobanteDetalle }>(`${raiz(e)}/comprobantes`, datos),
  actualizarComprobante: (e: string, id: string, datos: EntradaComprobante) =>
    patch<{ comprobante: ComprobanteDetalle }>(`${raiz(e)}/comprobantes/${id}`, datos),
  accion: (e: string, id: string, accion: AccionComprobante, extra: { motivo?: string; fecha?: string } = {}) =>
    post<{ comprobante: ComprobanteDetalle | null }>(`${raiz(e)}/comprobantes/${id}/accion`, { accion, ...extra }),
  subirSoporte: (e: string, id: string, archivo: File) => {
    const datos = new FormData();
    datos.append("archivo", archivo);
    return requestFormData<{ comprobante: ComprobanteDetalle }>(`${raiz(e)}/comprobantes/${id}/soporte`, datos);
  },
  contabilizarVarios: (e: string, ids: string[]) =>
    post<{ contabilizados: number; rechazados: { id: string; motivo: string }[] }>(`${raiz(e)}/comprobantes/contabilizar`, { ids }),
  dian: (e: string, mes?: string) => request<ListadoDian>(`${raiz(e)}/dian${consulta({ mes })}`),
  cargarDian: (e: string, datos: { filas: Record<string, unknown>[]; archivoNombre: string }) =>
    post<{ nuevos: number; repetidos: number; meses: string[] }>(`${raiz(e)}/dian/cargar`, datos),
  guardarFactura: (e: string, datos: FormData) =>
    requestFormData<{ estado: "nueva" | "completada" | "relacionada" | "ya_estaba" }>(`${raiz(e)}/facturas`, datos),
  escribirIva: (e: string, datos: Record<string, unknown>) =>
    post<{ desglose: { iva: Factura["iva"]; sinIva: number } }>(`${raiz(e)}/facturas/iva`, datos),
  verPdf: (e: string, cufe: string) => request<{ url: string }>(`${raiz(e)}/facturas/ver${consulta({ cufe })}`),
  documentosConocidos: (e: string) => request<{ documentos: DocumentoConocido[] }>(`${raiz(e)}/dian/conocidos`),
  facturas: (e: string, filtros: { mes?: string; q?: string } = {}) => request<ListadoFacturas>(`${raiz(e)}/facturas${consulta(filtros)}`),
  consultarFacturas: (e: string, cufes: string[]) => post<{ facturas: FacturaConsultada[] }>(`${raiz(e)}/facturas/consultar`, { cufes }),
  urlFactura: (e: string, id: string, archivo: "xml" | "pdf") => request<{ url: string }>(`${raiz(e)}/facturas/${id}/descargar${consulta({ archivo })}`),
  causarDian: (e: string, documentos: { id: string; cuenta?: string }[]) =>
    post<{ creados: string[]; rechazados: { id: string; documento: string; motivo: string }[] }>(`${raiz(e)}/dian/causar`, { documentos }),
  omitirDian: (e: string, id: string, omitido: boolean) => post<{ ok: true }>(`${raiz(e)}/dian/documentos/${id}/omitir`, { omitido }),
  movimiento: (e: string, f: { desde: string; hasta: string }) =>
    request<{ desde: string; hasta: string; lineas: LineaMovimiento[]; hayMas: boolean }>(`${raiz(e)}/libros/movimiento${consulta(f)}`),
  urlSoporte: (e: string, documentoId: string) => request<{ url: string }>(`${raiz(e)}/soportes/${documentoId}`),

  balance: (e: string, f: { desde: string; hasta: string; porTercero?: string }) => request<Balance>(`${raiz(e)}/libros/balance${consulta(f)}`),
  diario: (e: string, f: { desde: string; hasta: string }) => request<Diario>(`${raiz(e)}/libros/diario${consulta(f)}`),
  auxiliar: (e: string, f: { desde: string; hasta: string; cuenta: string; tercero?: string }) =>
    request<Auxiliar>(`${raiz(e)}/libros/auxiliar${consulta(f)}`),

  importar: (
    e: string,
    datos: { tipo: TipoImportacion; filas: Record<string, unknown>[]; opciones: OpcionesImportacion; origen: string; archivoNombre: string; aplicar: boolean }
  ) => post<ResultadoImportacion>(`${raiz(e)}/importar`, datos),
  importaciones: (e: string) => request<{ importaciones: Importacion[] }>(`${raiz(e)}/importaciones`),
  deshacerImportacion: (e: string, id: string) => post<{ ok: true }>(`${raiz(e)}/importaciones/${id}/deshacer`),
  plantillas: () => request<{ plantillas: Plantilla[] }>("/api/contabilidad/plantillas"),
  guardarPlantilla: (datos: Omit<Plantilla, "id">) => post<{ plantillas: Plantilla[] }>("/api/contabilidad/plantillas", datos),
};

const formato = new Intl.NumberFormat("es-CO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const pesos = (v: number) => formato.format(v);
/** Saldo con signo (positivo = débito) mostrado como valor y naturaleza. */
export const saldo = (v: number) => (v === 0 ? "0,00" : `${formato.format(Math.abs(v))} ${v > 0 ? "Db" : "Cr"}`);

/** Lee lo que se escribe en un campo de valor: "1.234.567,50", "1234.5" o "1.234". */
export function leerValor(texto: string): number {
  const limpio = texto.replace(/[$\s]/g, "");
  if (!limpio) return 0;
  let normalizado: string;
  if (limpio.includes(",")) normalizado = limpio.replace(/\./g, "").replace(",", ".");
  else if (/^\d+\.\d{1,2}$/.test(limpio)) normalizado = limpio;
  else normalizado = limpio.replace(/\./g, "");
  return /^\d+(\.\d+)?$/.test(normalizado) ? Math.round(Number(normalizado) * 100) / 100 : Number.NaN;
}

/** CSV para Excel en español: separado por ";" y con coma decimal. */
export function descargarTabla(encabezado: string[], filas: (string | number)[][], nombreArchivo: string): File {
  const celda = (v: string | number) => {
    if (typeof v === "number") return String(v).replace(".", ",");
    // Un texto que empieza como fórmula no debe ejecutarse al abrirlo en Excel.
    const seguro = /^[=+\-@\t]/.test(v) ? `'${v}` : v;
    return `"${seguro.replace(/"/g, '""')}"`;
  };
  const csv = "﻿" + [encabezado, ...filas].map((f) => f.map(celda).join(";")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nombreArchivo;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return new File([csv], nombreArchivo);
}

export const mensajeDe = (error: unknown) => (error instanceof Error ? error.message : "No se pudo completar la operación.");
