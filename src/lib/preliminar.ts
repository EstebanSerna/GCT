// Movimiento y balance de prueba PRELIMINARES a partir de un reporte de
// documentos de la DIAN, de cualquier empresa. Todo ocurre en el navegador:
// no se guarda nada. La nómina y los acuses no se incluyen. Con las facturas
// (XML) el IVA queda separado por tarifa.
import type { Balance, LineaMovimiento } from "./contabilidad";
import type { Factura, ValorIva } from "./facturas";

export type Celda = string | number | null;
export type Clase = "venta" | "compra" | "soporte" | "nota_credito_venta" | "nota_credito_compra" | "ajuste_soporte";

export const NOMBRE_CLASE: Record<Clase, string> = {
  venta: "Ventas",
  compra: "Compras",
  soporte: "Documentos soporte",
  nota_credito_venta: "Notas crédito de ventas",
  nota_credito_compra: "Notas crédito de compras",
  ajuste_soporte: "Ajustes a documentos soporte",
};

const FUENTE: Record<Clase, [string, string]> = {
  venta: ["00009", "FACTURA ELECTRONICA"],
  compra: ["00004", "CAUSACIONES Y COMPRAS"],
  soporte: ["000DS", "DOCUMENTO SOPORTE"],
  nota_credito_venta: ["00010", "NOTA CREDITO VENTAS"],
  nota_credito_compra: ["00011", "NOTA CREDITO COMPRAS"],
  ajuste_soporte: ["000AS", "AJUSTE DOCUMENTO SOPORTE"],
};

// Cuentas genéricas del PUC: el reporte no dice a cuál va cada documento.
export const PLAN: Record<string, string> = {
  "1": "Activo", "13": "Deudores", "1305": "Clientes", "130505": "Clientes nacionales",
  "2": "Pasivo", "22": "Proveedores", "2205": "Proveedores nacionales", "220505": "Proveedores nacionales",
  "23": "Cuentas por pagar", "2335": "Costos y gastos por pagar", "233595": "Otros costos y gastos por pagar",
  "24": "Impuestos, gravámenes y tasas", "2408": "Impuesto sobre las ventas", "240805": "IVA generado", "240810": "IVA descontable",
  "24080599": "IVA generado por separar", "24081099": "IVA descontable por separar",
  "4": "Ingresos", "41": "Ingresos operacionales", "4135": "Comercio", "413595": "Ingresos por clasificar",
  "5": "Gastos", "51": "Operacionales de administración", "5195": "Diversos", "519595": "Compras y gastos por clasificar",
  "519597": "Impuesto al consumo",
};

export type OrigenIva = "factura" | "pdf" | "manual" | "token" | "sin_separar";

export interface Desglose {
  origen: OrigenIva;
  /** En centavos. */
  tarifas: ValorIva[];
  /** Base que no causa IVA. */
  sinIva: number;
  /** IVA que no se pudo repartir por tarifa: hace falta la factura. */
  porSeparar: number;
  aviso?: string;
}

/** Diferencia de redondeo aceptada: dos pesos. */
const TOLERANCIA = 200;

/** Reparte el IVA de un documento: con su factura, o con el token si no hay duda. */
export function desglosar(d: { iva: number; consumo: number; total: number }, factura?: Factura): Desglose {
  const base = d.total - d.iva - d.consumo;
  const sinSeparar = (aviso?: string): Desglose => ({ origen: "sin_separar", tarifas: [], sinIva: 0, porSeparar: d.iva, aviso });
  if (factura) {
    const suma = factura.iva.reduce((s, t) => s + t.valor, 0);
    if (Math.abs(suma - d.iva) > TOLERANCIA) return sinSeparar("El IVA de la factura no coincide con el del token.");
    const tarifas = factura.iva.map((t) => ({ ...t }));
    // El redondeo se lo lleva la tarifa de mayor valor, para que cuadre con el token.
    const mayor = [...tarifas].sort((a, b) => b.valor - a.valor)[0];
    if (mayor) mayor.valor += d.iva - suma;
    return { origen: factura.origen ?? "factura", tarifas, sinIva: factura.sinIva, porSeparar: 0 };
  }
  if (d.iva === 0) return { origen: "token", tarifas: [], sinIva: base, porSeparar: 0 };
  const tarifa = [19, 5].find((t) => Math.abs(d.iva - (base * t) / 100) <= TOLERANCIA);
  if (tarifa) return { origen: "token", tarifas: [{ tarifa, base, valor: d.iva }], sinIva: 0, porSeparar: 0 };
  return sinSeparar();
}

/** Encuentra la factura de un documento: por su CUFE o, si falta, por número y NIT. */
export function indiceDeFacturas(facturas: Factura[]) {
  const porCufe = new Map(facturas.map((f) => [f.cufe.toLowerCase(), f]));
  const porNumero = new Map<string, Factura>();
  for (const f of facturas) for (const nit of [f.emisor, f.receptor]) porNumero.set(`${nit}|${f.numero.toUpperCase()}`, f);
  return (d: { cufe: string; referencia: string; tercero: string }) =>
    porCufe.get(d.cufe.toLowerCase()) ?? (d.cufe ? undefined : porNumero.get(`${d.tercero}|${d.referencia.toUpperCase()}`));
}

export interface FilaIva {
  clase: Clase;
  concepto: string;
  cantidad: number;
  base: number;
  iva: number;
}

export interface DetalleIva {
  cufe: string;
  /** IVA del documento, en centavos. */
  iva: number;
  clase: Clase;
  fecha: string;
  referencia: string;
  tercero: string;
  nombre: string;
  desglose: Desglose;
  /** En centavos. */
  consumo: number;
  total: number;
}

/** Los documentos del token en la forma que usa el lector de PDF. */
export function documentosDelInforme(informe: Preliminar) {
  return informe.iva.detalle.map((d) => ({
    cufe: d.cufe, referencia: d.referencia, fecha: d.fecha, tercero: d.tercero, nombre: d.nombre, iva: d.iva, consumo: d.consumo, total: d.total,
    emitida: d.clase === "venta" || d.clase === "nota_credito_venta" || d.clase === "soporte" || d.clase === "ajuste_soporte",
    nota: d.clase.startsWith("nota_credito") || d.clase === "ajuste_soporte",
  }));
}

export interface Documento {
  cufe: string;
  clase: Clase;
  fecha: string;
  numero: string;
  referencia: string;
  tercero: string;
  nombre: string;
  /** En centavos. */
  iva: number;
  consumo: number;
  otros: number;
  total: number;
}

export interface Lectura {
  filas: Record<string, Celda>[];
  /** Empresas que podrían ser la dueña del reporte, de más a menos probable. */
  candidatos: { nit: string; nombre: string; documentos: number }[];
}

const OBLIGATORIAS = ["Tipo de documento", "Fecha Emisión", "NIT Emisor", "NIT Receptor", "Total", "Grupo"];
const OTROS = ["ICA", "Timbre", "INC Bolsas", "IN Carbono", "IN Combustibles", "IC Datos", "ICL", "INPP", "IBUA", "ICUI"];

const texto = (v: Celda | undefined) => String(v ?? "").replace(/\s+/g, " ").trim();
const sinTildes = (v: string) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const nitDe = (v: Celda | undefined) => texto(v).split("-")[0].replace(/[.\s]/g, "");

function centavos(v: Celda | undefined): number {
  if (typeof v === "number") return Math.round(v * 100);
  const t = texto(v).replace(/[$\s]/g, "");
  if (!t) return 0;
  // Con coma y punto, el último separador es el decimal.
  const coma = t.lastIndexOf(",");
  const punto = t.lastIndexOf(".");
  const normal = coma > punto ? t.replace(/\./g, "").replace(",", ".") : coma >= 0 ? t.replace(/,/g, "") : t;
  const n = Number(normal);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

function fechaDe(v: Celda | undefined): string | null {
  const t = texto(v);
  const local = t.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  const iso = local ? `${local[3]}-${local[2].padStart(2, "0")}-${local[1].padStart(2, "0")}` : (t.match(/^\d{4}-\d{2}-\d{2}/)?.[0] ?? null);
  if (!iso) return null;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : null;
}

/** NIT registrado en el cliente, sin puntos ni dígito de verificación. */
export function nitDelCliente(registrado: string): string {
  const nit = registrado.split("-")[0].replace(/\D/g, "");
  // A veces se escribe con el dígito de verificación pegado (10 cifras).
  if (/^[89]\d{9}$/.test(nit)) {
    const pesos = [3, 7, 13, 17, 19, 23, 29, 37, 41];
    const resto = [...nit.slice(0, 9)].reverse().reduce((s, d, i) => s + Number(d) * pesos[i], 0) % 11;
    if (String(resto > 1 ? 11 - resto : resto) === nit[9]) return nit.slice(0, 9);
  }
  return nit;
}

/** ¿El reporte es de esa empresa? Debe ser la que más aparece en él. */
export function esDeLaEmpresa(lectura: Lectura, nit: string): boolean {
  const maximo = lectura.candidatos[0].documentos;
  return lectura.candidatos.some((c) => c.nit === nit && c.documentos === maximo);
}

/** Lee la hoja del reporte y averigua de qué empresa es. */
export function leerToken(hoja: Celda[][]): Lectura {
  const inicio = hoja.slice(0, 10).findIndex((f) => OBLIGATORIAS.every((c) => f.some((v) => texto(v) === c)));
  if (inicio < 0) {
    throw new Error("Este archivo no parece el reporte de documentos de la DIAN: faltan columnas como “NIT Emisor”, “NIT Receptor” o “Total”.");
  }
  const titulos = hoja[inicio].map(texto);
  const filas = hoja
    .slice(inicio + 1)
    .filter((f) => f.some((v) => texto(v) !== ""))
    .map((f) => Object.fromEntries(titulos.map((t, i) => [t, f[i] ?? ""])));
  const empresas = new Map<string, { documentos: number; nombres: Map<string, number> }>();
  for (const f of filas) {
    for (const lado of new Set(["Emisor", "Receptor"])) {
      const nit = nitDe(f[`NIT ${lado}`]);
      if (!nit) continue;
      const e = empresas.get(nit) ?? { documentos: 0, nombres: new Map<string, number>() };
      e.documentos++;
      const nombre = texto(f[`Nombre ${lado}`]);
      // El nombre de las facturas pesa más que el que ponen los acuses.
      const peso = sinTildes(texto(f["Tipo de documento"])).includes("application response") ? 1 : 1000;
      if (nombre) e.nombres.set(nombre, (e.nombres.get(nombre) ?? 0) + peso);
      empresas.set(nit, e);
    }
  }
  // La misma empresa aparece escrita de varias formas: se usa la más repetida.
  const candidatos = [...empresas]
    .map(([nit, e]) => ({
      nit,
      documentos: e.documentos,
      nombre: [...e.nombres].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0]?.[0] ?? nit,
    }))
    .sort((a, b) => b.documentos - a.documentos)
    .slice(0, 6);
  if (!candidatos.length) throw new Error("El reporte no trae documentos.");
  return { filas, candidatos };
}

/** Qué hacer con cada tipo de documento; null = no entra en el informe. */
function claseDe(tipo: string, empresaEmite: boolean): Clase | null {
  const t = sinTildes(tipo);
  if (t.includes("application response") || t.includes("nomina")) return null;
  if (t.includes("documento soporte")) return t.includes("ajuste") ? "ajuste_soporte" : "soporte";
  if (t.includes("nota de ajuste")) return t.includes("soporte") || t.includes("no obligado") ? "ajuste_soporte" : null;
  if (t.includes("nota de credito") || t.includes("nota credito")) return empresaEmite ? "nota_credito_venta" : "nota_credito_compra";
  // Facturas, notas débito y documentos equivalentes aumentan la venta o la compra.
  if (t.includes("factura") || t.includes("nota de debito") || t.includes("nota debito") || t.includes("documento equivalente")) {
    return empresaEmite ? "venta" : "compra";
  }
  return null;
}

export interface Preliminar {
  empresa: { nit: string; nombre: string };
  desde: string;
  hasta: string;
  resumen: { clase: Clase; cantidad: number; base: number; iva: number; consumo: number; total: number }[];
  excluidos: { motivo: string; cantidad: number }[];
  avisos: string[];
  movimiento: LineaMovimiento[];
  balance: Balance;
  iva: {
    resumen: FilaIva[];
    detalle: DetalleIva[];
    conFactura: number;
    /** De los anteriores, cuántos se leyeron de un PDF. */
    delPdf: number;
    deducidos: number;
    /** Documentos cuyo IVA todavía no se puede repartir. */
    pendientes: DetalleIva[];
    facturasSinDocumento: number;
  };
}

export function generarPreliminar(lectura: Lectura, nit: string, facturas: Factura[] = []): Preliminar {
  const documentos: Documento[] = [];
  const excluidos = new Map<string, number>();
  const excluir = (motivo: string) => excluidos.set(motivo, (excluidos.get(motivo) ?? 0) + 1);
  let moneda = 0;
  let conRetencion = 0;

  for (const f of lectura.filas) {
    const emisor = nitDe(f["NIT Emisor"]);
    const receptor = nitDe(f["NIT Receptor"]);
    if (emisor !== nit && receptor !== nit) {
      excluir("De otra empresa");
      continue;
    }
    const emite = emisor === nit;
    const tipo = texto(f["Tipo de documento"]);
    const t = sinTildes(tipo);
    if (t.includes("nomina")) {
      excluir("Nómina (no se incluye)");
      continue;
    }
    if (t.includes("application response")) {
      excluir("Acuses y eventos (no generan asiento)");
      continue;
    }
    if (sinTildes(texto(f.Estado)).includes("rechazad")) {
      excluir("Rechazados por la DIAN");
      continue;
    }
    const clase = claseDe(tipo, emite);
    if (!clase) {
      excluir(`Tipo no contemplado: ${tipo || "sin tipo"}`);
      continue;
    }
    const fecha = fechaDe(f["Fecha Emisión"]);
    const total = centavos(f.Total);
    if (!fecha) {
      excluir("Sin fecha válida");
      continue;
    }
    if (total <= 0) {
      excluir("Valor en cero o negativo");
      continue;
    }
    const iva = centavos(f.IVA);
    const consumo = centavos(f.INC) + centavos(f.IC);
    if (iva + consumo > total) {
      excluir("Impuestos mayores que el total: revisar");
      continue;
    }
    const divisa = texto(f.Divisa).toUpperCase();
    if (divisa && divisa !== "COP") moneda++;
    if (["Rete IVA", "Rete Renta", "Rete ICA"].some((c) => centavos(f[c]) !== 0)) conRetencion++;
    const folio = texto(f.Folio);
    documentos.push({
      cufe: texto(f["CUFE/CUDE"]),
      clase,
      fecha,
      numero: (folio.replace(/\D/g, "") || "0").slice(-9).padStart(9, "0"),
      referencia: `${texto(f.Prefijo)}${folio}`,
      tercero: emite ? receptor : emisor,
      nombre: texto(f[emite ? "Nombre Receptor" : "Nombre Emisor"]),
      iva,
      consumo,
      otros: OTROS.reduce((s, c) => s + centavos(f[c]), 0),
      total,
    });
  }
  if (!documentos.length) throw new Error("El reporte no trae documentos que se puedan registrar (sin contar nómina ni acuses).");
  documentos.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.clase.localeCompare(b.clase) || a.numero.localeCompare(b.numero));

  // ------------------------------------------------------------ asientos
  const movimiento: LineaMovimiento[] = [];
  const sumas = new Map<string, { cuenta: string; tercero: string; debito: number; credito: number }>();
  const nombres = new Map<string, string>();
  const buscar = indiceDeFacturas(facturas);
  const usadas = new Set<Factura>();
  const plan: Record<string, string> = { ...PLAN };
  const detalleIva: DetalleIva[] = [];
  for (const d of documentos) {
    const factura = buscar(d);
    if (factura) usadas.add(factura);
    const desglose = desglosar(d, factura);
    detalleIva.push({ cufe: d.cufe, iva: d.iva, clase: d.clase, fecha: d.fecha, referencia: d.referencia, tercero: d.tercero, nombre: d.nombre, desglose, consumo: d.consumo, total: d.total });
    nombres.set(d.tercero, d.nombre);
    const base = d.total - d.iva - d.consumo;
    const lineas: { cuenta: string; debito: number; credito: number; valorBase: number }[] = [];
    const agregar = (cuenta: string, debito: number, credito: number, valorBase = 0) => {
      if (debito || credito) lineas.push({ cuenta, debito, credito, valorBase });
    };
    const esVenta = d.clase === "venta" || d.clase === "nota_credito_venta";
    const grupoIva = esVenta ? "240805" : "240810";
    // Una línea de IVA por tarifa, cada una con su propia base.
    const lineasIva = desglose.tarifas.map((t) => {
      const cuenta = grupoIva + String(Math.round(t.tarifa)).padStart(2, "0");
      plan[cuenta] = `${PLAN[grupoIva]} ${t.tarifa}%`;
      return { cuenta, valor: t.valor, base: t.base };
    });
    if (desglose.porSeparar) lineasIva.push({ cuenta: `${grupoIva}99`, valor: desglose.porSeparar, base });
    if (esVenta) {
      agregar("130505", d.total, 0);
      agregar("413595", 0, base + d.consumo);
      for (const l of lineasIva) agregar(l.cuenta, 0, l.valor, l.base);
    } else {
      const porPagar = d.clase === "soporte" || d.clase === "ajuste_soporte" ? "233595" : "220505";
      agregar("519595", base, 0);
      agregar("519597", d.consumo, 0);
      for (const l of lineasIva) agregar(l.cuenta, l.valor, 0, l.base);
      agregar(porPagar, 0, d.total);
    }
    const reversa = d.clase.startsWith("nota_credito") || d.clase === "ajuste_soporte";
    const [codigo, nombreFuente] = FUENTE[d.clase];
    for (const l of lineas) {
      if (reversa) [l.debito, l.credito] = [l.credito, l.debito];
      const k = `${l.cuenta}|${d.tercero}`;
      const s = sumas.get(k) ?? { cuenta: l.cuenta, tercero: d.tercero, debito: 0, credito: 0 };
      s.debito += l.debito;
      s.credito += l.credito;
      sumas.set(k, s);
      movimiento.push({
        comprobante: codigo,
        nombre: nombreFuente,
        cuenta: l.cuenta,
        fecha: d.fecha,
        documento: d.numero,
        documentoRef: d.numero,
        detalle: `${d.referencia} ${d.nombre}`.trim(),
        naturaleza: l.debito ? "Db" : "Cr",
        nit: d.tercero,
        dv: "",
        valor: (l.debito || l.credito) / 100,
        valorBase: l.valorBase / 100,
      });
    }
  }
  movimiento.sort((a, b) => a.comprobante.localeCompare(b.comprobante) || a.documento.localeCompare(b.documento));

  // ------------------------------------------------------------ balance
  const importes = (debito: number, credito: number) => ({
    saldoAnterior: 0,
    debitos: debito / 100,
    creditos: credito / 100,
    saldoFinal: (debito - credito) / 100,
  });
  const lista = [...sumas.values()];
  const filas: Balance["filas"] = Object.keys(plan)
    .sort()
    .flatMap((codigo) => {
      const propias = lista.filter((s) => s.cuenta.startsWith(codigo));
      if (!propias.length) return [];
      const suma = (campo: "debito" | "credito") => propias.reduce((t, s) => t + s[campo], 0);
      return [
        {
          codigo,
          nombre: plan[codigo],
          nivel: codigo.length,
          ...importes(suma("debito"), suma("credito")),
          terceros: propias
            .filter((s) => s.cuenta === codigo)
            .map((s) => ({ documento: s.tercero, nombre: nombres.get(s.tercero) ?? "", ...importes(s.debito, s.credito) })),
        },
      ];
    });
  const debitos = lista.reduce((t, s) => t + s.debito, 0);
  const creditos = lista.reduce((t, s) => t + s.credito, 0);
  // Saldos finales por cuenta (no por tercero).
  const porCuenta = new Map<string, number>();
  for (const s of lista) porCuenta.set(s.cuenta, (porCuenta.get(s.cuenta) ?? 0) + s.debito - s.credito);
  const finales = [...porCuenta.values()];

  const resumen = (Object.keys(NOMBRE_CLASE) as Clase[]).flatMap((clase) => {
    const propios = documentos.filter((d) => d.clase === clase);
    if (!propios.length) return [];
    const suma = (f: (d: Documento) => number) => propios.reduce((t, d) => t + f(d), 0) / 100;
    return [
      {
        clase,
        cantidad: propios.length,
        base: suma((d) => d.total - d.iva - d.consumo),
        iva: suma((d) => d.iva),
        consumo: suma((d) => d.consumo),
        total: suma((d) => d.total),
      },
    ];
  });

  const desde = documentos[0].fecha;
  const hasta = documentos[documentos.length - 1].fecha;
  const avisos = [
    "Compras, gastos e ingresos están en cuentas genéricas: el contador debe reclasificarlos.",
    "No incluye saldos iniciales, bancos, pagos, nómina ni retenciones por calcular.",
  ];
  if (desde.slice(0, 7) !== hasta.slice(0, 7)) avisos.push("El reporte abarca más de un mes: el informe los suma todos.");
  if (moneda) avisos.push(`${moneda} documento(s) en moneda distinta del peso: revisar su valor.`);
  if (conRetencion) avisos.push(`${conRetencion} documento(s) informan retenciones que no se registraron.`);
  if (documentos.some((d) => d.otros)) avisos.push("Hay documentos con otros impuestos (ICA, timbre u otros): quedaron dentro del costo o del ingreso.");
  const pendientes = detalleIva.filter((d) => d.desglose.origen === "sin_separar");
  if (pendientes.length) avisos.push(`${pendientes.length} documento(s) tienen IVA sin separar por tarifa: sube sus facturas.`);

  // ------------------------------------------------------ IVA por tarifa
  const porConcepto = new Map<string, FilaIva & { orden: number }>();
  const sumarIva = (clase: Clase, concepto: string, orden: number, baseDoc: number, valor: number) => {
    const clave = `${clase}|${concepto}`;
    const fila = porConcepto.get(clave) ?? { clase, concepto, orden, cantidad: 0, base: 0, iva: 0 };
    fila.cantidad++;
    fila.base += baseDoc;
    fila.iva += valor;
    porConcepto.set(clave, fila);
  };
  for (const d of detalleIva) {
    for (const t of d.desglose.tarifas) sumarIva(d.clase, t.tarifa ? `${t.tarifa}%` : "Exento (0%)", 100 - t.tarifa, t.base, t.valor);
    if (d.desglose.sinIva) sumarIva(d.clase, "Sin IVA", 200, d.desglose.sinIva, 0);
    if (d.desglose.porSeparar) sumarIva(d.clase, "Por separar", 300, d.total - d.desglose.porSeparar - d.consumo, d.desglose.porSeparar);
  }
  const clases = Object.keys(NOMBRE_CLASE);
  const resumenIva = [...porConcepto.values()]
    .sort((a, b) => clases.indexOf(a.clase) - clases.indexOf(b.clase) || a.orden - b.orden)
    .map(({ clase, concepto, cantidad, base: b, iva }) => ({ clase, concepto, cantidad, base: b / 100, iva: iva / 100 }));

  return {
    empresa: { nit, nombre: lectura.candidatos.find((c) => c.nit === nit)?.nombre ?? nit },
    desde,
    hasta,
    resumen,
    excluidos: [...excluidos].map(([motivo, cantidad]) => ({ motivo, cantidad })),
    avisos,
    movimiento,
    iva: {
      resumen: resumenIva,
      detalle: detalleIva,
      conFactura: detalleIva.filter((d) => ["factura", "pdf", "manual"].includes(d.desglose.origen)).length,
      delPdf: detalleIva.filter((d) => d.desglose.origen === "pdf").length,
      deducidos: detalleIva.filter((d) => d.desglose.origen === "token").length,
      pendientes,
      facturasSinDocumento: facturas.filter((f) => !usadas.has(f)).length,
    },
    balance: {
      desde,
      hasta,
      filas,
      totales: {
        anteriorDebito: 0,
        anteriorCredito: 0,
        debitos: debitos / 100,
        creditos: creditos / 100,
        finalDebito: finales.filter((v) => v > 0).reduce((t, v) => t + v, 0) / 100,
        finalCredito: finales.filter((v) => v < 0).reduce((t, v) => t - v, 0) / 100,
      },
    },
  };
}
