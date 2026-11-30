// Lectura de archivos (.xlsx o .csv) y emparejamiento de columnas para el
// importador. Todo ocurre en el navegador: al servidor solo van las columnas
// que se emparejaron.
import type { OpcionesImportacion, TipoImportacion } from "./contabilidad";

export type Celda = string | number | null;
export interface Hoja {
  nombre: string;
  filas: Celda[][];
}

export interface Campo {
  id: string;
  etiqueta: string;
  obligatorio?: boolean;
  /** Encabezados habituales, ya normalizados. El orden indica preferencia. */
  sinonimos: string[];
}

export const TIPOS: Record<TipoImportacion, { titulo: string; ayuda: string }> = {
  cuentas: { titulo: "Plan de cuentas", ayuda: "Primero esto: los demás archivos usan sus códigos." },
  terceros: { titulo: "Terceros", ayuda: "Proveedores, clientes y empleados con su documento." },
  saldos: { titulo: "Saldos iniciales", ayuda: "Balance de prueba (idealmente por tercero) de un mes ya cerrado." },
  movimientos: { titulo: "Movimiento auxiliar", ayuda: "Historial posterior a la fecha de los saldos iniciales." },
};

const DOCUMENTO_TERCERO = ["nit tercero", "identificacion tercero", "documento tercero", "id tercero", "nit", "identificacion", "tercero"];
const NOMBRE_TERCERO = ["nombre tercero", "nombre nit", "razon social", "nombre del tercero", "nombre completo"];
const CUENTA = ["codigo cuenta", "codigo cuenta contable", "cuenta contable", "codigo contable", "cuenta", "codigo"];

const CAMPOS: Record<TipoImportacion, Campo[]> = {
  cuentas: [
    { id: "codigo", etiqueta: "Código", obligatorio: true, sinonimos: CUENTA },
    { id: "nombre", etiqueta: "Nombre", obligatorio: true, sinonimos: ["nombre cuenta", "nombre", "descripcion"] },
    { id: "naturaleza", etiqueta: "Naturaleza", sinonimos: ["naturaleza"] },
    { id: "exigeTercero", etiqueta: "Exige tercero (Sí/No)", sinonimos: ["exige tercero", "maneja terceros", "maneja tercero"] },
  ],
  terceros: [
    { id: "documento", etiqueta: "Documento / NIT", obligatorio: true, sinonimos: ["nit", "numero identificacion", "identificacion", "numero documento", "documento", "cedula"] },
    { id: "nombre", etiqueta: "Nombre o razón social", obligatorio: true, sinonimos: ["nombre tercero", "razon social", "nombre completo", "nombre"] },
    { id: "tipoDocumento", etiqueta: "Tipo de documento", sinonimos: ["tipo documento", "tipo identificacion", "tipo de documento", "tipo de identificacion"] },
    { id: "dv", etiqueta: "Dígito de verificación", sinonimos: ["dv", "digito verificacion", "digito de verificacion"] },
    { id: "direccion", etiqueta: "Dirección", sinonimos: ["direccion"] },
    { id: "ciudad", etiqueta: "Ciudad", sinonimos: ["ciudad", "municipio"] },
    { id: "correo", etiqueta: "Correo", sinonimos: ["correo", "email", "correo electronico", "e mail"] },
    { id: "telefono", etiqueta: "Teléfono", sinonimos: ["telefono", "celular"] },
  ],
  saldos: [
    { id: "cuenta", etiqueta: "Código de cuenta", obligatorio: true, sinonimos: CUENTA },
    { id: "terceroDocumento", etiqueta: "Documento del tercero", sinonimos: DOCUMENTO_TERCERO },
    { id: "terceroNombre", etiqueta: "Nombre del tercero", sinonimos: NOMBRE_TERCERO },
    { id: "debito", etiqueta: "Saldo débito", sinonimos: ["saldo final debito", "nuevo saldo debito", "saldo debito", "debito"] },
    { id: "credito", etiqueta: "Saldo crédito", sinonimos: ["saldo final credito", "nuevo saldo credito", "saldo credito", "credito"] },
    { id: "saldo", etiqueta: "Saldo final", sinonimos: ["saldo final", "nuevo saldo", "saldo actual", "saldo"] },
    { id: "documentoRef", etiqueta: "Factura o documento", sinonimos: ["factura", "documento referencia", "documento cruce", "numero factura"] },
    { id: "nombreCuenta", etiqueta: "Nombre de la cuenta", sinonimos: ["nombre cuenta", "nombre", "descripcion"] },
  ],
  movimientos: [
    { id: "fecha", etiqueta: "Fecha", obligatorio: true, sinonimos: ["fecha", "fecha comprobante", "fecha elaboracion", "fecha movimiento"] },
    { id: "tipoComprobante", etiqueta: "Tipo de comprobante", sinonimos: ["tipo comprobante", "tipo de comprobante", "tipo documento", "tipo", "fuente"] },
    { id: "numero", etiqueta: "Número de comprobante", obligatorio: true, sinonimos: ["numero comprobante", "numero de comprobante", "comprobante", "consecutivo", "numero", "no"] },
    { id: "cuenta", etiqueta: "Código de cuenta", obligatorio: true, sinonimos: CUENTA },
    { id: "terceroDocumento", etiqueta: "Documento del tercero", sinonimos: DOCUMENTO_TERCERO },
    { id: "terceroNombre", etiqueta: "Nombre del tercero", sinonimos: NOMBRE_TERCERO },
    { id: "descripcion", etiqueta: "Descripción", sinonimos: ["descripcion", "detalle", "concepto", "observaciones"] },
    { id: "debito", etiqueta: "Débito", obligatorio: true, sinonimos: ["debito", "debitos", "valor debito", "debe"] },
    { id: "credito", etiqueta: "Crédito", obligatorio: true, sinonimos: ["credito", "creditos", "valor credito", "haber"] },
    { id: "documentoRef", etiqueta: "Factura o documento", sinonimos: ["factura", "docto referencia", "documento referencia", "documento cruce", "numero factura"] },
    { id: "tipoNombre", etiqueta: "Nombre del comprobante", sinonimos: ["nombre comprobante"] },
    { id: "naturaleza", etiqueta: "Débito o crédito (Db/Cr)", sinonimos: ["naturaleza", "db cr", "id"] },
    { id: "valor", etiqueta: "Valor", sinonimos: ["valor", "valor movimiento"] },
    { id: "valorBase", etiqueta: "Base gravable", sinonimos: ["valor base", "base", "base gravable"] },
  ],
};

/** Campos que aplican según el tipo y, en saldos, según cómo vienen los valores. */
export function camposDe(tipo: TipoImportacion, opciones: OpcionesImportacion): Campo[] {
  if (tipo === "movimientos") {
    const sobran = opciones.unaColumna ? ["debito", "credito"] : ["naturaleza", "valor"];
    return CAMPOS.movimientos
      .filter((c) => !sobran.includes(c.id))
      .map((c) => (c.id === "naturaleza" || c.id === "valor" ? { ...c, obligatorio: true } : c));
  }
  if (tipo !== "saldos") return CAMPOS[tipo];
  const porColumnas = (opciones.signo ?? "columnas") === "columnas";
  return CAMPOS.saldos
    .filter((c) => (porColumnas ? c.id !== "saldo" : c.id !== "debito" && c.id !== "credito"))
    .filter((c) => c.id !== "nombreCuenta" || opciones.crearCuentas)
    .map((c) => (["debito", "credito", "saldo", "nombreCuenta"].includes(c.id) ? { ...c, obligatorio: true } : c));
}

export interface Reconocido {
  nombre: string;
  filaEncabezado: number;
  columnas: Record<string, number>;
  opciones: OpcionesImportacion;
}

const MESES: Record<string, number> = { ene: 1, jan: 1, feb: 2, mar: 3, abr: 4, apr: 4, may: 5, jun: 6, jul: 7, ago: 8, aug: 8, sep: 9, oct: 10, nov: 11, dic: 12, dec: 12 };

/** Último día del mes anterior a la fecha del título ("Oct-31-2026" → 2026-09-30). */
function corteAnterior(filas: Celda[][]): string | undefined {
  for (const fila of filas.slice(0, 4)) {
    const m = String(fila[0] ?? "").match(/([A-Za-z]{3})[-/ ]\d{1,2}[-/ ](\d{4})/);
    const mes = m ? MESES[m[1].toLowerCase()] : undefined;
    if (m && mes) return new Date(Date.UTC(Number(m[2]), mes - 1, 0)).toISOString().slice(0, 10);
  }
  return undefined;
}

/**
 * Reportes que ya se conocen: se emparejan solos, sin preguntar columnas.
 * Devuelve null si el archivo no es uno de ellos o no sirve para ese tipo.
 */
export function reconocer(filas: Celda[][], tipo: TipoImportacion): Reconocido | null {
  for (let i = 0; i < Math.min(filas.length, 10); i++) {
    const titulos = filas[i].map(normalizar);
    const tiene = (...nombres: string[]) => nombres.every((n) => titulos.includes(n));
    const mapa = (pares: Record<string, string>) =>
      Object.fromEntries(Object.entries(pares).map(([campo, titulo]) => [campo, titulos.indexOf(titulo)]));
    if (tiene("comprobante", "nombre", "cuenta", "fecha", "documento", "id", "nit", "valor")) {
      if (tipo !== "movimientos") return null;
      return {
        nombre: "Listado de movimiento por comprobante",
        filaEncabezado: i,
        columnas: mapa({
          fecha: "fecha", tipoComprobante: "comprobante", tipoNombre: "nombre", numero: "documento", cuenta: "cuenta",
          terceroDocumento: "nit", descripcion: "detalle", naturaleza: "id", valor: "valor",
          ...(titulos.includes("docto referencia") ? { documentoRef: "docto referencia" } : {}),
          ...(titulos.includes("valor base") ? { valorBase: "valor base" } : {}),
        }),
        opciones: { unaColumna: true, decimal: "auto", crearTerceros: false, heredarCuenta: false },
      };
    }
    if (tiene("cuenta", "nombre", "nit", "nombre nit", "saldo anterior", "nuevo saldo")) {
      const base = { filaEncabezado: i, nombre: "Balance de prueba por NIT" };
      if (tipo === "saldos") {
        return {
          ...base,
          columnas: mapa({ cuenta: "cuenta", nombreCuenta: "nombre", terceroDocumento: "nit", terceroNombre: "nombre nit", saldo: "saldo anterior" }),
          opciones: { signo: "signo", decimal: "auto", crearCuentas: true, crearTerceros: true, heredarCuenta: false, fechaCorte: corteAnterior(filas) },
        };
      }
      if (tipo === "cuentas") return { ...base, columnas: mapa({ codigo: "cuenta", nombre: "nombre" }), opciones: {} };
      if (tipo === "terceros") return { ...base, columnas: mapa({ documento: "nit", nombre: "nombre nit" }), opciones: {} };
      return null;
    }
  }
  return null;
}

export function normalizar(texto: Celda): string {
  return String(texto ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** La fila de encabezados es la que más nombres conocidos tiene (los reportes traen títulos arriba). */
export function detectarEncabezado(filas: Celda[][], tipo: TipoImportacion): number {
  const conocidos = new Set(CAMPOS[tipo].flatMap((c) => c.sinonimos));
  let mejor = 0;
  let puntaje = -1;
  filas.slice(0, 30).forEach((fila, i) => {
    const textos = fila.map(normalizar).filter(Boolean);
    const p = textos.filter((t) => conocidos.has(t)).length * 100 + textos.length;
    if (p > puntaje) {
      puntaje = p;
      mejor = i;
    }
  });
  return mejor;
}

/** Devuelve campo → índice de columna, sin usar una columna dos veces. */
export function emparejar(encabezados: Celda[], campos: Campo[]): Record<string, number> {
  const normalizados = encabezados.map(normalizar);
  const usadas = new Set<number>();
  const mapa: Record<string, number> = {};
  const asignar = (campo: Campo, coincide: (encabezado: string, sinonimo: string) => boolean) => {
    if (campo.id in mapa) return;
    for (const sinonimo of campo.sinonimos) {
      const i = normalizados.findIndex((e, j) => !usadas.has(j) && e !== "" && coincide(e, sinonimo));
      if (i >= 0) {
        mapa[campo.id] = i;
        usadas.add(i);
        return;
      }
    }
  };
  // Primero coincidencias exactas de todos los campos; luego las parciales.
  for (const c of campos) asignar(c, (e, s) => e === s);
  for (const c of campos) asignar(c, (e, s) => s.length > 3 && e.includes(s));
  return mapa;
}

export function construirFilas(hoja: Hoja, filaEncabezado: number, mapa: Record<string, number>): Record<string, unknown>[] {
  const campos = Object.entries(mapa);
  const resultado: Record<string, unknown>[] = [];
  for (let i = filaEncabezado + 1; i < hoja.filas.length; i++) {
    const origen = hoja.filas[i];
    const fila: Record<string, unknown> = { fila: i + 1 };
    let conDatos = false;
    for (const [campo, columna] of campos) {
      const valor = origen[columna] ?? "";
      fila[campo] = valor;
      if (valor !== "") conDatos = true;
    }
    if (conDatos) resultado.push(fila);
  }
  return resultado;
}

/** Plantilla propia de GCT, para programas que no exportan bien. */
export function plantillaGct(tipo: TipoImportacion): { encabezado: string[]; ejemplo: (string | number)[] } {
  const ejemplos: Record<TipoImportacion, [string, string | number][]> = {
    cuentas: [["Código", "110505"], ["Nombre", "Caja general"], ["Naturaleza", "Débito"], ["Exige tercero", "No"]],
    terceros: [["NIT", "900000000"], ["Razón social", "Proveedor de ejemplo SAS"], ["Tipo documento", "NIT"], ["DV", ""], ["Dirección", ""], ["Ciudad", "Medellín"], ["Correo", ""], ["Teléfono", ""]],
    saldos: [["Código cuenta", "110505"], ["NIT tercero", ""], ["Nombre tercero", ""], ["Saldo débito", 100000], ["Saldo crédito", 0], ["Factura", ""]],
    movimientos: [["Fecha", "01/10/2026"], ["Tipo comprobante", "RC"], ["Número comprobante", "1"], ["Código cuenta", "110505"], ["NIT tercero", ""], ["Nombre tercero", ""], ["Descripción", "Ejemplo"], ["Débito", 100000], ["Crédito", 0], ["Factura", ""]],
  };
  return { encabezado: ejemplos[tipo].map(([e]) => e), ejemplo: ejemplos[tipo].map(([, v]) => v) };
}

export function leerCsv(texto: string): Celda[][] {
  const limpio = texto.replace(/^﻿/, "");
  // El separador es el que más aparece fuera de comillas en las primeras líneas.
  const muestra = limpio.slice(0, 5000).replace(/"[^"]*"/g, "");
  const separador = [";", "\t", ","].reduce((mejor, s) => (muestra.split(s).length > muestra.split(mejor).length ? s : mejor), ";");
  const filas: Celda[][] = [];
  let fila: Celda[] = [];
  let celda = "";
  let entreComillas = false;
  for (let i = 0; i < limpio.length; i++) {
    const c = limpio[i];
    if (entreComillas) {
      if (c === '"' && limpio[i + 1] === '"') {
        celda += '"';
        i++;
      } else if (c === '"') entreComillas = false;
      else celda += c;
    } else if (c === '"' && celda === "") entreComillas = true;
    else if (c === separador) {
      fila.push(celda);
      celda = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && limpio[i + 1] === "\n") i++;
      fila.push(celda);
      filas.push(fila);
      fila = [];
      celda = "";
    } else celda += c;
  }
  if (celda !== "" || fila.length) {
    fila.push(celda);
    filas.push(fila);
  }
  return filas;
}

const MAXIMO_BYTES = 15 * 1024 * 1024;

export async function leerArchivo(archivo: File): Promise<Hoja[]> {
  if (archivo.size > MAXIMO_BYTES) throw new Error("El archivo pesa más de 15 MB. Divídelo por periodos.");
  const extension = archivo.name.split(".").pop()?.toLowerCase();
  if (extension === "csv" || extension === "txt") {
    const bytes = await archivo.arrayBuffer();
    let texto: string;
    try {
      texto = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      texto = new TextDecoder("windows-1252").decode(bytes);
    }
    return [{ nombre: "Datos", filas: leerCsv(texto) }];
  }
  if (extension !== "xlsx") {
    throw new Error("Usa un archivo .xlsx o .csv. Si tu programa exporta .xls, ábrelo en Excel y guárdalo como .xlsx.");
  }
  const { default: leerXlsx } = await import("read-excel-file/browser");
  let hojas;
  try {
    hojas = await leerXlsx(archivo);
  } catch {
    throw new Error("No se pudo leer el archivo. Ábrelo en Excel, guárdalo de nuevo como .xlsx e inténtalo otra vez.");
  }
  return hojas.map((h) => ({
    nombre: h.sheet,
    filas: h.data.map((fila) =>
      fila.map((v): Celda => {
        // Las celdas con error de fórmula (#N/A…) se tratan como vacías.
        if (v === null || v === undefined || (typeof v === "string" && /^#(N\/A|REF!|VALUE!|DIV\/0!|NAME\?)$/.test(v))) return "";
        if (v instanceof Date) return v.toISOString().slice(0, 10);
        if (typeof v === "number") return v;
        return String(v);
      })
    ),
  }));
}
