// Informes con el formato que la firma presenta: "Balance de Prueba por NIT"
// y "Listado de Movimiento por Comprobante".
import type { Balance, LineaMovimiento } from "./contabilidad";
import type { HojaExcel } from "./excel";
import type { Preliminar } from "./preliminar";

const MESES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

/** 2026-10-31 → "Oct-31-2026". */
function fechaCorta(iso: string, separador: string) {
  const [anio, mes, dia] = iso.split("-");
  return [MESES[Number(mes) - 1], dia, anio].join(separador);
}

function digitoVerificacion(documento: string) {
  const pesos = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71];
  if (!/^\d{1,15}$/.test(documento)) return "";
  const resto = [...documento].reverse().reduce((s, d, i) => s + Number(d) * pesos[i], 0) % 11;
  return String(resto > 1 ? 11 - resto : resto);
}

/** "900123456" → "900.123.456-8". */
export function formatoNit(documento: string, dv?: string) {
  if (!documento) return "";
  const digito = dv || digitoVerificacion(documento);
  return documento.replace(/\B(?=(\d{3})+(?!\d))/g, ".") + (digito ? `-${digito}` : "");
}

/** "11201003" → "11-20-10-03". */
const formatoCuenta = (codigo: string) => codigo.match(/.{1,2}/g)?.join("-") ?? codigo;

export interface Encabezado {
  empresa: string;
  nit: string;
}

const titulo = ({ empresa, nit }: Encabezado) => `${empresa.toUpperCase()}${nit ? ` - ${nit}` : ""}`;

export function balancePorNit(balance: Balance, encabezado: Encabezado): HojaExcel {
  const filas: (string | number)[][] = [
    [titulo(encabezado)],
    [`Balance de Prueba por NIT (Normal)  ${fechaCorta(balance.hasta, "-")}`],
    ["Cuenta", "Equivalencia", "Nombre", "NIT", "Nombre NIT", "Saldo Anterior", "Débitos", "Créditos", "Nuevo Saldo"],
  ];
  for (const f of balance.filas) {
    const nombre = f.nombre.toUpperCase();
    filas.push([f.codigo, "", nombre, "", "", f.saldoAnterior, f.debitos, f.creditos, f.saldoFinal]);
    // Una cuenta sin ningún tercero solo lleva su total.
    if (!f.terceros.some((t) => t.documento)) continue;
    const porNit = [...f.terceros].sort((a, b) => Number(a.documento) - Number(b.documento) || a.documento.localeCompare(b.documento));
    for (const t of porNit) {
      filas.push([f.codigo, "", nombre, formatoNit(t.documento, t.dv), t.nombre.toUpperCase(), t.saldoAnterior, t.debitos, t.creditos, t.saldoFinal]);
    }
  }
  return { nombre: "Datos", filas, negrillas: 3, anchos: [14, 12, 40, 18, 40, 18, 18, 18, 18] };
}

const ORIGEN = {
  factura: "Factura", pdf: "Leído del PDF (revisar)", manual: "Escrito o revisado a mano", token: "Deducido del token", sin_separar: "Falta la factura",
};

/** Resumen por tarifa y detalle documento por documento, para preparar la declaración. */
export function desgloseDeIva(informe: Preliminar, nombres: Record<string, string>, encabezado: Encabezado): HojaExcel {
  const filas: (string | number)[][] = [
    [titulo(encabezado)],
    [`Desglose de IVA  ${fechaCorta(informe.desde, "-")} a ${fechaCorta(informe.hasta, "-")}`],
    ["Tipo de documento", "Tarifa", "Documentos", "Base", "IVA"],
    ...informe.iva.resumen.map((r) => [nombres[r.clase], r.concepto, r.cantidad, r.base, r.iva]),
    [""],
    [
      "Fecha", "Tipo", "Documento", "NIT", "Nombre", "Base 19%", "IVA 19%", "Base 5%", "IVA 5%", "Base otras tarifas", "IVA otras tarifas",
      "Base exenta (0%)", "Base sin IVA", "IVA por separar", "Consumo", "Total", "Origen", "Observación",
    ],
  ];
  for (const d of informe.iva.detalle) {
    const { tarifas, sinIva, porSeparar, origen, aviso } = d.desglose;
    const suma = (cuales: (t: number) => boolean, campo: "base" | "valor") =>
      tarifas.filter((t) => cuales(t.tarifa)).reduce((s, t) => s + t[campo], 0) / 100;
    const otra = (t: number) => t !== 19 && t !== 5 && t !== 0;
    filas.push([
      fechaCorta(d.fecha, "/"), nombres[d.clase], d.referencia, formatoNit(d.tercero), d.nombre.toUpperCase(),
      suma((t) => t === 19, "base"), suma((t) => t === 19, "valor"), suma((t) => t === 5, "base"), suma((t) => t === 5, "valor"),
      suma(otra, "base"), suma(otra, "valor"), suma((t) => t === 0, "base"), sinIva / 100, porSeparar / 100, d.consumo / 100, d.total / 100,
      ORIGEN[origen], aviso ?? "",
    ]);
  }
  return { nombre: "IVA", filas, negrillas: 3, anchos: [26, 24, 16, 18, 40, 16, 16, 16, 16, 18, 18, 18, 16, 16, 14, 16, 20, 40] };
}

export function movimientoPorComprobante(lineas: LineaMovimiento[], hasta: string, encabezado: Encabezado): HojaExcel {
  const filas: (string | number)[][] = [
    [titulo(encabezado)],
    [`Listado de Movimiento por Comprobante  ${fechaCorta(hasta, "-")}`],
    ["Comprobante", "Nombre", "No. Registro", "Cuenta", "Equivalencia", "Fecha", "Documento", "Docto. Referencia", "Detalle", "Id", "NIT", "Nivel", "Valor", "Valor Base"],
  ];
  lineas.forEach((l, i) => {
    filas.push([
      l.comprobante, l.nombre, String(i + 1).padStart(6, "0"), formatoCuenta(l.cuenta), "", fechaCorta(l.fecha, "/"), l.documento, l.documentoRef,
      l.detalle, l.naturaleza, formatoNit(l.nit, l.dv), "6", l.valor, l.valorBase,
    ]);
  });
  return { nombre: "Datos", filas, negrillas: 3, anchos: [13, 28, 12, 16, 12, 13, 12, 16, 38, 5, 18, 6, 18, 16] };
}
