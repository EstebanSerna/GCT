// Lee en el navegador los PDF de las facturas: saca el texto (con la clave, si
// la escriben) y de ahí el CUFE, el documento de la DIAN al que corresponde y,
// solo cuando las cifras lo comprueban, el IVA por tarifa. La clave no sale del
// equipo ni se guarda.
import type { ValorIva } from "./facturas";

export type LecturaPdf = { estado: "leido"; texto: string } | { estado: "con_clave" } | { estado: "ilegible" };

/** Un documento del reporte de la DIAN, para saber de cuál es cada PDF. Valores en centavos. */
export interface DocumentoConocido {
  cufe: string;
  /** Prefijo y número. */
  referencia: string;
  fecha: string;
  /** La empresa del reporte es quien lo emite (ventas y documentos soporte). */
  emitida: boolean;
  nota: boolean;
  tercero: string;
  nombre: string;
  iva: number;
  consumo: number;
  total: number;
}

const MAXIMO_PAGINAS = 15;

type Pdfjs = typeof import("pdfjs-dist/legacy/build/pdf.mjs");
let lector: Promise<{ pdfjs: Pdfjs; worker?: InstanceType<Pdfjs["PDFWorker"]> }> | null = null;

async function cargarLector() {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  // En el navegador trabaja en un hilo aparte, que se reutiliza.
  if (typeof Worker === "undefined") return { pdfjs };
  const { default: Hilo } = await import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?worker");
  return { pdfjs, worker: new pdfjs.PDFWorker({ port: new Hilo() as never }) };
}

export async function leerPdf(bytes: Uint8Array, clave = ""): Promise<LecturaPdf> {
  const { pdfjs, worker } = await (lector ??= cargarLector());
  // El lector se queda con la copia que recibe: el original se necesita para guardarlo.
  const tarea = pdfjs.getDocument({ data: bytes.slice(), password: clave || undefined, worker, disableFontFace: true, verbosity: 0 });
  try {
    const documento = await tarea.promise;
    const trozos: string[] = [];
    for (let n = 1; n <= Math.min(documento.numPages, MAXIMO_PAGINAS); n++) {
      const pagina = await documento.getPage(n);
      const { items } = await pagina.getTextContent();
      trozos.push(items.map((i) => ("str" in i ? i.str + (i.hasEOL ? "\n" : " ") : "")).join(""));
      // El enlace del código QR de la DIAN trae el CUFE.
      for (const a of await pagina.getAnnotations()) if (typeof a.url === "string") trozos.push(a.url);
    }
    const texto = trozos.join("\n");
    // Un PDF escaneado es solo una imagen: no hay nada que leer.
    return texto.replace(/\s/g, "").length < 20 ? { estado: "ilegible" } : { estado: "leido", texto };
  } catch (e) {
    return { estado: (e as Error)?.name === "PasswordException" ? "con_clave" : "ilegible" };
  } finally {
    await tarea.destroy();
  }
}

/** CUFE o CUDE impreso: 96 caracteres, a veces partidos en varias líneas. */
export function cufesDelTexto(texto: string): string[] {
  const rotulados = [...texto.matchAll(/(?:cufe(?:\s*[/-]\s*cude)?|cude|documentkey=)\s*[:.#=-]*\s*((?:[0-9a-f]\s*){96})/gi)].map((m) =>
    m[1].replace(/\s/g, "")
  );
  const unido = texto.replace(/([0-9a-f])[ \t]*\r?\n[ \t]*(?=[0-9a-f])/gi, "$1");
  const sueltos = unido.match(/(?<![0-9a-f])[0-9a-f]{96}(?![0-9a-f])/gi) ?? [];
  return [...new Set([...rotulados, ...sueltos].map((c) => c.toLowerCase()))];
}

/** Una cifra escrita ("1.234,50", "1,234.50", "1234") en centavos; null si no lo es. */
function enCentavos(cifra: string): number | null {
  const decimal = cifra.match(/[.,](\d{1,2})$/);
  const entero = decimal ? cifra.slice(0, -decimal[0].length) : cifra;
  if (/[.,]/.test(entero) && !/^\d{1,3}([.,]\d{3})+$/.test(entero)) return null;
  const digitos = entero.replace(/[.,]/g, "");
  if (digitos.length > 13) return null;
  return Number(digitos) * 100 + (decimal ? Number(decimal[1].padEnd(2, "0")) : 0);
}

/** Las cifras escritas en el texto, en centavos. */
export function importesDelTexto(texto: string): number[] {
  const salida = new Set<number>();
  for (const [cifra] of texto.matchAll(/\d(?:[\d.,]*\d)?/g)) {
    const centavos = enCentavos(cifra);
    if (centavos) salida.add(centavos);
  }
  return [...salida];
}

/**
 * IVA por tarifa a partir de las cifras del PDF. Solo se acepta si, de una única
 * manera, las bases y los impuestos impresos suman el IVA que reporta la DIAN.
 */
export function ivaDesdeImportes(
  doc: { iva: number; consumo: number; total: number },
  importes: number[]
): { iva: ValorIva[]; sinIva: number } | null {
  if (doc.iva <= 0) return null;
  const base = doc.total - doc.iva - doc.consumo;
  // En cifras muy pequeñas las coincidencias son casuales.
  const lista = importes.filter((v) => v >= 10_000);
  const cercano = (candidatos: number[], objetivo: number) =>
    candidatos.sort((a, b) => Math.abs(a - objetivo) - Math.abs(b - objetivo))[0] as number | undefined;
  const baseDe = (valor: number, tarifa: number) =>
    cercano(lista.filter((b) => b <= base + 200 && Math.abs(Math.round((b * tarifa) / 100) - valor) <= 200), (valor * 100) / tarifa);

  const soluciones = new Map<string, { iva: ValorIva[]; sinIva: number }>();
  const anotar = (iva: ValorIva[]) => {
    const sinIva = base - iva.reduce((s, t) => s + t.base, 0);
    if (sinIva < -200) return;
    soluciones.set(iva.map((t) => `${t.tarifa}:${Math.round(t.valor / 500)}`).join("|"), { iva, sinIva: sinIva > 200 ? sinIva : 0 });
  };
  // Una sola tarifa (el resto de la factura no causa IVA).
  for (const tarifa of [19, 5]) {
    const b = baseDe(doc.iva, tarifa);
    if (b !== undefined) anotar([{ tarifa, base: b, valor: doc.iva }]);
  }
  // Dos tarifas: tienen que estar impresos los dos impuestos y sus dos bases.
  for (const de19 of lista) {
    const resto = doc.iva - de19;
    if (resto < 10_000 || !lista.some((v) => Math.abs(v - resto) <= 200)) continue;
    const base19 = baseDe(de19, 19);
    const base5 = baseDe(resto, 5);
    if (base19 === undefined || base5 === undefined) continue;
    anotar([
      { tarifa: 19, base: base19, valor: de19 },
      { tarifa: 5, base: base5, valor: resto },
    ]);
  }
  return soluciones.size === 1 ? [...soluciones.values()][0] : null;
}

type Reparto = { iva: ValorIva[]; sinIva: number };
type Montos = { iva: number; consumo: number; total: number };

/** Redondeos aceptados cuando la factura redondea renglón por renglón: $5. */
const MARGEN_RENGLONES = 500;

/** Cierra el reparto: la diferencia de centavos va a la tarifa mayor. */
function cerrar(doc: Montos, tarifas: ValorIva[]): Reparto | null {
  const base = doc.total - doc.iva - doc.consumo;
  const mayor = [...tarifas].sort((a, b) => b.valor - a.valor)[0];
  mayor.valor += doc.iva - tarifas.reduce((s, t) => s + t.valor, 0);
  const sinIva = base - tarifas.reduce((s, t) => s + t.base, 0);
  if (sinIva < -1000) return null;
  return { iva: tarifas.sort((a, b) => b.tarifa - a.tarifa), sinIva: sinIva > 200 ? sinIva : 0 };
}

/**
 * La factura rotula sus totales por tarifa ("IVA 19% 929,24"): se acepta si esos
 * valores suman el IVA de la DIAN.
 */
function porTotalesRotulados(doc: Montos, texto: string): Reparto[] {
  const candidatos: Record<19 | 5, number[]> = { 19: [], 5: [] };
  const rotulo = /I\.?V\.?A\.?[ \t]*(?:\([ \t]*|del?[ \t]+|al[ \t]+)?(19|5)(?:[.,]0{1,2})?[ \t]*%[ \t]*\)?[ \t]*[:=]?[ \t]*\$?[ \t]*(\d[\d.,]*)(?:[ \t]+\$?[ \t]*(\d[\d.,]*))?/gi;
  for (const m of texto.matchAll(rotulo)) {
    for (const cifra of [m[2], m[3]]) {
      const v = cifra ? enCentavos(cifra.replace(/[.,]+$/, "")) : null;
      if (v) candidatos[Number(m[1]) as 19 | 5].push(v);
    }
  }
  const base = doc.total - doc.iva - doc.consumo;
  const importes = importesDelTexto(texto);
  const soluciones: Reparto[] = [];
  for (const de19 of [0, ...new Set(candidatos[19])]) {
    for (const de5 of [0, ...new Set(candidatos[5])]) {
      if ((!de19 && !de5) || Math.abs(de19 + de5 - doc.iva) > 200) continue;
      const tarifas = ([[19, de19], [5, de5]] as const)
        .filter(([, valor]) => valor > 0)
        .map(([tarifa, valor]) => {
          const calculada = Math.round((valor * 100) / tarifa);
          // Si la base está impresa, se usa tal cual.
          const impresa = importes.find((b) => Math.abs(b - calculada) <= 200);
          return { tarifa, base: impresa ?? calculada, valor };
        });
      if (tarifas.reduce((s, t) => s + t.base, 0) > base + 1000) continue;
      const r = cerrar(doc, tarifas);
      if (r) soluciones.push(r);
    }
  }
  return soluciones;
}

/**
 * La factura marca la tarifa en cada renglón: se suman por tarifa y se acepta
 * solo si cuadran a la vez el IVA y el valor total de la DIAN, tanto si el
 * renglón trae el valor antes de IVA como con IVA incluido.
 */
function porRenglones(doc: Montos, texto: string): Reparto[] {
  const renglon = /(?:^|[ \t])(0|5|19)(?:(?:[.,]0{1,2})?[ \t]*%|(?![\d.,]))[ \t]+\$?[ \t]*(\d[\d.,]*)[ \t]*$/;
  const sumas = new Map<number, number>();
  for (const linea of texto.split("\n")) {
    const m = linea.match(renglon);
    const v = m ? enCentavos(m[2]) : null;
    if (m && v) sumas.set(Number(m[1]), (sumas.get(Number(m[1])) ?? 0) + v);
  }
  const gravadas = [...sumas].filter(([tarifa]) => tarifa > 0);
  if (!gravadas.length) return [];
  const todo = [...sumas.values()].reduce((s, v) => s + v, 0);
  const base = doc.total - doc.iva - doc.consumo;
  return [false, true].flatMap((incluido) => {
    const tarifas = gravadas.map(([tarifa, suma]) => {
      const valor = Math.round((suma * tarifa) / (incluido ? 100 + tarifa : 100));
      return { tarifa, base: incluido ? suma - valor : suma, valor };
    });
    const cuadraIva = Math.abs(tarifas.reduce((s, t) => s + t.valor, 0) - doc.iva) <= MARGEN_RENGLONES;
    const cuadraTotal = Math.abs(todo - (incluido ? doc.total - doc.consumo : base)) <= MARGEN_RENGLONES;
    const r = cuadraIva && cuadraTotal ? cerrar(doc, tarifas) : null;
    return r ? [r] : [];
  });
}

/**
 * IVA por tarifa a partir del texto de un PDF. Manda lo que la factura dice de
 * forma expresa (totales rotulados o tarifa por renglón); si no dice nada, se
 * buscan las bases impresas. Ante dos respuestas distintas no se elige.
 */
export function ivaDesdeTexto(doc: Montos, texto: string): Reparto | null {
  if (doc.iva <= 0) return null;
  const distintas = new Map(
    [...porRenglones(doc, texto), ...porTotalesRotulados(doc, texto)].map((r) => [
      r.iva.map((t) => `${t.tarifa}:${Math.round(t.valor / 1000)}`).join("|"),
      r,
    ])
  );
  if (distintas.size) return distintas.size === 1 ? [...distintas.values()][0] : null;
  return ivaDesdeImportes(doc, importesDelTexto(texto));
}

const limpio = (t: string) => t.toLowerCase().replace(/[^a-z0-9]/g, "");
const unico = <T>(lista: T[]) => (lista.length === 1 ? lista[0] : undefined);

/**
 * A qué documento de la DIAN corresponde un PDF: por su CUFE; si no aparece, por
 * el NIT, el número y el total impresos; y por último, por el nombre del archivo.
 */
export function relacionarPdf(texto: string, nombreArchivo: string, conocidos: DocumentoConocido[]): DocumentoConocido | undefined {
  const junto = `${texto} ${nombreArchivo}`.toLowerCase().replace(/\s+/g, "");
  const porCodigo = unico(conocidos.filter((d) => d.cufe.length >= 20 && junto.includes(d.cufe.toLowerCase())));
  if (porCodigo) return porCodigo;

  if (texto) {
    const sinMiles = texto.replace(/(\d)[.,](?=\d{3}(?!\d))/g, "$1");
    const importes = importesDelTexto(texto);
    const escrito = (referencia: string) => {
      const patron = [...referencia.replace(/[^a-z0-9]/gi, "")].join("[\\s-]*");
      return new RegExp(`(?<![0-9a-z])${patron}(?![0-9])`, "i").test(texto);
    };
    const porDatos = unico(
      conocidos.filter(
        (d) =>
          limpio(d.referencia).length >= 3 &&
          importes.some((v) => Math.abs(v - d.total) <= 100) &&
          new RegExp(`(?<!\\d)${d.tercero.replace(/\D/g, "") || "sin-nit"}(?!\\d)`).test(sinMiles) &&
          escrito(d.referencia)
      )
    );
    if (porDatos) return porDatos;
  }
  const nombre = limpio(nombreArchivo);
  return unico(conocidos.filter((d) => limpio(d.referencia).length >= 5 && /\d/.test(d.referencia) && nombre.includes(limpio(d.referencia))));
}
