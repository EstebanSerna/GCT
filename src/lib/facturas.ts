// Lee facturas electrónicas de la DIAN (XML o ZIP) y saca el IVA por tarifa.
// Todo ocurre en el navegador: el archivo no sale del equipo, solo los valores.

/** En centavos. */
export interface ValorIva {
  tarifa: number;
  base: number;
  valor: number;
}

export interface Factura {
  archivo: string;
  cufe: string;
  /** Prefijo y número, como aparece impreso. */
  numero: string;
  fecha: string;
  tipo: "factura" | "nota_credito" | "nota_debito";
  emisor: string;
  emisorNombre: string;
  receptor: string;
  receptorNombre: string;
  moneda: string;
  iva: ValorIva[];
  /** Valor de las líneas que no causan IVA (excluidas o no gravadas). */
  sinIva: number;
  total: number;
  /** Cuando el IVA no viene del XML: leído de un PDF o escrito por una persona. */
  origen?: "pdf" | "manual";
  /** Los archivos originales, para guardarlos en la nube. */
  xml?: Adjunto;
  pdf?: Adjunto;
}

export interface Adjunto {
  nombre: string;
  bytes: Uint8Array;
}

export interface LecturaFacturas {
  facturas: Factura[];
  /** PDF que llegaron sin su XML. */
  pdfs: Adjunto[];
  problemas: { archivo: string; motivo: string }[];
}

// ------------------------------------------------------------------- XML
// Lector mínimo, sin DTD ni entidades externas: un archivo malicioso no puede
// hacerle abrir nada ni crecer sin control.
export interface Nodo {
  nombre: string;
  hijos: Nodo[];
  texto: string;
}

const ENTIDADES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const descifrar = (t: string) =>
  t.replace(/&(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|[a-z]+);/g, (todo, e: string) => {
    if (e[0] !== "#") return ENTIDADES[e] ?? todo;
    const n = e[1] === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return n <= 0x10ffff ? String.fromCodePoint(n) : todo;
  });

export function leerXml(xml: string): Nodo {
  const raiz: Nodo = { nombre: "", hijos: [], texto: "" };
  const pila = [raiz];
  const partes =
    /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<![^>]*>|<\/\s*([^\s>]+)\s*>|<([^\s/<>!?]+)((?:\s+[^\s=/<>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  // Sin el prefijo del espacio de nombres: "cbc:ID" → "ID".
  const local = (n: string) => n.slice(n.indexOf(":") + 1);
  for (const m of xml.matchAll(partes)) {
    const actual = pila[pila.length - 1];
    if (m[1] !== undefined) actual.texto += m[1];
    else if (m[2] !== undefined) {
      if (pila.length === 1 || actual.nombre !== local(m[2])) throw new Error("El XML está dañado o incompleto.");
      pila.pop();
    } else if (m[3] !== undefined) {
      const nodo: Nodo = { nombre: local(m[3]), hijos: [], texto: "" };
      actual.hijos.push(nodo);
      if (!m[5]) pila.push(nodo);
      if (pila.length > 100) throw new Error("El XML tiene demasiados niveles.");
    } else if (m[6] !== undefined) actual.texto += descifrar(m[6]);
  }
  if (pila.length !== 1 || !raiz.hijos.length) throw new Error("El XML está dañado o incompleto.");
  return raiz.hijos[0];
}

const hijos = (n: Nodo | undefined, nombre: string) => n?.hijos.filter((h) => h.nombre === nombre) ?? [];
const nodo = (n: Nodo | undefined, ...ruta: string[]) => ruta.reduce<Nodo | undefined>((a, p) => a?.hijos.find((h) => h.nombre === p), n);
const valor = (n: Nodo | undefined, ...ruta: string[]) => nodo(n, ...ruta)?.texto.trim() ?? "";
const centavos = (n: Nodo | undefined, ...ruta: string[]) => {
  const x = Number(valor(n, ...ruta));
  return Number.isFinite(x) ? Math.round(x * 100) : 0;
};

// --------------------------------------------------------------- factura
const TIPOS: Record<string, Factura["tipo"]> = { Invoice: "factura", CreditNote: "nota_credito", DebitNote: "nota_debito" };
const IVA = "01";

function parte(doc: Nodo, lado: "AccountingSupplierParty" | "AccountingCustomerParty") {
  const p = nodo(doc, lado, "Party");
  const documento = valor(p, "PartyTaxScheme", "CompanyID") || valor(p, "PartyLegalEntity", "CompanyID") || valor(p, "PartyIdentification", "ID");
  return {
    documento: documento.split("-")[0].replace(/[.\s]/g, ""),
    nombre: valor(p, "PartyTaxScheme", "RegistrationName") || valor(p, "PartyLegalEntity", "RegistrationName") || valor(p, "PartyName", "Name"),
  };
}

const subtotales = (n: Nodo) => hijos(n, "TaxTotal").flatMap((t) => hijos(t, "TaxSubtotal"));
const impuesto = (s: Nodo) => valor(s, "TaxCategory", "TaxScheme", "ID");

/** Saca los datos de un XML de factura, nota crédito o nota débito. */
export function leerFactura(xml: string, archivo: string, nivel = 0): Factura {
  const doc = leerXml(xml);
  // El archivo que llega por correo envuelve la factura dentro de otro XML.
  if (doc.nombre === "AttachedDocument" && nivel === 0) {
    const dentro = valor(doc, "Attachment", "ExternalReference", "Description");
    if (!dentro) throw new Error("El XML no trae la factura adentro.");
    return leerFactura(dentro, archivo, 1);
  }
  const tipo = TIPOS[doc.nombre];
  if (!tipo) {
    if (doc.nombre === "ApplicationResponse") throw new Error("Es un acuse de la DIAN, no una factura.");
    if (doc.nombre.startsWith("Nomina")) throw new Error("Es un documento de nómina.");
    throw new Error("No es una factura electrónica.");
  }
  const cufe = valor(doc, "UUID");
  if (!cufe) throw new Error("La factura no trae CUFE.");

  const tarifas = new Map<number, ValorIva>();
  for (const s of subtotales(doc)) {
    if (impuesto(s) !== IVA) continue;
    const tarifa = Math.round(Number(valor(s, "TaxCategory", "Percent") || valor(s, "Percent")) * 100) / 100;
    if (!Number.isFinite(tarifa)) throw new Error("La factura trae un IVA sin tarifa.");
    const t = tarifas.get(tarifa) ?? { tarifa, base: 0, valor: 0 };
    t.base += centavos(s, "TaxableAmount");
    t.valor += centavos(s, "TaxAmount");
    tarifas.set(tarifa, t);
  }
  const iva = [...tarifas.values()].filter((t) => t.base || t.valor).sort((a, b) => b.tarifa - a.tarifa);

  const lineas = hijos(doc, `${doc.nombre}Line`);
  const conIva = (l: Nodo) => subtotales(l).some((s) => impuesto(s) === IVA);
  const totales = nodo(doc, "LegalMonetaryTotal") ?? nodo(doc, "RequestedMonetaryTotal");
  // Si ninguna línea detalla su IVA, lo no gravado sale por diferencia.
  const sinIva =
    iva.length && !lineas.some(conIva)
      ? Math.max(0, centavos(totales, "LineExtensionAmount") - iva.reduce((s, t) => s + t.base, 0))
      : lineas.filter((l) => !conIva(l)).reduce((s, l) => s + centavos(l, "LineExtensionAmount"), 0);

  const emisor = parte(doc, "AccountingSupplierParty");
  const receptor = parte(doc, "AccountingCustomerParty");
  return {
    archivo,
    cufe,
    numero: valor(doc, "ID"),
    fecha: valor(doc, "IssueDate"),
    tipo,
    emisor: emisor.documento,
    emisorNombre: emisor.nombre,
    receptor: receptor.documento,
    receptorNombre: receptor.nombre,
    moneda: valor(doc, "DocumentCurrencyCode") || "COP",
    iva,
    sinIva,
    total: centavos(totales, "PayableAmount"),
  };
}

// -------------------------------------------------------------- archivos
const MAXIMO_ARCHIVO = 60 * 1024 * 1024;
const MAXIMO_XML = 10 * 1024 * 1024;
const MAXIMO_FACTURAS = 3000;

function aTexto(bytes: Uint8Array) {
  const inicio = new TextDecoder("windows-1252").decode(bytes.subarray(0, 200));
  const codificacion = inicio.match(/encoding=["']([\w-]+)["']/i)?.[1] ?? "utf-8";
  try {
    return new TextDecoder(codificacion).decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}

const sinExtension = (ruta: string) => ruta.split(/[/›]/).pop()!.trim().replace(/\.[^.]+$/, "").toLowerCase();

/**
 * Lee varios XML o ZIP (también ZIP dentro de ZIP). Una factura repetida cuenta
 * una vez. Cada PDF se une a su factura: la del mismo ZIP, la del mismo nombre
 * o la que tenga su número en el nombre.
 */
export async function leerFacturas(archivos: { name: string; size: number; arrayBuffer: () => Promise<ArrayBuffer> }[]): Promise<LecturaFacturas> {
  const { unzipSync } = await import("fflate");
  const porCufe = new Map<string, Factura>();
  const problemas: LecturaFacturas["problemas"] = [];
  const sueltos: { ruta: string; bytes: Uint8Array }[] = [];

  /** Devuelve las facturas que salieron de ese archivo. */
  const procesar = (nombre: string, bytes: Uint8Array, nivel: number): Factura[] => {
    if (porCufe.size >= MAXIMO_FACTURAS) throw new Error(`Son demasiadas facturas: sube máximo ${MAXIMO_FACTURAS} a la vez.`);
    if (/\.xml$/i.test(nombre)) {
      try {
        const leida = leerFactura(aTexto(bytes), nombre);
        const f = porCufe.get(leida.cufe) ?? { ...leida, xml: { nombre, bytes } };
        porCufe.set(f.cufe, f);
        return [f];
      } catch (e) {
        problemas.push({ archivo: nombre, motivo: e instanceof Error ? e.message : "No se pudo leer." });
      }
    } else if (/\.zip$/i.test(nombre) && nivel < 3) {
      let dentro: Record<string, Uint8Array>;
      try {
        dentro = unzipSync(bytes, { filter: (f) => /\.(xml|zip|pdf)$/i.test(f.name) && f.originalSize <= MAXIMO_XML });
      } catch {
        problemas.push({ archivo: nombre, motivo: "No se pudo abrir el ZIP." });
        return [];
      }
      const entradas = Object.entries(dentro).map(([ruta, contenido]) => ({ ruta: `${nombre} › ${ruta.split("/").pop()}`, contenido }));
      const pdfs = entradas.filter((e) => /\.pdf$/i.test(e.ruta));
      const resto = entradas.filter((e) => !pdfs.includes(e));
      if (!resto.length && !pdfs.length) problemas.push({ archivo: nombre, motivo: "El ZIP no trae facturas." });
      const salidas = resto.flatMap((e) => procesar(e.ruta, e.contenido, nivel + 1));
      // Un ZIP con una sola factura y un solo PDF: van juntos aunque se llamen distinto.
      if (resto.length === 1 && salidas.length === 1 && pdfs.length === 1) salidas[0].pdf ??= { nombre: pdfs[0].ruta, bytes: pdfs[0].contenido };
      else sueltos.push(...pdfs.map((p) => ({ ruta: p.ruta, bytes: p.contenido })));
      return salidas;
    } else if (/\.pdf$/i.test(nombre)) {
      sueltos.push({ ruta: nombre, bytes });
    } else {
      problemas.push({ archivo: nombre, motivo: "Sube el XML, el ZIP o el PDF de la factura." });
    }
    return [];
  };

  for (const a of archivos) {
    if (a.size > MAXIMO_ARCHIVO) {
      problemas.push({ archivo: a.name, motivo: "El archivo pesa más de 60 MB: divídelo." });
      continue;
    }
    procesar(a.name, new Uint8Array(await a.arrayBuffer()), 0);
  }
  const facturas = [...porCufe.values()];
  const limpio = (t: string) => t.toLowerCase().replace(/[^a-z0-9]/g, "");
  const pdfs: Adjunto[] = [];
  for (const p of sueltos) {
    const nombre = sinExtension(p.ruta);
    const candidatas = facturas.filter((f) => sinExtension(f.xml!.nombre) === nombre);
    const porNumero = facturas.filter((f) => limpio(f.numero).length >= 4 && limpio(nombre).includes(limpio(f.numero)));
    const destino = candidatas.length === 1 ? candidatas[0] : porNumero.length === 1 ? porNumero[0] : undefined;
    if (destino) destino.pdf ??= { nombre: p.ruta, bytes: p.bytes };
    else pdfs.push({ nombre: p.ruta, bytes: p.bytes });
  }
  return { facturas, pdfs, problemas };
}
